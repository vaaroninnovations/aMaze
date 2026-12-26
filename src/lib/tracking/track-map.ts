import type { TrialRecord } from "./project-store.ts";

type Frame = { w: number; h: number };

/** Size of the pixel space a trial's coordinates live in. */
export function trialFrame(trial: Pick<TrialRecord, "experimentalSettings" | "trajectory">): Frame {
  const { frame, videoSource, arena } = trial.experimentalSettings;
  if (frame && frame.w > 0 && frame.h > 0) return frame;
  // Trials saved before the frame size was stored: real tracking ran at up to 480 px wide, samples at 1280x720.
  if (!["video", "demo", "camera"].includes(videoSource)) return { w: 1280, h: 720 };
  const bottom = trial.trajectory.reduce((max, p) => Math.max(max, p.y), arena.rect.y + arena.rect.h);
  return { w: 480, h: Math.max(270, Math.ceil(bottom)) };
}

/** Scale and offsets that show the whole frame centered on a canvas without distortion. */
export function fitFrame(frame: Frame, w: number, h: number) {
  const scale = Math.min(w / frame.w, h / frame.h);
  return { scale, dx: (w - frame.w * scale) / 2, dy: (h - frame.h * scale) / 2 };
}
