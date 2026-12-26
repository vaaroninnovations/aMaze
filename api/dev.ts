// Local development only: a PostgreSQL kept in api/.data and one fixed user, on this computer only.
// Not copied into the container image.
import EmbeddedPostgres from "embedded-postgres";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildApp } from "./src/app.ts";
import { connect, migrate } from "./src/db.ts";

const databaseDir = process.env.AMAZE_DEV_DATA ?? fileURLToPath(new URL(".data", import.meta.url));
const port = 54329;
const pg = new EmbeddedPostgres({ databaseDir, user: "amaze", password: "amaze", port, persistent: true, onLog: () => {} });
if (!existsSync(`${databaseDir}/PG_VERSION`)) await pg.initialise();
await pg.start();

const db = connect(`postgresql://amaze:amaze@127.0.0.1:${port}/postgres`);
await migrate(db);
const app = buildApp({
  db,
  origin: process.env.AMAZE_DEV_ORIGIN ?? "http://127.0.0.1:5173",
  authenticate: async () => "00000000-0000-4000-8000-000000000001",
});
await app.listen({ host: "127.0.0.1", port: 8090 });
console.log("aMaze API ready on http://127.0.0.1:8090");
