import type {
  GhostPosition,
  LapRecord,
  LapReferencePoint,
  LiveTimingSnapshot,
  ReferenceMode,
  RiderProgressionMetrics,
  SectorSplit,
  SectorStatus,
  TelemetrySample,
  TimingGate,
  TrackDefinition,
} from '../types/telemetry';
import {
  detectGateCrossing,
  haversineMeters,
  latLonToLocal,
  localToLatLon,
  projectPointOntoReference,
} from './geo';
import {
  computeRiderProgression,
  interpolateLapSampleAtDist,
  isLapIncluded,
} from './progression';

const MIN_LAP_TIME_MS = 5000;
const MIN_SECTOR_TIME_MS = 1200;

export class LapTimerEngine {
  private track: TrackDefinition;
  private laps: LapRecord[] = [];
  private isArmed = false;
  private currentLapNumber = 0;
  private currentLapStartMs: number | null = null;
  private currentSectorStartMs: number | null = null;
  private currentSectorIndex = 0;
  private completedSectorsInLap: SectorSplit[] = [];
  private currentLapSamples: LapReferencePoint[] = [];
  private currentLapDistM = 0;
  private currentLapMaxSpeedKmh = 0;
  private currentLapSpeedSum = 0;
  private currentLapSpeedCount = 0;
  private currentLapMaxLeanLeftDeg = 0;
  private currentLapMaxLeanRightDeg = 0;
  private currentLapMaxBrakeG = 0;
  private currentLapMaxAccelG = 0;

  private bestLapNumber: number | null = null;
  private bestLapMs: number | null = null;
  private manualReferenceLapNumber: number | null = null;
  private referenceMode: ReferenceMode = 'session_best';
  private externalTrackPbLap: LapRecord | null = null;
  private bestSectorMs: Array<number | null> = [];
  private lastSample: TelemetrySample | null = null;
  private lastRefHintIdx: number | undefined = undefined;
  private lastDeltaMs: number | null = null;
  private lastPredictedLapMs: number | null = null;
  private lastGhostPosition: GhostPosition | null = null;
  private cachedProgression!: RiderProgressionMetrics;

  constructor(track: TrackDefinition) {
    this.track = track;
    this.resetBestSectors();
  }

  public setTrack(track: TrackDefinition): void {
    this.track = track;
    this.externalTrackPbLap = null;
    this.referenceMode = 'session_best';
    this.reset();
  }

  public setExternalTrackPbLap(lap: LapRecord | null): void {
    this.externalTrackPbLap = lap;
    this.lastRefHintIdx = undefined;
  }

  public setReferenceMode(mode: ReferenceMode): void {
    this.referenceMode = mode;
    if (mode !== 'manual') {
      this.manualReferenceLapNumber = null;
    }
    this.lastRefHintIdx = undefined;
  }

  public updateTrackGatesOnly(
    gates: TimingGate[],
    originLat?: number,
    originLon?: number,
    mode?: 'circuit' | 'point_to_point',
  ): void {
    this.track = {
      ...this.track,
      mode: mode ?? this.track.mode,
      originLat: originLat ?? this.track.originLat,
      originLon: originLon ?? this.track.originLon,
      gates,
    };
    this.recomputeDerivedLapStats();
  }

  public reset(): void {
    this.laps = [];
    this.isArmed = false;
    this.currentLapNumber = 0;
    this.currentLapStartMs = null;
    this.currentSectorStartMs = null;
    this.currentSectorIndex = 0;
    this.completedSectorsInLap = [];
    this.currentLapSamples = [];
    this.currentLapDistM = 0;
    this.resetLapExtremes();
    this.bestLapNumber = null;
    this.bestLapMs = null;
    this.manualReferenceLapNumber = null;
    if (this.referenceMode === 'manual') {
      this.referenceMode = 'session_best';
    }
    this.resetBestSectors();
    this.lastSample = null;
    this.lastRefHintIdx = undefined;
    this.lastDeltaMs = null;
    this.lastPredictedLapMs = null;
    this.lastGhostPosition = null;
  }

