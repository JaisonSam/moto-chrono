import type { TelemetrySample, TrackDefinition } from '../types/telemetry';
import { bearingDegBetween, latLonToLocal, localToLatLon } from './geo';

interface SimArcPoint {
  s: number;
  x: number;
  y: number;
  lat: number;
  lon: number;
  elev: number;
  kappa: number; // + = left turn (CCW), - = right turn (CW)
  baseSpeedMs: number;
}

const G_ACCEL = 9.80665;
const TOP_SPEED_KMH = 75.2;

export class MotorcycleSimulator {
  private track: TrackDefinition;
  private arcPoints: SimArcPoint[] = [];
  private totalLenM = 0;
  private distM = 0;
  private lapCounter = 0;
  private simTimeMs = Date.now();
  private prevSpeedMs = 0;
  private smoothedLeanDeg = 0;

  constructor(track: TrackDefinition) {
    this.track = track;
    this.rebuildProfile();
  }

  public setTrack(track: TrackDefinition): void {
    this.track = track;
    this.rebuildProfile();
  }

  public reset(): void {
    this.lapCounter = 0;
    this.prevSpeedMs = 0;
    this.smoothedLeanDeg = 0;
    this.simTimeMs = Date.now();
    // Place rider ~35m before the S/F gate so Lap 1 begins within ~2.5s of starting
    this.distM = this.totalLenM > 60 ? this.totalLenM - 35 : 0;
    if (this.track.mode === 'point_to_point') {
      this.distM = 0;
    }
  }

  public getCurrentSamplePreview(): TelemetrySample | null {
    if (this.arcPoints.length < 2) return null;
    const pt = this.sampleAtDist(this.distM);
    return {
      timestampMs: this.simTimeMs,
      lat: pt.lat,
      lon: pt.lon,
      speedKmh: pt.baseSpeedMs * 3.6,
      bearingDeg: pt.bearingDeg,
      leanDeg: 0,
      latG: 0,
      longG: 0,
      elevationM: pt.elev,
      accuracyM: 0.9,
      satellites: 14,
      gnssHz: 10,
      imuHz: 1000,
    };
  }

  public step(dtMs: number): TelemetrySample | null {
    if (this.arcPoints.length < 2 || this.totalLenM <= 1) return null;

    const dtSec = Math.max(0.01, dtMs / 1000);
    this.simTimeMs += dtMs;

    const frac = (this.distM % this.totalLenM) / this.totalLenM;
    const pace = this.getPaceMultiplier(this.lapCounter, frac);

    const here = this.sampleAtDist(this.distM);
    const targetSpeedMs = Math.min((TOP_SPEED_KMH + 1.8) / 3.6, here.baseSpeedMs * pace);

    // Smooth longitudinal dynamics
    const speedMs = this.prevSpeedMs > 0 ? this.prevSpeedMs + (targetSpeedMs - this.prevSpeedMs) * 0.45 : targetSpeedMs;
    const longG = (speedMs - this.prevSpeedMs) / (dtSec * G_ACCEL);
    this.prevSpeedMs = speedMs;

    this.distM += speedMs * dtSec;
    if (this.track.mode === 'circuit') {
      if (this.distM >= this.totalLenM) {
        this.distM -= this.totalLenM;
        this.lapCounter += 1;
      }
    } else if (this.distM >= this.totalLenM) {
      // Reset back to start for another hillclimb sprint run
      this.distM = 0;
      this.lapCounter += 1;
      this.prevSpeedMs = 0;
    }

    const next = this.sampleAtDist(this.distM);

    // Centripetal acceleration: signed right-turn positive, left-turn negative
    const signedLatAccel = -(speedMs * speedMs * next.kappa);
    const latG = Math.max(-1.35, Math.min(1.35, signedLatAccel / G_ACCEL));
    const rawLeanDeg = Math.max(-47, Math.min(47, (Math.atan(latG) * 180) / Math.PI));
    this.smoothedLeanDeg += (rawLeanDeg - this.smoothedLeanDeg) * 0.42;

    // Subtle realistic GNSS jitter (~0.15m equivalent on speed/angle)
    const jitter = Math.sin(this.simTimeMs * 0.007) * 0.35;

    return {
      timestampMs: this.simTimeMs,
      lat: next.lat,
      lon: next.lon,
      speedKmh: Math.max(0, speedMs * 3.6 + jitter * 0.4),
      bearingDeg: next.bearingDeg,
      leanDeg: this.smoothedLeanDeg,
      latG,
      longG: Math.max(-1.2, Math.min(0.85, longG)),
      elevationM: next.elev,
      accuracyM: 0.8 + Math.abs(Math.sin(this.simTimeMs * 0.0013)) * 0.4,
      satellites: 13 + (Math.floor(this.simTimeMs / 4000) % 3),
      gnssHz: 10,
      imuHz: 1000,
    };
  }

