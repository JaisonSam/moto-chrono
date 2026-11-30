import type {
  DiscoveredTrackCandidate,
  TrackCategory,
  TrackDefinition,
} from '../types/telemetry';
import { haversineMeters } from './geo';
import { BUILTIN_TRACKS, buildTrackFromLatLonPoints } from './tracks';

const CUSTOM_TRACKS_STORAGE_KEY = 'moto_chrono_custom_tracks_v1';

interface NominatimItem {
  osm_type?: 'node' | 'way' | 'relation';
  osm_id?: number;
  lat: string;
  lon: string;
  name?: string;
  display_name?: string;
  class?: string;
  type?: string;
}

interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

export function classifyTrackSuitability(
  category: TrackCategory,
  lengthMeters?: number,
): string {
  if (category === 'hillclimb') return 'Hillclimb / Road';
  if (category === 'karting' || (lengthMeters && lengthMeters > 0 && lengthMeters <= 1500)) {
    return 'Ideal (~75 km/h)';
  }
  if (lengthMeters && lengthMeters <= 2400) {
    return 'Technical Circuit';
  }
  if (lengthMeters && lengthMeters > 2400) {
    return 'Full Race Circuit';
  }
  return 'Kart / Motor Track';
}

export function loadSavedCustomTracks(): TrackDefinition[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TRACKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TrackDefinition[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function persistCustomTrack(track: TrackDefinition): TrackDefinition[] {
  const existing = loadSavedCustomTracks().filter((t) => t.id !== track.id);
  const next = [track, ...existing].slice(0, 20);
  try {
    localStorage.setItem(CUSTOM_TRACKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function deleteCustomTrackFromStorage(trackId: string): TrackDefinition[] {
  const next = loadSavedCustomTracks().filter((t) => t.id !== trackId);
  try {
    localStorage.setItem(CUSTOM_TRACKS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
  return next;
}

export function rankLocalTracksNear(
  lat: number,
  lon: number,
  extraTracks: TrackDefinition[] = [],
): DiscoveredTrackCandidate[] {
  const combined = [...BUILTIN_TRACKS, ...extraTracks].filter(
    (t) => t.id !== 'custom-open-road' && t.centerline.length >= 2,
  );

  return combined
    .map((track) => {
      const distKm =
        haversineMeters(lat, lon, track.originLat, track.originLon) / 1000;
      const category: TrackCategory =
        track.category ??
        (track.mode === 'point_to_point'
          ? 'hillclimb'
          : track.lengthMeters <= 1500
            ? 'karting'
            : 'circuit');

      return {
        id: track.id,
        name: track.name,
        region: track.location,
        lat: track.originLat,
        lon: track.originLon,
        distanceKm: distKm,
        lengthMeters: track.lengthMeters,
        category,
        suitabilityLabel: classifyTrackSuitability(category, track.lengthMeters),
        builtinTrackId: track.id,
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export async function geocodeLocationQuery(
  query: string,
): Promise<{ lat: number; lon: number; label: string } | null> {
  const trimmed = query.trim();
  if (!trimmed) return null;

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', trimmed);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '1');

  const resp = await fetch(url.toString(), {
    headers: { Accept: 'application/json' },
  });
  if (!resp.ok) return null;
  const items = (await resp.json()) as NominatimItem[];
  if (!Array.isArray(items) || items.length === 0) return null;
  const first = items[0];
  return {
    lat: Number(first.lat),
    lon: Number(first.lon),
    label: first.display_name?.split(',').slice(0, 2).join(', ') || trimmed,
  };
}

function isNonMotorTrack(item: NominatimItem): boolean {
  const text = `${item.name ?? ''} ${item.display_name ?? ''}`.toLowerCase();
  return /horse|turf\s?club|race\s?course|athletics|running|cricket|football|cycling|velodrome|golf/.test(
    text,
  );
}

export async function findNearbyTracks(params: {
  lat: number;
  lon: number;
  radiusKm?: number;
  extraTracks?: TrackDefinition[];
}): Promise<{
  candidates: DiscoveredTrackCandidate[];
  liveOsmUsed: boolean;
  warning?: string;
}> {
  const { lat, lon, radiusKm = 150, extraTracks = [] } = params;
  const localRanked = rankLocalTracksNear(lat, lon, extraTracks);
  const withinLocal = localRanked.filter((t) => t.distanceKm <= Math.max(radiusKm, 400));
  const baseCandidates = withinLocal.length > 0 ? withinLocal : localRanked.slice(0, 4);

  const dLat = radiusKm / 111;
  const dLon = radiusKm / Math.max(25, 111 * Math.cos((lat * Math.PI) / 180));
  const viewbox = `${(lon - dLon).toFixed(4)},${(lat + dLat).toFixed(4)},${(lon + dLon).toFixed(4)},${(lat - dLat).toFixed(4)}`;

  try {
    const queries = ['karting', 'raceway'];
    const responses = await Promise.all(
      queries.map(async (q) => {
        const url = new URL('https://nominatim.openstreetmap.org/search');
        url.searchParams.set('q', q);
        url.searchParams.set('format', 'jsonv2');
        url.searchParams.set('viewbox', viewbox);
        url.searchParams.set('bounded', '1');
        url.searchParams.set('limit', '12');

        const res = await fetch(url.toString(), {
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`OSM search HTTP ${res.status}`);
        return (await res.json()) as NominatimItem[];
      }),
    );

    const merged = [...baseCandidates];
    const seenOsm = new Set<string>();

    for (const item of responses.flat()) {
      if (isNonMotorTrack(item)) continue;
      const itemLat = Number(item.lat);
      const itemLon = Number(item.lon);
      if (!Number.isFinite(itemLat) || !Number.isFinite(itemLon)) continue;

      const osmKey = `${item.osm_type ?? 'node'}_${item.osm_id ?? `${itemLat}_${itemLon}`}`;
      if (seenOsm.has(osmKey)) continue;
      seenOsm.add(osmKey);

      const distM = haversineMeters(lat, lon, itemLat, itemLon);
      const distKm = distM / 1000;
      if (distKm > radiusKm) continue;

      // Deduplicate against already listed tracks within 500 m
      const duplicate = merged.some(
        (existing) => haversineMeters(existing.lat, existing.lon, itemLat, itemLon) < 500,
      );
      if (duplicate) continue;

      const shortName =
        item.name?.trim() ||
        item.display_name?.split(',')[0]?.trim() ||
        'Motorsport Track';
      const region =
        item.display_name?.split(',').slice(1, 3).join(', ').trim() ||
        'OpenStreetMap';
      const looksLikeKart = /kart/i.test(`${shortName} ${item.type ?? ''}`);
      const category: TrackCategory = looksLikeKart ? 'karting' : 'circuit';

      merged.push({
        id: `osm_${osmKey}`,
        name: shortName,
        region,
        lat: itemLat,
        lon: itemLon,
        distanceKm: distKm,
        category,
        suitabilityLabel: classifyTrackSuitability(category),
        osmType: item.osm_type,
        osmId: item.osm_id,
      });
    }

    merged.sort((a, b) => a.distanceKm - b.distanceKm);
    return { candidates: merged, liveOsmUsed: true };
  } catch (err) {
    return {
      candidates: baseCandidates,
      liveOsmUsed: false,
      warning:
        err instanceof Error
          ? `Showing built-in circuits (live OSM search unavailable: ${err.message})`
          : 'Showing built-in circuits (live OSM search unavailable)',
    };
  }
}

function extractLongestRacewayCoords(elements: OsmElement[]): Array<[number, number]> | null {
  const nodes = new Map<number, [number, number]>();
  for (const el of elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodes.set(el.id, [el.lat, el.lon]);
    }
  }

  const ways = elements.filter(
    (el) =>
      el.type === 'way' &&
      Array.isArray(el.nodes) &&
      (el.tags?.highway === 'raceway' || el.tags?.leisure === 'track'),
  );

  const candidateWays = ways.length > 0 ? ways : elements.filter((el) => el.type === 'way' && Array.isArray(el.nodes));

  let bestCoords: Array<[number, number]> | null = null;
  let bestLength = 0;

  for (const w of candidateWays) {
    const pts = (w.nodes ?? [])
      .map((nid) => nodes.get(nid))
      .filter((p): p is [number, number] => Boolean(p));
    if (pts.length < 3) continue;

    let len = 0;
    for (let i = 1; i < pts.length; i++) {
      len += haversineMeters(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
    }
    if (len > bestLength) {
      bestLength = len;
      bestCoords = pts;
    }
  }

  return bestCoords;
}

export async function fetchTrackDefinitionFromCandidate(
  candidate: DiscoveredTrackCandidate,
  gateWidthMeters = 22,
): Promise<TrackDefinition> {
  // 1. Check tiny local bbox around candidate for actual highway=raceway geometry
  const padLat = 0.005;
  const padLon = 0.005;
  const bbox = `${(candidate.lon - padLon).toFixed(5)},${(candidate.lat - padLat).toFixed(5)},${(candidate.lon + padLon).toFixed(5)},${(candidate.lat + padLat).toFixed(5)}`;

  let coords: Array<[number, number]> | null = null;

  try {
    const resp = await fetch(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`, {
      headers: { Accept: 'application/json' },
    });
    if (resp.ok) {
      const json = (await resp.json()) as { elements?: OsmElement[] };
      if (Array.isArray(json.elements)) {
        coords = extractLongestRacewayCoords(json.elements);
      }
    }
  } catch {
    // Fall back to direct way lookup
  }

  // 2. Fallback to direct way geometry
  if (!coords && candidate.osmType === 'way' && candidate.osmId) {
    try {
      const resp = await fetch(
        `https://api.openstreetmap.org/api/0.6/way/${candidate.osmId}/full.json`,
        { headers: { Accept: 'application/json' } },
      );
      if (resp.ok) {
        const json = (await resp.json()) as { elements?: OsmElement[] };
        if (Array.isArray(json.elements)) {
          coords = extractLongestRacewayCoords(json.elements);
        }
      }
    } catch {
      // Fall back to point gate
    }
  }

  if (coords && coords.length >= 4) {
    const first = coords[0];
    const last = coords[coords.length - 1];
    const isClosed =
      (first[0] === last[0] && first[1] === last[1]) ||
      haversineMeters(first[0], first[1], last[0], last[1]) < 45;

    const cleanCoords =
      isClosed && first[0] === last[0] && first[1] === last[1]
        ? coords.slice(0, -1)
        : coords;

    return buildTrackFromLatLonPoints({
      id: candidate.id,
      name: candidate.name,
      location: `${candidate.region} • Discovered via OSM`,
      mode: isClosed ? 'circuit' : 'point_to_point',
      category: candidate.category,
      coords: cleanCoords,
      gateWidthMeters,
      isCustom: true,
    });
  }

  // Fallback if venue only has a point node in OSM (no tarmac polygon mapped yet)
  return {
    id: candidate.id,
    name: candidate.name,
    location: `${candidate.region} • Tap Drop S/F on track`,
    mode: 'circuit',
    category: candidate.category,
    lengthMeters: 0,
    originLat: candidate.lat,
    originLon: candidate.lon,
    centerline: [],
    gates: [
      {
        id: 'sf',
        label: 'S/F',
        type: 'start_finish',
        lat: candidate.lat,
        lon: candidate.lon,
        bearingDeg: 0,
        widthMeters: gateWidthMeters,
      },
    ],
    isCustom: true,
  };
}
