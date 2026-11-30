import {
  Cpu,
  Flag,
  LayoutGrid,
  Map as MapIcon,
  Radio,
  Satellite,
  Smartphone,
  Sun,
  Timer,
  TrendingUp,
} from 'lucide-react';
import type {
  DashLayout,
  RecordingState,
  SensorSource,
  TelemetrySample,
  TrackDefinition,
} from '../types/telemetry';

interface TopTelemetryBarProps {
  track: TrackDefinition;
  source: SensorSource;
  recordingState: RecordingState;
  sample: TelemetrySample | null;
  layout: DashLayout;
  onChangeLayout: (layout: DashLayout) => void;
  lapCount: number;
  wakeLockActive: boolean;
  wakeLockSupported: boolean;
  onToggleWakeLock: () => void;
  onOpenTrackModal: () => void;
  onOpenHardwareModal: () => void;
  onOpenLapsDrawer: () => void;
}

export function TopTelemetryBar({
  track,
  source,
  recordingState,
  sample,
  layout,
  onChangeLayout,
  lapCount,
  wakeLockActive,
  wakeLockSupported,
  onToggleWakeLock,
  onOpenTrackModal,
  onOpenHardwareModal,
  onOpenLapsDrawer,
}: TopTelemetryBarProps) {
  const sourceLabel =
    source === 'sim'
      ? 'SIM • MAX-M10S'
      : source === 'phone_gps'
        ? 'PHONE GPS'
        : 'ESP32 LOG';

  const hzText = sample ? `${sample.gnssHz.toFixed(sample.gnssHz >= 5 ? 0 : 1)} Hz` : '-- Hz';
  const satText = sample ? `${sample.satellites} SAT` : '-- SAT';

  return (
    <header className="telemetry-panel rounded-xl px-2.5 py-2 sm:px-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Brand + Track Picker */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
            <Flag className="h-4 w-4" />
          </div>

          <button
            type="button"
            onClick={onOpenTrackModal}
            className="group flex min-w-0 flex-col text-left transition hover:opacity-90"
            title="Select track or configure gates"
          >
            <div className="flex items-center gap-1.5">
              <span className="display-heading text-xs font-bold tracking-wider text-amber-400 uppercase">
                MotoChrono
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  recordingState === 'recording'
                    ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                    : recordingState === 'paused'
                      ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40'
                      : 'bg-slate-800 text-slate-400'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    recordingState === 'recording'
                      ? 'animate-pulse bg-emerald-400'
                      : recordingState === 'paused'
                        ? 'bg-amber-400'
                        : 'bg-slate-500'
                  }`}
                />
                {recordingState === 'recording'
                  ? 'REC'
                  : recordingState === 'paused'
                    ? 'PAUSED'
                    : 'READY'}
              </span>
            </div>
            <div className="truncate text-xs font-semibold text-slate-100 group-hover:text-amber-300 sm:text-sm">
              {track.name}
              {track.lengthMeters > 0 ? (
                <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                  ({(track.lengthMeters / 1000).toFixed(2)} km)
                </span>
              ) : null}
            </div>
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Sensor Source & GNSS/IMU Pill */}
          <button
            type="button"
            onClick={onOpenHardwareModal}
            className="flex items-center gap-2 rounded-lg border border-slate-700/80 bg-slate-900/90 px-2.5 py-1.5 text-left text-xs transition hover:border-sky-500/50 hover:bg-slate-800/90"
            title="Switch sensor source or inspect ESP32-C3 hardware plan"
          >
            {source === 'sim' ? (
              <Radio className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            ) : source === 'phone_gps' ? (
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Cpu className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            )}
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-slate-100">{sourceLabel}</span>
              <span className="hidden items-center gap-1 text-[11px] text-slate-400 md:inline-flex">
                <Satellite className="h-3 w-3 text-sky-400" />
                <span className="tabular-telemetry">{hzText}</span>
                <span>•</span>
                <span className="tabular-telemetry">{satText}</span>
              </span>
            </div>
          </button>

          {/* Layout Switcher */}
          <div
            className="flex items-center rounded-lg border border-slate-800 bg-slate-950/80 p-0.5"
            role="group"
            aria-label="Dashboard layout"
          >
            <button
              type="button"
              onClick={() => onChangeLayout('split')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === 'split'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Split Dash + Track Map"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Split</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('timing')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === 'timing'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Timing Focus"
            >
              <Timer className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Dash</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('map')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === 'map'
                  ? 'bg-slate-800 text-white shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Track Map Focus"
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Map</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('progression')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === 'progression'
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              title="Rider Progression Quickview Dashboard"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Progress</span>
            </button>
          </div>

          {/* Wake Lock Toggle */}
          {wakeLockSupported ? (
            <button
              type="button"
              onClick={onToggleWakeLock}
              className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition ${
                wakeLockActive
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700/80 bg-slate-900/90 text-slate-400 hover:text-slate-200'
              }`}
              title="Keep display awake while riding"
            >
              <Sun className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{wakeLockActive ? 'Awake' : 'Wake'}</span>
            </button>
          ) : null}

          {/* Laps Button */}
          <button
            type="button"
            onClick={onOpenLapsDrawer}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 text-xs font-bold text-amber-300 transition hover:bg-amber-500/25"
          >
            <span>LAPS</span>
            <span className="tabular-telemetry rounded bg-amber-500/30 px-1.5 py-0.5 text-[11px] text-amber-100">
              {lapCount}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
