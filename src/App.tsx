import { useMemo, useState } from 'react';
import { DashControls } from './components/DashControls';
import { HardwareLinkModal } from './components/HardwareLinkModal';
import { LapListDrawer } from './components/LapListDrawer';
import { LapTimerHero } from './components/LapTimerHero';
import { MotoGauges } from './components/MotoGauges';
import { PredictiveDeltaBar } from './components/PredictiveDeltaBar';
import { ProgressionDashboard } from './components/ProgressionDashboard';
import { RiderAccountModal } from './components/RiderAccountModal';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import { TrackLeaderboardView } from './components/TrackLeaderboardView';
import { TrackMapCanvas } from './components/TrackMapCanvas';
import { TrackSetupModal } from './components/TrackSetupModal';
import { detectCornersFromLap } from './engine/corners';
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
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const effectiveLayout: DashLayout =
    !session.isDeviceConnected && layout === 'leaderboard' ? 'split' : layout;
  const effectiveAccountOpen = session.isDeviceConnected && accountModalOpen;

  const handleSelectSource = (nextSource: typeof session.source) => {
    if (nextSource === 'sim') {
      setAccountModalOpen(false);
      if (layout === 'leaderboard') setLayout('split');
    }
    session.switchSource(nextSource);
  };

  const liveOverlayRefLap = useMemo(() => {
    if (session.snapshot.referenceLapNumber !== null) {
      return (
        session.snapshot.laps.find(
          (l) => l.lapNumber === session.snapshot.referenceLapNumber,
        ) ?? null
      );
    }
    if (session.snapshot.referenceMode === 'track_pb' && session.trackPbLap) {
      return session.trackPbLap;
    }
    return null;
  }, [
    session.snapshot.referenceLapNumber,
    session.snapshot.referenceMode,
    session.snapshot.laps,
    session.trackPbLap,
  ]);

  const liveMapCorners = useMemo(() => {
    const baseLap = liveOverlayRefLap ?? session.snapshot.laps[0] ?? null;
    if (!baseLap) return undefined;
    return detectCornersFromLap(baseLap).map((c) => ({
      label: c.label,
      direction: c.direction,
      apexLat: c.apexLat,
      apexLon: c.apexLon,
    }));
  }, [liveOverlayRefLap, session.snapshot.laps]);

  return (
    <div className="mx-auto flex min-h-screen max-w-[1440px] flex-col gap-2.5 p-2.5 sm:p-3.5">
      <TopTelemetryBar
        track={session.selectedTrack}
        source={session.source}
        deviceConnected={session.isDeviceConnected}
        recordingState={session.recordingState}
        sample={session.currentSample}
        layout={effectiveLayout}
        onChangeLayout={setLayout}
        lapCount={session.snapshot.laps.length}
        wakeLockActive={wakeLock.isActive}
        wakeLockSupported={wakeLock.isSupported}
        riderHandle={session.riderProfile.handle}
        isSignedIn={!session.riderProfile.isLocalDraft && session.cloudMode === 'supabase'}
        cloudMode={session.cloudMode}
        onToggleWakeLock={wakeLock.toggleWakeLock}
        onOpenTrackModal={() => setTrackModalOpen(true)}
        onOpenHardwareModal={() => setHwModalOpen(true)}
        onOpenLapsDrawer={() => setLapsOpen(true)}
        onOpenAccountModal={() => setAccountModalOpen(true)}
      />

      {effectiveLayout === 'split' ? (
        <PredictiveDeltaBar
          deltaMs={session.snapshot.deltaMs}
          predictedLapMs={session.snapshot.predictedLapMs}
          referenceLapNumber={session.snapshot.referenceLapNumber}
          referenceLabel={session.snapshot.referenceLabel}
          referenceMode={session.snapshot.referenceMode}
          trackPbAvailable={session.snapshot.trackPbAvailable}
          bestLapMs={session.snapshot.bestLapMs}
          isArmed={session.snapshot.isArmed}
          onChangeReferenceMode={session.setReferenceMode}
        />
      ) : null}

      <main
        className={`grid flex-1 gap-2.5 ${
          effectiveLayout === 'split'
            ? 'grid-cols-1 lg:grid-cols-12'
            : 'grid-cols-1'
        }`}
      >
        {effectiveLayout === 'leaderboard' ? (
          <TrackLeaderboardView
            track={session.selectedTrack}
            cloudMode={session.cloudMode}
            riderProfile={session.riderProfile}
            cloudEntries={session.cloudLeaderboardEntries}
            savedSessions={session.savedSessions}
            liveLaps={session.snapshot.laps}
            liveTheoreticalBestMs={session.snapshot.theoreticalBestMs}
            liveSource={session.source}
            loading={session.leaderboardLoading}
            onRefresh={(verifiedOnly) => void session.refreshTrackLeaderboard(verifiedOnly)}
            onOpenAccountModal={() => setAccountModalOpen(true)}
            onSwitchToSplit={() => setLayout('split')}
          />
        ) : effectiveLayout === 'progression' ? (
          <ProgressionDashboard
            track={session.selectedTrack}
            snapshot={session.snapshot}
            savedSessions={session.savedSessions}
            deviceConnected={session.isDeviceConnected}
            onLoadSampleSession={session.generateSampleSession}
            onSwitchToDash={() => setLayout('split')}
            onToggleLapValid={session.toggleLapValid}
            onToggleLapOutlap={session.toggleLapOutlap}
          />
        ) : (
          <>
            <div className="flex flex-col gap-2.5 lg:col-span-7">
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

            <div className="flex flex-col lg:col-span-5">
              <TrackMapCanvas
                track={session.selectedTrack}
                sample={session.currentSample}
                ghost={session.snapshot.ghostPosition}
                trail={session.trail}
                overlayRefLap={liveOverlayRefLap}
                corners={liveMapCorners}
                gateWidthMeters={session.gateWidthMeters}
                hasCompletedLap={session.snapshot.laps.length > 0}
                onDropStartFinish={session.dropStartFinishHere}
                onPlaceGate={session.placeGateAt}
                onRotateGate={session.rotateGate}
                onDeleteGate={session.deleteGate}
                onResetGates={session.resetGatesToDefault}
                onSaveCustomTrack={session.saveCustomLayout}
                onCreateLayoutFromLap={() => {
                  session.createLayoutFromLap();
                }}
              />
            </div>
          </>
        )}
      </main>

      <DashControls
        recordingState={session.recordingState}
        source={session.source}
        deviceConnected={session.isDeviceConnected}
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
        onToggleLapValid={session.toggleLapValid}
        onToggleLapOutlap={session.toggleLapOutlap}
        onDeleteSavedSession={session.deleteSavedSession}
        onCreateLayoutFromLap={(lapNumber) => {
          session.createLayoutFromLap(lapNumber);
          setLapsOpen(false);
        }}
      />

      <TrackSetupModal
        open={trackModalOpen}
        onClose={() => setTrackModalOpen(false)}
        selectedTrack={session.selectedTrack}
        customTracks={session.customTracks}
        gateWidthMeters={session.gateWidthMeters}
        onSelectTrack={(id) => session.selectTrack(id)}
        onSelectDiscoveredTrack={(track) => session.selectDiscoveredTrack(track)}
        onRemoveCustomTrack={(id) => session.removeCustomTrack(id)}
        onChangeGateWidth={session.updateGateWidth}
      />

      <HardwareLinkModal
        open={hwModalOpen}
        onClose={() => setHwModalOpen(false)}
        source={session.source}
        hardwareSpec={session.hardwareSpec}
        motionEnabled={session.motionEnabled}
        onSelectSource={handleSelectSource}
        onEnablePhoneMotion={() => void session.enablePhoneMotionSensors()}
        onImportSamples={session.loadImportedSamples}
      />

      <RiderAccountModal
        open={effectiveAccountOpen}
        onClose={() => setAccountModalOpen(false)}
        deviceConnected={session.isDeviceConnected}
        riderProfile={session.riderProfile}
        cloudMode={session.cloudMode}
        cloudSyncBusy={session.cloudSyncBusy}
        cloudMessage={session.cloudMessage}
        dbStats={session.dbStats}
        onSaveProfile={session.updateRiderProfile}
        onSignUp={session.signUpRider}
        onSignIn={session.signInRider}
        onSignOut={session.signOutRider}
        onSyncPendingSessions={session.syncPendingSessionsToCloud}
        onSaveSupabaseConfig={session.saveSupabaseConnection}
        onDisconnectSupabaseConfig={session.disconnectSupabaseConnection}
      />
    </div>
  );
}

export default App;
