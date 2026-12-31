import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { Shell } from "@/components/Shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role === "STAFF") redirect("/portal");
  const company = await prisma.company.findUnique({ where: { id: user.companyId }, select: { id: true, name: true, code: true, logo: true, address: true, phone: true } });
  const companies =
    user.role === "SUPER_ADMIN" ? await prisma.company.findMany({ where: { active: true }, select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }) : [];
  return (
    <Shell user={{ name: user.name, email: user.email, role: user.role, perms: [...user.perms] }} company={company!} companies={companies}>
      {children}
    </Shell>
  );
}
