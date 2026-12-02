import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { App } from '../../App';
import { HardwareLinkModal } from '../../components/HardwareLinkModal';
import { LapListDrawer } from '../../components/LapListDrawer';
import { ProgressionDashboard } from '../../components/ProgressionDashboard';
import { TrackSetupModal } from '../../components/TrackSetupModal';
import { exportLapsToCsv, exportLapsToGpx } from '../formatters';
import { LapTimerEngine } from '../lapTimer';
import { MotorcycleSimulator } from '../simulator';
import { BUILTIN_TRACKS } from '../tracks';

describe('UI rendering & export smoke checks', () => {
  it('renders App root cleanly without runtime exceptions', () => {
    const html = renderToString(<App />);
    expect(html).toContain('MotoChrono');
    expect(html).toContain('Aruani Grid');
    expect(html).toContain('Satellite');
    expect(html).toContain('START SESSION');
    expect(html).toContain('Split');
    expect(html).toContain('Progress');
    expect(html).not.toContain('Online Track Standings');
    expect(html).not.toContain('Open rider account');
    expect(html).not.toContain('Timing Focus');
    expect(html).not.toContain('Track Map Focus');
  });

  it('renders LapListDrawer, TrackSetupModal, and HardwareLinkModal when open', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);
    let snap = engine.getSnapshot();
    for (let i = 0; i < 800; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }

    const drawerHtml = renderToString(
      <LapListDrawer
        open
        onClose={() => {}}
        track={track}
        snapshot={snap}
        savedSessions={[]}
        onSelectReferenceLap={() => {}}
      />,
    );
    expect(drawerHtml).toContain('Session Laps');
    expect(drawerHtml).toContain('CSV');
    expect(drawerHtml).toContain('GPX');

    const trackHtml = renderToString(
      <TrackSetupModal
        open
        onClose={() => {}}
        selectedTrack={track}
        customTracks={[]}
        gateWidthMeters={22}
        onSelectTrack={() => {}}
        onSelectDiscoveredTrack={() => {}}
        onRemoveCustomTrack={() => {}}
        onChangeGateWidth={() => {}}
      />,
    );
    expect(trackHtml).toContain('MMRT (Madras International Circuit)');
    expect(trackHtml).toContain('Nandi Hill Road Sprint');
    expect(trackHtml).toContain('Find Nearby Tracks');

    const hwHtml = renderToString(
      <HardwareLinkModal
        open
        onClose={() => {}}
        source="sim"
        hardwareSpec={{
          mcu: 'ESP32-C3-MINI-1-N4X',
          gnss: 'u-blox MAX-M10S (UART + PPS)',
          imu: 'TDK ICM-42688-P (6-Axis SPI)',
          storage: 'microSD 32 GB (SPI)',
          targetGnssHz: '5–10 Hz',
          targetImuHz: 1000,
          imuRecordBytes: 22,
          batteryVoltageV: 3.94,
          batteryPercent: 82,
          sdFreeGb: 28.4,
          sessionFolder: 'ride_20261130_231500',
        }}
        motionEnabled={false}
        onSelectSource={() => {}}
        onEnablePhoneMotion={() => {}}
        onImportSamples={() => {}}
      />,
    );
    expect(hwHtml).toContain('ESP32-C3-MINI-1-N4X');
    expect(hwHtml).toContain('u-blox MAX-M10S');

    const csv = exportLapsToCsv(track, snap.laps);
    expect(csv).toContain('lap_number,lap_time_ms');
    const gpx = exportLapsToGpx(track, snap.laps);
    expect(gpx).toContain('<gpx version="1.1"');
  });

  it('handles point-to-point sprint runs with finish gate disarm', () => {
    const sprint = BUILTIN_TRACKS.find((t) => t.id === 'nandi-twisties')!;
    const sim = new MotorcycleSimulator(sprint);
    const engine = new LapTimerEngine(sprint);
    let snap = engine.getSnapshot();
    for (let i = 0; i < 1400; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }
    expect(snap.laps.length).toBeGreaterThanOrEqual(1);
    expect(snap.laps[0].sectorMs.length).toBe(3);
  });

  it('renders ProgressionDashboard empty and multi-lap states cleanly', () => {
    const track = BUILTIN_TRACKS[0];
    const sim = new MotorcycleSimulator(track);
    const engine = new LapTimerEngine(track);

    const emptyHtml = renderToString(
      <ProgressionDashboard
        track={track}
        snapshot={engine.getSnapshot()}
        savedSessions={[]}
        onLoadSampleSession={() => {}}
        onSwitchToDash={() => {}}
      />,
    );
    expect(emptyHtml).toContain('Load 4-Lap Demo Session');

    let snap = engine.getSnapshot();
    for (let i = 0; i < 2400; i++) {
      const s = sim.step(100);
      if (s) snap = engine.ingestSample(s);
    }

    const populatedHtml = renderToString(
      <ProgressionDashboard
        track={track}
        snapshot={snap}
        savedSessions={[
          {
            id: 'prev-1',
            sessionLabel: 'Stint 1',
            createdAtIso: '2026-11-30T09:00:00Z',
            trackId: track.id,
            trackName: track.name,
            source: 'sim',
            bestLapMs: (snap.bestLapMs ?? 52000) + 900,
            lapCount: 3,
            validLapCount: 3,
            maxSpeedKmh: 73,
            maxLeanDeg: 38,
            laps: [],
          },
        ]}
        onLoadSampleSession={() => {}}
        onSwitchToDash={() => {}}
        onToggleLapValid={() => {}}
        onToggleLapOutlap={() => {}}
      />,
    );
    expect(populatedHtml).toContain('Session Gain');
    expect(populatedHtml).toContain('Repeatability / Consistency');
    expect(populatedHtml).toContain('Corner-by-Corner Breakdown');
    expect(populatedHtml).toContain('Dual-Lap Line');
    expect(populatedHtml).toContain('Cross-Stint Track Progression');
    expect(populatedHtml).toContain('Distance-Aligned Lap Comparison');
    expect(populatedHtml).toContain('Speed Trace (km/h)');
  });
});
