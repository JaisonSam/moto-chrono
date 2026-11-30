# Agent Guidelines for MotoChrono

1. Read `MEMORY.md` before modifying telemetry models, gate crossing math, or hardware integration features.
2. Keep `src/engine/` pure TypeScript modules with deterministic unit tests in `src/engine/__tests__/`.
3. Never fabricate hardware connections or datasheet parameters; clearly separate live browser/simulation capabilities from planned `ESP32-C3` / `MAX-M10S` / `ICM-42688-P` logger features.
4. Always run `npm test && npm run build` after edits before pushing or deploying.
