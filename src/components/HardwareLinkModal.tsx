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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Sensor source and hardware link"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0C1017] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-sky-400" />
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Telemetry Source & Logger Hardware
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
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
                  ? 'border-sky-500/60 bg-sky-500/10'
                  : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
              }`}
            >
              <Radio className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" />
              <div>
                <div className="text-sm font-bold text-white">
                  Simulated Bike Telemetry (10 Hz MAX-M10S + IMU)
                </div>
                <p className="mt-0.5 text-xs text-slate-400">
                  Physics-driven ~75 km/h motorcycle track sim with realistic lean angles, braking G,
                  sector splits, and lap-to-lap pace variance.
                </p>
              </div>
            </button>

            <div
              className={`rounded-xl border p-3.5 transition ${
                source === 'phone_gps'
                  ? 'border-emerald-500/60 bg-emerald-500/10'
                  : 'border-slate-800 bg-slate-950/70'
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
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <div className="text-sm font-bold text-white">
                    Live Phone / Browser GPS + Motion Sensors
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Uses browser Geolocation (`watchPosition`) for real riding on-bike, plus optional
                    phone accelerometer/gyro for lean angle.
                  </p>
                </div>
              </button>

              <div className="mt-2.5 flex items-center justify-between border-t border-slate-800/80 pt-2.5">
                <span className="text-[11px] text-slate-400">
                  Phone IMU tilt/G-force: {motionEnabled ? 'Enabled' : 'Not requested'}
                </span>
                <button
                  type="button"
                  onClick={onEnablePhoneMotion}
                  className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                >
                  {motionEnabled ? 'Motion Active' : 'Enable Phone IMU'}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Upload className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  <div>
                    <div className="text-sm font-bold text-white">
                      Replay Exported Session (GPX / JSON)
                    </div>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Load a previously exported `.gpx` or `.json` telemetry log onto the live dash.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
                >
                  Choose File
                </button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".gpx,.json,application/gpx+xml,application/json"
                className="hidden"
                onChange={(e) => void handleFileSelected(e.target.files?.[0])}
              />
              {importError ? (
                <p className="mt-2 text-xs text-rose-400">{importError}</p>
              ) : null}
            </div>
          </div>

          {/* Planned Tank-Mounted Hardware Architecture Reference */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-3.5">
            <div className="mb-2 flex items-center justify-between">
              <span className="display-heading text-xs font-bold uppercase tracking-wider text-amber-400">
                Planned Tank Logger Target Spec
              </span>
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                Wi-Fi Off While Riding
              </span>
            </div>

            <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-2">
              <div className="flex justify-between gap-2 border-b border-slate-900 py-1">
                <dt className="text-slate-400">MCU</dt>
                <dd className="tabular-telemetry font-medium text-slate-200">{hardwareSpec.mcu}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-slate-900 py-1">
                <dt className="text-slate-400">GNSS</dt>
                <dd className="tabular-telemetry font-medium text-slate-200">{hardwareSpec.gnss}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-slate-900 py-1">
                <dt className="text-slate-400">IMU</dt>
                <dd className="tabular-telemetry font-medium text-slate-200">{hardwareSpec.imu}</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-slate-900 py-1">
                <dt className="text-slate-400">Rates</dt>
                <dd className="tabular-telemetry font-medium text-slate-200">
                  {hardwareSpec.targetGnssHz} / {hardwareSpec.targetImuHz} Hz
                </dd>
              </div>
              <div className="flex justify-between gap-2 py-1 sm:col-span-2">
                <dt className="text-slate-400">Log Bundle</dt>
                <dd className="tabular-telemetry text-[11px] text-sky-300">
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