  public setReferenceLap(lapNumber: number | null): void {
    if (lapNumber === null) {
      this.manualReferenceLapNumber = null;
      this.referenceMode = 'session_best';
    } else {
      this.manualReferenceLapNumber = lapNumber;
      this.referenceMode = 'manual';
    }
    this.lastRefHintIdx = undefined;
  }

  public toggleLapValid(lapNumber: number): void {
    this.laps = this.laps.map((lap) =>
      lap.lapNumber === lapNumber ? { ...lap, valid: !lap.valid } : lap,
    );
    this.recomputeDerivedLapStats();
  }

  public toggleLapOutlap(lapNumber: number): void {
    this.laps = this.laps.map((lap) =>
      lap.lapNumber === lapNumber ? { ...lap, isOutlap: !lap.isOutlap } : lap,
    );
    this.recomputeDerivedLapStats();
  }

  public triggerManualLap(timestampMs?: number): void {
    const t = timestampMs ?? this.lastSample?.timestampMs ?? Date.now();
    const s = this.lastSample;
    const localPt = s
      ? latLonToLocal(s.lat, s.lon, this.track.originLat, this.track.originLon)
      : { x: 0, y: 0 };

    if (!this.isArmed || this.currentLapStartMs === null) {
      this.startNewLap(
        t,
        localPt.x,
        localPt.y,
        s?.lat ?? this.track.originLat,
        s?.lon ?? this.track.originLon,
        s?.speedKmh ?? 0,
        s?.leanDeg ?? 0,
      );
      return;
    }

    if (t - this.currentLapStartMs < 1000) return;

    this.completeCurrentLap(
      t,
      localPt.x,
      localPt.y,
      s?.lat ?? this.track.originLat,
      s?.lon ?? this.track.originLon,
      s?.speedKmh ?? 0,
      s?.leanDeg ?? 0,
    );
    this.startNewLap(
      t,
      localPt.x,
      localPt.y,
      s?.lat ?? this.track.originLat,
      s?.lon ?? this.track.originLon,
      s?.speedKmh ?? 0,
      s?.leanDeg ?? 0,
    );
  }

