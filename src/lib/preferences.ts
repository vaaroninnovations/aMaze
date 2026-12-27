/** Tracking defaults chosen on the Settings page, kept in this browser. */
export type Preferences = {
  /** Find the arena automatically when a video or camera is opened. */
  autoArena: boolean;
  /** Below this speed (cm/s) the animal counts as immobile. */
  immobileSpeed: number;
  /** Frames analyzed per second. */
  fps: number;
};

export const DEFAULT_PREFERENCES: Preferences = { autoArena: true, immobileSpeed: 2, fps: 10 };
export const FPS_OPTIONS = [5, 10, 15, 20, 30];
/** Live tracking has to keep up with the camera. */
export const MAX_LIVE_FPS = 20;

/**
 * Not the older "amaze:settings": that was filled with values nobody chose and that were never used,
 * so applying it now would silently change people's results.
 */
const KEY = "amaze:preferences";

export function parsePreferences(raw: unknown): Preferences {
  const p = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const speed = p.immobileSpeed;
  return {
    autoArena: typeof p.autoArena === "boolean" ? p.autoArena : DEFAULT_PREFERENCES.autoArena,
    immobileSpeed: typeof speed === "number" && speed >= 0.5 && speed <= 10 ? speed : DEFAULT_PREFERENCES.immobileSpeed,
    fps: FPS_OPTIONS.includes(p.fps as number) ? (p.fps as number) : DEFAULT_PREFERENCES.fps,
  };
}

export function loadPreferences(): Preferences {
  try {
    return parsePreferences(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

/** False when the browser refuses to store them (private mode, full storage). */
export function savePreferences(p: Preferences): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}
