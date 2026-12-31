// JWT session cookie helpers (edge-safe: used by middleware too).
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "rks_session";
export const COMPANY_COOKIE = "rks_company";
export interface SessionPayload {
  uid: string;
  role: string;
}

// AUTH_SECRET signs the login cookie. If it is not set (e.g. a fresh Vercel deploy), a key is derived from the
// secret DATABASE_URL so the site still works; setting AUTH_SECRET yourself is recommended.
let cached: Uint8Array | null = null;
async function key() {
  if (cached) return cached;
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 16) return (cached = new TextEncoder().encode(s));
  const db = process.env.DATABASE_URL;
  if (!db) throw new Error("AUTH_SECRET missing or too short in .env");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rks-hr-session:" + db));
  return (cached = new Uint8Array(digest));
}

export async function signSession(p: SessionPayload) {
  return new SignJWT({ ...p }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("12h").sign(await key());
}

export async function verifySession(token?: string | null): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, await key());
    return { uid: String(payload.uid), role: String(payload.role) };
  } catch {
    return null;
  }
}