  public ingestSample(sample: TelemetrySample): LiveTimingSnapshot {
    const prev = this.lastSample;
    const currLocal = latLonToLocal(sample.lat, sample.lon, this.track.originLat, this.track.originLon);

    if (prev && sample.timestampMs >= prev.timestampMs) {
      const prevLocal = latLonToLocal(prev.lat, prev.lon, this.track.originLat, this.track.originLon);
      const startGate = this.track.gates.find((g) => g.type === 'start_finish') ?? null;
      const sectorGates = this.track.gates.filter((g) => g.type === 'sector');
      const finishGate =
        this.track.mode === 'point_to_point'
          ? this.track.gates.find((g) => g.type === 'finish') ?? null
          : startGate;

      if (!this.isArmed) {
        if (startGate) {
          const crossing = detectGateCrossing(
            prevLocal,
            prev.timestampMs,
            currLocal,
            sample.timestampMs,
            startGate,
            this.track.originLat,
            this.track.originLon,
          );
          if (crossing) {
            const crossLL = localToLatLon(
              crossing.x,
              crossing.y,
              this.track.originLat,
              this.track.originLon,
            );
            const speedAtCross = prev.speedKmh + crossing.u * (sample.speedKmh - prev.speedKmh);
            const leanAtCross = prev.leanDeg + crossing.u * (sample.leanDeg - prev.leanDeg);
            this.startNewLap(
              crossing.crossingTimeMs,
              crossing.x,
              crossing.y,
              crossLL.lat,
              crossLL.lon,
              speedAtCross,
              leanAtCross,
            );
          }
        }
      } else if (this.currentLapStartMs !== null) {
        // 1. Check next sector gate in sequence
        if (this.currentSectorIndex < sectorGates.length) {
          const nextSector = sectorGates[this.currentSectorIndex];
          const sectorCross = detectGateCrossing(
            prevLocal,
            prev.timestampMs,
            currLocal,
            sample.timestampMs,
            nextSector,
            this.track.originLat,
            this.track.originLon,
          );
          if (
            sectorCross &&
            this.currentSectorStartMs !== null &&
            sectorCross.crossingTimeMs - this.currentSectorStartMs >= MIN_SECTOR_TIME_MS
          ) {
            this.recordSectorSplit(
              nextSector.id,
              nextSector.label,
              this.currentSectorIndex,
              sectorCross.crossingTimeMs,
            );
            this.currentSectorIndex += 1;
            this.currentSectorStartMs = sectorCross.crossingTimeMs;
          }
        }

        // 2. Check finish / start_finish gate
        if (finishGate) {
          const finishCross = detectGateCrossing(
            prevLocal,
            prev.timestampMs,
            currLocal,
            sample.timestampMs,
            finishGate,
            this.track.originLat,
            this.track.originLon,
          );
          if (finishCross && finishCross.crossingTimeMs - this.currentLapStartMs >= MIN_LAP_TIME_MS) {
            const crossLL = localToLatLon(
              finishCross.x,
              finishCross.y,
              this.track.originLat,
              this.track.originLon,
            );
            const speedAtCross = prev.speedKmh + finishCross.u * (sample.speedKmh - prev.speedKmh);
            const leanAtCross = prev.leanDeg + finishCross.u * (sample.leanDeg - prev.leanDeg);

            this.completeCurrentLap(
              finishCross.crossingTimeMs,
              finishCross.x,
              finishCross.y,
              crossLL.lat,
              crossLL.lon,
              speedAtCross,
              leanAtCross,
            );

            if (this.track.mode === 'circuit') {
              this.startNewLap(
                finishCross.crossingTimeMs,
                finishCross.x,
                finishCross.y,
                crossLL.lat,
                crossLL.lon,
                speedAtCross,
                leanAtCross,
              );
            } else {
              this.isArmed = false;
              this.currentLapStartMs = null;
              this.currentSectorStartMs = null;
            }
          }
        }
      }
    }

    // Record live sample into current lap buffer
    if (this.isArmed && this.currentLapStartMs !== null) {
      const lastRefPt = this.currentLapSamples[this.currentLapSamples.length - 1];
      const stepDist = lastRefPt
        ? Math.hypot(currLocal.x - lastRefPt.x, currLocal.y - lastRefPt.y)
        : 0;
      this.currentLapDistM += stepDist;

      const elapsedMs = Math.max(0, sample.timestampMs - this.currentLapStartMs);
      this.currentLapSamples.push({
        distM: this.currentLapDistM,
        elapsedMs,
        x: currLocal.x,
        y: currLocal.y,
        lat: sample.lat,
        lon: sample.lon,
        speedKmh: sample.speedKmh,
        leanDeg: sample.leanDeg,
      });

      this.updateLapExtremes(sample);
      this.updatePredictiveTelemetry(currLocal, elapsedMs);
    } else {
      this.lastDeltaMs = null;
      this.lastPredictedLapMs = null;
      this.lastGhostPosition = null;
    }

    this.lastSample = sample;
    return this.getSnapshot(sample.timestampMs);
  }

