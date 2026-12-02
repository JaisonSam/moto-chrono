import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLocalDatabaseStats,
  loadShadowSessions,
  MOTO_CHRONO_DB_NAME,
  saveShadowSessions,
} from '../../db/indexedDb';
import { getCloudMode, getSupabaseConfig } from '../../db/supabaseClient';
import {
  buildCloudLapPayloads,
  buildCloudSessionPayload,
  syncSessionToCloud,
} from '../../db/syncRepository';
import {
  buildPreviewBenchmarkRivals,
  computeHeadToHeadComparison,
  findUserBestEntryForTrack,
  mergeLeaderboardEntries,
  rankLeaderboardEntries,
} from '../leaderboard';
import { BUILTIN_TRACKS } from '../tracks';
import type { LapRecord, RiderProfile, SavedSessionSummary } from '../../types/telemetry';

function makeLap(partial: Partial<LapRecord> & { lapNumber: number; lapTimeMs: number }): LapRecord {
  return {
    startTimeMs: 0,
    endTimeMs: partial.lapTimeMs,
    valid: true,
    isOutlap: false,
    sectorMs: [18000, 19000, partial.lapTimeMs - 37000],
    maxSpeedKmh: 74.5,
    avgSpeedKmh: 58.2,
    maxLeanLeftDeg: 38,
    maxLeanRightDeg: 40,
    maxBrakeG: 0.9,
    maxAccelG: 0.65,
    samples: [],
    ...partial,
  };
}

const TEST_PROFILE: RiderProfile = {
  id: 'rider_123',
  handle: 'jaison_moto',
  displayName: 'Jaison Sam',
  bikeName: 'MiniGP 155',
  bikeClass: '155cc Track',
  homeCity: 'Bengaluru',
  isLocalDraft: false,
};

