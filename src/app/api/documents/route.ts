import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/webp", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];

export const GET = api("documents.send", async ({ companyId }) =>
  prisma.sharedDocument.findMany({ where: { companyId }, select: { id: true, name: true, description: true, mimeType: true, size: true, createdAt: true }, orderBy: { createdAt: "desc" } }),
);

export const POST = api("documents.send", async (ctx) => {
  const form = await ctx.req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a file");
  if (!ALLOWED.includes(file.type)) throw new HttpError(400, "Allowed: PDF, JPG, PNG, WEBP, Excel (.xlsx), Word (.docx)");
  if (file.size > 10 * 1024 * 1024) throw new HttpError(400, "File is larger than 10 MB");
  const d = await prisma.sharedDocument.create({
    data: { companyId: ctx.companyId, name: file.name, description: String(form.get("description") || "") || null, mimeType: file.type, size: file.size, data: Buffer.from(await file.arrayBuffer()), uploadedById: ctx.user.id },
    select: { id: true, name: true },
  });
  await audit(ctx, "UPLOAD", "SharedDocument", d.id, { name: d.name });
  return d;
});
