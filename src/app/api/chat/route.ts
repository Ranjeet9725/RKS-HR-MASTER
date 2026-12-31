// Staff help chat. HR side (chat.reply permission) sees all threads of the company; a staff login sees only its own.
// GET            -> thread list (?status=OPEN|CLOSED for HR)
// GET ?t=<id>    -> one thread with messages (marks it read for the caller)
// POST {action:"new", topic, subject, body [, staffId for HR]} | {action:"reply", threadId, body} | {action:"close"|"reopen", threadId}
import { api, body } from "@/lib/api";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { TOPICS, markRead, messageSchema, newThreadSchema, postMessage } from "@/lib/chat";
import { HttpError } from "@/lib/util";

type Who = { hr: boolean; staffId: string | null };
function who(can: (p: "chat.reply") => boolean, user: { staffId: string | null }): Who {
  const hr = can("chat.reply");
  if (!hr && !user.staffId) throw new HttpError(403, "No permission");
  return { hr, staffId: hr ? null : user.staffId };
}

async function loadThread(companyId: string, id: string, w: Who) {
  const t = await prisma.chatThread.findFirst({ where: { id, companyId, ...(w.hr ? {} : { staffId: w.staffId! }) }, include: { staff: { select: { id: true, name: true, staffCode: true, phone: true } } } });
  if (!t) throw new HttpError(404, "Chat not found");
  return t;
}

export const GET = api(null, async ({ req, companyId, user, can }) => {
  const w = who(can, user);
  const sp = req.nextUrl.searchParams;
  const id = sp.get("t");
  if (id) {
    const t = await loadThread(companyId, id, w);
    const messages = await prisma.chatMessage.findMany({ where: { threadId: t.id }, orderBy: { createdAt: "asc" } });
    await markRead(t.id, w.hr ? "hr" : "staff");
    return { thread: t, messages, topics: TOPICS };
  }
  const status = sp.get("status");
  const q = sp.get("q");
  const threads = await prisma.chatThread.findMany({
    where: {
      companyId,
      ...(w.hr ? {} : { staffId: w.staffId! }),
      ...(status ? { status } : {}),
      ...(q ? { OR: [{ subject: { contains: q, mode: "insensitive" } }, { staff: { name: { contains: q, mode: "insensitive" } } }, { staff: { staffCode: { contains: q, mode: "insensitive" } } }] } : {}),
    },
    include: { staff: { select: { name: true, staffCode: true } }, messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, fromStaff: true } } },
    orderBy: { lastMessageAt: "desc" },
    take: 300,
  });
  const unread = threads.reduce((s, t) => s + (w.hr ? t.unreadForHr : t.unreadForStaff), 0);
  return { threads, unread, topics: TOPICS };
});

export const POST = api(null, async (ctx) => {
  const w = who(ctx.can, ctx.user);
  const raw = await body<Record<string, unknown>>(ctx.req);
  const me = { userId: ctx.user.id, userName: ctx.user.name };
  if (raw.action === "new") {
    const v = newThreadSchema.parse(raw);
    let staffId = w.staffId;
    if (w.hr) {
      // HR can start a chat with a staff member
      const s = await prisma.staff.findFirst({ where: { id: String(raw.staffId || ""), companyId: ctx.companyId } });
      if (!s) throw new HttpError(400, "Select staff");
      staffId = s.id;
    }
    const t = await prisma.chatThread.create({ data: { companyId: ctx.companyId, staffId: staffId!, topic: v.topic, subject: v.subject } });
    await postMessage(t.id, { staff: !w.hr, ...me }, v.body);
    await audit(ctx, "CREATE", "Chat", t.id, { topic: v.topic, subject: v.subject });
    return t;
  }
  const t = await loadThread(ctx.companyId, String(raw.threadId || ""), w);
  if (raw.action === "reply") {
    const v = messageSchema.parse(raw);
    return postMessage(t.id, { staff: !w.hr, ...me }, v.body);
  }
  if (raw.action === "close" || raw.action === "reopen") {
    if (!w.hr && raw.action === "reopen") throw new HttpError(403, "Send a new message to reopen");
    const u = await prisma.chatThread.update({ where: { id: t.id }, data: { status: raw.action === "close" ? "CLOSED" : "OPEN" } });
    await audit(ctx, raw.action.toUpperCase(), "Chat", t.id, {});
    return u;
  }
  throw new HttpError(400, "Unknown action");
});
