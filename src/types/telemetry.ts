export type SensorSource = 'sim' | 'phone_gps' | 'esp32_import';

export function isDeviceConnectedSource(source: SensorSource): boolean {
  return source !== 'sim';
}

export type RecordingState = 'idle' | 'recording' | 'paused';

export type DashLayout = 'split' | 'progression' | 'leaderboard';

export type MapColorMode = 'speed' | 'lean' | 'sector';

export type MapLayerMode = 'satellite' | 'dark';

export type TrackCategory = 'karting' | 'circuit' | 'hillclimb' | 'custom';

export type TimingGateType = 'start_finish' | 'sector' | 'finish';

export interface TimingGate {
  id: string;
  label: string;
  type: TimingGateType;
  lat: number;
  lon: number;
  bearingDeg: number;
  widthMeters: number;
}

export interface TrackWaypoint {
  lat: number;
  lon: number;
  elevationM?: number;
}

export interface TrackDefinition {
  id: string;
  name: string;
  location: string;
  mode: 'circuit' | 'point_to_point';
  category?: TrackCategory;
  lengthMeters: number;
  originLat: number;
  originLon: number;
  centerline: TrackWaypoint[];
  gates: TimingGate[];
  isCustom?: boolean;
}

export interface DiscoveredTrackCandidate {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  distanceKm: number;
  lengthMeters?: number;
  category: TrackCategory;
  suitabilityLabel: string;
  builtinTrackId?: string;
  osmType?: 'way' | 'node' | 'relation';
  osmId?: number;
}

export interface TelemetrySample {
  timestampMs: number;
  lat: number;
  lon: number;
  speedKmh: number;
  bearingDeg: number;
  leanDeg: number; // negative = left lean, positive = right lean
  latG: number; // negative = left, positive = right
  longG: number; // positive = accel, negative = brake
  elevationM: number;
  accuracyM: number;
  satellites: number;
  gnssHz: number;
  imuHz: number;
}

export interface LocalPoint {
  x: number; // meters East of track origin
  y: number; // meters North of track origin
}

export interface LapReferencePoint {
  distM: number;
  elapsedMs: number;
  x: number;
  y: number;
  lat: number;
  lon: number;
  speedKmh: number;
  leanDeg: number;
}

export type SectorStatus = 'best' | 'improved' | 'slower' | 'neutral';

export interface SectorSplit {
  gateId: string;
  label: string;
  durationMs: number;
  splitElapsedMs: number;
  status: SectorStatus;
}

export interface LapRecord {
  lapNumber: number;
  lapTimeMs: number;
  startTimeMs: number;
  endTimeMs: number;
  valid: boolean;
  isOutlap: boolean;
  sectorMs: number[];
  maxSpeedKmh: number;
  avgSpeedKmh: number;
  maxLeanLeftDeg: number;
  maxLeanRightDeg: number;
  maxBrakeG: number;
  maxAccelG: number;
  samples: LapReferencePoint[];
}

export interface GhostPosition {
  lat: number;
  lon: number;
  speedKmh: number;
  leanDeg: number;
}

export type PaceTrend = 'improving' | 'steady' | 'fading' | 'insufficient';

export type ReferenceMode = 'session_best' | 'track_pb' | 'manual';

export interface LapProgressionEntry {
  lapNumber: number;
  lapTimeMs: number;
  valid: boolean;
  isOutlap: boolean;
  deltaToBestMs: number | null;
  deltaToPrevMs: number | null;
  deltaToFirstMs: number | null;
  maxSpeedKmh: number;
  maxLeanDeg: number;
  maxBrakeG: number;
}

export interface SectorProgression {
  sectorIndex: number;
  label: string;
  firstMs: number | null;
  latestMs: number | null;
  bestMs: number | null;
  avgMs: number | null;
  potentialGainMs: number | null; // avgMs - bestMs (repeatability gap)
  improvementMs: number | null; // bestMs - firstMs (negative = faster)
}

export interface RiderProgressionMetrics {
  validLapCount: number;
  paceTrend: PaceTrend;
  slopeMsPerLap: number | null;
  sessionGainMs: number | null; // bestLapMs - firstValidLapMs (negative = faster)
  sessionGainPct: number | null;
  consistencyScore: number | null; // 0..100
  lapSpreadMs: number | null; // std dev across valid laps
  top3SpreadMs: number | null; // best vs 3rd-best lap
  potentialGainMs: number | null; // bestLapMs - theoreticalBestMs
  weakestSectorIndex: number | null;
  leanProgressionDeg: number | null; // bestLapMaxLean - firstValidMaxLean
  speedProgressionKmh: number | null; // bestLapVmax - firstValidVmax
  brakeProgressionG: number | null; // bestLapMaxBrake - firstValidMaxBrake
  lapEntries: LapProgressionEntry[];
  sectors: SectorProgression[];
}

