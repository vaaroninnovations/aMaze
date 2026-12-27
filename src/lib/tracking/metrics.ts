import { distance, zoneContains } from "./geometry.ts";
import { DEFAULT_PREFERENCES } from "../preferences.ts";
import type { TrackPoint, Zone } from "./types.ts";

export type ZoneStats = {
  id: string;
  name: string;
  color: string;
  time: number;
  entries: number;
  latency: number | null;
  distance: number;
};

export type TrackSummary = {
  duration: number;
  detectedPct: number;
  totalDistance: number;
  meanSpeed: number;
  maxSpeed: number;
  mobileTime: number;
  immobileTime: number;
  zones: ZoneStats[];
};

/** Movements smaller than this (cm) over one measurement stride are treated as detection jitter. */
export const JITTER_CM = 0.15;
/**
 * Shortest time (s) over which movement is measured. Faster sampling is grouped into strides of about
 * 0.1 s; comparing single 30 fps frames with JITTER_CM would discard real walking below 4.5 cm/s.
 */
const MIN_STRIDE_S = 0.075;
/** Longest gap (s) between samples still attributed to a location; larger gaps are tracking loss. */
export const MAX_GAP_S = 1;
/** Speeds above this (cm/s) are tracking jumps, not locomotion. */
const MAX_SPEED = 100;
/** Returns the ids of every zone each point falls inside. */
export function assignZones(points: TrackPoint[], zones: Zone[]): string[][] {
  const byId = new Map(zones.map((z) => [z.id, z]));
  return points.map((p) => zones.filter((z) => zoneContains(z, p, byId)).map((z) => z.id));
}

export type MovementStep = {
  /** Time since the previous detected sample. */
  dt: number;
  /** Distance credited to this sample. */
  cm: number;
  speed: number;
  /** True when tracking was lost for longer than MAX_GAP_S before this sample. */
  gap: boolean;
};

/** Movement leading to each detected sample, measured the same way at any sampling rate. */
export function movementSteps(found: TrackPoint[], pxPerCm: number): MovementStep[] {
  const steps: MovementStep[] = found.map((p, i) => ({ dt: i ? p.t - found[i - 1].t : 0, cm: 0, speed: 0, gap: false }));
  const moved = (a: number, b: number) => {
    const cm = distance(found[a], found[b]) / pxPerCm;
    return cm < JITTER_CM ? 0 : cm;
  };
  const closeStride = (from: number, to: number) => {
    const span = found[to].t - found[from].t;
    if (span <= 0) return;
    const cm = moved(from, to);
    const speed = Math.min(cm / Math.max(span, 0.02), MAX_SPEED);
    for (let j = from + 1; j <= to; j++) {
      steps[j].cm = (cm * steps[j].dt) / span;
      steps[j].speed = speed;
    }
  };
  let anchor = 0;
  for (let i = 1; i < found.length; i++) {
    if (steps[i].dt > MAX_GAP_S) {
      closeStride(anchor, i - 1);
      // The animal moved at least this far while it was lost, but when and how fast is unknown.
      steps[i].cm = moved(i - 1, i);
      steps[i].gap = true;
      anchor = i;
    } else if (found[i].t - found[anchor].t >= MIN_STRIDE_S || i === found.length - 1) {
      closeStride(anchor, i);
      anchor = i;
    }
  }
  return steps;
}

export function summarize(points: TrackPoint[], zones: Zone[], pxPerCm: number, immobileSpeed = DEFAULT_PREFERENCES.immobileSpeed): TrackSummary {
  const found = points.filter((p) => p.found);
  const zoneHits = assignZones(found, zones);
  const stats = new Map<string, ZoneStats>(
    zones.map((z) => [z.id, { id: z.id, name: z.name, color: z.color, time: 0, entries: 0, latency: null, distance: 0 }]),
  );
  const t0 = points[0]?.t ?? 0;
  const steps = movementSteps(found, pxPerCm);
  let totalDistance = 0;
  let timedDistance = 0;
  let maxSpeed = 0;
  let mobileTime = 0;
  let immobileTime = 0;
  let prevInside = new Set<string>();

  found.forEach((p, i) => {
    const hits = new Set(zoneHits[i]);
    const { dt, cm, speed, gap } = steps[i];
    // Time while the animal was lost belongs to no zone and is neither mobile nor immobile.
    const tracked = dt > 0 && !gap;
    totalDistance += cm;
    if (tracked) {
      timedDistance += cm;
      if (speed > maxSpeed) maxSpeed = speed;
      if (speed < immobileSpeed) immobileTime += dt;
      else mobileTime += dt;
    }
    for (const id of hits) {
      const s = stats.get(id);
      if (!s) continue;
      if (tracked && prevInside.has(id)) {
        s.time += dt;
        s.distance += cm;
      }
      if (!prevInside.has(id)) {
        s.entries++;
        if (s.latency === null) s.latency = p.t - t0;
      }
    }
    prevInside = hits;
  });

  const duration = points.length > 1 ? points[points.length - 1].t - t0 : 0;
  const moveTime = mobileTime + immobileTime;
  return {
    duration,
    detectedPct: points.length ? (found.length / points.length) * 100 : 0,
    totalDistance,
    meanSpeed: moveTime > 0 ? timedDistance / moveTime : 0,
    maxSpeed,
    mobileTime,
    immobileTime,
    zones: [...stats.values()],
  };
}
