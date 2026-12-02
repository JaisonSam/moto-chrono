-- MotoChrono Official Database Schema (Supabase PostgreSQL + Auth + RLS)
-- Stores rider accounts, circuits/routes, custom Start/Finish/Sector gates,
-- telemetry sessions, individual laps, and powers online best-timing comparisons.

create extension if not exists pgcrypto;

-- 1. Rider Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text unique not null check (char_length(handle) between 2 and 32),
  display_name text not null default '',
  bike_name text not null default '',
  bike_class text not null default 'Street / MiniMoto',
  home_city text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Circuits & Road Segments
create table if not exists public.tracks (
  id text primary key,
  name text not null,
  location text not null default '',
  mode text not null check (mode in ('circuit', 'point_to_point')),
  category text not null default 'circuit' check (category in ('karting', 'circuit', 'hillclimb', 'custom')),
  length_meters integer not null default 0,
  origin_lat double precision not null,
  origin_lon double precision not null,
  centerline jsonb not null default '[]'::jsonb,
  default_gates jsonb not null default '[]'::jsonb,
  is_official boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 3. Per-Rider Timing Gates (separate Start / Finish / S/F / Sector lines)
create table if not exists public.user_track_gates (
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_id text not null references public.tracks(id) on delete cascade,
  mode text not null check (mode in ('circuit', 'point_to_point')),
  origin_lat double precision not null,
  origin_lon double precision not null,
  gates jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, track_id)
);

-- 4. Recorded Riding Sessions
create table if not exists public.sessions (
  id text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_id text not null references public.tracks(id) on delete restrict,
  track_name text not null,
  session_label text,
  source text not null check (source in ('sim', 'phone_gps', 'esp32_import')),
  is_public boolean not null default true,
  best_lap_ms integer check (best_lap_ms is null or best_lap_ms > 0),
  theoretical_best_ms integer check (theoretical_best_ms is null or theoretical_best_ms > 0),
  consistency_score integer check (consistency_score is null or (consistency_score between 0 and 100)),
  lap_count integer not null default 0,
  valid_lap_count integer not null default 0,
  max_speed_kmh real not null default 0,
  max_lean_deg real not null default 0,
  hardware_meta jsonb not null default '{}'::jsonb,
  progression jsonb,
  created_at timestamptz not null default now()
);

-- 5. Individual Laps & Distance-Aligned Comparison Traces
create table if not exists public.laps (
  id uuid primary key default gen_random_uuid(),
  session_id text not null references public.sessions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  track_id text not null references public.tracks(id) on delete restrict,
  lap_number integer not null check (lap_number > 0),
  lap_time_ms integer not null check (lap_time_ms > 0),
  valid boolean not null default true,
  is_outlap boolean not null default false,
  sector_ms integer[] not null default '{}',
  max_speed_kmh real not null default 0,
  avg_speed_kmh real not null default 0,
  max_lean_left_deg real not null default 0,
  max_lean_right_deg real not null default 0,
  max_brake_g real not null default 0,
  max_accel_g real not null default 0,
  samples jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, lap_number)
);

-- Indexes for fast track leaderboards and rider history lookups
create index if not exists idx_laps_leaderboard
  on public.laps (track_id, valid, is_outlap, lap_time_ms asc);

create index if not exists idx_laps_user_track
  on public.laps (user_id, track_id, lap_time_ms asc);

create index if not exists idx_sessions_user_created
  on public.sessions (user_id, created_at desc);

create index if not exists idx_sessions_track_public
  on public.sessions (track_id, is_public, best_lap_ms asc);

create index if not exists idx_tracks_created_by
  on public.tracks (created_by) where created_by is not null;

create index if not exists idx_user_track_gates_track
  on public.user_track_gates (track_id);

