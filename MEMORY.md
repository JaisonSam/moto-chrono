# Project Memory: MotoChrono & Motorcycle Telemetry Logger

**Last updated:** 1 December 2026  
**Workspace:** `/Users/jaisappi/Developer/moto-chrono`  
**GitHub Repository:** `https://github.com/JaisonSam/moto-chrono`  
**Live Vercel App:** `https://moto-chrono.vercel.app`  
**Owner:** Jaison Sam  

---

## 1. Software Application: MotoChrono (Implemented)

A RaceChrono-inspired, mobile-first React + TypeScript + Vite PWA focused on **live motorcycle lap timing** and **rider progression quickview analytics**, styled in a high-contrast motorsport palette (pure black `#000000` background, neutral grey `.telemetry-panel` foreground surfaces, and white + racing red telemetry accents).

### Core Capabilities
1. **Live Lap Timing Dash (`Split`, `Dash`, `Map` views)**:
   - Sub-second forward gate-crossing detection (`detectGateCrossing` with linear interpolation and reverse-crossing rejection) in `src/engine/geo.ts`.
   - Stateful `LapTimerEngine` (`src/engine/lapTimer.ts`) managing `OUTLAP` arming, sector splits (`S1`, `S2`, `S3`), theoretical best lap, distance-indexed predictive `+/-` delta (`PredictiveDeltaBar.tsx`), and live best-lap ghost rider coordinates (`TrackMapCanvas.tsx`).
   - Motorcycle-specific telemetry gauges (`MotoGauges.tsx`): Speed (`0–90 km/h`, peaking ~75 km/h), SVG lean-angle bank indicator (`MAX L` / `MAX R`), and `±1.5g` G-Force friction circle (`G-Ball`) with trailing history.
   - Screen Wake Lock (`useWakeLock.ts`), local session persistence (`localStorage`), CSV/GPX/JSON export (`LapListDrawer.tsx`), and live **Drop S/F Gate** creation for open-road/custom tracks.

2. **Rider Progression Model & Quickview Dashboard (`Progress` view)**:
   - Implemented in `src/engine/progression.ts` (`computeRiderProgression`, `buildDistanceComparison`, `getTrackPersonalBestSummary`, `buildStintProgression`) and `src/engine/corners.ts` (`detectCornersFromLap`, `compareCorners`), invoked directly inside `LiveTimingSnapshot.progression`.
   - Tracks:
     - **Lap Validity & Outlap Toggles (`valid` / `isOutlap`)**: Excludes traffic/outlap/invalid laps from Best, Consistency, Pace Trend, and Sector stats while keeping them visible.
     - **Live Track PB Reference (`Session` vs `Track PB` toggle)**: Supports live predictive delta and ghost comparison from Lap 1 against the fastest saved lap on the active track.
     - **Session Gain (`First Valid → Best`)** & linear-regression pace trend (`improving` / `steady` / `fading`).
     - **Best vs. Theoretical Best** (`potentialGainMs` — time left on track).
     - **Repeatability / Consistency Score (`0–100`)**, standard deviation, and Top-3 lap spread.
     - **Cross-Stint Track Progression & All-Time Track PB** across saved stints and active session.
     - **Corner-by-Corner Auto-Detection & Comparison (`T1..Tn`)**: Entry/Apex/Exit speed, peak lean, and corner time delta (with trajectory-curvature fallback for GPS-only laps).
     - **Dual-Lap Racing Line Overlay (`TrackMapCanvas.tsx`)**: Overlays Reference Lap vs. Compare Lap traces and numbered corner apex markers (`T1`, `T2`, ...) on the track map.
     - **Sector Consistency & Gain Opportunity** identifying the weakest/highest-opportunity sector.
     - **Riding Confidence Gains (`First Valid → Best`)**: Peak lean angle, top speed `Vmax`, and max braking deceleration `G`.
     - **Distance-Aligned Lap Comparison (`buildDistanceComparison`)**: Overlays Time Delta, Speed Trace (`km/h`), and Cornering Lean Angle (`|deg|`) every 10 m between any Reference Lap and Compare Lap.

