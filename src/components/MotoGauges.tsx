import type { GTrailPoint } from '../hooks/useTelemetrySession';
import type { TelemetrySample } from '../types/telemetry';

interface MotoGaugesProps {
  sample: TelemetrySample | null;
  maxSpeedKmh: number;
  maxLeanLeftDeg: number;
  maxLeanRightDeg: number;
  gHistory: GTrailPoint[];
}

export function MotoGauges({
  sample,
  maxSpeedKmh,
  maxLeanLeftDeg,
  maxLeanRightDeg,
  gHistory,
}: MotoGaugesProps) {
  const speed = sample?.speedKmh ?? 0;
  const leanDeg = sample?.leanDeg ?? 0;
  const absLean = Math.abs(leanDeg);
  const latG = sample?.latG ?? 0;
  const longG = sample?.longG ?? 0;

  // Speed scale calibrated around typical ~75-90 km/h motorcycle track range
  const speedPct = Math.min(100, (speed / 90) * 100);

  // Friction circle scaling: 1.5 g = radius 38px in 100x100 viewBox
  const maxGScale = 1.5;
  const circleR = 38;
  const clampG = (g: number) => Math.max(-maxGScale, Math.min(maxGScale, g));
  const dotX = 50 + (clampG(latG) / maxGScale) * circleR;
  const dotY = 50 - (clampG(longG) / maxGScale) * circleR;

  const leanColor =
    absLean >= 36 ? '#EF4444' : absLean >= 22 ? '#FFFFFF' : '#A3A3A3';

  return (
    <section
      aria-label="Motorcycle telemetry gauges"
      className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
    >
      {/* 1. Ground Speed Card */}
      <div className="telemetry-panel flex flex-col justify-between rounded-xl p-3">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          <span>Speed</span>
          <span className="tabular-telemetry text-neutral-300">
            Vmax {maxSpeedKmh > 0 ? maxSpeedKmh.toFixed(1) : '--.-'}
          </span>
        </div>

        <div className="my-2 flex items-baseline gap-1.5">
          <span className="tabular-telemetry text-4xl font-extrabold leading-none text-white">
            {speed.toFixed(0)}
          </span>
          <span className="text-xs font-semibold uppercase text-neutral-400">km/h</span>
        </div>

        <div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-black ring-1 ring-neutral-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-neutral-500 via-white to-red-600 transition-[width] duration-75"
              style={{ width: `${speedPct}%` }}
            />
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-neutral-500 tabular-telemetry">
            <span>0</span>
            <span>45</span>
            <span>75+</span>
          </div>
        </div>
      </div>

      {/* 2. Motorcycle Lean Angle Bank Indicator */}
      <div className="telemetry-panel flex flex-col justify-between rounded-xl p-3">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          <span>Lean Angle</span>
          <span className="tabular-telemetry text-neutral-300">
            {leanDeg < -1 ? 'L' : leanDeg > 1 ? 'R' : 'CTR'}
          </span>
        </div>

        <div className="my-1 flex items-center justify-between gap-2">
          <svg viewBox="0 0 120 72" className="h-16 w-28 shrink-0" aria-hidden="true">
            {/* Protractor arc -50 to +50 deg */}
            <path
              d="M 16 56 A 44 44 0 0 1 104 56"
              fill="none"
              stroke="#262626"
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d="M 32 34 A 44 44 0 0 1 88 34"
              fill="none"
              stroke="#525252"
              strokeWidth="2"
              strokeDasharray="3 4"
            />
            {/* Rotating lean indicator */}
            <g transform={`translate(60, 56) rotate(${leanDeg})`}>
              {/* Rider/chassis centerline */}
              <line x1="0" y1="2" x2="0" y2="-38" stroke={leanColor} strokeWidth="4" strokeLinecap="round" />
              {/* Handlebar line */}
              <line x1="-14" y1="-22" x2="14" y2="-22" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
              {/* Tire contact */}
              <circle cx="0" cy="0" r="4.5" fill={leanColor} />
            </g>
            {/* Ground horizon */}
            <line x1="12" y1="58" x2="108" y2="58" stroke="#525252" strokeWidth="1.5" />
          </svg>

          <div className="text-right">
            <div
              className="tabular-telemetry text-3xl font-extrabold leading-none"
              style={{ color: leanColor }}
            >
              {absLean.toFixed(0)}°
            </div>
            <div className="mt-1.5 flex flex-col text-[10px] font-semibold text-neutral-400 tabular-telemetry">
              <span>MAX L {maxLeanLeftDeg.toFixed(0)}°</span>
              <span>MAX R {maxLeanRightDeg.toFixed(0)}°</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. G-Force Friction Circle (G-Ball) */}
      <div className="telemetry-panel flex flex-col justify-between rounded-xl p-3">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          <span>G-Ball (±1.5g)</span>
          <span className="tabular-telemetry text-neutral-300">
            {Math.hypot(latG, longG).toFixed(2)}g
          </span>
        </div>

        <div className="my-1 flex items-center justify-between gap-2">
          <svg viewBox="0 0 100 100" className="h-16 w-16 shrink-0" aria-hidden="true">
            <circle cx="50" cy="50" r="38" fill="#000000" stroke="#262626" strokeWidth="1.5" />
            <circle cx="50" cy="50" r="25.3" fill="none" stroke="#262626" strokeWidth="1" strokeDasharray="2 3" />
            <circle cx="50" cy="50" r="12.6" fill="none" stroke="#262626" strokeWidth="1" />
            <line x1="50" y1="10" x2="50" y2="90" stroke="#262626" strokeWidth="1" />
            <line x1="10" y1="50" x2="90" y2="50" stroke="#262626" strokeWidth="1" />

            {/* History trail */}
            {gHistory.map((pt, idx) => {
              const hx = 50 + (clampG(pt.latG) / maxGScale) * circleR;
              const hy = 50 - (clampG(pt.longG) / maxGScale) * circleR;
              const opacity = 0.12 + (idx / Math.max(1, gHistory.length)) * 0.45;
              return (
                <circle
                  key={idx}
                  cx={hx}
                  cy={hy}
                  r="2.2"
                  fill="#D4D4D4"
                  fillOpacity={opacity}
                />
              );
            })}

            {/* Live G dot */}
            <circle cx={dotX} cy={dotY} r="4.8" fill="#EF4444" stroke="#FFFFFF" strokeWidth="1.2" />
          </svg>

          <div className="flex flex-1 flex-col gap-1 text-right text-xs">
            <div>
              <div className="text-[10px] font-semibold uppercase text-neutral-400">
                {longG >= 0 ? 'Accel' : 'Brake'}
              </div>
              <div
                className={`tabular-telemetry font-bold ${
                  longG < -0.15
                    ? 'text-red-400'
                    : longG > 0.15
                      ? 'text-white'
                      : 'text-neutral-300'
                }`}
              >
                {longG >= 0 ? '+' : ''}
                {longG.toFixed(2)}g
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase text-neutral-400">Lateral</div>
              <div className="tabular-telemetry font-bold text-neutral-200">
                {latG >= 0 ? '+' : ''}
                {latG.toFixed(2)}g
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