  public getSnapshot(nowTimestampMs?: number): LiveTimingSnapshot {
    const t = nowTimestampMs ?? this.lastSample?.timestampMs ?? 0;
    const currentLapElapsedMs =
      this.isArmed && this.currentLapStartMs !== null ? Math.max(0, t - this.currentLapStartMs) : 0;

    const refInfo = this.getReferenceInfo();
    const lastLap = this.laps.length > 0 ? this.laps[this.laps.length - 1] : null;
    const theoreticalBestMs = this.computeTheoreticalBestMs();

    return {
      currentLapNumber: this.currentLapNumber,
      isArmed: this.isArmed,
      currentLapStartMs: this.currentLapStartMs,
      currentLapElapsedMs,
      currentSectorIndex: this.currentSectorIndex,
      currentSectorStartMs: this.currentSectorStartMs,
      completedSectorsInLap: [...this.completedSectorsInLap],
      deltaMs: this.lastDeltaMs,
      predictedLapMs: this.lastPredictedLapMs,
      bestLapNumber: this.bestLapNumber,
      bestLapMs: this.bestLapMs,
      referenceLapNumber: refInfo.lapNumber,
      referenceLabel: refInfo.label,
      referenceMode: this.referenceMode,
      trackPbAvailable: this.externalTrackPbLap !== null,
      lastLapMs: lastLap?.lapTimeMs ?? null,
      theoreticalBestMs,
      bestSectorMs: [...this.bestSectorMs],
      ghostPosition: this.lastGhostPosition,
      currentLapMaxLeanLeftDeg: this.currentLapMaxLeanLeftDeg,
      currentLapMaxLeanRightDeg: this.currentLapMaxLeanRightDeg,
      currentLapMaxSpeedKmh: this.currentLapMaxSpeedKmh,
      laps: [...this.laps],
      progression: this.cachedProgression,
    };
  }

  private computeTheoreticalBestMs(): number | null {
    const sectorCount = this.track.gates.filter((g) => g.type === 'sector').length + 1;
    const hasAllBestSectors =
      sectorCount > 0 &&
      this.bestSectorMs.length >= sectorCount &&
      this.bestSectorMs.slice(0, sectorCount).every((ms) => ms !== null);

    return hasAllBestSectors
      ? this.bestSectorMs
          .slice(0, sectorCount)
          .reduce<number>((sum, ms) => sum + (ms ?? 0), 0)
      : null;
  }

  private recomputeProgression(): void {
    const sectorCount = this.track.gates.filter((g) => g.type === 'sector').length + 1;
    this.cachedProgression = computeRiderProgression(
      this.laps,
      this.bestLapMs,
      this.computeTheoreticalBestMs(),
      sectorCount,
    );
  }

  private recomputeDerivedLapStats(): void {
    const sectorCount = this.track.gates.filter((g) => g.type === 'sector').length + 1;
    this.bestSectorMs = Array.from({ length: sectorCount }, () => null);
    this.bestLapMs = null;
    this.bestLapNumber = null;

    for (const lap of this.laps) {
      if (!isLapIncluded(lap)) continue;
      if (this.bestLapMs === null || lap.lapTimeMs < this.bestLapMs) {
        this.bestLapMs = lap.lapTimeMs;
        this.bestLapNumber = lap.lapNumber;
      }
      for (let i = 0; i < sectorCount; i++) {
        const secMs = lap.sectorMs[i];
        if (typeof secMs === 'number' && Number.isFinite(secMs)) {
          const prev = this.bestSectorMs[i];
          if (prev === null || secMs < prev) {
            this.bestSectorMs[i] = secMs;
          }
        }
      }
    }

    this.lastRefHintIdx = undefined;
    this.recomputeProgression();
  }

  private resetBestSectors(): void {
    this.recomputeDerivedLapStats();
  }

  private resetLapExtremes(): void {
    this.currentLapMaxSpeedKmh = 0;
    this.currentLapSpeedSum = 0;
    this.currentLapSpeedCount = 0;
    this.currentLapMaxLeanLeftDeg = 0;
    this.currentLapMaxLeanRightDeg = 0;
    this.currentLapMaxBrakeG = 0;
    this.currentLapMaxAccelG = 0;
  }

  private updateLapExtremes(sample: TelemetrySample): void {
    if (sample.speedKmh > this.currentLapMaxSpeedKmh) {
      this.currentLapMaxSpeedKmh = sample.speedKmh;
    }
    this.currentLapSpeedSum += sample.speedKmh;
    this.currentLapSpeedCount += 1;

    if (sample.leanDeg < 0) {
      const leftMag = Math.abs(sample.leanDeg);
      if (leftMag > this.currentLapMaxLeanLeftDeg) {
        this.currentLapMaxLeanLeftDeg = leftMag;
      }
    } else if (sample.leanDeg > this.currentLapMaxLeanRightDeg) {
      this.currentLapMaxLeanRightDeg = sample.leanDeg;
    }

    if (sample.longG < 0) {
      const brakeMag = Math.abs(sample.longG);
      if (brakeMag > this.currentLapMaxBrakeG) {
        this.currentLapMaxBrakeG = brakeMag;
      }
    } else if (sample.longG > this.currentLapMaxAccelG) {
      this.currentLapMaxAccelG = sample.longG;
    }
  }

