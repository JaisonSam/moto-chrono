import type {
  CornerComparisonRow,
  CornerSegmentAnalysis,
  LapRecord,
} from '../types/telemetry';
import { interpolateLapSampleAtDist } from './progression';

interface ResampledPoint {
  distM: number;
  elapsedMs: number;
  speedKmh: number;
  leanDeg: number;
  lat: number;
  lon: number;
  x: number;
  y: number;
}

const G_ACCEL = 9.80665;
const STEP_M = 5;

function resampleLapUniform(lap: LapRecord): ResampledPoint[] {
  if (lap.samples.length < 3) return [];
  const totalDist = lap.samples[lap.samples.length - 1].distM;
  if (totalDist < 30) return [];

  const points: ResampledPoint[] = [];
  for (let d = 0; d <= totalDist; d += STEP_M) {
    const pt = interpolateLapSampleAtDist(lap.samples, d);
    // Find nearest local x/y cleanly
    const nearest = lap.samples.reduce((best, s) =>
      Math.abs(s.distM - d) < Math.abs(best.distM - d) ? s : best,
    );
    points.push({
      distM: d,
      elapsedMs: pt.elapsedMs,
      speedKmh: pt.speedKmh,
      leanDeg: pt.leanDeg,
      lat: pt.lat,
      lon: pt.lon,
      x: nearest.x,
      y: nearest.y,
    });
  }
  return points;
}

function buildEffectiveLeanSeries(points: ResampledPoint[]): number[] {
  const maxRawLean = Math.max(...points.map((p) => Math.abs(p.leanDeg)));
  if (maxRawLean >= 10) {
    return smoothSeries(points.map((p) => p.leanDeg));
  }

  // Fallback for GPS-only laps without IMU lean: derive centripetal lean from trajectory curvature
  const derived = points.map((curr, idx) => {
    const prev = points[Math.max(0, idx - 2)];
    const next = points[Math.min(points.length - 1, idx + 2)];
    if (idx < 2 || idx >= points.length - 2) return 0;

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const l1 = Math.hypot(dx1, dy1);
    const l2 = Math.hypot(dx2, dy2);
    const chord = Math.hypot(next.x - prev.x, next.y - prev.y);
    if (l1 < 1 || l2 < 1 || chord < 1) return 0;

    // Cross > 0 means CCW (left turn -> negative lean), Cross < 0 means CW (right turn -> positive lean)
    const cross = dx1 * dy2 - dy1 * dx2;
    const avgLen = 0.5 * (l1 + l2);
    const kappa = ((2 * cross) / (l1 * l2 * chord)) * avgLen;
    const speedMs = curr.speedKmh / 3.6;
    const latG = -(speedMs * speedMs * kappa) / G_ACCEL;
    return Math.max(-48, Math.min(48, (Math.atan(latG) * 180) / Math.PI));
  });

  return smoothSeries(derived);
}

function smoothSeries(values: number[]): number[] {
  return values.map((_, idx) => {
    const a = values[Math.max(0, idx - 1)];
    const b = values[idx];
    const c = values[Math.min(values.length - 1, idx + 1)];
    return (a + b * 2 + c) / 4;
  });
}

function evaluateWindowMetrics(
  lap: LapRecord,
  startDistM: number,
  endDistM: number,
): {
  apexDistM: number;
  apexLat: number;
  apexLon: number;
  entrySpeedKmh: number;
  apexSpeedKmh: number;
  exitSpeedKmh: number;
  peakLeanDeg: number;
  durationMs: number;
} {
  const maxDist = lap.samples[lap.samples.length - 1].distM;
  const clampedStart = Math.max(0, Math.min(maxDist, startDistM));
  const clampedEnd = Math.max(clampedStart + 1, Math.min(maxDist, endDistM));

  let minSpeed = Infinity;
  let apexDistM = (clampedStart + clampedEnd) / 2;
  let apexLat = 0;
  let apexLon = 0;
  let peakLeanDeg = 0;

  for (let d = clampedStart; d <= clampedEnd; d += 2.5) {
    const pt = interpolateLapSampleAtDist(lap.samples, d);
    if (pt.speedKmh < minSpeed) {
      minSpeed = pt.speedKmh;
      apexDistM = d;
      apexLat = pt.lat;
      apexLon = pt.lon;
    }
    if (Math.abs(pt.leanDeg) > peakLeanDeg) {
      peakLeanDeg = Math.abs(pt.leanDeg);
    }
  }

  let entrySpeedKmh = minSpeed;
  const entryFrom = Math.max(0, clampedStart - 20);
  for (let d = entryFrom; d <= clampedStart + 5; d += 5) {
    const pt = interpolateLapSampleAtDist(lap.samples, d);
    if (pt.speedKmh > entrySpeedKmh) entrySpeedKmh = pt.speedKmh;
  }

  let exitSpeedKmh = minSpeed;
  const exitTo = Math.min(maxDist, clampedEnd + 20);
  for (let d = Math.max(0, clampedEnd - 5); d <= exitTo; d += 5) {
    const pt = interpolateLapSampleAtDist(lap.samples, d);
    if (pt.speedKmh > exitSpeedKmh) exitSpeedKmh = pt.speedKmh;
  }

  const tStart = interpolateLapSampleAtDist(lap.samples, clampedStart).elapsedMs;
  const tEnd = interpolateLapSampleAtDist(lap.samples, clampedEnd).elapsedMs;

  return {
    apexDistM: Math.round(apexDistM),
    apexLat,
    apexLon,
    entrySpeedKmh,
    apexSpeedKmh: Number.isFinite(minSpeed) ? minSpeed : 0,
    exitSpeedKmh,
    peakLeanDeg,
    durationMs: Math.max(0, tEnd - tStart),
  };
}