-- 6. Online Track Leaderboard View (Fastest valid non-outlap per rider per track)
create or replace view public.track_leaderboard
with (security_invoker = true)
as
select distinct on (l.track_id, l.user_id)
  l.id::text as entry_id,
  l.track_id,
  l.user_id,
  p.handle as rider_handle,
  p.display_name,
  p.bike_name,
  p.bike_class,
  l.session_id,
  l.lap_time_ms as best_lap_ms,
  l.sector_ms,
  s.theoretical_best_ms,
  l.max_speed_kmh,
  greatest(l.max_lean_left_deg, l.max_lean_right_deg) as max_lean_deg,
  l.max_brake_g,
  s.source,
  (s.source in ('phone_gps', 'esp32_import')) as is_verified_gps,
  l.samples as reference_samples,
  l.created_at as achieved_at_iso
from public.laps l
join public.sessions s on s.id = l.session_id
join public.profiles p on p.id = l.user_id
where l.valid = true
  and l.is_outlap = false
  and s.is_public = true
order by l.track_id, l.user_id, l.lap_time_ms asc, l.created_at asc;

-- 7. Automatic updated_at & Auth user -> profile provisioning
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace trigger trg_user_track_gates_updated_at
  before update on public.user_track_gates
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  base_handle text;
  chosen_handle text;
  final_handle text;
begin
  chosen_handle := nullif(regexp_replace(coalesce(new.raw_user_meta_data->>'handle', ''), '[^a-zA-Z0-9_]', '', 'g'), '');
  if chosen_handle is not null and (char_length(chosen_handle) < 2 or exists (select 1 from public.profiles where handle = chosen_handle)) then
    chosen_handle := null;
  end if;

  base_handle := coalesce(
    chosen_handle,
    nullif(regexp_replace(split_part(coalesce(new.email, 'rider'), '@', 1), '[^a-zA-Z0-9_]', '', 'g'), ''),
    'rider'
  );
  if char_length(base_handle) < 2 then
    base_handle := 'rider';
  end if;
  final_handle := coalesce(chosen_handle, left(base_handle, 24) || '_' || left(replace(new.id::text, '-', ''), 6));

  insert into public.profiles (id, handle, display_name, bike_name)
  values (
    new.id,
    final_handle,
    coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(coalesce(new.email, 'Rider'), '@', 1)),
    coalesce(new.raw_user_meta_data->>'bike_name', '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 8. Row-Level Security (RLS)
alter table public.profiles enable row level security;
alter table public.tracks enable row level security;
alter table public.user_track_gates enable row level security;
alter table public.sessions enable row level security;
alter table public.laps enable row level security;

-- Profiles: public read for rider comparisons; owner manages insert/update/delete
create policy "Profiles are viewable by everyone"
  on public.profiles for select using (true);

create policy "Users insert own profile"
  on public.profiles for insert
  with check ((select auth.uid()) = id);

create policy "Users update own profile"
  on public.profiles for update
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "Users delete own profile"
  on public.profiles for delete
  using ((select auth.uid()) = id);

-- Tracks: viewable by everyone; signed-in riders can register custom tracks
create policy "Tracks are viewable by everyone"
  on public.tracks for select using (true);

create policy "Authenticated users can insert tracks"
  on public.tracks for insert
  with check ((select auth.uid()) is not null);

create policy "Owners can update their custom tracks"
  on public.tracks for update
  using ((select auth.uid()) = created_by and is_official = false)
  with check ((select auth.uid()) = created_by);

-- User custom gates: private to owner
create policy "Users manage own track gates"
  on public.user_track_gates for all
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Sessions: owners manage writes; public sessions readable for online rider comparisons
create policy "Public sessions and own sessions are readable"
  on public.sessions for select
  using (is_public = true or (select auth.uid()) = user_id);

create policy "Users insert own sessions"
  on public.sessions for insert
  with check ((select auth.uid()) = user_id);

create policy "Users update own sessions"
  on public.sessions for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete own sessions"
  on public.sessions for delete
  using ((select auth.uid()) = user_id);

-- Laps: readable if own lap or belongs to a public session; writable only by owner
create policy "Public laps and own laps are readable"
  on public.laps for select
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.sessions s
      where s.id = session_id and s.is_public = true
    )
  );

create policy "Users insert own laps"
  on public.laps for insert
  with check ((select auth.uid()) = user_id);

create policy "Users update own laps"
  on public.laps for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users delete own laps"
  on public.laps for delete
  using ((select auth.uid()) = user_id);

grant select on public.track_leaderboard to anon, authenticated;
