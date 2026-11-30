import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildEsriSatelliteUrl, computeSatelliteViewport } from '../mapTiles';
import {
  classifyTrackSuitability,
  findNearbyTracks,
  rankLocalTracksNear,
} from '../trackDiscovery';
import { BUILTIN_TRACKS } from '../tracks';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('satellite map tile viewport', () => {
  it('computes Web Mercator viewport and Esri satellite tile grid for real tracks', () => {
    const aruani = BUILTIN_TRACKS.find((t) => t.id === 'aruani-grid')!;
    const vp = computeSatelliteViewport(aruani.centerline, 440, 340, 28);
    expect(vp).not.toBeNull();
    expect(vp!.tileZoom).toBeGreaterThanOrEqual(15);
    expect(vp!.tileZoom).toBeLessThanOrEqual(18);
    expect(vp!.tiles.length).toBeGreaterThanOrEqual(2);

    const samplePx = vp!.toPx(aruani.originLat, aruani.originLon);
    expect(samplePx.px).toBeGreaterThan(20);
    expect(samplePx.px).toBeLessThan(420);
    expect(samplePx.py).toBeGreaterThan(20);
    expect(samplePx.py).toBeLessThan(320);

    const tile = vp!.tiles[0];
    expect(buildEsriSatelliteUrl(tile.z, tile.x, tile.y)).toMatch(
      /^https:\/\/server\.arcgisonline\.com\/ArcGIS\/rest\/services\/World_Imagery\/MapServer\/tile\/\d+\/\d+\/\d+$/,
    );
  });
});

describe('nearby racetrack discovery', () => {
  it('ranks verified tracks by distance and classifies 75 km/h suitability', () => {
    // Central Bengaluru coordinates
    const ranked = rankLocalTracksNear(12.9716, 77.5946);
    expect(ranked.length).toBeGreaterThanOrEqual(5);
    expect(['aruani-grid', 'meco-kartopia']).toContain(ranked[0].builtinTrackId);
    expect(ranked[0].distanceKm).toBeLessThan(25);
    expect(ranked[0].suitabilityLabel).toBe('Ideal (~75 km/h)');
    expect(classifyTrackSuitability('circuit', 3700)).toBe('Full Race Circuit');
  });

  it('merges live OSM discoveries, filters non-motor tracks, and deduplicates', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          osm_type: 'way',
          osm_id: 840370918,
          lat: '12.8780',
          lon: '77.7272',
          name: 'Red Riders Karting Track',
          display_name: 'Red Riders Karting Track, Kodathi, Bengaluru, Karnataka',
          type: 'raceway',
        },
        {
          osm_type: 'relation',
          osm_id: 1288463,
          lat: '12.2949',
          lon: '76.6697',
          name: 'Mysore Race Club Track',
          display_name: 'Mysore Race Club Track, Race Course, Mysuru',
          type: 'track',
        },
      ],
    });
    vi.stubGlobal('fetch', mockFetch);

    const res = await findNearbyTracks({
      lat: 12.9716,
      lon: 77.5946,
      radiusKm: 150,
    });

    expect(res.liveOsmUsed).toBe(true);
    expect(res.candidates.some((c) => c.name === 'Red Riders Karting Track')).toBe(true);
    expect(res.candidates.some((c) => c.name.includes('Mysore Race Club'))).toBe(false);
  });
});
