import { useState } from 'react';
import { DashControls } from './components/DashControls';
import { HardwareLinkModal } from './components/HardwareLinkModal';
import { LapListDrawer } from './components/LapListDrawer';
import { LapTimerHero } from './components/LapTimerHero';
import { MotoGauges } from './components/MotoGauges';
import { PredictiveDeltaBar } from './components/PredictiveDeltaBar';
import { ProgressionDashboard } from './components/ProgressionDashboard';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import { TrackMapCanvas } from './components/TrackMapCanvas';
import { TrackSetupModal } from './components/TrackSetupModal';
import { useTelemetrySession } from './hooks/useTelemetrySession';
import { useWakeLock } from './hooks/useWakeLock';
import type { DashLayout } from './types/telemetry';

export function App() {
  const session = useTelemetrySession();
  const wakeLock = useWakeLock();

  const [layout, setLayout] = useState<DashLayout>('split');
  const [lapsOpen, setLapsOpen] = useState(false);
  const [trackModalOpen, setTrackModalOpen] = useState(false);
  const [hwModalOpen, setHwModalOpen] = useState(false);

  return (
    <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col gap-2.5 p-2.5 sm:p-3.5">
      <TopTelemetryBar
        track={session.selectedTrack}
        source={session.source}
        recordingState={session.recordingState}
        sample={session.currentSample}
        layout={layout}
        onChangeLayout={setLayout}
        lapCount={session.snapshot.laps.length}
        wakeLockActive={wakeLock.isActive}
        wakeLockSupported={wakeLock.isSupported}
        onToggleWakeLock={wakeLock.toggleWakeLock}
        onOpenTrackModal={() => setTrackModalOpen(true)}
        onOpenHardwareModal={() => setHwModalOpen(true)}
        onOpenLapsDrawer={() => setLapsOpen(true)}
      />

      {layout !== 'progression' ? (
        <PredictiveDeltaBar
          deltaMs={session.snapshot.deltaMs}
          predictedLapMs={session.snapshot.predictedLapMs}
          referenceLapNumber={session.snapshot.referenceLapNumber}
          bestLapMs={session.snapshot.bestLapMs}
          isArmed={session.snapshot.isArmed}
        />
      ) : null}

      <main
        className={`grid flex-1 gap-2.5 ${
          layout === 'split'
            ? 'grid-cols-1 lg:grid-cols-12'
            : 'grid-cols-1'
        }`}
      >
        {layout === 'progression' ? (
          <ProgressionDashboard
            track={session.selectedTrack}
            snapshot={session.snapshot}
            savedSessions={session.savedSessions}
            onLoadSampleSession={session.generateSampleSession}
            onSwitchToDash={() => setLayout('split')}
          />
        ) : (
          <>
            {layout !== 'map' ? (
              <div
                className={`flex flex-col gap-2.5 ${
                  layout === 'split' ? 'lg:col-span-7' : ''
                }`}
              >
                <LapTimerHero
                  snapshot={session.snapshot}
                  track={session.selectedTrack}
                  onOpenProgression={() => setLayout('progression')}
                />
                <MotoGauges
                  sample={session.currentSample}
                  maxSpeedKmh={session.snapshot.currentLapMaxSpeedKmh}
                  maxLeanLeftDeg={session.snapshot.currentLapMaxLeanLeftDeg}
                  maxLeanRightDeg={session.snapshot.currentLapMaxLeanRightDeg}
                  gHistory={session.gHistory}
                />
              </div>
            ) : null}

            {layout !== 'timing' ? (
              <div
                className={`flex flex-col ${
                  layout === 'split' ? 'lg:col-span-5' : 'min-h-[380px]'
                }`}
              >
                <TrackMapCanvas
                  track={session.selectedTrack}
                  sample={session.currentSample}
                  ghost={session.snapshot.ghostPosition}
                  trail={session.trail}
                  onDropStartFinish={session.dropStartFinishHere}
                />
              </div>
            ) : null}
          </>
        )}
      </main>

      <DashControls
        recordingState={session.recordingState}
        source={session.source}
        playbackRate={session.playbackRate}
        gpsStatusMessage={session.gpsStatusMessage}
        onStart={session.startRecording}
        onPause={session.pauseRecording}
        onStop={session.stopRecording}
        onReset={session.resetSession}
        onManualLap={session.triggerManualLap}
        onChangePlaybackRate={session.setPlaybackRate}
      />

      <LapListDrawer
        open={lapsOpen}
        onClose={() => setLapsOpen(false)}
        track={session.selectedTrack}
        snapshot={session.snapshot}
        savedSessions={session.savedSessions}
        onSelectReferenceLap={session.setReferenceLap}
      />

      <TrackSetupModal
        open={trackModalOpen}
        onClose={() => setTrackModalOpen(false)}
        selectedTrack={session.selectedTrack}
        gateWidthMeters={session.gateWidthMeters}
        onSelectTrack={(id) => session.selectTrack(id)}
        onChangeGateWidth={session.updateGateWidth}
      />

      <HardwareLinkModal
        open={hwModalOpen}
        onClose={() => setHwModalOpen(false)}
        source={session.source}
        hardwareSpec={session.hardwareSpec}
        motionEnabled={session.motionEnabled}
        onSelectSource={session.switchSource}
        onEnablePhoneMotion={() => void session.enablePhoneMotionSensors()}
        onImportSamples={session.loadImportedSamples}
      />
    </div>
  );
}

export default App;
