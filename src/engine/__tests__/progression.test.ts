import { describe, expect, it } from 'vitest';
import { LapTimerEngine } from '../lapTimer';
import {
  buildDistanceComparison,
  computeRiderProgression,
  getTrackPersonalBestSummary,
} from '../progression';
import { MotorcycleSimulator } from '../simulator';
import { BUILTIN_TRACKS } from '../tracks';

describe('rider progression model', () => {
  it('computes pace trend, consistency score, sector opportunities, and distance comparison', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);

    let snap = engine.getSnapshot();
    for (let i = 0; i < 2400; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }

    expect(snap.laps.length).toBeGreaterThanOrEqual(3);
    const prog = snap.progression;

    expect(prog.lapEntries.length).toBe(snap.laps.length);
    expect(prog.sessionGainMs).not.toBeNull();
    expect(prog.sessionGainMs!).toBeLessThan(0); // Lap 2+ improves over Lap 1 baseline
    expect(prog.consistencyScore).not.toBeNull();
    expect(prog.consistencyScore!).toBeGreaterThan(0);
    expect(prog.consistencyScore!).toBeLessThanOrEqual(100);
    expect(prog.top3SpreadMs).not.toBeNull();
    expect(prog.sectors.length).toBe(3);

    const bestLap = snap.laps.find((l) => l.lapNumber === snap.bestLapNumber)!;
    const compareLap = snap.laps[0];
    const distPts = buildDistanceComparison(bestLap, compareLap, 10);
    expect(distPts.length).toBeGreaterThan(10);
    expect(distPts[distPts.length - 1].deltaMs).toBeGreaterThan(0); // L1 slower than best
  });

  it('detects improving vs fading pace trends explicitly', () => {
    const makeFakeLap = (lapNumber: number, lapTimeMs: number, s1: number, s2: number) => ({
      lapNumber,
      lapTimeMs,
      startTimeMs: 0,
      endTimeMs: lapTimeMs,
      valid: true,
      isOutlap: false,
      sectorMs: [s1, s2],
      maxSpeedKmh: 72 + lapNumber,
      avgSpeedKmh: 50,
      maxLeanLeftDeg: 38 + lapNumber,
      maxLeanRightDeg: 36 + lapNumber,
      maxBrakeG: 0.7,
      maxAccelG: 0.5,
      samples: [],
    });

    const improving = computeRiderProgression(
      [
        makeFakeLap(1, 55000, 27000, 28000),
        makeFakeLap(2, 53500, 26200, 27300),
        makeFakeLap(3, 52000, 25500, 26500),
      ],
      52000,
      52000,
      2,
    );
    expect(improving.paceTrend).toBe('improving');
    expect(improving.sessionGainMs).toBe(-3000);
    expect(improving.leanProgressionDeg).toBe(2);

    const fading = computeRiderProgression(
      [
        makeFakeLap(1, 52000, 25500, 26500),
        makeFakeLap(2, 53500, 26300, 27200),
        makeFakeLap(3, 55000, 27000, 28000),
      ],
      52000,
      52000,
      2,
    );
    expect(fading.paceTrend).toBe('fading');
  });

  it('tracks all-time track personal best across saved sessions', () => {
    const pbSummary = getTrackPersonalBestSummary('kari-mini-moto', 51400, [
      {
        id: 'old-1',
        createdAtIso: '2026-11-29T10:00:00Z',
        trackId: 'kari-mini-moto',
        trackName: 'Kari Mini-Moto Club',
        source: 'sim',
        bestLapMs: 52100,
        lapCount: 3,
        maxSpeedKmh: 74,
        maxLeanDeg: 40,
        laps: [],
      },
    ]);

    expect(pbSummary.isNewSessionPb).toBe(true);
    expect(pbSummary.trackPbMs).toBe(51400);
    expect(pbSummary.deltaToPreviousPbMs).toBe(-700);
  });
});
