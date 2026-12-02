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
  it('mounts App, switches to Progress, loads 4-lap demo session, and opens modals without errors', () => {
    render(<App />);

    expect(screen.getByText('MotoChrono')).toBeTruthy();
    expect(screen.getByText('START SESSION')).toBeTruthy();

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

    // Open Laps drawer
    fireEvent.click(screen.getByText('LAPS'));
    expect(screen.getByText(/Session Laps —/i)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close laps drawer'));

    // Open Hardware modal
    fireEvent.click(screen.getByTitle(/Switch sensor source/i));
    expect(screen.getByText(/Telemetry Source & Logger Hardware/i)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close hardware modal'));

    // Switch to Rivals / Online Leaderboard comparison tab
    fireEvent.click(screen.getByTitle(/Online Track Standings/i));
    expect(screen.getByText(/Rider Standings & Best Timing Comparison/i)).toBeTruthy();
    expect(screen.getByText(/Head-to-Head Timing Comparison/i)).toBeTruthy();

    // Open Rider Account & Database modal
    fireEvent.click(screen.getByLabelText('Open rider account and database'));
    expect(screen.getByText(/Rider Account & Database/i)).toBeTruthy();
    expect(screen.getByText(/Local Storage Engine/i)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Close rider account modal'));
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

    expect(screen.getByText(/Signed In as @jaison_r15/i)).toBeTruthy();
    const logoutButtons = screen.getAllByRole('button', { name: /Log Out/i });
    expect(logoutButtons.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(logoutButtons[0]);
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
