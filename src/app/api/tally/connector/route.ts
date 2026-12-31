// Called only by the Tally Connector program on the Tally PC / laptop. It signs in with the connector key
// (header x-connector-key), not with a user login. It can only read vouchers a person queued and report Tally's answer.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { notifyAdmins } from "@/lib/audit";
import { companyForConnector, connectorPoll, connectorResults } from "@/lib/tally";
import { HttpError } from "@/lib/util";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("poll"),
    info: z.object({
      tallyOk: z.boolean(),
      tallyUrl: z.string().max(200).optional(),
      companies: z.array(z.string().max(200)).max(100).optional(),
      error: z.string().max(1000).optional().nullable(),
      version: z.string().max(20).optional(),
      computer: z.string().max(100).optional(),
    }),
  }),
  z.object({
    action: z.literal("result"),
    results: z.array(z.object({ id: z.string().max(40), response: z.string().max(200000).optional().nullable(), error: z.string().max(2000).optional().nullable() })).max(50),
  }),
]);

export async function POST(req: NextRequest) {
  try {
    const company = await companyForConnector(req.headers.get("x-connector-key"));
    const b = schema.parse(await req.json());
    if (b.action === "poll") return NextResponse.json(await connectorPoll(company.id, { ...b.info, error: b.info.error ?? undefined }));
    const results = await connectorResults(company.id, b.results);
    const failed = results.filter((r) => !r.ok);
    await prisma.auditLog.create({
      data: { companyId: company.id, action: "POST_TALLY", entity: "TallyVoucher", details: { posted: results.length - failed.length, failed: failed.length, via: "Tally Connector" } },
    });
    if (failed.length) await notifyAdmins(company.id, "Tally posting errors", `${failed.length} voucher(s) failed in Tally: ${failed[0].message}`.slice(0, 300), "/tally", ["SUPER_ADMIN", "ACCOUNTANT"]);
    return NextResponse.json({ results });
  } catch (e) {
    if (e instanceof HttpError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof z.ZodError) return NextResponse.json({ error: "Bad request from connector" }, { status: 400 });
    console.error(e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
