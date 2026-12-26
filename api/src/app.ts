import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import type pg from "pg";
import { z } from "zod";
import type { Authenticate } from "./auth.ts";
import { transaction, type Db } from "./db.ts";

/** About three hours of tracking at 30 frames per second. */
const MAX_BODY = 32 * 1024 * 1024;

const Id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const Params = z.object({ projectId: Id });
const TrialParams = z.object({ projectId: Id, trialId: Id });
const Project = z.looseObject({ name: z.string().trim().min(1).max(300) });
const Trial = z.looseObject({
  createdAt: z.iso.datetime({ offset: true }),
  trajectory: z.array(z.unknown()),
  speedSeries: z.array(z.unknown()),
});

class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const notFound = (what: string) => new ApiError(404, "NOT_FOUND", `${what} not found.`);

type ProjectRow = { id: string; data: object; created_at: Date; updated_at: Date; trial_count: number };
type TrialRow = { id: string; project_id: string; trial_number: number; summary: object; samples?: object; created_at: Date };

// Stored columns win over whatever the browser put inside the document.
const projectOut = (r: ProjectRow) => ({
  ...r.data,
  id: r.id,
  createdAt: r.created_at.toISOString(),
  lastModified: r.updated_at.toISOString(),
  trialCount: r.trial_count,
});
const trialOut = (r: TrialRow) => ({
  ...r.summary,
  ...r.samples,
  id: r.id,
  projectId: r.project_id,
  trialNumber: r.trial_number,
  createdAt: r.created_at.toISOString(),
});

const PROJECT_SELECT = `
  SELECT p.id, p.data, p.created_at, p.updated_at,
         (SELECT count(*)::int FROM trials t WHERE t.user_id = p.user_id AND t.project_id = p.id) AS trial_count
  FROM projects p WHERE p.user_id = $1 AND p.deleted_at IS NULL`;