  private getPaceMultiplier(lapIdx: number, trackFrac: number): number {
    // Lap 0 = outlap lead-in / Lap 1 baseline, Lap 2 faster, Lap 3 mixes faster/slower sections
    const sectorWave = Math.sin(trackFrac * Math.PI * 2 + lapIdx * 1.3) * 0.032;
    switch (lapIdx % 5) {
      case 0:
        return 0.94 + sectorWave * 0.4;
      case 1:
        return 0.985 + sectorWave * 0.6;
      case 2:
        return 1.0 + sectorWave * 1.1;
      case 3:
        return 0.965 + sectorWave * 1.25;
      default:
        return 0.995 + sectorWave;
    }
  }

  private rebuildProfile(): void {
    const waypoints = this.track.centerline;
    if (waypoints.length < 3) {
      this.arcPoints = [];
      this.totalLenM = 0;
      this.reset();
      return;
    }

    const localPts = waypoints.map((w) => ({
      ...latLonToLocal(w.lat, w.lon, this.track.originLat, this.track.originLon),
      elev: w.elevationM ?? 0,
    }));

    const isClosed = this.track.mode === 'circuit';
    const rawCum: number[] = [0];
    let total = 0;
    for (let i = 1; i < localPts.length; i++) {
      total += Math.hypot(localPts[i].x - localPts[i - 1].x, localPts[i].y - localPts[i - 1].y);
      rawCum.push(total);
    }
    if (isClosed) {
      total += Math.hypot(
        localPts[0].x - localPts[localPts.length - 1].x,
        localPts[0].y - localPts[localPts.length - 1].y,
      );
    }

    this.totalLenM = total;
    const stepM = 1.5;
    const count = Math.max(20, Math.floor(total / stepM));
    const sampled: Array<{ s: number; x: number; y: number; elev: number }> = [];

    for (let i = 0; i < count; i++) {
      const targetS = (i / count) * total;
      const pt = interpolateLocalByArc(localPts, rawCum, total, targetS, isClosed);
      sampled.push({ s: targetS, ...pt });
    }

    // Smooth curvature slightly so raw OSM polygon vertices behave like smooth racing apexes
    let curvPts = sampled.map((p) => ({ x: p.x, y: p.y }));
    for (let pass = 0; pass < 4; pass++) {
      curvPts = curvPts.map((p, i) => {
        if (!isClosed && (i === 0 || i === curvPts.length - 1)) return p;
        const prev = curvPts[(i - 1 + curvPts.length) % curvPts.length];
        const next = curvPts[(i + 1) % curvPts.length];
        return {
          x: 0.25 * prev.x + 0.5 * p.x + 0.25 * next.x,
          y: 0.25 * prev.y + 0.5 * p.y + 0.25 * next.y,
        };
      });
    }

    const maxSpeedMs = TOP_SPEED_KMH / 3.6;
    const latGripMs2 = 8.4;

    const kappas = curvPts.map((_, i) => {
      const span = 4;
      const prev = curvPts[(i - span + curvPts.length) % curvPts.length];
      const curr = curvPts[i];
      const next = curvPts[(i + span) % curvPts.length];
      if (!isClosed && (i < span || i >= curvPts.length - span)) return 0;

      const dx1 = curr.x - prev.x;
      const dy1 = curr.y - prev.y;
      const dx2 = next.x - curr.x;
      const dy2 = next.y - curr.y;
      const len1 = Math.hypot(dx1, dy1);
      const len2 = Math.hypot(dx2, dy2);
      if (len1 < 0.2 || len2 < 0.2) return 0;

      const cross = dx1 * dy2 - dy1 * dx2;
      const avgLen = 0.5 * (len1 + len2);
      const chord = Math.hypot(next.x - prev.x, next.y - prev.y);
      if (chord < 0.2) return 0;
      return ((2 * cross) / (len1 * len2 * chord)) * avgLen;
    });

    const speeds = kappas.map((k) => {
      const absK = Math.abs(k);
      if (absK < 1e-4) return maxSpeedMs;
      return Math.min(maxSpeedMs, Math.sqrt(latGripMs2 / absK));
    });

    // Forward & backward longitudinal speed profile passes
    const accelMs2 = 4.6;
    const brakeMs2 = 7.4;
    const passes = isClosed ? 2 : 1;

    for (let pass = 0; pass < passes; pass++) {
      for (let i = 0; i < sampled.length; i++) {
        if (!isClosed && i === 0) continue;
        const prevIdx = (i - 1 + sampled.length) % sampled.length;
        const ds = stepM;
        const vMaxAccel = Math.sqrt(speeds[prevIdx] ** 2 + 2 * accelMs2 * ds);
        speeds[i] = Math.min(speeds[i], vMaxAccel);
      }

      for (let i = sampled.length - 1; i >= 0; i--) {
        if (!isClosed && i === sampled.length - 1) continue;
        const nextIdx = (i + 1) % sampled.length;
        const ds = stepM;
        const vMaxBrake = Math.sqrt(speeds[nextIdx] ** 2 + 2 * brakeMs2 * ds);
        speeds[i] = Math.min(speeds[i], vMaxBrake);
      }
    }

    this.arcPoints = sampled.map((pt, i) => {
      const ll = localToLatLon(pt.x, pt.y, this.track.originLat, this.track.originLon);
      return {
        s: pt.s,
        x: pt.x,
        y: pt.y,
        lat: ll.lat,
        lon: ll.lon,
        elev: pt.elev,
        kappa: kappas[i],
        baseSpeedMs: Math.max(7.2, speeds[i]),
      };
    });

    this.reset();
  }

