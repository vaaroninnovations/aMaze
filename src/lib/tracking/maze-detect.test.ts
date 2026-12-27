import { describe, expect, it } from "vitest";
import { pointInPolygon, rectPolygon, rotatePoint } from "./geometry.ts";
import { alignArena, arenaMoved, createMovementMonitor, detectMaze, fitArenaToTemplate, templateFor } from "./maze-detect.ts";
import { buildZones, defaultParams } from "./templates.ts";
import type { Arena, Gray, Point } from "./types.ts";

const W = 160;
const H = 120;
const C = { x: 80, y: 60 };

/** Bright maze on a dark floor, drawn from a point-in-shape test. */
function draw(inside: (p: Point) => boolean): Gray {
  const data = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = inside({ x, y }) ? 210 : 35;
  return { data, width: W, height: H };
}

/** Arena polygons from the app's own templates, so the test mazes match what users draw. */
function templateShape(id: "elevated-plus" | "y-maze", rotation: number, size: number) {
  const arena: Arena = { shape: "rect", rect: { x: C.x - 50, y: C.y - 50, w: 100, h: 100 }, rotation };
  const zones = buildZones(id, arena, { ...defaultParams(id), size });
  return (p: Point) => zones.some((z) => pointInPolygon(p, z.polygon));
}

const angleGap = (a: number, b: number, period: number) => {
  const d = (((a - b) % period) + period) % period;
  return Math.min(d, period - d);
};

describe("detectMaze", () => {
  it("fits a tilted rectangular open field with its rotation", () => {
    const poly = rectPolygon({ x: C.x - 45, y: C.y - 30, w: 90, h: 60 }).map((p) => rotatePoint(p, C, 12));
    const det = detectMaze(draw((p) => pointInPolygon(p, poly)));
    expect(det?.kind).toBe("open-field");
    expect(det?.arena.rotation ?? 0).toBeCloseTo(12, 0);
    expect(det?.arena.rect.w).toBeGreaterThan(84);
    expect(det?.arena.rect.w).toBeLessThan(96);
  });

  it("keeps a level arena perfectly straight", () => {
    const det = detectMaze(draw((p) => p.x >= 30 && p.x < 130 && p.y >= 15 && p.y < 105));
    expect(det?.kind).toBe("open-field");
    expect(det?.arena.rotation).toBe(0);
  });

  it("recognizes a round water maze", () => {
    const det = detectMaze(draw((p) => Math.hypot(p.x - C.x, p.y - C.y) < 45));
    expect(det?.kind).toBe("water-maze");
    expect(det?.arena.shape).toBe("circle");
    expect(det?.arena.rect.w).toBeCloseTo(90, -1);
  });

  it("recognizes a rotated plus maze and estimates the arm width", () => {
    const det = detectMaze(draw(templateShape("elevated-plus", 20, 0.14)));
    expect(det?.kind).toBe("elevated-plus");
    expect(angleGap(det?.arena.rotation ?? 0, 20, 90)).toBeLessThan(4);
    expect(det?.size).toBeGreaterThan(0.1);
    expect(det?.size).toBeLessThan(0.19);
    expect(det?.arena.rect.w).toBeGreaterThan(85);
  });

  it("recognizes a rotated Y-maze", () => {
    const det = detectMaze(draw(templateShape("y-maze", 30, 0.2)));
    expect(det?.kind).toBe("y-maze");
    expect(angleGap(det?.arena.rotation ?? 0, 30, 120)).toBeLessThan(5);
  });

  it("finds the whole track of a zero maze, not the floor in its middle", () => {
    const ring = (animal?: Point) =>
      draw((p) => {
        const r = Math.hypot(p.x - C.x, p.y - C.y);
        return r < 45 && r > 35 && !(animal && Math.hypot(p.x - animal.x, p.y - animal.y) < 4);
      });
    for (const img of [ring(), ring({ x: C.x, y: C.y - 40 }), ring({ x: C.x + 42, y: C.y })]) {
      const det = detectMaze(img, "zero-maze");
      expect(det?.kind).toBe("zero-maze");
      expect(Math.abs((det?.arena.rect.w ?? 0) - 90)).toBeLessThan(4);
      expect(det?.size).toBeCloseTo(10 / 90, 1);
    }
    expect(detectMaze(draw((p) => Math.hypot(p.x - C.x, p.y - C.y) < 45), "zero-maze")?.kind).toBe("water-maze");
  });

  it("returns nothing for a blank frame", () => {
    expect(detectMaze(draw(() => false))).toBeNull();
  });
});

describe("following the arena", () => {
  const base: Arena = { shape: "rect", rect: { x: 0, y: 0, w: 100, h: 100 }, rotation: 5 };

  it("picks the symmetric angle closest to the current one so arm labels don't swap", () => {
    expect(alignArena(base, { ...base, rotation: -84 }, 90).rotation).toBeCloseTo(6);
    expect(alignArena(base, { ...base, rotation: 126 }, 120).rotation).toBeCloseTo(6);
  });

  it("ignores sub-pixel jitter but reacts to a real shift", () => {
    expect(arenaMoved(base, { ...base, rect: { ...base.rect, x: 0.5 } })).toBe(false);
    expect(arenaMoved(base, { ...base, rect: { ...base.rect, x: 6 } })).toBe(true);
  });

  it("keeps the chosen rectangular test when the arena is a plain box", () => {
    expect(templateFor("open-field", "light-dark")).toBe("light-dark");
    expect(templateFor("open-field", "elevated-plus")).toBe("open-field");
    expect(templateFor("y-maze", "open-field")).toBe("y-maze");
  });

  it("keeps a Barnes or zero maze when a round arena is detected", () => {
    expect(templateFor("water-maze", "barnes-maze")).toBe("barnes-maze");
    expect(templateFor("water-maze", "zero-maze")).toBe("zero-maze");
    expect(templateFor("water-maze", "open-field")).toBe("water-maze");
  });

  it("makes a detected box round for a round test, around the same center", () => {
    const fitted = fitArenaToTemplate({ shape: "rect", rect: { x: 0, y: 10, w: 120, h: 100 } }, "zero-maze");
    expect(fitted).toEqual({ shape: "circle", rect: { x: 10, y: 10, w: 100, h: 100 } });
  });
});

describe("noticing a knocked camera during a trial", () => {
  const box = (dx: number, animal?: Point) =>
    detectMaze(draw((p) => p.x >= 35 + dx && p.x < 115 + dx && p.y >= 20 && p.y < 100 && !(animal && Math.hypot(p.x - animal.x, p.y - animal.y) < 6)));

  it("stays quiet while the animal walks along the walls and corners", () => {
    const moved = createMovementMonitor(box(0));
    const walk = Array.from({ length: 40 }, (_, i) => ({ x: 35 + (i % 20) * 4, y: i < 20 ? 22 : 98 }));
    expect(walk.some((a) => moved(box(0, a)))).toBe(false);
  });

  it("reports a clear, lasting shift but not a single odd frame", () => {
    const moved = createMovementMonitor(box(0));
    expect([box(12), box(0), box(12), box(12)].some((d) => moved(d))).toBe(false);
    expect(moved(box(12))).toBe(true);
  });

  it("does nothing without a usable calibration", () => {
    const moved = createMovementMonitor(null);
    expect([1, 2, 3, 4].some(() => moved(box(12)))).toBe(false);
  });
});