export function buildApp(o: { db: Db; authenticate: Authenticate; origin: string; logger?: boolean }): FastifyInstance {
  const { db } = o;
  const app = Fastify({ logger: o.logger ?? false, bodyLimit: MAX_BODY });
  const users = new WeakMap<FastifyRequest, string>();
  const user = (req: FastifyRequest) => users.get(req) as string;

  app.setErrorHandler((err, req, reply) => {
    const send = (status: number, code: string, message: string) => reply.code(status).send({ error: { code, message } });
    if (err instanceof ApiError) return send(err.status, err.code, err.message);
    if (err instanceof z.ZodError) return send(400, "INVALID", "The request is not valid.");
    const { statusCode, code } = err as { statusCode?: number; code?: string };
    if (statusCode === 413) return send(413, "TOO_LARGE", "This recording is too long to store. Export it instead.");
    if (statusCode && statusCode < 500) return send(statusCode, code ?? "BAD_REQUEST", (err as Error).message);
    req.log.error({ err }, "request failed");
    return send(503, "UNAVAILABLE", "The aMaze database is not available right now. Please try again.");
  });
  app.setNotFoundHandler(() => {
    throw notFound("Page");
  });

  app.get("/healthz", async () => {
    await db.query("SELECT 1");
    return { ok: true };
  });

  app.register(async (api) => {
    api.addHook("onRequest", async (req, reply) => {
      reply.header("Cache-Control", "no-store");
      // Session cookies are shared by every altvivo.bio site, so changes are accepted only from aMaze's own pages.
      if (req.method !== "GET" && req.headers.origin !== o.origin) {
        throw new ApiError(403, "BAD_ORIGIN", "This request did not come from aMaze.");
      }
      const id = await o.authenticate(req);
      if (!id) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in again.");
      users.set(req, id);
    });

    const findProject = async (c: pg.Pool | pg.PoolClient, userId: string, projectId: string) => {
      const { rows } = await c.query<ProjectRow>(`${PROJECT_SELECT} AND p.id = $2`, [userId, projectId]);
      if (!rows[0]) throw notFound("Project");
      return projectOut(rows[0]);
    };
    /** Creates or updates a project, and brings it back if it had been deleted. */
    const putProject = (c: pg.Pool | pg.PoolClient, userId: string, projectId: string, data: object) =>
      c.query(
        `INSERT INTO projects (user_id, id, data) VALUES ($1, $2, $3)
         ON CONFLICT (user_id, id) DO UPDATE SET data = EXCLUDED.data, updated_at = now(), deleted_at = NULL`,
        [userId, projectId, JSON.stringify(data)],
      );

    api.get("/projects", async (req) => {
      const { rows } = await db.query<ProjectRow>(`${PROJECT_SELECT} ORDER BY p.updated_at DESC`, [user(req)]);
      return { projects: rows.map(projectOut) };
    });

    api.get("/projects/:projectId", async (req) => {
      const { projectId } = Params.parse(req.params);
      const project = await findProject(db, user(req), projectId);
      const { rows } = await db.query<TrialRow>(
        `SELECT id, project_id, trial_number, summary, created_at FROM trials
         WHERE user_id = $1 AND project_id = $2 ORDER BY trial_number DESC`,
        [user(req), projectId],
      );
      return { project, trials: rows.map(trialOut) };
    });

    api.put("/projects/:projectId", async (req) => {
      const { projectId } = Params.parse(req.params);
      await putProject(db, user(req), projectId, Project.parse(req.body));
      return { project: await findProject(db, user(req), projectId) };
    });

    // Deleting hides the project so it can be undone; eraseDeleted() removes it for good after 30 days.
    for (const [path, deleted] of [["/projects/:projectId/delete", true], ["/projects/:projectId/restore", false]] as const) {
      api.post(path, async (req) => {
        const { projectId } = Params.parse(req.params);
        const r = await db.query(
          `UPDATE projects SET deleted_at = CASE WHEN $3 THEN now() END WHERE user_id = $1 AND id = $2`,
          [user(req), projectId, deleted],
        );
        if (!r.rowCount) throw notFound("Project");
        return { ok: true };
      });
    }

    api.get("/projects/:projectId/trials/:trialId", async (req) => {
      const { projectId, trialId } = TrialParams.parse(req.params);
      const { rows } = await db.query<TrialRow>(
        `SELECT t.id, t.project_id, t.trial_number, t.summary, t.samples, t.created_at
         FROM trials t JOIN projects p ON p.user_id = t.user_id AND p.id = t.project_id AND p.deleted_at IS NULL
         WHERE t.user_id = $1 AND t.project_id = $2 AND t.id = $3`,
        [user(req), projectId, trialId],
      );
      if (!rows[0]) throw notFound("Trial");
      return { trial: trialOut(rows[0]) };
    });

    /** Stores a trial, with its project when that is new. Sending the same trial again changes nothing. */
    api.put("/projects/:projectId/trials/:trialId", async (req) => {
      const { projectId, trialId } = TrialParams.parse(req.params);
      const body = z.object({ trial: Trial, project: Project.optional() }).parse(req.body);
      const { trajectory, speedSeries, ...summary } = body.trial;
      const userId = user(req);
      return transaction(db, async (c) => {
        if (body.project) await putProject(c, userId, projectId, body.project);
        // Locks the project, so two trials saved at once get different numbers.
        const touched = await c.query(
          `UPDATE projects SET updated_at = now() WHERE user_id = $1 AND id = $2 AND deleted_at IS NULL`,
          [userId, projectId],
        );
        if (!touched.rowCount) throw notFound("Project");
        const existing = await c.query<{ project_id: string; trial_number: number }>(
          `SELECT project_id, trial_number FROM trials WHERE user_id = $1 AND id = $2`,
          [userId, trialId],
        );
        if (existing.rows[0]) {
          if (existing.rows[0].project_id !== projectId) throw new ApiError(409, "CONFLICT", "This trial is already stored in another project.");
          return { trialNumber: existing.rows[0].trial_number };
        }
        const { rows } = await c.query<{ trial_number: number }>(
          `INSERT INTO trials (user_id, project_id, id, trial_number, summary, samples, created_at)
           SELECT $1, $2, $3, COALESCE(max(trial_number), 0) + 1, $4, $5, $6 FROM trials WHERE user_id = $1 AND project_id = $2
           RETURNING trial_number`,
          [userId, projectId, trialId, JSON.stringify(summary), JSON.stringify({ trajectory, speedSeries }), body.trial.createdAt],
        );
        return { trialNumber: rows[0]?.trial_number };
      });
    });
  }, { prefix: "/api/v1" });

  return app;
}
