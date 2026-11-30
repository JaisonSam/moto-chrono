import type {
  DistanceComparisonPoint,
  LapProgressionEntry,
  LapRecord,
  LapReferencePoint,
  PaceTrend,
  RiderProgressionMetrics,
  SavedSessionSummary,
  SectorProgression,
} from '../types/telemetry';

export function computeRiderProgression(
  laps: LapRecord[],
  bestLapMs: number | null,
  theoreticalBestMs: number | null,
  sectorCount: number,
): RiderProgressionMetrics {
  if (laps.length === 0) {
    return {
      paceTrend: 'insufficient',
      slopeMsPerLap: null,
      sessionGainMs: null,
      sessionGainPct: null,
      consistencyScore: null,
      lapSpreadMs: null,
      top3SpreadMs: null,
      potentialGainMs: null,
      weakestSectorIndex: null,
      leanProgressionDeg: null,
      speedProgressionKmh: null,
      brakeProgressionG: null,
      lapEntries: [],
      sectors: Array.from({ length: sectorCount }, (_, idx) => ({
        sectorIndex: idx,
        label: `S${idx + 1}`,
        firstMs: null,
        latestMs: null,
        bestMs: null,
        avgMs: null,
        potentialGainMs: null,
        improvementMs: null,
      })),
    };
  }

  const firstLap = laps[0];
  const resolvedBestMs =
    bestLapMs ?? Math.min(...laps.map((l) => l.lapTimeMs));
  const bestLap =
    laps.find((l) => l.lapTimeMs === resolvedBestMs) ?? firstLap;

  const lapEntries: LapProgressionEntry[] = laps.map((lap, idx) => ({
    lapNumber: lap.lapNumber,
    lapTimeMs: lap.lapTimeMs,
    deltaToBestMs: lap.lapTimeMs - resolvedBestMs,
    deltaToPrevMs: idx > 0 ? lap.lapTimeMs - laps[idx - 1].lapTimeMs : null,
    deltaToFirstMs: lap.lapTimeMs - firstLap.lapTimeMs,
    maxSpeedKmh: lap.maxSpeedKmh,
    maxLeanDeg: Math.max(lap.maxLeanLeftDeg, lap.maxLeanRightDeg),
    maxBrakeG: lap.maxBrakeG,
  }));

  // Linear regression slope across laps
  let slopeMsPerLap: number | null = null;
  let paceTrend: PaceTrend = 'insufficient';
  let consistencyScore: number | null = null;
  let lapSpreadMs: number | null = null;

  if (laps.length >= 2) {
    const n = laps.length;
    const meanI = (n - 1) / 2;
    const meanT = laps.reduce((acc, l) => acc + l.lapTimeMs, 0) / n;

    let num = 0;
    let den = 0;
    let sqDiffSum = 0;

    laps.forEach((lap, idx) => {
      const di = idx - meanI;
      const dt = lap.lapTimeMs - meanT;
      num += di * dt;
      den += di * di;
      sqDiffSum += dt * dt;
    });

    slopeMsPerLap = den > 0 ? num / den : 0;
    if (slopeMsPerLap < -150) {
      paceTrend = 'improving';
    } else if (slopeMsPerLap > 250) {
      paceTrend = 'fading';
    } else {
      paceTrend = 'steady';
    }

    lapSpreadMs = Math.sqrt(sqDiffSum / n);
    const cvPct = meanT > 0 ? (lapSpreadMs / meanT) * 100 : 0;
    consistencyScore = Math.round(Math.max(0, Math.min(100, 100 - cvPct * 12)));
  }

  const top3SpreadMs =
    laps.length >= 3
      ? (() => {
          const sorted = [...laps].map((l) => l.lapTimeMs).sort((a, b) => a - b);
          return sorted[2] - sorted[0];
        })()
      : null;

  const sessionGainMs =
    laps.length >= 2 ? resolvedBestMs - firstLap.lapTimeMs : null;
  const sessionGainPct =
    sessionGainMs !== null && firstLap.lapTimeMs > 0
      ? (sessionGainMs / firstLap.lapTimeMs) * 100
      : null;

  const potentialGainMs =
    theoreticalBestMs !== null ? Math.max(0, resolvedBestMs - theoreticalBestMs) : null;

  // Sector progression analysis
  const sectors: SectorProgression[] = Array.from({ length: sectorCount }, (_, idx) => {
    const vals = laps
      .map((l) => l.sectorMs[idx])
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

    if (vals.length === 0) {
      return {
        sectorIndex: idx,
        label: `S${idx + 1}`,
        firstMs: null,
        latestMs: null,
        bestMs: null,
        avgMs: null,
        potentialGainMs: null,
        improvementMs: null,
      };
    }

    const firstMs = vals[0];
    const latestMs = vals[vals.length - 1];
    const bestMs = Math.min(...vals);
    const avgMs = vals.reduce((a, b) => a + b, 0) / vals.length;

    return {
      sectorIndex: idx,
      label: `S${idx + 1}`,
      firstMs,
      latestMs,
      bestMs,
      avgMs,
      potentialGainMs: Math.max(0, avgMs - bestMs),
      improvementMs: bestMs - firstMs,
    };
  });

  let weakestSectorIndex: number | null = null;
  let maxSectorGap = 20; // ignore < 20ms noise
  sectors.forEach((sec) => {
    if (sec.potentialGainMs !== null && sec.potentialGainMs > maxSectorGap) {
      maxSectorGap = sec.potentialGainMs;
      weakestSectorIndex = sec.sectorIndex;
    }
  });

  const firstMaxLean = Math.max(firstLap.maxLeanLeftDeg, firstLap.maxLeanRightDeg);
  const bestMaxLean = Math.max(bestLap.maxLeanLeftDeg, bestLap.maxLeanRightDeg);

  return {
    paceTrend,
    slopeMsPerLap,
    sessionGainMs,
    sessionGainPct,
    consistencyScore,
    lapSpreadMs,
    top3SpreadMs,
    potentialGainMs,
    weakestSectorIndex,
    leanProgressionDeg: laps.length >= 2 ? bestMaxLean - firstMaxLean : null,
    speedProgressionKmh: laps.length >= 2 ? bestLap.maxSpeedKmh - firstLap.maxSpeedKmh : null,
    brakeProgressionG: laps.length >= 2 ? bestLap.maxBrakeG - firstLap.maxBrakeG : null,
    lapEntries,
    sectors,
  };
}

