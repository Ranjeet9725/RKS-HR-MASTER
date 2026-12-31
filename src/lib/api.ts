import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { getCurrentUser, CurrentUser, clientInfo } from "./auth";
import { Permission } from "./permissions";
import { HttpError } from "./util";

export interface Ctx {
  req: NextRequest;
  user: CurrentUser;
  companyId: string;
  params: Record<string, string>;
  ip: string;
  can: (p: Permission) => boolean;
}

type Handler = (ctx: Ctx) => Promise<unknown>;

/**
 * Wraps an API route: requires login, optional permission(s), turns errors into JSON.
 * perm = null -> any logged-in user (handler must check further, e.g. staff self-service).
 */
export function api(perm: Permission | Permission[] | null, fn: Handler) {
  return async (req: NextRequest, context: { params: Promise<Record<string, string>> }) => {
    try {
      const user = await getCurrentUser();
      if (!user) return NextResponse.json({ error: "Please login again" }, { status: 401 });
      const need = perm === null ? [] : Array.isArray(perm) ? perm : [perm];
      if (need.length && !need.some((p) => user.perms.has(p)))
        return NextResponse.json({ error: "You do not have permission for this action" }, { status: 403 });
      const { ip } = await clientInfo();
      const params = context?.params ? await context.params : {};
      const out = await fn({ req, user, companyId: user.companyId, params, ip, can: (p) => user.perms.has(p) });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (e instanceof ZodError) {
    const msg = e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ");
    return NextResponse.json({ error: msg }, { status: 400 });
  }
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
    return NextResponse.json({ error: "Duplicate entry: this record already exists" }, { status: 409 });
  console.error(e);
  return NextResponse.json({ error: e instanceof Error ? e.message : "Server error" }, { status: 500 });
}

export async function body<T = Record<string, unknown>>(req: NextRequest): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, "Invalid request body");
  }
}

export function fileResponse(data: Uint8Array | Buffer | string, filename: string, mime: string, inline = false) {
  const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  return new NextResponse(bytes as BodyInit, {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${filename.replace(/[^\w.\-]/g, "_")}"`,
    },
  });
}
