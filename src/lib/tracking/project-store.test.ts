import { beforeEach, describe, expect, it, vi } from "vitest";
import { findLocalProjects, forgetLocalProject, getSampleProject, trialCaveat, type TrialRecord } from "./project-store.ts";
import { SAMPLE_PROJECTS } from "./sample-projects.ts";
import { fitFrame, trialFrame } from "./track-map.ts";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

const trial = (id: string, projectId: string) =>
  ({
    id,
    projectId,
    animalNumber: id,
    trialNumber: 1,
    experimentalSettings: { videoSource: "video", arena: { shape: "rect", rect: { x: 60, y: 40, w: 300, h: 300 } } },
    metrics: {},
    zoneStats: [],
    trajectory: [],
    speedSeries: [],
  }) as unknown as TrialRecord;
const put = (projects: object[], trials: Record<string, unknown>) => {
  store.set("amaze:projects", JSON.stringify(projects));
  for (const [id, t] of Object.entries(trials)) store.set(`amaze:project_${id}_trials`, typeof t === "string" ? t : JSON.stringify(t));
};

describe("work kept in the browser by earlier versions", () => {
  it("ignores demonstration projects and invented trials", () => {
    put(SAMPLE_PROJECTS, { "proj-1": [trial("trial-proj-1-1", "proj-1")] });
    expect(findLocalProjects()).toEqual([]);
  });

  it("finds real trials oldest first, repairs their project and recovers old zone results", () => {
    const zones = [{ id: "center", name: "Center", entries: 4 }];
    put([{ id: "proj-z", name: "Mine" }], {
      "proj-z": [
        { ...trial("b", "proj-z"), trialNumber: 4 },
        { ...trial("a", "proj-z"), trialNumber: 3, zoneStats: undefined, zones, trajectory: undefined },
        trial("trial-proj-z-1", "proj-z"),
      ],
    });
    const [found] = findLocalProjects();
    expect(found.project).toMatchObject({ id: "proj-z", name: "Mine", tags: [], metricsSummary: [] });
    expect(found.trials.map((t) => t.id)).toEqual(["a", "b"]);
    expect(found.trials[0]).toMatchObject({ zoneStats: zones, trajectory: [] });
  });

  it("moves real trials out of a demonstration project, without its invented details", () => {
    put(SAMPLE_PROJECTS, { "proj-1": [trial("real", "proj-1")] });
    const [found] = findLocalProjects();
    expect(found).toMatchObject({ localId: "proj-1", project: { id: "imported-proj-1", metricsSummary: [], subjectCount: 1 } });
    expect(found.trials[0].projectId).toBe("imported-proj-1");
  });

  it("forgets only the project that was stored, and leaves unreadable data alone", () => {
    put([{ id: "one", name: "1" }, { id: "two", name: "2" }, { id: "bad", name: "3" }], { one: [trial("a", "one")], two: [trial("b", "two")], bad: "{broken" });
    forgetLocalProject("one");
    expect(findLocalProjects().map((p) => p.localId)).toEqual(["two"]);
    expect(store.get("amaze:project_bad_trials")).toBe("{broken");
  });
});

it("marks trials that are not real recordings", () => {
  expect(getSampleProject("proj-1")?.trials.map(trialCaveat)).toEqual(["sample", "sample"]);
  expect(getSampleProject("proj-real")).toBeNull();
  const t = trial("a", "p");
  expect(trialCaveat(t)).toBeNull();
  for (const [source, caveat] of [["upload", "simulated"], ["demo", "demo"], ["camera", null]]) {
    t.experimentalSettings.videoSource = source as string;
    expect(trialCaveat(t)).toBe(caveat);
  }
});

describe("track map", () => {
  it("uses the stored frame, and infers it for older trials", () => {
    const t = trial("a", "p");
    expect(trialFrame(t)).toEqual({ w: 480, h: 340 });
    t.experimentalSettings.frame = { w: 480, h: 360 };
    expect(trialFrame(t)).toEqual({ w: 480, h: 360 });
    expect(fitFrame({ w: 480, h: 360 }, 640, 360)).toEqual({ scale: 1, dx: 80, dy: 0 });
  });
});
