import {
  Check,
  Crosshair,
  Flag,
  Globe,
  Layers,
  LocateFixed,
  Maximize2,
  Minus,
  Palette,
  Play,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { GatePlacementTool } from '../engine/gatePlacement';
import { gateEndpointsLocal, localToLatLon } from '../engine/geo';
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
  onDropStartFinish?: () => void;
  onPlaceGate?: (kind: GatePlacementTool, lat: number, lon: number) => string;
  onRotateGate?: (gateId: string, deltaDeg: number) => void;
  onDeleteGate?: (gateId: string) => void;
  onResetGates?: () => void;
}

function speedToColor(speedKmh: number): string {
  const t = Math.max(0, Math.min(1, (speedKmh - 20) / 55));
  if (t < 0.5) {
    const k = t * 2;
    const r = Math.round(239 + (245 - 239) * k);
    const g = Math.round(68 + (158 - 68) * k);
    const b = Math.round(68 + (11 - 68) * k);
    return `rgb(${r},${g},${b})`;
  }
  const k = (t - 0.5) * 2;
  const r = Math.round(245 + (16 - 245) * k);
  const g = Math.round(158 + (185 - 158) * k);
  const b = Math.round(11 + (129 - 11) * k);
  return `rgb(${r},${g},${b})`;
}

