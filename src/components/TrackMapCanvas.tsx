import { Crosshair, Layers, Palette } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { gateEndpointsLocal, latLonToLocal } from '../engine/geo';
import type { BreadcrumbPoint } from '../hooks/useTelemetrySession';
import type {
  GhostPosition,
  LapRecord,
  LapReferencePoint,
  MapColorMode,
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
  points: Array<{ x: number; y: number; speedKmh: number; leanDeg: number }>,
  toPx: (x: number, y: number) => { px: number; py: number },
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
    const a = toPx(points[i - 1].x, points[i - 1].y);
    const b = toPx(points[i].x, points[i].y);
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

function mapSamplesToLocal(
  samples: LapReferencePoint[],
  originLat: number,
  originLon: number,
) {
  return samples.map((pt) => ({
    ...latLonToLocal(pt.lat, pt.lon, originLat, originLon),
    speedKmh: pt.speedKmh,
    leanDeg: pt.leanDeg,
  }));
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
  const [showDualLines, setShowDualLines] = useState(defaultDualLines);
  const [size, setSize] = useState({ width: 420, height: 320 });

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

    // Subtle telemetry grid background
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

    const originLat = track.originLat;
    const originLon = track.originLon;

    const centerlineLocal = track.centerline.map((pt) =>
      latLonToLocal(pt.lat, pt.lon, originLat, originLon),
    );
    const trailLocal = trail.map((pt) => ({
      ...latLonToLocal(pt.lat, pt.lon, originLat, originLon),
      speedKmh: pt.speedKmh,
      leanDeg: pt.leanDeg,
    }));

    const refLocal =
      overlayRefLap && overlayRefLap.samples.length >= 2
        ? mapSamplesToLocal(overlayRefLap.samples, originLat, originLon)
        : [];
    const cmpLocal =
      overlayCompareLap && overlayCompareLap.samples.length >= 2
        ? mapSamplesToLocal(overlayCompareLap.samples, originLat, originLon)
        : [];

    const allBoundsPts: Array<{ x: number; y: number }> = [
      ...centerlineLocal,
      ...trailLocal,
      ...refLocal,
      ...cmpLocal,
    ];

    if (sample) {
      allBoundsPts.push(latLonToLocal(sample.lat, sample.lon, originLat, originLon));
    }
    for (const g of track.gates) {
      const ep = gateEndpointsLocal(g, originLat, originLon);
      allBoundsPts.push(ep.a, ep.b);
    }

    if (allBoundsPts.length === 0) {
      ctx.fillStyle = '#64748B';
      ctx.font = '600 13px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Waiting for GNSS coordinates…', size.width / 2, size.height / 2);
      return;
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of allBoundsPts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const spanX = Math.max(40, maxX - minX);
    const spanY = Math.max(40, maxY - minY);
    const pad = 28;
    const drawW = Math.max(20, size.width - pad * 2);
    const drawH = Math.max(20, size.height - pad * 2);
    const scale = Math.min(drawW / spanX, drawH / spanY);
    const offsetX = size.width / 2 - ((minX + maxX) / 2) * scale;
    const offsetY = size.height / 2 + ((minY + maxY) / 2) * scale;

    const toPx = (x: number, y: number) => ({
      px: offsetX + x * scale,
      py: offsetY - y * scale,
    });

    // 1. Track base ribbon (if circuit/route exists)
    if (centerlineLocal.length >= 2) {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      centerlineLocal.forEach((p, idx) => {
        const { px, py } = toPx(p.x, p.y);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (track.mode === 'circuit') ctx.closePath();

      ctx.strokeStyle = 'rgba(30, 41, 59, 0.95)';
      ctx.lineWidth = 11;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // 2. Dual-Lap Racing Line Overlay (Reference Lap + Compare/Live Trail)
    if ((showDualLines || defaultDualLines) && refLocal.length >= 2) {
      ctx.save();
      ctx.beginPath();
      refLocal.forEach((p, idx) => {
        const { px, py } = toPx(p.x, p.y);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.85)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    if (cmpLocal.length >= 2) {
      drawColoredTrace(ctx, cmpLocal, toPx, colorMode, 3.6);
    } else if (trailLocal.length >= 2) {
      drawColoredTrace(ctx, trailLocal, toPx, colorMode, 3.8);
    }

    // 3. Timing Gates (S/F + Sectors)
    for (const gate of track.gates) {
      const ep = gateEndpointsLocal(gate, originLat, originLon);
      const pa = toPx(ep.a.x, ep.a.y);
      const pb = toPx(ep.b.x, ep.b.y);
      const pc = toPx(ep.center.x, ep.center.y);

      const isStartFinish = gate.type === 'start_finish' || gate.type === 'finish';
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(pa.px, pa.py);
      ctx.lineTo(pb.px, pb.py);
      ctx.strokeStyle = isStartFinish ? '#F8FAFC' : '#38BDF8';
      ctx.lineWidth = isStartFinish ? 3.5 : 2.2;
      if (!isStartFinish) ctx.setLineDash([4, 3]);
      ctx.stroke();

      ctx.fillStyle = isStartFinish ? '#F59E0B' : '#0EA5E9';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(gate.label, pc.px, pc.py - 10);
      ctx.restore();
    }

    // 4. Auto-detected Corner Apex Markers (T1, T2, ...)
    if (corners && corners.length > 0) {
      corners.forEach((c) => {
        const local = latLonToLocal(c.apexLat, c.apexLon, originLat, originLon);
        const pt = toPx(local.x, local.y);
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, 9, 0, Math.PI * 2);
        ctx.fillStyle = '#0B111C';
        ctx.strokeStyle = c.direction === 'L' ? '#38BDF8' : '#F59E0B';
        ctx.lineWidth = 1.6;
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

    // 5. Ghost Best-Lap Marker
    if (ghost) {
      const gLocal = latLonToLocal(ghost.lat, ghost.lon, originLat, originLon);
      const gp = toPx(gLocal.x, gLocal.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(gp.px, gp.py, 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(217, 70, 239, 0.25)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(gp.px, gp.py, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#E879F9';
      ctx.strokeStyle = '#090D14';
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 6. Live Rider Marker + Heading Arrow
    if (sample && cmpLocal.length === 0) {
      const rLocal = latLonToLocal(sample.lat, sample.lon, originLat, originLon);
      const rp = toPx(rLocal.x, rLocal.y);
      const headingRad = (sample.bearingDeg * Math.PI) / 180;

      ctx.save();
      ctx.translate(rp.px, rp.py);
      ctx.rotate(headingRad);

      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(6, 6);
      ctx.lineTo(0, 3);
      ctx.lineTo(-6, 6);
      ctx.closePath();
      ctx.fillStyle = '#F59E0B';
      ctx.strokeStyle = '#080A0D';
      ctx.lineWidth = 1.5;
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
      <div className="flex items-center justify-between border-b border-slate-800/80 px-3 py-2">
        <div className="flex items-center gap-2 text-xs">
          <span className="display-heading font-bold uppercase tracking-wider text-slate-300">
            {title}
          </span>
          <span className="rounded bg-slate-800/90 px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
            {track.mode === 'circuit' ? 'Circuit' : 'Point-to-Point'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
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
      </div>
    </section>
  );
}
