// Staff help chat shared logic
import { z } from "zod";
import { prisma } from "./db";
import { notifyAdmins, notifyUser } from "./audit";
import { waNotify } from "./whatsapp";
import { HttpError } from "./util";

export const TOPICS = { SALARY: "Salary", KHARCHI: "Kharchi / expense", LEAVE: "Leave / attendance", OTHER: "Other" } as const;
export type Topic = keyof typeof TOPICS;

export const newThreadSchema = z.object({
  topic: z.enum(Object.keys(TOPICS) as [Topic, ...Topic[]]),
  subject: z.string().trim().min(3, "Write a short subject").max(120),
  body: z.string().trim().min(1, "Write your message").max(2000),
});
export const messageSchema = z.object({ body: z.string().trim().min(1, "Write a message").max(2000) });

/** Adds a message, updates unread counters and notifies the other side. */
export async function postMessage(threadId: string, from: { staff: boolean; userId: string; userName: string }, body: string) {
  const t = await prisma.chatThread.findUnique({ where: { id: threadId }, include: { staff: { include: { user: true } } } });
  if (!t) throw new HttpError(404, "Chat not found");
  const [msg] = await prisma.$transaction([
    prisma.chatMessage.create({ data: { threadId, fromStaff: from.staff, userId: from.userId, userName: from.userName, body } }),
    prisma.chatThread.update({
      where: { id: threadId },
      data: { lastMessageAt: new Date(), status: "OPEN", ...(from.staff ? { unreadForHr: { increment: 1 } } : { unreadForStaff: { increment: 1 } }) },
    }),
  ]);
  const topic = TOPICS[t.topic as Topic] ?? t.topic;
  const short = body.length > 120 ? body.slice(0, 117) + "..." : body;
  if (from.staff) {
    await notifyAdmins(t.companyId, `Chat from ${t.staff.name} (${topic})`, `${t.subject}: ${short}`, `/chat?t=${t.id}`, ["SUPER_ADMIN", "HR_ADMIN", "ACCOUNTANT"]);
  } else {
    if (t.staff.user) await notifyUser(t.staff.user.id, t.companyId, `HR replied: ${t.subject}`, short, "/portal");
    await waNotify(t.companyId, "CHAT_REPLY", `HR reply (${topic} - ${t.subject}): ${short}`, { staffId: t.staffId });
  }
  return msg;
}

/** Marks a thread read for one side */
export async function markRead(threadId: string, side: "staff" | "hr") {
  await prisma.chatThread.update({ where: { id: threadId }, data: side === "staff" ? { unreadForStaff: 0 } : { unreadForHr: 0 } });
}
