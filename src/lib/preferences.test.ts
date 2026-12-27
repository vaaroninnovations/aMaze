import { describe, expect, it } from "vitest";
import { summarize } from "./tracking/metrics.ts";
import type { TrackPoint } from "./tracking/types.ts";
import { DEFAULT_PREFERENCES, parsePreferences } from "./preferences.ts";

describe("preferences", () => {
  it("keeps valid choices and replaces anything else with the default", () => {
    expect(parsePreferences({ autoArena: false, immobileSpeed: 3.5, fps: 20 })).toEqual({ autoArena: false, immobileSpeed: 3.5, fps: 20 });
    expect(parsePreferences({ autoArena: "no", immobileSpeed: 0, fps: 1000 })).toEqual(DEFAULT_PREFERENCES);
    expect(parsePreferences(null)).toEqual(DEFAULT_PREFERENCES);
  });

  it("applies the immobility speed to results, and leaves the default at 2 cm/s", () => {
    // 3 cm/s for 10 s at 1 px per cm.
    const track: TrackPoint[] = Array.from({ length: 101 }, (_, i) => ({ t: i / 10, x: i * 0.3, y: 0, found: true, area: 50 }));
    expect(summarize(track, [], 1).immobileTime).toBe(0);
    expect(summarize(track, [], 1, 4).immobileTime).toBeCloseTo(10);
  });
});
