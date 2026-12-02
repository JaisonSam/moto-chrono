import type {
  LapReferencePoint,
  LeaderboardEntry,
  RiderProfile,
  SavedSessionSummary,
  SensorSource,
  TrackDefinition,
} from '../types/telemetry';
import { getSupabaseClient } from './supabaseClient';

interface LeaderboardViewRow {
  entry_id: string;
  track_id: string;
  user_id: string;
  rider_handle: string;
  display_name: string;
  bike_name: string;
  bike_class: string;
  session_id: string;
  best_lap_ms: number;
  sector_ms: number[] | null;
  theoretical_best_ms: number | null;
  max_speed_kmh: number;
  max_lean_deg: number;
  max_brake_g: number | null;
  source: SensorSource;
  is_verified_gps: boolean;
  reference_samples: LapReferencePoint[] | null;
  achieved_at_iso: string;
}

function compactReferenceTrace(samples: LapReferencePoint[]): LapReferencePoint[] {
  if (samples.length <= 160) return samples;
  const step = Math.ceil(samples.length / 160);
  const out: LapReferencePoint[] = [];
  for (let i = 0; i < samples.length; i += step) {
    out.push(samples[i]);
  }
  const last = samples[samples.length - 1];
  if (out[out.length - 1] !== last) out.push(last);
  return out;
}

export async function fetchCurrentCloudUser(): Promise<RiderProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data: sessionData, error: sessionErr } = await client.auth.getUser();
  if (sessionErr || !sessionData.user) return null;

  const user = sessionData.user;
  const { data: prof } = await client
    .from('profiles')
    .select('id, handle, display_name, bike_name, bike_class, home_city')
    .eq('id', user.id)
    .maybeSingle();

  return {
    id: user.id,
    handle: prof?.handle || (user.email ? user.email.split('@')[0] : 'rider'),
    displayName: prof?.display_name || user.email?.split('@')[0] || 'Rider',
    bikeName: prof?.bike_name || '',
    bikeClass: prof?.bike_class || 'MiniMoto / Street',
    homeCity: prof?.home_city || '',
    email: user.email ?? null,
    isLocalDraft: false,
  };
}

export async function signUpWithSupabase(params: {
  email: string;
  password: string;
  handle: string;
  displayName: string;
  bikeName: string;
  bikeClass: string;
  homeCity: string;
}): Promise<{ profile: RiderProfile | null; message: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { profile: null, message: 'Supabase project URL & Anon Key are not configured yet.' };
  }

  const cleanHandle = params.handle.trim().replace(/[^a-zA-Z0-9_]/g, '') || 'rider';
  const { data, error } = await client.auth.signUp({
    email: params.email.trim(),
    password: params.password,
    options: {
      data: {
        handle: cleanHandle,
        display_name: params.displayName.trim() || cleanHandle,
        bike_name: params.bikeName.trim(),
      },
    },
  });

  if (error) {
    return { profile: null, message: error.message };
  }

  if (!data.user) {
    return {
      profile: null,
      message: 'Check your email inbox to confirm your MotoChrono rider account.',
    };
  }

  if (data.session) {
    await client.from('profiles').upsert({
      id: data.user.id,
      handle: cleanHandle,
      display_name: params.displayName.trim() || cleanHandle,
      bike_name: params.bikeName.trim(),
      bike_class: params.bikeClass.trim() || 'MiniMoto / Street',
      home_city: params.homeCity.trim(),
    });
  }

  const profile: RiderProfile = {
    id: data.session ? data.user.id : 'local_rider',
    handle: data.session ? cleanHandle : 'rider_local',
    displayName: data.session ? params.displayName.trim() || cleanHandle : 'Local Rider',
    bikeName: params.bikeName.trim(),
    bikeClass: params.bikeClass.trim() || 'MiniMoto / Street',
    homeCity: params.homeCity.trim(),
    email: data.user.email ?? params.email.trim(),
    isLocalDraft: !data.session,
  };

  return {
    profile,
    message: data.session
      ? 'Rider account created and signed in.'
      : 'Account created — check your email to confirm before signing in.',
  };
}

