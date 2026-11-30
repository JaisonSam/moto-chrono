import { Download, Star, Trophy, X } from 'lucide-react';
import {
  exportLapsToCsv,
  exportLapsToGpx,
  formatDelta,
  formatLapTime,
  formatSectorTime,
} from '../engine/formatters';
import type {
  LapRecord,
  LiveTimingSnapshot,
  SavedSessionSummary,
  TrackDefinition,
} from '../types/telemetry';

interface LapListDrawerProps {
  open: boolean;
  onClose: () => void;
  track: TrackDefinition;
  snapshot: LiveTimingSnapshot;
  savedSessions: SavedSessionSummary[];
  onSelectReferenceLap: (lapNumber: number | null) => void;
}

function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function LapListDrawer({
  open,
  onClose,
  track,
  snapshot,
  savedSessions,
  onSelectReferenceLap,
}: LapListDrawerProps) {
  if (!open) return null;

  const laps = snapshot.laps;

  const handleExportCsv = (targetLaps: LapRecord[], name: string) => {
    downloadTextFile(`${name}.csv`, exportLapsToCsv(track, targetLaps), 'text/csv;charset=utf-8');
  };

  const handleExportGpx = (targetLaps: LapRecord[], name: string) => {
    downloadTextFile(
      `${name}.gpx`,
      exportLapsToGpx(track, targetLaps),
      'application/gpx+xml;charset=utf-8',
    );
  };

  const handleExportJson = (targetLaps: LapRecord[], name: string) => {
    downloadTextFile(
      `${name}.json`,
      JSON.stringify({ track: track.name, exportedAt: new Date().toISOString(), laps: targetLaps }, null, 2),
      'application/json',
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Recorded laps and exports"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-[#0C1017] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div>
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Session Laps — {track.name}
            </h2>
            <p className="text-xs text-slate-400">
              Best: <span className="tabular-telemetry text-fuchsia-300">{formatLapTime(snapshot.bestLapMs)}</span>
              {' • '}
              Theoretical: <span className="tabular-telemetry text-sky-300">{formatLapTime(snapshot.theoreticalBestMs)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"
            aria-label="Close laps drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-4 py-2.5">
          <span className="text-xs font-medium text-slate-400">
            Click ★ to set Ghost / Delta reference lap
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={laps.length === 0}
              onClick={() => handleExportCsv(laps, `${track.id}-laps`)}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-amber-500/40 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> CSV
            </button>
            <button
              type="button"
              disabled={laps.length === 0}
              onClick={() => handleExportGpx(laps, `${track.id}-track`)}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-amber-500/40 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> GPX
            </button>
            <button
              type="button"
              disabled={laps.length === 0}
              onClick={() => handleExportJson(laps, `${track.id}-telemetry`)}
              className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-200 transition hover:border-amber-500/40 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> JSON
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {laps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/60 p-8 text-center">
              <Trophy className="mx-auto mb-2 h-8 w-8 text-slate-600" />
              <p className="text-sm font-semibold text-slate-300">No completed laps yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Start the session and cross the Start/Finish gate (or press Lap Split) to record your first lap.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-900/90 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Ref</th>
                    <th className="px-3 py-2.5">Lap</th>
                    <th className="px-3 py-2.5">Time</th>
                    <th className="px-3 py-2.5">Delta</th>
                    <th className="px-3 py-2.5">Sectors</th>
                    <th className="px-3 py-2.5">Vmax</th>
                    <th className="px-3 py-2.5">Lean L/R</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-950/60">
                  {laps.map((lap) => {
                    const isBest = lap.lapNumber === snapshot.bestLapNumber;
                    const isRef = lap.lapNumber === snapshot.referenceLapNumber;
                    const diffMs =
                      snapshot.bestLapMs !== null ? lap.lapTimeMs - snapshot.bestLapMs : null;

                    return (
                      <tr
                        key={lap.lapNumber}
                        className={isBest ? 'bg-fuchsia-500/10' : 'hover:bg-slate-900/50'}
                      >
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectReferenceLap(isRef ? null : lap.lapNumber)
                            }
                            className={`rounded p-1 transition ${
                              isRef
                                ? 'text-amber-400'
                                : 'text-slate-600 hover:text-slate-300'
                            }`}
                            title={isRef ? 'Using as Reference Lap' : 'Set as Reference Lap'}
                          >
                            <Star className={`h-4 w-4 ${isRef ? 'fill-current' : ''}`} />
                          </button>
                        </td>
                        <td className="tabular-telemetry px-3 py-2.5 font-bold text-slate-200">
                          L{lap.lapNumber}
                        </td>
                        <td
                          className={`tabular-telemetry px-3 py-2.5 font-bold ${
                            isBest ? 'text-fuchsia-300' : 'text-white'
                          }`}
                        >
                          {formatLapTime(lap.lapTimeMs)}
                        </td>
                        <td
                          className={`tabular-telemetry px-3 py-2.5 font-semibold ${
                            diffMs === null || diffMs === 0
                              ? 'text-fuchsia-300'
                              : 'text-rose-300'
                          }`}
                        >
                          {diffMs === 0 ? 'BEST' : formatDelta(diffMs)}
                        </td>
                        <td className="tabular-telemetry px-3 py-2.5 text-slate-300">
                          {lap.sectorMs.map((s) => formatSectorTime(s)).join(' / ')}
                        </td>
                        <td className="tabular-telemetry px-3 py-2.5 text-sky-300">
                          {lap.maxSpeedKmh.toFixed(1)}
                        </td>
                        <td className="tabular-telemetry px-3 py-2.5 text-amber-300">
                          {lap.maxLeanLeftDeg.toFixed(0)}° / {lap.maxLeanRightDeg.toFixed(0)}°
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Saved History */}
          {savedSessions.length > 0 ? (
            <div className="mt-6">
              <h3 className="display-heading mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Saved Local Sessions
              </h3>
              <div className="space-y-2">
                {savedSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-100">{sess.trackName}</div>
                      <div className="text-[11px] text-slate-400">
                        {new Date(sess.createdAtIso).toLocaleString()} • {sess.lapCount} laps •
                        Vmax {sess.maxSpeedKmh.toFixed(1)} km/h • Max Lean {sess.maxLeanDeg.toFixed(0)}°
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-telemetry font-bold text-fuchsia-300">
                        {formatLapTime(sess.bestLapMs)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleExportCsv(sess.laps, `${sess.trackId}-${sess.id}`)}
                        className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-300 hover:border-amber-500/40"
                      >
                        CSV
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
