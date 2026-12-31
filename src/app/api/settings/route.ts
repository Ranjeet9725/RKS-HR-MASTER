import { z } from "zod";
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { HttpError } from "@/lib/util";

export const GET = api(null, async ({ companyId }) => prisma.company.findUniqueOrThrow({ where: { id: companyId } }));

const schema = z.object({
  name: z.string().trim().min(2),
  tagline: z.string().trim().optional().nullable(),
  address: z.string().trim().optional().nullable(),
  phone: z.string().trim().optional().nullable(),
  email: z.string().trim().optional().nullable(),
  weeklyOff: z.coerce.number().int().min(0).max(6),
  sheetId: z.string().trim().optional().nullable(),
  logo: z.string().optional().nullable(),
});

export const PUT = api("settings.edit", async (ctx) => {
  const v = schema.parse(await body(ctx.req));
  if (v.logo) {
    if (!/^data:image\/(png|jpeg|jpg);base64,/.test(v.logo)) throw new HttpError(400, "Logo must be a PNG or JPG image");
    if (v.logo.length > 400_000) throw new HttpError(400, "Logo is too large (max about 300 KB)");
  }
  const old = await prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } });
  if (old.weeklyOff !== v.weeklyOff) {
    const generated = await prisma.payslip.count({ where: { companyId: ctx.companyId } });
    if (generated) {
      // allowed, but recorded clearly: past salaries are not recalculated
    }
  }
  const c = await prisma.company.update({ where: { id: ctx.companyId }, data: { ...v, sheetId: v.sheetId || null } });
  await audit(ctx, "UPDATE", "Company", c.id, { name: c.name, weeklyOff: c.weeklyOff, logoChanged: old.logo !== c.logo });
  return c;
});
