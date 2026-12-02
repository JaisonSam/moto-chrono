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
  User,
  Users,
} from 'lucide-react';
import type {
  CloudMode,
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
  riderHandle: string;
  isSignedIn?: boolean;
  cloudMode: CloudMode;
  onToggleWakeLock: () => void;
  onOpenTrackModal: () => void;
  onOpenHardwareModal: () => void;
  onOpenLapsDrawer: () => void;
  onOpenAccountModal: () => void;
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
  riderHandle,
  isSignedIn = false,
  cloudMode,
  onToggleWakeLock,
  onOpenTrackModal,
  onOpenHardwareModal,
  onOpenLapsDrawer,
  onOpenAccountModal,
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
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-600/20 text-red-500 ring-1 ring-red-500/40">
            <Flag className="h-4 w-4" />
          </div>

          <button
            type="button"
            onClick={onOpenTrackModal}
            className="group flex min-w-0 flex-col text-left transition hover:opacity-90"
            title="Select track or configure gates"
          >
            <div className="flex items-center gap-1.5">
              <span className="display-heading text-xs font-bold tracking-wider text-red-500 uppercase">
                MotoChrono
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                  recordingState === 'recording'
                    ? 'bg-red-600/25 text-red-400 ring-1 ring-red-500/50'
                    : recordingState === 'paused'
                      ? 'bg-neutral-800 text-white ring-1 ring-neutral-600'
                      : 'bg-neutral-900 text-neutral-400 ring-1 ring-neutral-800'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    recordingState === 'recording'
                      ? 'animate-pulse bg-red-500'
                      : recordingState === 'paused'
                        ? 'bg-white'
                        : 'bg-neutral-500'
                  }`}
                />
                {recordingState === 'recording'
                  ? 'REC'
                  : recordingState === 'paused'
                    ? 'PAUSED'
                    : 'READY'}
              </span>
            </div>
            <div className="truncate text-xs font-semibold text-white group-hover:text-red-400 sm:text-sm">
              {track.name}
              {track.lengthMeters > 0 ? (
                <span className="ml-1.5 text-[11px] font-normal text-neutral-400">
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
            className="flex items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-left text-xs transition hover:border-red-500/50 hover:bg-neutral-800"
            title="Switch sensor source or inspect ESP32-C3 hardware plan"
          >
            {source === 'sim' ? (
              <Radio className="h-3.5 w-3.5 shrink-0 text-red-400" />
            ) : source === 'phone_gps' ? (
              <Smartphone className="h-3.5 w-3.5 shrink-0 text-white" />
            ) : (
              <Cpu className="h-3.5 w-3.5 shrink-0 text-red-500" />
            )}
            <div className="flex items-center gap-1.5">
              <span className="font-semibold text-white">{sourceLabel}</span>
              <span className="hidden items-center gap-1 text-[11px] text-neutral-400 md:inline-flex">
                <Satellite className="h-3 w-3 text-red-400" />
                <span className="tabular-telemetry">{hzText}</span>
                <span>•</span>
                <span className="tabular-telemetry">{satText}</span>
              </span>
            </div>
          </button>

          {/* Layout Switcher */}
          <div
            className="flex items-center rounded-lg border border-neutral-800 bg-black p-0.5"
            role="group"
            aria-label="Dashboard layout"
          >
            <button
              type="button"
              onClick={() => onChangeLayout('split')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === 'split'
                  ? 'bg-neutral-800 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-white'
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
                  ? 'bg-neutral-800 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-white'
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
                  ? 'bg-neutral-800 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-white'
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
                  ? 'bg-red-600/25 text-red-400 ring-1 ring-red-500/50'
                  : 'text-neutral-400 hover:text-white'
              }`}
              title="Rider Progression Quickview Dashboard"
            >
              <TrendingUp className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Progress</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeLayout('leaderboard')}
              className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                layout === 'leaderboard'
                  ? 'bg-red-600/25 text-red-400 ring-1 ring-red-500/50'
                  : 'text-neutral-400 hover:text-white'
              }`}
              title="Online Track Standings & Best Timing Comparison"
            >
              <Users className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Rivals</span>
            </button>
          </div>

          {/* Wake Lock Toggle */}
          {wakeLockSupported ? (
            <button
              type="button"
              onClick={onToggleWakeLock}
              className={`flex h-8 items-center gap-1 rounded-lg border px-2 text-xs font-medium transition ${
                wakeLockActive
                  ? 'border-red-500/60 bg-red-600/20 text-red-300'
                  : 'border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white'
              }`}
              title="Keep display awake while riding"
            >
              <Sun className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{wakeLockActive ? 'Awake' : 'Wake'}</span>
            </button>
          ) : null}

          {/* Rider Account & DB Button */}
          <button
            type="button"
            onClick={onOpenAccountModal}
            className={`flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold text-white transition ${
              isSignedIn
                ? 'border-red-500/50 bg-red-600/15 hover:bg-red-600/25'
                : 'border-neutral-700 bg-neutral-900 hover:border-red-500/50'
            }`}
            title="Rider Account, IndexedDB & Supabase Cloud Sync"
            aria-label="Open rider account and database"
          >
            <User
              className={`h-3.5 w-3.5 ${
                isSignedIn || cloudMode === 'supabase' ? 'text-red-500' : 'text-neutral-300'
              }`}
            />
            <span className="hidden lg:inline truncate max-w-[90px]">@{riderHandle}</span>
          </button>

          {/* Laps Button */}
          <button
            type="button"
            onClick={onOpenLapsDrawer}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-600/20 px-2.5 text-xs font-bold text-white transition hover:bg-red-600/30"
          >
            <span>LAPS</span>
            <span className="tabular-telemetry rounded bg-red-600 px-1.5 py-0.5 text-[11px] text-white">
              {lapCount}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
