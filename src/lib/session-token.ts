// JWT session cookie helpers (edge-safe: used by middleware too).
import { SignJWT, jwtVerify } from "jose";

export const SESSION_COOKIE = "rks_session";
export const COMPANY_COOKIE = "rks_company";
export interface SessionPayload {
  uid: string;
  role: string;
}

function key() {
  const s = process.env.AUTH_SECRET;
  if (!s || s.length < 16) throw new Error("AUTH_SECRET missing or too short in .env");
  return new TextEncoder().encode(s);
}

export async function signSession(p: SessionPayload) {
  return new SignJWT({ ...p }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("12h").sign(key());
}

export async function verifySession(token?: string | null): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    return { uid: String(payload.uid), role: String(payload.role) };
  } catch {
    return null;
  }
}
