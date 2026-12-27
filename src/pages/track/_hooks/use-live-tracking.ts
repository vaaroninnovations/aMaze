import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Point, TrackPoint } from "@/lib/tracking/types.ts";
import { createMovementMonitor, detectMaze } from "@/lib/tracking/maze-detect.ts";
import { detectAnimal } from "@/lib/tracking/vision.ts";
import { startRecorder, type Recorder } from "../_lib/camera-source.ts";
import type { TrackingSession } from "./use-tracking-session.ts";

/** How often the growing track is pushed to React (results, overlays, charts). */
const PUBLISH_MS = 250;
/** How often to check that the camera and maze are still where they were calibrated. */
const MOVE_CHECK_MS = 2000;

export type LiveOptions = { record: boolean; maxSeconds: number | null; habituationSeconds: number };
export type Recording = { file: File; url: string };

/**
 * Real-time tracking loop for the camera: grabs frames at the chosen sampling rate,
 * detects the animal, streams the track into the session and optionally records the video.
 */
export function useLiveTracking(s: TrackingSession) {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  /** Seconds left before the trial starts, or null when no countdown is running. */
  const [countdown, setCountdown] = useState<number | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const stopRef = useRef<(() => Promise<void>) | null>(null);

  // Keep the latest session in a ref so the loop always reads current settings without restarting.
  const sRef = useRef(s);
  useEffect(() => {
    sRef.current = s;
  });

  const clearRecording = useCallback(() => {
    setRecording((r) => {
      if (r) URL.revokeObjectURL(r.url);
      return null;
    });
  }, []);

  const begin = useCallback(
    (opts: LiveOptions) => {
      const session = sRef.current;
      const mask = session.buildMask();
      if (!mask || !session.source?.stream) {
        session.setArenaLocked(false);
        return;
      }
      const cameraMoved = createMovementMonitor(session.background ? detectMaze(session.background, session.templateId) : null);
      let warned = false;
      clearRecording();
      const recorder: Recorder | null = opts.record ? startRecorder(session.source.stream) : null;
      const points: TrackPoint[] = [];
      let prev: Point | null = null;
      let active = true;
      let lastPublish = 0;
      let lastMoveCheck = 0;
      const t0 = performance.now();

      const finish = async () => {
        if (!active) return;
        active = false;
        stopRef.current = null;
        setRunning(false);
        sRef.current.setArenaLocked(false);
        sRef.current.endLiveTracking([...points]);
        if (recorder) {
          const file = await recorder.stop();
          setRecording({ file, url: URL.createObjectURL(file) });
          toast.success("Video recorded. Use Download video to keep it.");
        }
      };

      const tick = async () => {
        if (!active) return;
        const cur = sRef.current;
        const tickStart = performance.now();
        const t = (tickStart - t0) / 1000;
        const frame = await cur.grabLive();
        if (!active) return;
        // The arena stays put during a trial. If the camera is knocked, say so instead of silently rescoring.
        if (frame && !warned && tickStart - lastMoveCheck >= MOVE_CHECK_MS) {
          lastMoveCheck = tickStart;
          if (cameraMoved(detectMaze(frame, session.templateId))) {
            warned = true;
            cur.markCameraMoved();
            toast.warning("The camera or maze seems to have moved", {
              description: "Zones no longer line up, so this trial may be unreliable. Stop, recalibrate and repeat it.",
              duration: 20000,
            });
          }
        }
        if (frame) {
          const det = detectAnimal(frame, cur.background, mask, cur.settings, prev);
          if (det.found) prev = { x: det.x, y: det.y };
          points.push({ t, x: det.x, y: det.y, found: det.found, area: det.area });
        }
        if (tickStart - lastPublish >= PUBLISH_MS) {
          lastPublish = tickStart;
          cur.publishLiveTrack([...points], t);
          setElapsed(t);
        }
        if (opts.maxSeconds !== null && t >= opts.maxSeconds) {
          void finish();
          return;
        }
        // Schedule the next sample relative to the start of this one to hold the sampling rate.
        const wait = Math.max(0, 1000 / cur.settings.fps - (performance.now() - tickStart));
        setTimeout(() => void tick(), wait);
      };

      stopRef.current = finish;
      session.beginLiveTracking(opts.habituationSeconds);
      setElapsed(0);
      setRunning(true);
      void tick();
    },
    [clearRecording],
  );

  /** Locks the arena, counts down the habituation time, then starts the trial. */
  const start = useCallback(
    (opts: LiveOptions) => {
      const session = sRef.current;
      if (stopRef.current || !session.arena || !session.source?.stream) return;
      session.setArenaLocked(true);
      if (opts.habituationSeconds <= 0) {
        begin(opts);
        return;
      }
      const endsAt = performance.now() + opts.habituationSeconds * 1000;
      const cancel = async () => {
        clearInterval(timer);
        stopRef.current = null;
        setCountdown(null);
        sRef.current.setArenaLocked(false);
      };
      const timer = setInterval(() => {
        const left = Math.ceil((endsAt - performance.now()) / 1000);
        if (left > 0) {
          setCountdown(left);
          return;
        }
        clearInterval(timer);
        stopRef.current = null;
        setCountdown(null);
        begin(opts);
      }, 100);
      stopRef.current = cancel;
      setCountdown(opts.habituationSeconds);
    },
    [begin],
  );

  const stop = useCallback(() => void stopRef.current?.(), []);

  // Stop the loop if the page unmounts mid-session.
  useEffect(() => () => void stopRef.current?.(), []);

  return { running, countdown, busy: running || countdown !== null, elapsed, recording, start, stop, clearRecording };
}
