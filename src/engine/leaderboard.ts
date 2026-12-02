import type {
  DistanceComparisonPoint,
  LapRecord,
  LeaderboardEntry,
  RankedLeaderboardEntry,
  RiderProfile,
  SavedSessionSummary,
  SensorSource,
  TrackDefinition,
} from '../types/telemetry';
import { buildDistanceComparison, isLapIncluded } from './progression';

/** Sort entries fastest-first and compute rank, gap to P1, and delta vs current user PB. */
export function rankLeaderboardEntries(
  entries: LeaderboardEntry[],
  currentUserBestMs: number | null,
): RankedLeaderboardEntry[] {
  if (entries.length === 0) return [];
  const sorted = [...entries].sort((a, b) => a.bestLapMs - b.bestLapMs);
  const p1Ms = sorted[0].bestLapMs;

  return sorted.map((entry, idx) => ({
    ...entry,
    rank: idx + 1,
    gapToP1Ms: entry.bestLapMs - p1Ms,
    deltaToUserBestMs:
      currentUserBestMs !== null ? currentUserBestMs - entry.bestLapMs : null,
  }));
}

function pickBestValidLap(laps: LapRecord[]): LapRecord | null {
  let best: LapRecord | null = null;
  for (const lap of laps) {
    if (!isLapIncluded(lap) || lap.lapTimeMs <= 0) continue;
    if (!best || lap.lapTimeMs < best.lapTimeMs) {
      best = lap;
    }
  }
  return best;
}

/** Find the current rider's fastest valid lap for a given track across live & saved sessions. */
export function findUserBestEntryForTrack(params: {
  trackId: string;
  savedSessions: SavedSessionSummary[];
  liveLaps: LapRecord[];
  liveTheoreticalBestMs: number | null;
  liveSource: SensorSource;
  profile: RiderProfile;
  verifiedOnly?: boolean;
}): LeaderboardEntry | null {
  const {
    trackId,
    savedSessions,
    liveLaps,
    liveTheoreticalBestMs,
    liveSource,
    profile,
    verifiedOnly = false,
  } = params;

  let bestCandidate: LeaderboardEntry | null = null;

  const isEligibleSource = (src: SensorSource) => !verifiedOnly || src !== 'sim';

  if (isEligibleSource(liveSource)) {
    const liveBest = pickBestValidLap(liveLaps);
    if (liveBest) {
      bestCandidate = {
        entryId: `local_live_${trackId}`,
        trackId,
        userId: profile.id,
        riderHandle: profile.handle,
        displayName: profile.displayName || profile.handle,
        bikeName: profile.bikeName || 'Track Motorcycle',
        bikeClass: profile.bikeClass || 'MiniMoto / Street',
        sessionId: 'live_session',
        bestLapMs: liveBest.lapTimeMs,
        sectorMs: liveBest.sectorMs,
        theoreticalBestMs: liveTheoreticalBestMs,
        maxSpeedKmh: liveBest.maxSpeedKmh,
        maxLeanDeg: Math.max(liveBest.maxLeanLeftDeg, liveBest.maxLeanRightDeg),
        maxBrakeG: liveBest.maxBrakeG,
        source: liveSource,
        isVerifiedGps: liveSource !== 'sim',
        achievedAtIso: new Date().toISOString(),
        isCurrentUser: true,
        referenceSamples: liveBest.samples,
      };
    }
  }

  for (const sess of savedSessions) {
    if (sess.trackId !== trackId || !isEligibleSource(sess.source)) continue;
    const sessBestLap = pickBestValidLap(sess.laps ?? []);
    const candidateMs = sessBestLap?.lapTimeMs ?? sess.bestLapMs;
    if (candidateMs === null || candidateMs <= 0) continue;

    if (!bestCandidate || candidateMs < bestCandidate.bestLapMs) {
      bestCandidate = {
        entryId: `local_${sess.id}`,
        trackId,
        userId: profile.id,
        riderHandle: profile.handle,
        displayName: profile.displayName || profile.handle,
        bikeName: profile.bikeName || 'Track Motorcycle',
        bikeClass: profile.bikeClass || 'MiniMoto / Street',
        sessionId: sess.id,
        bestLapMs: candidateMs,
        sectorMs: sessBestLap?.sectorMs ?? [],
        theoreticalBestMs: sess.theoreticalBestMs ?? null,
        maxSpeedKmh: sessBestLap?.maxSpeedKmh ?? sess.maxSpeedKmh,
        maxLeanDeg: sessBestLap
          ? Math.max(sessBestLap.maxLeanLeftDeg, sessBestLap.maxLeanRightDeg)
          : sess.maxLeanDeg,
        maxBrakeG: sessBestLap?.maxBrakeG,
        source: sess.source,
        isVerifiedGps: sess.source !== 'sim',
        achievedAtIso: sess.createdAtIso,
        isCurrentUser: true,
        referenceSamples: sessBestLap?.samples,
      };
    }
  }

  return bestCandidate;
}

