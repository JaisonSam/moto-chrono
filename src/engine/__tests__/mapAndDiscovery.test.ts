import { afterEach, describe, expect, it, vi } from 'vitest';
import { leanToColor, speedToColor } from '../../components/TrackMapCanvas';
import {
  applyGatePlacementToTrack,
  removeTrackGate,
  rotateTrackGate,
} from '../gatePlacement';
import { LapTimerEngine } from '../lapTimer';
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

  it('supports Follow-Bike high-magnification overzoom up to ~19.5 while keeping Esri tileZoom <= 18', () => {
    const vp = computeSatelliteViewport([], 420, 320, 28, {
      centerLat: 19.08,
      centerLon: 72.88,
      zoom: 19.5,
    });
    expect(vp).not.toBeNull();
    expect(vp!.idealZoom).toBeCloseTo(19.5, 2);
    expect(vp!.tileZoom).toBe(18);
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

describe('map inverse projection & separate start/finish placement', () => {
  it('round-trips screen pixel coordinates back to lat/lon accurately', () => {
    const aruani = BUILTIN_TRACKS.find((t) => t.id === 'aruani-grid')!;
    const vp = computeSatelliteViewport(aruani.centerline, 440, 340, 28)!;
    const pt = vp.toPx(aruani.originLat, aruani.originLon);
    const roundTrip = vp.toLatLon(pt.px, pt.py);
    expect(roundTrip.lat).toBeCloseTo(aruani.originLat, 6);
    expect(roundTrip.lon).toBeCloseTo(aruani.originLon, 6);
  });

  it('places separate Start and Finish gates, updates bearing, and times a sprint run', () => {
    const openRoad = BUILTIN_TRACKS.find((t) => t.id === 'custom-open-road')!;
    // Place START at (12.9000, 77.7000) and FINISH ~500m North at (12.9045, 77.7000)
    const step1 = applyGatePlacementToTrack({
      track: openRoad,
      kind: 'start',
      lat: 12.9,
      lon: 77.7,
      gateWidthMeters: 24,
    });
    expect(step1.updatedTrack.gates.length).toBe(1);
    expect(step1.updatedTrack.mode).toBe('circuit');

    const step2 = applyGatePlacementToTrack({
      track: step1.updatedTrack,
      kind: 'finish',
      lat: 12.9045,
      lon: 77.7,
      gateWidthMeters: 24,
    });
    expect(step2.updatedTrack.mode).toBe('point_to_point');
    expect(step2.updatedTrack.gates.map((g) => g.label)).toEqual(['START', 'FIN']);
    // Bearing due North ~0 deg
    expect(step2.updatedTrack.gates[0].bearingDeg).toBeCloseTo(0, 0);
    expect(step2.updatedTrack.gates[1].bearingDeg).toBeCloseTo(0, 0);

    // Feed GPS samples riding North across START then across FIN
    const engine = new LapTimerEngine(step2.updatedTrack);
    const baseSample = {
      speedKmh: 65,
      bearingDeg: 0,
      leanDeg: 0,
      latG: 0,
      longG: 0,
      elevationM: 900,
      accuracyM: 1,
      satellites: 12,
      gnssHz: 10,
      imuHz: 1000,
    };

    engine.ingestSample({ ...baseSample, timestampMs: 1000, lat: 12.8995, lon: 77.7 });
    const afterStart = engine.ingestSample({
      ...baseSample,
      timestampMs: 7000,
      lat: 12.9005,
      lon: 77.7,
    });
    expect(afterStart.isArmed).toBe(true);
    expect(afterStart.currentLapNumber).toBe(1);

    engine.ingestSample({ ...baseSample, timestampMs: 28000, lat: 12.904, lon: 77.7 });
    const afterFinish = engine.ingestSample({
      ...baseSample,
      timestampMs: 34000,
      lat: 12.905,
      lon: 77.7,
    });
    expect(afterFinish.isArmed).toBe(false);
    expect(afterFinish.laps.length).toBe(1);
    expect(afterFinish.laps[0].lapTimeMs).toBeGreaterThan(20000);

    // Rotate & remove Finish -> cleanly reverts to circuit S/F
    const rotated = rotateTrackGate(step2.updatedTrack, 'fin', 15);
    expect(rotated.gates[1].bearingDeg).toBeCloseTo(15, 0);
    const reverted = removeTrackGate(rotated, 'fin');
    expect(reverted.mode).toBe('circuit');
    expect(reverted.gates.map((g) => g.label)).toEqual(['S/F']);
  });
});

describe('telemetry heatmap palette', () => {
  function parseRgb(str: string): [number, number, number] {
    const match = str.match(/^rgb\((\d+),(\d+),(\d+)\)$/);
    expect(match).not.toBeNull();
    return [Number(match![1]), Number(match![2]), Number(match![3])];
  }

  it('uses vivid non-red, non-grey, non-white tones across speed and lean ranges', () => {
    const samples = [
      ...[20, 32, 45, 58, 70, 80, 120].map((v) => speedToColor(v, 20, 120)),
      ...[0, 10, 22, 35, 45, -40].map((deg) => leanToColor(deg)),
    ];

    for (const color of samples) {
      const [r, g, b] = parseRgb(color);
      // Exclude greyscale / white (where channels are nearly equal)
      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      expect(spread).toBeGreaterThanOrEqual(80);
      // Exclude racing red (dominant red with suppressed green & blue)
      const isRedTone = r > 180 && g < 110 && b < 110;
      expect(isRedTone).toBe(false);
    }
  });
});
