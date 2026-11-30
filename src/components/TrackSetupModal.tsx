import { Check, MapPin, Route, X } from 'lucide-react';
import { BUILTIN_TRACKS } from '../engine/tracks';
import type { TrackDefinition } from '../types/telemetry';

interface TrackSetupModalProps {
  open: boolean;
  onClose: () => void;
  selectedTrack: TrackDefinition;
  gateWidthMeters: number;
  onSelectTrack: (trackId: string) => void;
  onChangeGateWidth: (widthMeters: number) => void;
}

const GATE_WIDTH_OPTIONS = [12, 22, 30, 40];

export function TrackSetupModal({
  open,
  onClose,
  selectedTrack,
  gateWidthMeters,
  onSelectTrack,
  onChangeGateWidth,
}: TrackSetupModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Track and gate setup"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-[#0C1017] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-amber-400" />
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Track & Timing Gates
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="Close track setup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          <div className="space-y-2">
            {BUILTIN_TRACKS.map((track) => {
              const active = selectedTrack.id === track.id;
              return (
                <button
                  key={track.id}
                  type="button"
                  onClick={() => {
                    onSelectTrack(track.id);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between rounded-xl border px-3.5 py-3 text-left transition ${
                    active
                      ? 'border-amber-500/60 bg-amber-500/10'
                      : 'border-slate-800 bg-slate-950/70 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <MapPin className={`h-3.5 w-3.5 ${active ? 'text-amber-400' : 'text-slate-400'}`} />
                      <span className="text-sm font-bold text-white">{track.name}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">{track.location}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="rounded bg-slate-900 px-1.5 py-0.5 uppercase">
                        {track.mode === 'circuit' ? 'Circuit' : 'Point-to-Point'}
                      </span>
                      <span>{track.gates.length} gates</span>
                    </div>
                  </div>
                  {active ? <Check className="h-5 w-5 text-amber-400" /> : null}
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Timing Gate Trap Width</span>
              <span className="tabular-telemetry font-bold text-sky-300">{gateWidthMeters} m</span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {GATE_WIDTH_OPTIONS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => onChangeGateWidth(w)}
                  className={`tabular-telemetry rounded-lg border py-1.5 text-xs font-bold transition ${
                    gateWidthMeters === w
                      ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {w} m
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              Wider traps (22–30 m) help prevent missed crossings on 1 Hz phone GPS or wider track exits.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
