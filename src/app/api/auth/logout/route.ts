import { NextResponse } from "next/server";
import { SESSION_COOKIE, COMPANY_COOKIE } from "@/lib/session-token";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE);
  res.cookies.delete(COMPANY_COOKIE);
  return res;
}
