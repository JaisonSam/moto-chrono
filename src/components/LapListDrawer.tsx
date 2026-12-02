import { Ban, CheckCircle2, Download, Route, Star, Trash2, Trophy, X } from 'lucide-react';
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
  onCreateLayoutFromLap?: (lapNumber: number) => void;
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
  onCreateLayoutFromLap,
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
      className="fixed inset-0 z-50 flex justify-end bg-black/80 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Recorded laps and exports"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-neutral-800 bg-[#141414] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
          <div>
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Session Laps — {track.name}
            </h2>
            <p className="text-xs text-neutral-400">
              Best: <span className="tabular-telemetry text-red-400">{formatLapTime(snapshot.bestLapMs)}</span>
              {' • '}
              Theoretical: <span className="tabular-telemetry text-white">{formatLapTime(snapshot.theoreticalBestMs)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-700 p-2 text-neutral-400 transition hover:bg-neutral-800 hover:text-white"
            aria-label="Close laps drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-black/60 px-4 py-2.5">
          <span className="text-xs font-medium text-neutral-400">
            Click ★ to set Ghost / Delta reference lap
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={laps.length === 0}
              onClick={() => handleExportCsv(laps, `${track.id}-laps`)}
              className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-200 transition hover:border-red-500/50 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> CSV
            </button>
            <button
              type="button"
              disabled={laps.length === 0}
              onClick={() => handleExportGpx(laps, `${track.id}-track`)}
              className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-200 transition hover:border-red-500/50 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> GPX
            </button>
            <button
              type="button"
              disabled={laps.length === 0}
              onClick={() => handleExportJson(laps, `${track.id}-telemetry`)}
              className="flex items-center gap-1 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs font-semibold text-neutral-200 transition hover:border-red-500/50 disabled:opacity-40"
            >
              <Download className="h-3 w-3" /> JSON
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4">
          {laps.length === 0 ? (
            <div className="rounded-xl border border-dashed border-neutral-800 bg-black/60 p-8 text-center">
              <Trophy className="mx-auto mb-2 h-8 w-8 text-neutral-600" />
              <p className="text-sm font-semibold text-neutral-200">No completed laps yet</p>
              <p className="mt-1 text-xs text-neutral-500">
                Start the session and cross the Start/Finish gate (or press Lap Split) to record your first lap.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-900 text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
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
                <tbody className="divide-y divide-neutral-800 bg-black/70">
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
                            ? 'bg-black/80 opacity-60'
                            : isBest
                              ? 'bg-red-600/10'
                              : 'hover:bg-neutral-900/60'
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
                                ? 'text-red-500'
                                : 'text-neutral-600 hover:text-neutral-300'
                            }`}
                            title={isRef ? 'Using as Reference Lap' : 'Set as Reference Lap'}
                          >
                            <Star className={`h-4 w-4 ${isRef ? 'fill-current' : ''}`} />
                          </button>
                        </td>
                        <td className="tabular-telemetry px-2.5 py-2.5 font-bold text-neutral-200">
                          L{lap.lapNumber}
                        </td>
                        <td
                          className={`tabular-telemetry px-2.5 py-2.5 font-bold ${
                            !included
                              ? 'line-through text-neutral-500'
                              : isBest
                                ? 'text-red-400'
                                : 'text-white'
                          }`}
                        >
                          {formatLapTime(lap.lapTimeMs)}
                        </td>
                        <td
                          className={`tabular-telemetry px-2.5 py-2.5 font-semibold ${
                            !included
                              ? 'text-neutral-500'
                              : diffMs === null || diffMs === 0
                                ? 'text-red-400'
                                : 'text-red-300'
                          }`}
                        >
                          {!included ? 'EXCL' : diffMs === 0 ? 'BEST' : formatDelta(diffMs)}
                        </td>
                        <td className="tabular-telemetry px-2.5 py-2.5 text-neutral-300">
                          {lap.sectorMs.map((s) => formatSectorTime(s)).join(' / ')}
                        </td>
                        <td className="tabular-telemetry px-2.5 py-2.5 text-neutral-300">
                          <span className="text-white">{lap.maxSpeedKmh.toFixed(1)}</span>
                          <span className="mx-1 text-neutral-600">•</span>
                          <span className="text-neutral-300">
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
                                  ? 'border-neutral-600 bg-neutral-800 text-white hover:bg-neutral-700'
                                  : 'border-red-500/50 bg-red-600/20 text-red-300 hover:bg-red-600/30'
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
                                  ? 'border-red-500/50 bg-red-600/20 text-red-300'
                                  : 'border-neutral-700 bg-neutral-900 text-neutral-500 hover:text-neutral-300'
                              }`}
                              title="Mark or unmark as Outlap"
                            >
                              Out
                            </button>
                            {onCreateLayoutFromLap && lap.samples.length >= 4 ? (
                              <button
                                type="button"
                                onClick={() => onCreateLayoutFromLap(lap.lapNumber)}
                                className="inline-flex items-center gap-0.5 rounded border border-neutral-700 bg-neutral-900 px-1.5 py-0.5 text-[10px] font-bold text-neutral-200 transition hover:border-red-500/50 hover:text-white"
                                title="Save this lap path as a separate custom track layout"
                              >
                                <Route className="h-3 w-3 text-red-400" /> Layout
                              </button>
                            ) : null}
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
              <h3 className="display-heading mb-2 text-xs font-bold uppercase tracking-wider text-neutral-400">
                Saved Local Sessions
              </h3>
              <div className="space-y-2">
                {savedSessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-800 bg-black/70 px-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-white">
                        {sess.trackName}
                        {sess.sessionLabel ? (
                          <span className="ml-1.5 rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-neutral-300">
                            {sess.sessionLabel}
                          </span>
                        ) : null}
                        <span
                          className={`ml-1.5 rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase ${
                            sess.syncStatus === 'synced'
                              ? 'bg-red-600/20 text-red-300'
                              : 'bg-neutral-900 text-neutral-400'
                          }`}
                        >
                          {sess.syncStatus === 'synced' ? 'Cloud Synced' : 'IndexedDB Local'}
                        </span>
                      </div>
                      <div className="text-[11px] text-neutral-400">
                        {new Date(sess.createdAtIso).toLocaleString()} •{' '}
                        {sess.validLapCount ?? sess.lapCount}/{sess.lapCount} valid laps • Vmax{' '}
                        {sess.maxSpeedKmh.toFixed(1)} km/h • Max Lean {sess.maxLeanDeg.toFixed(0)}°
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="tabular-telemetry font-bold text-red-400">
                        {formatLapTime(sess.bestLapMs)}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleExportCsv(sess.laps, `${sess.trackId}-${sess.id}`)}
                        className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-[11px] font-semibold text-neutral-200 hover:border-red-500/50"
                      >
                        CSV
                      </button>
                      {onDeleteSavedSession ? (
                        <button
                          type="button"
                          onClick={() => onDeleteSavedSession(sess.id)}
                          className="rounded border border-neutral-800 bg-neutral-900 p-1 text-neutral-500 transition hover:border-red-500/50 hover:text-red-400"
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
