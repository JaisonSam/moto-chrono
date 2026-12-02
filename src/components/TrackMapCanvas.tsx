import {
  ArrowLeftRight,
  Check,
  Crosshair,
  Flag,
  Globe,
  Layers,
  LocateFixed,
  Maximize2,
  Minus,
  Navigation,
  Palette,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
  Save,
  Scissors,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildDrawnTrackDefinition,
  buildShortcutPreview,
  buildShortcutTrackDefinition,
  buildTrackFromBreadcrumbTrail,
  measurePathMeters,
  projectPointOntoClosedTrack,
  type ShortcutKeepSide,
  type TrackProjectionPoint,
} from '../engine/customLayout';
import type { GatePlacementTool } from '../engine/gatePlacement';
import { gateEndpointsLocal, haversineMeters, localToLatLon } from '../engine/geo';
import {
  computeSatelliteViewport,
  getSatelliteTileImage,
  type SatelliteViewport,
  type ViewportOverride,
} from '../engine/mapTiles';
import type { BreadcrumbPoint } from '../hooks/useTelemetrySession';
import type {
  GhostPosition,
  LapRecord,
  MapColorMode,
  MapLayerMode,
  TelemetrySample,
  TrackDefinition,
} from '../types/telemetry';

export interface MapCornerMarker {
  label: string;
  direction: 'L' | 'R';
  apexLat: number;
  apexLon: number;
}

interface TrackMapCanvasProps {
  track: TrackDefinition;
  sample: TelemetrySample | null;
  ghost: GhostPosition | null;
  trail: BreadcrumbPoint[];
  overlayRefLap?: LapRecord | null;
  overlayCompareLap?: LapRecord | null;
  corners?: MapCornerMarker[];
  defaultDualLines?: boolean;
  title?: string;
  gateWidthMeters?: number;
  hasCompletedLap?: boolean;
  onDropStartFinish?: () => void;
  onPlaceGate?: (kind: GatePlacementTool, lat: number, lon: number) => string;
  onRotateGate?: (gateId: string, deltaDeg: number) => void;
  onDeleteGate?: (gateId: string) => void;
  onResetGates?: () => void;
  onSaveCustomTrack?: (track: TrackDefinition) => void;
  onCreateLayoutFromLap?: () => void;
}

const SPEED_HEATMAP_STOPS: ReadonlyArray<[number, number, number]> = [
  [59, 130, 246], // Low speed / braking: Cobalt Blue (#3B82F6)
  [6, 182, 212], // Corner mid-speed: Electric Cyan (#06B6D4)
  [34, 197, 94], // Corner exit: Emerald Green (#22C55E)
  [250, 204, 21], // Peak speed: Vivid Gold (#FACC15)
];

const LEAN_HEATMAP_STOPS: ReadonlyArray<[number, number, number]> = [
  [56, 189, 248], // Upright / entry: Sky Blue (#38BDF8)
  [16, 185, 129], // Mid lean: Emerald (#10B981)
  [250, 204, 21], // Deep lean: Vivid Gold (#FACC15)
];

function interpolateColorStops(
  t: number,
  stops: ReadonlyArray<[number, number, number]>,
): string {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const localT = scaled - idx;
  const [r1, g1, b1] = stops[idx];
  const [r2, g2, b2] = stops[idx + 1];
  const r = Math.round(r1 + (r2 - r1) * localT);
  const g = Math.round(g1 + (g2 - g1) * localT);
  const b = Math.round(b1 + (b2 - b1) * localT);
  return `rgb(${r},${g},${b})`;
}

export function speedToColor(speedKmh: number, minSpeedKmh = 20, maxSpeedKmh = 75): string {
  const span = Math.max(20, maxSpeedKmh - minSpeedKmh);
  const t = (speedKmh - minSpeedKmh) / span;
  return interpolateColorStops(t, SPEED_HEATMAP_STOPS);
}

export function leanToColor(leanDeg: number): string {
  const t = Math.abs(leanDeg) / 45;
  return interpolateColorStops(t, LEAN_HEATMAP_STOPS);
}

function drawColoredTrace(
  ctx: CanvasRenderingContext2D,
  points: Array<{ lat: number; lon: number; speedKmh: number; leanDeg: number }>,
  toPx: (lat: number, lon: number) => { px: number; py: number },
  colorMode: MapColorMode,
  lineWidth: number,
  fixedColor?: string,
) {
  if (points.length < 2) return;

  let minSpd = 20;
  let maxSpd = 75;
  if (!fixedColor && colorMode === 'speed') {
    let obsMin = Infinity;
    let obsMax = -Infinity;
    for (const p of points) {
      if (p.speedKmh < obsMin) obsMin = p.speedKmh;
      if (p.speedKmh > obsMax) obsMax = p.speedKmh;
    }
    minSpd = Math.min(20, obsMin);
    maxSpd = Math.max(75, obsMax);
  }

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Dark contrast halo beneath heatmap so Blue -> Cyan -> Green -> Gold pops over satellite terrain
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const pt = toPx(points[i].lat, points[i].lon);
    if (i === 0) ctx.moveTo(pt.px, pt.py);
    else ctx.lineTo(pt.px, pt.py);
  }
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.lineWidth = lineWidth + 2.4;
  ctx.stroke();

  ctx.lineWidth = lineWidth;
  for (let i = 1; i < points.length; i++) {
    const a = toPx(points[i - 1].lat, points[i - 1].lon);
    const b = toPx(points[i].lat, points[i].lon);
    ctx.beginPath();
    ctx.moveTo(a.px, a.py);
    ctx.lineTo(b.px, b.py);
    ctx.strokeStyle =
      fixedColor ??
      (colorMode === 'speed'
        ? speedToColor(points[i].speedKmh, minSpd, maxSpd)
        : colorMode === 'lean'
          ? leanToColor(points[i].leanDeg)
          : '#2DD4BF');
    ctx.stroke();
  }
  ctx.restore();
}

