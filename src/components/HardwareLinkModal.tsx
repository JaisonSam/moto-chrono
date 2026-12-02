import { Cpu, Radio, Smartphone, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { bearingDegBetween } from '../engine/geo';
import type { HardwareTelemetrySpec, SensorSource, TelemetrySample } from '../types/telemetry';

interface HardwareLinkModalProps {
  open: boolean;
  onClose: () => void;
  source: SensorSource;
  hardwareSpec: HardwareTelemetrySpec;
  motionEnabled: boolean;
  onSelectSource: (source: SensorSource) => void;
  onEnablePhoneMotion: () => void;
  onImportSamples: (samples: TelemetrySample[], labelName?: string) => void;
}

function parseGpxText(xmlText: string): TelemetrySample[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  const nodes = Array.from(doc.querySelectorAll('trkpt'));
  const samples: TelemetrySample[] = [];
  let prevLat = 0;
  let prevLon = 0;
  let prevTime = 0;

  nodes.forEach((pt, idx) => {
    const lat = Number(pt.getAttribute('lat'));
    const lon = Number(pt.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const timeText = pt.querySelector('time')?.textContent;
    const timestampMs = timeText ? Date.parse(timeText) : idx * 100;
    const speedTag = pt.querySelector('speed_kmh')?.textContent;
    const leanTag = pt.querySelector('lean_deg')?.textContent;

    const bearingDeg = idx > 0 ? bearingDegBetween(prevLat, prevLon, lat, lon) : 0;
    const dtSec = idx > 0 ? Math.max(0.05, (timestampMs - prevTime) / 1000) : 0.1;

    samples.push({
      timestampMs: Number.isFinite(timestampMs) ? timestampMs : idx * 100,
      lat,
      lon,
      speedKmh: speedTag ? Number(speedTag) : 45,
      bearingDeg,
      leanDeg: leanTag ? Number(leanTag) : 0,
      latG: 0,
      longG: 0,
      elevationM: Number(pt.querySelector('ele')?.textContent ?? 0),
      accuracyM: 1.0,
      satellites: 12,
      gnssHz: Math.min(20, Math.round(1 / dtSec)),
      imuHz: 1000,
    });

    prevLat = lat;
    prevLon = lon;
    prevTime = timestampMs;
  });

  return samples;
}

export function HardwareLinkModal({
  open,
  onClose,
  source,
  hardwareSpec,
  motionEnabled,
  onSelectSource,
  onEnablePhoneMotion,
  onImportSamples,
}: HardwareLinkModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  if (!open) return null;

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.gpx')) {
        const parsed = parseGpxText(text);
        if (parsed.length < 2) {
          setImportError('GPX file contained fewer than 2 track points.');
          return;
        }
        onImportSamples(parsed, file.name.replace(/\.gpx$/i, ''));
        onClose();
        return;
      }

      const json = JSON.parse(text) as {
        track?: string;
        laps?: Array<{ samples?: Array<{ lat: number; lon: number; elapsedMs: number; speedKmh: number; leanDeg: number }> }>;
        samples?: TelemetrySample[];
      };

      if (Array.isArray(json.samples) && json.samples.length >= 2) {
        onImportSamples(json.samples, file.name.replace(/\.json$/i, ''));
        onClose();
        return;
      }

      if (Array.isArray(json.laps) && json.laps.length > 0) {
        const flattened: TelemetrySample[] = [];
        let baseTs = Date.now();
        json.laps.forEach((lap) => {
          (lap.samples ?? []).forEach((s, idx, arr) => {
            const next = arr[idx + 1] ?? s;
            flattened.push({
              timestampMs: baseTs + s.elapsedMs,
              lat: s.lat,
              lon: s.lon,
              speedKmh: s.speedKmh,
              bearingDeg:
                next !== s ? bearingDegBetween(s.lat, s.lon, next.lat, next.lon) : 0,
              leanDeg: s.leanDeg,
              latG: Math.tan((s.leanDeg * Math.PI) / 180),
              longG: 0,
              elevationM: 0,
              accuracyM: 1.0,
              satellites: 14,
              gnssHz: 10,
              imuHz: 1000,
            });
          });
          const lastElapsed = lap.samples?.[lap.samples.length - 1]?.elapsedMs ?? 0;
          baseTs += lastElapsed + 100;
        });

        if (flattened.length >= 2) {
          onImportSamples(flattened, json.track || file.name);
          onClose();
          return;
        }
      }

      setImportError('Unsupported JSON format. Export a MotoChrono JSON or GPX session to replay.');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to parse file');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Sensor source and hardware link"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-neutral-800 bg-[#141414] shadow-2xl">
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-red-500" />
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Telemetry Source & Logger Hardware
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-700 p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            aria-label="Close hardware modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {/* Source Selector Cards */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => {
                onSelectSource('sim');
                onClose();
              }}
              className={`flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                source === 'sim'
                  ? 'border-red-500/60 bg-red-600/10'
                  : 'border-neutral-800 bg-black/60 hover:border-neutral-700'
              }`}
            >
              <Radio className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
              <div>
                <div className="text-sm font-bold text-white">
                  Simulated Bike Telemetry (10 Hz MAX-M10S + IMU)
                </div>
                <p className="mt-0.5 text-xs text-neutral-400">
                  Physics-driven ~75 km/h motorcycle track sim for testing gates and lines.
                  Simulation runs stay in-memory and are never saved or uploaded to Supabase.
                </p>
              </div>
            </button>

            <div
              className={`rounded-xl border p-3.5 transition ${
                source === 'phone_gps'
                  ? 'border-red-500/60 bg-red-600/10'
                  : 'border-neutral-800 bg-black/60'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectSource('phone_gps');
                  onClose();
                }}
                className="flex w-full items-start gap-3 text-left"
              >
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-white" />
                <div>
                  <div className="text-sm font-bold text-white">
                    Live Phone / Browser GPS + Motion Sensors
                  </div>
                  <p className="mt-0.5 text-xs text-neutral-400">
                    Connect mobile GNSS for real track timing. Unlocks Rider Login, session
                    saving, Supabase upload, and the Rivals leaderboard.
                  </p>
                </div>
              </button>

              <div className="mt-2.5 flex items-center justify-between border-t border-neutral-800 pt-2.5">
                <span className="text-[11px] text-neutral-400">
                  Phone IMU tilt/G-force: {motionEnabled ? 'Enabled' : 'Not requested'}
                </span>
                <button
                  type="button"
                  onClick={onEnablePhoneMotion}
                  className="rounded-lg border border-red-500/50 bg-red-600/20 px-2.5 py-1 text-xs font-semibold text-red-300 hover:bg-red-600/30"
                >
                  {motionEnabled ? 'Motion Active' : 'Enable Phone IMU'}
                </button>
              </div>
            </div>

            <div
              className={`rounded-xl border p-3.5 transition ${
                source === 'esp32_import'
                  ? 'border-red-500/60 bg-red-600/10'
                  : 'border-neutral-800 bg-black/60'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Upload className="mt-0.5 h-5 w-5 shrink-0 text-neutral-300" />
                  <div>
                    <div className="text-sm font-bold text-white">
                      External Module (ESP32 Logger / GPX / JSON)
                    </div>
                    <p className="mt-0.5 text-xs text-neutral-400">
                      Connect the external ESP32 module or load its `.gpx` / `.json` log to unlock
                      Rider Login, session saving, Supabase upload, and Rivals.
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSource('esp32_import');
                      onClose();
                    }}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500"
                  >
                    {source === 'esp32_import' ? 'Module Active' : 'Connect Module'}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-lg border border-neutral-600 bg-neutral-800 px-3 py-1.5 text-xs font-bold text-white hover:border-red-500/50"
                  >
                    Import File
                  </button>
                </div>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".gpx,.json,application/gpx+xml,application/json"
                className="hidden"
                onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              />
              {importError ? (
                <p className="mt-2 text-xs text-red-400">{importError}</p>
              ) : null}
            </div>
          </div>

          {/* Planned Tank-Mounted Hardware Architecture Reference */}
          <div className="rounded-xl border border-neutral-800 bg-black p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="display-heading text-xs font-bold uppercase tracking-wider text-red-500">
                Planned Tank Logger Target Spec
              </span>
              <span className="rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-medium text-neutral-300">
                Wi-Fi Off While Riding
              </span>
            </div>

            <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
              <div className="flex justify-between gap-2 border-b border-neutral-900 py-1">
                <dt className="text-neutral-400">MCU</dt>
                <dd className="tabular-telemetry font-medium text-white">{hardwareSpec.mcu}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-neutral-900 py-1">
                <dt className="text-neutral-400">GNSS</dt>
                <dd className="tabular-telemetry font-medium text-white">{hardwareSpec.gnss}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-neutral-900 py-1">
                <dt className="text-neutral-400">IMU</dt>
                <dd className="tabular-telemetry font-medium text-white">{hardwareSpec.imu}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-neutral-900 py-1">
                <dt className="text-neutral-400">Rates</dt>
                <dd className="tabular-telemetry font-medium text-white">
                  {hardwareSpec.targetGnssHz} / {hardwareSpec.targetImuHz} Hz
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 sm:col-span-2">
                <dt className="text-neutral-400">Log Bundle</dt>
                <dd className="tabular-telemetry text-[11px] text-neutral-300">
                  {hardwareSpec.sessionFolder}/ (metadata.json, imu.bin, gnss.ubx, sync.bin)
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}
