import type {
  LapRecord,
  TrackCategory,
  TrackDefinition,
  TrackWaypoint,
} from '../types/telemetry';
import { haversineMeters, latLonToLocal, localToLatLon } from './geo';
import { buildTrackFromLatLonPoints } from './tracks';

export type ShortcutKeepSide = 'auto' | 'b_to_a' | 'a_to_b';

export interface TrackProjectionPoint {
  lat: number;
  lon: number;
  posDistM: number;
  distToTrackM: number;
  totalLengthM: number;
}

export interface ShortcutLoopPreview {
  loopCoords: Array<[number, number]>;
  keptTrackCoords: Array<[number, number]>;
  skippedCoords: Array<[number, number]>;
  bridgeCoords: Array<[number, number]>;
  loopLengthMeters: number;
  resolvedSide: 'b_to_a' | 'a_to_b';
}

function polylineLengthMeters(coords: Array<[number, number]>, closed: boolean): number {
  if (coords.length < 2) return 0;
  let total = 0;
  const count = closed ? coords.length : coords.length - 1;
  for (let i = 0; i < count; i++) {
    const [lat1, lon1] = coords[i];
    const [lat2, lon2] = coords[(i + 1) % coords.length];
    total += haversineMeters(lat1, lon1, lat2, lon2);
  }
  return total;
}

export function measurePathMeters(
  points: Array<{ lat: number; lon: number }>,
  closed: boolean,
): number {
  return polylineLengthMeters(
    points.map((p) => [p.lat, p.lon]),
    closed,
  );
}

/** Project any map coordinate onto the nearest point along a closed centerline loop. */
export function projectPointOntoClosedTrack(
  lat: number,
  lon: number,
  centerline: TrackWaypoint[],
): TrackProjectionPoint | null {
  if (centerline.length < 3) return null;
  const originLat = centerline[0].lat;
  const originLon = centerline[0].lon;
  const pts = centerline.map((w) => latLonToLocal(w.lat, w.lon, originLat, originLon));
  const tap = latLonToLocal(lat, lon, originLat, originLon);

  const n = pts.length;
  const cumDist: number[] = [0];
  let totalLengthM = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    totalLengthM += Math.hypot(b.x - a.x, b.y - a.y);
    cumDist.push(totalLengthM);
  }

  let bestDistSq = Infinity;
  let bestPosDistM = 0;
  let bestX = pts[0].x;
  let bestY = pts[0].y;

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLenSq = dx * dx + dy * dy;
    const u =
      segLenSq > 1e-6
        ? Math.max(0, Math.min(1, ((tap.x - a.x) * dx + (tap.y - a.y) * dy) / segLenSq))
        : 0;
    const px = a.x + u * dx;
    const py = a.y + u * dy;
    const dSq = (tap.x - px) ** 2 + (tap.y - py) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = px;
      bestY = py;
      bestPosDistM = (cumDist[i] + u * Math.sqrt(segLenSq)) % Math.max(1, totalLengthM);
    }
  }

  const ll = localToLatLon(bestX, bestY, originLat, originLon);
  return {
    lat: ll.lat,
    lon: ll.lon,
    posDistM: bestPosDistM,
    distToTrackM: Math.sqrt(bestDistSq),
    totalLengthM,
  };
}

function collectArcCoordsBetween(
  centerline: TrackWaypoint[],
  cumDist: number[],
  totalLengthM: number,
  startPosDistM: number,
  endPosDistM: number,
): { coords: Array<[number, number]>; arcLengthM: number } {
  const arcLengthM = (endPosDistM - startPosDistM + totalLengthM) % totalLengthM;
  const inside = centerline
    .map((pt, idx) => ({
      lat: pt.lat,
      lon: pt.lon,
      delta: (cumDist[idx] - startPosDistM + totalLengthM) % totalLengthM,
    }))
    .filter((item) => item.delta > 1 && item.delta < arcLengthM - 1)
    .sort((a, b) => a.delta - b.delta)
    .map<[number, number]>((item) => [item.lat, item.lon]);

  return { coords: inside, arcLengthM };
}