describe('Leaderboard ranking & database repository helpers', () => {
  it('ranks leaderboard entries fastest-first and ignores invalid/outlap laps for user PB', () => {
    const invalidFastLap = makeLap({ lapNumber: 1, lapTimeMs: 42000, valid: false });
    const outlapFast = makeLap({ lapNumber: 2, lapTimeMs: 43000, isOutlap: true });
    const validPbLap = makeLap({ lapNumber: 3, lapTimeMs: 53200, maxSpeedKmh: 76.2 });

    const saved: SavedSessionSummary[] = [
      {
        id: 'sess_saved_1',
        trackId: 'aruani-grid',
        trackName: 'Aruani Grid',
        source: 'phone_gps',
        createdAtIso: '2026-12-01T00:00:00.000Z',
        bestLapMs: 54100,
        lapCount: 1,
        maxSpeedKmh: 73.1,
        maxLeanDeg: 37,
        laps: [makeLap({ lapNumber: 1, lapTimeMs: 54100 })],
      },
    ];

    const userBest = findUserBestEntryForTrack({
      trackId: 'aruani-grid',
      savedSessions: saved,
      liveLaps: [invalidFastLap, outlapFast, validPbLap],
      liveTheoreticalBestMs: 52800,
      liveSource: 'esp32_import',
      profile: TEST_PROFILE,
      verifiedOnly: true,
    });

    expect(userBest).not.toBeNull();
    expect(userBest?.bestLapMs).toBe(53200);
    expect(userBest?.isVerifiedGps).toBe(true);

    const rivals = buildPreviewBenchmarkRivals(BUILTIN_TRACKS[0]);
    const ranked = mergeLeaderboardEntries({
      cloudEntries: [],
      localUserEntry: userBest,
      previewEntries: rivals,
      currentUserId: TEST_PROFILE.id,
    });

    expect(ranked.length).toBe(rivals.length + 1);
    for (let i = 1; i < ranked.length; i++) {
      expect(ranked[i].bestLapMs).toBeGreaterThanOrEqual(ranked[i - 1].bestLapMs);
      expect(ranked[i].rank).toBe(i + 1);
    }
    expect(ranked[0].gapToP1Ms).toBe(0);
  });

  it('computes head-to-head lap, sector, Vmax, and lean deltas accurately', () => {
    const userBest = findUserBestEntryForTrack({
      trackId: 'aruani-grid',
      savedSessions: [],
      liveLaps: [makeLap({ lapNumber: 1, lapTimeMs: 54000, sectorMs: [18000, 18500, 17500], maxSpeedKmh: 75.5, maxLeanRightDeg: 41 })],
      liveTheoreticalBestMs: 54000,
      liveSource: 'phone_gps',
      profile: TEST_PROFILE,
    })!;

    const rival = buildPreviewBenchmarkRivals(BUILTIN_TRACKS[0])[0];
    const cmp = computeHeadToHeadComparison(userBest, rival);

    expect(cmp.lapDeltaMs).toBe(userBest.bestLapMs - rival.bestLapMs);
    expect(cmp.speedDeltaKmh).toBeCloseTo(userBest.maxSpeedKmh - rival.maxSpeedKmh, 4);
    expect(cmp.leanDeltaDeg).toBeCloseTo(userBest.maxLeanDeg - rival.maxLeanDeg, 4);
    expect(cmp.sectorDeltasMs.length).toBeGreaterThanOrEqual(3);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('computes rank & local database statistics while excluding simulation sessions from storage and cloud sync', async () => {
    const ranked = rankLeaderboardEntries([], null);
    expect(ranked).toEqual([]);

    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    expect(getSupabaseConfig().source).toBe('unconfigured');
    expect(getCloudMode()).toBe('local_offline');

    vi.stubEnv('VITE_SUPABASE_URL', 'https://yflmgimhoedvssfuizid.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_JqrEejyfYV0PF-0otKJG4w_CKZGMvmq');
    expect(getSupabaseConfig().source).toBe('env');
    expect(getCloudMode()).toBe('supabase');

    const simSession: SavedSessionSummary = {
      id: 'sim_ignored',
      trackId: 'aruani-grid',
      trackName: 'Aruani Grid',
      source: 'sim',
      syncStatus: 'pending_sync',
      createdAtIso: '2026-12-01T00:00:00.000Z',
      bestLapMs: 52000,
      lapCount: 5,
      maxSpeedKmh: 76,
      maxLeanDeg: 41,
      laps: [],
    };
    const espSession: SavedSessionSummary = {
      id: 's1',
      trackId: 'aruani-grid',
      trackName: 'Aruani Grid',
      source: 'esp32_import',
      syncStatus: 'pending_sync',
      createdAtIso: '2026-12-01T00:00:00.000Z',
      bestLapMs: 54000,
      lapCount: 4,
      maxSpeedKmh: 75,
      maxLeanDeg: 40,
      laps: [],
    };
    const phoneSession: SavedSessionSummary = {
      id: 's2',
      trackId: 'aruani-grid',
      trackName: 'Aruani Grid',
      source: 'phone_gps',
      syncStatus: 'synced',
      createdAtIso: '2026-12-01T01:00:00.000Z',
      bestLapMs: 53500,
      lapCount: 3,
      maxSpeedKmh: 76,
      maxLeanDeg: 42,
      laps: [],
    };

    const stats = buildLocalDatabaseStats({
      engine: 'IndexedDB',
      sessions: [simSession, espSession, phoneSession],
      customTrackCount: 2,
      gateOverrideCount: 1,
    });

    expect(stats.dbName).toBe(MOTO_CHRONO_DB_NAME);
    expect(stats.sessionCount).toBe(2);
    expect(stats.lapCount).toBe(7);
    expect(stats.pendingSyncCount).toBe(1);
    expect(stats.syncedCount).toBe(1);
    expect(stats.customTrackCount).toBe(2);
    expect(stats.gateOverrideCount).toBe(1);

    const storageMap = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storageMap.get(k) ?? null,
      setItem: (k: string, v: string) => storageMap.set(k, v),
      removeItem: (k: string) => storageMap.delete(k),
    });
    saveShadowSessions([simSession, espSession]);
    const loadedShadow = loadShadowSessions();
    expect(loadedShadow.map((s) => s.id)).toEqual(['s1']);
    vi.unstubAllGlobals();

    const cloudSimRes = await syncSessionToCloud({ session: simSession, userId: 'user_1' });
    expect(cloudSimRes.ok).toBe(false);
    expect(cloudSimRes.error).toMatch(/Simulation sessions/i);
  });

  it('rounds floating-point millisecond telemetry values to Postgres integers for cloud sync', () => {
    const floatSession: SavedSessionSummary = {
      id: 'sess_float_test',
      trackId: 'aruani-grid',
      trackName: 'Aruani Grid',
      source: 'phone_gps',
      createdAtIso: '2026-12-02T07:45:00.000Z',
      bestLapMs: 69193.39038085938,
      theoreticalBestMs: 68412.82,
      consistencyScore: 91.6,
      lapCount: 1,
      validLapCount: 1,
      maxSpeedKmh: 75.4,
      maxLeanDeg: 39.2,
      laps: [
        makeLap({
          lapNumber: 1,
          lapTimeMs: 69193.39038085938,
          sectorMs: [20157.456787109375, 24100.49, 24935.44],
        }),
      ],
    };

    const sessRow = buildCloudSessionPayload(floatSession, 'user_1');
    expect(Number.isInteger(sessRow.best_lap_ms)).toBe(true);
    expect(sessRow.best_lap_ms).toBe(69193);
    expect(sessRow.theoretical_best_ms).toBe(68413);
    expect(sessRow.consistency_score).toBe(92);

    const lapRows = buildCloudLapPayloads(floatSession, 'user_1');
    expect(Number.isInteger(lapRows[0].lap_time_ms)).toBe(true);
    expect(lapRows[0].lap_time_ms).toBe(69193);
    expect(lapRows[0].sector_ms).toEqual([20157, 24100, 24935]);
    expect(lapRows[0].sector_ms.every((n) => Number.isInteger(n))).toBe(true);
  });
});
