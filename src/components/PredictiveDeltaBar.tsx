import { formatDelta, formatLapTime } from '../engine/formatters';

interface PredictiveDeltaBarProps {
  deltaMs: number | null;
  predictedLapMs: number | null;
  referenceLapNumber: number | null;
  bestLapMs: number | null;
  isArmed: boolean;
}

const MAX_BAR_MS = 2500;

export function PredictiveDeltaBar({
  deltaMs,
  predictedLapMs,
  referenceLapNumber,
  bestLapMs,
  isArmed,
}: PredictiveDeltaBarProps) {
  const hasDelta = deltaMs !== null && isArmed;
  const isFaster = hasDelta && deltaMs! <= 0;
  const clampedFrac = hasDelta ? Math.min(1, Math.abs(deltaMs!) / MAX_BAR_MS) : 0;
  const fillPercent = clampedFrac * 50; // half of bar width

  return (
    <section
      aria-label="Predictive lap delta"
      className="telemetry-panel rounded-xl px-3 py-2 sm:px-4 sm:py-2.5"
    >
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <span className="display-heading text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Live Delta
          </span>
          {hasDelta ? (
            <span
              className={`tabular-telemetry text-2xl font-extrabold leading-none tracking-tight sm:text-3xl ${
                isFaster ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatDelta(deltaMs)}s
            </span>
          ) : (
            <span className="tabular-telemetry text-sm font-semibold text-slate-400">
              {isArmed ? 'Recording baseline lap…' : 'Cross S/F gate to arm lap timer'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          {predictedLapMs !== null && isArmed ? (
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">
                Pred
              </span>
              <span
                className={`tabular-telemetry text-sm font-bold sm:text-base ${
                  isFaster ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                {formatLapTime(predictedLapMs)}
              </span>
            </div>
          ) : null}

          {referenceLapNumber !== null && bestLapMs !== null ? (
            <span className="hidden text-[11px] text-slate-400 sm:inline">
              vs Lap {referenceLapNumber} ({formatLapTime(bestLapMs)})
            </span>
          ) : null}
        </div>
      </div>

      {/* Center-zeroed split delta bar */}
      <div className="relative h-4 w-full overflow-hidden rounded-md border border-slate-800 bg-slate-950/90">
        {/* Tick marks */}
        <div className="pointer-events-none absolute inset-0 flex justify-between px-2 text-[9px] font-medium text-slate-600">
          <span className="self-center">+2.5s</span>
          <span className="self-center">−2.5s</span>
        </div>

        {/* Slower (Left of center) */}
        {hasDelta && !isFaster ? (
          <div
            className="absolute top-0 bottom-0 right-1/2 rounded-l-sm bg-gradient-to-l from-rose-500 to-rose-600/80 transition-[width] duration-75"
            style={{ width: `${fillPercent}%` }}
          />
        ) : null}

        {/* Faster (Right of center) */}
        {hasDelta && isFaster ? (
          <div
            className="absolute top-0 bottom-0 left-1/2 rounded-r-sm bg-gradient-to-r from-emerald-500 to-emerald-400/90 transition-[width] duration-75"
            style={{ width: `${fillPercent}%` }}
          />
        ) : null}

        {/* Zero center line */}
        <div className="absolute top-0 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-slate-200/80" />
      </div>
    </section>
  );
}