export function TrackMapCanvas({
  track,
  sample,
  ghost,
  trail,
  overlayRefLap,
  overlayCompareLap,
  corners,
  defaultDualLines = false,
  title = 'Track Map',
  gateWidthMeters = 22,
  hasCompletedLap = false,
  onDropStartFinish,
  onPlaceGate,
  onRotateGate,
  onDeleteGate,
  onResetGates,
  onSaveCustomTrack,
  onCreateLayoutFromLap,
}: TrackMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastViewportRef = useRef<SatelliteViewport | null>(null);

  const [colorMode, setColorMode] = useState<MapColorMode>('speed');
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('satellite');
  const [showDualLines, setShowDualLines] = useState(defaultDualLines);
  const [tileTick, setTileTick] = useState(0);
  const [size, setSize] = useState({ width: 420, height: 320 });

  // Interactive pan/zoom & Follow-Bike camera state
  const [manualView, setManualView] = useState<ViewportOverride | null>(null);
  const [followBike, setFollowBike] = useState(() => track.centerline.length === 0);
  const [followZoom, setFollowZoom] = useState(18.5);
  const followCameraRef = useRef({ followBike, manualView });
  followCameraRef.current = { followBike, manualView };
  const [gateEditorOpen, setGateEditorOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<GatePlacementTool | null>(null);
  const [selectedGateId, setSelectedGateId] = useState<string | null>(null);
  const [hoverPx, setHoverPx] = useState<{ px: number; py: number } | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Interactive track/layout editor state (Shortcut existing loop OR Draw custom route)
  const canShortcutCurrentTrack = track.centerline.length >= 4 && track.mode === 'circuit';
  const [layoutEditorOpen, setLayoutEditorOpen] = useState(false);
  const [layoutMode, setLayoutMode] = useState<'shortcut' | 'draw'>(() =>
    canShortcutCurrentTrack ? 'shortcut' : 'draw',
  );
  const [exitProj, setExitProj] = useState<TrackProjectionPoint | null>(null);
  const [rejoinProj, setRejoinProj] = useState<TrackProjectionPoint | null>(null);
  const [bridgePoints, setBridgePoints] = useState<Array<{ lat: number; lon: number }>>([]);
  const [keepSide, setKeepSide] = useState<ShortcutKeepSide>('auto');
  const [drawnPoints, setDrawnPoints] = useState<Array<{ lat: number; lon: number }>>([]);
  const [drawClosedMode, setDrawClosedMode] = useState<'circuit' | 'point_to_point'>('circuit');
  const [customLayoutName, setCustomLayoutName] = useState('');

  const clearLayoutDraft = useCallback(() => {
    setExitProj(null);
    setRejoinProj(null);
    setBridgePoints([]);
    setKeepSide('auto');
    setDrawnPoints([]);
  }, []);

  const shortcutPreview = useMemo(() => {
    if (!exitProj || !rejoinProj) return null;
    return buildShortcutPreview({
      centerline: track.centerline,
      exit: exitProj,
      rejoin: rejoinProj,
      bridgePoints,
      keepSide,
    });
  }, [track.centerline, exitProj, rejoinProj, bridgePoints, keepSide]);

  const drawnLengthM = useMemo(
    () => Math.round(measurePathMeters(drawnPoints, drawClosedMode === 'circuit')),
    [drawnPoints, drawClosedMode],
  );

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    moved: boolean;
    startCenterLat: number;
    startCenterLon: number;
    startZoom: number;
  } | null>(null);

  // Reset manual pan/zoom and layout draft when switching tracks
  useEffect(() => {
    setManualView(null);
    setFollowBike(track.centerline.length === 0);
    setFollowZoom(18.5);
    setSelectedGateId(null);
    setActiveTool(null);
    setStatusNote(null);
    clearLayoutDraft();
    setLayoutMode(track.centerline.length >= 4 && track.mode === 'circuit' ? 'shortcut' : 'draw');
  }, [track.id, track.centerline.length, track.mode, clearLayoutDraft]);

  const redrawPendingRef = useRef(false);
  const scheduleRedraw = useCallback(() => {
    if (redrawPendingRef.current) return;
    redrawPendingRef.current = true;
    requestAnimationFrame(() => {
      redrawPendingRef.current = false;
      setTileTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Non-passive mouse-wheel zoom on canvas (preserves Follow-Bike tracking when active)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (e: WheelEvent) => {
      const vp = lastViewportRef.current;
      if (!vp) return;
      e.preventDefault();
      const deltaZoom = e.deltaY < 0 ? 0.6 : -0.6;
      if (followCameraRef.current.followBike && !followCameraRef.current.manualView) {
        setFollowZoom((z) => Math.max(11, Math.min(19.6, z + deltaZoom)));
        return;
      }
      setManualView((prev) => {
        const base = prev ?? {
          centerLat: vp.centerLat,
          centerLon: vp.centerLon,
          zoom: vp.idealZoom,
        };
        return {
          ...base,
          zoom: Math.max(10.5, Math.min(19.6, base.zoom + deltaZoom)),
        };
      });
    };
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(size.width * dpr));
    canvas.height = Math.max(1, Math.floor(size.height * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    const originLat = track.originLat;
    const originLon = track.originLon;

    const refTrace =
      overlayRefLap && overlayRefLap.samples.length >= 2 ? overlayRefLap.samples : [];
    const cmpTrace =
      overlayCompareLap && overlayCompareLap.samples.length >= 2
        ? overlayCompareLap.samples
        : [];

    const boundsCoords: Array<{ lat: number; lon: number }> = [
      ...track.centerline,
      ...trail,
      ...refTrace,
      ...cmpTrace,
    ];

    if (sample) {
      boundsCoords.push({ lat: sample.lat, lon: sample.lon });
    }
    for (const g of track.gates) {
      const ep = gateEndpointsLocal(g, originLat, originLon);
      boundsCoords.push(
        localToLatLon(ep.a.x, ep.a.y, originLat, originLon),
        localToLatLon(ep.b.x, ep.b.y, originLat, originLon),
      );
    }
    if (boundsCoords.length === 0 && (track.originLat !== 0 || track.originLon !== 0)) {
      boundsCoords.push({ lat: track.originLat, lon: track.originLon });
    }

    const drawGrid = () => {
      ctx.strokeStyle = 'rgba(163, 163, 163, 0.08)';
      ctx.lineWidth = 1;
      const gridStep = 36;
      for (let x = gridStep; x < size.width; x += gridStep) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size.height);
        ctx.stroke();
      }
      for (let y = gridStep; y < size.height; y += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size.width, y);
        ctx.stroke();
      }
    };

    const autoFollowView: ViewportOverride | null =
      followBike && sample && !manualView
        ? { centerLat: sample.lat, centerLon: sample.lon, zoom: followZoom }
        : null;

    const satViewport = computeSatelliteViewport(
      boundsCoords,
      size.width,
      size.height,
      28,
      manualView ?? autoFollowView,
    );
    lastViewportRef.current = satViewport;

    if (!satViewport) {
      drawGrid();
      ctx.fillStyle = '#737373';
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for GNSS coordinates…', size.width / 2, size.height / 2);
      return;
    }

    // 1. Satellite tiles + grid fallback
    drawGrid();
    let loadedTileCount = 0;

    if (mapLayer === 'satellite') {
      for (const tile of satViewport.tiles) {
        const img = getSatelliteTileImage(tile.z, tile.x, tile.y, scheduleRedraw);
        if (img) {
          ctx.drawImage(img, tile.dx, tile.dy, tile.drawSize + 0.5, tile.drawSize + 0.5);
          loadedTileCount += 1;
        }
      }
      if (loadedTileCount > 0) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
        ctx.fillRect(0, 0, size.width, size.height);
      }
    }

    const toPx = satViewport.toPx;

    // 2. Track Base Ribbon
    if (track.centerline.length >= 2) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      track.centerline.forEach((p, idx) => {
        const { px, py } = toPx(p.lat, p.lon);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (track.mode === 'circuit') ctx.closePath();

      ctx.strokeStyle =
        mapLayer === 'satellite' && loadedTileCount > 0
          ? 'rgba(10, 10, 10, 0.55)'
          : 'rgba(38, 38, 38, 0.95)';
      ctx.lineWidth = mapLayer === 'satellite' && loadedTileCount > 0 ? 7 : 11;
      ctx.stroke();

      ctx.strokeStyle =
        mapLayer === 'satellite' && loadedTileCount > 0
          ? 'rgba(255, 255, 255, 0.45)'
          : 'rgba(163, 163, 163, 0.38)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Dual-Lap Racing Line Overlay
    if ((showDualLines || defaultDualLines) && refTrace.length >= 2) {
      ctx.save();
      ctx.beginPath();
      refTrace.forEach((p, idx) => {
        const { px, py } = toPx(p.lat, p.lon);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    if (cmpTrace.length >= 2) {
      drawColoredTrace(ctx, cmpTrace, toPx, colorMode, 3.6);
    } else if (trail.length >= 2) {
      drawColoredTrace(ctx, trail, toPx, colorMode, 3.8);
    }

    // 4. Timing Gates (Distinct Start, Finish, S/F, and Sector styling + direction arrows)
    for (const gate of track.gates) {
      const ep = gateEndpointsLocal(gate, originLat, originLon);
      const aLL = localToLatLon(ep.a.x, ep.a.y, originLat, originLon);
      const bLL = localToLatLon(ep.b.x, ep.b.y, originLat, originLon);
      const pa = toPx(aLL.lat, aLL.lon);
      const pb = toPx(bLL.lat, bLL.lon);
      const pc = toPx(gate.lat, gate.lon);

      const isSeparateStart = gate.type === 'start_finish' && track.mode === 'point_to_point';
      const isCombinedSf = gate.type === 'start_finish' && track.mode === 'circuit';
      const isFinish = gate.type === 'finish';
      const isSelected = selectedGateId === gate.id;

      ctx.save();

      if (isSelected) {
        ctx.beginPath();
        ctx.arc(pc.px, pc.py, 15, 0, Math.PI * 2);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (isSeparateStart) {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#171717';
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.4;
        ctx.stroke();
      } else if (isFinish) {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#450A0A';
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 3.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
      } else if (isCombinedSf) {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#000000';
        ctx.lineWidth = 5.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#A3A3A3';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
      }

      // Forward crossing direction arrow indicator
      const rad = (gate.bearingDeg * Math.PI) / 180;
      const ax = Math.sin(rad);
      const ay = -Math.cos(rad);
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(pc.px, pc.py);
      ctx.lineTo(pc.px + ax * 13, pc.py + ay * 13);
      ctx.strokeStyle = isSeparateStart
        ? '#FFFFFF'
        : isFinish || isCombinedSf
          ? '#EF4444'
          : '#A3A3A3';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = isSeparateStart
        ? '#FFFFFF'
        : isFinish || isCombinedSf
          ? '#F87171'
          : '#D4D4D4';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 3;
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.strokeText(gate.label, pc.px, pc.py - 12);
      ctx.fillText(gate.label, pc.px, pc.py - 12);
      ctx.restore();
    }

    // 5. Auto-detected Corner Apex Markers
    if (corners && corners.length > 0) {
      corners.forEach((c) => {
        const pt = toPx(c.apexLat, c.apexLon);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#0A0A0A';
        ctx.strokeStyle = c.direction === 'L' ? '#A3A3A3' : '#EF4444';
        ctx.lineWidth = 1.8;
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 8.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(c.label, pt.px, pt.py + 0.5);
        ctx.restore();
      });
    }

    // 6. Ghost Best-Lap Marker
    if (ghost) {
      const gp = toPx(ghost.lat, ghost.lon);
      ctx.save();
      ctx.beginPath();
      ctx.arc(gp.px, gp.py, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(gp.px, gp.py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 7. Live Rider Marker
    if (sample && cmpTrace.length === 0) {
      const rp = toPx(sample.lat, sample.lon);
      const headingRad = (sample.bearingDeg * Math.PI) / 180;

      ctx.save();
      ctx.translate(rp.px, rp.py);
      ctx.rotate(headingRad);

      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.30)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(6.5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-6.5, 6);
      ctx.closePath();
      ctx.fillStyle = '#EF4444';
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.4;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 8. Interactive Layout Editor Preview (Shortcut or Custom Draw)
    if (layoutEditorOpen) {
      if (layoutMode === 'shortcut') {
        if (shortcutPreview) {
          // Skipped straight/section shown faded dashed so bypass cut is obvious
          if (shortcutPreview.skippedCoords.length >= 2) {
            ctx.save();
            ctx.beginPath();
            shortcutPreview.skippedCoords.forEach(([lat, lon], idx) => {
              const p = toPx(lat, lon);
              if (idx === 0) ctx.moveTo(p.px, p.py);
              else ctx.lineTo(p.px, p.py);
            });
            ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
            ctx.lineWidth = 3;
            ctx.setLineDash([5, 5]);
            ctx.stroke();
            ctx.restore();
          }

          // Kept track arc highlighted in Vivid Emerald
          if (shortcutPreview.keptTrackCoords.length >= 2) {
            ctx.save();
            ctx.beginPath();
            shortcutPreview.keptTrackCoords.forEach(([lat, lon], idx) => {
              const p = toPx(lat, lon);
              if (idx === 0) ctx.moveTo(p.px, p.py);
              else ctx.lineTo(p.px, p.py);
            });
            ctx.strokeStyle = '#22C55E';
            ctx.lineWidth = 4.5;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
            ctx.restore();
          }

          // Shortcut bridge (Exit -> intermediate hairpin points -> Rejoin) in Electric Cyan
          if (shortcutPreview.bridgeCoords.length >= 2) {
            ctx.save();
            ctx.beginPath();
            shortcutPreview.bridgeCoords.forEach(([lat, lon], idx) => {
              const p = toPx(lat, lon);
              if (idx === 0) ctx.moveTo(p.px, p.py);
              else ctx.lineTo(p.px, p.py);
            });
            ctx.strokeStyle = '#06B6D4';
            ctx.lineWidth = 4;
            ctx.setLineDash([7, 4]);
            ctx.stroke();
            ctx.restore();
          }
        }

        const drawAnchorPin = (lat: number, lon: number, label: string, color: string) => {
          const p = toPx(lat, lon);
          ctx.save();
          ctx.beginPath();
          ctx.arc(p.px, p.py, 7, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 2;
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 3;
          ctx.font = '700 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.strokeText(label, p.px, p.py - 11);
          ctx.fillText(label, p.px, p.py - 11);
          ctx.restore();
        };

        if (exitProj) drawAnchorPin(exitProj.lat, exitProj.lon, 'EXIT', '#FACC15');
        if (rejoinProj) drawAnchorPin(rejoinProj.lat, rejoinProj.lon, 'JOIN', '#22C55E');
        bridgePoints.forEach((bp, idx) => {
          drawAnchorPin(bp.lat, bp.lon, `${idx + 1}`, '#06B6D4');
        });
      } else if (layoutMode === 'draw' && drawnPoints.length > 0) {
        ctx.save();
        if (drawnPoints.length >= 2) {
          ctx.beginPath();
          drawnPoints.forEach((pt, idx) => {
            const p = toPx(pt.lat, pt.lon);
            if (idx === 0) ctx.moveTo(p.px, p.py);
            else ctx.lineTo(p.px, p.py);
          });
          ctx.strokeStyle = '#06B6D4';
          ctx.lineWidth = 3.5;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();

          if (drawClosedMode === 'circuit' && drawnPoints.length >= 3) {
            const first = toPx(drawnPoints[0].lat, drawnPoints[0].lon);
            const last = toPx(
              drawnPoints[drawnPoints.length - 1].lat,
              drawnPoints[drawnPoints.length - 1].lon,
            );
            ctx.beginPath();
            ctx.moveTo(last.px, last.py);
            ctx.lineTo(first.px, first.py);
            ctx.strokeStyle = 'rgba(6, 182, 212, 0.65)';
            ctx.setLineDash([6, 4]);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
        drawnPoints.forEach((pt, idx) => {
          const p = toPx(pt.lat, pt.lon);
          ctx.beginPath();
          ctx.arc(p.px, p.py, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = idx === 0 ? '#22C55E' : '#06B6D4';
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 1.5;
          ctx.fill();
          ctx.stroke();
        });
        ctx.restore();
      }
    }

    // 9. Placement Crosshair Hover Preview
    if ((activeTool || layoutEditorOpen) && hoverPx) {
      ctx.save();
      ctx.strokeStyle = layoutEditorOpen
        ? '#06B6D4'
        : activeTool === 'start'
          ? '#FFFFFF'
          : activeTool === 'finish'
            ? '#EF4444'
            : activeTool === 'start_finish'
              ? '#F87171'
              : '#A3A3A3';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(hoverPx.px - 18, hoverPx.py);
      ctx.lineTo(hoverPx.px + 18, hoverPx.py);
      ctx.moveTo(hoverPx.px, hoverPx.py - 18);
      ctx.lineTo(hoverPx.px, hoverPx.py + 18);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    track,
    sample,
    ghost,
    trail,
    overlayRefLap,
    overlayCompareLap,
    corners,
    showDualLines,
    defaultDualLines,
    colorMode,
    mapLayer,
    manualView,
    followBike,
    followZoom,
    selectedGateId,
    activeTool,
    layoutEditorOpen,
    layoutMode,
    exitProj,
    rejoinProj,
    bridgePoints,
    shortcutPreview,
    drawnPoints,
    drawClosedMode,
    hoverPx,
    tileTick,
    scheduleRedraw,
    size,
  ]);

  const cycleColorMode = () => {
    setColorMode((prev) => (prev === 'speed' ? 'lean' : prev === 'lean' ? 'sector' : 'speed'));
  };

  const adjustZoom = (delta: number) => {
    const vp = lastViewportRef.current;
    if (!vp) return;
    if (followBike && !manualView) {
      setFollowZoom((z) => Math.max(11, Math.min(19.6, z + delta)));
      return;
    }
    setManualView((prev) => {
      const base = prev ?? {
        centerLat: vp.centerLat,
        centerLon: vp.centerLon,
        zoom: vp.idealZoom,
      };
      return {
        ...base,
        zoom: Math.max(10.5, Math.min(19.6, base.zoom + delta)),
      };
    });
  };

  const toggleFollowBike = () => {
    if (manualView) {
      setManualView(null);
      setFollowBike(true);
      return;
    }
    setFollowBike((prev) => !prev);
  };

  const centerOnMyGps = () => {
    if (!('geolocation' in navigator)) {
      setStatusNote('Browser Geolocation unavailable.');
      return;
    }
    setStatusNote('Centering map on your GPS…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setManualView({
          centerLat: pos.coords.latitude,
          centerLon: pos.coords.longitude,
          zoom: 18.4,
        });
        setStatusNote(null);
      },
      (err) => setStatusNote(`GPS error: ${err.message}`),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 },
    );
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const vp = lastViewportRef.current;
    if (!vp) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      startCenterLat: manualView?.centerLat ?? vp.centerLat,
      startCenterLon: manualView?.centerLon ?? vp.centerLon,
      startZoom: manualView?.zoom ?? vp.idealZoom,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    if (activeTool || layoutEditorOpen) {
      setHoverPx({ px, py });
    }

    const drag = dragRef.current;
    if (!drag || !drag.active) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.hypot(dx, dy) > 5) {
      drag.moved = true;
    }

    if (drag.moved && !activeTool) {
      const tempVp = computeSatelliteViewport([], size.width, size.height, 28, {
        centerLat: drag.startCenterLat,
        centerLon: drag.startCenterLon,
        zoom: drag.startZoom,
      });
      if (tempVp) {
        const nextCenter = tempVp.toLatLon(size.width / 2 - dx, size.height / 2 - dy);
        setManualView({
          centerLat: nextCenter.lat,
          centerLon: nextCenter.lon,
          zoom: drag.startZoom,
        });
      }
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.moved) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const vp = lastViewportRef.current;
    if (!vp) return;

    if (layoutEditorOpen) {
      const { lat, lon } = vp.toLatLon(px, py);
      if (layoutMode === 'shortcut' && canShortcutCurrentTrack) {
        if (!exitProj) {
          const proj = projectPointOntoClosedTrack(lat, lon, track.centerline);
          if (proj) {
            setExitProj(proj);
            setStatusNote('Step 2: Tap where you REJOIN the track.');
          }
          return;
        }
        if (!rejoinProj) {
          const proj = projectPointOntoClosedTrack(lat, lon, track.centerline);
          if (proj) {
            if (haversineMeters(exitProj.lat, exitProj.lon, proj.lat, proj.lon) < 15) {
              setStatusNote('Pick a rejoin point farther from Exit.');
              return;
            }
            setRejoinProj(proj);
            setStatusNote(
              'Optional: tap hairpin apex points between Exit & Rejoin, then Save Layout.',
            );
          }
          return;
        }
        setBridgePoints((prev) => [...prev, { lat, lon }]);
        return;
      }

      if (layoutMode === 'draw') {
        setDrawnPoints((prev) => [...prev, { lat, lon }]);
        return;
      }
    }

    if (activeTool && onPlaceGate) {
      const { lat, lon } = vp.toLatLon(px, py);
      const hadFinish = track.gates.some((g) => g.type === 'finish');
      const placedId = onPlaceGate(activeTool, lat, lon);
      setSelectedGateId(placedId);

      // Smooth RaceChrono workflow: after setting Start without a Finish yet, auto-ready Finish tool
      if (activeTool === 'start' && !hadFinish) {
        setActiveTool('finish');
        setStatusNote('START placed! Now tap the map to place FINISH (or click Done).');
      } else {
        setActiveTool(null);
        setStatusNote(null);
      }
      return;
    }

    // If Gate Editor is open and user clicked near an existing gate, select it for rotate/delete
    if (gateEditorOpen) {
      for (const g of track.gates) {
        const gp = vp.toPx(g.lat, g.lon);
        if (Math.hypot(gp.px - px, gp.py - py) <= 18) {
          setSelectedGateId(g.id);
          return;
        }
      }
    }
  };

  const selectedGate = track.gates.find((g) => g.id === selectedGateId) ?? null;

  const canSaveShortcut = layoutMode === 'shortcut' && Boolean(shortcutPreview && shortcutPreview.loopLengthMeters >= 80);
  const canSaveDrawn =
    layoutMode === 'draw' && drawnPoints.length >= (drawClosedMode === 'circuit' ? 3 : 2);

  const handleSaveEditedLayout = () => {
    if (!onSaveCustomTrack) return;
    if (canSaveShortcut && shortcutPreview) {
      const built = buildShortcutTrackDefinition({
        sourceTrack: track,
        preview: shortcutPreview,
        customName: customLayoutName,
        gateWidthMeters,
      });
      onSaveCustomTrack(built);
      setLayoutEditorOpen(false);
      clearLayoutDraft();
      setCustomLayoutName('');
      setStatusNote(null);
      return;
    }
    if (canSaveDrawn) {
      const built = buildDrawnTrackDefinition({
        coords: drawnPoints.map((p) => [p.lat, p.lon]),
        mode: drawClosedMode,
        customName: customLayoutName,
        gateWidthMeters,
      });
      onSaveCustomTrack(built);
      setLayoutEditorOpen(false);
      clearLayoutDraft();
      setCustomLayoutName('');
      setStatusNote(null);
    }
  };

  return (
    <section
      aria-label={title}
      className="telemetry-panel relative flex min-h-[250px] flex-1 flex-col overflow-hidden rounded-xl"
    >
      {/* Top Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-neutral-800 px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="display-heading font-bold uppercase tracking-wider text-white">
            {title}
          </span>
          <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] font-medium text-neutral-300">
            {track.mode === 'circuit' ? 'Circuit' : 'Point-to-Point'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMapLayer((prev) => (prev === 'satellite' ? 'dark' : 'satellite'))}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              mapLayer === 'satellite'
                ? 'border-neutral-500 bg-neutral-800 text-white'
                : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-neutral-500'
            }`}
            title="Switch between Satellite imagery and Dark grid"
          >
            <Globe className="h-3 w-3" />
            <span>{mapLayer === 'satellite' ? 'Satellite' : 'Dark'}</span>
          </button>

          {overlayRefLap && !defaultDualLines ? (
            <button
              type="button"
              onClick={() => setShowDualLines((prev) => !prev)}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                showDualLines
                  ? 'border-white/50 bg-white/15 text-white'
                  : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-neutral-500'
              }`}
              title="Toggle Reference Lap racing line overlay"
            >
              <Layers className="h-3 w-3" />
              <span>Ref Line</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={toggleFollowBike}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              followBike && !manualView
                ? 'border-red-500 bg-red-600 text-white'
                : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-red-500/50 hover:text-white'
            }`}
            title={
              followBike && !manualView
                ? 'Follow-Bike camera active (zoomed onto rider)'
                : 'Lock satellite camera to follow bike'
            }
            aria-label="Follow bike camera"
          >
            <Navigation className="h-3 w-3" />
            <span>Follow</span>
          </button>

          <button
            type="button"
            onClick={cycleColorMode}
            className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] font-medium text-neutral-200 transition hover:border-red-500/50"
            title="Cycle track trace color mode"
          >
            <Palette className="h-3 w-3 text-red-400" />
            <span className="capitalize">{colorMode}</span>
          </button>

          {onSaveCustomTrack ? (
            <button
              type="button"
              onClick={() => {
                const nextOpen = !layoutEditorOpen;
                setLayoutEditorOpen(nextOpen);
                if (nextOpen) {
                  setGateEditorOpen(false);
                  setActiveTool(null);
                  setCustomLayoutName(
                    canShortcutCurrentTrack ? `${track.name} (Short)` : 'Custom Layout',
                  );
                  setStatusNote(
                    canShortcutCurrentTrack
                      ? 'Step 1: Tap where you LEAVE the track.'
                      : 'Tap map points along your route.',
                  );
                } else {
                  clearLayoutDraft();
                  setStatusNote(null);
                }
              }}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                layoutEditorOpen
                  ? 'border-white bg-neutral-700 text-white'
                  : 'border-neutral-700 bg-neutral-900 text-neutral-200 hover:border-red-500/50'
              }`}
              title="Edit track layout (shortcut a corner/straight, draw custom path, or save lap route)"
            >
              <Route className="h-3 w-3 text-red-400" />
              <span>{layoutEditorOpen ? 'Done Route' : 'Edit Route'}</span>
            </button>
          ) : null}

          {onPlaceGate ? (
            <button
              type="button"
              onClick={() => {
                const nextOpen = !gateEditorOpen;
                setGateEditorOpen(nextOpen);
                if (nextOpen) {
                  setLayoutEditorOpen(false);
                  clearLayoutDraft();
                  setStatusNote(null);
                } else {
                  setActiveTool(null);
                  setStatusNote(null);
                }
              }}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                gateEditorOpen
                  ? 'border-red-500 bg-red-600 text-white'
                  : 'border-red-500/40 bg-red-600/15 text-red-300 hover:bg-red-600/25'
              }`}
              title="Place separate Start, Finish, S/F, or Sector gates directly on the map"
            >
              <Flag className="h-3 w-3" />
              <span>{gateEditorOpen ? 'Done Gates' : 'Edit Gates'}</span>
            </button>
          ) : onDropStartFinish ? (
            <button
              type="button"
              onClick={onDropStartFinish}
              disabled={!sample}
              className="flex items-center gap-1 rounded-md border border-red-500/40 bg-red-600/15 px-2 py-1 text-[11px] font-semibold text-red-300 transition hover:bg-red-600/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Crosshair className="h-3 w-3" />
              <span>Drop S/F</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Interactive Gate Editor Bar */}
      {gateEditorOpen && onPlaceGate ? (
        <div className="space-y-1.5 border-b border-neutral-800 bg-black/90 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTool(activeTool === 'start' ? null : 'start');
                  setStatusNote('Tap anywhere on the map to place START gate.');
                }}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                  activeTool === 'start'
                    ? 'border-white bg-white text-black'
                    : 'border-neutral-500 bg-neutral-800 text-white hover:border-white'
                }`}
              >
                <Play className="h-3 w-3 fill-current" />
                <span>+ Start</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTool(activeTool === 'finish' ? null : 'finish');
                  setStatusNote('Tap anywhere on the map to place FINISH gate.');
                }}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                  activeTool === 'finish'
                    ? 'border-red-400 bg-red-600 text-white'
                    : 'border-red-500/50 bg-red-600/20 text-red-300 hover:bg-red-600/30'
                }`}
              >
                <Flag className="h-3 w-3" />
                <span>+ Finish</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTool(activeTool === 'start_finish' ? null : 'start_finish');
                  setStatusNote('Tap map to place combined S/F circuit gate.');
                }}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                  activeTool === 'start_finish'
                    ? 'border-red-400 bg-red-600 text-white'
                    : 'border-neutral-600 bg-neutral-900 text-neutral-200 hover:border-red-500/50'
                }`}
              >
                <Crosshair className="h-3 w-3" />
                <span>+ S/F</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTool(activeTool === 'sector' ? null : 'sector');
                  setStatusNote('Tap map to add a Sector split line.');
                }}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                  activeTool === 'sector'
                    ? 'border-neutral-300 bg-neutral-700 text-white'
                    : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-neutral-500'
                }`}
              >
                <Plus className="h-3 w-3" />
                <span>Sector</span>
              </button>

              {activeTool && sample ? (
                <button
                  type="button"
                  onClick={() => {
                    const placedId = onPlaceGate(activeTool, sample.lat, sample.lon);
                    setSelectedGateId(placedId);
                    setActiveTool(null);
                    setStatusNote(null);
                  }}
                  className="rounded-md border border-neutral-600 bg-neutral-800 px-2 py-1 font-semibold text-white hover:bg-neutral-700"
                >
                  Drop at GPS
                </button>
              ) : null}
            </div>

            {onResetGates ? (
              <button
                type="button"
                onClick={() => {
                  onResetGates();
                  setSelectedGateId(null);
                  setActiveTool(null);
                  setStatusNote(null);
                }}
                className="rounded-md border border-neutral-700 px-2 py-1 text-[10px] font-semibold text-neutral-400 hover:border-neutral-500 hover:text-white"
              >
                Reset Gates
              </button>
            ) : null}
          </div>

          {/* Gate Pills & Rotate / Delete Controls */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1">
              {track.gates.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGateId(g.id === selectedGateId ? null : g.id)}
                  className={`tabular-telemetry rounded border px-1.5 py-0.5 text-[10px] font-bold transition ${
                    selectedGateId === g.id
                      ? 'border-red-500 bg-red-600/20 text-red-200'
                      : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-neutral-500'
                  }`}
                >
                  {g.label} ({Math.round(g.bearingDeg)}°)
                </button>
              ))}
            </div>

            {selectedGate && onRotateGate && onDeleteGate ? (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onRotateGate(selectedGate.id, -15)}
                  className="flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200 hover:border-neutral-500"
                  title="Rotate gate -15°"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> 15°
                </button>
                <button
                  type="button"
                  onClick={() => onRotateGate(selectedGate.id, 15)}
                  className="flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200 hover:border-neutral-500"
                  title="Rotate gate +15°"
                >
                  <RotateCw className="h-2.5 w-2.5" /> 15°
                </button>
                <button
                  type="button"
                  onClick={() => onRotateGate(selectedGate.id, 180)}
                  className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] font-semibold text-neutral-200 hover:border-neutral-500"
                  title="Flip direction 180°"
                >
                  Flip
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteGate(selectedGate.id);
                    setSelectedGateId(null);
                  }}
                  className="rounded border border-red-500/50 bg-red-600/20 p-1 text-red-300 hover:bg-red-600/30"
                  title={`Remove ${selectedGate.label}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Interactive Route / Layout Editor Bar */}
      {layoutEditorOpen && onSaveCustomTrack ? (
        <div className="space-y-2 border-b border-neutral-800 bg-black/95 px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {canShortcutCurrentTrack ? (
                <button
                  type="button"
                  onClick={() => {
                    setLayoutMode('shortcut');
                    clearLayoutDraft();
                    setStatusNote('Step 1: Tap where you LEAVE the track.');
                  }}
                  className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                    layoutMode === 'shortcut'
                      ? 'border-red-500 bg-red-600 text-white'
                      : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:text-white'
                  }`}
                >
                  <Scissors className="h-3 w-3" />
                  <span>Shortcut Track</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  setLayoutMode('draw');
                  clearLayoutDraft();
                  setStatusNote('Tap points on the satellite map to trace your layout.');
                }}
                className={`flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                  layoutMode === 'draw'
                    ? 'border-red-500 bg-red-600 text-white'
                    : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:text-white'
                }`}
              >
                <Route className="h-3 w-3" />
                <span>Draw New</span>
              </button>

              {hasCompletedLap && onCreateLayoutFromLap ? (
                <button
                  type="button"
                  onClick={() => {
                    onCreateLayoutFromLap();
                    setLayoutEditorOpen(false);
                    clearLayoutDraft();
                    setStatusNote(null);
                  }}
                  className="flex items-center gap-1 rounded-md border border-neutral-600 bg-neutral-800 px-2 py-1 font-semibold text-white hover:border-red-500/50"
                  title="Save latest recorded lap trace as a reusable custom layout"
                >
                  <Play className="h-3 w-3 fill-current text-red-400" />
                  <span>Use Last Lap</span>
                </button>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {layoutMode === 'shortcut' && shortcutPreview ? (
                <button
                  type="button"
                  onClick={() =>
                    setKeepSide((prev) =>
                      (prev === 'auto' ? shortcutPreview.resolvedSide : prev) === 'b_to_a'
                        ? 'a_to_b'
                        : 'b_to_a',
                    )
                  }
                  className="flex items-center gap-1 rounded-md border border-neutral-600 bg-neutral-900 px-2 py-1 font-semibold text-white hover:border-red-500/50"
                  title="Flip which half of the circuit is kept vs bypassed"
                >
                  <ArrowLeftRight className="h-3 w-3 text-red-400" />
                  <span>Flip Cut</span>
                </button>
              ) : null}

              {layoutMode === 'draw' ? (
                <button
                  type="button"
                  onClick={() =>
                    setDrawClosedMode((m) => (m === 'circuit' ? 'point_to_point' : 'circuit'))
                  }
                  className="rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 font-semibold text-neutral-200 hover:border-neutral-500"
                >
                  {drawClosedMode === 'circuit' ? 'Circuit Loop' : 'Point-to-Point'}
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => {
                  if (layoutMode === 'shortcut') {
                    if (bridgePoints.length > 0) {
                      setBridgePoints((p) => p.slice(0, -1));
                    } else if (rejoinProj) {
                      setRejoinProj(null);
                      setStatusNote('Step 2: Tap where you REJOIN the track.');
                    } else if (exitProj) {
                      setExitProj(null);
                      setStatusNote('Step 1: Tap where you LEAVE the track.');
                    }
                  } else {
                    setDrawnPoints((p) => p.slice(0, -1));
                  }
                }}
                disabled={
                  layoutMode === 'shortcut' ? !exitProj : drawnPoints.length === 0
                }
                className="flex items-center gap-1 rounded-md border border-neutral-700 px-2 py-1 text-neutral-300 hover:text-white disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3" />
                <span>Undo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  clearLayoutDraft();
                  setStatusNote(
                    layoutMode === 'shortcut'
                      ? 'Step 1: Tap where you LEAVE the track.'
                      : 'Tap points on the satellite map to trace your layout.',
                  );
                }}
                className="rounded-md border border-neutral-700 px-2 py-1 text-neutral-400 hover:text-white"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Name + Save + Live Metrics Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="tabular-telemetry text-neutral-300">
              {layoutMode === 'shortcut' ? (
                shortcutPreview ? (
                  <span>
                    Cut preview:{' '}
                    <strong className="text-white">{shortcutPreview.loopLengthMeters} m</strong>
                    {track.lengthMeters > 0 ? ` (was ${track.lengthMeters} m)` : ''} •{' '}
                    {bridgePoints.length} apex pts
                  </span>
                ) : (
                  <span className="text-neutral-400">
                    {!exitProj
                      ? '1. Tap track turn-off point'
                      : '2. Tap track rejoin point to bypass skipped straight'}
                  </span>
                )
              ) : (
                <span>
                  {drawnPoints.length} points •{' '}
                  <strong className="text-white">{drawnLengthM} m</strong>
                </span>
              )}
            </div>

            <div className="flex flex-1 flex-wrap items-center justify-end gap-1.5 sm:flex-none">
              <input
                type="text"
                value={customLayoutName}
                onChange={(e) => setCustomLayoutName(e.target.value)}
                placeholder="Custom layout name"
                className="w-40 rounded-md border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
              />
              <button
                type="button"
                disabled={!(canSaveShortcut || canSaveDrawn)}
                onClick={handleSaveEditedLayout}
                className="flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-red-500 disabled:opacity-40"
              >
                <Save className="h-3 w-3" />
                <span>Save Layout</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Canvas Viewport */}
      <div ref={containerRef} className="relative min-h-[220px] w-full flex-1 bg-black">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerLeave={() => setHoverPx(null)}
          className={`block h-full w-full touch-none ${
            activeTool || layoutEditorOpen
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Active Placement Instruction Pill */}
        {activeTool || statusNote ? (
          <div className="absolute top-2.5 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-red-500/50 bg-black/90 px-3 py-1 text-[11px] font-semibold text-white shadow-lg backdrop-blur-sm">
            <span>{statusNote || `Tap map to place ${activeTool?.toUpperCase()}`}</span>
            <button
              type="button"
              onClick={() => {
                setActiveTool(null);
                if (layoutEditorOpen) {
                  clearLayoutDraft();
                }
                setStatusNote(null);
              }}
              className="inline-flex items-center gap-0.5 rounded-full bg-neutral-800 px-2 py-0.5 text-[10px] text-white hover:bg-neutral-700"
            >
              <Check className="h-2.5 w-2.5" /> {layoutEditorOpen ? 'Reset' : 'Cancel'}
            </button>
          </div>
        ) : null}

        {/* Follow-Bike Unlisted Track Status & One-Tap Conversion */}
        {track.centerline.length === 0 && onSaveCustomTrack ? (
          trail.length >= 12 ? (
            <button
              type="button"
              onClick={() => {
                const mapped = buildTrackFromBreadcrumbTrail({
                  sourceTrack: track,
                  trail,
                  gateWidthMeters,
                });
                if (mapped) {
                  onSaveCustomTrack(mapped);
                  setManualView(null);
                }
              }}
              className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-lg border border-red-500/70 bg-black/90 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-lg backdrop-blur-xs transition hover:bg-red-600"
              title="Convert the GPS path you just rode under satellite view into a saved track layout"
            >
              <Route className="h-3.5 w-3.5 text-red-400" />
              <span>
                Save Ridden Track ({Math.round(measurePathMeters(trail, false))} m)
              </span>
            </button>
          ) : (
            <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-black/85 px-2.5 py-1 text-[10px] font-semibold text-neutral-200 backdrop-blur-xs">
              <Navigation className="h-3 w-3 text-red-400" />
              <span>
                {trail.length > 0
                  ? `Mapping Track (${trail.length}/12 pts)…`
                  : 'Open Track • Follow-Bike Live — Ride to map path'}
              </span>
            </div>
          )
        ) : null}

        {/* Zoom / Pan Reset / My GPS Map Controls */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => adjustZoom(0.7)}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-black/85 text-white backdrop-blur-xs hover:border-red-500/50"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(-0.7)}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-black/85 text-white backdrop-blur-xs hover:border-red-500/50"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          {manualView ? (
            <button
              type="button"
              onClick={() => {
                setManualView(null);
                if (track.centerline.length > 0) setFollowBike(false);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-red-500/60 bg-black/85 text-red-400 backdrop-blur-xs hover:border-red-400"
              title="Fit track to screen"
              aria-label="Fit track"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={centerOnMyGps}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-neutral-700 bg-black/85 text-red-400 backdrop-blur-xs hover:border-red-500/60"
            title="Center map on my current GPS location"
            aria-label="Center map on GPS"
          >
            <LocateFixed className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bottom Legend Overlay */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 flex flex-wrap items-center gap-2.5 rounded-md bg-black/85 px-2 py-1 text-[10px] font-medium text-neutral-300 backdrop-blur-sm">
          {colorMode === 'speed' ? (
            <span className="flex items-center gap-1">
              <span>Slow</span>
              <span
                className="h-1.5 w-12 rounded-full"
                style={{
                  background: 'linear-gradient(90deg, #3B82F6 0%, #06B6D4 35%, #22C55E 68%, #FACC15 100%)',
                }}
              />
              <span>Fast</span>
            </span>
          ) : colorMode === 'lean' ? (
            <span className="flex items-center gap-1">
              <span>0°</span>
              <span
                className="h-1.5 w-12 rounded-full"
                style={{
                  background: 'linear-gradient(90deg, #38BDF8 0%, #10B981 50%, #FACC15 100%)',
                }}
              />
              <span>45°+</span>
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-1.5 w-4 rounded-full bg-teal-400" /> Trace
            </span>
          )}
          {overlayCompareLap ? (
            <span className="flex items-center gap-1">
              Compare L{overlayCompareLap.lapNumber}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-red-500" /> You
            </span>
          )}
          {(showDualLines || defaultDualLines) && overlayRefLap ? (
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 border-t border-dashed border-white" /> Ref L
              {overlayRefLap.lapNumber}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-white" /> Ghost
            </span>
          )}
          {track.mode === 'point_to_point' ? (
            <>
              <span className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-white" /> Start
              </span>
              <span className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-red-500" /> Finish
              </span>
            </>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 bg-white" /> S/F
            </span>
          )}
          {corners && corners.length > 0 ? (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full border border-red-500 bg-neutral-900" /> Corners
            </span>
          ) : null}
        </div>

        {mapLayer === 'satellite' ? (
          <div className="pointer-events-none absolute right-2 bottom-2 rounded bg-black/80 px-1.5 py-0.5 text-[9px] text-neutral-400">
            Esri World Imagery
          </div>
        ) : null}
      </div>
    </section>
  );
}
