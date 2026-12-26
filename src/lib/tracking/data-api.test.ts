import { afterEach, expect, it, vi } from "vitest";
import { fetchProjects, saveTrial, setSessionRefresher } from "./data-api.ts";
import type { TrialRecord } from "./project-store.ts";
import { SAMPLE_PROJECTS } from "./sample-projects.ts";

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const respond = (...answers: (Response | Error)[]) => {
  const mock = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = answers.shift();
    if (!next || next instanceof Error) throw next ?? new Error("unexpected request");
    return next;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
};
afterEach(() => setSessionRefresher(null));

it("renews a session that lapsed during a trial and repeats the save", async () => {
  const mock = respond(json(401, { error: "session_expired" }), json(200, { trialNumber: 1 }));
  const refresh = vi.fn(async () => true);
  setSessionRefresher(refresh);
  await saveTrial({ id: "t1" } as TrialRecord, SAMPLE_PROJECTS[0]);
  expect(refresh).toHaveBeenCalledOnce();
  expect(mock).toHaveBeenCalledTimes(2);
  expect(mock.mock.calls[1][0]).toBe("/api/v1/projects/proj-1/trials/t1");
});

it("explains sign-out, outages and lost connections", async () => {
  respond(json(401, {}));
  await expect(fetchProjects()).rejects.toThrow(/session has ended/);
  respond(new Response("<html>", { status: 200, headers: { "Content-Type": "text/html" } }));
  await expect(fetchProjects()).rejects.toThrow(/not available/);
  respond(json(413, { error: { message: "Too long." } }));
  await expect(fetchProjects()).rejects.toThrow("Too long.");
  respond(new TypeError("Failed to fetch"));
  await expect(fetchProjects()).rejects.toThrow(/internet connection/);
});
