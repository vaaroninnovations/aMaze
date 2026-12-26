import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import EmbeddedPostgres from "embedded-postgres";
import type { FastifyInstance } from "fastify";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import pg from "pg";
import { buildApp } from "../src/app.ts";
import { altVivoAuth } from "../src/auth.ts";
import { connect, eraseDeleted, migrate, type Db } from "../src/db.ts";

const ORIGIN = "https://amaze.altvivo.bio";
const ISSUER = "https://api.altvivo.bio";
const ANA = "11111111-1111-4111-8111-111111111111";
const BEN = "22222222-2222-4222-8222-222222222222";
const PORT = 55000 + Math.floor(Math.random() * 900);
const dir = mkdtempSync(path.join(tmpdir(), "amaze-pg-"));
const server = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port: PORT, persistent: false, onLog: () => {} });

let db: Db;
let app: FastifyInstance;
let sign: (sub: string, exp?: string) => Promise<string>;

before(async () => {
  await server.initialise();
  await server.start();
  // The same role and database that provision-spoke-db.sh creates.
  const su = new pg.Client({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres` });
  await su.connect();
  await su.query(`CREATE ROLE amaze LOGIN PASSWORD 'pw'`);
  await su.query(`CREATE DATABASE amaze OWNER amaze TEMPLATE template0`);
  await su.end();
  db = connect(`postgresql://amaze:pw@127.0.0.1:${PORT}/amaze`);
  await Promise.all([migrate(db), migrate(db)]);

  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k", alg: "RS256" }] });
  sign = (sub, exp = "15m") =>
    new SignJWT({}).setProtectedHeader({ alg: "RS256", kid: "k" }).setSubject(sub).setIssuer(ISSUER).setIssuedAt().setExpirationTime(exp).sign(privateKey);
  app = buildApp({ db, origin: ORIGIN, authenticate: altVivoAuth({ keys, issuer: ISSUER, cookie: "altvivo_at" }) });
});

after(async () => {
  await app?.close();
  await db?.end();
  await server.stop();
  await rm(dir, { recursive: true, force: true });
});

async function call(userId: string, method: "GET" | "PUT" | "POST", url: string, payload?: object, headers: Record<string, string> = {}) {
  const res = await app.inject({
    method,
    url: `/api/v1${url}`,
    payload,
    headers: { "x-altvivo-user-id": userId, cookie: `a=b; altvivo_at=${await sign(userId)}`, origin: ORIGIN, ...headers },
  });
  return { status: res.statusCode, body: res.json() };
}

const trial = (extra: object = {}) => ({
  createdAt: "2026-12-26T10:00:00.000Z",
  animalNumber: "M-01",
  trajectory: [{ x: 1, y: 2, t: 0, speed: 0 }],
  speedSeries: [{ t: 0, speed: 0, isMoving: false }],
  ...extra,
});

test("stores a trial with its new project and lists it without per-sample data", async () => {
  const saved = await call(ANA, "PUT", "/projects/p1/trials/t1", { trial: trial(), project: { name: "Study", trialCount: 99 } });
  assert.deepEqual(saved, { status: 200, body: { trialNumber: 1 } });
  const { body } = await call(ANA, "GET", "/projects/p1");
  assert.equal(body.project.name, "Study");
  assert.equal(body.project.trialCount, 1);
  assert.equal(body.trials[0].animalNumber, "M-01");
  assert.equal(body.trials[0].trajectory, undefined);
  const full = await call(ANA, "GET", "/projects/p1/trials/t1");
  assert.deepEqual(full.body.trial, { ...trial(), id: "t1", projectId: "p1", trialNumber: 1 });
});

test("repeating a save does not duplicate the trial", async () => {
  assert.equal((await call(ANA, "PUT", "/projects/p1/trials/t1", { trial: trial() })).body.trialNumber, 1);
  assert.equal((await call(ANA, "GET", "/projects/p1")).body.trials.length, 1);
});

test("trials saved at the same moment get different numbers", async () => {
  const saves = await Promise.all(Array.from({ length: 8 }, (_, i) => call(ANA, "PUT", `/projects/p1/trials/par${i}`, { trial: trial() })));
  assert.deepEqual(saves.map((s) => s.body.trialNumber).sort((a, b) => a - b), [2, 3, 4, 5, 6, 7, 8, 9]);
});

test("people cannot see or change each other's data", async () => {
  assert.deepEqual((await call(BEN, "GET", "/projects")).body.projects, []);
  assert.equal((await call(BEN, "GET", "/projects/p1")).status, 404);
  assert.equal((await call(BEN, "GET", "/projects/p1/trials/t1")).status, 404);
  assert.equal((await call(BEN, "POST", "/projects/p1/delete")).status, 404);
  assert.equal((await call(BEN, "PUT", "/projects/p1/trials/x", { trial: trial() })).status, 404);
  await call(BEN, "PUT", "/projects/p1", { name: "Ben's own p1" });
  assert.equal((await call(ANA, "GET", "/projects/p1")).body.project.name, "Study");
});

test("a deleted project disappears and can be restored with its trials", async () => {
  await call(ANA, "POST", "/projects/p1/delete");
  assert.deepEqual((await call(ANA, "GET", "/projects")).body.projects, []);
  assert.equal((await call(ANA, "GET", "/projects/p1/trials/t1")).status, 404);
  assert.equal((await call(ANA, "PUT", "/projects/p1/trials/late", { trial: trial() })).status, 404);
  await call(ANA, "POST", "/projects/p1/restore");
  assert.equal((await call(ANA, "GET", "/projects")).body.projects[0].trialCount, 9);
});

test("deleted projects are erased for good after 30 days, and only those", async () => {
  for (const id of ["old", "recent", "kept"]) await call(BEN, "PUT", `/projects/${id}/trials/${id}`, { trial: trial(), project: { name: id } });
  await call(BEN, "POST", "/projects/old/delete");
  await call(BEN, "POST", "/projects/recent/delete");
  await db.query("UPDATE projects SET deleted_at = now() - interval '31 days' WHERE id = 'old'");
  await eraseDeleted(db);
  const left = async (sql: string) => (await db.query<{ id: string }>(sql, [BEN])).rows.map((r) => r.id);
  assert.deepEqual(await left("SELECT id FROM projects WHERE user_id = $1 AND id <> 'p1' ORDER BY id"), ["kept", "recent"]);
  assert.deepEqual(await left("SELECT id FROM trials WHERE user_id = $1 ORDER BY id"), ["kept", "recent"]);
});

test("rejects missing, forged, mismatched and expired sessions", async () => {
  const anon = await app.inject({ url: "/api/v1/projects" });
  assert.equal(anon.statusCode, 401);
  assert.equal((await call(ANA, "GET", "/projects", undefined, { cookie: "altvivo_at=x.y.z" })).status, 401);
  assert.equal((await call(ANA, "GET", "/projects", undefined, { cookie: `altvivo_at=${await sign(BEN)}` })).status, 401);
  assert.equal((await call(ANA, "GET", "/projects", undefined, { cookie: `altvivo_at=${await sign(ANA, "-5m")}` })).status, 401);
});

test("accepts changes only from aMaze's own pages", async () => {
  assert.equal((await call(ANA, "PUT", "/projects/p1", { name: "x" }, { origin: "https://xprism.altvivo.bio" })).status, 403);
});

test("rejects invalid input", async () => {
  assert.equal((await call(ANA, "PUT", "/projects/p1", { name: " " })).status, 400);
  assert.equal((await call(ANA, "PUT", "/projects/a%2Fb", { name: "x" })).status, 400);
  assert.equal((await call(ANA, "PUT", "/projects/p1/trials/bad", { trial: { createdAt: "yesterday" } })).status, 400);
});

test("stores a one-hour recording at 30 frames per second", async () => {
  const n = 108_000;
  const big = trial({
    trajectory: Array.from({ length: n }, (_, i) => ({ x: 123.4, y: 234.5, t: i / 30, speed: 12.3 })),
    speedSeries: Array.from({ length: n }, (_, i) => ({ t: i / 30, speed: 12.34, isMoving: true })),
  });
  assert.equal((await call(ANA, "PUT", "/projects/p1/trials/long", { trial: big })).status, 200);
  assert.equal((await call(ANA, "GET", "/projects/p1/trials/long")).body.trial.trajectory.length, n);
});

test("a database outage gives a clear error and recovers", async () => {
  const down = buildApp({ db: connect("postgresql://amaze:pw@127.0.0.1:1/amaze"), origin: ORIGIN, authenticate: async () => ANA });
  const res = await down.inject({ url: "/api/v1/projects" });
  assert.equal(res.statusCode, 503);
  assert.equal((await down.inject({ url: "/healthz" })).statusCode, 503);

  // Cut every open connection, as a database restart would.
  const su = new pg.Client({ connectionString: `postgresql://postgres:postgres@127.0.0.1:${PORT}/postgres` });
  await su.connect();
  await su.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'amaze'");
  await su.end();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal((await call(ANA, "GET", "/projects")).status, 200);
});