  private startNewLap(
    startTimeMs: number,
    x: number,
    y: number,
    lat: number,
    lon: number,
    speedKmh: number,
    leanDeg: number,
  ): void {
    this.isArmed = true;
    this.currentLapNumber += 1;
    this.currentLapStartMs = startTimeMs;
    this.currentSectorStartMs = startTimeMs;
    this.currentSectorIndex = 0;
    this.completedSectorsInLap = [];
    this.currentLapDistM = 0;
    this.lastRefHintIdx = 0;
    this.resetLapExtremes();
    this.currentLapSamples = [
      {
        distM: 0,
        elapsedMs: 0,
        x,
        y,
        lat,
        lon,
        speedKmh,
        leanDeg,
      },
    ];
  }

  private recordSectorSplit(
    gateId: string,
    label: string,
    sectorIdx: number,
    crossingTimeMs: number,
  ): void {
    if (this.currentSectorStartMs === null || this.currentLapStartMs === null) return;
    const durationMs = Math.max(0, crossingTimeMs - this.currentSectorStartMs);
    const splitElapsedMs = Math.max(0, crossingTimeMs - this.currentLapStartMs);
    const prevBest = this.bestSectorMs[sectorIdx] ?? null;
    const refLap = this.getReferenceInfo().lap;
    const refSectorMs = refLap?.sectorMs[sectorIdx] ?? null;

    let status: SectorStatus = 'neutral';
    if (prevBest === null || durationMs < prevBest) {
      status = 'best';
      this.bestSectorMs[sectorIdx] = durationMs;
    } else if (refSectorMs !== null && durationMs < refSectorMs) {
      status = 'improved';
    } else {
      status = 'slower';
    }

    this.completedSectorsInLap.push({
      gateId,
      label,
      durationMs,
      splitElapsedMs,
      status,
    });
  }

  private completeCurrentLap(
    endTimeMs: number,
    x: number,
    y: number,
    lat: number,
    lon: number,
    speedKmh: number,
    leanDeg: number,
  ): void {
    if (this.currentLapStartMs === null) return;
    const finalSectorIdx = this.completedSectorsInLap.length;
    const finishGate =
      this.track.gates.find((g) => g.type === 'finish') ??
      this.track.gates.find((g) => g.type === 'start_finish');

    if (this.currentSectorStartMs !== null) {
      this.recordSectorSplit(
        finishGate?.id ?? `s${finalSectorIdx + 1}`,
        `S${finalSectorIdx + 1}`,
        finalSectorIdx,
        endTimeMs,
      );
    }

    const lastPt = this.currentLapSamples[this.currentLapSamples.length - 1];
    const tailDist = lastPt ? haversineMeters(lastPt.lat, lastPt.lon, lat, lon) : 0;
    const finalDistM = this.currentLapDistM + tailDist;
    const lapTimeMs = Math.max(0, endTimeMs - this.currentLapStartMs);

    const samples: LapReferencePoint[] = [
      ...this.currentLapSamples,
      {
        distM: finalDistM,
        elapsedMs: lapTimeMs,
        x,
        y,
        lat,
        lon,
        speedKmh,
        leanDeg,
      },
    ];

    const record: LapRecord = {
      lapNumber: this.currentLapNumber,
      lapTimeMs,
      startTimeMs: this.currentLapStartMs,
      endTimeMs,
      valid: true,
      isOutlap: false,
      sectorMs: this.completedSectorsInLap.map((s) => s.durationMs),
      maxSpeedKmh: this.currentLapMaxSpeedKmh,
      avgSpeedKmh:
        this.currentLapSpeedCount > 0
          ? this.currentLapSpeedSum / this.currentLapSpeedCount
          : speedKmh,
      maxLeanLeftDeg: this.currentLapMaxLeanLeftDeg,
      maxLeanRightDeg: this.currentLapMaxLeanRightDeg,
      maxBrakeG: this.currentLapMaxBrakeG,
      maxAccelG: this.currentLapMaxAccelG,
      samples,
    };

    this.laps.push(record);
    this.recomputeDerivedLapStats();
  }

