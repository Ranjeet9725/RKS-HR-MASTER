import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { sendWhatsApp } from "@/lib/whatsapp";
import { HttpError } from "@/lib/util";

export const GET = api(["documents.send", "integrations.edit"], async ({ companyId }) =>
  prisma.whatsAppMessage.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 200 }),
);

/** Send a test message to one number */
export const POST = api("integrations.edit", async ({ req, companyId }) => {
  const b = await body<{ to: string }>(req);
  if (!b.to) throw new HttpError(400, "Enter a number");
  const c = await prisma.company.findUniqueOrThrow({ where: { id: companyId } });
  if (!c.waEnabled) throw new HttpError(400, "Switch WhatsApp on first");
  await sendWhatsApp(companyId, b.to, "Test", "TEST", "This is a test message from RKS HR MASTER.");
  return prisma.whatsAppMessage.findFirst({ where: { companyId }, orderBy: { createdAt: "desc" } });
});