function interpolateSampleAtDist(
  samples: LapReferencePoint[],
  targetDistM: number,
): { elapsedMs: number; speedKmh: number; leanDeg: number } {
  if (samples.length === 0) {
    return { elapsedMs: 0, speedKmh: 0, leanDeg: 0 };
  }
  if (targetDistM <= samples[0].distM) {
    return {
      elapsedMs: samples[0].elapsedMs,
      speedKmh: samples[0].speedKmh,
      leanDeg: samples[0].leanDeg,
    };
  }
  const last = samples[samples.length - 1];
  if (targetDistM >= last.distM) {
    return {
      elapsedMs: last.elapsedMs,
      speedKmh: last.speedKmh,
      leanDeg: last.leanDeg,
    };
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].distM <= targetDistM) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = b.distM - a.distM;
  const t = span > 1e-6 ? (targetDistM - a.distM) / span : 0;

  return {
    elapsedMs: a.elapsedMs + t * (b.elapsedMs - a.elapsedMs),
    speedKmh: a.speedKmh + t * (b.speedKmh - a.speedKmh),
    leanDeg: a.leanDeg + t * (b.leanDeg - a.leanDeg),
  };
}

export function buildDistanceComparison(
  refLap: LapRecord,
  compareLap: LapRecord,
  stepMeters = 10,
): DistanceComparisonPoint[] {
  if (refLap.samples.length < 2 || compareLap.samples.length < 2) {
    return [];
  }

  const maxDist = Math.min(
    refLap.samples[refLap.samples.length - 1].distM,
    compareLap.samples[compareLap.samples.length - 1].distM,
  );
  if (maxDist <= 1) return [];

  const points: DistanceComparisonPoint[] = [];
  const step = Math.max(4, stepMeters);
  for (let d = 0; d <= maxDist; d += step) {
    const refPt = interpolateSampleAtDist(refLap.samples, d);
    const cmpPt = interpolateSampleAtDist(compareLap.samples, d);
    points.push({
      distM: Math.round(d),
      deltaMs: cmpPt.elapsedMs - refPt.elapsedMs,
      refSpeedKmh: refPt.speedKmh,
      compareSpeedKmh: cmpPt.speedKmh,
      refLeanDeg: refPt.leanDeg,
      compareLeanDeg: cmpPt.leanDeg,
    });
  }

  return points;
}

export interface TrackPbSummary {
  trackPbMs: number | null;
  previousPbMs: number | null;
  isNewSessionPb: boolean;
  deltaToPreviousPbMs: number | null;
}

export function getTrackPersonalBestSummary(
  trackId: string,
  currentSessionBestMs: number | null,
  savedSessions: SavedSessionSummary[],
): TrackPbSummary {
  const pastBests = savedSessions
    .filter((s) => s.trackId === trackId && s.bestLapMs !== null)
    .map((s) => s.bestLapMs as number);

  const previousPbMs = pastBests.length > 0 ? Math.min(...pastBests) : null;

  if (currentSessionBestMs === null) {
    return {
      trackPbMs: previousPbMs,
      previousPbMs,
      isNewSessionPb: false,
      deltaToPreviousPbMs: null,
    };
  }

  if (previousPbMs === null) {
    return {
      trackPbMs: currentSessionBestMs,
      previousPbMs: null,
      isNewSessionPb: true,
      deltaToPreviousPbMs: null,
    };
  }

  const isNewSessionPb = currentSessionBestMs < previousPbMs;
  return {
    trackPbMs: Math.min(previousPbMs, currentSessionBestMs),
    previousPbMs,
    isNewSessionPb,
    deltaToPreviousPbMs: currentSessionBestMs - previousPbMs,
  };
}
