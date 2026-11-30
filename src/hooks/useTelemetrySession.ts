import { useCallback, useEffect, useRef, useState } from 'react';
import { bearingDegBetween, haversineMeters } from '../engine/geo';
import {
  applyGatePlacementToTrack,
  removeTrackGate,
  rotateTrackGate,
  type GatePlacementTool,
} from '../engine/gatePlacement';
import { LapTimerEngine } from '../engine/lapTimer';
import { findBestSavedLapForTrack } from '../engine/progression';
import { MotorcycleSimulator } from '../engine/simulator';
import {
  deleteCustomTrackFromStorage,
  loadSavedCustomTracks,
  persistCustomTrack,
} from '../engine/trackDiscovery';
import { BUILTIN_TRACKS, cloneTrackWithGateWidth } from '../engine/tracks';
import type {
  HardwareTelemetrySpec,
  LiveTimingSnapshot,
  RecordingState,
  ReferenceMode,
  SavedSessionSummary,
  SensorSource,
  TelemetrySample,
  TimingGate,
  TrackDefinition,
} from '../types/telemetry';

const STORAGE_KEY = 'moto_chrono_sessions_v1';
const GATE_OVERRIDES_KEY = 'moto_chrono_gate_overrides_v1';

interface GateOverrideRecord {
  mode: 'circuit' | 'point_to_point';
  gates: TimingGate[];
  originLat: number;
  originLon: number;
}

