import { api, fileResponse } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

async function find(companyId: string, staffId: string, docId: string) {
  const d = await prisma.staffDocument.findFirst({ where: { id: docId, staffId, staff: { companyId } } });
  if (!d) throw new HttpError(404, "Document not found");
  return d;
}

export const GET = api("staff.view", async ({ params, companyId }) => {
  const d = await find(companyId, params.id, params.docId);
  return fileResponse(d.data, d.name, d.mimeType, true);
});

export const DELETE = api("staff.edit", async (ctx) => {
  const d = await find(ctx.companyId, ctx.params.id, ctx.params.docId);
  await prisma.staffDocument.delete({ where: { id: d.id } });
  await audit(ctx, "DELETE", "StaffDocument", d.id, { name: d.name });
  return { ok: true };
});
