import type { LocalPoint, TimingGate, TrackDefinition, TrackWaypoint } from '../types/telemetry';
import { bearingDegBetween, haversineMeters, localToLatLon } from './geo';

function catmullRomPoint(
  p0: LocalPoint,
  p1: LocalPoint,
  p2: LocalPoint,
  p3: LocalPoint,
  t: number,
): LocalPoint {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x:
      0.5 *
      (2 * p1.x +
        (-p0.x + p2.x) * t +
        (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
        (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y:
      0.5 *
      (2 * p1.y +
        (-p0.y + p2.y) * t +
        (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
        (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function buildSplineTrack(params: {
  id: string;
  name: string;
  location: string;
  mode: 'circuit' | 'point_to_point';
  originLat: number;
  originLon: number;
  controlPointsM: Array<{ x: number; y: number; elev?: number }>;
  samplesPerSegment?: number;
  gateFractions: Array<{ id: string; label: string; type: TimingGate['type']; frac: number }>;
  gateWidthMeters?: number;
}): TrackDefinition {
  const {
    id,
    name,
    location,
    mode,
    originLat,
    originLon,
    controlPointsM,
    samplesPerSegment = 24,
    gateFractions,
    gateWidthMeters = 22,
  } = params;

  const n = controlPointsM.length;
  const localDense: Array<{ x: number; y: number; elev: number }> = [];

  if (mode === 'circuit') {
    for (let i = 0; i < n; i++) {
      const p0 = controlPointsM[(i - 1 + n) % n];
      const p1 = controlPointsM[i];
      const p2 = controlPointsM[(i + 1) % n];
      const p3 = controlPointsM[(i + 2) % n];
      for (let s = 0; s < samplesPerSegment; s++) {
        const t = s / samplesPerSegment;
        const pt = catmullRomPoint(p0, p1, p2, p3, t);
        const e1 = p1.elev ?? 0;
        const e2 = p2.elev ?? 0;
        localDense.push({ x: pt.x, y: pt.y, elev: e1 + (e2 - e1) * t });
      }
    }
  } else {
    for (let i = 0; i < n - 1; i++) {
      const p0 = controlPointsM[Math.max(0, i - 1)];
      const p1 = controlPointsM[i];
      const p2 = controlPointsM[i + 1];
      const p3 = controlPointsM[Math.min(n - 1, i + 2)];
      for (let s = 0; s < samplesPerSegment; s++) {
        const t = s / samplesPerSegment;
        const pt = catmullRomPoint(p0, p1, p2, p3, t);
        const e1 = p1.elev ?? 0;
        const e2 = p2.elev ?? 0;
        localDense.push({ x: pt.x, y: pt.y, elev: e1 + (e2 - e1) * t });
      }
    }
    const last = controlPointsM[n - 1];
    localDense.push({ x: last.x, y: last.y, elev: last.elev ?? 0 });
  }

  const centerline: TrackWaypoint[] = localDense.map((pt) => {
    const ll = localToLatLon(pt.x, pt.y, originLat, originLon);
    return {
      lat: ll.lat,
      lon: ll.lon,
      elevationM: Math.round(pt.elev * 10) / 10,
    };
  });

  // Compute cumulative arc length
  const cumDist: number[] = [0];
  let totalDist = 0;
  for (let i = 1; i < centerline.length; i++) {
    totalDist += haversineMeters(
      centerline[i - 1].lat,
      centerline[i - 1].lon,
      centerline[i].lat,
      centerline[i].lon,
    );
    cumDist.push(totalDist);
  }
  if (mode === 'circuit' && centerline.length > 1) {
    totalDist += haversineMeters(
      centerline[centerline.length - 1].lat,
      centerline[centerline.length - 1].lon,
      centerline[0].lat,
      centerline[0].lon,
    );
  }

  // Place gates at exact arc-length fractions
  const gates: TimingGate[] = gateFractions.map((g) => {
    const targetM = g.frac * totalDist;
    let idx = cumDist.findIndex((d) => d >= targetM);
    if (idx < 0) idx = centerline.length - 1;
    const prevIdx = mode === 'circuit' ? (idx - 1 + centerline.length) % centerline.length : Math.max(0, idx - 1);
    const nextIdx =
      mode === 'circuit' ? (idx + 1) % centerline.length : Math.min(centerline.length - 1, idx + 1);
    const pPrev = centerline[prevIdx];
    const pNext = centerline[nextIdx];
    const bearingDeg = bearingDegBetween(pPrev.lat, pPrev.lon, pNext.lat, pNext.lon);
    return {
      id: g.id,
      label: g.label,
      type: g.type,
      lat: centerline[idx].lat,
      lon: centerline[idx].lon,
      bearingDeg,
      widthMeters: gateWidthMeters,
    };
  });

  return {
    id,
    name,
    location,
    mode,
    lengthMeters: Math.round(totalDist),
    originLat,
    originLon,
    centerline,
    gates,
  };
}

export const BUILTIN_TRACKS: TrackDefinition[] = [
  buildSplineTrack({
    id: 'kari-mini-moto',
    name: 'Kari Mini-Moto Club',
    location: 'Coimbatore • 720m Technical Circuit',
    mode: 'circuit',
    originLat: 10.9585,
    originLon: 76.9852,
    // Main straight at bottom moving East, sweeping T1 right/left complex, hairpin, back chicane
    controlPointsM: [
      { x: -75, y: -95, elev: 412 },
      { x: 0, y: -95, elev: 412 },
      { x: 85, y: -95, elev: 412 },
      { x: 135, y: -55, elev: 413 },
      { x: 120, y: 20, elev: 415 },
      { x: 60, y: 55, elev: 416 },
      { x: 95, y: 115, elev: 418 },
      { x: 25, y: 155, elev: 419 },
      { x: -55, y: 120, elev: 417 },
      { x: -35, y: 45, elev: 415 },
      { x: -115, y: 30, elev: 414 },
      { x: -135, y: -50, elev: 413 },
    ],
    gateFractions: [
      { id: 'sf', label: 'S/F', type: 'start_finish', frac: 0.02 },
      { id: 's1', label: 'S1', type: 'sector', frac: 0.36 },
      { id: 's2', label: 'S2', type: 'sector', frac: 0.69 },
    ],
  }),
  buildSplineTrack({
    id: 'mmrt-short-club',
    name: 'MMRT Short Club Loop',
    location: 'Chennai • 1.15 km Motorcycle Layout',
    mode: 'circuit',
    originLat: 12.9922,
    originLon: 79.9875,
    controlPointsM: [
      { x: -130, y: -120, elev: 48 },
      { x: 10, y: -120, elev: 48 },
      { x: 155, y: -118, elev: 48 },
      { x: 215, y: -60, elev: 49 },
      { x: 175, y: 25, elev: 51 },
      { x: 85, y: 40, elev: 52 },
      { x: 115, y: 145, elev: 54 },
      { x: 20, y: 195, elev: 55 },
      { x: -85, y: 165, elev: 53 },
      { x: -120, y: 75, elev: 51 },
      { x: -190, y: 25, elev: 50 },
      { x: -200, y: -70, elev: 49 },
    ],
    gateFractions: [
      { id: 'sf', label: 'S/F', type: 'start_finish', frac: 0.02 },
      { id: 's1', label: 'S1', type: 'sector', frac: 0.34 },
      { id: 's2', label: 'S2', type: 'sector', frac: 0.68 },
    ],
  }),
  buildSplineTrack({
    id: 'nandi-twisties',
    name: 'Nandi Foothill Sprint',
    location: 'Chikkaballapur • Point-to-Point Hillclimb',
    mode: 'point_to_point',
    originLat: 13.372,
    originLon: 77.6835,
    controlPointsM: [
      { x: -240, y: -200, elev: 980 },
      { x: -140, y: -175, elev: 992 },
      { x: -75, y: -90, elev: 1006 },
      { x: -145, y: 10, elev: 1022 },
      { x: -45, y: 95, elev: 1039 },
      { x: 75, y: 45, elev: 1054 },
      { x: 155, y: 135, elev: 1072 },
      { x: 95, y: 235, elev: 1091 },
      { x: 215, y: 280, elev: 1110 },
    ],
    gateFractions: [
      { id: 'sf', label: 'START', type: 'start_finish', frac: 0.03 },
      { id: 's1', label: 'S1', type: 'sector', frac: 0.38 },
      { id: 's2', label: 'S2', type: 'sector', frac: 0.7 },
      { id: 'fin', label: 'FIN', type: 'finish', frac: 0.97 },
    ],
  }),
  {
    id: 'custom-open-road',
    name: 'Open Track / Live GPS',
    location: 'Anywhere • Drop Start/Finish Gate While Riding',
    mode: 'circuit',
    lengthMeters: 0,
    originLat: 10.9585,
    originLon: 76.9852,
    centerline: [],
    gates: [],
    isCustom: true,
  },
];

export function cloneTrackWithGateWidth(track: TrackDefinition, widthMeters: number): TrackDefinition {
  return {
    ...track,
    gates: track.gates.map((g) => ({ ...g, widthMeters })),
  };
}