function loadGateOverrides(): Record<string, GateOverrideRecord> {
  try {
    const raw = localStorage.getItem(GATE_OVERRIDES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, GateOverrideRecord>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveGateOverride(track: TrackDefinition): void {
  try {
    const overrides = loadGateOverrides();
    overrides[track.id] = {
      mode: track.mode,
      gates: track.gates,
      originLat: track.originLat,
      originLon: track.originLon,
    };
    localStorage.setItem(GATE_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore quota errors
  }
}

function clearGateOverride(trackId: string): void {
  try {
    const overrides = loadGateOverrides();
    delete overrides[trackId];
    localStorage.setItem(GATE_OVERRIDES_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore quota errors
  }
}

function applyGateOverrideIfPresent(track: TrackDefinition): TrackDefinition {
  const overrides = loadGateOverrides();
  const ov = overrides[track.id];
  if (!ov || !Array.isArray(ov.gates)) return track;
  return {
    ...track,
    mode: ov.mode ?? track.mode,
    originLat: typeof ov.originLat === 'number' ? ov.originLat : track.originLat,
    originLon: typeof ov.originLon === 'number' ? ov.originLon : track.originLon,
    gates: ov.gates,
  };
}

export interface GTrailPoint {
  latG: number;
  longG: number;
}

export interface BreadcrumbPoint {
  lat: number;
  lon: number;
  speedKmh: number;
  leanDeg: number;
}

const DEFAULT_HW_SPEC: HardwareTelemetrySpec = {
  mcu: 'ESP32-C3-MINI-1-N4X',
  gnss: 'u-blox MAX-M10S (UART + PPS)',
  imu: 'TDK ICM-42688-P (6-Axis SPI)',
  storage: 'microSD 32 GB (SPI)',
  targetGnssHz: '5–10 Hz',
  targetImuHz: 1000,
  imuRecordBytes: 22,
  batteryVoltageV: 3.94,
  batteryPercent: 82,
  sdFreeGb: 28.4,
  sessionFolder: 'ride_20261130_231500',
};

function loadSavedSessions(): SavedSessionSummary[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedSessionSummary[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedSessions(sessions: SavedSessionSummary[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 20)));
  } catch {
    // Ignore storage quota errors
  }
}

export function useTelemetrySession() {
  const [gateWidthMeters, setGateWidthMeters] = useState(22);
  const [selectedTrack, setSelectedTrack] = useState<TrackDefinition>(() =>
    applyGateOverrideIfPresent(cloneTrackWithGateWidth(BUILTIN_TRACKS[0], 22)),
  );
  const [source, setSource] = useState<SensorSource>('sim');
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [playbackRate, setPlaybackRate] = useState<1 | 2 | 4>(1);
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string | null>(null);
  const [motionEnabled, setMotionEnabled] = useState(false);
  const [savedSessions, setSavedSessions] = useState<SavedSessionSummary[]>(loadSavedSessions);
  const [customTracks, setCustomTracks] = useState<TrackDefinition[]>(loadSavedCustomTracks);

  const simRef = useRef<MotorcycleSimulator>(new MotorcycleSimulator(selectedTrack));
  const engineRef = useRef<LapTimerEngine>(new LapTimerEngine(selectedTrack));

  const [currentSample, setCurrentSample] = useState<TelemetrySample | null>(() =>
    simRef.current.getCurrentSamplePreview(),
  );
  const [snapshot, setSnapshot] = useState<LiveTimingSnapshot>(() =>
    engineRef.current.getSnapshot(),
  );
  const [trail, setTrail] = useState<BreadcrumbPoint[]>([]);
  const [gHistory, setGHistory] = useState<GTrailPoint[]>([]);
  const [importedSamples, setImportedSamples] = useState<TelemetrySample[]>([]);
  const importIndexRef = useRef(0);

  // Live sensor readings from Phone Motion APIs
  const phoneMotionRef = useRef<{ leanDeg: number; latG: number; longG: number }>({
    leanDeg: 0,
    latG: 0,
    longG: 0,
  });
  const lastGpsSampleRef = useRef<TelemetrySample | null>(null);
  const lastSampleTsRef = useRef<number>(Date.now());
  const simClockMsRef = useRef<number>(Date.now());
  const lastSnapshotRenderMsRef = useRef<number>(0);

  const ingestSample = useCallback((sample: TelemetrySample, updateUiNow = true) => {
    const nextSnap = engineRef.current.ingestSample(sample);
    lastSampleTsRef.current = sample.timestampMs;
    simClockMsRef.current = sample.timestampMs;
    setCurrentSample(sample);
    setSnapshot(nextSnap);
    setTrail((prev) => {
      const next = [
        ...prev,
        {
          lat: sample.lat,
          lon: sample.lon,
          speedKmh: sample.speedKmh,
          leanDeg: sample.leanDeg,
        },
      ];
      return next.length > 900 ? next.slice(next.length - 900) : next;
    });
    setGHistory((prev) => {
      const next = [...prev, { latG: sample.latG, longG: sample.longG }];
      return next.length > 20 ? next.slice(next.length - 20) : next;
    });
    if (updateUiNow) {
      lastSnapshotRenderMsRef.current = performance.now();
    }
  }, []);

  const activateTrack = useCallback(
    (track: TrackDefinition, customWidth?: number) => {
      const width = customWidth ?? gateWidthMeters;
      const configured = applyGateOverrideIfPresent(cloneTrackWithGateWidth(track, width));
      setSelectedTrack(configured);
      simRef.current.setTrack(configured);
      engineRef.current.setTrack(configured);
      setRecordingState('idle');
      setTrail([]);
      setGHistory([]);
      setCurrentSample(source === 'sim' ? simRef.current.getCurrentSamplePreview() : null);
      setSnapshot(engineRef.current.getSnapshot());
    },
    [gateWidthMeters, source],
  );

  // Track switch helper
  const selectTrack = useCallback(
    (trackId: string, customWidth?: number) => {
      const found =
        customTracks.find((t) => t.id === trackId) ??
        BUILTIN_TRACKS.find((t) => t.id === trackId) ??
        BUILTIN_TRACKS[0];
      activateTrack(found, customWidth);
    },
    [activateTrack, customTracks],
  );

  const selectDiscoveredTrack = useCallback(
    (track: TrackDefinition) => {
      if (track.isCustom && track.id !== 'custom-open-road') {
        setCustomTracks(persistCustomTrack(track));
      }
      activateTrack(track);
    },
    [activateTrack],
  );

  const removeCustomTrack = useCallback((trackId: string) => {
    clearGateOverride(trackId);
    setCustomTracks(deleteCustomTrackFromStorage(trackId));
  }, []);

  const syncTrackGates = useCallback(
    (nextTrack: TrackDefinition, persistOverride = true) => {
      engineRef.current.updateTrackGatesOnly(
        nextTrack.gates,
        nextTrack.originLat,
        nextTrack.originLon,
        nextTrack.mode,
      );
      if (recordingState === 'idle') {
        simRef.current.setTrack(nextTrack);
      }
      if (persistOverride) {
        saveGateOverride(nextTrack);
      }
      setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
    },
    [recordingState],
  );

  const updateGateWidth = useCallback(
    (widthMeters: number) => {
      setGateWidthMeters(widthMeters);
      setSelectedTrack((prev) => {
        const updated = cloneTrackWithGateWidth(prev, widthMeters);
        syncTrackGates(updated);
        return updated;
      });
    },
    [syncTrackGates],
  );

  const placeGateAt = useCallback(
    (kind: GatePlacementTool, lat: number, lon: number, fallbackBearingDeg?: number) => {
      let placedId = 'sf';
      setSelectedTrack((prev) => {
        const { updatedTrack, placedGateId } = applyGatePlacementToTrack({
          track: prev,
          kind,
          lat,
          lon,
          gateWidthMeters,
          trail,
          fallbackBearingDeg: fallbackBearingDeg ?? currentSample?.bearingDeg ?? 0,
        });
        placedId = placedGateId;
        syncTrackGates(updatedTrack);
        return updatedTrack;
      });
      return placedId;
    },
    [gateWidthMeters, trail, currentSample?.bearingDeg, syncTrackGates],
  );

  const rotateGate = useCallback(
    (gateId: string, deltaDeg: number) => {
      setSelectedTrack((prev) => {
        const updated = rotateTrackGate(prev, gateId, deltaDeg);
        syncTrackGates(updated);
        return updated;
      });
    },
    [syncTrackGates],
  );

  const deleteGate = useCallback(
    (gateId: string) => {
      setSelectedTrack((prev) => {
        const updated = removeTrackGate(prev, gateId);
        syncTrackGates(updated);
        return updated;
      });
    },
    [syncTrackGates],
  );

  const resetGatesToDefault = useCallback(() => {
    setSelectedTrack((prev) => {
      clearGateOverride(prev.id);
      const base =
        customTracks.find((t) => t.id === prev.id) ??
        BUILTIN_TRACKS.find((t) => t.id === prev.id) ??
        prev;
      const restored = cloneTrackWithGateWidth(base, gateWidthMeters);
      syncTrackGates(restored, false);
      return restored;
    });
  }, [customTracks, gateWidthMeters, syncTrackGates]);

  const dropStartFinishHere = useCallback(() => {
    if (!currentSample) return;
    placeGateAt('start_finish', currentSample.lat, currentSample.lon, currentSample.bearingDeg);
  }, [currentSample, placeGateAt]);

  const startRecording = useCallback(() => {
    if (recordingState === 'paused') {
      setRecordingState('recording');
      return;
    }
    engineRef.current.reset();
    if (source === 'sim') {
      simRef.current.reset();
      setCurrentSample(simRef.current.getCurrentSamplePreview());
    } else if (source === 'esp32_import') {
      importIndexRef.current = 0;
    }
    setTrail([]);
    setGHistory([]);
    setSnapshot(engineRef.current.getSnapshot());
    setRecordingState('recording');
  }, [recordingState, source]);

  const pauseRecording = useCallback(() => {
    if (recordingState === 'recording') {
      setRecordingState('paused');
    }
  }, [recordingState]);

  const stopRecording = useCallback(() => {
    const finalSnap = engineRef.current.getSnapshot(simClockMsRef.current);
    if (finalSnap.laps.length > 0) {
      setSavedSessions((prev) => {
        const trackCount = prev.filter((s) => s.trackId === selectedTrack.id).length;
        const summary: SavedSessionSummary = {
          id: `sess_${Date.now()}`,
          sessionLabel: `Stint ${trackCount + 1}`,
          createdAtIso: new Date().toISOString(),
          trackId: selectedTrack.id,
          trackName: selectedTrack.name,
          source,
          bestLapMs: finalSnap.bestLapMs,
          lapCount: finalSnap.laps.length,
          validLapCount: finalSnap.progression.validLapCount,
          maxSpeedKmh: Math.max(...finalSnap.laps.map((l) => l.maxSpeedKmh)),
          maxLeanDeg: Math.max(
            ...finalSnap.laps.map((l) => Math.max(l.maxLeanLeftDeg, l.maxLeanRightDeg)),
          ),
          laps: finalSnap.laps,
          progression: finalSnap.progression,
        };
        const next = [summary, ...prev].slice(0, 20);
        persistSavedSessions(next);
        return next;
      });
    }
    setRecordingState('idle');
  }, [selectedTrack.id, selectedTrack.name, source]);

  const resetSession = useCallback(() => {
    engineRef.current.reset();
    simRef.current.reset();
    importIndexRef.current = 0;
    setTrail([]);
    setGHistory([]);
    setRecordingState('idle');
    setCurrentSample(source === 'sim' ? simRef.current.getCurrentSamplePreview() : null);
    setSnapshot(engineRef.current.getSnapshot());
  }, [source]);

  const triggerManualLap = useCallback(() => {
    engineRef.current.triggerManualLap(simClockMsRef.current);
    setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
  }, []);

  const setReferenceLap = useCallback((lapNumber: number | null) => {
    engineRef.current.setReferenceLap(lapNumber);
    setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
  }, []);

  const setReferenceMode = useCallback((mode: ReferenceMode) => {
    engineRef.current.setReferenceMode(mode);
    setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
  }, []);

  const toggleLapValid = useCallback((lapNumber: number) => {
    engineRef.current.toggleLapValid(lapNumber);
    setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
  }, []);

  const toggleLapOutlap = useCallback((lapNumber: number) => {
    engineRef.current.toggleLapOutlap(lapNumber);
    setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
  }, []);

  const deleteSavedSession = useCallback((id: string) => {
    setSavedSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      persistSavedSessions(next);
      return next;
    });
  }, []);

  const generateSampleSession = useCallback(() => {
    const activeTrack =
      selectedTrack.centerline.length >= 3
        ? selectedTrack
        : cloneTrackWithGateWidth(BUILTIN_TRACKS[0], gateWidthMeters);

    if (activeTrack.id !== selectedTrack.id) {
      setSelectedTrack(activeTrack);
    }
    setSource('sim');
    simRef.current.setTrack(activeTrack);
    simRef.current.reset();
    engineRef.current.setTrack(activeTrack);
    engineRef.current.reset();

    const collectedTrail: BreadcrumbPoint[] = [];
    let lastSamp: TelemetrySample | null = null;
    let snap = engineRef.current.getSnapshot();

    for (let i = 0; i < 12000; i++) {
      const sample = simRef.current.step(100);
      if (!sample) break;
      lastSamp = sample;
      snap = engineRef.current.ingestSample(sample);
      collectedTrail.push({
        lat: sample.lat,
        lon: sample.lon,
        speedKmh: sample.speedKmh,
        leanDeg: sample.leanDeg,
      });
      if (snap.laps.length >= 4 && i % 10 === 0) {
        break;
      }
    }

    if (lastSamp) {
      lastSampleTsRef.current = lastSamp.timestampMs;
      simClockMsRef.current = lastSamp.timestampMs;
      setCurrentSample(lastSamp);
    }
    setTrail(collectedTrail.slice(-900));
    setSnapshot(snap);
    setRecordingState('paused');
  }, [gateWidthMeters, selectedTrack]);

  const switchSource = useCallback(
    (nextSource: SensorSource) => {
      setSource(nextSource);
      setRecordingState('idle');
      setGpsStatusMessage(null);
      engineRef.current.reset();
      setTrail([]);
      setGHistory([]);
      if (nextSource === 'sim') {
        if (selectedTrack.centerline.length === 0) {
          const fallback = cloneTrackWithGateWidth(BUILTIN_TRACKS[0], gateWidthMeters);
          setSelectedTrack(fallback);
          simRef.current.setTrack(fallback);
          engineRef.current.setTrack(fallback);
        } else {
          simRef.current.reset();
        }
        setCurrentSample(simRef.current.getCurrentSamplePreview());
      } else {
        setCurrentSample(null);
      }
      setSnapshot(engineRef.current.getSnapshot());
    },
    [gateWidthMeters, selectedTrack.centerline.length],
  );

  const enablePhoneMotionSensors = useCallback(async () => {
    try {
      const devOrient = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof devOrient?.requestPermission === 'function') {
        const res = await devOrient.requestPermission();
        if (res !== 'granted') {
          setGpsStatusMessage('Motion permission denied — GPS speed & timing still active.');
          return;
        }
      }
      setMotionEnabled(true);
      setGpsStatusMessage('Motion IMU sensors linked (orientation + accel).');
    } catch {
      setMotionEnabled(true);
    }
  }, []);

  const loadImportedSamples = useCallback((samples: TelemetrySample[], labelTrackName?: string) => {
    if (samples.length < 2) return;
    setImportedSamples(samples);
    importIndexRef.current = 0;
    const first = samples[0];
    const customImportedTrack: TrackDefinition = {
      id: `imported_${Date.now()}`,
      name: labelTrackName || 'Imported ESP32 / GNSS Log',
      location: `${samples.length} samples • Playback`,
      mode: 'circuit',
      lengthMeters: 0,
      originLat: first.lat,
      originLon: first.lon,
      centerline: samples.map((s) => ({ lat: s.lat, lon: s.lon, elevationM: s.elevationM })),
      gates: [
        {
          id: 'sf',
          label: 'S/F',
          type: 'start_finish',
          lat: first.lat,
          lon: first.lon,
          bearingDeg: first.bearingDeg,
          widthMeters: gateWidthMeters,
        },
      ],
      isCustom: true,
    };
    setSelectedTrack(customImportedTrack);
    engineRef.current.setTrack(customImportedTrack);
    setSource('esp32_import');
    setTrail([]);
    setGHistory([]);
    setCurrentSample(first);
    setSnapshot(engineRef.current.getSnapshot(first.timestampMs));
    setRecordingState('recording');
  }, [gateWidthMeters]);

  // Listen to phone orientation/motion when enabled in phone_gps mode
  useEffect(() => {
    if (!motionEnabled || source !== 'phone_gps') return;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (typeof e.gamma === 'number') {
        phoneMotionRef.current.leanDeg = Math.max(-55, Math.min(55, e.gamma));
      }
    };
    const handleMotion = (e: DeviceMotionEvent) => {
      const acc = e.accelerationIncludingGravity ?? e.acceleration;
      if (!acc) return;
      if (typeof acc.x === 'number') {
        phoneMotionRef.current.latG = Math.max(-1.5, Math.min(1.5, acc.x / 9.81));
      }
      if (typeof acc.y === 'number') {
        phoneMotionRef.current.longG = Math.max(-1.5, Math.min(1.5, acc.y / 9.81));
      }
    };

    window.addEventListener('deviceorientation', handleOrientation);
    window.addEventListener('devicemotion', handleMotion);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      window.removeEventListener('devicemotion', handleMotion);
    };
  }, [motionEnabled, source]);

  // Simulation & Imported-Log playback loop (10 Hz MAX-M10S steps, smooth clock interpolation)
  useEffect(() => {
    if (recordingState !== 'recording') return;
    if (source !== 'sim' && source !== 'esp32_import') return;

    let rafId = 0;
    let lastRafMs = performance.now();
    let accumulatorMs = 0;
    const stepMs = 100; // 10 Hz GNSS cadence

    const tick = (nowMs: number) => {
      const frameDelta = Math.min(250, Math.max(0, nowMs - lastRafMs));
      lastRafMs = nowMs;
      accumulatorMs += frameDelta * playbackRate;

      let stepped = false;
      while (accumulatorMs >= stepMs) {
        accumulatorMs -= stepMs;
        if (source === 'sim') {
          const sample = simRef.current.step(stepMs);
          if (sample) {
            ingestSample(sample, false);
            stepped = true;
          }
        } else if (source === 'esp32_import' && importedSamples.length > 0) {
          const idx = importIndexRef.current;
          if (idx < importedSamples.length) {
            ingestSample(importedSamples[idx], false);
            importIndexRef.current = idx + 1;
            stepped = true;
          } else {
            setRecordingState('paused');
            break;
          }
        }
      }

      // Update live centisecond display monotonically between 100ms GNSS steps
      if (!stepped && nowMs - lastSnapshotRenderMsRef.current > 32) {
        const smoothTs = lastSampleTsRef.current + accumulatorMs;
        simClockMsRef.current = smoothTs;
        setSnapshot(engineRef.current.getSnapshot(smoothTs));
        lastSnapshotRenderMsRef.current = nowMs;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [recordingState, source, playbackRate, ingestSample, importedSamples]);

  // Real Browser Geolocation watcher for Phone GPS mode
  useEffect(() => {
    if (source !== 'phone_gps' || recordingState !== 'recording') return;
    if (!('geolocation' in navigator)) {
      setGpsStatusMessage('Browser Geolocation API is unavailable in this environment.');
      return;
    }

    setGpsStatusMessage('Acquiring high-accuracy GNSS fix…');
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const now = pos.timestamp || Date.now();
        const prev = lastGpsSampleRef.current;
        const dtSec = prev ? Math.max(0.05, (now - prev.timestampMs) / 1000) : 1;
        const distM = prev
          ? haversineMeters(prev.lat, prev.lon, pos.coords.latitude, pos.coords.longitude)
          : 0;

        const speedKmh =
          pos.coords.speed !== null && Number.isFinite(pos.coords.speed)
            ? Math.max(0, pos.coords.speed * 3.6)
            : prev
              ? (distM / dtSec) * 3.6
              : 0;

        const bearingDeg =
          pos.coords.heading !== null && Number.isFinite(pos.coords.heading)
            ? pos.coords.heading
            : prev && distM > 1
              ? bearingDegBetween(prev.lat, prev.lon, pos.coords.latitude, pos.coords.longitude)
              : prev?.bearingDeg ?? 0;

        const gnssHz = prev ? Math.min(25, Math.max(0.2, 1 / dtSec)) : 1;
        const longG = prev ? (speedKmh / 3.6 - prev.speedKmh / 3.6) / (dtSec * 9.81) : 0;

        const sample: TelemetrySample = {
          timestampMs: now,
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          speedKmh,
          bearingDeg,
          leanDeg: phoneMotionRef.current.leanDeg,
          latG: phoneMotionRef.current.latG,
          longG: Math.max(-1.5, Math.min(1.5, longG)),
          elevationM: pos.coords.altitude ?? 0,
          accuracyM: pos.coords.accuracy ?? 10,
          satellites: pos.coords.accuracy < 4 ? 12 : pos.coords.accuracy < 10 ? 8 : 5,
          gnssHz,
          imuHz: motionEnabled ? 60 : 0,
        };

        lastGpsSampleRef.current = sample;
        setGpsStatusMessage(`Live GPS fix • ±${Math.round(sample.accuracyM)}m`);
        ingestSample(sample, true);
      },
      (err) => {
        setGpsStatusMessage(`GPS error: ${err.message}`);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      },
    );

    // Smooth timer tick while waiting between 1 Hz phone GPS fixes
    const timerId = window.setInterval(() => {
      simClockMsRef.current = Date.now();
      setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
    }, 50);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      window.clearInterval(timerId);
    };
  }, [source, recordingState, motionEnabled, ingestSample]);

  const trackPbLap = findBestSavedLapForTrack(selectedTrack.id, savedSessions);

  useEffect(() => {
    engineRef.current.setExternalTrackPbLap(trackPbLap);
    if (trackPbLap && engineRef.current.getSnapshot(simClockMsRef.current).laps.length === 0) {
      engineRef.current.setReferenceMode('track_pb');
    }
    setSnapshot(engineRef.current.getSnapshot(simClockMsRef.current));
  }, [trackPbLap]);

  return {
    hardwareSpec: DEFAULT_HW_SPEC,
    selectedTrack,
    gateWidthMeters,
    source,
    recordingState,
    playbackRate,
    setPlaybackRate,
    gpsStatusMessage,
    motionEnabled,
    currentSample,
    snapshot,
    trail,
    gHistory,
    savedSessions,
    customTracks,
    trackPbLap,
    selectTrack,
    selectDiscoveredTrack,
    removeCustomTrack,
    updateGateWidth,
    placeGateAt,
    rotateGate,
    deleteGate,
    resetGatesToDefault,
    dropStartFinishHere,
    startRecording,
    pauseRecording,
    stopRecording,
    resetSession,
    triggerManualLap,
    setReferenceLap,
    setReferenceMode,
    toggleLapValid,
    toggleLapOutlap,
    deleteSavedSession,
    generateSampleSession,
    switchSource,
    enablePhoneMotionSensors,
    loadImportedSamples,
  };
}