export async function signInWithSupabase(params: {
  email: string;
  password: string;
}): Promise<{ profile: RiderProfile | null; message: string }> {
  const client = getSupabaseClient();
  if (!client) {
    return { profile: null, message: 'Supabase is not configured yet.' };
  }

  const { error } = await client.auth.signInWithPassword({
    email: params.email.trim(),
    password: params.password,
  });

  if (error) {
    return { profile: null, message: error.message };
  }

  const profile = await fetchCurrentCloudUser();
  return {
    profile,
    message: profile ? `Signed in as @${profile.handle}` : 'Signed in.',
  };
}

export async function signOutFromSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

export async function upsertCloudRiderProfile(
  profile: RiderProfile,
): Promise<{ ok: boolean; error?: string }> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase not configured' };

  const { error } = await client.from('profiles').upsert({
    id: profile.id,
    handle: profile.handle.trim().replace(/[^a-zA-Z0-9_]/g, '') || 'rider',
    display_name: profile.displayName.trim(),
    bike_name: profile.bikeName.trim(),
    bike_class: profile.bikeClass.trim(),
    home_city: profile.homeCity.trim(),
  });

  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function ensureCloudTrackRow(
  track: TrackDefinition,
  userId?: string,
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  await client.from('tracks').upsert(
    {
      id: track.id,
      name: track.name,
      location: track.location,
      mode: track.mode,
      category: track.category ?? 'circuit',
      length_meters: Math.max(0, Math.round(Number(track.lengthMeters) || 0)),
      origin_lat: track.originLat,
      origin_lon: track.originLon,
      centerline: track.centerline.slice(0, 300),
      default_gates: track.gates,
      is_official: !track.isCustom,
      created_by: track.isCustom ? userId ?? null : null,
    },
    { onConflict: 'id', ignoreDuplicates: true },
  );
}

export async function syncTrackGatesToCloud(
  userId: string,
  track: TrackDefinition,
): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;

  await ensureCloudTrackRow(track, userId);
  await client.from('user_track_gates').upsert(
    {
      user_id: userId,
      track_id: track.id,
      mode: track.mode,
      origin_lat: track.originLat,
      origin_lon: track.originLon,
      gates: track.gates,
    },
    { onConflict: 'user_id,track_id' },
  );
}

function toPositiveIntOrNull(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded > 0 ? rounded : null;
}

export function buildCloudSessionPayload(session: SavedSessionSummary, userId: string) {
  const rawConsistency = session.consistencyScore ?? session.progression?.consistencyScore;
  const consistencyScore =
    typeof rawConsistency === 'number' && Number.isFinite(rawConsistency)
      ? Math.max(0, Math.min(100, Math.round(rawConsistency)))
      : null;

  return {
    id: session.id,
    user_id: userId,
    track_id: session.trackId,
    track_name: session.trackName,
    session_label: session.sessionLabel ?? null,
    source: session.source,
    is_public: session.isPublic ?? true,
    best_lap_ms: toPositiveIntOrNull(session.bestLapMs),
    theoretical_best_ms: toPositiveIntOrNull(session.theoreticalBestMs),
    consistency_score: consistencyScore,
    lap_count: Math.max(0, Math.round(session.lapCount)),
    valid_lap_count: Math.max(0, Math.round(session.validLapCount ?? session.lapCount)),
    max_speed_kmh: Number.isFinite(session.maxSpeedKmh) ? session.maxSpeedKmh : 0,
    max_lean_deg: Number.isFinite(session.maxLeanDeg) ? session.maxLeanDeg : 0,
    progression: session.progression ?? null,
    created_at: session.createdAtIso,
  };
}

export function buildCloudLapPayloads(session: SavedSessionSummary, userId: string) {
  return session.laps.map((lap) => ({
    session_id: session.id,
    user_id: userId,
    track_id: session.trackId,
    lap_number: Math.max(1, Math.round(lap.lapNumber)),
    lap_time_ms: Math.max(1, Math.round(lap.lapTimeMs)),
    valid: lap.valid !== false,
    is_outlap: Boolean(lap.isOutlap),
    sector_ms: Array.isArray(lap.sectorMs)
      ? lap.sectorMs
          .filter((s) => typeof s === 'number' && Number.isFinite(s))
          .map((s) => Math.max(0, Math.round(s)))
      : [],
    max_speed_kmh: Number.isFinite(lap.maxSpeedKmh) ? lap.maxSpeedKmh : 0,
    avg_speed_kmh: Number.isFinite(lap.avgSpeedKmh) ? lap.avgSpeedKmh : 0,
    max_lean_left_deg: Number.isFinite(lap.maxLeanLeftDeg) ? lap.maxLeanLeftDeg : 0,
    max_lean_right_deg: Number.isFinite(lap.maxLeanRightDeg) ? lap.maxLeanRightDeg : 0,
    max_brake_g: Number.isFinite(lap.maxBrakeG) ? lap.maxBrakeG : 0,
    max_accel_g: Number.isFinite(lap.maxAccelG) ? lap.maxAccelG : 0,
    samples: compactReferenceTrace(lap.samples ?? []),
  }));
}