export interface CornerSegmentAnalysis {
  cornerIndex: number;
  label: string;
  direction: 'L' | 'R';
  startDistM: number;
  apexDistM: number;
  endDistM: number;
  apexLat: number;
  apexLon: number;
  entrySpeedKmh: number;
  apexSpeedKmh: number;
  exitSpeedKmh: number;
  peakLeanDeg: number;
  durationMs: number;
}

export interface CornerComparisonRow {
  cornerIndex: number;
  label: string;
  direction: 'L' | 'R';
  apexDistM: number;
  apexLat: number;
  apexLon: number;
  refApexSpeedKmh: number;
  cmpApexSpeedKmh: number;
  apexSpeedDeltaKmh: number;
  refPeakLeanDeg: number;
  cmpPeakLeanDeg: number;
  leanDeltaDeg: number;
  refDurationMs: number;
  cmpDurationMs: number;
  timeDeltaMs: number; // cmpDurationMs - refDurationMs (negative = faster)
}

export interface StintProgressionEntry {
  id: string;
  label: string;
  createdAtIso: string;
  isCurrentSession: boolean;
  bestLapMs: number | null;
  validLapCount: number;
  consistencyScore: number | null;
  maxSpeedKmh: number;
  maxLeanDeg: number;
  deltaToPrevStintMs: number | null;
}

export interface DistanceComparisonPoint {
  distM: number;
  deltaMs: number; // compareElapsedMs - refElapsedMs (negative = compare lap faster)
  refSpeedKmh: number;
  compareSpeedKmh: number;
  refLeanDeg: number;
  compareLeanDeg: number;
}

export interface LiveTimingSnapshot {
  currentLapNumber: number;
  isArmed: boolean;
  currentLapStartMs: number | null;
  currentLapElapsedMs: number;
  currentSectorIndex: number;
  currentSectorStartMs: number | null;
  completedSectorsInLap: SectorSplit[];
  deltaMs: number | null;
  predictedLapMs: number | null;
  bestLapNumber: number | null;
  bestLapMs: number | null;
  referenceLapNumber: number | null;
  referenceLabel: string | null;
  referenceMode: ReferenceMode;
  trackPbAvailable: boolean;
  lastLapMs: number | null;
  theoreticalBestMs: number | null;
  bestSectorMs: Array<number | null>;
  ghostPosition: GhostPosition | null;
  currentLapMaxLeanLeftDeg: number;
  currentLapMaxLeanRightDeg: number;
  currentLapMaxSpeedKmh: number;
  laps: LapRecord[];
  progression: RiderProgressionMetrics;
}

export type SessionSyncStatus = 'local_only' | 'pending_sync' | 'synced';

export interface SavedSessionSummary {
  id: string;
  userId?: string | null;
  sessionLabel?: string;
  createdAtIso: string;
  updatedAtIso?: string;
  trackId: string;
  trackName: string;
  source: SensorSource;
  isPublic?: boolean;
  syncStatus?: SessionSyncStatus;
  bestLapMs: number | null;
  theoreticalBestMs?: number | null;
  consistencyScore?: number | null;
  lapCount: number;
  validLapCount?: number;
  maxSpeedKmh: number;
  maxLeanDeg: number;
  laps: LapRecord[];
  progression?: RiderProgressionMetrics;
}

export type CloudMode = 'supabase' | 'local_offline';

export interface RiderProfile {
  id: string;
  handle: string;
  displayName: string;
  bikeName: string;
  bikeClass: string;
  homeCity: string;
  email?: string | null;
  isLocalDraft?: boolean;
}

export interface LeaderboardEntry {
  entryId: string;
  trackId: string;
  userId: string;
  riderHandle: string;
  displayName: string;
  bikeName: string;
  bikeClass: string;
  sessionId: string;
  bestLapMs: number;
  sectorMs: number[];
  theoreticalBestMs: number | null;
  maxSpeedKmh: number;
  maxLeanDeg: number;
  maxBrakeG?: number;
  source: SensorSource;
  isVerifiedGps: boolean;
  achievedAtIso: string;
  isCurrentUser: boolean;
  isPreviewBenchmark?: boolean;
  referenceSamples?: LapReferencePoint[];
}

export interface RankedLeaderboardEntry extends LeaderboardEntry {
  rank: number;
  gapToP1Ms: number;
  deltaToUserBestMs: number | null;
}

export interface LocalDatabaseStats {
  engine: 'IndexedDB' | 'localStorage_fallback';
  dbName: string;
  sessionCount: number;
  lapCount: number;
  customTrackCount: number;
  gateOverrideCount: number;
  pendingSyncCount: number;
  syncedCount: number;
}

export interface HardwareTelemetrySpec {
  mcu: string;
  gnss: string;
  imu: string;
  storage: string;
  targetGnssHz: string;
  targetImuHz: number;
  imuRecordBytes: number;
  batteryVoltageV: number;
  batteryPercent: number;
  sdFreeGb: number;
  sessionFolder: string;
}