export function detectCornersFromLap(lap: LapRecord): CornerSegmentAnalysis[] {
  const points = resampleLapUniform(lap);
  if (points.length < 8) return [];

  const leanSeries = buildEffectiveLeanSeries(points);
  const thresholdDeg = 12;
  const minPeakDeg = 16;
  const minSpanM = 14;

  const rawZones: Array<{ startIdx: number; endIdx: number; direction: 'L' | 'R' }> = [];
  let activeStart: number | null = null;
  let activeDir: 'L' | 'R' | null = null;

  for (let i = 0; i < points.length; i++) {
    const lean = leanSeries[i];
    const absLean = Math.abs(lean);
    const dir: 'L' | 'R' | null = absLean >= thresholdDeg ? (lean < 0 ? 'L' : 'R') : null;

    if (dir === null) {
      if (activeStart !== null && activeDir !== null) {
        rawZones.push({ startIdx: activeStart, endIdx: i - 1, direction: activeDir });
        activeStart = null;
        activeDir = null;
      }
      continue;
    }

    if (activeStart === null) {
      activeStart = i;
      activeDir = dir;
    } else if (dir !== activeDir) {
      rawZones.push({ startIdx: activeStart, endIdx: i - 1, direction: activeDir! });
      activeStart = i;
      activeDir = dir;
    }
  }

  if (activeStart !== null && activeDir !== null) {
    rawZones.push({
      startIdx: activeStart,
      endIdx: points.length - 1,
      direction: activeDir,
    });
  }

  // Merge brief (< 15m) same-direction gaps
  const mergedZones: typeof rawZones = [];
  for (const zone of rawZones) {
    const prev = mergedZones[mergedZones.length - 1];
    if (
      prev &&
      prev.direction === zone.direction &&
      points[zone.startIdx].distM - points[prev.endIdx].distM <= 15
    ) {
      prev.endIdx = zone.endIdx;
    } else {
      mergedZones.push({ ...zone });
    }
  }

  const corners: CornerSegmentAnalysis[] = [];
  for (const zone of mergedZones) {
    const startDistM = points[zone.startIdx].distM;
    const endDistM = points[zone.endIdx].distM;
    if (endDistM - startDistM < minSpanM) continue;

    let peakZoneLean = 0;
    for (let i = zone.startIdx; i <= zone.endIdx; i++) {
      if (Math.abs(leanSeries[i]) > peakZoneLean) {
        peakZoneLean = Math.abs(leanSeries[i]);
      }
    }
    if (peakZoneLean < minPeakDeg) continue;

    const metrics = evaluateWindowMetrics(lap, startDistM, endDistM);
    const idx = corners.length + 1;

    corners.push({
      cornerIndex: idx,
      label: `T${idx}`,
      direction: zone.direction,
      startDistM,
      apexDistM: metrics.apexDistM,
      endDistM,
      apexLat: metrics.apexLat,
      apexLon: metrics.apexLon,
      entrySpeedKmh: metrics.entrySpeedKmh,
      apexSpeedKmh: metrics.apexSpeedKmh,
      exitSpeedKmh: metrics.exitSpeedKmh,
      peakLeanDeg: Math.max(metrics.peakLeanDeg, peakZoneLean),
      durationMs: metrics.durationMs,
    });
  }

  return corners;
}

export function compareCorners(
  refLap: LapRecord,
  compareLap: LapRecord,
): CornerComparisonRow[] {
  if (refLap.samples.length < 3 || compareLap.samples.length < 3) {
    return [];
  }

  const corners = detectCornersFromLap(refLap);
  return corners.map((c) => {
    const cmp = evaluateWindowMetrics(compareLap, c.startDistM, c.endDistM);
    const cmpPeakLean = cmp.peakLeanDeg > 1 ? cmp.peakLeanDeg : c.peakLeanDeg;
    return {
      cornerIndex: c.cornerIndex,
      label: c.label,
      direction: c.direction,
      apexDistM: c.apexDistM,
      apexLat: c.apexLat,
      apexLon: c.apexLon,
      refApexSpeedKmh: c.apexSpeedKmh,
      cmpApexSpeedKmh: cmp.apexSpeedKmh,
      apexSpeedDeltaKmh: cmp.apexSpeedKmh - c.apexSpeedKmh,
      refPeakLeanDeg: c.peakLeanDeg,
      cmpPeakLeanDeg: cmpPeakLean,
      leanDeltaDeg: cmpPeakLean - c.peakLeanDeg,
      refDurationMs: c.durationMs,
      cmpDurationMs: cmp.durationMs,
      timeDeltaMs: cmp.durationMs - c.durationMs,
    };
  });
}