/** Build a live preview of cutting a section of a closed circuit via Exit -> bridge -> Rejoin. */
export function buildShortcutPreview(params: {
  centerline: TrackWaypoint[];
  exit: TrackProjectionPoint;
  rejoin: TrackProjectionPoint;
  bridgePoints: Array<{ lat: number; lon: number }>;
  keepSide?: ShortcutKeepSide;
}): ShortcutLoopPreview | null {
  const { centerline, exit, rejoin, bridgePoints, keepSide = 'auto' } = params;
  if (centerline.length < 3 || exit.totalLengthM <= 10) return null;

  const totalLengthM = exit.totalLengthM;
  const originLat = centerline[0].lat;
  const originLon = centerline[0].lon;
  const pts = centerline.map((w) => latLonToLocal(w.lat, w.lon, originLat, originLon));
  const cumDist: number[] = [0];
  let accum = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    accum += Math.hypot(b.x - a.x, b.y - a.y);
    cumDist.push(accum);
  }

  const fwd = collectArcCoordsBetween(
    centerline,
    cumDist,
    totalLengthM,
    exit.posDistM,
    rejoin.posDistM,
  );
  const bwd = collectArcCoordsBetween(
    centerline,
    cumDist,
    totalLengthM,
    rejoin.posDistM,
    exit.posDistM,
  );

  // Default keeps the longer remaining arc (bypassing the shorter cut loop unless swapped)
  const resolvedSide: 'b_to_a' | 'a_to_b' =
    keepSide === 'auto'
      ? bwd.arcLengthM >= fwd.arcLengthM
        ? 'b_to_a'
        : 'a_to_b'
      : keepSide;

  const exitCoord: [number, number] = [exit.lat, exit.lon];
  const rejoinCoord: [number, number] = [rejoin.lat, rejoin.lon];
  const rawBridge: Array<[number, number]> = bridgePoints.map((p) => [p.lat, p.lon]);

  let keptTrackCoords: Array<[number, number]>;
  let skippedCoords: Array<[number, number]>;
  let bridgeCoords: Array<[number, number]>;

  if (resolvedSide === 'b_to_a') {
    keptTrackCoords = [rejoinCoord, ...bwd.coords, exitCoord];
    skippedCoords = [exitCoord, ...fwd.coords, rejoinCoord];
    bridgeCoords = [exitCoord, ...rawBridge, rejoinCoord];
  } else {
    keptTrackCoords = [exitCoord, ...fwd.coords, rejoinCoord];
    skippedCoords = [rejoinCoord, ...bwd.coords, exitCoord];
    bridgeCoords = [rejoinCoord, ...rawBridge.slice().reverse(), exitCoord];
  }

  // Combined closed loop preserves forward riding direction cleanly without duplicate seam points
  const loopCoords = [...keptTrackCoords, ...bridgeCoords.slice(1, -1)];
  const loopLengthMeters = Math.round(polylineLengthMeters(loopCoords, true));

  return {
    loopCoords,
    keptTrackCoords,
    skippedCoords,
    bridgeCoords,
    loopLengthMeters,
    resolvedSide,
  };
}

/** Rotate a closed coordinate loop so index 0 aligns close to a preferred Start/Finish anchor. */
function rotateCoordsNearAnchor(
  coords: Array<[number, number]>,
  anchorLat: number,
  anchorLon: number,
  maxAnchorDistM = 45,
): { coords: Array<[number, number]>; anchored: boolean } {
  if (coords.length < 3) return { coords, anchored: false };
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < coords.length; i++) {
    const d = haversineMeters(coords[i][0], coords[i][1], anchorLat, anchorLon);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  if (bestDist > maxAnchorDistM) {
    return { coords, anchored: false };
  }
  return {
    coords: [...coords.slice(bestIdx), ...coords.slice(0, bestIdx)],
    anchored: true,
  };
}

/** Create a standalone custom TrackDefinition from a shortcut preview on an existing track. */
export function buildShortcutTrackDefinition(params: {
  sourceTrack: TrackDefinition;
  preview: ShortcutLoopPreview;
  customName: string;
  gateWidthMeters: number;
}): TrackDefinition {
  const { sourceTrack, preview, customName, gateWidthMeters } = params;
  const existingSf = sourceTrack.gates.find((g) => g.type === 'start_finish');
  const rotated = existingSf
    ? rotateCoordsNearAnchor(preview.loopCoords, existingSf.lat, existingSf.lon)
    : { coords: preview.loopCoords, anchored: false };

  const cleanName = customName.trim() || `${sourceTrack.name} (Short Layout)`;
  const baseSlug = sourceTrack.id.replace(/^custom_/, '').replace(/_layout_.*/, '');
  const id = `custom_${baseSlug}_layout_${Date.now().toString(36)}`;
  const lenKm = (preview.loopLengthMeters / 1000).toFixed(2);
  const category: TrackCategory =
    sourceTrack.category && sourceTrack.category !== 'custom'
      ? sourceTrack.category
      : preview.loopLengthMeters <= 1500
        ? 'karting'
        : 'circuit';

  return buildTrackFromLatLonPoints({
    id,
    name: cleanName,
    location: `Custom Layout (${sourceTrack.name}) • ${lenKm} km`,
    mode: 'circuit',
    category,
    coords: rotated.coords,
    gateWidthMeters,
    isCustom: true,
    preserveStartOrder: rotated.anchored,
  });
}

