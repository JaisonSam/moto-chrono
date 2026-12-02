import { describe, expect, it } from 'vitest';
import {
  buildDrawnTrackDefinition,
  buildShortcutPreview,
  buildShortcutTrackDefinition,
  buildTrackFromBreadcrumbTrail,
  buildTrackFromLapRecord,
  projectPointOntoClosedTrack,
} from '../customLayout';
import { haversineMeters } from '../geo';
import { LapTimerEngine } from '../lapTimer';
import { MotorcycleSimulator } from '../simulator';
import { BUILTIN_TRACKS } from '../tracks';

describe('Custom Track Layout Editing & Shortcuts', () => {
  it('shortcuts Aruani Grid across the hairpin (skipping 2nd straight), preserves S/F, and simulates clean 3-sector laps', () => {
    const aruani = BUILTIN_TRACKS.find((t) => t.id === 'aruani-grid')!;
    const exitPt = aruani.centerline[Math.floor(aruani.centerline.length * 0.22)];
    const rejoinPt = aruani.centerline[Math.floor(aruani.centerline.length * 0.56)];

    const exitProj = projectPointOntoClosedTrack(exitPt.lat, exitPt.lon, aruani.centerline)!;
    const rejoinProj = projectPointOntoClosedTrack(rejoinPt.lat, rejoinPt.lon, aruani.centerline)!;

    expect(exitProj).not.toBeNull();
    expect(rejoinProj).not.toBeNull();
    expect(exitProj.distToTrackM).toBeLessThan(1);

    const midBridge = {
      lat: (exitProj.lat + rejoinProj.lat) / 2,
      lon: (exitProj.lon + rejoinProj.lon) / 2,
    };

    const preview = buildShortcutPreview({
      centerline: aruani.centerline,
      exit: exitProj,
      rejoin: rejoinProj,
      bridgePoints: [midBridge],
      keepSide: 'auto',
    })!;

    expect(preview).not.toBeNull();
    expect(preview.loopLengthMeters).toBeGreaterThan(150);
    expect(preview.loopLengthMeters).toBeLessThan(aruani.lengthMeters - 80);

    const flipped = buildShortcutPreview({
      centerline: aruani.centerline,
      exit: exitProj,
      rejoin: rejoinProj,
      bridgePoints: [midBridge],
      keepSide: preview.resolvedSide === 'b_to_a' ? 'a_to_b' : 'b_to_a',
    })!;
    expect(flipped.resolvedSide).not.toBe(preview.resolvedSide);

    const customTrack = buildShortcutTrackDefinition({
      sourceTrack: aruani,
      preview,
      customName: 'Aruani Short Hairpin',
      gateWidthMeters: 22,
    });

    expect(customTrack.id).not.toBe(aruani.id);
    expect(customTrack.isCustom).toBe(true);
    expect(customTrack.mode).toBe('circuit');
    expect(customTrack.lengthMeters).toBeLessThan(aruani.lengthMeters);
    expect(customTrack.gates.map((g) => g.label)).toEqual(['S/F', 'S1', 'S2']);

    // Verify S/F stays anchored near Straight 1 on the kept loop
    const origSf = aruani.gates.find((g) => g.type === 'start_finish')!;
    const newSf = customTrack.gates.find((g) => g.type === 'start_finish')!;
    expect(haversineMeters(origSf.lat, origSf.lon, newSf.lat, newSf.lon)).toBeLessThan(45);

    // Simulator and LapTimer complete full 3-sector laps around the shortened custom layout
    const sim = new MotorcycleSimulator(customTrack);
    const engine = new LapTimerEngine(customTrack);
    let snap = engine.getSnapshot();
    for (let i = 0; i < 1200; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }
    expect(snap.laps.length).toBeGreaterThanOrEqual(1);
    expect(snap.laps[0].sectorMs.length).toBe(3);
  });

  it('builds closed circuit and point-to-point tracks from manually drawn coordinates', () => {
    const coords: Array<[number, number]> = [
      [12.9, 77.7],
      [12.902, 77.702],
      [12.903, 77.699],
      [12.901, 77.698],
    ];

    const circuit = buildDrawnTrackDefinition({
      coords,
      mode: 'circuit',
      customName: 'Club Loop',
      gateWidthMeters: 20,
    });
    expect(circuit.mode).toBe('circuit');
    expect(circuit.isCustom).toBe(true);
    expect(circuit.gates.map((g) => g.label)).toEqual(['S/F', 'S1', 'S2']);

    const sprint = buildDrawnTrackDefinition({
      coords: coords.slice(0, 3),
      mode: 'point_to_point',
      customName: 'Touge Sprint',
      gateWidthMeters: 24,
    });
    expect(sprint.mode).toBe('point_to_point');
    expect(sprint.gates.map((g) => g.label)).toEqual(['START', 'S1', 'S2', 'FIN']);
  });

  it('creates a reusable custom track layout from a completed LapRecord trace', () => {
    const aruani = BUILTIN_TRACKS.find((t) => t.id === 'aruani-grid')!;
    const sim = new MotorcycleSimulator(aruani);
    const engine = new LapTimerEngine(aruani);
    let snap = engine.getSnapshot();
    for (let i = 0; i < 1500; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
      if (snap.laps.length >= 1) break;
    }
    expect(snap.laps.length).toBeGreaterThanOrEqual(1);

    const fromLap = buildTrackFromLapRecord({
      sourceTrack: aruani,
      lap: snap.laps[0],
      customName: 'Aruani From Lap 1',
      gateWidthMeters: 22,
    })!;

    expect(fromLap).not.toBeNull();
    expect(fromLap.id).not.toBe(aruani.id);
    expect(fromLap.name).toBe('Aruani From Lap 1');
    expect(fromLap.isCustom).toBe(true);
    expect(fromLap.lengthMeters).toBeGreaterThan(300);
    expect(fromLap.gates.length).toBeGreaterThanOrEqual(3);
  });

  it('builds a closed 3-sector circuit from an unlisted Open Track GPS breadcrumb trail', () => {
    const openTrack = BUILTIN_TRACKS.find((t) => t.id === 'custom-open-road')!;
    // Simulate a 16-point closed loop (~500m) ridden at an unlisted venue like Velocity Karting
    const centerLat = 19.076;
    const centerLon = 72.877;
    const trail = Array.from({ length: 16 }, (_, i) => {
      const ang = (i / 16) * Math.PI * 2;
      return {
        lat: centerLat + Math.cos(ang) * 0.0008,
        lon: centerLon + Math.sin(ang) * 0.0008,
      };
    });

    const mapped = buildTrackFromBreadcrumbTrail({
      sourceTrack: openTrack,
      trail,
      customName: 'Velocity Gokart',
      gateWidthMeters: 22,
    })!;

    expect(mapped).not.toBeNull();
    expect(mapped.name).toBe('Velocity Gokart');
    expect(mapped.mode).toBe('circuit');
    expect(mapped.isCustom).toBe(true);
    expect(mapped.lengthMeters).toBeGreaterThan(400);
    expect(mapped.gates.map((g) => g.label)).toEqual(['S/F', 'S1', 'S2']);
  });
});
