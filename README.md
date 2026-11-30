# MotoChrono — Motorcycle Lap Timing & Rider Progression App

A RaceChrono-inspired, mobile-first React + TypeScript + Vite PWA for motorcycle lap timing, live predictive delta, lean/G-force telemetry, and rider progression analytics — built alongside a planned ESP32-C3 + u-blox MAX-M10S + TDK ICM-42688-P tank-mounted logger (see `MEMORY.md`).

- **Live App (Vercel):** https://moto-chrono.vercel.app
- **Repository (GitHub):** https://github.com/JaisonSam/moto-chrono
- **VS Code Workspace:** Open `moto-chrono.code-workspace` or the folder `/Users/jaisappi/Developer/moto-chrono` in VS Code.

## Features

- **Live Lap Timing Dash**: Giant tabular lap timer, `OUTLAP` arming, center-zeroed `±2.50s` predictive delta bar, predicted lap time, Best/Last/Theoretical Best, and live `S1`/`S2`/`S3` sector splits.
- **Rider Progression Quickview (`Progress` tab)**: Session gain (`L1 → Best`), pace trend slope, consistency score (`0–100`), time left on track (`Best − Theoretical`), weakest-sector coaching callout, technique gains (lean angle, `Vmax`, braking G), Track PB tracking, and distance-aligned Time Delta / Speed / Lean comparison charts.
- **Motorcycle Gauges**: `0–90 km/h` speedometer (`Vmax` hold), SVG lean-angle bank indicator (`MAX L` / `MAX R`), and `±1.5g` friction circle (`G-Ball`).
- **Interactive Track Map**: Speed/lean-colored telemetry trace, `S/F` and sector gate lines, live rider heading chevron, best-lap ghost dot, and **Drop S/F** gate placement.
- **Data & Export**: Built-in ~75 km/h 10 Hz physics simulator, live Browser/Phone GPS + Motion sensor support, `.gpx`/`.json` log replay, `localStorage` session history, and CSV / GPX / JSON export.

## Local Development in VS Code

```bash
npm install
npm run dev       # Starts Vite dev server
npm test          # Runs Vitest suite
npm run build     # Typechecks (tsc -b) and builds production bundle into dist/
```

### Key Files to Edit
- `src/engine/tracks.ts` — Add or customize circuits and timing gates.
- `src/engine/simulator.ts` — Tune simulated bike speed (`TOP_SPEED_KMH`) and corner grip physics.
- `src/engine/progression.ts` — Customize consistency scoring, pace trend thresholds, and distance comparison sampling.
- `src/components/ProgressionDashboard.tsx` — Edit the Rider Progression charts and KPI cards.
- `src/components/LapTimerHero.tsx` & `src/components/MotoGauges.tsx` — Customize the live dash layout and gauges.