/** Create a standalone custom TrackDefinition from manually tapped map coordinates. */
export function buildDrawnTrackDefinition(params: {
  coords: Array<[number, number]>;
  mode: 'circuit' | 'point_to_point';
  customName: string;
  gateWidthMeters: number;
  regionLabel?: string;
}): TrackDefinition {
  const { coords, mode, customName, gateWidthMeters, regionLabel } = params;
  const lenM = Math.round(polylineLengthMeters(coords, mode === 'circuit'));
  const cleanName =
    customName.trim() ||
    (mode === 'circuit' ? 'Custom Circuit Layout' : 'Custom Point-to-Point Route');
  const category: TrackCategory =
    mode === 'point_to_point' ? 'hillclimb' : lenM <= 1500 ? 'karting' : 'custom';

  return buildTrackFromLatLonPoints({
    id: `custom_drawn_${Date.now().toString(36)}`,
    name: cleanName,
    location: `${regionLabel || 'Custom Map Layout'} • ${(lenM / 1000).toFixed(2)} km`,
    mode,
    category,
    coords,
    gateWidthMeters,
    isCustom: true,
    preserveStartOrder: true,
  });
}

function downsampleSpacedCoords(
  samples: Array<{ lat: number; lon: number }>,
  minSpacingMeters = 12,
): Array<[number, number]> {
  const spaced: Array<[number, number]> = [];
  for (const s of samples) {
    if (spaced.length === 0) {
      spaced.push([s.lat, s.lon]);
      continue;
    }
    const prev = spaced[spaced.length - 1];
    if (haversineMeters(prev[0], prev[1], s.lat, s.lon) >= minSpacingMeters) {
      spaced.push([s.lat, s.lon]);
    }
  }
  return spaced;
}

function buildTrackFromRecordedGeoPoints(params: {
  sourceTrack: TrackDefinition;
  points: Array<{ lat: number; lon: number }>;
  idPrefix: string;
  defaultName: string;
  locationPrefix: string;
  gateWidthMeters: number;
  customName?: string;
}): TrackDefinition | null {
  const {
    sourceTrack,
    points,
    idPrefix,
    defaultName,
    locationPrefix,
    gateWidthMeters,
    customName,
  } = params;
  if (!points || points.length < 4) return null;

  const spacedCoords = downsampleSpacedCoords(points, 12);
  if (spacedCoords.length < 3) return null;

  const first = spacedCoords[0];
  const last = spacedCoords[spacedCoords.length - 1];
  const endGapM = haversineMeters(first[0], first[1], last[0], last[1]);
  const inferredMode: 'circuit' | 'point_to_point' =
    endGapM <= 85 || sourceTrack.mode === 'circuit' ? 'circuit' : 'point_to_point';

  const lenM = Math.round(polylineLengthMeters(spacedCoords, inferredMode === 'circuit'));
  const cleanName = customName?.trim() || defaultName;
  const baseSlug = sourceTrack.id.replace(/^custom_/, '').replace(/_layout_.*/, '');

  return buildTrackFromLatLonPoints({
    id: `custom_${baseSlug}_${idPrefix}_${Date.now().toString(36)}`,
    name: cleanName,
    location: `${locationPrefix} • ${(lenM / 1000).toFixed(2)} km`,
    mode: inferredMode,
    category:
      inferredMode === 'point_to_point' ? 'hillclimb' : lenM <= 1500 ? 'karting' : 'circuit',
    coords: spacedCoords,
    gateWidthMeters,
    isCustom: true,
    preserveStartOrder: true,
  });
}

/** Convert a completed recorded/simulated lap trace into a reusable custom track layout. */
export function buildTrackFromLapRecord(params: {
  sourceTrack: TrackDefinition;
  lap: LapRecord;
  customName?: string;
  gateWidthMeters: number;
}): TrackDefinition | null {
  const { sourceTrack, lap, customName, gateWidthMeters } = params;
  return buildTrackFromRecordedGeoPoints({
    sourceTrack,
    points: lap.samples ?? [],
    idPrefix: 'lap',
    defaultName: `${sourceTrack.name} (L${lap.lapNumber} Layout)`,
    locationPrefix: `From Lap ${lap.lapNumber}`,
    gateWidthMeters,
    customName,
  });
}

/** Convert live ridden GPS trail points (e.g., on Open Track at an unlisted venue) into a saved track layout. */
export function buildTrackFromBreadcrumbTrail(params: {
  sourceTrack: TrackDefinition;
  trail: Array<{ lat: number; lon: number }>;
  customName?: string;
  gateWidthMeters: number;
}): TrackDefinition | null {
  const { sourceTrack, trail, customName, gateWidthMeters } = params;
  const fallbackName =
    sourceTrack.id === 'custom-open-road'
      ? 'Recorded Track Layout'
      : `${sourceTrack.name} (Mapped)`;
  return buildTrackFromRecordedGeoPoints({
    sourceTrack,
    points: trail,
    idPrefix: 'mapped',
    defaultName: fallbackName,
    locationPrefix: 'Mapped From Live GPS',
    gateWidthMeters,
    customName,
  });
}
