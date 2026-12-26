import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

export type Db = pg.Pool;

export function connect(connectionString: string): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    application_name: "amaze-api",
  });
  // A dropped idle connection must not end the process; the pool opens a new one.
  pool.on("error", (err) => console.error("database connection lost:", err.message));
  return pool;
}

export async function transaction<T>(db: Db, run: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  let broken: Error | undefined;
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch((e: Error) => (broken = e));
    throw err;
  } finally {
    client.release(broken);
  }
}

/** Permanently erases projects, with their trials, 30 days after they were deleted. */
export async function eraseDeleted(db: Db): Promise<void> {
  const expired = "deleted_at < now() - interval '30 days'";
  await transaction(db, async (c) => {
    // Locked first, so a project being restored right now is not erased.
    const { rows } = await c.query<{ user_id: string; id: string }>(`SELECT user_id, id FROM projects WHERE ${expired} FOR UPDATE`);
    for (const p of rows) {
      await c.query("DELETE FROM trials WHERE user_id = $1 AND project_id = $2", [p.user_id, p.id]);
      await c.query("DELETE FROM projects WHERE user_id = $1 AND id = $2", [p.user_id, p.id]);
    }
  });
}

/** Applies new files from migrations/ in name order. Safe when several instances start together. */
export async function migrate(db: Db): Promise<void> {
  const dir = new URL("../migrations/", import.meta.url);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  await transaction(db, async (c) => {
    await c.query("SELECT pg_advisory_xact_lock(726001)");
    await c.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await c.query<{ name: string }>("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      await c.query(await readFile(new URL(file, dir), "utf8"));
      await c.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    }
  });
}
