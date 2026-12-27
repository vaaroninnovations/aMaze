import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/lib/tracking/geometry.ts";
import { summarize } from "@/lib/tracking/metrics.ts";
import { buildZones, defaultParams } from "@/lib/tracking/templates.ts";
import { testMeasures } from "@/lib/tracking/test-measures.ts";
import type { Arena, TrackPoint } from "@/lib/tracking/types.ts";
import { describeProtocol, mazeForProject, readProtocol, resolveTemplate, trackingUrl } from "./protocol.ts";

const read = (url: string) => readProtocol(new URL(url, "https://x.test").searchParams);
const setup = { projectId: "p1", mazeId: "epm", projectTemplate: null, species: "Rat" as const, durationSeconds: 180, habituationSeconds: 5 };

describe("carrying the setup to the tracking page", () => {
  it("keeps the maze, size, duration and habituation", () => {
    const p = read(trackingUrl(setup));
    expect(p).toEqual({ templateId: "elevated-plus", species: "Rat", widthCm: 110, durationSeconds: 180, habituationSeconds: 5 });
    expect(describeProtocol(p)).toBe("Elevated plus maze · Rat · 110 cm wide · 3:00 trial · 5 s habituation");
  });

  it("recognizes every maze on the setup page", () => {
    const ids = ["epm", "y_maze", "water_maze", "barnes_maze", "zero_maze", "radial_arm", "open_field", "three_zone"];
    expect(ids.map((mazeId) => read(trackingUrl({ ...setup, mazeId })).templateId)).toEqual([
      "elevated-plus", "y-maze", "water-maze", "barnes-maze", "zero-maze", "radial-arm", "open-field", "three-chamber",
    ]);
  });

  it("keeps novel-object zones for a novel-object project, unless another maze was picked", () => {
    expect(mazeForProject("nor")).toBe("open_field");
    expect(read(trackingUrl({ ...setup, mazeId: "open_field", projectTemplate: "nor" })).templateId).toBe("novel-object");
    expect(read(trackingUrl({ ...setup, projectTemplate: "nor" })).templateId).toBe("elevated-plus");
  });

  it("has no plan without a setup, and ignores nonsense in the address", () => {
    expect(describeProtocol(read("/track"))).toBeNull();
    expect(read("/track?maze=sofa&duration=abc&habituation=-4&species=cat")).toEqual({
      templateId: null, species: null, widthCm: null, durationSeconds: null, habituationSeconds: 0,
    });
    expect(resolveTemplate("water-maze")).toBe("water-maze");
  });
});

describe("zero maze", () => {
  const arena: Arena = { shape: "circle", rect: { x: 0, y: 0, w: 200, h: 200 } };
  const zones = buildZones("zero-maze", arena, defaultParams("zero-maze"));
  const at = (x: number, y: number) => zones.filter((z) => pointInPolygon({ x, y }, z.polygon)).map((z) => z.name);

  it("has four quadrants on the ring and nothing in the hole", () => {
    expect([at(100, 10), at(190, 100), at(100, 190), at(10, 100), at(100, 100)]).toEqual([
      ["Open quadrant N"], ["Closed quadrant E"], ["Open quadrant S"], ["Closed quadrant W"], [],
    ]);
  });

  it("reports open quadrant time", () => {
    // 5 s in the north (open) quadrant, then 15 s in the east (closed) one.
    const track: TrackPoint[] = Array.from({ length: 201 }, (_, i) => ({ t: i / 10, x: i < 50 ? 100 : 190, y: i < 50 ? 10 : 100, found: true, area: 50 }));
    const open = testMeasures("zero-maze", { summary: summarize(track, zones, 2), zones, track })[0];
    expect(open.label).toBe("Open quadrant time");
    expect(open.value).toBeCloseTo(25, 0);
  });
});