  private sampleAtDist(distM: number): SimArcPoint & { bearingDeg: number } {
    const n = this.arcPoints.length;
    const wrapped =
      this.track.mode === 'circuit'
        ? ((distM % this.totalLenM) + this.totalLenM) % this.totalLenM
        : Math.max(0, Math.min(this.totalLenM, distM));

    const approxIdx = Math.min(n - 1, Math.floor((wrapped / this.totalLenM) * n));
    const nextIdx =
      this.track.mode === 'circuit' ? (approxIdx + 1) % n : Math.min(n - 1, approxIdx + 1);

    const a = this.arcPoints[approxIdx];
    const b = this.arcPoints[nextIdx];
    const bearingDeg =
      approxIdx === nextIdx ? 0 : bearingDegBetween(a.lat, a.lon, b.lat, b.lon);

    return {
      ...a,
      bearingDeg,
    };
  }
}

function interpolateLocalByArc(
  pts: Array<{ x: number; y: number; elev: number }>,
  cum: number[],
  total: number,
  targetS: number,
  isClosed: boolean,
): { x: number; y: number; elev: number } {
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    if (targetS >= cum[i] && targetS <= cum[i + 1]) {
      const span = Math.max(1e-6, cum[i + 1] - cum[i]);
      const t = (targetS - cum[i]) / span;
      return {
        x: pts[i].x + t * (pts[i + 1].x - pts[i].x),
        y: pts[i].y + t * (pts[i + 1].y - pts[i].y),
        elev: pts[i].elev + t * (pts[i + 1].elev - pts[i].elev),
      };
    }
  }
  if (isClosed) {
    const start = pts[n - 1];
    const end = pts[0];
    const span = Math.max(1e-6, total - cum[n - 1]);
    const t = Math.max(0, Math.min(1, (targetS - cum[n - 1]) / span));
    return {
      x: start.x + t * (end.x - start.x),
      y: start.y + t * (end.y - start.y),
      elev: start.elev + t * (end.elev - start.elev),
    };
  }
  return pts[n - 1];
}
