// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../../App';
import { RiderAccountModal } from '../../components/RiderAccountModal';

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
  HTMLCanvasElement.prototype.getContext = (() => ({
    setTransform: () => {},
    clearRect: () => {},
    fillRect: () => {},
    drawImage: () => {},
    beginPath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    arc: () => {},
    stroke: () => {},
    fill: () => {},
    fillText: () => {},
    strokeText: () => {},
    save: () => {},
    restore: () => {},
    translate: () => {},
    rotate: () => {},
    closePath: () => {},
    setLineDash: () => {},
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

afterEach(() => {
  cleanup();
});

describe('Full App DOM mount & interactive smoke checks', () => {
  it('keeps only Split and Progress in simulation mode, then unlocks Rivals and Login once a device is connected', () => {
    render(<App />);

    expect(screen.getByText('MotoChrono')).toBeTruthy();
    expect(screen.getByText('START SESSION')).toBeTruthy();

    // Simulation mode top tabs: Split & Progress only; no Dash, Map, Rivals, or Login button
    expect(screen.getByText('Split')).toBeTruthy();
    expect(screen.getByText('Progress')).toBeTruthy();
    expect(screen.queryByText('Dash')).toBeNull();
    expect(screen.queryByText('Map')).toBeNull();
    expect(screen.queryByTitle(/Online Track Standings/i)).toBeNull();
    expect(screen.queryByLabelText('Open rider account and database')).toBeNull();
    expect(screen.queryByTitle('Keep display awake while riding')).toBeNull();

    // Follow-Bike camera button exists in toolbar and toggles cleanly; Open Track / Live GPS enables it automatically
    const followBtn = screen.getByLabelText('Follow bike camera');
    expect(followBtn.className).toContain('bg-neutral-900');
    fireEvent.click(followBtn);
    expect(screen.getByLabelText('Follow bike camera').className).toContain('bg-red-600');

    // Open Track setup -> switch to Open Track / Live GPS (auto-enables Follow-Bike mode)
    fireEvent.click(screen.getByTitle('Select track or configure gates'));
    fireEvent.click(screen.getByText('Open Track / Live GPS'));
    expect(screen.getByLabelText('Follow bike camera').className).toContain('bg-red-600');
    expect(screen.getByText(/Open Track • Follow-Bike Live/i)).toBeTruthy();

    // Open interactive map Route Layout editor (Shortcut / Draw / Save Layout)
    fireEvent.click(screen.getByText('Edit Route'));
    expect(screen.getByText('Draw New')).toBeTruthy();
    expect(screen.getByPlaceholderText('Custom layout name')).toBeTruthy();
    fireEvent.click(screen.getByText('Done Route'));

    // Switch back to Aruani Grid to verify Shortcut Track & Gate Editor
    fireEvent.click(screen.getByTitle('Select track or configure gates'));
    fireEvent.click(screen.getByText('Aruani Grid'));
    fireEvent.click(screen.getByText('Edit Route'));
    expect(screen.getByText('Shortcut Track')).toBeTruthy();
    fireEvent.click(screen.getByText('Done Route'));

    // Open interactive map Gate Editor and verify separate Start & Finish controls
    fireEvent.click(screen.getByText('Edit Gates'));
    expect(screen.getByText('+ Start')).toBeTruthy();
    expect(screen.getByText('+ Finish')).toBeTruthy();
    fireEvent.click(screen.getByText('Done Gates'));

    // Switch to Progress tab and load 4-lap demo
    fireEvent.click(screen.getByTitle('Rider Progression Quickview Dashboard'));
    fireEvent.click(screen.getByText('Load 4-Lap Demo Session'));

    expect(screen.getByText(/Corner-by-Corner Breakdown/i)).toBeTruthy();
    expect(screen.getByText(/Distance-Aligned Lap Comparison/i)).toBeTruthy();

    // Stopping a simulation run does NOT store a session locally; saving Lap path as a custom layout works
    fireEvent.click(screen.getByText('STOP SIM'));
    fireEvent.click(screen.getByText('LAPS'));
    expect(screen.getByText(/Session Laps —/i)).toBeTruthy();
    expect(screen.queryByText(/Saved Local Sessions/i)).toBeNull();
    const saveLapLayoutButtons = screen.getAllByRole('button', { name: /Layout/i });
    expect(saveLapLayoutButtons.length).toBeGreaterThanOrEqual(1);
    fireEvent.click(saveLapLayoutButtons[0]);
    expect(screen.getByText(/L1 Layout/i)).toBeTruthy();

    // Connect mobile device (Phone GPS) from Hardware modal -> unlocks Rivals & Account/Login
    fireEvent.click(screen.getByTitle(/Switch sensor source/i));
    expect(screen.getByText(/Telemetry Source & Logger Hardware/i)).toBeTruthy();
    fireEvent.click(screen.getByText(/Live Phone \/ Browser GPS/i));

    expect(screen.getByTitle(/Online Track Standings/i)).toBeTruthy();
    expect(screen.getByLabelText('Open rider account and database')).toBeTruthy();

    // Switch to Rivals / Online Leaderboard comparison tab
    fireEvent.click(screen.getByTitle(/Online Track Standings/i));
    expect(screen.getByText(/Rider Standings & Best Timing Comparison/i)).toBeTruthy();
    expect(screen.getByText(/Head-to-Head Timing Comparison/i)).toBeTruthy();

    // Open Rider Account & Database modal while device connected
    fireEvent.click(screen.getByLabelText('Open rider account and database'));
    expect(screen.getByText(/Rider Account & Database/i)).toBeTruthy();
    expect(screen.getByText(/Local Storage Engine/i)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close rider account modal'));

    // External module connection also keeps Rivals & Login unlocked; switching back to Sim hides both
    fireEvent.click(screen.getByTitle(/Switch sensor source/i));
    fireEvent.click(screen.getByText('Connect Module'));
    expect(screen.getByTitle(/Online Track Standings/i)).toBeTruthy();
    expect(screen.getByLabelText('Open rider account and database')).toBeTruthy();

    fireEvent.click(screen.getByTitle(/Switch sensor source/i));
    fireEvent.click(screen.getByText(/Simulated Bike Telemetry/i));
    expect(screen.queryByTitle(/Online Track Standings/i)).toBeNull();
    expect(screen.queryByLabelText('Open rider account and database')).toBeNull();
  });

  it('hides cloud auth and disables sync in RiderAccountModal when no device is connected', () => {
    render(
      <RiderAccountModal
        open
        onClose={() => {}}
        deviceConnected={false}
        riderProfile={{
          id: 'local_rider',
          handle: 'rider_local',
          displayName: 'Local Rider',
          bikeName: 'MiniGP / Street',
          bikeClass: 'Street',
          homeCity: 'Bengaluru',
          isLocalDraft: true,
        }}
        cloudMode="supabase"
        cloudSyncBusy={false}
        cloudMessage={null}
        dbStats={{
          engine: 'IndexedDB',
          dbName: 'moto_chrono_db',
          sessionCount: 0,
          lapCount: 0,
          customTrackCount: 0,
          gateOverrideCount: 0,
          pendingSyncCount: 0,
          syncedCount: 0,
        }}
        onSaveProfile={() => {}}
        onSignUp={async () => false}
        onSignIn={async () => false}
        onSignOut={async () => {}}
        onSyncPendingSessions={async () => {}}
        onSaveSupabaseConfig={async () => false}
        onDisconnectSupabaseConfig={async () => {}}
      />,
    );

    expect(screen.getByText(/Device Required:/i)).toBeTruthy();
    expect(screen.queryByText(/Sign In to Sync & Compare/i)).toBeNull();
    expect((screen.getByRole('button', { name: /Sync Now/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows Log Out button in RiderAccountModal profile section when signed in and triggers sign out', () => {
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    render(
      <RiderAccountModal
        open
        onClose={() => {}}
        riderProfile={{
          id: 'user_uuid_1',
          handle: 'jaison_r15',
          displayName: 'Jaison Sam',
          bikeName: 'R15M',
          bikeClass: '155cc Track',
          homeCity: 'Bengaluru',
          email: 'jaison@example.com',
          isLocalDraft: false,
        }}
        cloudMode="supabase"
        cloudSyncBusy={false}
        cloudMessage={null}
        dbStats={{
          engine: 'IndexedDB',
          dbName: 'moto_chrono_db',
          sessionCount: 2,
          lapCount: 8,
          customTrackCount: 1,
          gateOverrideCount: 1,
          pendingSyncCount: 1,
          syncedCount: 1,
        }}
        onSaveProfile={() => {}}
        onSignUp={async () => true}
        onSignIn={async () => true}
        onSignOut={onSignOut}
        onSyncPendingSessions={async () => {}}
        onSaveSupabaseConfig={async () => true}
        onDisconnectSupabaseConfig={async () => {}}
      />,
    );

    expect(screen.getByText(/@jaison_r15/i)).toBeTruthy();
    const logoutButtons = screen.getAllByRole('button', { name: /Log Out/i });
    expect(logoutButtons).toHaveLength(1);
    fireEvent.click(logoutButtons[0]);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
