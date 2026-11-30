import { describe, expect, it } from 'vitest';
import { compareCorners, detectCornersFromLap } from '../corners';
import { LapTimerEngine } from '../lapTimer';
import { buildStintProgression } from '../progression';
import { MotorcycleSimulator } from '../simulator';
import { BUILTIN_TRACKS } from '../tracks';

describe('corner auto-detection and comparison', () => {
  it('detects left/right corners and compares apex speed and corner delta', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);

    let snap = engine.getSnapshot();
    for (let i = 0; i < 2000; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }

    expect(snap.laps.length).toBeGreaterThanOrEqual(2);
    const refLap = snap.laps.find((l) => l.lapNumber === snap.bestLapNumber)!;
    const cmpLap = snap.laps[0];

    const corners = detectCornersFromLap(refLap);
    expect(corners.length).toBeGreaterThanOrEqual(3);
    expect(corners[0].label).toBe('T1');
    expect(corners.some((c) => c.direction === 'L')).toBe(true);
    expect(corners.some((c) => c.direction === 'R')).toBe(true);

    const rows = compareCorners(refLap, cmpLap);
    expect(rows.length).toBe(corners.length);
    const totalCornerDelta = rows.reduce((sum, r) => sum + r.timeDeltaMs, 0);
    expect(totalCornerDelta).toBeGreaterThan(0); // L1 slower through corners than best lap
  });

  it('falls back to trajectory curvature when leanDeg is zero (GPS-only lap)', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);

    let snap = engine.getSnapshot();
    for (let i = 0; i < 1100; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample({ ...s, leanDeg: 0 });
    }

    expect(snap.laps.length).toBeGreaterThanOrEqual(1);
    const gpsOnlyCorners = detectCornersFromLap(snap.laps[0]);
    expect(gpsOnlyCorners.length).toBeGreaterThanOrEqual(2);
  });
});

describe('lap validity, Track PB Lap-1 delta, and stint progression', () => {
  it('excludes invalid or outlap laps from best lap and consistency stats', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);

    let snap = engine.getSnapshot();
    for (let i = 0; i < 2800; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }

    const initialBestNum = snap.bestLapNumber!;
    const initialCount = snap.laps.length;
    expect(initialCount).toBeGreaterThanOrEqual(3);

    // Mark the fastest lap invalid -> bestLapNumber must change to another valid lap
    engine.toggleLapValid(initialBestNum);
    snap = engine.getSnapshot();
    expect(snap.laps.length).toBe(initialCount);
    expect(snap.progression.validLapCount).toBe(initialCount - 1);
    expect(snap.bestLapNumber).not.toBe(initialBestNum);

    // Re-validate and mark Lap 1 as outlap
    engine.toggleLapValid(initialBestNum);
    engine.toggleLapOutlap(1);
    snap = engine.getSnapshot();
    expect(snap.laps[0].isOutlap).toBe(true);
    expect(snap.progression.validLapCount).toBe(initialCount - 1);
  });

  it('computes live predictive delta on Lap 1 against an external Track PB lap', () => {
    const track = BUILTIN_TRACKS[0];
    const sim1 = new MotorcycleSimulator(track);
    const engine1 = new LapTimerEngine(track);
    let snap1 = engine1.getSnapshot();
    for (let i = 0; i < 1600; i++) {
      const s = sim1.step(100);
      if (s) snap1 = engine1.ingestSample(s);
    }
    const pbLap = snap1.laps.find((l) => l.lapNumber === snap1.bestLapNumber)!;

    // Fresh session on Lap 1 with Track PB mode active
    const sim2 = new MotorcycleSimulator(track);
    const engine2 = new LapTimerEngine(track);
    engine2.setExternalTrackPbLap(pbLap);
    engine2.setReferenceMode('track_pb');

    let sawLap1Delta = false;
    let snap2 = engine2.getSnapshot();
    for (let i = 0; i < 250; i++) {
      const s = sim2.step(100);
      if (!s) continue;
      snap2 = engine2.ingestSample(s);
      if (snap2.currentLapNumber === 1 && snap2.deltaMs !== null) {
        sawLap1Delta = true;
      }
    }

    expect(snap2.laps.length).toBe(0); // Still in Lap 1!
    expect(snap2.trackPbAvailable).toBe(true);
    expect(snap2.referenceLabel).toBe('Track PB');
    expect(sawLap1Delta).toBe(true);
  });

  it('builds cross-stint track progression combining saved stints and active session', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);
    let snap = engine.getSnapshot();
    for (let i = 0; i < 1600; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }

    const stints = buildStintProgression(
      track.id,
      snap.laps,
      snap.progression,
      snap.bestLapMs,
      [
        {
          id: 'prev-stint',
          sessionLabel: 'Morning Stint',
          createdAtIso: '2026-11-30T08:00:00Z',
          trackId: track.id,
          trackName: track.name,
          source: 'sim',
          bestLapMs: (snap.bestLapMs ?? 52000) + 1200,
          lapCount: 3,
          validLapCount: 3,
          maxSpeedKmh: 73.5,
          maxLeanDeg: 39,
          laps: [],
        },
      ],
    );

    expect(stints.length).toBe(2);
    expect(stints[0].label).toBe('Morning Stint');
    expect(stints[1].isCurrentSession).toBe(true);
    expect(stints[1].deltaToPrevStintMs).toBeCloseTo(-1200, 0);
  });
});
