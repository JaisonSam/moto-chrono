import { Ban, CheckCircle2, Download, Star, Trash2, Trophy, X } from 'lucide-react';
import {
  exportLapsToCsv,
  exportLapsToGpx,
  formatDelta,
  formatLapTime,
  formatSectorTime,
} from '../engine/formatters';
import { isLapIncluded } from '../engine/progression';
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
  onToggleLapValid?: (lapNumber: number) => void;
  onToggleLapOutlap?: (lapNumber: number) => void;
  onDeleteSavedSession?: (id: string) => void;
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
  onToggleLapValid,
  onToggleLapOutlap,
  onDeleteSavedSession,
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
                    <th className="px-2.5 py-2.5">Ref</th>
                    <th className="px-2.5 py-2.5">Lap</th>
                    <th className="px-2.5 py-2.5">Time</th>
                    <th className="px-2.5 py-2.5">Delta</th>
                    <th className="px-2.5 py-2.5">Sectors</th>
                    <th className="px-2.5 py-2.5">Vmax / Lean</th>
                    <th className="px-2.5 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 bg-slate-950/60">
                  {laps.map((lap) => {
                    const included = isLapIncluded(lap);
                    const isBest = included && lap.lapNumber === snapshot.bestLapNumber;
                    const isRef = lap.lapNumber === snapshot.referenceLapNumber;
                    const diffMs =
                      included && snapshot.bestLapMs !== null
                        ? lap.lapTimeMs - snapshot.bestLapMs
                        : null;

                    return (
                      <tr
                        key={lap.lapNumber}
                        className={
                          !included
                            ? 'bg-slate-950/80 opacity-60'
                            : isBest
                              ? 'bg-fuchsia-500/10'
                              : 'hover:bg-slate-900/50'
                        }
                      >
                        <td className="px-2.5 py-2.5">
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
                        <td className="tabular-telemetry px-2.5 py-2.5 font-bold text-slate-200">
                          L{lap.lapNumber}
                        </td>
                        <td
                          className={`tabular-telemetry px-2.5 py-2.5 font-bold ${
                            !included
                              ? 'line-through text-slate-400'
                              : isBest
                                ? 'text-fuchsia-300'
                                : 'text-white'
                          }`}
                        >
                          {formatLapTime(lap.lapTimeMs)}
                        </td>
                        <td
                          className={`tabular-telemetry px-2.5 py-2.5 font-semibold ${
                            !included
                              ? 'text-slate-500'
                              : diffMs === null || diffMs === 0
                                ? 'text-fuchsia-300'
                                : 'text-rose-300'
                          }`}
                        >
                          {!included ? 'EXCL' : diffMs === 0 ? 'BEST' : formatDelta(diffMs)}
                        </td>
                        <td className="tabular-telemetry px-2.5 py-2.5 text-slate-300">
                          {lap.sectorMs.map((s) => formatSectorTime(s)).join(' / ')}
                        </td>
                        <td className="tabular-telemetry px-2.5 py-2.5 text-slate-300">
                          <span className="text-sky-300">{lap.maxSpeedKmh.toFixed(1)}</span>
                          <span className="mx-1 text-slate-600">•</span>
                          <span className="text-amber-300">
                            {lap.maxLeanLeftDeg.toFixed(0)}°/{lap.maxLeanRightDeg.toFixed(0)}°
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onToggleLapValid?.(lap.lapNumber)}
                              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase transition ${
                                lap.valid !== false
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                  : 'border-rose-500/40 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                              }`}
                              title="Toggle lap validity"
                            >
                              {lap.valid !== false ? (
                                <>
                                  <CheckCircle2 className="h-3 w-3" /> Valid
                                </>
                              ) : (
                                <>
                                  <Ban className="h-3 w-3" /> Invalid
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleLapOutlap?.(lap.lapNumber)}
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase transition ${
                                lap.isOutlap
                                  ? 'border-amber-500/50 bg-amber-500/20 text-amber-300'
                                  : 'border-slate-700 bg-slate-900 text-slate-500 hover:text-slate-300'
                              }`}
                              title="Mark or unmark as Outlap"
                            >
                              Out
                            </button>
                          </div>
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
                      <div className="font-semibold text-slate-100">
                        {sess.trackName}
                        {sess.sessionLabel ? (
                          <span className="ml-1.5 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                            {sess.sessionLabel}
                          </span>
                        ) : null}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {new Date(sess.createdAtIso).toLocaleString()} •{' '}
                        {sess.validLapCount ?? sess.lapCount}/{sess.lapCount} valid laps • Vmax{' '}
                        {sess.maxSpeedKmh.toFixed(1)} km/h • Max Lean {sess.maxLeanDeg.toFixed(0)}°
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
                      {onDeleteSavedSession ? (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedSession(sess.id)}
                          className="rounded border border-slate-800 bg-slate-900 p-1 text-slate-500 transition hover:border-rose-500/40 hover:text-rose-400"
                          title="Delete saved session"
                          aria-label={`Delete session ${sess.id}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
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
