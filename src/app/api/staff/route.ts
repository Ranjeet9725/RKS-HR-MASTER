import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { createStaff, guardStaff, staffSchema } from "@/lib/services/staff";
import { audit } from "@/lib/audit";
import { waNotify } from "@/lib/whatsapp";

export const GET = api(["staff.view", "attendance.view", "payroll.view", "leave.view", "ledger.view"], async ({ req, companyId, can }) => {
  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim();
  const status = sp.get("status");
  const dept = sp.get("departmentId");
  const page = Math.max(1, Number(sp.get("page")) || 1);
  const size = Math.min(500, Math.max(10, Number(sp.get("size")) || 50));
  const where = {
    companyId,
    ...(status ? { status: status as never } : {}),
    ...(dept ? { departmentId: dept } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { staffCode: { contains: q, mode: "insensitive" as const } },
            { phone: { contains: q } },
            { designation: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.staff.count({ where }),
    prisma.staff.findMany({ where, include: { department: true }, orderBy: { staffCode: "asc" }, skip: (page - 1) * size, take: size }),
  ]);
  const full = can("staff.view");
  return {
    total,
    page,
    size,
    rows: rows.map((s) =>
      full
        ? guardStaff(s, can("staff.aadhaar"))
        : { id: s.id, staffCode: s.staffCode, name: s.name, status: s.status, department: s.department, designation: s.designation },
    ),
  };
});

export const POST = api("staff.edit", async (ctx) => {
  const input = staffSchema.parse(await body(ctx.req));
  const s = await createStaff(ctx.companyId, input);
  await audit(ctx, "CREATE", "Staff", s.id, { staffCode: s.staffCode, name: s.name });
  await waNotify(ctx.companyId, "STAFF_CREATED", `Welcome ${s.name}! Your staff ID is ${s.staffCode}.`, { staffId: s.id, admins: true });
  return s;
});