export async function syncSessionToCloud(params: {
  session: SavedSessionSummary;
  userId: string;
  track?: TrackDefinition;
}): Promise<{ ok: boolean; error?: string }> {
  const { session, userId, track } = params;
  if (session.source === 'sim') {
    return { ok: false, error: 'Simulation sessions are not stored or uploaded.' };
  }
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Supabase not configured' };

  const fallbackTrack: TrackDefinition = track ?? {
    id: session.trackId,
    name: session.trackName || session.trackId,
    location: 'Synced Session Track',
    mode: 'circuit',
    category: 'custom',
    lengthMeters: 0,
    originLat: 0,
    originLon: 0,
    centerline: [],
    gates: [],
    isCustom: true,
  };
  await ensureCloudTrackRow(fallbackTrack, userId);

  const { error: sessErr } = await client
    .from('sessions')
    .upsert(buildCloudSessionPayload(session, userId), { onConflict: 'id' });

  if (sessErr) {
    return { ok: false, error: sessErr.message };
  }

  if (session.laps.length > 0) {
    const lapRows = buildCloudLapPayloads(session, userId);

    const { error: lapsErr } = await client
      .from('laps')
      .upsert(lapRows, { onConflict: 'session_id,lap_number' });

    if (lapsErr) {
      return { ok: false, error: lapsErr.message };
    }
  }

  return { ok: true };
}

export async function fetchTrackLeaderboardFromCloud(params: {
  trackId: string;
  verifiedOnly: boolean;
  currentUserId?: string;
}): Promise<{ entries: LeaderboardEntry[]; error?: string }> {
  const { trackId, verifiedOnly, currentUserId } = params;
  const client = getSupabaseClient();
  if (!client) return { entries: [] };

  let query = client
    .from('track_leaderboard')
    .select(
      'entry_id, track_id, user_id, rider_handle, display_name, bike_name, bike_class, session_id, best_lap_ms, sector_ms, theoretical_best_ms, max_speed_kmh, max_lean_deg, max_brake_g, source, is_verified_gps, reference_samples, achieved_at_iso',
    )
    .eq('track_id', trackId)
    .order('best_lap_ms', { ascending: true })
    .limit(50);

  if (verifiedOnly) {
    query = query.eq('is_verified_gps', true);
  }

  const { data, error } = await query;
  if (error || !data) {
    return { entries: [], error: error?.message };
  }

  const rows = data as LeaderboardViewRow[];
  return {
    entries: rows.map((row) => ({
      entryId: row.entry_id,
      trackId: row.track_id,
      userId: row.user_id,
      riderHandle: row.rider_handle,
      displayName: row.display_name || row.rider_handle,
      bikeName: row.bike_name || 'Motorcycle',
      bikeClass: row.bike_class || 'Open',
      sessionId: row.session_id,
      bestLapMs: row.best_lap_ms,
      sectorMs: Array.isArray(row.sector_ms) ? row.sector_ms : [],
      theoreticalBestMs: row.theoretical_best_ms,
      maxSpeedKmh: row.max_speed_kmh,
      maxLeanDeg: row.max_lean_deg,
      maxBrakeG: row.max_brake_g ?? undefined,
      source: row.source,
      isVerifiedGps: row.is_verified_gps,
      achievedAtIso: row.achieved_at_iso,
      isCurrentUser: Boolean(currentUserId && row.user_id === currentUserId),
      isPreviewBenchmark: false,
      referenceSamples: Array.isArray(row.reference_samples) ? row.reference_samples : undefined,
    })),
  };
}
