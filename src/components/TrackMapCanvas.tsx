import { Crosshair, Globe, Layers, Palette } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { gateEndpointsLocal, localToLatLon } from '../engine/geo';
import { computeSatelliteViewport, getSatelliteTileImage } from '../engine/mapTiles';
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
}: TrackMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [colorMode, setColorMode] = useState<MapColorMode>('speed');
  const [mapLayer, setMapLayer] = useState<MapLayerMode>('satellite');
  const [showDualLines, setShowDualLines] = useState(defaultDualLines);
  const [tileTick, setTileTick] = useState(0);
  const [size, setSize] = useState({ width: 420, height: 320 });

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

    if (boundsCoords.length === 0) {
      drawGrid();
      ctx.fillStyle = '#64748B';
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for GNSS coordinates…', size.width / 2, size.height / 2);
      return;
    }

    const satViewport = computeSatelliteViewport(boundsCoords, size.width, size.height, 28);
    if (!satViewport) {
      drawGrid();
      return;
    }

    // 1. Render Satellite Imagery (with dark grid underneath while loading / offline)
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
        // Subtle dark scrim so telemetry speed/lean traces & gates maintain strong contrast
        ctx.fillStyle = 'rgba(8, 10, 13, 0.28)';
        ctx.fillRect(0, 0, size.width, size.height);
      }
    }

    const toPx = satViewport.toPx;

    // 2. Track Base Ribbon (subtle guide on satellite; full ribbon on dark grid)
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

    // 3. Dual-Lap Racing Line Overlay (Reference Lap + Compare/Live Trail)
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

    // 4. Timing Gates (S/F Checkered + Sectors)
    for (const gate of track.gates) {
      const ep = gateEndpointsLocal(gate, originLat, originLon);
      const aLL = localToLatLon(ep.a.x, ep.a.y, originLat, originLon);
      const bLL = localToLatLon(ep.b.x, ep.b.y, originLat, originLon);
      const pa = toPx(aLL.lat, aLL.lon);
      const pb = toPx(bLL.lat, bLL.lon);
      const pc = toPx(gate.lat, gate.lon);

      const isStartFinish = gate.type === 'start_finish' || gate.type === 'finish';
      ctx.save();
      if (isStartFinish) {
        // High-contrast checkered S/F bar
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

      ctx.fillStyle = isStartFinish ? '#F59E0B' : '#38BDF8';
      ctx.strokeStyle = '#080A0D';
      ctx.lineWidth = 3;
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.strokeText(gate.label, pc.px, pc.py - 10);
      ctx.fillText(gate.label, pc.px, pc.py - 10);
      ctx.restore();
    }

    // 5. Auto-detected Corner Apex Markers (T1, T2, ...)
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

    // 7. Live Rider Marker + Heading Arrow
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
    tileTick,
    scheduleRedraw,
    size,
  ]);

  const cycleColorMode = () => {
    setColorMode((prev) => (prev === 'speed' ? 'lean' : prev === 'lean' ? 'sector' : 'speed'));
  };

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

          {onDropStartFinish ? (
            <button
              type="button"
              onClick={onDropStartFinish}
              disabled={!sample}
              className="flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
              title="Set Start/Finish line at current GNSS position"
            >
              <Crosshair className="h-3 w-3" />
              <span>Drop S/F</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Canvas Viewport */}
      <div ref={containerRef} className="relative min-h-[210px] w-full flex-1 bg-[#070A0F]">
        <canvas ref={canvasRef} className="block h-full w-full" />

        {/* Bottom Legend Overlay */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 flex flex-wrap items-center gap-3 rounded-md bg-slate-950/80 px-2 py-1 text-[10px] font-medium text-slate-300 backdrop-blur-sm">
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
              <span className="h-2 w-2 rounded-full bg-fuchsia-400" /> Ghost Best
            </span>
          )}
          <span className="flex items-center gap-1">
            <span className="h-0.5 w-3 bg-white" /> S/F
          </span>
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
