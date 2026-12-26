import type { ProjectItem } from "@/pages/dashboard/page.tsx";
import type { TrialRecord } from "./project-store.ts";

/** A trial as listed: everything except the per-sample trajectory and speed. */
export type TrialListItem = Omit<TrialRecord, "trajectory" | "speedSeries">;

const BASE = "/api/v1";
const TIMEOUT_MS = 60_000;

export class DataApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "DataApiError";
    this.status = status;
  }
}

let refreshSession: (() => Promise<boolean>) | null = null;
/** Set by the sign-in provider: renews a session that lapsed, for example during a long trial. */
export function setSessionRefresher(refresher: (() => Promise<boolean>) | null) {
  refreshSession = refresher;
}

async function request<T>(method: "GET" | "PUT" | "POST", path: string, body?: unknown): Promise<T> {
  const send = () =>
    fetch(BASE + path, {
      method,
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  let res: Response;
  try {
    res = await send();
    if (res.status === 401 && (await refreshSession?.())) res = await send();
  } catch {
    throw new DataApiError(0, "Could not reach aMaze. Check your internet connection and try again.");
  }
  if (res.status === 401) throw new DataApiError(401, "Your session has ended. Sign in again in another tab, then retry here.");
  // An outage page is HTML, never a valid answer.
  const data: unknown = res.headers.get("content-type")?.includes("application/json") ? await res.json().catch(() => null) : null;
  if (!res.ok || data === null) {
    const message = (data as { error?: { message?: string } } | null)?.error?.message;
    throw new DataApiError(res.status, message ?? "aMaze is not available right now. Please try again in a minute.");
  }
  return data as T;
}

const projectPath = (id: string) => `/projects/${encodeURIComponent(id)}`;
const trialPath = (projectId: string, id: string) => `${projectPath(projectId)}/trials/${encodeURIComponent(id)}`;

function fromServer(p: ProjectItem): ProjectItem {
  return {
    ...p,
    createdAt: new Date(p.createdAt).toLocaleDateString(),
    lastModified: new Date(p.lastModified).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }),
  };
}
/** The server keeps the id, dates and trial count itself. */
function toServer({ id: _id, createdAt: _c, lastModified: _m, trialCount: _t, ...rest }: ProjectItem) {
  return rest;
}

export async function fetchProjects(): Promise<ProjectItem[]> {
  return (await request<{ projects: ProjectItem[] }>("GET", "/projects")).projects.map(fromServer);
}

export async function fetchProject(id: string): Promise<{ project: ProjectItem; trials: TrialListItem[] }> {
  const r = await request<{ project: ProjectItem; trials: TrialListItem[] }>("GET", projectPath(id));
  return { project: fromServer(r.project), trials: r.trials };
}

export async function fetchTrial(projectId: string, id: string): Promise<TrialRecord> {
  return (await request<{ trial: TrialRecord }>("GET", trialPath(projectId, id))).trial;
}

export async function saveProject(project: ProjectItem): Promise<ProjectItem> {
  return fromServer((await request<{ project: ProjectItem }>("PUT", projectPath(project.id), toServer(project))).project);
}

export async function deleteProject(id: string): Promise<void> {
  await request("POST", `${projectPath(id)}/delete`);
}
export async function restoreProject(id: string): Promise<void> {
  await request("POST", `${projectPath(id)}/restore`);
}

/** Stores a trial and its project together. Safe to repeat: the same trial is never stored twice. */
export async function saveTrial(trial: TrialRecord, project: ProjectItem): Promise<void> {
  await request("PUT", trialPath(project.id, trial.id), { trial, project: toServer(project) });
}
