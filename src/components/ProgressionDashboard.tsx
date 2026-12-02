import {
  Activity,
  Award,
  Ban,
  CheckCircle2,
  CornerDownRight,
  Flame,
  Gauge,
  History,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { compareCorners, detectCornersFromLap } from '../engine/corners';
import { formatDelta, formatLapTime, formatSectorTime } from '../engine/formatters';
import {
  buildDistanceComparison,
  buildStintProgression,
  getTrackPersonalBestSummary,
  isLapIncluded,
} from '../engine/progression';
import type {
  LiveTimingSnapshot,
  SavedSessionSummary,
  TrackDefinition,
} from '../types/telemetry';
import { TrackMapCanvas } from './TrackMapCanvas';

interface ProgressionDashboardProps {
  track: TrackDefinition;
  snapshot: LiveTimingSnapshot;
  savedSessions: SavedSessionSummary[];
  deviceConnected?: boolean;
  onLoadSampleSession: () => void;
  onSwitchToDash: () => void;
  onToggleLapValid?: (lapNumber: number) => void;
  onToggleLapOutlap?: (lapNumber: number) => void;
}

function buildPolylinePath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

export function ProgressionDashboard({
  track,
  snapshot,
  savedSessions,
  deviceConnected = false,
  onLoadSampleSession,
  onSwitchToDash,
  onToggleLapValid,
  onToggleLapOutlap,
}: ProgressionDashboardProps) {
  const laps = snapshot.laps;
  const prog = snapshot.progression;

  const validLaps = useMemo(() => laps.filter(isLapIncluded), [laps]);
  const defaultRefLapNum =
    snapshot.bestLapNumber ?? validLaps[0]?.lapNumber ?? laps[0]?.lapNumber ?? 1;

  const defaultCompareLapNum = useMemo(() => {
    if (laps.length < 2) return laps[0]?.lapNumber ?? 1;
    const pool = validLaps.length >= 2 ? validLaps : laps;
    const latest = pool[pool.length - 1].lapNumber;
    if (latest !== defaultRefLapNum) return latest;
    return pool[0].lapNumber;
  }, [laps, validLaps, defaultRefLapNum]);

  const [selectedRefLapNum, setSelectedRefLapNum] = useState<number | null>(null);
  const [selectedCompareLapNum, setSelectedCompareLapNum] = useState<number | null>(null);

  const refLap =
    laps.find((l) => l.lapNumber === (selectedRefLapNum ?? defaultRefLapNum)) ??
    laps[0];
  const compareLap =
    laps.find((l) => l.lapNumber === (selectedCompareLapNum ?? defaultCompareLapNum)) ??
    laps[laps.length - 1];

  const pbSummary = useMemo(
    () => getTrackPersonalBestSummary(track.id, snapshot.bestLapMs, savedSessions),
    [track.id, snapshot.bestLapMs, savedSessions],
  );

  const stints = useMemo(
    () =>
      buildStintProgression(
        track.id,
        laps,
        prog,
        snapshot.bestLapMs,
        savedSessions,
      ),
    [track.id, laps, prog, snapshot.bestLapMs, savedSessions],
  );

  const distancePoints = useMemo(() => {
    if (!refLap || !compareLap || laps.length < 2) return [];
    return buildDistanceComparison(refLap, compareLap, 10);
  }, [refLap, compareLap, laps.length]);

  const detectedCorners = useMemo(() => {
    if (!refLap) return [];
    return detectCornersFromLap(refLap);
  }, [refLap]);

  const cornerRows = useMemo(() => {
    if (!refLap || !compareLap || laps.length < 2) return [];
    return compareCorners(refLap, compareLap);
  }, [refLap, compareLap, laps.length]);

  if (laps.length === 0) {
    return (
      <section
        aria-label="Rider progression empty state"
        className="telemetry-panel flex flex-1 flex-col items-center justify-center rounded-xl p-8 text-center"
      >
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-red-600/20 text-red-500 ring-1 ring-red-500/40">
          <TrendingUp className="h-6 w-6" />
        </div>
        <h2 className="display-heading text-lg font-bold uppercase tracking-wider text-white">
          Rider Progression Quickview
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-neutral-400 sm:text-sm">
          Complete at least 1–2 laps to unlock lap-over-lap pace gain, consistency scoring,
          corner-by-corner apex analysis, dual-lap racing line overlay, and stint progression.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {!deviceConnected ? (
            <button
              type="button"
              onClick={onLoadSampleSession}
              className="flex items-center gap-2 rounded-xl bg-red-600 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide text-white transition hover:bg-red-500"
            >
              <Sparkles className="h-4 w-4" />
              <span>Load 4-Lap Demo Session</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onSwitchToDash}
            className="rounded-xl border border-neutral-700 bg-neutral-900 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-white transition hover:border-neutral-500"
          >
            {deviceConnected ? 'Go to Split Dash to Record Laps' : 'Back to Split Dash'}
          </button>
        </div>
      </section>
    );
  }

  const firstValidLap = validLaps[0] ?? laps[0];
  const bestValidLap =
    validLaps.find((l) => l.lapNumber === snapshot.bestLapNumber) ?? firstValidLap;

  // Pace chart scaling
  const lapTimes = prog.lapEntries.map((e) => e.lapTimeMs);
  const minLapMs = Math.min(...lapTimes);
  const maxLapMs = Math.max(...lapTimes);
  const spanMs = Math.max(800, maxLapMs - minLapMs);
  const yMin = minLapMs - spanMs * 0.2;
  const yMax = maxLapMs + spanMs * 0.15;

  const trendBadge =
    prog.paceTrend === 'improving'
      ? { label: 'Improving', cls: 'bg-white/15 text-white ring-white/30', Icon: TrendingDown }
      : prog.paceTrend === 'fading'
        ? { label: 'Fading Pace', cls: 'bg-red-600/20 text-red-300 ring-red-500/40', Icon: TrendingUp }
        : prog.paceTrend === 'steady'
          ? { label: 'Steady Pace', cls: 'bg-neutral-800 text-neutral-200 ring-neutral-600', Icon: Activity }
          : { label: 'Baseline', cls: 'bg-neutral-900 text-neutral-300 ring-neutral-700', Icon: Activity };

  const TrendIcon = trendBadge.Icon;

  return (
    <div className="flex flex-1 flex-col gap-2.5">
      {/* 1. Top 4 Rider Progression KPI Cards */}
      <section
        aria-label="Rider progression KPIs"
        className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {/* KPI 1: Session Pace Gain */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            <span>Session Gain (L{firstValidLap.lapNumber} → Best)</span>
            <span
              className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 ${trendBadge.cls}`}
            >
              <TrendIcon className="h-3 w-3" />
              {trendBadge.label}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`tabular-telemetry text-3xl font-extrabold leading-none ${
                prog.sessionGainMs !== null && prog.sessionGainMs < 0
                  ? 'text-white'
                  : 'text-neutral-200'
              }`}
            >
              {prog.sessionGainMs !== null ? `${formatDelta(prog.sessionGainMs)}s` : 'Baseline'}
            </span>
            {prog.sessionGainPct !== null ? (
              <span className="tabular-telemetry text-xs font-semibold text-neutral-300">
                ({prog.sessionGainPct.toFixed(1)}%)
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 text-[11px] text-neutral-400 tabular-telemetry">
            {prog.slopeMsPerLap !== null
              ? `Avg slope: ${formatDelta(prog.slopeMsPerLap)}s / lap • ${prog.validLapCount}/${laps.length} valid`
              : `${prog.validLapCount}/${laps.length} valid laps`}
          </div>
        </div>

        {/* KPI 2: Best vs Theoretical */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            <span>Best vs Theoretical</span>
            <Target className="h-3.5 w-3.5 text-red-500" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="tabular-telemetry text-2xl font-extrabold leading-none text-white">
              {formatLapTime(snapshot.bestLapMs)}
            </span>
            <span className="tabular-telemetry text-xs font-semibold text-neutral-300">
              Opt {formatLapTime(snapshot.theoreticalBestMs)}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-red-400 tabular-telemetry">
            {prog.potentialGainMs !== null
              ? prog.potentialGainMs > 20
                ? `${(prog.potentialGainMs / 1000).toFixed(2)}s left on track`
                : 'Optimal sector combo matched!'
              : 'Waiting for valid sector splits'}
          </div>
        </div>

        {/* KPI 3: Consistency Score */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            <span>Repeatability / Consistency</span>
            <Gauge className="h-3.5 w-3.5 text-red-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-telemetry text-3xl font-extrabold leading-none text-white">
              {prog.consistencyScore !== null ? `${prog.consistencyScore}` : '--'}
            </span>
            <span className="text-xs font-semibold text-neutral-400">/ 100</span>
          </div>
          <div className="mt-1.5 text-[11px] text-neutral-400 tabular-telemetry">
            {prog.lapSpreadMs !== null
              ? `Std dev ±${(prog.lapSpreadMs / 1000).toFixed(2)}s`
              : 'Need 2+ valid laps'}
            {prog.top3SpreadMs !== null
              ? ` • Top-3 spread ${(prog.top3SpreadMs / 1000).toFixed(2)}s`
              : ''}
          </div>
        </div>

        {/* KPI 4: All-Time Track PB */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            <span>Track Personal Best</span>
            <Award className="h-3.5 w-3.5 text-red-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-telemetry text-2xl font-extrabold leading-none text-red-400">
              {formatLapTime(pbSummary.trackPbMs)}
            </span>
            {pbSummary.isNewSessionPb ? (
              <span className="rounded bg-red-600/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-300 ring-1 ring-red-500/40">
                Session PB
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 text-[11px] text-neutral-400 tabular-telemetry">
            {pbSummary.deltaToPreviousPbMs !== null
              ? `vs saved PB: ${formatDelta(pbSummary.deltaToPreviousPbMs)}s`
              : `${stints.length} stint${stints.length > 1 ? 's' : ''} on ${track.name}`}
          </div>
        </div>
      </section>

      {/* 2. Lap Time Progression Chart + Technique Confidence Gains */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12">
        {/* Lap-by-Lap Bar Chart */}
        <section
          aria-label="Lap time progression chart"
          className="telemetry-panel rounded-xl p-3.5 lg:col-span-7"
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                Lap-by-Lap Pace Progression
              </h3>
              <p className="text-[11px] text-neutral-400">
                Click a lap to compare lines/corners, or toggle Valid / Outlap
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-semibold text-neutral-400">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-red-500" /> Best
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-white" /> Improved
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-neutral-700" /> Excluded
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:items-end sm:gap-2">
            {prog.lapEntries.map((entry) => {
              const included = entry.valid && !entry.isOutlap;
              const isBest = included && entry.lapNumber === snapshot.bestLapNumber;
              const isSelectedCompare = compareLap?.lapNumber === entry.lapNumber;
              const heightPct = Math.max(
                18,
                Math.min(100, ((entry.lapTimeMs - yMin) / Math.max(1, yMax - yMin)) * 100),
              );
              const improvedPrev =
                included && entry.deltaToPrevMs !== null && entry.deltaToPrevMs < -20;

              const barColor = !included
                ? 'bg-neutral-800'
                : isBest
                  ? 'bg-gradient-to-t from-red-700 to-red-500'
                  : improvedPrev
                    ? 'bg-gradient-to-t from-neutral-400 to-white'
                    : 'bg-gradient-to-t from-neutral-700 to-neutral-500';

              return (
                <div
                  key={entry.lapNumber}
                  className={`flex flex-1 flex-col items-center rounded-lg border p-2 transition ${
                    !included
                      ? 'border-neutral-800 bg-black/40 opacity-65'
                      : isSelectedCompare
                        ? 'border-red-500/70 bg-red-600/10'
                        : 'border-neutral-800 bg-black/60 hover:border-neutral-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCompareLapNum(entry.lapNumber)}
                    className="flex w-full flex-col items-center"
                  >
                    <span
                      className={`tabular-telemetry text-[11px] font-bold ${
                        included ? 'text-white' : 'line-through text-neutral-500'
                      }`}
                    >
                      {formatLapTime(entry.lapTimeMs)}
                    </span>
                    <span
                      className={`tabular-telemetry text-[10px] font-semibold ${
                        !included
                          ? 'text-neutral-500'
                          : entry.deltaToBestMs === 0
                            ? 'text-red-400'
                            : 'text-neutral-400'
                      }`}
                    >
                      {!included
                        ? entry.isOutlap
                          ? 'OUTLAP'
                          : 'INVALID'
                        : entry.deltaToBestMs === 0
                          ? 'BEST'
                          : formatDelta(entry.deltaToBestMs)}
                    </span>

                    <div className="mt-2 flex h-20 w-full items-end justify-center rounded bg-neutral-900 p-1">
                      <div
                        className={`w-full max-w-[36px] rounded-t transition-all ${barColor}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>

                    <span className="tabular-telemetry mt-1 text-[11px] font-bold text-neutral-300">
                      L{entry.lapNumber}
                    </span>
                  </button>

                  {onToggleLapValid && onToggleLapOutlap ? (
                    <div className="mt-1.5 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onToggleLapValid(entry.lapNumber)}
                        className={`rounded border px-1 py-0.5 text-[9px] font-bold uppercase ${
                          entry.valid
                            ? 'border-neutral-600 text-white hover:bg-neutral-800'
                            : 'border-red-500/50 bg-red-600/20 text-red-300'
                        }`}
                        title="Toggle valid / invalid"
                      >
                        {entry.valid ? (
                          <CheckCircle2 className="h-2.5 w-2.5" />
                        ) : (
                          <Ban className="h-2.5 w-2.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleLapOutlap(entry.lapNumber)}
                        className={`rounded border px-1 py-0.5 text-[9px] font-bold uppercase ${
                          entry.isOutlap
                            ? 'border-red-500/50 bg-red-600/20 text-red-300'
                            : 'border-neutral-800 text-neutral-500 hover:text-neutral-300'
                        }`}
                        title="Mark / unmark Outlap"
                      >
                        Out
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </section>

        {/* Technique & Confidence Gains */}
        <section
          aria-label="Motorcycle technique progression"
          className="telemetry-panel flex flex-col justify-between rounded-xl p-3.5 lg:col-span-5"
        >
          <div>
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                Riding Confidence Gains
              </h3>
              <Flame className="h-4 w-4 text-red-500" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-lg border border-neutral-800 bg-black/70 px-3 py-2 text-xs">
                <span className="text-neutral-400">
                  Peak Lean (L{firstValidLap.lapNumber} → L{bestValidLap.lapNumber})
                </span>
                <span className="tabular-telemetry font-bold text-white">
                  {Math.max(firstValidLap.maxLeanLeftDeg, firstValidLap.maxLeanRightDeg).toFixed(0)}° →{' '}
                  {Math.max(bestValidLap.maxLeanLeftDeg, bestValidLap.maxLeanRightDeg).toFixed(0)}°
                  {prog.leanProgressionDeg !== null ? (
                    <span className="ml-1.5 text-[11px] text-neutral-300">
                      ({prog.leanProgressionDeg >= 0 ? '+' : ''}
                      {prog.leanProgressionDeg.toFixed(1)}°)
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-neutral-800 bg-black/70 px-3 py-2 text-xs">
                <span className="text-neutral-400">
                  Top Speed Vmax (L{firstValidLap.lapNumber} → L{bestValidLap.lapNumber})
                </span>
                <span className="tabular-telemetry font-bold text-white">
                  {firstValidLap.maxSpeedKmh.toFixed(1)} → {bestValidLap.maxSpeedKmh.toFixed(1)} km/h
                  {prog.speedProgressionKmh !== null ? (
                    <span className="ml-1 text-[11px] text-neutral-300">
                      ({prog.speedProgressionKmh >= 0 ? '+' : ''}
                      {prog.speedProgressionKmh.toFixed(1)})
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-neutral-800 bg-black/70 px-3 py-2 text-xs">
                <span className="text-neutral-400">
                  Max Braking (L{firstValidLap.lapNumber} → L{bestValidLap.lapNumber})
                </span>
                <span className="tabular-telemetry font-bold text-red-400">
                  {firstValidLap.maxBrakeG.toFixed(2)}g → {bestValidLap.maxBrakeG.toFixed(2)}g
                </span>
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-lg border border-red-500/35 bg-red-600/10 px-3 py-2 text-xs text-neutral-200">
            {prog.weakestSectorIndex !== null ? (
              <span>
                <strong className="text-red-400">
                  Focus Sector S{prog.weakestSectorIndex + 1}:
                </strong>{' '}
                averaging{' '}
                <span className="tabular-telemetry font-bold text-white">
                  +
                  {(
                    (prog.sectors[prog.weakestSectorIndex]?.potentialGainMs ?? 0) / 1000
                  ).toFixed(2)}
                  s
                </span>{' '}
                slower than your best S{prog.weakestSectorIndex + 1}. Stabilizing this sector
                yields the fastest lap drop.
              </span>
            ) : (
              <span>
                Sectors are tightly grouped across valid laps — compare corners below to find apex
                speed and braking gains.
              </span>
            )}
          </div>
        </section>
      </div>

      {/* 3. Corner-by-Corner Auto-Analysis & Dual-Lap Racing Line Map */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-12">
        <div className="flex flex-col lg:col-span-5">
          <TrackMapCanvas
            track={track}
            sample={null}
            ghost={null}
            trail={[]}
            overlayRefLap={refLap}
            overlayCompareLap={laps.length >= 2 ? compareLap : null}
            corners={detectedCorners.map((c) => ({
              label: c.label,
              direction: c.direction,
              apexLat: c.apexLat,
              apexLon: c.apexLon,
            }))}
            defaultDualLines
            title="Dual-Lap Line & Corner Map"
          />
        </div>

        <section
          aria-label="Corner-by-corner breakdown"
          className="telemetry-panel flex flex-col rounded-xl p-3.5 lg:col-span-7"
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <CornerDownRight className="h-4 w-4 text-red-500" />
              <h3 className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                Corner-by-Corner Breakdown ({detectedCorners.length} Turns Detected)
              </h3>
            </div>
            {laps.length >= 2 ? (
              <span className="tabular-telemetry text-[11px] text-neutral-400">
                Compare L{compareLap.lapNumber} vs Ref L{refLap.lapNumber}
              </span>
            ) : null}
          </div>

          {cornerRows.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-neutral-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-900 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  <tr>
                    <th className="px-2.5 py-2">Turn</th>
                    <th className="px-2.5 py-2">Ref Apex</th>
                    <th className="px-2.5 py-2">Cmp Apex</th>
                    <th className="px-2.5 py-2">Peak Lean</th>
                    <th className="px-2.5 py-2">Corner Δ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800 bg-black/60">
                  {cornerRows.map((row) => (
                    <tr key={row.cornerIndex} className="hover:bg-neutral-900/50">
                      <td className="tabular-telemetry px-2.5 py-2 font-bold text-white">
                        {row.label}
                        <span
                          className={`ml-1.5 rounded px-1 py-0.5 text-[9px] font-bold ${
                            row.direction === 'L'
                              ? 'bg-neutral-800 text-neutral-200'
                              : 'bg-red-600/20 text-red-300'
                          }`}
                        >
                          {row.direction}
                        </span>
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 text-neutral-300">
                        {row.refApexSpeedKmh.toFixed(1)} km/h
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 text-white">
                        {row.cmpApexSpeedKmh.toFixed(1)} km/h
                        <span
                          className={`ml-1 text-[10px] ${
                            row.apexSpeedDeltaKmh >= 0 ? 'text-white' : 'text-red-400'
                          }`}
                        >
                          ({row.apexSpeedDeltaKmh >= 0 ? '+' : ''}
                          {row.apexSpeedDeltaKmh.toFixed(1)})
                        </span>
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 text-neutral-200">
                        {row.refPeakLeanDeg.toFixed(0)}° / {row.cmpPeakLeanDeg.toFixed(0)}°
                      </td>
                      <td
                        className={`tabular-telemetry px-2.5 py-2 font-bold ${
                          row.timeDeltaMs <= 0 ? 'text-white' : 'text-red-400'
                        }`}
                      >
                        {formatDelta(row.timeDeltaMs)}s
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : detectedCorners.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-neutral-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-900 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  <tr>
                    <th className="px-2.5 py-2">Turn</th>
                    <th className="px-2.5 py-2">Entry</th>
                    <th className="px-2.5 py-2">Apex Speed</th>
                    <th className="px-2.5 py-2">Exit</th>
                    <th className="px-2.5 py-2">Peak Lean</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-800 bg-black/60">
                  {detectedCorners.map((c) => (
                    <tr key={c.cornerIndex}>
                      <td className="tabular-telemetry px-2.5 py-2 font-bold text-white">
                        {c.label} ({c.direction})
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 text-neutral-300">
                        {c.entrySpeedKmh.toFixed(1)}
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 font-bold text-white">
                        {c.apexSpeedKmh.toFixed(1)} km/h
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 text-neutral-200">
                        {c.exitSpeedKmh.toFixed(1)}
                      </td>
                      <td className="tabular-telemetry px-2.5 py-2 text-red-400">
                        {c.peakLeanDeg.toFixed(0)}°
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-neutral-400">
              Record a full lap with cornering dynamics to auto-segment turns.
            </p>
          )}
        </section>
      </div>

      {/* 4. Sector Consistency & Gain Opportunity */}
      <section
        aria-label="Sector progression breakdown"
        className="telemetry-panel rounded-xl p-3.5"
      >
        <h3 className="display-heading mb-2.5 text-xs font-bold uppercase tracking-wider text-white">
          Sector Consistency & Gain Opportunity
        </h3>
        <div
          className={`grid gap-2.5 ${
            prog.sectors.length === 1
              ? 'grid-cols-1'
              : prog.sectors.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-3'
          }`}
        >
          {prog.sectors.map((sec) => {
            const isFocus = prog.weakestSectorIndex === sec.sectorIndex;
            return (
              <div
                key={sec.sectorIndex}
                className={`rounded-xl border p-3 ${
                  isFocus
                    ? 'border-red-500/50 bg-red-600/10'
                    : 'border-neutral-800 bg-black/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="display-heading text-sm font-bold text-white">
                    {sec.label}
                  </span>
                  {isFocus ? (
                    <span className="rounded bg-red-600/25 px-1.5 py-0.5 text-[10px] font-bold uppercase text-red-300">
                      Top Gain Target
                    </span>
                  ) : (
                    <span className="tabular-telemetry text-[11px] font-semibold text-white">
                      {sec.improvementMs !== null ? `${formatDelta(sec.improvementMs)}s` : ''}
                    </span>
                  )}
                </div>

                <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-neutral-400">First</div>
                    <div className="tabular-telemetry font-semibold text-neutral-300">
                      {formatSectorTime(sec.firstMs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-neutral-400">Avg</div>
                    <div className="tabular-telemetry font-semibold text-neutral-200">
                      {formatSectorTime(sec.avgMs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-red-400">Best</div>
                    <div className="tabular-telemetry font-bold text-red-400">
                      {formatSectorTime(sec.bestMs)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. Cross-Session / Multi-Stint Progression */}
      {stints.length >= 2 ? (
        <section
          aria-label="Multi-stint progression"
          className="telemetry-panel rounded-xl p-3.5"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <History className="h-4 w-4 text-red-500" />
              <h3 className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                Cross-Stint Track Progression ({track.name})
              </h3>
            </div>
            <span className="text-[11px] text-neutral-400">{stints.length} stints</span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {stints.map((stint) => (
              <div
                key={stint.id}
                className={`rounded-xl border p-3 text-xs ${
                  stint.isCurrentSession
                    ? 'border-red-500/50 bg-red-600/10'
                    : 'border-neutral-800 bg-black/60'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{stint.label}</span>
                  {stint.deltaToPrevStintMs !== null ? (
                    <span
                      className={`tabular-telemetry font-bold ${
                        stint.deltaToPrevStintMs <= 0 ? 'text-white' : 'text-red-400'
                      }`}
                    >
                      {formatDelta(stint.deltaToPrevStintMs)}s
                    </span>
                  ) : null}
                </div>
                <div className="tabular-telemetry mt-1 text-lg font-extrabold text-red-400">
                  {formatLapTime(stint.bestLapMs)}
                </div>
                <div className="mt-1 text-[11px] text-neutral-400 tabular-telemetry">
                  {stint.validLapCount} valid •{' '}
                  {stint.consistencyScore !== null ? `${stint.consistencyScore}% cons` : '--'} •{' '}
                  {stint.maxLeanDeg.toFixed(0)}° lean
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* 6. Distance-Aligned Telemetry Comparison (Delta + Speed + Lean) */}
      {laps.length >= 2 && distancePoints.length >= 2 ? (
        <DistanceComparisonCharts
          laps={laps}
          refLapNumber={refLap.lapNumber}
          compareLapNumber={compareLap.lapNumber}
          onChangeRefLap={setSelectedRefLapNum}
          onChangeCompareLap={setSelectedCompareLapNum}
          points={distancePoints}
        />
      ) : null}
    </div>
  );
}

interface DistanceComparisonChartsProps {
  laps: LiveTimingSnapshot['laps'];
  refLapNumber: number;
  compareLapNumber: number;
  onChangeRefLap: (lapNumber: number) => void;
  onChangeCompareLap: (lapNumber: number) => void;
  points: ReturnType<typeof buildDistanceComparison>;
}

function DistanceComparisonCharts({
  laps,
  refLapNumber,
  compareLapNumber,
  onChangeRefLap,
  onChangeCompareLap,
  points,
}: DistanceComparisonChartsProps) {
  const width = 760;
  const deltaH = 115;
  const traceH = 140;
  const padX = 28;
  const padY = 14;

  const maxDist = Math.max(10, points[points.length - 1].distM);
  const toX = (d: number) => padX + (d / maxDist) * (width - padX * 2);

  const maxAbsDelta = Math.max(400, ...points.map((p) => Math.abs(p.deltaMs)));
  const toDeltaY = (deltaMs: number) =>
    deltaH / 2 + (deltaMs / maxAbsDelta) * (deltaH / 2 - padY);

  const maxSpeed = Math.max(
    80,
    ...points.map((p) => Math.max(p.refSpeedKmh, p.compareSpeedKmh)),
  );
  const toSpeedY = (kmh: number) =>
    traceH - padY - (kmh / maxSpeed) * (traceH - padY * 2);

  const deltaPath = buildPolylinePath(
    points.map((p) => ({ x: toX(p.distM), y: toDeltaY(p.deltaMs) })),
  );
  const refSpeedPath = buildPolylinePath(
    points.map((p) => ({ x: toX(p.distM), y: toSpeedY(p.refSpeedKmh) })),
  );
  const cmpSpeedPath = buildPolylinePath(
    points.map((p) => ({ x: toX(p.distM), y: toSpeedY(p.compareSpeedKmh) })),
  );

  const maxLean = 50;
  const toLeanY = (deg: number) =>
    traceH - padY - (Math.min(maxLean, Math.abs(deg)) / maxLean) * (traceH - padY * 2);
  const refLeanPath = buildPolylinePath(
    points.map((p) => ({ x: toX(p.distM), y: toLeanY(p.refLeanDeg) })),
  );
  const cmpLeanPath = buildPolylinePath(
    points.map((p) => ({ x: toX(p.distM), y: toLeanY(p.compareLeanDeg) })),
  );

  const finalDeltaMs = points[points.length - 1].deltaMs;

  return (
    <section
      aria-label="Distance-aligned lap comparison"
      className="telemetry-panel rounded-xl p-3.5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="display-heading text-xs font-bold uppercase tracking-wider text-white">
            Distance-Aligned Lap Comparison
          </h3>
          <p className="text-[11px] text-neutral-400">
            See exactly where along the track time is gained or lost (0 to {maxDist} m)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-neutral-300">
            <span className="text-[11px] font-semibold text-white">Ref:</span>
            <select
              value={refLapNumber}
              onChange={(e) => onChangeRefLap(Number(e.target.value))}
              className="tabular-telemetry rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs font-semibold text-white"
            >
              {laps.map((l) => (
                <option key={l.lapNumber} value={l.lapNumber}>
                  L{l.lapNumber} ({formatLapTime(l.lapTimeMs)})
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-neutral-300">
            <span className="text-[11px] font-semibold text-red-400">Compare:</span>
            <select
              value={compareLapNumber}
              onChange={(e) => onChangeCompareLap(Number(e.target.value))}
              className="tabular-telemetry rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs font-semibold text-white"
            >
              {laps.map((l) => (
                <option key={l.lapNumber} value={l.lapNumber}>
                  L{l.lapNumber} ({formatLapTime(l.lapTimeMs)})
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Time Delta vs Distance SVG */}
      <div className="mb-3 rounded-xl border border-neutral-800 bg-black p-2.5">
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="font-semibold uppercase tracking-wide text-neutral-400">
            Time Delta (Compare vs Ref) — Lower is Faster
          </span>
          <span
            className={`tabular-telemetry font-bold ${
              finalDeltaMs <= 0 ? 'text-white' : 'text-red-400'
            }`}
          >
            End Delta: {formatDelta(finalDeltaMs)}s
          </span>
        </div>

        <svg viewBox={`0 0 ${width} ${deltaH}`} className="h-28 w-full overflow-visible">
          <line
            x1={padX}
            y1={deltaH / 2}
            x2={width - padX}
            y2={deltaH / 2}
            stroke="#404040"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <text x="2" y={padY + 4} fill="#EF4444" fontSize="10" fontFamily="monospace">
            +{(maxAbsDelta / 1000).toFixed(1)}s
          </text>
          <text x="2" y={deltaH / 2 + 3} fill="#A3A3A3" fontSize="10" fontFamily="monospace">
            0.0s
          </text>
          <text x="2" y={deltaH - 4} fill="#FFFFFF" fontSize="10" fontFamily="monospace">
            −{(maxAbsDelta / 1000).toFixed(1)}s
          </text>
          <path
            d={deltaPath}
            fill="none"
            stroke={finalDeltaMs <= 0 ? '#FFFFFF' : '#EF4444'}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Speed & Lean Trace Overlay */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        <div className="rounded-xl border border-neutral-800 bg-black p-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wide text-neutral-400">
              Speed Trace (km/h)
            </span>
            <span className="flex items-center gap-2.5 text-[10px]">
              <span className="text-neutral-300">--- Ref L{refLapNumber}</span>
              <span className="text-red-400">━━ Cmp L{compareLapNumber}</span>
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${traceH}`} className="h-32 w-full">
            <line
              x1={padX}
              y1={toSpeedY(75)}
              x2={width - padX}
              y2={toSpeedY(75)}
              stroke="#262626"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text x="2" y={toSpeedY(75) + 3} fill="#737373" fontSize="10" fontFamily="monospace">
              75
            </text>
            <text x="2" y={toSpeedY(40) + 3} fill="#737373" fontSize="10" fontFamily="monospace">
              40
            </text>
            <path
              d={refSpeedPath}
              fill="none"
              stroke="#D4D4D4"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <path d={cmpSpeedPath} fill="none" stroke="#EF4444" strokeWidth="2.4" />
          </svg>
        </div>

        <div className="rounded-xl border border-neutral-800 bg-black p-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wide text-neutral-400">
              Cornering Lean Angle (|deg|)
            </span>
            <span className="flex items-center gap-2.5 text-[10px]">
              <span className="text-neutral-400">--- Ref L{refLapNumber}</span>
              <span className="text-white">━━ Cmp L{compareLapNumber}</span>
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${traceH}`} className="h-32 w-full">
            <line
              x1={padX}
              y1={toLeanY(40)}
              x2={width - padX}
              y2={toLeanY(40)}
              stroke="#262626"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text x="2" y={toLeanY(40) + 3} fill="#737373" fontSize="10" fontFamily="monospace">
              40°
            </text>
            <text x="2" y={toLeanY(20) + 3} fill="#737373" fontSize="10" fontFamily="monospace">
              20°
            </text>
            <path
              d={refLeanPath}
              fill="none"
              stroke="#A3A3A3"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <path d={cmpLeanPath} fill="none" stroke="#FFFFFF" strokeWidth="2.2" />
          </svg>
        </div>
      </div>
    </section>
  );
}
