import {
  Cloud,
  CloudOff,
  Flame,
  Gauge,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDelta, formatLapTime, formatSectorTime } from '../engine/formatters';
import {
  buildPreviewBenchmarkRivals,
  computeHeadToHeadComparison,
  findUserBestEntryForTrack,
  mergeLeaderboardEntries,
} from '../engine/leaderboard';
import type {
  CloudMode,
  LapRecord,
  LeaderboardEntry,
  RiderProfile,
  SavedSessionSummary,
  SensorSource,
  TrackDefinition,
} from '../types/telemetry';

interface TrackLeaderboardViewProps {
  track: TrackDefinition;
  cloudMode: CloudMode;
  riderProfile: RiderProfile;
  cloudEntries: LeaderboardEntry[];
  savedSessions: SavedSessionSummary[];
  liveLaps: LapRecord[];
  liveTheoreticalBestMs: number | null;
  liveSource: SensorSource;
  loading: boolean;
  onRefresh: (verifiedOnly: boolean) => void;
  onOpenAccountModal: () => void;
  onSwitchToSplit?: () => void;
  onLoadDemoSession?: () => void;
}

export function TrackLeaderboardView({
  track,
  cloudMode,
  riderProfile,
  cloudEntries,
  savedSessions,
  liveLaps,
  liveTheoreticalBestMs,
  liveSource,
  loading,
  onRefresh,
  onOpenAccountModal,
  onSwitchToSplit,
  onLoadDemoSession,
}: TrackLeaderboardViewProps) {
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [selectedRivalId, setSelectedRivalId] = useState<string | null>(null);

  const localUserBest = useMemo(
    () =>
      findUserBestEntryForTrack({
        trackId: track.id,
        savedSessions,
        liveLaps,
        liveTheoreticalBestMs,
        liveSource,
        profile: riderProfile,
        verifiedOnly,
      }),
    [
      track.id,
      savedSessions,
      liveLaps,
      liveTheoreticalBestMs,
      liveSource,
      riderProfile,
      verifiedOnly,
    ],
  );

  const filteredCloudEntries = useMemo(
    () => (verifiedOnly ? cloudEntries.filter((e) => e.isVerifiedGps) : cloudEntries),
    [cloudEntries, verifiedOnly],
  );

  const previewRivals = useMemo(() => buildPreviewBenchmarkRivals(track), [track]);

  const rankedEntries = useMemo(
    () =>
      mergeLeaderboardEntries({
        cloudEntries: filteredCloudEntries,
        localUserEntry: localUserBest,
        previewEntries: previewRivals,
        currentUserId: riderProfile.id,
      }),
    [filteredCloudEntries, localUserBest, previewRivals, riderProfile.id],
  );

  const nonUserRivals = useMemo(
    () => rankedEntries.filter((e) => !e.isCurrentUser),
    [rankedEntries],
  );

  const selectedRival =
    nonUserRivals.find((r) => r.entryId === selectedRivalId) ?? nonUserRivals[0] ?? null;

  const headToHead = useMemo(
    () =>
      selectedRival
        ? computeHeadToHeadComparison(localUserBest, selectedRival)
        : null,
    [localUserBest, selectedRival],
  );

  const showingCloudRows = filteredCloudEntries.length > 0;

  return (
    <div className="flex flex-1 flex-col gap-2.5">
      {/* Header & Filter Bar */}
      <section className="telemetry-panel rounded-xl p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-red-500" />
              <h2 className="display-heading text-sm font-bold uppercase tracking-wider text-white sm:text-base">
                Rider Standings & Best Timing Comparison — {track.name}
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-neutral-400">
              Compare lap records, sector splits, exit speeds, and lean angles against online rivals.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-neutral-800 bg-black p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setVerifiedOnly(false);
                  onRefresh(false);
                }}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  !verifiedOnly ? 'bg-neutral-800 text-white' : 'text-neutral-400 hover:text-white'
                }`}
              >
                All Runs
              </button>
              <button
                type="button"
                onClick={() => {
                  setVerifiedOnly(true);
                  onRefresh(true);
                }}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                  verifiedOnly
                    ? 'bg-red-600/25 text-red-300 ring-1 ring-red-500/40'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                <ShieldCheck className="h-3 w-3" /> GPS Verified
              </button>
            </div>

            {cloudMode === 'supabase' ? (
              <button
                type="button"
                onClick={() => onRefresh(verifiedOnly)}
                disabled={loading}
                className="flex items-center gap-1 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:border-red-500/50 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={onOpenAccountModal}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-600/20 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-red-600/30"
            >
              {cloudMode === 'supabase' ? (
                <Cloud className="h-3.5 w-3.5 text-red-400" />
              ) : (
                <CloudOff className="h-3.5 w-3.5 text-red-400" />
              )}
              <span>{cloudMode === 'supabase' ? `@${riderProfile.handle}` : 'Connect DB / Account'}</span>
            </button>
          </div>
        </div>

        {/* Mode Banner */}
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
            showingCloudRows
              ? 'border-neutral-700 bg-black/70 text-neutral-200'
              : 'border-red-500/35 bg-red-600/10 text-neutral-200'
          }`}
        >
          {showingCloudRows ? (
            <span>
              <strong className="text-white">Live Supabase Leaderboard:</strong> showing{' '}
              {rankedEntries.length} ranked riders from PostgreSQL (`track_leaderboard`).
            </span>
          ) : cloudMode === 'supabase' ? (
            <span>
              <strong className="text-white">Supabase Live — First Lap Open for P1:</strong>{' '}
              No online rider sessions synced for this track yet, so calibration preview
              benchmarks are shown alongside your PB. Sign in &amp; sync a ride to claim P1.
            </span>
          ) : (
            <span>
              <strong className="text-red-400">Preview Benchmarks + Local IndexedDB:</strong>{' '}
              Supabase cloud credentials aren&apos;t connected yet, so sample rival benchmarks are
              shown for comparison testing alongside your local PB.
            </span>
          )}
          {!localUserBest ? (
            <button
              type="button"
              onClick={onSwitchToSplit ?? onLoadDemoSession}
              className="flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-red-500"
            >
              <Sparkles className="h-3 w-3" />{' '}
              {onSwitchToSplit ? 'Go to Split Dash to Record Laps' : 'Record / Load Demo Lap to Compare'}
            </button>
          ) : null}
        </div>
      </section>

      {/* Standings Table */}
      <section
        aria-label="Track leaderboard standings"
        className="telemetry-panel overflow-hidden rounded-xl"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-neutral-800 bg-neutral-900 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              <tr>
                <th className="px-3 py-2.5">Pos</th>
                <th className="px-3 py-2.5">Rider / Machine</th>
                <th className="px-3 py-2.5">Best Lap</th>
                <th className="px-3 py-2.5">Gap P1</th>
                <th className="px-3 py-2.5">Sectors</th>
                <th className="px-3 py-2.5">Vmax / Lean</th>
                <th className="px-3 py-2.5">vs Your PB</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-800 bg-black/75">
              {rankedEntries.map((entry) => {
                const isSelected = selectedRival?.entryId === entry.entryId;
                return (
                  <tr
                    key={entry.entryId}
                    onClick={() => {
                      if (!entry.isCurrentUser) setSelectedRivalId(entry.entryId);
                    }}
                    className={`transition ${
                      entry.isCurrentUser
                        ? 'bg-neutral-900/90'
                        : isSelected
                          ? 'cursor-pointer bg-red-600/15'
                          : 'cursor-pointer hover:bg-neutral-900/50'
                    }`}
                  >
                    <td className="tabular-telemetry px-3 py-2.5 font-extrabold">
                      <span
                        className={`inline-flex min-w-[28px] items-center justify-center rounded px-1.5 py-0.5 text-[11px] ${
                          entry.rank === 1
                            ? 'bg-red-600 text-white'
                            : entry.rank <= 3
                              ? 'bg-neutral-800 text-white'
                              : 'bg-neutral-900 text-neutral-400'
                        }`}
                      >
                        P{entry.rank}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-white">@{entry.riderHandle}</span>
                        {entry.isCurrentUser ? (
                          <span className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-black">
                            <UserCheck className="h-2.5 w-2.5" /> You
                          </span>
                        ) : null}
                        {entry.isPreviewBenchmark ? (
                          <span className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-neutral-400">
                            Preview
                          </span>
                        ) : entry.source === 'sim' ? (
                          <span className="rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-neutral-400">
                            Sim
                          </span>
                        ) : (
                          <span className="rounded border border-red-500/40 bg-red-600/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-red-300">
                            {entry.source === 'esp32_import' ? 'Logger' : 'GPS'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-400">
                        {entry.bikeName} • {entry.bikeClass}
                      </div>
                    </td>
                    <td
                      className={`tabular-telemetry px-3 py-2.5 text-sm font-extrabold ${
                        entry.rank === 1 ? 'text-red-400' : 'text-white'
                      }`}
                    >
                      {formatLapTime(entry.bestLapMs)}
                    </td>
                    <td className="tabular-telemetry px-3 py-2.5 text-neutral-300">
                      {entry.gapToP1Ms === 0 ? (
                        <span className="text-red-400 font-bold">LEADER</span>
                      ) : (
                        `+${(entry.gapToP1Ms / 1000).toFixed(2)}s`
                      )}
                    </td>
                    <td className="tabular-telemetry px-3 py-2.5 text-neutral-300">
                      {entry.sectorMs.length > 0
                        ? entry.sectorMs.map((s) => formatSectorTime(s)).join(' / ')
                        : '--'}
                    </td>
                    <td className="tabular-telemetry px-3 py-2.5 text-neutral-300">
                      <span className="font-semibold text-white">{entry.maxSpeedKmh.toFixed(1)}</span>
                      <span className="mx-1 text-neutral-600">•</span>
                      <span className="text-neutral-300">{entry.maxLeanDeg.toFixed(0)}°</span>
                    </td>
                    <td className="tabular-telemetry px-3 py-2.5 font-bold">
                      {entry.isCurrentUser ? (
                        <span className="text-neutral-400">Your PB</span>
                      ) : entry.deltaToUserBestMs === null ? (
                        <span className="text-neutral-500">—</span>
                      ) : (
                        <span
                          className={
                            entry.deltaToUserBestMs <= 0 ? 'text-white' : 'text-red-400'
                          }
                        >
                          {formatDelta(entry.deltaToUserBestMs)}s
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Head-to-Head Rival Comparison Card */}
      {selectedRival && headToHead ? (
        <section
          aria-label="Head to head rider comparison"
          className="telemetry-panel rounded-xl p-3.5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-red-500" />
              <h3 className="display-heading text-xs font-bold uppercase tracking-wider text-white sm:text-sm">
                Head-to-Head Timing Comparison: @{riderProfile.handle} vs @{selectedRival.riderHandle}
              </h3>
            </div>
            {headToHead.lapDeltaMs !== null ? (
              <span
                className={`tabular-telemetry rounded-md px-2.5 py-1 text-xs font-extrabold ${
                  headToHead.lapDeltaMs <= 0
                    ? 'bg-white text-black'
                    : 'bg-red-600/20 text-red-300 ring-1 ring-red-500/40'
                }`}
              >
                {headToHead.lapDeltaMs <= 0
                  ? `You lead by ${(Math.abs(headToHead.lapDeltaMs) / 1000).toFixed(2)}s`
                  : `Rival ahead by ${(headToHead.lapDeltaMs / 1000).toFixed(2)}s`}
              </span>
            ) : (
              <span className="text-xs text-neutral-400">
                Complete a valid lap on {track.name} to unlock live delta vs @{selectedRival.riderHandle}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {/* Lap & Pace Card */}
            <div className="rounded-xl border border-neutral-800 bg-black/70 p-3">
              <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                Best Lap Comparison
              </div>
              <div className="flex items-baseline justify-between text-xs">
                <span className="text-neutral-400">Your PB</span>
                <span className="tabular-telemetry text-base font-extrabold text-white">
                  {localUserBest ? formatLapTime(localUserBest.bestLapMs) : '--:--.--'}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between text-xs">
                <span className="text-neutral-400">@{selectedRival.riderHandle}</span>
                <span className="tabular-telemetry text-base font-extrabold text-red-400">
                  {formatLapTime(selectedRival.bestLapMs)}
                </span>
              </div>
            </div>

            {/* Vmax & Lean Card */}
            <div className="rounded-xl border border-neutral-800 bg-black/70 p-3">
              <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                <span>Speed & Lean Attack</span>
                <Gauge className="h-3.5 w-3.5 text-red-500" />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-400">Vmax</span>
                <span className="tabular-telemetry font-bold text-white">
                  {localUserBest ? `${localUserBest.maxSpeedKmh.toFixed(1)}` : '--'} vs{' '}
                  <span className="text-red-400">{selectedRival.maxSpeedKmh.toFixed(1)}</span> km/h
                  {headToHead.speedDeltaKmh !== null ? (
                    <span className="ml-1 text-[10px] text-neutral-300">
                      ({headToHead.speedDeltaKmh >= 0 ? '+' : ''}
                      {headToHead.speedDeltaKmh.toFixed(1)})
                    </span>
                  ) : null}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-xs">
                <span className="text-neutral-400">Max Lean</span>
                <span className="tabular-telemetry font-bold text-white">
                  {localUserBest ? `${localUserBest.maxLeanDeg.toFixed(0)}°` : '--'} vs{' '}
                  <span className="text-red-400">{selectedRival.maxLeanDeg.toFixed(0)}°</span>
                  {headToHead.leanDeltaDeg !== null ? (
                    <span className="ml-1 text-[10px] text-neutral-300">
                      ({headToHead.leanDeltaDeg >= 0 ? '+' : ''}
                      {headToHead.leanDeltaDeg.toFixed(0)}°)
                    </span>
                  ) : null}
                </span>
              </div>
            </div>

            {/* Sector Splits Comparison */}
            <div className="rounded-xl border border-neutral-800 bg-black/70 p-3">
              <div className="mb-2 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                <span>Sector Deltas</span>
                <Flame className="h-3.5 w-3.5 text-red-500" />
              </div>
              <div className="space-y-1 text-xs">
                {headToHead.sectorDeltasMs.length > 0 ? (
                  headToHead.sectorDeltasMs.map((secDelta, idx) => (
                    <div key={idx} className="flex items-center justify-between">
                      <span className="font-semibold text-neutral-300">S{idx + 1}</span>
                      <span className="tabular-telemetry text-neutral-400">
                        {localUserBest?.sectorMs[idx]
                          ? formatSectorTime(localUserBest.sectorMs[idx])
                          : '--.--'}{' '}
                        /{' '}
                        {selectedRival.sectorMs[idx]
                          ? formatSectorTime(selectedRival.sectorMs[idx])
                          : '--.--'}
                      </span>
                      <span
                        className={`tabular-telemetry font-bold ${
                          secDelta === null
                            ? 'text-neutral-500'
                            : secDelta <= 0
                              ? 'text-white'
                              : 'text-red-400'
                        }`}
                      >
                        {secDelta !== null ? `${formatDelta(secDelta)}s` : '--'}
                      </span>
                    </div>
                  ))
                ) : (
                  <span className="text-neutral-500">Sector splits unavailable for this run.</span>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