3. **Satellite Maps, Interactive Start/Finish Placement & Nearby Racetrack Finder**:
   - **Esri World Imagery Satellite Layer (`src/engine/mapTiles.ts`)**: Renders Web Mercator (`EPSG:3857`) satellite tiles behind the racing line, gates, corner apexes, ghost best-lap marker, and live rider chevron, with pan/zoom, `Center GPS`, `Satellite` / `Dark` toggle, and inverse `toLatLon()` click mapping.
   - **Interactive Map Gate Editor (`src/engine/gatePlacement.ts`, `TrackMapCanvas.tsx`)**: Tap **`Edit Gates`** on the map to place separate **`+ Start`**, **`+ Finish`**, **`+ S/F`**, and **`+ Sector`** points directly on the satellite map (auto-switching between `circuit` and `point_to_point` mode, auto-inferring road/track bearing, plus `±15°`/`Flip`/`Reset` controls and `localStorage` gate persistence).
   - **Verified Real-World Circuits (`src/engine/tracks.ts`)**: `Aruani Grid` (Bengaluru, 811 m), `Meco Kartopia` (Bengaluru, 1.16 km), `Kari Motor Speedway` (Coimbatore, 2.01 km), `CoASTT High Performance Centre` (Coimbatore, 3.80 km), `MMRT` (Chennai, 3.72 km), and `Nandi Hill Road Sprint` (1.36 km), built from actual OpenStreetMap track centerlines so lines align over satellite imagery.
   - **Find Nearby Tracks (`src/engine/trackDiscovery.ts`, `TrackSetupModal.tsx`)**: Uses GPS or city search (`Nominatim`) + `OSM API v0.6` raceway geometry extraction + `75 km/h` suitability tagging, persisting loaded tracks in `localStorage`.

4. **Sensor Sources Supported Today**:
   - **Simulated Bike Telemetry (`sim`)**: Physics-driven 10 Hz `MotorcycleSimulator` (`src/engine/simulator.ts`) modeling ~75 km/h top speed, cornering centripetal lean angles, braking/accel dynamics, and lap-to-lap pace variance across all built-in and discovered tracks.
   - **Live Phone GPS + Motion (`phone_gps`)**: Browser `navigator.geolocation.watchPosition` + optional `DeviceOrientationEvent` / `DeviceMotionEvent` (requires HTTPS on mobile browsers).
   - **Telemetry Replay (`esp32_import`)**: Loads exported `.gpx` or `.json` telemetry sessions.

5. **Database, Rider Accounts & Online Best-Timing Comparison**:
   - **Offline-First Local Storage (`src/db/indexedDb.ts`)**: Upgrades legacy 5 MB `localStorage` limits to **IndexedDB (`moto_chrono_db`)** across `sessions`, `custom_tracks`, `gate_overrides`, and `meta` stores with automatic legacy migration.
   - **Live Supabase Project (`moto-chrono`, `yflmgimhoedvssfuizid`, `ap-south-1`)**: PostgreSQL schema (`supabase/migrations/001_initial_schema.sql`, `002_harden_handle_new_user.sql`) + 7 seeded official circuits (`supabase/seed.sql`), `track_leaderboard` SQL view (`security_invoker = true`), Auth user-to-profile trigger, and Row-Level Security (RLS) verified live with zero security advisor warnings; connected via `.env.local` and Vercel env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).
   - **Rider Account & Online Standings (`RiderAccountModal.tsx`, `TrackLeaderboardView.tsx`, `src/engine/leaderboard.ts`)**: Manage `@handle`/bike profiles, email sign-up/sign-in, pending session upload queue, GPS-verified filtering, and head-to-head rival lap/sector/`Vmax`/lean comparisons (`Rivals` tab).

### Code Map (for Manual Edits in VS Code)
- `src/types/telemetry.ts` — Core telemetry, gate, lap, corner, stint, discovery, rider profile, leaderboard, and progression data types.
- `src/engine/geo.ts` — Local ENU projection, Haversine, gate crossing, polyline projection.
- `src/engine/lapTimer.ts` — Stateful lap & sector timing engine (`valid`/`isOutlap` filtering + `Track PB` reference).
- `src/engine/progression.ts` — Rider progression metrics, distance comparison, Track PB & multi-stint logic.
- `src/engine/leaderboard.ts` — Track standings ranking, PB merging, calibration preview benchmarks, and head-to-head comparisons.
- `src/engine/corners.ts` — Turn segmentation (`T1..Tn`) and corner-by-corner apex/lean/delta comparison.
- `src/engine/tracks.ts` — Real-world OSM circuits, longest-straight S/F placement, and custom open track definitions.
- `src/engine/mapTiles.ts` — Web Mercator projection, inverse `toLatLon()`, & Esri World Imagery tile cache.
- `src/engine/gatePlacement.ts` — Separate Start / Finish / S/F / Sector placement, bearing inference, and rotation.
- `src/engine/trackDiscovery.ts` — GPS/city nearby racetrack discovery & OSM `way` geometry importer.
- `src/engine/simulator.ts` — 10 Hz motorcycle physics simulator (~75 km/h target top speed).
- `src/db/indexedDb.ts` — IndexedDB database & legacy `localStorage` migration.
- `src/db/supabaseClient.ts` & `src/db/syncRepository.ts` — Supabase client, Auth, session sync, and cloud leaderboard queries.
- `src/hooks/useTelemetrySession.ts` — Session state, `sim` / `phone_gps` / replay loop, IndexedDB & Supabase persistence.
- `src/components/ProgressionDashboard.tsx` — Rider Progression Quickview Dashboard, corner table & SVG overlays.
- `src/components/TrackLeaderboardView.tsx` — Online standings table & head-to-head rider comparison view.
- `src/components/RiderAccountModal.tsx` — Rider account sign-in/up, bike profile, IndexedDB stats & Supabase sync config.
- `src/components/TrackMapCanvas.tsx` — High-DPI Satellite + Telemetry + Interactive Gate Editor Canvas.
- `supabase/migrations/001_initial_schema.sql` & `supabase/seed.sql` — PostgreSQL schema, triggers, RLS policies, and built-in tracks seed.

