import type { LocalPoint, TimingGate } from '../types/telemetry';

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function latLonToLocal(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number,
): LocalPoint {
  const cosLat = Math.cos(originLat * DEG_TO_RAD);
  return {
    x: (lon - originLon) * DEG_TO_RAD * EARTH_RADIUS_M * cosLat,
    y: (lat - originLat) * DEG_TO_RAD * EARTH_RADIUS_M,
  };
}

export function localToLatLon(
  x: number,
  y: number,
  originLat: number,
  originLon: number,
): { lat: number; lon: number } {
  const cosLat = Math.max(1e-6, Math.cos(originLat * DEG_TO_RAD));
  return {
    lat: originLat + (y / EARTH_RADIUS_M) * RAD_TO_DEG,
    lon: originLon + (x / (EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG,
  };
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDegBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const p1 = lat1 * DEG_TO_RAD;
  const p2 = lat2 * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

export function gateEndpointsLocal(
  gate: TimingGate,
  originLat: number,
  originLon: number,
): { a: LocalPoint; b: LocalPoint; normal: LocalPoint; center: LocalPoint } {
  const center = latLonToLocal(gate.lat, gate.lon, originLat, originLon);
  const rad = gate.bearingDeg * DEG_TO_RAD;
  const nx = Math.sin(rad);
  const ny = Math.cos(rad);
  // Perpendicular vector along the gate line
  const tx = Math.cos(rad);
  const ty = -Math.sin(rad);
  const half = gate.widthMeters / 2;
  return {
    center,
    normal: { x: nx, y: ny },
    a: { x: center.x - half * tx, y: center.y - half * ty },
    b: { x: center.x + half * tx, y: center.y + half * ty },
  };
}

export interface GateCrossingResult {
  u: number;
  crossingTimeMs: number;
  x: number;
  y: number;
}

export function detectGateCrossing(
  p0: LocalPoint,
  t0Ms: number,
  p1: LocalPoint,
  t1Ms: number,
  gate: TimingGate,
  originLat: number,
  originLon: number,
): GateCrossingResult | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  if (dx === 0 && dy === 0) return null;

  const { a, b, normal } = gateEndpointsLocal(gate, originLat, originLon);
  // Require forward traversal across the gate normal
  if (dx * normal.x + dy * normal.y <= 0) return null;

  const gx = b.x - a.x;
  const gy = b.y - a.y;
  const denom = dx * gy - dy * gx;
  if (Math.abs(denom) < 1e-9) return null;

  const u = ((a.x - p0.x) * gy - (a.y - p0.y) * gx) / denom;
  const v = ((a.x - p0.x) * dy - (a.y - p0.y) * dx) / denom;

  if (u < 0 || u > 1 || v < 0 || v > 1) return null;

  return {
    u,
    crossingTimeMs: t0Ms + u * (t1Ms - t0Ms),
    x: p0.x + u * dx,
    y: p0.y + u * dy,
  };
}

export interface PolylineProjection {
  segmentIndex: number;
  distAlongM: number;
  perpDistM: number;
}

export function projectPointOntoReference<T extends { x: number; y: number; distM: number }>(
  point: LocalPoint,
  samples: T[],
  hintIndex?: number,
): PolylineProjection | null {
  if (samples.length < 2) return null;

  let startIdx = 0;
  let endIdx = samples.length - 2;

  // Use a generous local search window around the expected index to avoid wrong matches on hairpins/crossovers
  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < samples.length - 1) {
    const window = Math.max(25, Math.floor(samples.length * 0.12));
    startIdx = Math.max(0, hintIndex - Math.floor(window * 0.3));
    endIdx = Math.min(samples.length - 2, hintIndex + window);
  }

  let bestSq = Infinity;
  let best: PolylineProjection | null = null;

  for (let i = startIdx; i <= endIdx; i++) {
    const s0 = samples[i];
    const s1 = samples[i + 1];
    const vx = s1.x - s0.x;
    const vy = s1.y - s0.y;
    const lenSq = vx * vx + vy * vy;
    const t =
      lenSq > 1e-6
        ? Math.max(0, Math.min(1, ((point.x - s0.x) * vx + (point.y - s0.y) * vy) / lenSq))
        : 0;
    const px = s0.x + t * vx;
    const py = s0.y + t * vy;
    const dx = point.x - px;
    const dy = point.y - py;
    const sq = dx * dx + dy * dy;
    if (sq < bestSq) {
      bestSq = sq;
      best = {
        segmentIndex: i,
        distAlongM: s0.distM + t * (s1.distM - s0.distM),
        perpDistM: Math.sqrt(sq),
      };
    }
  }

  // Fallback to full-track search if local projection drifted too far (> 45m)
  if (hintIndex !== undefined && best && best.perpDistM > 45) {
    return projectPointOntoReference(point, samples, undefined);
  }

  return best;
}
