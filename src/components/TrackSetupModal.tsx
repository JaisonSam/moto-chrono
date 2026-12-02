import {
  Check,
  Compass,
  Loader2,
  LocateFixed,
  MapPin,
  Route,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import {
  fetchTrackDefinitionFromCandidate,
  findNearbyTracks,
  geocodeLocationQuery,
} from '../engine/trackDiscovery';
import { BUILTIN_TRACKS } from '../engine/tracks';
import type { DiscoveredTrackCandidate, TrackDefinition } from '../types/telemetry';

interface TrackSetupModalProps {
  open: boolean;
  onClose: () => void;
  selectedTrack: TrackDefinition;
  customTracks: TrackDefinition[];
  gateWidthMeters: number;
  onSelectTrack: (trackId: string) => void;
  onSelectDiscoveredTrack: (track: TrackDefinition) => void;
  onRemoveCustomTrack: (trackId: string) => void;
  onChangeGateWidth: (widthMeters: number) => void;
}

const GATE_WIDTH_OPTIONS = [12, 22, 30, 40];
const RADIUS_OPTIONS = [50, 150, 300];

export function TrackSetupModal({
  open,
  onClose,
  selectedTrack,
  customTracks,
  gateWidthMeters,
  onSelectTrack,
  onSelectDiscoveredTrack,
  onRemoveCustomTrack,
  onChangeGateWidth,
}: TrackSetupModalProps) {
  const [activeTab, setActiveTab] = useState<'saved' | 'nearby'>('saved');
  const [cityQuery, setCityQuery] = useState('');
  const [radiusKm, setRadiusKm] = useState(150);
  const [locationLabel, setLocationLabel] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [loadingTrackId, setLoadingTrackId] = useState<string | null>(null);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [nearbyResults, setNearbyResults] = useState<DiscoveredTrackCandidate[]>([]);

  if (!open) return null;

  const allSavedTracks = [...customTracks, ...BUILTIN_TRACKS];

  const runDiscoveryAt = async (lat: number, lon: number, label: string) => {
    setSearching(true);
    setSearchMessage(null);
    setLocationLabel(label);
    try {
      const res = await findNearbyTracks({
        lat,
        lon,
        radiusKm,
        extraTracks: customTracks,
      });
      setNearbyResults(res.candidates);
      if (res.warning) {
        setSearchMessage(res.warning);
      } else if (res.candidates.length === 0) {
        setSearchMessage('No motor/kart tracks found within this radius. Try 300 km.');
      }
    } catch (err) {
      setSearchMessage(err instanceof Error ? err.message : 'Track discovery failed');
    } finally {
      setSearching(false);
    }
  };

  const handleUseMyGps = () => {
    if (!('geolocation' in navigator)) {
      setSearchMessage('Browser Geolocation unavailable — search by city name instead.');
      return;
    }
    setSearching(true);
    setSearchMessage('Getting your GPS position…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void runDiscoveryAt(
          pos.coords.latitude,
          pos.coords.longitude,
          `Your GPS (${pos.coords.latitude.toFixed(3)}, ${pos.coords.longitude.toFixed(3)})`,
        );
      },
      (err) => {
        setSearching(false);
        setSearchMessage(`GPS error: ${err.message}. Try searching by city name below.`);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const handleCitySearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cityQuery.trim()) return;
    setSearching(true);
    setSearchMessage(null);
    try {
      const place = await geocodeLocationQuery(cityQuery);
      if (!place) {
        setSearching(false);
        setSearchMessage(`Could not find location "${cityQuery}". Try another city or area.`);
        return;
      }
      await runDiscoveryAt(place.lat, place.lon, place.label);
    } catch (err) {
      setSearching(false);
      setSearchMessage(err instanceof Error ? err.message : 'Location lookup failed');
    }
  };

  const handleSelectCandidate = async (candidate: DiscoveredTrackCandidate) => {
    if (candidate.builtinTrackId) {
      onSelectTrack(candidate.builtinTrackId);
      onClose();
      return;
    }

    setLoadingTrackId(candidate.id);
    setSearchMessage(null);
    try {
      const def = await fetchTrackDefinitionFromCandidate(candidate, gateWidthMeters);
      onSelectDiscoveredTrack(def);
      onClose();
    } catch (err) {
      setSearchMessage(
        err instanceof Error ? err.message : 'Failed to load track geometry',
      );
    } finally {
      setLoadingTrackId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Track and gate setup"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-neutral-800 bg-[#141414] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Route className="h-4 w-4 text-red-500" />
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Track & Nearby Discovery
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-700 p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            aria-label="Close track setup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-2 border-b border-neutral-800 bg-black/60 p-2.5">
          <button
            type="button"
            onClick={() => setActiveTab('saved')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold uppercase tracking-wide transition ${
              activeTab === 'saved'
                ? 'bg-neutral-800 text-white shadow-sm'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <MapPin className="h-3.5 w-3.5 text-red-500" />
            <span>Saved & Verified ({allSavedTracks.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('nearby')}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold uppercase tracking-wide transition ${
              activeTab === 'nearby'
                ? 'bg-red-600/20 text-red-300 ring-1 ring-red-500/50'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span>Find Nearby Tracks</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {activeTab === 'saved' ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-neutral-800 bg-black/60 px-3 py-2 text-[11px] text-neutral-400">
                Custom track layouts get their own independent sectors, delta, simulator path, and{' '}
                <strong className="text-white">Rivals</strong> leaderboard. Use{' '}
                <strong className="text-red-400">Edit Route</strong> on the map to cut shortcuts
                or draw custom circuits.
              </div>
              <div className="space-y-2">
                {allSavedTracks.map((track) => {
                  const active = selectedTrack.id === track.id;
                  const isSavedCustom = customTracks.some((c) => c.id === track.id);
                  return (
                    <div
                      key={track.id}
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition ${
                        active
                          ? 'border-red-500/60 bg-red-600/10'
                          : 'border-neutral-800 bg-black/60 hover:border-neutral-700 hover:bg-neutral-900'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTrack(track.id);
                          onClose();
                        }}
                        className="flex flex-1 items-center justify-between text-left"
                      >
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <MapPin
                              className={`h-3.5 w-3.5 ${
                                active ? 'text-red-500' : 'text-neutral-400'
                              }`}
                            />
                            <span className="text-sm font-bold text-white">{track.name}</span>
                            {isSavedCustom ? (
                              <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                Custom Layout
                              </span>
                            ) : track.category === 'karting' ? (
                              <span className="rounded bg-red-600/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                                ~75 km/h Ideal
                              </span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-xs text-neutral-400">{track.location}</p>
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-neutral-400">
                            <span className="rounded bg-neutral-900 px-1.5 py-0.5 uppercase">
                              {track.mode === 'circuit' ? 'Circuit' : 'Point-to-Point'}
                            </span>
                            <span>{track.gates.length} gates</span>
                          </div>
                        </div>
                        {active ? <Check className="h-5 w-5 shrink-0 text-red-500" /> : null}
                      </button>

                      {isSavedCustom ? (
                        <button
                          type="button"
                          onClick={() => onRemoveCustomTrack(track.id)}
                          className="rounded-lg border border-neutral-800 p-1.5 text-neutral-500 hover:border-red-500/50 hover:text-red-400"
                          title="Remove saved track"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="rounded-xl border border-neutral-800 bg-black/70 p-3">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-semibold text-neutral-200">Timing Gate Trap Width</span>
                  <span className="tabular-telemetry font-bold text-red-400">
                    {gateWidthMeters} m
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {GATE_WIDTH_OPTIONS.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => onChangeGateWidth(w)}
                      className={`tabular-telemetry rounded-lg border py-1.5 text-xs font-bold transition ${
                        gateWidthMeters === w
                          ? 'border-red-500/60 bg-red-600/20 text-white'
                          : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {w} m
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-neutral-500">
                  Wider traps (22–30 m) help prevent missed crossings on 1 Hz phone GPS or wider track exits.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {/* GPS + City Search Controls */}
              <div className="space-y-2.5 rounded-xl border border-neutral-800 bg-black/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleUseMyGps}
                    disabled={searching}
                    className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-xs font-extrabold text-white transition hover:bg-red-500 disabled:opacity-50"
                  >
                    {searching ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <LocateFixed className="h-3.5 w-3.5" />
                    )}
                    <span>Use My GPS</span>
                  </button>

                  <div className="flex items-center gap-1 rounded-lg border border-neutral-800 bg-neutral-900 p-0.5 text-[11px]">
                    {RADIUS_OPTIONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setRadiusKm(r)}
                        className={`tabular-telemetry rounded-md px-2 py-1 font-bold transition ${
                          radiusKm === r
                            ? 'bg-neutral-800 text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {r} km
                      </button>
                    ))}
                  </div>
                </div>

                <form onSubmit={(e) => void handleCitySearch(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={cityQuery}
                    onChange={(e) => setCityQuery(e.target.value)}
                    placeholder="Or search city (e.g. Bengaluru, Coimbatore, Pune)…"
                    className="flex-1 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={searching || !cityQuery.trim()}
                    className="flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-600/15 px-3 py-2 text-xs font-bold text-red-300 hover:bg-red-600/25 disabled:opacity-40"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Search</span>
                  </button>
                </form>

                {locationLabel ? (
                  <p className="text-[11px] text-neutral-400">
                    Center: <span className="font-semibold text-white">{locationLabel}</span>
                  </p>
                ) : null}
              </div>

              {searchMessage ? (
                <div className="rounded-lg border border-red-500/40 bg-red-600/10 px-3 py-2 text-xs text-red-200">
                  {searchMessage}
                </div>
              ) : null}

              {/* Discovered Tracks List */}
              {nearbyResults.length > 0 ? (
                <div className="space-y-2">
                  {nearbyResults.map((cand) => {
                    const isLoading = loadingTrackId === cand.id;
                    const badgeCls =
                      cand.suitabilityLabel.includes('Ideal')
                        ? 'bg-red-600/20 text-red-300 border-red-500/50'
                        : cand.suitabilityLabel.includes('Hillclimb')
                          ? 'bg-neutral-800 text-white border-neutral-600'
                          : 'bg-neutral-900 text-neutral-300 border-neutral-700';

                    return (
                      <div
                        key={cand.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-neutral-800 bg-black/70 px-3.5 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-white">
                              {cand.name}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${badgeCls}`}
                            >
                              {cand.suitabilityLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-neutral-400">
                            <span className="tabular-telemetry font-semibold text-red-400">
                              {cand.distanceKm.toFixed(1)} km away
                            </span>
                            {' • '}
                            {cand.region}
                            {cand.lengthMeters ? ` • ${(cand.lengthMeters / 1000).toFixed(2)} km` : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isLoading}
                          onClick={() => void handleSelectCandidate(cand)}
                          className="flex shrink-0 items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-red-500 disabled:opacity-50"
                        >
                          {isLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          <span>{isLoading ? 'Loading…' : 'Load'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : !searching ? (
                <div className="space-y-3 rounded-xl border border-dashed border-neutral-800 bg-black/50 p-5 text-center text-xs text-neutral-400">
                  <p>
                    Tap <strong className="text-white">Use My GPS</strong> or enter a city name to
                    find nearby karting tracks, mini-moto circuits (~75 km/h ideal), and full
                    raceways from OpenStreetMap.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTrack('custom-open-road');
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/50 bg-red-600/20 px-3 py-1.5 text-xs font-bold text-red-200 transition hover:bg-red-600 hover:text-white"
                  >
                    <Route className="h-3.5 w-3.5" />
                    <span>Venue Not Listed? Open Live GPS & Follow-Bike Map</span>
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
