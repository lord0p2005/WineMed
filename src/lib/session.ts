/**
 * Anonymous session cookie + a cheap server-side rate limit for judge calls.
 * No account required: the cookie only prevents double-awarding and abuse.
 */
import { cookies } from "next/headers";
import { RATE_LIMIT_PER_MINUTE } from "./constants";

export const SESSION_COOKIE = "mr_session";

export async function getSessionId(): Promise<string> {
  const jar = await cookies();
  let sid = jar.get(SESSION_COOKIE)?.value;
  if (!sid || !/^[0-9a-f-]{36}$/.test(sid)) {
    sid = crypto.randomUUID();
    jar.set(SESSION_COOKIE, sid, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });
  }
  return sid;
}

interface Bucket {
  count: number;
  resetAt: number;
}
const g = globalThis as unknown as { __medroundRate?: Map<string, Bucket> };
function buckets(): Map<string, Bucket> {
  if (!g.__medroundRate) g.__medroundRate = new Map();
  return g.__medroundRate;
}

/** Returns true when the request is allowed. */
export function rateLimit(session: string): boolean {
  const now = Date.now();
  const map = buckets();
  const b = map.get(session);
  if (!b || now >= b.resetAt) {
    map.set(session, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  b.count += 1;
  return b.count <= RATE_LIMIT_PER_MINUTE;
}
