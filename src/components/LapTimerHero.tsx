import { ArrowUpRight, TrendingUp, Trophy } from 'lucide-react';
import { formatDelta, formatLapTime, formatSectorTime } from '../engine/formatters';
import type { LiveTimingSnapshot, TrackDefinition } from '../types/telemetry';

interface LapTimerHeroProps {
  snapshot: LiveTimingSnapshot;
  track: TrackDefinition;
  onOpenProgression?: () => void;
}

export function LapTimerHero({ snapshot, track, onOpenProgression }: LapTimerHeroProps) {
  const sectorGates = track.gates.filter((g) => g.type === 'sector');
  const totalSectors = sectorGates.length + 1;

  const currentSectorRunningMs =
    snapshot.isArmed && snapshot.currentSectorStartMs !== null && snapshot.currentLapStartMs !== null
      ? Math.max(
          0,
          snapshot.currentLapElapsedMs - (snapshot.currentSectorStartMs - snapshot.currentLapStartMs),
        )
      : null;

  return (
    <section
      aria-label="Lap timing display"
      className="telemetry-panel flex flex-col justify-between rounded-xl p-3 sm:p-4"
    >
      {/* Top label & Lap counter */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="display-heading text-xs font-bold tracking-wider text-neutral-400 uppercase">
            Current Lap
          </span>
          <span
            className={`tabular-telemetry rounded-md px-2 py-0.5 text-xs font-bold ${
              snapshot.isArmed
                ? 'bg-red-600/20 text-red-400 ring-1 ring-red-500/40'
                : 'bg-neutral-800 text-neutral-300'
            }`}
          >
            {snapshot.isArmed ? `LAP ${snapshot.currentLapNumber}` : 'OUTLAP'}
          </span>
        </div>

        {snapshot.theoreticalBestMs !== null ? (
          <div className="text-right text-[11px] text-neutral-400">
            <span className="uppercase tracking-wide">Theor. Best </span>
            <span className="tabular-telemetry font-bold text-red-400">
              {formatLapTime(snapshot.theoreticalBestMs)}
            </span>
          </div>
        ) : null}
      </div>

      {/* Giant Primary Lap Timer */}
      <div className="my-2 flex items-baseline justify-between gap-3 sm:my-3">
        <div className="tabular-telemetry text-5xl font-extrabold leading-none tracking-tight text-white sm:text-6xl lg:text-[4.25rem]">
          {snapshot.isArmed ? formatLapTime(snapshot.currentLapElapsedMs) : '00:00.00'}
        </div>
      </div>

      {/* Best & Last Lap Row */}
      <div className="grid grid-cols-2 gap-2 border-y border-neutral-800 py-2.5">
        <div className="flex flex-col">
          <span className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-red-500">
            <Trophy className="h-3 w-3" />
            Best {snapshot.bestLapNumber ? `(L${snapshot.bestLapNumber})` : ''}
          </span>
          <span className="tabular-telemetry text-lg font-bold text-red-400 sm:text-xl">
            {formatLapTime(snapshot.bestLapMs)}
          </span>
        </div>

        <div className="flex flex-col border-l border-neutral-800 pl-3">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
            Last Lap
          </span>
          <span className="tabular-telemetry text-lg font-bold text-white sm:text-xl">
            {formatLapTime(snapshot.lastLapMs)}
          </span>
        </div>
      </div>

      {/* Live Sector Splits */}
      <div
        className={`mt-2.5 grid gap-2 ${
          totalSectors === 1
            ? 'grid-cols-1'
            : totalSectors === 2
              ? 'grid-cols-2'
              : 'grid-cols-3'
        }`}
      >
        {Array.from({ length: totalSectors }).map((_, idx) => {
          const completed = snapshot.completedSectorsInLap[idx];
          const isActive = snapshot.isArmed && snapshot.currentSectorIndex === idx;
          const bestSec = snapshot.bestSectorMs[idx] ?? null;

          let cardClass = 'border-neutral-800 bg-black/60 text-neutral-500';
          if (completed) {
            if (completed.status === 'best') {
              cardClass = 'border-red-500/70 bg-red-600/20 text-white';
            } else if (completed.status === 'improved') {
              cardClass = 'border-neutral-400/60 bg-neutral-800 text-white';
            } else {
              cardClass = 'border-red-900/60 bg-red-950/35 text-red-300';
            }
          } else if (isActive) {
            cardClass = 'border-neutral-600 bg-neutral-900 text-neutral-100';
          }

          return (
            <div key={idx} className={`rounded-lg border px-2.5 py-1.5 ${cardClass}`}>
              <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider">
                <span>S{idx + 1}</span>
                {bestSec !== null ? (
                  <span className="tabular-telemetry text-[10px] opacity-75">
                    {formatSectorTime(bestSec)}
                  </span>
                ) : null}
              </div>
              <div className="tabular-telemetry mt-0.5 text-sm font-bold sm:text-base">
                {completed
                  ? formatSectorTime(completed.durationMs)
                  : isActive && currentSectorRunningMs !== null
                    ? formatSectorTime(currentSectorRunningMs)
                    : '--.--'}
              </div>
            </div>
          );
        })}
      </div>

      {/* Live Rider Progression Strip */}
      {snapshot.laps.length >= 1 ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-black/75 px-2.5 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-1 font-semibold text-neutral-300">
              <TrendingUp className="h-3.5 w-3.5 text-red-500" />
              Gain:{' '}
              <span
                className={`tabular-telemetry font-bold ${
                  snapshot.progression.sessionGainMs !== null && snapshot.progression.sessionGainMs < 0
                    ? 'text-white'
                    : 'text-neutral-300'
                }`}
              >
                {snapshot.progression.sessionGainMs !== null
                  ? `${formatDelta(snapshot.progression.sessionGainMs)}s`
                  : 'Baseline'}
              </span>
            </span>

            {snapshot.progression.consistencyScore !== null ? (
              <span className="text-neutral-400">
                Consistency:{' '}
                <span className="tabular-telemetry font-bold text-white">
                  {snapshot.progression.consistencyScore}%
                </span>
              </span>
            ) : null}

            {snapshot.progression.potentialGainMs !== null && snapshot.progression.potentialGainMs > 20 ? (
              <span className="hidden text-neutral-400 sm:inline">
                Time Left:{' '}
                <span className="tabular-telemetry font-bold text-red-400">
                  {(snapshot.progression.potentialGainMs / 1000).toFixed(2)}s
                </span>
              </span>
            ) : null}
          </div>

          {onOpenProgression ? (
            <button
              type="button"
              onClick={onOpenProgression}
              className="flex items-center gap-0.5 font-bold text-red-400 transition hover:text-red-300"
            >
              <span>Progress</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