/** Merge cloud rider rows with local PB (preferring the fastest valid PB if unsynced) and preview rows. */
export function mergeLeaderboardEntries(params: {
  cloudEntries: LeaderboardEntry[];
  localUserEntry: LeaderboardEntry | null;
  previewEntries: LeaderboardEntry[];
  currentUserId: string;
}): RankedLeaderboardEntry[] {
  const { cloudEntries, localUserEntry, previewEntries, currentUserId } = params;
  const byUser = new Map<string, LeaderboardEntry>();

  for (const row of cloudEntries) {
    const isMe = row.userId === currentUserId || row.isCurrentUser;
    byUser.set(row.userId, { ...row, isCurrentUser: isMe });
  }

  if (localUserEntry) {
    const existing = byUser.get(localUserEntry.userId) ?? byUser.get(currentUserId);
    if (!existing || localUserEntry.bestLapMs <= existing.bestLapMs) {
      byUser.set(localUserEntry.userId, {
        ...localUserEntry,
        isCurrentUser: true,
      });
    }
  }

  const baseList = Array.from(byUser.values());
  const finalList =
    cloudEntries.length > 0 ? baseList : [...baseList, ...previewEntries];

  const myBestMs =
    finalList.find((e) => e.isCurrentUser)?.bestLapMs ??
    localUserEntry?.bestLapMs ??
    null;

  return rankLeaderboardEntries(finalList, myBestMs);
}

/** Generate clearly-flagged sample calibration benchmarks when cloud Supabase is not yet connected. */
export function buildPreviewBenchmarkRivals(track: TrackDefinition): LeaderboardEntry[] {
  const lengthM = Math.max(600, track.lengthMeters || 900);
  // Target ~75 km/h circuit pace scaled realistically for kart/mini-moto tracks
  const avgSpeedMs = track.category === 'karting' ? 14.5 : track.category === 'hillclimb' ? 15.8 : 18.2;
  const baseLapMs = Math.round((lengthM / avgSpeedMs) * 1000);
  const sectorCount = Math.max(1, track.gates.filter((g) => g.type === 'sector').length + 1);

  const splitSectors = (totalMs: number): number[] => {
    const weights =
      sectorCount === 1
        ? [1]
        : sectorCount === 2
          ? [0.48, 0.52]
          : [0.34, 0.35, 0.31];
    return weights.map((w) => Math.round(totalMs * w));
  };

  return [
    {
      entryId: `preview_${track.id}_1`,
      trackId: track.id,
      userId: 'preview_rider_1',
      riderHandle: 'arjun_r15',
      displayName: 'Arjun Nair (Preview)',
      bikeName: 'Yamaha R15M',
      bikeClass: '155cc Supersport',
      sessionId: `preview_sess_1_${track.id}`,
      bestLapMs: Math.round(baseLapMs * 0.965),
      sectorMs: splitSectors(Math.round(baseLapMs * 0.965)),
      theoreticalBestMs: Math.round(baseLapMs * 0.958),
      maxSpeedKmh: 76.4,
      maxLeanDeg: 43,
      maxBrakeG: 0.94,
      source: 'esp32_import',
      isVerifiedGps: true,
      achievedAtIso: '2026-11-29T08:15:00.000Z',
      isCurrentUser: false,
      isPreviewBenchmark: true,
    },
    {
      entryId: `preview_${track.id}_2`,
      trackId: track.id,
      userId: 'preview_rider_2',
      riderHandle: 'karthik_390',
      displayName: 'Karthik Rao (Preview)',
      bikeName: 'KTM RC / MiniGP',
      bikeClass: 'Track Prepped',
      sessionId: `preview_sess_2_${track.id}`,
      bestLapMs: Math.round(baseLapMs * 0.992),
      sectorMs: splitSectors(Math.round(baseLapMs * 0.992)),
      theoreticalBestMs: Math.round(baseLapMs * 0.985),
      maxSpeedKmh: 74.8,
      maxLeanDeg: 40,
      maxBrakeG: 0.88,
      source: 'phone_gps',
      isVerifiedGps: true,
      achievedAtIso: '2026-11-28T10:40:00.000Z',
      isCurrentUser: false,
      isPreviewBenchmark: true,
    },
    {
      entryId: `preview_${track.id}_3`,
      trackId: track.id,
      userId: 'preview_rider_3',
      riderHandle: 'meera_track',
      displayName: 'Meera V (Preview)',
      bikeName: 'Apache RR / 200',
      bikeClass: 'Club Novice',
      sessionId: `preview_sess_3_${track.id}`,
      bestLapMs: Math.round(baseLapMs * 1.035),
      sectorMs: splitSectors(Math.round(baseLapMs * 1.035)),
      theoreticalBestMs: Math.round(baseLapMs * 1.022),
      maxSpeedKmh: 71.2,
      maxLeanDeg: 35,
      maxBrakeG: 0.79,
      source: 'phone_gps',
      isVerifiedGps: true,
      achievedAtIso: '2026-11-27T07:50:00.000Z',
      isCurrentUser: false,
      isPreviewBenchmark: true,
    },
  ];
}

