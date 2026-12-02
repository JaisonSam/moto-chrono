import type {
  LocalDatabaseStats,
  RiderProfile,
  SavedSessionSummary,
  TimingGate,
  TrackDefinition,
} from '../types/telemetry';

export const MOTO_CHRONO_DB_NAME = 'moto_chrono_db';
export const MOTO_CHRONO_DB_VERSION = 1;

export const LEGACY_SESSIONS_KEY = 'moto_chrono_sessions_v1';
export const LEGACY_TRACKS_KEY = 'moto_chrono_custom_tracks_v1';
export const LEGACY_GATES_KEY = 'moto_chrono_gate_overrides_v1';
export const RIDER_PROFILE_KEY = 'moto_chrono_rider_profile_v1';

export interface GateOverrideEntry {
  trackId: string;
  mode: 'circuit' | 'point_to_point';
  gates: TimingGate[];
  originLat: number;
  originLon: number;
}

const DEFAULT_RIDER_PROFILE: RiderProfile = {
  id: 'local_rider',
  handle: 'rider_local',
  displayName: 'Local Rider',
  bikeName: 'MiniGP / Street',
  bikeClass: '~75 km/h Class',
  homeCity: 'Bengaluru',
  isLocalDraft: true,
};

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openMotoDatabase(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);

  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(MOTO_CHRONO_DB_NAME, MOTO_CHRONO_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('sessions')) {
          const store = db.createObjectStore('sessions', { keyPath: 'id' });
          store.createIndex('by_track', 'trackId', { unique: false });
          store.createIndex('by_created', 'createdAtIso', { unique: false });
          store.createIndex('by_sync', 'syncStatus', { unique: false });
        }
        if (!db.objectStoreNames.contains('custom_tracks')) {
          db.createObjectStore('custom_tracks', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('gate_overrides')) {
          db.createObjectStore('gate_overrides', { keyPath: 'trackId' });
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function idbGetAll<T>(db: IDBDatabase, storeName: string): Promise<T[]> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function idbReplaceAll<T>(db: IDBDatabase, storeName: string, rows: T[]): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.clear();
      for (const row of rows) {
        store.put(row);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbPutOne<T>(db: IDBDatabase, storeName: string, row: T): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(row);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbDeleteOne(db: IDBDatabase, storeName: string, key: IDBValidKey): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function loadShadowSessions(): SavedSessionSummary[] {
  try {
    const raw = localStorage.getItem(LEGACY_SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedSessionSummary[];
    return Array.isArray(parsed) ? parsed.filter((s) => s.source !== 'sim') : [];
  } catch {
    return [];
  }
}

export function saveShadowSessions(sessions: SavedSessionSummary[]): void {
  try {
    // Keep up to 15 compact real-device session summaries in localStorage for instant first render;
    // Simulation runs are intentionally not persisted.
    const compact = sessions
      .filter((s) => s.source !== 'sim')
      .slice(0, 15)
      .map((s) => ({
        ...s,
        laps: s.laps.slice(0, 12).map((l) => ({
          ...l,
          samples: l.samples.length > 180 ? l.samples.filter((_, idx) => idx % 2 === 0) : l.samples,
        })),
      }));
    localStorage.setItem(LEGACY_SESSIONS_KEY, JSON.stringify(compact));
  } catch {
    // Ignore localStorage 5 MB quota errors; IndexedDB holds full data
  }
}

export function loadRiderProfileSync(): RiderProfile {
  try {
    const raw = localStorage.getItem(RIDER_PROFILE_KEY);
    if (!raw) return DEFAULT_RIDER_PROFILE;
    const parsed = JSON.parse(raw) as Partial<RiderProfile>;
    return {
      ...DEFAULT_RIDER_PROFILE,
      ...parsed,
      handle: parsed.handle || DEFAULT_RIDER_PROFILE.handle,
    };
  } catch {
    return DEFAULT_RIDER_PROFILE;
  }
}

export function saveRiderProfileSync(profile: RiderProfile): void {
  try {
    localStorage.setItem(RIDER_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore quota errors
  }
  void (async () => {
    const db = await openMotoDatabase();
    if (!db) return;
    await idbPutOne(db, 'meta', { key: 'rider_profile', value: profile });
    db.close();
  })();
}

/** Migrate legacy localStorage records into IndexedDB cleanly on first launch and load persisted data. */
export async function hydrateDatabaseState(): Promise<{
  sessions: SavedSessionSummary[];
  customTracks: TrackDefinition[];
  gateOverrides: Record<string, GateOverrideEntry>;
  riderProfile: RiderProfile | null;
  engine: 'IndexedDB' | 'localStorage_fallback';
}> {
  const shadowSessions = loadShadowSessions();
  const db = await openMotoDatabase();

  if (!db) {
    return {
      sessions: shadowSessions,
      customTracks: [],
      gateOverrides: {},
      riderProfile: loadRiderProfileSync(),
      engine: 'localStorage_fallback',
    };
  }

  try {
    const rawSessions = await idbGetAll<SavedSessionSummary>(db, 'sessions');
    let sessions = rawSessions.filter((s) => s.source !== 'sim');
    let tracks = await idbGetAll<TrackDefinition>(db, 'custom_tracks');
    let gates = await idbGetAll<GateOverrideEntry>(db, 'gate_overrides');

    // Prune any legacy simulation sessions from IndexedDB/shadow storage
    if (sessions.length !== rawSessions.length) {
      await idbReplaceAll(db, 'sessions', sessions);
      saveShadowSessions(sessions);
    }

    // One-time import from legacy localStorage keys if IndexedDB stores are empty
    if (sessions.length === 0 && shadowSessions.length > 0) {
      const normalized = shadowSessions.map((s) => ({
        ...s,
        syncStatus: s.syncStatus ?? ('pending_sync' as const),
        isPublic: s.isPublic ?? true,
      }));
      await idbReplaceAll(db, 'sessions', normalized);
      sessions = normalized;
    }

    if (tracks.length === 0) {
      try {
        const rawTracks = localStorage.getItem(LEGACY_TRACKS_KEY);
        if (rawTracks) {
          const parsedTracks = JSON.parse(rawTracks) as TrackDefinition[];
          if (Array.isArray(parsedTracks) && parsedTracks.length > 0) {
            await idbReplaceAll(db, 'custom_tracks', parsedTracks);
            tracks = parsedTracks;
          }
        }
      } catch {
        // Ignore parse error
      }
    }

    if (gates.length === 0) {
      try {
        const rawGates = localStorage.getItem(LEGACY_GATES_KEY);
        if (rawGates) {
          const parsedGates = JSON.parse(rawGates) as Record<
            string,
            Omit<GateOverrideEntry, 'trackId'>
          >;
          const entries: GateOverrideEntry[] = Object.entries(parsedGates).map(
            ([trackId, ov]) => ({
              trackId,
              mode: ov.mode,
              gates: ov.gates,
              originLat: ov.originLat,
              originLon: ov.originLon,
            }),
          );
          if (entries.length > 0) {
            await idbReplaceAll(db, 'gate_overrides', entries);
            gates = entries;
          }
        }
      } catch {
        // Ignore parse error
      }
    }

    const sortedSessions = [...sessions].sort((a, b) =>
      b.createdAtIso.localeCompare(a.createdAtIso),
    );
    const gateMap: Record<string, GateOverrideEntry> = {};
    for (const g of gates) {
      gateMap[g.trackId] = g;
    }

    const metaRows = await idbGetAll<{ key: string; value: unknown }>(db, 'meta');
    const profileMeta = metaRows.find((m) => m.key === 'rider_profile')?.value as
      | RiderProfile
      | undefined;

    return {
      sessions: sortedSessions,
      customTracks: tracks,
      gateOverrides: gateMap,
      riderProfile: profileMeta ?? null,
      engine: 'IndexedDB',
    };
  } finally {
    db.close();
  }
}

export async function putSessionInDb(session: SavedSessionSummary): Promise<void> {
  if (session.source === 'sim') return;
  const db = await openMotoDatabase();
  if (!db) return;
  try {
    await idbPutOne(db, 'sessions', session);
  } finally {
    db.close();
  }
}

export async function replaceAllSessionsInDb(sessions: SavedSessionSummary[]): Promise<void> {
  const realSessions = sessions.filter((s) => s.source !== 'sim');
  const db = await openMotoDatabase();
  if (!db) return;
  try {
    await idbReplaceAll(db, 'sessions', realSessions);
  } finally {
    db.close();
  }
}

export async function deleteSessionFromDb(id: string): Promise<void> {
  const db = await openMotoDatabase();
  if (!db) return;
  try {
    await idbDeleteOne(db, 'sessions', id);
  } finally {
    db.close();
  }
}

export async function syncCustomTracksToDb(tracks: TrackDefinition[]): Promise<void> {
  const db = await openMotoDatabase();
  if (!db) return;
  try {
    await idbReplaceAll(db, 'custom_tracks', tracks);
  } finally {
    db.close();
  }
}

export async function putGateOverrideInDb(entry: GateOverrideEntry): Promise<void> {
  const db = await openMotoDatabase();
  if (!db) return;
  try {
    await idbPutOne(db, 'gate_overrides', entry);
  } finally {
    db.close();
  }
}

export async function deleteGateOverrideFromDb(trackId: string): Promise<void> {
  const db = await openMotoDatabase();
  if (!db) return;
  try {
    await idbDeleteOne(db, 'gate_overrides', trackId);
  } finally {
    db.close();
  }
}

export function buildLocalDatabaseStats(params: {
  engine: 'IndexedDB' | 'localStorage_fallback';
  sessions: SavedSessionSummary[];
  customTrackCount: number;
  gateOverrideCount: number;
}): LocalDatabaseStats {
  const { engine, sessions, customTrackCount, gateOverrideCount } = params;
  const realSessions = sessions.filter((s) => s.source !== 'sim');
  const lapCount = realSessions.reduce((acc, s) => acc + (s.lapCount || s.laps?.length || 0), 0);
  const pendingSyncCount = realSessions.filter((s) => s.syncStatus !== 'synced').length;
  const syncedCount = realSessions.filter((s) => s.syncStatus === 'synced').length;

  return {
    engine,
    dbName: MOTO_CHRONO_DB_NAME,
    sessionCount: realSessions.length,
    lapCount,
    customTrackCount,
    gateOverrideCount,
    pendingSyncCount,
    syncedCount,
  };
}
