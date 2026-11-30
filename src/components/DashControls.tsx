import { Flag, Pause, Play, RotateCcw, Square } from 'lucide-react';
import type { RecordingState, SensorSource } from '../types/telemetry';

interface DashControlsProps {
  recordingState: RecordingState;
  source: SensorSource;
  playbackRate: 1 | 2 | 4;
  gpsStatusMessage: string | null;
  onStart: () => void;
  onPause: () => void;
  onStop: () => void;
  onReset: () => void;
  onManualLap: () => void;
  onChangePlaybackRate: (rate: 1 | 2 | 4) => void;
}

export function DashControls({
  recordingState,
  source,
  playbackRate,
  gpsStatusMessage,
  onStart,
  onPause,
  onStop,
  onReset,
  onManualLap,
  onChangePlaybackRate,
}: DashControlsProps) {
  return (
    <footer className="telemetry-panel safe-pb rounded-xl px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Primary Record / Pause / Stop */}
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {recordingState === 'idle' ? (
            <button
              type="button"
              onClick={onStart}
              className="flex min-h-[48px] min-w-[160px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 text-sm font-extrabold tracking-wide text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.99] sm:flex-none"
            >
              <Play className="h-5 w-5 fill-current" />
              <span>START SESSION</span>
            </button>
          ) : (
            <>
              {recordingState === 'recording' ? (
                <button
                  type="button"
                  onClick={onPause}
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-amber-500/50 bg-amber-500/15 px-4 text-sm font-bold text-amber-200 transition hover:bg-amber-500/25 sm:flex-none"
                >
                  <Pause className="h-4 w-4" />
                  <span>PAUSE</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStart}
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-sm font-extrabold text-slate-950 transition hover:bg-emerald-400 sm:flex-none"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>RESUME</span>
                </button>
              )}

              <button
                type="button"
                onClick={onStop}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-rose-500/50 bg-rose-500/15 px-4 text-sm font-bold text-rose-200 transition hover:bg-rose-500/25 sm:flex-none"
              >
                <Square className="h-4 w-4 fill-current" />
                <span>STOP & SAVE</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onManualLap}
            disabled={recordingState === 'idle'}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 text-xs font-bold uppercase tracking-wider text-slate-100 transition hover:border-sky-500/50 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            title="Manually trigger a lap split or arm timer"
          >
            <Flag className="h-4 w-4 text-sky-400" />
            <span>Lap Split</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950 px-3 text-xs font-semibold text-slate-400 transition hover:border-slate-600 hover:text-slate-200"
            title="Clear current session laps"
          >
            <RotateCcw className="h-4 w-4" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>

        {/* Right Side: Sim Playback Rate OR GPS Status */}
        <div className="flex items-center gap-2">
          {gpsStatusMessage && source === 'phone_gps' ? (
            <span className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300">
              {gpsStatusMessage}
            </span>
          ) : null}

          {source === 'sim' || source === 'esp32_import' ? (
            <div
              className="flex items-center gap-1 rounded-xl border border-slate-800 bg-slate-950 p-1"
              role="group"
              aria-label="Simulation playback speed"
            >
              <span className="px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                Sim Speed
              </span>
              {([1, 2, 4] as const).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onChangePlaybackRate(rate)}
                  className={`tabular-telemetry rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    playbackRate === rate
                      ? 'bg-sky-500/25 text-sky-300 ring-1 ring-sky-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {rate}×
                </button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </footer>
  );
}