  private getReferenceInfo(): {
    lap: LapRecord | null;
    lapNumber: number | null;
    label: string | null;
  } {
    if (this.referenceMode === 'manual' && this.manualReferenceLapNumber !== null) {
      const manual = this.laps.find((l) => l.lapNumber === this.manualReferenceLapNumber);
      if (manual) {
        return { lap: manual, lapNumber: manual.lapNumber, label: `Lap ${manual.lapNumber}` };
      }
    }

    const sessionBest =
      this.bestLapNumber !== null
        ? this.laps.find((l) => l.lapNumber === this.bestLapNumber) ?? null
        : null;

    if (this.referenceMode === 'track_pb' && this.externalTrackPbLap) {
      if (!sessionBest || this.externalTrackPbLap.lapTimeMs <= sessionBest.lapTimeMs) {
        return {
          lap: this.externalTrackPbLap,
          lapNumber: null,
          label: 'Track PB',
        };
      }
      return {
        lap: sessionBest,
        lapNumber: sessionBest.lapNumber,
        label: `Lap ${sessionBest.lapNumber} (New PB)`,
      };
    }

    if (sessionBest) {
      return {
        lap: sessionBest,
        lapNumber: sessionBest.lapNumber,
        label: `Lap ${sessionBest.lapNumber}`,
      };
    }

    return { lap: null, lapNumber: null, label: null };
  }

  private updatePredictiveTelemetry(
    currLocal: { x: number; y: number },
    currentLapElapsedMs: number,
  ): void {
    const refLap = this.getReferenceInfo().lap;
    if (!refLap || refLap.samples.length < 2) {
      this.lastDeltaMs = null;
      this.lastPredictedLapMs = null;
      this.lastGhostPosition = null;
      return;
    }

    const projection = projectPointOntoReference(currLocal, refLap.samples, this.lastRefHintIdx);
    if (!projection) return;
    this.lastRefHintIdx = projection.segmentIndex;

    const refElapsedAtDistMs = interpolateLapSampleAtDist(
      refLap.samples,
      projection.distAlongM,
    ).elapsedMs;
    const deltaMs = currentLapElapsedMs - refElapsedAtDistMs;
    this.lastDeltaMs = deltaMs;
    this.lastPredictedLapMs = Math.max(1000, refLap.lapTimeMs + deltaMs);
    this.lastGhostPosition = interpolateGhostAtTime(refLap.samples, currentLapElapsedMs);
  }
}

function interpolateGhostAtTime(
  samples: LapReferencePoint[],
  targetElapsedMs: number,
): GhostPosition | null {
  if (samples.length === 0) return null;
  if (targetElapsedMs <= samples[0].elapsedMs) {
    const first = samples[0];
    return {
      lat: first.lat,
      lon: first.lon,
      speedKmh: first.speedKmh,
      leanDeg: first.leanDeg,
    };
  }
  const last = samples[samples.length - 1];
  if (targetElapsedMs >= last.elapsedMs) {
    return {
      lat: last.lat,
      lon: last.lon,
      speedKmh: last.speedKmh,
      leanDeg: last.leanDeg,
    };
  }

  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].elapsedMs <= targetElapsedMs) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const a = samples[lo];
  const b = samples[hi];
  const span = b.elapsedMs - a.elapsedMs;
  const t = span > 1e-6 ? (targetElapsedMs - a.elapsedMs) / span : 0;
  return {
    lat: a.lat + t * (b.lat - a.lat),
    lon: a.lon + t * (b.lon - a.lon),
    speedKmh: a.speedKmh + t * (b.speedKmh - a.speedKmh),
    leanDeg: a.leanDeg + t * (b.leanDeg - a.leanDeg),
  };
}