export interface HeadToHeadComparison {
  lapDeltaMs: number | null; // userBestMs - rivalBestMs (negative = user is faster)
  sectorDeltasMs: Array<number | null>;
  speedDeltaKmh: number | null; // user - rival (positive = user faster Vmax)
  leanDeltaDeg: number | null; // user - rival
  distancePoints: DistanceComparisonPoint[];
}

/** Compare the current rider's PB against a selected leaderboard rival. */
export function computeHeadToHeadComparison(
  userEntry: LeaderboardEntry | null,
  rivalEntry: LeaderboardEntry,
): HeadToHeadComparison {
  if (!userEntry) {
    return {
      lapDeltaMs: null,
      sectorDeltasMs: rivalEntry.sectorMs.map(() => null),
      speedDeltaKmh: null,
      leanDeltaDeg: null,
      distancePoints: [],
    };
  }

  const sectorCount = Math.max(userEntry.sectorMs.length, rivalEntry.sectorMs.length);
  const sectorDeltasMs: Array<number | null> = [];
  for (let i = 0; i < sectorCount; i++) {
    const u = userEntry.sectorMs[i];
    const r = rivalEntry.sectorMs[i];
    sectorDeltasMs.push(typeof u === 'number' && typeof r === 'number' ? u - r : null);
  }

  let distancePoints: DistanceComparisonPoint[] = [];
  if (
    userEntry.referenceSamples &&
    userEntry.referenceSamples.length >= 2 &&
    rivalEntry.referenceSamples &&
    rivalEntry.referenceSamples.length >= 2
  ) {
    const asLap = (e: LeaderboardEntry): LapRecord => ({
      lapNumber: 1,
      lapTimeMs: e.bestLapMs,
      startTimeMs: 0,
      endTimeMs: e.bestLapMs,
      valid: true,
      isOutlap: false,
      sectorMs: e.sectorMs,
      maxSpeedKmh: e.maxSpeedKmh,
      avgSpeedKmh: e.maxSpeedKmh * 0.7,
      maxLeanLeftDeg: e.maxLeanDeg,
      maxLeanRightDeg: e.maxLeanDeg,
      maxBrakeG: e.maxBrakeG ?? 0,
      maxAccelG: 0,
      samples: e.referenceSamples ?? [],
    });
    distancePoints = buildDistanceComparison(asLap(rivalEntry), asLap(userEntry), 15);
  }

  return {
    lapDeltaMs: userEntry.bestLapMs - rivalEntry.bestLapMs,
    sectorDeltasMs,
    speedDeltaKmh: userEntry.maxSpeedKmh - rivalEntry.maxSpeedKmh,
    leanDeltaDeg: userEntry.maxLeanDeg - rivalEntry.maxLeanDeg,
    distancePoints,
  };
}
