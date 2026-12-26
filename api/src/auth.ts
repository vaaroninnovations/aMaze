import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { FastifyRequest } from "fastify";

/** Returns the signed-in user's id, or null when the request is not authenticated. */
export type Authenticate = (req: FastifyRequest) => Promise<string | null>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function readCookie(header: string | undefined, name: string): string | null {
  for (const part of header?.split(";") ?? []) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/**
 * Caddy has already confirmed the licence and passes the user in X-AltVivo-User-Id. The signed session
 * cookie is checked again here, so nothing else on the internal network can pose as a user.
 */
export function altVivoAuth(o: { keys: JWTVerifyGetKey; issuer: string; cookie: string }): Authenticate {
  return async (req) => {
    const claimed = req.headers["x-altvivo-user-id"];
    const token = readCookie(req.headers.cookie, o.cookie);
    if (typeof claimed !== "string" || !UUID.test(claimed) || !token) return null;
    try {
      const { payload } = await jwtVerify(token, o.keys, { issuer: o.issuer, algorithms: ["RS256"], clockTolerance: 30 });
      return payload.sub === claimed ? claimed : null;
    } catch (err) {
      // An unreachable key server is an outage, not a bad session.
      const code = (err as { code?: string }).code ?? "";
      if (/^ERR_(JWT|JWS|JOSE_ALG|JWKS_NO)/.test(code)) return null;
      throw err;
    }
  };
}

export const remoteKeys = (url: string) => createRemoteJWKSet(new URL(url));
