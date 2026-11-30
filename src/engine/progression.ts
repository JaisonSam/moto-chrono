import type {
  DistanceComparisonPoint,
  LapProgressionEntry,
  LapRecord,
  LapReferencePoint,
  PaceTrend,
  RiderProgressionMetrics,
  SavedSessionSummary,
  SectorProgression,
  StintProgressionEntry,
} from '../types/telemetry';

export function isLapIncluded(lap: LapRecord): boolean {
  return lap.valid !== false && !lap.isOutlap;
}

export function computeRiderProgression(
  laps: LapRecord[],
  bestLapMs: number | null,
  theoreticalBestMs: number | null,
  sectorCount: number,
): RiderProgressionMetrics {
  const validLaps = laps.filter(isLapIncluded);

  if (laps.length === 0 || validLaps.length === 0) {
    const fallbackEntries: LapProgressionEntry[] = laps.map((lap) => ({
      lapNumber: lap.lapNumber,
      lapTimeMs: lap.lapTimeMs,
      valid: lap.valid !== false,
      isOutlap: Boolean(lap.isOutlap),
      deltaToBestMs: null,
      deltaToPrevMs: null,
      deltaToFirstMs: null,
      maxSpeedKmh: lap.maxSpeedKmh,
      maxLeanDeg: Math.max(lap.maxLeanLeftDeg, lap.maxLeanRightDeg),
      maxBrakeG: lap.maxBrakeG,
    }));

    return {
      validLapCount: 0,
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
      lapEntries: fallbackEntries,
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

  const firstValid = validLaps[0];
  const resolvedBestMs =
    bestLapMs ?? Math.min(...validLaps.map((l) => l.lapTimeMs));
  const bestLap =
    validLaps.find((l) => l.lapTimeMs === resolvedBestMs) ?? firstValid;

  let prevValidLap: LapRecord | null = null;
  const lapEntries: LapProgressionEntry[] = laps.map((lap) => {
    const included = isLapIncluded(lap);
    const deltaToPrevMs =
      included && prevValidLap ? lap.lapTimeMs - prevValidLap.lapTimeMs : null;
    if (included) {
      prevValidLap = lap;
    }
    return {
      lapNumber: lap.lapNumber,
      lapTimeMs: lap.lapTimeMs,
      valid: lap.valid !== false,
      isOutlap: Boolean(lap.isOutlap),
      deltaToBestMs: included ? lap.lapTimeMs - resolvedBestMs : null,
      deltaToPrevMs,
      deltaToFirstMs: included ? lap.lapTimeMs - firstValid.lapTimeMs : null,
      maxSpeedKmh: lap.maxSpeedKmh,
      maxLeanDeg: Math.max(lap.maxLeanLeftDeg, lap.maxLeanRightDeg),
      maxBrakeG: lap.maxBrakeG,
    };
  });

  // Linear regression slope across valid non-outlaps
  let slopeMsPerLap: number | null = null;
  let paceTrend: PaceTrend = 'insufficient';
  let consistencyScore: number | null = null;
  let lapSpreadMs: number | null = null;

  if (validLaps.length >= 2) {
    const n = validLaps.length;
    const meanI = (n - 1) / 2;
    const meanT = validLaps.reduce((acc, l) => acc + l.lapTimeMs, 0) / n;

    let num = 0;
    let den = 0;
    let sqDiffSum = 0;

    validLaps.forEach((lap, idx) => {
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
    validLaps.length >= 3
      ? (() => {
          const sorted = validLaps.map((l) => l.lapTimeMs).sort((a, b) => a - b);
          return sorted[2] - sorted[0];
        })()
      : null;

  const sessionGainMs =
    validLaps.length >= 2 ? resolvedBestMs - firstValid.lapTimeMs : null;
  const sessionGainPct =
    sessionGainMs !== null && firstValid.lapTimeMs > 0
      ? (sessionGainMs / firstValid.lapTimeMs) * 100
      : null;

  const potentialGainMs =
    theoreticalBestMs !== null ? Math.max(0, resolvedBestMs - theoreticalBestMs) : null;

  // Sector progression analysis (valid non-outlaps only)
  const sectors: SectorProgression[] = Array.from({ length: sectorCount }, (_, idx) => {
    const vals = validLaps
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
  let maxSectorGap = 20;
  sectors.forEach((sec) => {
    if (sec.potentialGainMs !== null && sec.potentialGainMs > maxSectorGap) {
      maxSectorGap = sec.potentialGainMs;
      weakestSectorIndex = sec.sectorIndex;
    }
  });

  const firstMaxLean = Math.max(firstValid.maxLeanLeftDeg, firstValid.maxLeanRightDeg);
  const bestMaxLean = Math.max(bestLap.maxLeanLeftDeg, bestLap.maxLeanRightDeg);

  return {
    validLapCount: validLaps.length,
    paceTrend,
    slopeMsPerLap,
    sessionGainMs,
    sessionGainPct,
    consistencyScore,
    lapSpreadMs,
    top3SpreadMs,
    potentialGainMs,
    weakestSectorIndex,
    leanProgressionDeg: validLaps.length >= 2 ? bestMaxLean - firstMaxLean : null,
    speedProgressionKmh:
      validLaps.length >= 2 ? bestLap.maxSpeedKmh - firstValid.maxSpeedKmh : null,
    brakeProgressionG:
      validLaps.length >= 2 ? bestLap.maxBrakeG - firstValid.maxBrakeG : null,
    lapEntries,
    sectors,
  };
}

export function interpolateLapSampleAtDist(
  samples: LapReferencePoint[],
  targetDistM: number,
): { elapsedMs: number; speedKmh: number; leanDeg: number; lat: number; lon: number } {
  if (samples.length === 0) {
    return { elapsedMs: 0, speedKmh: 0, leanDeg: 0, lat: 0, lon: 0 };
  }
  if (targetDistM <= samples[0].distM) {
    const s = samples[0];
    return {
      elapsedMs: s.elapsedMs,
      speedKmh: s.speedKmh,
      leanDeg: s.leanDeg,
      lat: s.lat,
      lon: s.lon,
    };
  }
  const last = samples[samples.length - 1];
  if (targetDistM >= last.distM) {
    return {
      elapsedMs: last.elapsedMs,
      speedKmh: last.speedKmh,
      leanDeg: last.leanDeg,
      lat: last.lat,
      lon: last.lon,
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
    lat: a.lat + t * (b.lat - a.lat),
    lon: a.lon + t * (b.lon - a.lon),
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
    const refPt = interpolateLapSampleAtDist(refLap.samples, d);
    const cmpPt = interpolateLapSampleAtDist(compareLap.samples, d);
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

export function findBestSavedLapForTrack(
  trackId: string,
  savedSessions: SavedSessionSummary[],
): LapRecord | null {
  let bestLap: LapRecord | null = null;

  for (const sess of savedSessions) {
    if (sess.trackId !== trackId || !Array.isArray(sess.laps)) continue;
    for (const lap of sess.laps) {
      if (!isLapIncluded(lap) || !Array.isArray(lap.samples) || lap.samples.length < 2) continue;
      if (!bestLap || lap.lapTimeMs < bestLap.lapTimeMs) {
        bestLap = lap;
      }
    }
  }

  return bestLap;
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

export function buildStintProgression(
  trackId: string,
  currentLaps: LapRecord[],
  currentProgression: RiderProgressionMetrics,
  currentBestLapMs: number | null,
  savedSessions: SavedSessionSummary[],
): StintProgressionEntry[] {
  const pastForTrack = savedSessions
    .filter((s) => s.trackId === trackId)
    .slice()
    .sort((a, b) => Date.parse(a.createdAtIso) - Date.parse(b.createdAtIso));

  const entries: StintProgressionEntry[] = [];
  let prevBestMs: number | null = null;

  pastForTrack.forEach((sess, idx) => {
    const validCount =
      sess.validLapCount ??
      (Array.isArray(sess.laps) ? sess.laps.filter(isLapIncluded).length : 0);
    const bestMs = sess.bestLapMs;
    const deltaToPrevStintMs =
      bestMs !== null && prevBestMs !== null ? bestMs - prevBestMs : null;
    if (bestMs !== null) prevBestMs = bestMs;

    entries.push({
      id: sess.id,
      label: sess.sessionLabel || `Stint ${idx + 1}`,
      createdAtIso: sess.createdAtIso,
      isCurrentSession: false,
      bestLapMs: bestMs,
      validLapCount: validCount,
      consistencyScore: sess.progression?.consistencyScore ?? null,
      maxSpeedKmh: sess.maxSpeedKmh,
      maxLeanDeg: sess.maxLeanDeg,
      deltaToPrevStintMs,
    });
  });

  if (currentLaps.length > 0) {
    const validLaps = currentLaps.filter(isLapIncluded);
    const maxSpeed =
      validLaps.length > 0
        ? Math.max(...validLaps.map((l) => l.maxSpeedKmh))
        : Math.max(...currentLaps.map((l) => l.maxSpeedKmh));
    const maxLean =
      validLaps.length > 0
        ? Math.max(...validLaps.map((l) => Math.max(l.maxLeanLeftDeg, l.maxLeanRightDeg)))
        : Math.max(...currentLaps.map((l) => Math.max(l.maxLeanLeftDeg, l.maxLeanRightDeg)));

    entries.push({
      id: 'current',
      label: `Live Stint (${entries.length + 1})`,
      createdAtIso: new Date().toISOString(),
      isCurrentSession: true,
      bestLapMs: currentBestLapMs,
      validLapCount: currentProgression.validLapCount,
      consistencyScore: currentProgression.consistencyScore,
      maxSpeedKmh: maxSpeed,
      maxLeanDeg: maxLean,
      deltaToPrevStintMs:
        currentBestLapMs !== null && prevBestMs !== null
          ? currentBestLapMs - prevBestMs
          : null,
    });
  }

  return entries;
}
