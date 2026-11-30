import type { TimingGate, TrackDefinition } from '../types/telemetry';
import { bearingDegBetween, haversineMeters } from './geo';

export type GatePlacementTool = 'start' | 'finish' | 'start_finish' | 'sector';

interface LatLonBearingSample {
  lat: number;
  lon: number;
}

function findNearestSegmentBearing(
  lat: number,
  lon: number,
  path: LatLonBearingSample[],
  closed: boolean,
  maxDistMeters = 55,
): number | null {
  if (path.length < 2) return null;
  const count = closed ? path.length : path.length - 1;
  let bestDist = Infinity;
  let bestBearing: number | null = null;

  for (let i = 0; i < count; i++) {
    const a = path[i];
    const b = path[(i + 1) % path.length];
    const midLat = (a.lat + b.lat) / 2;
    const midLon = (a.lon + b.lon) / 2;
    const d = haversineMeters(lat, lon, midLat, midLon);
    if (d < bestDist) {
      bestDist = d;
      bestBearing = bearingDegBetween(a.lat, a.lon, b.lat, b.lon);
    }
  }

  return bestDist <= maxDistMeters ? bestBearing : null;
}

export function inferGateBearing(params: {
  lat: number;
  lon: number;
  track: TrackDefinition;
  trail?: LatLonBearingSample[];
  fallbackBearingDeg?: number;
}): { bearingDeg: number; matchedPath: boolean } {
  const { lat, lon, track, trail = [], fallbackBearingDeg = 0 } = params;

  const fromCenterline = findNearestSegmentBearing(
    lat,
    lon,
    track.centerline,
    track.mode === 'circuit',
  );
  if (fromCenterline !== null) {
    return { bearingDeg: fromCenterline, matchedPath: true };
  }

  const fromTrail = findNearestSegmentBearing(lat, lon, trail, false);
  if (fromTrail !== null) {
    return { bearingDeg: fromTrail, matchedPath: true };
  }

  return { bearingDeg: fallbackBearingDeg, matchedPath: false };
}

export function applyGatePlacementToTrack(params: {
  track: TrackDefinition;
  kind: GatePlacementTool;
  lat: number;
  lon: number;
  gateWidthMeters: number;
  trail?: LatLonBearingSample[];
  fallbackBearingDeg?: number;
}): { updatedTrack: TrackDefinition; placedGateId: string } {
  const { track, kind, lat, lon, gateWidthMeters, trail, fallbackBearingDeg } = params;
  const { bearingDeg, matchedPath } = inferGateBearing({
    lat,
    lon,
    track,
    trail,
    fallbackBearingDeg,
  });

  const existingStart = track.gates.find((g) => g.type === 'start_finish') ?? null;
  const existingFinish = track.gates.find((g) => g.type === 'finish') ?? null;
  const existingSectors = track.gates.filter((g) => g.type === 'sector');

  let nextMode: 'circuit' | 'point_to_point' = track.mode;
  let nextGates: TimingGate[] = [...track.gates];
  let placedGateId = 'sf';

  if (kind === 'start_finish') {
    const sfGate: TimingGate = {
      id: 'sf',
      label: 'S/F',
      type: 'start_finish',
      lat,
      lon,
      bearingDeg,
      widthMeters: gateWidthMeters,
    };
    nextMode = 'circuit';
    nextGates = [sfGate, ...existingSectors];
    placedGateId = sfGate.id;
  } else if (kind === 'start') {
    let startBearing = bearingDeg;
    let updatedFinish = existingFinish;

    if (existingFinish && !matchedPath) {
      const spanBearing = bearingDegBetween(lat, lon, existingFinish.lat, existingFinish.lon);
      startBearing = spanBearing;
      updatedFinish = { ...existingFinish, bearingDeg: spanBearing };
    }

    const startGate: TimingGate = {
      id: 'sf',
      label: existingFinish ? 'START' : 'S/F',
      type: 'start_finish',
      lat,
      lon,
      bearingDeg: startBearing,
      widthMeters: gateWidthMeters,
    };

    nextMode = existingFinish ? 'point_to_point' : 'circuit';
    nextGates = updatedFinish
      ? [startGate, ...existingSectors, updatedFinish]
      : [startGate, ...existingSectors];
    placedGateId = startGate.id;
  } else if (kind === 'finish') {
    let finBearing = bearingDeg;
    let updatedStart = existingStart
      ? { ...existingStart, label: 'START' }
      : null;

    if (updatedStart && !matchedPath) {
      const spanBearing = bearingDegBetween(updatedStart.lat, updatedStart.lon, lat, lon);
      finBearing = spanBearing;
      updatedStart = { ...updatedStart, bearingDeg: spanBearing };
    }

    const finishGate: TimingGate = {
      id: 'fin',
      label: 'FIN',
      type: 'finish',
      lat,
      lon,
      bearingDeg: finBearing,
      widthMeters: gateWidthMeters,
    };

    nextMode = 'point_to_point';
    nextGates = updatedStart
      ? [updatedStart, ...existingSectors, finishGate]
      : [...existingSectors, finishGate];
    placedGateId = finishGate.id;
  } else {
    const nextNum = existingSectors.length + 1;
    const secGate: TimingGate = {
      id: `s${nextNum}_${Date.now().toString(36)}`,
      label: `S${nextNum}`,
      type: 'sector',
      lat,
      lon,
      bearingDeg,
      widthMeters: gateWidthMeters,
    };
    const allStarts = existingStart ? [existingStart] : [];
    const allFinishes = existingFinish ? [existingFinish] : [];
    nextGates = [...allStarts, ...existingSectors, secGate, ...allFinishes];
    placedGateId = secGate.id;
  }

  const originLat =
    track.centerline.length === 0 && nextGates.length > 0
      ? nextGates[0].lat
      : track.originLat;
  const originLon =
    track.centerline.length === 0 && nextGates.length > 0
      ? nextGates[0].lon
      : track.originLon;

  return {
    updatedTrack: {
      ...track,
      mode: nextMode,
      originLat,
      originLon,
      gates: nextGates,
    },
    placedGateId,
  };
}

export function rotateTrackGate(
  track: TrackDefinition,
  gateId: string,
  deltaDeg: number,
): TrackDefinition {
  return {
    ...track,
    gates: track.gates.map((g) =>
      g.id === gateId
        ? { ...g, bearingDeg: ((g.bearingDeg + deltaDeg) % 360 + 360) % 360 }
        : g,
    ),
  };
}

export function removeTrackGate(track: TrackDefinition, gateId: string): TrackDefinition {
  const remaining = track.gates.filter((g) => g.id !== gateId);
  const hasFinish = remaining.some((g) => g.type === 'finish');
  let sectorCounter = 0;

  const normalized = remaining.map((g) => {
    if (g.type === 'start_finish') {
      return { ...g, label: hasFinish ? 'START' : 'S/F' };
    }
    if (g.type === 'sector') {
      sectorCounter += 1;
      return { ...g, label: `S${sectorCounter}` };
    }
    return g;
  });

  return {
    ...track,
    mode: hasFinish ? 'point_to_point' : 'circuit',
    gates: normalized,
  };
}
