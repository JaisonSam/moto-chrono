import type { LapRecord, TrackDefinition } from '../types/telemetry';

export function formatLapTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--:--.--';
  }
  const totalCentis = Math.round(ms / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatSectorTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--.--';
  }
  const totalCentis = Math.round(ms / 10);
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  if (totalSeconds >= 60) {
    return formatLapTime(ms);
  }
  return `${String(totalSeconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export function formatDelta(deltaMs: number | null | undefined): string {
  if (deltaMs === null || deltaMs === undefined || !Number.isFinite(deltaMs)) {
    return '±0.00';
  }
  const sign = deltaMs > 5 ? '+' : deltaMs < -5 ? '−' : '±';
  const absSec = Math.abs(deltaMs) / 1000;
  return `${sign}${absSec.toFixed(2)}`;
}

export function exportLapsToCsv(track: TrackDefinition, laps: LapRecord[]): string {
  const header = [
    'track',
    'lap_number',
    'lap_time_ms',
    'lap_time',
    's1_ms',
    's2_ms',
    's3_ms',
    'max_speed_kmh',
    'avg_speed_kmh',
    'max_lean_left_deg',
    'max_lean_right_deg',
    'max_brake_g',
    'max_accel_g',
  ].join(',');

  const rows = laps.map((lap) =>
    [
      `"${track.name.replace(/"/g, '""')}"`,
      lap.lapNumber,
      Math.round(lap.lapTimeMs),
      formatLapTime(lap.lapTimeMs),
      lap.sectorMs[0] !== undefined ? Math.round(lap.sectorMs[0]) : '',
      lap.sectorMs[1] !== undefined ? Math.round(lap.sectorMs[1]) : '',
      lap.sectorMs[2] !== undefined ? Math.round(lap.sectorMs[2]) : '',
      lap.maxSpeedKmh.toFixed(1),
      lap.avgSpeedKmh.toFixed(1),
      lap.maxLeanLeftDeg.toFixed(1),
      lap.maxLeanRightDeg.toFixed(1),
      lap.maxBrakeG.toFixed(2),
      lap.maxAccelG.toFixed(2),
    ].join(','),
  );

  return [header, ...rows].join('\n');
}

export function exportLapsToGpx(track: TrackDefinition, laps: LapRecord[]): string {
  const trkpts = laps
    .flatMap((lap) =>
      lap.samples.map((pt) => {
        const iso = new Date(lap.startTimeMs + pt.elapsedMs).toISOString();
        return `      <trkpt lat="${pt.lat.toFixed(7)}" lon="${pt.lon.toFixed(7)}">
        <time>${iso}</time>
        <extensions>
          <speed_kmh>${pt.speedKmh.toFixed(2)}</speed_kmh>
          <lean_deg>${pt.leanDeg.toFixed(1)}</lean_deg>
          <lap>${lap.lapNumber}</lap>
        </extensions>
      </trkpt>`;
      }),
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="MotoChrono" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(track.name)}</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
  <trk>
    <name>${escapeXml(track.name)} Session</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>
`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
