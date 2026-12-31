// Letter templates (GET list / POST save) and issuing letters (POST action=issue|preview)
import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit, nextCounter } from "@/lib/audit";
import { AUTO_FIELDS, CATEGORIES, autoValues, ensureDefaultTemplates, fill, placeholders } from "@/lib/letters";
import { HttpError, todayUTC } from "@/lib/util";

export const GET = api("letters.manage", async ({ companyId, req }) => {
  await ensureDefaultTemplates(companyId);
  const sp = req.nextUrl.searchParams;
  if (sp.get("issued") === "1") {
    const staffId = sp.get("staffId");
    return prisma.issuedLetter.findMany({
      where: { companyId, ...(staffId ? { staffId } : {}) },
      include: { staff: { select: { name: true, staffCode: true } } },
      orderBy: { createdAt: "desc" },
      take: 300,
    });
  }
  const templates = await prisma.letterTemplate.findMany({ where: { companyId }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  return { templates: templates.map((t) => ({ ...t, fields: placeholders(t.body) })), autoFields: AUTO_FIELDS, categories: CATEGORIES };
});

const tplSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2),
  category: z.enum(CATEGORIES),
  title: z.string().trim().min(2),
  body: z.string().min(10),
  forStaff: z.boolean(),
  active: z.boolean().default(true),
});

export const POST = api("letters.manage", async (ctx) => {
  const raw = await body<Record<string, unknown>>(ctx.req);
  if (raw.action === "save-template") {
    const v = tplSchema.parse(raw);
    const { id, ...data } = v;
    if (id) {
      const ex = await prisma.letterTemplate.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!ex) throw new HttpError(404, "Template not found");
      const t = await prisma.letterTemplate.update({ where: { id }, data });
      await audit(ctx, "UPDATE", "LetterTemplate", t.id, { name: t.name });
      return t;
    }
    const t = await prisma.letterTemplate.create({ data: { ...data, companyId: ctx.companyId } });
    await audit(ctx, "CREATE", "LetterTemplate", t.id, { name: t.name });
    return t;
  }
  if (raw.action === "delete-template") {
    const t = await prisma.letterTemplate.findFirst({ where: { id: String(raw.id), companyId: ctx.companyId } });
    if (!t) throw new HttpError(404, "Template not found");
    await prisma.letterTemplate.delete({ where: { id: t.id } });
    await audit(ctx, "DELETE", "LetterTemplate", t.id, { name: t.name });
    return { ok: true };
  }
  if (raw.action === "values") {
    // auto-filled values for a template + staff (to show in the form)
    return autoValues(ctx.companyId, raw.staffId ? String(raw.staffId) : null);
  }
  if (raw.action === "preview" || raw.action === "issue") {
    const v = z.object({ templateId: z.string(), staffId: z.string().optional().nullable(), values: z.record(z.string(), z.string()).default({}), body: z.string().optional() }).parse(raw);
    const t = await prisma.letterTemplate.findFirst({ where: { id: v.templateId, companyId: ctx.companyId } });
    if (!t) throw new HttpError(404, "Template not found");
    if (t.forStaff && !v.staffId) throw new HttpError(400, "Select staff for this letter");
    const auto = await autoValues(ctx.companyId, v.staffId);
    const text = fill(v.body ?? t.body, { ...auto, ...v.values });
    if (raw.action === "preview") return { title: t.title, text };
    const letter = await prisma.$transaction(async (tx) => {
      const c = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
      const n = await nextCounter(tx, ctx.companyId, "LETTER");
      return tx.issuedLetter.create({
        data: { companyId: ctx.companyId, templateId: t.id, staffId: v.staffId || null, refNo: `${c.code}/HR/${new Date().getFullYear()}/${String(n).padStart(4, "0")}`, title: t.title, body: text, date: todayUTC(), createdById: ctx.user.id },
      });
    });
    await audit(ctx, "ISSUE", "Letter", letter.id, { template: t.name, refNo: letter.refNo, staffId: v.staffId });
    return letter;
  }
  throw new HttpError(400, "Unknown action");
});