---

## 2. Planned Hardware: Tank-Mounted Motorcycle Telemetry Logger (Concept / Future Integration)

*Status: Concept and preliminary architecture only. No fabrication-ready schematic or PCB has been verified.*

### Objective & Division of Work
- Compact, battery-powered logger mounted on the motorcycle fuel tank.
- MCU acquires raw GNSS + IMU + PPS timestamps and writes reliably to microSD (**no sensor fusion on MCU**).
- Sensor fusion, calibration, filtering, lean-angle estimation, lap analysis, and video overlays run offline/post-ride on PC or mobile app.
- CAN/OBD integration is deferred (out of scope for v1).

### Preliminary Hardware Selections (Unverified Candidate BOM)
| Function | Preliminary Candidate | Notes |
| --- | --- | --- |
| MCU | Espressif `ESP32-C3-MINI-1-N4X` | Chosen for cost & on-demand Wi-Fi file download |
| GNSS | `u-blox MAX-M10S` | UART + TIMEPULSE/PPS, 5–10 Hz target |
| IMU | `TDK ICM-42688-P` | 6-axis accel + gyro via SPI, 1000 Hz target, ±16 g, ±2000 °/s |
| Storage | `microSD` (16–32 GB, SPI) | Requires worst-case write-stall buffering analysis |
| Battery / Power | ~1500 mAh 3.7 V protected LiPo, `TI BQ24074` charger, `TI TPS63070` 3.3 V buck-boost | USB-C 5 V input; never charge on tank / during refueling |
| Antenna / PCB | 25 × 25 mm ceramic patch, 2-layer FR-4 (~60 × 45 mm envelope) | Verify RF ground plane, tank detuning, and 2-layer vs 4-layer tradeoffs |

### Planned Raw Session Folder Format
```text
ride_YYYYMMDD_HHMMSS/
  metadata.json
  imu.bin        # 22-byte packed IMURecord (uint64 timestamp_us, int16 accel xyz, gyro xyz, temp)
  gnss.ubx       # u-blox UBX binary stream
  sync.bin       # PPS-to-MCU monotonic clock alignment events
```

### Critical Cautions Before Hardware/Firmware Implementation
1. Verify every `ESP32-C3-MINI-1` GPIO, strapping pin, ADC pin, and USB D+/D− circuit against official datasheets before schematics.
2. Verify `MAX-M10S`, `ICM-42688-P`, `BQ24074`, and `TPS63070` reference circuits from official manufacturer documentation.
3. Do not assume 25 Hz GNSS without verifying `MAX-M10S` datasheet/firmware; target 5–10 Hz.
4. Analyze microSD write-stall latency, RAM ring-buffer sizing, and SPI bus contention (`IMU` vs `microSD`).
5. Prototype on dev boards before finalizing custom KiCad schematic/PCB.

---

## 3. Recommended Next Integration Steps
1. **Binary Importer (`gnss.ubx` + `imu.bin` + `sync.bin`)**: Add a TypeScript decoder and sensor-fusion pipeline in `MotoChrono` so real logger folders can be dropped straight into the app.
2. **ESP32-C3 Wi-Fi Download Bridge**: Connect the app to the logger's on-demand Wi-Fi endpoint once firmware is ready.
3. **Hardware Prototyping & KiCad Verification**: Validate sensor acquisition and microSD buffering on dev boards, then produce a verified hierarchical KiCad schematic (`ERC`/`DRC` clean + datasheet review).
