import { api } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

const ALLOWED = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const MAX = 5 * 1024 * 1024;

export const POST = api("staff.edit", async (ctx) => {
  const staff = await prisma.staff.findFirst({ where: { id: ctx.params.id, companyId: ctx.companyId } });
  if (!staff) throw new HttpError(404, "Staff not found");
  const form = await ctx.req.formData();
  const file = form.get("file");
  const docType = String(form.get("docType") || "Other");
  if (!(file instanceof File)) throw new HttpError(400, "Choose a file");
  if (!ALLOWED.includes(file.type)) throw new HttpError(400, "Only PDF, PNG, JPG or WEBP files are allowed");
  if (file.size > MAX) throw new HttpError(400, "File is larger than 5 MB");
  const doc = await prisma.staffDocument.create({
    data: { staffId: staff.id, name: file.name, docType, mimeType: file.type, size: file.size, data: Buffer.from(await file.arrayBuffer()) },
    select: { id: true, name: true, docType: true, mimeType: true, size: true, uploadedAt: true },
  });
  await audit(ctx, "UPLOAD", "StaffDocument", doc.id, { staffCode: staff.staffCode, name: file.name, docType });
  return doc;
});
