import { Flag, Pause, Play, RotateCcw, Square } from 'lucide-react';
import {
  isDeviceConnectedSource,
  type RecordingState,
  type SensorSource,
} from '../types/telemetry';

interface DashControlsProps {
  recordingState: RecordingState;
  source: SensorSource;
  deviceConnected?: boolean;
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
  deviceConnected,
  playbackRate,
  gpsStatusMessage,
  onStart,
  onPause,
  onStop,
  onReset,
  onManualLap,
  onChangePlaybackRate,
}: DashControlsProps) {
  const isConnected = deviceConnected ?? isDeviceConnectedSource(source);

  return (
    <footer className="telemetry-panel safe-pb rounded-xl px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Primary Record / Pause / Stop */}
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {recordingState === 'idle' ? (
            <button
              type="button"
              onClick={onStart}
              className="flex min-h-[48px] min-w-[160px] flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-extrabold tracking-wide text-white shadow-lg shadow-red-600/25 transition hover:bg-red-500 active:scale-[0.99] sm:flex-none"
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
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-neutral-500 bg-neutral-800 px-4 text-sm font-bold text-white transition hover:bg-neutral-700 sm:flex-none"
                >
                  <Pause className="h-4 w-4" />
                  <span>PAUSE</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStart}
                  className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-extrabold text-white transition hover:bg-red-500 sm:flex-none"
                >
                  <Play className="h-4 w-4 fill-current" />
                  <span>RESUME</span>
                </button>
              )}

              <button
                type="button"
                onClick={onStop}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border border-red-500/60 bg-red-600/20 px-4 text-sm font-bold text-red-300 transition hover:bg-red-600/30 sm:flex-none"
              >
                <Square className="h-4 w-4 fill-current" />
                <span>{isConnected ? 'STOP & SAVE' : 'STOP SIM'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onManualLap}
            disabled={recordingState === 'idle'}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-neutral-700 bg-neutral-900 px-4 text-xs font-bold uppercase tracking-wider text-white transition hover:border-red-500/50 hover:bg-neutral-800 disabled:cursor-not-allowed disabled:opacity-40"
            title="Manually trigger a lap split or arm timer"
          >
            <Flag className="h-4 w-4 text-red-500" />
            <span>Lap Split</span>
          </button>

          <button
            type="button"
            onClick={onReset}
            className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-neutral-800 bg-black px-3 text-xs font-semibold text-neutral-400 transition hover:border-neutral-600 hover:text-white"
            title="Clear current session laps"
          >
            <RotateCcw className="h-4 w-4" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        </div>

        {/* Right Side: Sim Playback Rate OR Device Status */}
        <div className="flex flex-wrap items-center gap-2">
          {!isConnected ? (
            <span className="hidden rounded-lg border border-neutral-800 bg-black px-2.5 py-1.5 text-[11px] text-neutral-400 md:inline">
              Simulation only • Not saved
            </span>
          ) : null}

          {gpsStatusMessage && isConnected ? (
            <span className="rounded-lg border border-neutral-800 bg-black px-2.5 py-1.5 text-xs text-neutral-300">
              {gpsStatusMessage}
            </span>
          ) : null}

          {source === 'sim' || source === 'esp32_import' ? (
            <div
              className="flex items-center gap-1 rounded-xl border border-neutral-800 bg-black p-1"
              role="group"
              aria-label="Simulation playback speed"
            >
              <span className="px-2 text-[11px] font-semibold uppercase tracking-wide text-neutral-400">
                Sim Speed
              </span>
              {([1, 2, 4] as const).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onChangePlaybackRate(rate)}
                  className={`tabular-telemetry rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    playbackRate === rate
                      ? 'bg-red-600/25 text-red-300 ring-1 ring-red-500/50'
                      : 'text-neutral-400 hover:text-white'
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
