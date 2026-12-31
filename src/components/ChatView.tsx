"use client";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { Send, Plus, CheckCircle2, RotateCcw } from "lucide-react";
import { useApi, apiFetch, toast, Spinner, Empty, Field, Modal } from "./ui";
import { StaffSelect } from "./StaffSelect";

type Thread = { id: string; topic: string; subject: string; status: string; unreadForHr: number; unreadForStaff: number; lastMessageAt: string; staff: { name: string; staffCode: string }; messages: { body: string; fromStaff: boolean }[] };
type Msg = { id: string; fromStaff: boolean; userName: string; body: string; createdAt: string };
type List = { threads: Thread[]; unread: number; topics: Record<string, string> };
type One = { thread: Thread & { staff: { name: string; staffCode: string; phone: string | null } }; messages: Msg[] };

const time = (d: string) => new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/** side = "hr" (admin app) or "staff" (portal) */
export function ChatView({ side, initialThread }: { side: "hr" | "staff"; initialThread?: string | null }) {
  const [status, setStatus] = useState(side === "hr" ? "OPEN" : "");
  const [q, setQ] = useState("");
  const list = useApi<List>(`/api/chat?status=${status}&q=${encodeURIComponent(q)}`);
  const [sel, setSel] = useState<string | null>(initialThread ?? null);
  const one = useApi<One>(sel ? `/api/chat?t=${sel}` : null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const reloadList = list.reload, reloadOne = one.reload;

  // refresh every 20 seconds so new messages show up
  useEffect(() => {
    const t = setInterval(() => {
      reloadList();
      if (sel) reloadOne();
    }, 20000);
    return () => clearInterval(t);
  }, [sel, reloadList, reloadOne]);
  useEffect(() => endRef.current?.scrollIntoView({ block: "end" }), [one.data?.messages.length]);
  useEffect(() => {
    if (one.data) reloadList();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [one.data?.thread.id]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!sel || !text.trim()) return;
    setBusy(true);
    try {
      await apiFetch("/api/chat", { body: { action: "reply", threadId: sel, body: text } });
      setText("");
      reloadOne();
      reloadList();
    } catch (err) {
      toast((err as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }
  async function setThreadStatus(action: "close" | "reopen") {
    try {
      await apiFetch("/api/chat", { body: { action, threadId: sel } });
      reloadOne();
      reloadList();
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  const topics = list.data?.topics ?? {};
  const t = one.data?.thread;
  return (
    <div className="grid gap-3 md:grid-cols-[320px_1fr]">
      <div className={clsx("card flex min-h-[60vh] flex-col overflow-hidden", sel && "hidden md:flex")}>
        <div className="space-y-2 border-b p-2 dark:border-navy-700">
          <button className="btn-primary w-full" onClick={() => setNewOpen(true)}>
            <Plus size={14} /> {side === "staff" ? "New message to HR" : "New chat with staff"}
          </button>
          {side === "hr" && (
            <div className="flex gap-2">
              <select className="input py-1" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="OPEN">Open</option>
                <option value="CLOSED">Closed</option>
                <option value="">All</option>
              </select>
              <input className="input py-1" placeholder="Search staff / subject" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          {!list.data ? <Spinner /> : !list.data.threads.length ? <Empty text="No chats." /> : list.data.threads.map((th) => {
            const unread = side === "hr" ? th.unreadForHr : th.unreadForStaff;
            return (
              <button key={th.id} onClick={() => setSel(th.id)} className={clsx("block w-full border-b px-3 py-2 text-left text-sm dark:border-navy-800", sel === th.id ? "bg-gold-100 dark:bg-navy-800" : "hover:bg-slate-50 dark:hover:bg-navy-900")}>
                <div className="flex items-center gap-2">
                  <span className="mr-auto truncate font-semibold">{side === "hr" ? th.staff.name : th.subject}</span>
                  {unread > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs text-white">{unread}</span>}
                </div>
                <div className="text-xs text-slate-500">
                  {topics[th.topic] ?? th.topic}{side === "hr" && ` · ${th.subject}`} · {time(th.lastMessageAt)}{th.status === "CLOSED" && " · closed"}
                </div>
                <div className="truncate text-xs">{th.messages[0] ? (th.messages[0].fromStaff ? "" : "HR: ") + th.messages[0].body : ""}</div>
              </button>
            );
          })}
        </div>
      </div>

      <div className={clsx("card flex min-h-[60vh] flex-col", !sel && "hidden md:flex")}>
        {!sel ? <Empty text="Select a chat on the left." /> : !t ? <Spinner /> : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 dark:border-navy-700">
              <button className="btn-outline btn-sm md:hidden" onClick={() => setSel(null)}>Back</button>
              <div className="mr-auto">
                <div className="font-bold">{t.subject}</div>
                <div className="text-xs text-slate-500">{topics[t.topic] ?? t.topic}{side === "hr" && ` · ${t.staff.name} (${t.staff.staffCode})${t.staff.phone ? " · " + t.staff.phone : ""}`} · {t.status === "OPEN" ? "Open" : "Closed"}</div>
              </div>
              {side === "hr" && (t.status === "OPEN"
                ? <button className="btn-outline btn-sm" onClick={() => setThreadStatus("close")}><CheckCircle2 size={14} /> Mark solved</button>
                : <button className="btn-outline btn-sm" onClick={() => setThreadStatus("reopen")}><RotateCcw size={14} /> Reopen</button>)}
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto p-3" style={{ maxHeight: "55vh" }}>
              {one.data!.messages.map((m) => {
                const mine = side === "staff" ? m.fromStaff : !m.fromStaff;
                return (
                  <div key={m.id} className={clsx("flex", mine ? "justify-end" : "justify-start")}>
                    <div className={clsx("max-w-[80%] rounded-xl px-3 py-2 text-sm", mine ? "bg-navy-800 text-white" : "bg-slate-100 dark:bg-navy-800")}>
                      <div className="whitespace-pre-wrap">{m.body}</div>
                      <div className={clsx("mt-1 text-[10px]", mine ? "text-gold-300" : "text-slate-500")}>{m.fromStaff ? m.userName : `HR · ${m.userName}`} · {time(m.createdAt)}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
            <form onSubmit={send} className="flex gap-2 border-t p-2 dark:border-navy-700">
              <textarea className="input min-h-[44px] flex-1" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message..."
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); (e.currentTarget.form as HTMLFormElement).requestSubmit(); } }} />
              <button className="btn-primary" disabled={busy || !text.trim()}><Send size={16} /></button>
            </form>
          </>
        )}
      </div>
      <NewChat open={newOpen} side={side} topics={topics} onClose={() => setNewOpen(false)} onDone={(id) => { setNewOpen(false); setSel(id); reloadList(); }} />
    </div>
  );
}

function NewChat({ open, side, topics, onClose, onDone }: { open: boolean; side: "hr" | "staff"; topics: Record<string, string>; onClose: () => void; onDone: (id: string) => void }) {
  const [v, setV] = useState({ staffId: "", topic: "SALARY", subject: "", body: "" });
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const t = await apiFetch<{ id: string }>("/api/chat", { body: { action: "new", ...v } });
      setV({ staffId: "", topic: "SALARY", subject: "", body: "" });
      onDone(t.id);
    } catch (err) {
      toast((err as Error).message, "err");
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={side === "staff" ? "Message to HR" : "New chat with staff"}>
      <form onSubmit={submit} className="space-y-3">
        {side === "hr" && <Field label="Staff"><StaffSelect value={v.staffId} onChange={(id) => setV({ ...v, staffId: id })} /></Field>}
        <Field label="About">
          <select className="input" value={v.topic} onChange={(e) => setV({ ...v, topic: e.target.value })}>
            {Object.entries(topics).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Subject"><input className="input" required value={v.subject} onChange={(e) => setV({ ...v, subject: e.target.value })} placeholder="e.g. November salary short" /></Field>
        <Field label="Message"><textarea className="input" rows={4} required value={v.body} onChange={(e) => setV({ ...v, body: e.target.value })} /></Field>
        <button className="btn-primary">Send</button>
      </form>
    </Modal>
  );
}