function leanToColor(leanDeg: number): string {
  const absL = Math.abs(leanDeg);
  if (absL > 34) return '#F97316';
  if (absL > 20) return '#F59E0B';
  return '#38BDF8';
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
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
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
        ? speedToColor(points[i].speedKmh)
        : colorMode === 'lean'
          ? leanToColor(points[i].leanDeg)
          : '#38BDF8');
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
  onDropStartFinish,
  onPlaceGate,
  onRotateGate,
  onDeleteGate,
  onResetGates,
}: TrackMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastViewportRef = useRef<SatelliteViewport | null>(null);

  const [colorMode, setColorMode] = useState<MapColorMode>('speed');
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('satellite');
  const [showDualLines, setShowDualLines] = useState(defaultDualLines);
  const [tileTick, setTileTick] = useState(0);
  const [size, setSize] = useState({ width: 420, height: 320 });

  // Interactive pan/zoom & gate placement state
  const [manualView, setManualView] = useState<ViewportOverride | null>(null);
  const [gateEditorOpen, setGateEditorOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<GatePlacementTool | null>(null);
  const [selectedGateId, setSelectedGateId] = useState<string | null>(null);
  const [hoverPx, setHoverPx] = useState<{ px: number; py: number } | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    moved: boolean;
    startCenterLat: number;
    startCenterLon: number;
    startZoom: number;
  } | null>(null);

  // Reset manual pan/zoom when switching tracks
  useEffect(() => {
    setManualView(null);
    setSelectedGateId(null);
    setActiveTool(null);
    setStatusNote(null);
  }, [track.id]);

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

  // Non-passive mouse-wheel zoom on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const handleWheel = (e: WheelEvent) => {
      const vp = lastViewportRef.current;
      if (!vp) return;
      e.preventDefault();
      const deltaZoom = e.deltaY < 0 ? 0.6 : -0.6;
      setManualView((prev) => {
        const base = prev ?? {
          centerLat: vp.centerLat,
          centerLon: vp.centerLon,
          zoom: vp.idealZoom,
        };
        return {
          ...base,
          zoom: Math.max(10.5, Math.min(18.8, base.zoom + deltaZoom)),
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
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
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

    const satViewport = computeSatelliteViewport(
      boundsCoords,
      size.width,
      size.height,
      28,
      manualView,
    );
    lastViewportRef.current = satViewport;

    if (!satViewport) {
      drawGrid();
      ctx.fillStyle = '#64748B';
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
        ctx.fillStyle = 'rgba(8, 10, 13, 0.28)';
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
          ? 'rgba(15, 23, 42, 0.45)'
          : 'rgba(30, 41, 59, 0.95)';
      ctx.lineWidth = mapLayer === 'satellite' && loadedTileCount > 0 ? 7 : 11;
      ctx.stroke();

      ctx.strokeStyle =
        mapLayer === 'satellite' && loadedTileCount > 0
          ? 'rgba(248, 250, 252, 0.45)'
          : 'rgba(148, 163, 184, 0.35)';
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
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.92)';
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
        ctx.strokeStyle = '#FBBF24';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (isSeparateStart) {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#064E3B';
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 3.4;
        ctx.stroke();
      } else if (isFinish) {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#881337';
        ctx.lineWidth = 6;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#F43F5E';
        ctx.lineWidth = 3.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
      } else if (isCombinedSf) {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#090D14';
        ctx.lineWidth = 5.5;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#F8FAFC';
        ctx.lineWidth = 3.2;
        ctx.setLineDash([4, 4]);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(pa.px, pa.py);
        ctx.lineTo(pb.px, pb.py);
        ctx.strokeStyle = '#38BDF8';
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
        ? '#34D399'
        : isFinish
          ? '#FB7185'
          : isCombinedSf
            ? '#FBBF24'
            : '#38BDF8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = isSeparateStart
        ? '#34D399'
        : isFinish
          ? '#FB7185'
          : isCombinedSf
            ? '#F59E0B'
            : '#38BDF8';
      ctx.strokeStyle = '#080A0D';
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
        ctx.fillStyle = '#0B111C';
        ctx.strokeStyle = c.direction === 'L' ? '#38BDF8' : '#F59E0B';
        ctx.lineWidth = 1.8;
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#F8FAFC';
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
      ctx.fillStyle = 'rgba(217, 70, 239, 0.3)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(gp.px, gp.py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#E879F9';
      ctx.strokeStyle = '#090D14';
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
      ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -8.5);
      ctx.lineTo(6.5, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-6.5, 6);
      ctx.closePath();
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#080A0D';
      ctx.lineWidth = 1.6;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 8. Placement Crosshair Hover Preview
    if (activeTool && hoverPx) {
      ctx.save();
      ctx.strokeStyle =
        activeTool === 'start'
          ? '#10B981'
          : activeTool === 'finish'
            ? '#F43F5E'
            : activeTool === 'start_finish'
              ? '#F59E0B'
              : '#38BDF8';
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
    selectedGateId,
    activeTool,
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
    setManualView((prev) => {
      const base = prev ?? {
        centerLat: vp.centerLat,
        centerLon: vp.centerLon,
        zoom: vp.idealZoom,
      };
      return {
        ...base,
        zoom: Math.max(10.5, Math.min(18.8, base.zoom + delta)),
      };
    });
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
          zoom: 16.5,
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
    if (activeTool) {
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

  return (
    <section
      aria-label={title}
      className="telemetry-panel relative flex min-h-[250px] flex-1 flex-col overflow-hidden rounded-xl"
    >
      {/* Top Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-slate-800/80 px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="display-heading font-bold uppercase tracking-wider text-slate-300">
            {title}
          </span>
          <span className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
            {track.mode === 'circuit' ? 'Circuit' : 'Point-to-Point'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMapLayer((prev) => (prev === 'satellite' ? 'dark' : 'satellite'))}
            className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
              mapLayer === 'satellite'
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-slate-500'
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
                  ? 'border-fuchsia-500/50 bg-fuchsia-500/15 text-fuchsia-200'
                  : 'border-slate-700/80 bg-slate-900/90 text-slate-300 hover:border-slate-500'
              }`}
              title="Toggle Reference Lap racing line overlay"
            >
              <Layers className="h-3 w-3" />
              <span>Ref Line</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={cycleColorMode}
            className="flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900/90 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:border-amber-500/40"
            title="Cycle track trace color mode"
          >
            <Palette className="h-3 w-3 text-amber-400" />
            <span className="capitalize">{colorMode}</span>
          </button>

          {onPlaceGate ? (
            <button
              type="button"
              onClick={() => {
                setGateEditorOpen((prev) => !prev);
                if (gateEditorOpen) {
                  setActiveTool(null);
                  setStatusNote(null);
                }
              }}
              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                gateEditorOpen
                  ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                  : 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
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
              className="flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Crosshair className="h-3 w-3" />
              <span>Drop S/F</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Interactive Gate Editor Bar */}
      {gateEditorOpen && onPlaceGate ? (
        <div className="space-y-1.5 border-b border-slate-800/80 bg-slate-950/90 px-3 py-2 text-[11px]">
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
                    ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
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
                    ? 'border-rose-400 bg-rose-500 text-white'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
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
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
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
                    ? 'border-sky-400 bg-sky-500 text-slate-950'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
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
                  className="rounded-md border border-slate-600 bg-slate-800 px-2 py-1 font-semibold text-white hover:bg-slate-700"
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
                className="rounded-md border border-slate-700 px-2 py-1 text-[10px] font-semibold text-slate-400 hover:border-slate-500 hover:text-slate-200"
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
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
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
                  className="flex items-center gap-0.5 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 hover:border-slate-500"
                  title="Rotate gate -15°"
                >
                  <RotateCcw className="h-2.5 w-2.5" /> 15°
                </button>
                <button
                  type="button"
                  onClick={() => onRotateGate(selectedGate.id, 15)}
                  className="flex items-center gap-0.5 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 hover:border-slate-500"
                  title="Rotate gate +15°"
                >
                  <RotateCw className="h-2.5 w-2.5" /> 15°
                </button>
                <button
                  type="button"
                  onClick={() => onRotateGate(selectedGate.id, 180)}
                  className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-slate-200 hover:border-slate-500"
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
                  className="rounded border border-rose-500/40 bg-rose-500/15 p-1 text-rose-300 hover:bg-rose-500/25"
                  title={`Remove ${selectedGate.label}`}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Canvas Viewport */}
      <div ref={containerRef} className="relative min-h-[220px] w-full flex-1 bg-[#070A0F]">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerLeave={() => setHoverPx(null)}
          className={`block h-full w-full touch-none ${
            activeTool ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
          }`}
        />

        {/* Active Placement Instruction Pill */}
        {activeTool || statusNote ? (
          <div className="absolute top-2.5 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/50 bg-slate-950/90 px-3 py-1 text-[11px] font-semibold text-amber-200 shadow-lg backdrop-blur-sm">
            <span>{statusNote || `Tap map to place ${activeTool?.toUpperCase()}`}</span>
            <button
              type="button"
              onClick={() => {
                setActiveTool(null);
                setStatusNote(null);
              }}
              className="inline-flex items-center gap-0.5 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-white hover:bg-slate-700"
            >
              <Check className="h-2.5 w-2.5" /> Cancel
            </button>
          </div>
        ) : null}

        {/* Zoom / Pan Reset / My GPS Map Controls */}
        <div className="absolute top-2.5 right-2.5 flex flex-col gap-1">
          <button
            type="button"
            onClick={() => adjustZoom(0.7)}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-slate-950/85 text-slate-200 backdrop-blur-xs hover:border-slate-500"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => adjustZoom(-0.7)}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-slate-950/85 text-slate-200 backdrop-blur-xs hover:border-slate-500"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          {manualView ? (
            <button
              type="button"
              onClick={() => setManualView(null)}
              className="flex h-7 w-7 items-center justify-center rounded-md border border-amber-500/50 bg-slate-950/85 text-amber-300 backdrop-blur-xs hover:border-amber-400"
              title="Fit track to screen"
              aria-label="Fit track"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={centerOnMyGps}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-slate-950/85 text-emerald-300 backdrop-blur-xs hover:border-emerald-500/60"
            title="Center map on my current GPS location"
            aria-label="Center map on GPS"
          >
            <LocateFixed className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bottom Legend Overlay */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 flex flex-wrap items-center gap-2.5 rounded-md bg-slate-950/80 px-2 py-1 text-[10px] font-medium text-slate-300 backdrop-blur-sm">
          {overlayCompareLap ? (
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 bg-amber-400" /> Compare L{overlayCompareLap.lapNumber}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> You
            </span>
          )}
          {(showDualLines || defaultDualLines) && overlayRefLap ? (
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 border-t border-dashed border-fuchsia-400" /> Ref L
              {overlayRefLap.lapNumber}
            </span>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-fuchsia-400" /> Ghost
            </span>
          )}
          {track.mode === 'point_to_point' ? (
            <>
              <span className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-emerald-400" /> Start
              </span>
              <span className="flex items-center gap-1">
                <span className="h-0.5 w-3 bg-rose-400" /> Finish
              </span>
            </>
          ) : (
            <span className="flex items-center gap-1">
              <span className="h-0.5 w-3 bg-white" /> S/F
            </span>
          )}
          {corners && corners.length > 0 ? (
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full border border-amber-400 bg-slate-900" /> Corners
            </span>
          ) : null}
        </div>

        {mapLayer === 'satellite' ? (
          <div className="pointer-events-none absolute right-2 bottom-2 rounded bg-slate-950/75 px-1.5 py-0.5 text-[9px] text-slate-400">
            Esri World Imagery
          </div>
        ) : null}
      </div>
    </section>
  );
}
