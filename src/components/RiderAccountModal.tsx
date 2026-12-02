import {
  Cloud,
  CloudOff,
  Database,
  LogOut,
  RefreshCw,
  Save,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getSupabaseConfig } from '../db/supabaseClient';
import type { CloudMode, LocalDatabaseStats, RiderProfile } from '../types/telemetry';

interface RiderAccountModalProps {
  open: boolean;
  onClose: () => void;
  riderProfile: RiderProfile;
  cloudMode: CloudMode;
  cloudSyncBusy: boolean;
  cloudMessage: string | null;
  dbStats: LocalDatabaseStats;
  onSaveProfile: (updates: Partial<RiderProfile>) => Promise<void> | void;
  onSignUp: (params: {
    email: string;
    password: string;
    handle: string;
    displayName: string;
    bikeName: string;
    bikeClass: string;
    homeCity: string;
  }) => Promise<boolean>;
  onSignIn: (email: string, password: string) => Promise<boolean>;
  onSignOut: () => Promise<void>;
  onSyncPendingSessions: () => Promise<void>;
  onSaveSupabaseConfig: (url: string, anonKey: string) => Promise<boolean>;
  onDisconnectSupabaseConfig: () => Promise<void>;
}

export function RiderAccountModal({
  open,
  onClose,
  riderProfile,
  cloudMode,
  cloudSyncBusy,
  cloudMessage,
  dbStats,
  onSaveProfile,
  onSignUp,
  onSignIn,
  onSignOut,
  onSyncPendingSessions,
  onSaveSupabaseConfig,
  onDisconnectSupabaseConfig,
}: RiderAccountModalProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [handle, setHandle] = useState(riderProfile.handle);
  const [displayName, setDisplayName] = useState(riderProfile.displayName);
  const [bikeName, setBikeName] = useState(riderProfile.bikeName);
  const [bikeClass, setBikeClass] = useState(riderProfile.bikeClass);
  const [homeCity, setHomeCity] = useState(riderProfile.homeCity);
  const [signupHandle, setSignupHandle] = useState(
    riderProfile.handle === 'rider_local' ? '' : riderProfile.handle,
  );
  const [signupBike, setSignupBike] = useState(riderProfile.bikeName);

  const existingCfg = getSupabaseConfig();
  const [supabaseUrl, setSupabaseUrl] = useState(existingCfg.url);
  const [supabaseKey, setSupabaseKey] = useState(existingCfg.anonKey);
  const [showConfigForm, setShowConfigForm] = useState(false);

  useEffect(() => {
    setHandle(riderProfile.handle);
    setDisplayName(riderProfile.displayName);
    setBikeName(riderProfile.bikeName);
    setBikeClass(riderProfile.bikeClass);
    setHomeCity(riderProfile.homeCity);
  }, [riderProfile]);

  if (!open) return null;

  const isSignedInCloud = cloudMode === 'supabase' && !riderProfile.isLocalDraft;

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveProfile({ handle, displayName, bikeName, bikeClass, homeCity });
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authMode === 'signin') {
      await onSignIn(email, password);
    } else {
      await onSignUp({
        email,
        password,
        handle: signupHandle.trim() || handle,
        displayName: displayName === 'Local Rider' ? signupHandle.trim() : displayName,
        bikeName: signupBike.trim() || bikeName,
        bikeClass,
        homeCity,
      });
    }
  };

  const handleConfigSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSaveSupabaseConfig(supabaseUrl, supabaseKey);
    if (ok) setShowConfigForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Rider account and database"
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-neutral-800 bg-[#141414] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-neutral-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-red-500" />
            <h2 className="display-heading text-base font-bold uppercase tracking-wider text-white">
              Rider Account & Database
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-700 p-1.5 text-neutral-400 hover:bg-neutral-800 hover:text-white"
            aria-label="Close rider account modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {cloudMessage ? (
            <div className="rounded-lg border border-red-500/40 bg-red-600/10 px-3 py-2 text-xs text-neutral-100">
              {cloudMessage}
            </div>
          ) : null}

          {/* 1. Database Engine & Sync Diagnostics */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="rounded-xl border border-neutral-800 bg-black/75 p-3">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                <span>Local Storage Engine</span>
                <span className="rounded bg-neutral-800 px-1.5 py-0.5 text-[10px] text-white">
                  {dbStats.engine === 'IndexedDB' ? 'IndexedDB' : 'Shadow Fallback'}
                </span>
              </div>
              <div className="tabular-telemetry mt-2 text-xs text-neutral-300">
                <div>
                  DB: <span className="font-semibold text-white">{dbStats.dbName}</span>
                </div>
                <div className="mt-1">
                  {dbStats.sessionCount} sessions • {dbStats.lapCount} laps •{' '}
                  {dbStats.customTrackCount} tracks
                </div>
                <div>{dbStats.gateOverrideCount} custom gate layouts</div>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-800 bg-black/75 p-3">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                <span>Cloud PostgreSQL</span>
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    cloudMode === 'supabase'
                      ? 'bg-red-600/20 text-red-300'
                      : 'bg-neutral-900 text-neutral-400'
                  }`}
                >
                  {cloudMode === 'supabase' ? (
                    <>
                      <Cloud className="h-3 w-3" /> Supabase
                    </>
                  ) : (
                    <>
                      <CloudOff className="h-3 w-3" /> Offline Queue
                    </>
                  )}
                </span>
              </div>
              <div className="tabular-telemetry mt-2 flex items-center justify-between gap-2 text-xs text-neutral-300">
                <div>
                  <div>{dbStats.syncedCount} synced to cloud</div>
                  <div className="text-neutral-400">{dbStats.pendingSyncCount} pending upload</div>
                </div>
                <button
                  type="button"
                  disabled={cloudSyncBusy || dbStats.pendingSyncCount === 0}
                  onClick={() => void onSyncPendingSessions()}
                  className="flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-red-500 disabled:opacity-40"
                >
                  <RefreshCw className={`h-3 w-3 ${cloudSyncBusy ? 'animate-spin' : ''}`} />
                  <span>Sync Now</span>
                </button>
              </div>
            </div>
          </div>

          {/* 2. Supabase Account Sign In / Create Account OR Signed-In Status */}
          {cloudMode === 'supabase' ? (
            isSignedInCloud ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-700 bg-black/75 p-3.5">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-red-500" />
                    <span className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                      Signed In as @{riderProfile.handle}
                    </span>
                  </div>
                  {riderProfile.email ? (
                    <p className="mt-0.5 text-xs text-neutral-400">{riderProfile.email}</p>
                  ) : null}
                </div>

                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={() => void onSignOut()}
                  className="flex items-center gap-1.5 rounded-lg border border-red-500/60 bg-red-600/20 px-3 py-1.5 text-xs font-bold text-red-300 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-neutral-800 bg-black/75 p-3.5">
                <div className="mb-3 flex items-center justify-between">
                  <span className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                    MotoChrono Cloud Account
                  </span>
                  <div className="flex rounded-lg border border-neutral-800 bg-neutral-950 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setAuthMode('signin')}
                      className={`rounded px-2 py-0.5 font-semibold ${
                        authMode === 'signin' ? 'bg-neutral-800 text-white' : 'text-neutral-400'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMode('signup')}
                      className={`rounded px-2 py-0.5 font-semibold ${
                        authMode === 'signup' ? 'bg-red-600 text-white' : 'text-neutral-400'
                      }`}
                    >
                      Create Account
                    </button>
                  </div>
                </div>

                <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-2.5">
                  {authMode === 'signup' ? (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={32}
                        value={signupHandle}
                        onChange={(e) => setSignupHandle(e.target.value)}
                        placeholder="Rider handle (e.g. jaison_r15)"
                        className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={signupBike}
                        onChange={(e) => setSignupBike(e.target.value)}
                        placeholder="Motorcycle (e.g. MiniGP 155)"
                        className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                      />
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Rider email"
                      className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password (min 6 chars)"
                      className="rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={cloudSyncBusy}
                    className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    {authMode === 'signup' ? (
                      <>
                        <UserPlus className="h-3.5 w-3.5" /> Create Rider Account
                      </>
                    ) : (
                      <>
                        <User className="h-3.5 w-3.5" /> Sign In to Sync & Compare
                      </>
                    )}
                  </button>
                </form>
              </div>
            )
          ) : null}

          {/* 3. Rider Profile (always editable locally + synced when authenticated) */}
          <form
            onSubmit={(e) => void handleProfileSave(e)}
            className="space-y-2.5 rounded-xl border border-neutral-800 bg-black/75 p-3.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <User className="h-3.5 w-3.5 text-red-500" />
                <span className="display-heading text-xs font-bold uppercase tracking-wider text-white">
                  Rider Profile & Motorcycle
                </span>
              </div>
              {isSignedInCloud ? (
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={() => void onSignOut()}
                  className="flex items-center gap-1 rounded-md border border-red-500/50 bg-red-600/15 px-2.5 py-1 text-[11px] font-bold text-red-300 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
                >
                  <LogOut className="h-3 w-3" /> Log Out
                </button>
              ) : (
                <span className="rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] text-neutral-400">
                  Local Rider Profile
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="text-[11px] text-neutral-400">
                Handle
                <input
                  type="text"
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs text-white focus:border-red-500 focus:outline-none"
                />
              </label>
              <label className="text-[11px] text-neutral-400">
                Display Name
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs text-white focus:border-red-500 focus:outline-none"
                />
              </label>
              <label className="text-[11px] text-neutral-400">
                Motorcycle
                <input
                  type="text"
                  value={bikeName}
                  onChange={(e) => setBikeName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs text-white focus:border-red-500 focus:outline-none"
                />
              </label>
              <label className="text-[11px] text-neutral-400">
                Class / Home City
                <div className="mt-1 grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={bikeClass}
                    onChange={(e) => setBikeClass(e.target.value)}
                    placeholder="Class"
                    className="rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-xs text-white focus:border-red-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={homeCity}
                    onChange={(e) => setHomeCity(e.target.value)}
                    placeholder="City"
                    className="rounded-lg border border-neutral-700 bg-neutral-900 px-2 py-1.5 text-xs text-white focus:border-red-500 focus:outline-none"
                  />
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="submit"
                disabled={cloudSyncBusy}
                className="flex items-center gap-1.5 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-1.5 text-xs font-bold text-white transition hover:border-red-500/60"
              >
                <Save className="h-3.5 w-3.5 text-red-400" />
                <span>Save Profile</span>
              </button>

              {isSignedInCloud ? (
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={() => void onSignOut()}
                  className="flex items-center gap-1.5 rounded-lg border border-red-500/60 bg-red-600/20 px-3 py-1.5 text-xs font-bold text-red-300 transition hover:bg-red-600 hover:text-white disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log Out</span>
                </button>
              ) : null}
            </div>
          </form>

          {/* 4. Supabase Connection Setup */}
          <div className="rounded-xl border border-neutral-800 bg-black p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs">
                <span className="font-bold text-white">Supabase PostgreSQL Link</span>
                <p className="text-[11px] text-neutral-400">
                  Schema ready in <code className="text-red-400">supabase/migrations/001_initial_schema.sql</code>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConfigForm((v) => !v)}
                className="rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-[11px] font-semibold text-neutral-200 hover:border-red-500/50"
              >
                {showConfigForm ? 'Hide Keys' : 'Configure Project'}
              </button>
            </div>

            {showConfigForm ? (
              <form onSubmit={(e) => void handleConfigSubmit(e)} className="mt-3 space-y-2">
                <input
                  type="url"
                  required
                  value={supabaseUrl}
                  onChange={(e) => setSupabaseUrl(e.target.value)}
                  placeholder="https://your-project-ref.supabase.co"
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                />
                <input
                  type="text"
                  required
                  value={supabaseKey}
                  onChange={(e) => setSupabaseKey(e.target.value)}
                  placeholder="Supabase anon public key (VITE_SUPABASE_ANON_KEY)"
                  className="w-full rounded-lg border border-neutral-700 bg-neutral-900 px-2.5 py-1.5 text-xs text-white placeholder-neutral-500 focus:border-red-500 focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500"
                  >
                    Connect Supabase
                  </button>
                  {cloudMode === 'supabase' ? (
                    <button
                      type="button"
                      onClick={() => void onDisconnectSupabaseConfig()}
                      className="rounded-lg border border-neutral-700 px-3 py-1.5 text-xs text-neutral-300 hover:border-red-500/50"
                    >
                      Clear Browser Key
                    </button>
                  ) : null}
                </div>
              </form>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
