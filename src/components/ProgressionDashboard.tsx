import {
  Activity,
  Award,
  Flame,
  Gauge,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatDelta, formatLapTime, formatSectorTime } from '../engine/formatters';
import {
  buildDistanceComparison,
  getTrackPersonalBestSummary,
} from '../engine/progression';
import type {
  LiveTimingSnapshot,
  SavedSessionSummary,
  TrackDefinition,
} from '../types/telemetry';

interface ProgressionDashboardProps {
  track: TrackDefinition;
  snapshot: LiveTimingSnapshot;
  savedSessions: SavedSessionSummary[];
  onLoadSampleSession: () => void;
  onSwitchToDash: () => void;
}

function buildPolylinePath(
  points: Array<{ x: number; y: number }>,
): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

export function ProgressionDashboard({
  track,
  snapshot,
  savedSessions,
  onLoadSampleSession,
  onSwitchToDash,
}: ProgressionDashboardProps) {
  const laps = snapshot.laps;
  const prog = snapshot.progression;

  const defaultRefLapNum = snapshot.bestLapNumber ?? laps[0]?.lapNumber ?? 1;
  const defaultCompareLapNum = useMemo(() => {
    if (laps.length < 2) return laps[0]?.lapNumber ?? 1;
    const latest = laps[laps.length - 1].lapNumber;
    if (latest !== defaultRefLapNum) return latest;
    return laps[0].lapNumber;
  }, [laps, defaultRefLapNum]);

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

  const distancePoints = useMemo(() => {
    if (!refLap || !compareLap || laps.length < 2) return [];
    return buildDistanceComparison(refLap, compareLap, 10);
  }, [refLap, compareLap, laps.length]);

  if (laps.length === 0) {
    return (
      <section
        aria-label="Rider progression empty state"
        className="telemetry-panel flex flex-1 flex-col items-center justify-center rounded-xl p-8 text-center"
      >
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
          <TrendingUp className="h-6 w-6" />
        </div>
        <h2 className="display-heading text-lg font-bold uppercase tracking-wider text-white">
          Rider Progression Quickview
        </h2>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-400 sm:text-sm">
          Complete at least 1–2 laps to unlock lap-over-lap pace gain, consistency scoring,
          sector time-left coaching, lean/braking progression, and distance-aligned telemetry
          overlays.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={onLoadSampleSession}
            className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide text-slate-950 transition hover:bg-emerald-400"
          >
            <Sparkles className="h-4 w-4" />
            <span>Load 4-Lap Demo Session</span>
          </button>
          <button
            type="button"
            onClick={onSwitchToDash}
            className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-slate-200 transition hover:border-slate-500"
          >
            Back to Live Dash
          </button>
        </div>
      </section>
    );
  }

  // Pace chart scaling
  const lapTimes = prog.lapEntries.map((e) => e.lapTimeMs);
  const minLapMs = Math.min(...lapTimes);
  const maxLapMs = Math.max(...lapTimes);
  const spanMs = Math.max(800, maxLapMs - minLapMs);
  const yMin = minLapMs - spanMs * 0.2;
  const yMax = maxLapMs + spanMs * 0.15;

  const trendBadge =
    prog.paceTrend === 'improving'
      ? { label: 'Improving', cls: 'bg-emerald-500/20 text-emerald-300 ring-emerald-500/40', Icon: TrendingDown }
      : prog.paceTrend === 'fading'
        ? { label: 'Fading Pace', cls: 'bg-rose-500/20 text-rose-300 ring-rose-500/40', Icon: TrendingUp }
        : prog.paceTrend === 'steady'
          ? { label: 'Steady Pace', cls: 'bg-sky-500/20 text-sky-300 ring-sky-500/40', Icon: Activity }
          : { label: 'Baseline', cls: 'bg-slate-800 text-slate-300 ring-slate-700', Icon: Activity };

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
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Session Gain (L1 → Best)</span>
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
                  ? 'text-emerald-400'
                  : 'text-slate-100'
              }`}
            >
              {prog.sessionGainMs !== null ? `${formatDelta(prog.sessionGainMs)}s` : 'Baseline'}
            </span>
            {prog.sessionGainPct !== null ? (
              <span className="tabular-telemetry text-xs font-semibold text-emerald-300">
                ({prog.sessionGainPct.toFixed(1)}%)
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 tabular-telemetry">
            {prog.slopeMsPerLap !== null
              ? `Avg slope: ${formatDelta(prog.slopeMsPerLap)}s / lap`
              : 'Record 2+ laps for pace slope'}
          </div>
        </div>

        {/* KPI 2: Best vs Theoretical */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Best vs Theoretical</span>
            <Target className="h-3.5 w-3.5 text-fuchsia-400" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <span className="tabular-telemetry text-2xl font-extrabold leading-none text-fuchsia-300">
              {formatLapTime(snapshot.bestLapMs)}
            </span>
            <span className="tabular-telemetry text-xs font-semibold text-sky-300">
              Opt {formatLapTime(snapshot.theoreticalBestMs)}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-amber-300 tabular-telemetry">
            {prog.potentialGainMs !== null
              ? prog.potentialGainMs > 20
                ? `${(prog.potentialGainMs / 1000).toFixed(2)}s left on track`
                : 'Optimal sector combo matched!'
              : 'Waiting for sector splits'}
          </div>
        </div>

        {/* KPI 3: Consistency Score */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Repeatability / Consistency</span>
            <Gauge className="h-3.5 w-3.5 text-sky-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-telemetry text-3xl font-extrabold leading-none text-sky-300">
              {prog.consistencyScore !== null ? `${prog.consistencyScore}` : '--'}
            </span>
            <span className="text-xs font-semibold text-slate-400">/ 100</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 tabular-telemetry">
            {prog.lapSpreadMs !== null
              ? `Std dev ±${(prog.lapSpreadMs / 1000).toFixed(2)}s`
              : 'Need 2+ laps'}
            {prog.top3SpreadMs !== null
              ? ` • Top-3 spread ${(prog.top3SpreadMs / 1000).toFixed(2)}s`
              : ''}
          </div>
        </div>

        {/* KPI 4: All-Time Track PB */}
        <div className="telemetry-panel rounded-xl p-3.5">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <span>Track Personal Best</span>
            <Award className="h-3.5 w-3.5 text-amber-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="tabular-telemetry text-2xl font-extrabold leading-none text-amber-300">
              {formatLapTime(pbSummary.trackPbMs)}
            </span>
            {pbSummary.isNewSessionPb ? (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300 ring-1 ring-amber-500/40">
                Session PB
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 tabular-telemetry">
            {pbSummary.deltaToPreviousPbMs !== null
              ? `vs saved PB: ${formatDelta(pbSummary.deltaToPreviousPbMs)}s`
              : `${laps.length} lap${laps.length > 1 ? 's' : ''} in active session`}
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
              <p className="text-[11px] text-slate-400">
                Click any lap bar to compare it against your Reference Lap below
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-semibold text-slate-400">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-fuchsia-400" /> Best
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-emerald-400" /> Improved
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-sky-400" /> Slower
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 sm:flex sm:items-end sm:gap-2.5">
            {prog.lapEntries.map((entry) => {
              const isBest = entry.lapNumber === snapshot.bestLapNumber;
              const isSelectedCompare = compareLap?.lapNumber === entry.lapNumber;
              const heightPct = Math.max(
                18,
                Math.min(100, ((entry.lapTimeMs - yMin) / Math.max(1, yMax - yMin)) * 100),
              );
              const improvedPrev = entry.deltaToPrevMs !== null && entry.deltaToPrevMs < -20;

              const barColor = isBest
                ? 'bg-gradient-to-t from-fuchsia-600 to-fuchsia-400'
                : improvedPrev
                  ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                  : 'bg-gradient-to-t from-sky-700 to-sky-400';

              return (
                <button
                  key={entry.lapNumber}
                  type="button"
                  onClick={() => setSelectedCompareLapNum(entry.lapNumber)}
                  className={`group flex flex-1 flex-col items-center rounded-lg border p-2 transition ${
                    isSelectedCompare
                      ? 'border-amber-500/60 bg-amber-500/10'
                      : 'border-slate-800/80 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <span className="tabular-telemetry text-[11px] font-bold text-white">
                    {formatLapTime(entry.lapTimeMs)}
                  </span>
                  <span
                    className={`tabular-telemetry text-[10px] font-semibold ${
                      entry.deltaToBestMs === 0
                        ? 'text-fuchsia-300'
                        : 'text-slate-400'
                    }`}
                  >
                    {entry.deltaToBestMs === 0 ? 'BEST' : formatDelta(entry.deltaToBestMs)}
                  </span>

                  <div className="mt-2 flex h-24 w-full items-end justify-center rounded bg-slate-900/80 p-1">
                    <div
                      className={`w-full max-w-[36px] rounded-t transition-all ${barColor}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>

                  <span className="tabular-telemetry mt-1.5 text-[11px] font-bold text-slate-300">
                    L{entry.lapNumber}
                  </span>
                </button>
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
              <Flame className="h-4 w-4 text-amber-400" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-950/70 px-3 py-2 text-xs">
                <span className="text-slate-400">Peak Lean Angle (L1 → Best)</span>
                <span className="tabular-telemetry font-bold text-amber-300">
                  {Math.max(laps[0].maxLeanLeftDeg, laps[0].maxLeanRightDeg).toFixed(0)}° →{' '}
                  {Math.max(
                    (laps.find((l) => l.lapNumber === snapshot.bestLapNumber) ?? laps[0])
                      .maxLeanLeftDeg,
                    (laps.find((l) => l.lapNumber === snapshot.bestLapNumber) ?? laps[0])
                      .maxLeanRightDeg,
                  ).toFixed(0)}
                  °
                  {prog.leanProgressionDeg !== null ? (
                    <span className="ml-1.5 text-[11px] text-emerald-300">
                      ({prog.leanProgressionDeg >= 0 ? '+' : ''}
                      {prog.leanProgressionDeg.toFixed(1)}°)
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-950/70 px-3 py-2 text-xs">
                <span className="text-slate-400">Top Speed Vmax (L1 → Best)</span>
                <span className="tabular-telemetry font-bold text-sky-300">
                  {laps[0].maxSpeedKmh.toFixed(1)} →{' '}
                  {(
                    laps.find((l) => l.lapNumber === snapshot.bestLapNumber) ?? laps[0]
                  ).maxSpeedKmh.toFixed(1)}{' '}
                  km/h
                  {prog.speedProgressionKmh !== null ? (
                    <span className="ml-1 text-[11px] text-emerald-300">
                      ({prog.speedProgressionKmh >= 0 ? '+' : ''}
                      {prog.speedProgressionKmh.toFixed(1)})
                    </span>
                  ) : null}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-800/90 bg-slate-950/70 px-3 py-2 text-xs">
                <span className="text-slate-400">Max Braking Decel (L1 → Best)</span>
                <span className="tabular-telemetry font-bold text-rose-300">
                  {laps[0].maxBrakeG.toFixed(2)}g →{' '}
                  {(
                    laps.find((l) => l.lapNumber === snapshot.bestLapNumber) ?? laps[0]
                  ).maxBrakeG.toFixed(2)}
                  g
                </span>
              </div>
            </div>
          </div>

          {/* Coaching Callout */}
          <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            {prog.weakestSectorIndex !== null ? (
              <span>
                <strong className="text-amber-300">
                  Focus Sector S{prog.weakestSectorIndex + 1}:
                </strong>{' '}
                averaging{' '}
                <span className="tabular-telemetry font-bold">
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
                Sectors are tightly grouped across laps — keep pushing braking markers and apex
                exit speed cleanly.
              </span>
            )}
          </div>
        </section>
      </div>

      {/* 3. Sector-by-Sector Progression Breakdown */}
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
                    ? 'border-amber-500/50 bg-amber-500/10'
                    : 'border-slate-800 bg-slate-950/70'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="display-heading text-sm font-bold text-white">
                    {sec.label}
                  </span>
                  {isFocus ? (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                      Top Gain Target
                    </span>
                  ) : (
                    <span className="tabular-telemetry text-[11px] font-semibold text-emerald-300">
                      {sec.improvementMs !== null ? `${formatDelta(sec.improvementMs)}s` : ''}
                    </span>
                  )}
                </div>

                <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">First</div>
                    <div className="tabular-telemetry font-semibold text-slate-300">
                      {formatSectorTime(sec.firstMs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-slate-400">Avg</div>
                    <div className="tabular-telemetry font-semibold text-slate-200">
                      {formatSectorTime(sec.avgMs)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] uppercase text-fuchsia-400">Best</div>
                    <div className="tabular-telemetry font-bold text-fuchsia-300">
                      {formatSectorTime(sec.bestMs)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Distance-Aligned Telemetry Comparison (Delta + Speed + Lean) */}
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

  // Delta scale symmetric around 0
  const maxAbsDelta = Math.max(
    400,
    ...points.map((p) => Math.abs(p.deltaMs)),
  );
  const toDeltaY = (deltaMs: number) =>
    deltaH / 2 + (deltaMs / maxAbsDelta) * (deltaH / 2 - padY);

  // Speed scale 0..85 km/h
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

  // Absolute lean scale 0..50 deg overlaid subtly on second trace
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
          <p className="text-[11px] text-slate-400">
            See exactly where along the track time is gained or lost (0 to {maxDist} m)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="flex items-center gap-1.5 text-slate-300">
            <span className="text-[11px] font-semibold text-fuchsia-300">Ref:</span>
            <select
              value={refLapNumber}
              onChange={(e) => onChangeRefLap(Number(e.target.value))}
              className="tabular-telemetry rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-white"
            >
              {laps.map((l) => (
                <option key={l.lapNumber} value={l.lapNumber}>
                  L{l.lapNumber} ({formatLapTime(l.lapTimeMs)})
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1.5 text-slate-300">
            <span className="text-[11px] font-semibold text-amber-300">Compare:</span>
            <select
              value={compareLapNumber}
              onChange={(e) => onChangeCompareLap(Number(e.target.value))}
              className="tabular-telemetry rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-semibold text-white"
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
      <div className="mb-3 rounded-xl border border-slate-800/80 bg-[#070A0F] p-2.5">
        <div className="mb-1 flex items-center justify-between text-[11px]">
          <span className="font-semibold uppercase tracking-wide text-slate-400">
            Time Delta (Compare vs Ref) — Lower is Faster
          </span>
          <span
            className={`tabular-telemetry font-bold ${
              finalDeltaMs <= 0 ? 'text-emerald-400' : 'text-rose-400'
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
            stroke="#334155"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <text x="2" y={padY + 4} fill="#FB7185" fontSize="10" fontFamily="monospace">
            +{(maxAbsDelta / 1000).toFixed(1)}s
          </text>
          <text x="2" y={deltaH / 2 + 3} fill="#94A3B8" fontSize="10" fontFamily="monospace">
            0.0s
          </text>
          <text x="2" y={deltaH - 4} fill="#34D399" fontSize="10" fontFamily="monospace">
            −{(maxAbsDelta / 1000).toFixed(1)}s
          </text>
          <path
            d={deltaPath}
            fill="none"
            stroke={finalDeltaMs <= 0 ? '#10B981' : '#F43F5E'}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      {/* Speed & Lean Trace Overlay */}
      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800/80 bg-[#070A0F] p-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Speed Trace (km/h)
            </span>
            <span className="flex items-center gap-2.5 text-[10px]">
              <span className="text-fuchsia-300">--- Ref L{refLapNumber}</span>
              <span className="text-amber-300">━━ Cmp L{compareLapNumber}</span>
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${traceH}`} className="h-32 w-full">
            <line
              x1={padX}
              y1={toSpeedY(75)}
              x2={width - padX}
              y2={toSpeedY(75)}
              stroke="#1E293B"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text x="2" y={toSpeedY(75) + 3} fill="#64748B" fontSize="10" fontFamily="monospace">
              75
            </text>
            <text x="2" y={toSpeedY(40) + 3} fill="#64748B" fontSize="10" fontFamily="monospace">
              40
            </text>
            <path
              d={refSpeedPath}
              fill="none"
              stroke="#E879F9"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <path d={cmpSpeedPath} fill="none" stroke="#F59E0B" strokeWidth="2.4" />
          </svg>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#070A0F] p-2.5">
          <div className="mb-1 flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wide text-slate-400">
              Cornering Lean Angle (|deg|)
            </span>
            <span className="flex items-center gap-2.5 text-[10px]">
              <span className="text-sky-300">--- Ref L{refLapNumber}</span>
              <span className="text-emerald-300">━━ Cmp L{compareLapNumber}</span>
            </span>
          </div>
          <svg viewBox={`0 0 ${width} ${traceH}`} className="h-32 w-full">
            <line
              x1={padX}
              y1={toLeanY(40)}
              x2={width - padX}
              y2={toLeanY(40)}
              stroke="#1E293B"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text x="2" y={toLeanY(40) + 3} fill="#64748B" fontSize="10" fontFamily="monospace">
              40°
            </text>
            <text x="2" y={toLeanY(20) + 3} fill="#64748B" fontSize="10" fontFamily="monospace">
              20°
            </text>
            <path
              d={refLeanPath}
              fill="none"
              stroke="#38BDF8"
              strokeWidth="2"
              strokeDasharray="5 4"
            />
            <path d={cmpLeanPath} fill="none" stroke="#10B981" strokeWidth="2.2" />
          </svg>
        </div>
      </div>
    </section>
  );
}
