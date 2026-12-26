import { buildApp } from "./app.ts";
import { altVivoAuth, remoteKeys } from "./auth.ts";
import { connect, eraseDeleted, migrate } from "./db.ts";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
}

const db = connect(env("DATABASE_URL"));
const app = buildApp({
  db,
  origin: env("ALTVIVO_PUBLIC_ORIGIN"),
  authenticate: altVivoAuth({
    keys: remoteKeys(env("ALTVIVO_JWKS_URL")),
    issuer: env("ALTVIVO_JWT_ISSUER"),
    cookie: env("ALTVIVO_ACCESS_COOKIE"),
  }),
  logger: true,
});

await migrate(db);
const erase = () => eraseDeleted(db).catch((err: Error) => app.log.error({ err }, "erasing deleted projects failed"));
void erase();
setInterval(() => void erase(), 24 * 60 * 60 * 1000).unref();
await app.listen({ host: "0.0.0.0", port: Number(process.env.PORT ?? 8090) });

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    void app.close().then(() => db.end()).then(() => process.exit(0));
  });
}
