import { describe, expect, it } from 'vitest';
import { formatDelta, formatLapTime } from '../formatters';
import { detectGateCrossing, latLonToLocal } from '../geo';
import { LapTimerEngine } from '../lapTimer';
import { MotorcycleSimulator } from '../simulator';
import { BUILTIN_TRACKS } from '../tracks';

describe('geo gate crossing', () => {
  it('interpolates forward crossing time and rejects reverse direction', () => {
    const originLat = 10.9585;
    const originLon = 76.9852;
    const gate = {
      id: 'sf',
      label: 'S/F',
      type: 'start_finish' as const,
      lat: originLat,
      lon: originLon,
      bearingDeg: 0, // Moving due North
      widthMeters: 20,
    };

    const pSouth = { x: 0, y: -5 };
    const pNorth = { x: 0, y: 5 };

    const forward = detectGateCrossing(pSouth, 1000, pNorth, 1100, gate, originLat, originLon);
    expect(forward).not.toBeNull();
    expect(forward!.crossingTimeMs).toBeCloseTo(1050, 3);

    const reverse = detectGateCrossing(pNorth, 1000, pSouth, 1100, gate, originLat, originLon);
    expect(reverse).toBeNull();
  });

  it('converts lat/lon to local ENU meters around origin', () => {
    const pt = latLonToLocal(10.9585, 76.9852, 10.9585, 76.9852);
    expect(pt.x).toBe(0);
    expect(pt.y).toBe(0);
  });
});

describe('LapTimerEngine + MotorcycleSimulator', () => {
  it('completes multiple laps with sectors, predictive delta, and ghost position', () => {
    const track = BUILTIN_TRACKS[0]; // Kari Mini-Moto Club
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);

    // Simulate 200 seconds at 10 Hz (2000 steps) -> enough for 2+ complete laps on Aruani Grid
    let snapshot = engine.getSnapshot();
    let maxSpeedObserved = 0;
    let maxLeanObserved = 0;
    let sawNegativeOrPositiveDelta = false;
    let sawGhost = false;

    for (let i = 0; i < 2000; i++) {
      const sample = sim.step(100);
      expect(sample).not.toBeNull();
      if (!sample) continue;
      maxSpeedObserved = Math.max(maxSpeedObserved, sample.speedKmh);
      maxLeanObserved = Math.max(maxLeanObserved, Math.abs(sample.leanDeg));
      snapshot = engine.ingestSample(sample);

      if (snapshot.deltaMs !== null) {
        sawNegativeOrPositiveDelta = true;
      }
      if (snapshot.ghostPosition !== null) {
        sawGhost = true;
      }
    }

    expect(snapshot.laps.length).toBeGreaterThanOrEqual(2);
    expect(snapshot.bestLapMs).not.toBeNull();
    expect(snapshot.theoreticalBestMs).not.toBeNull();
    expect(snapshot.laps[0].sectorMs.length).toBe(3);
    expect(sawNegativeOrPositiveDelta).toBe(true);
    expect(sawGhost).toBe(true);
    // Project memory target: max riding speed ~75 km/h
    expect(maxSpeedObserved).toBeGreaterThan(68);
    expect(maxSpeedObserved).toBeLessThan(80);
    // Realistic cornering lean angle
    expect(maxLeanObserved).toBeGreaterThan(20);
    expect(maxLeanObserved).toBeLessThanOrEqual(47);
  });

  it('supports manual lap splitting on custom open track', () => {
    const customTrack = BUILTIN_TRACKS.find((t) => t.id === 'custom-open-road')!;
    const engine = new LapTimerEngine(customTrack);

    engine.triggerManualLap(10_000);
    expect(engine.getSnapshot(12_500).isArmed).toBe(true);
    expect(engine.getSnapshot(12_500).currentLapNumber).toBe(1);

    engine.triggerManualLap(25_400);
    const snap = engine.getSnapshot(25_400);
    expect(snap.laps.length).toBe(1);
    expect(snap.laps[0].lapTimeMs).toBe(15_400);
    expect(snap.currentLapNumber).toBe(2);
  });
});

describe('formatters', () => {
  it('formats lap times and signed deltas cleanly', () => {
    expect(formatLapTime(52340)).toBe('00:52.34');
    expect(formatLapTime(null)).toBe('--:--.--');
    expect(formatDelta(-420)).toBe('−0.42');
    expect(formatDelta(1280)).toBe('+1.28');
    expect(formatDelta(0)).toBe('±0.00');
  });
});
