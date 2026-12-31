"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ChatView } from "@/components/ChatView";
import { Spinner } from "@/components/ui";

function Inner() {
  const t = useSearchParams().get("t");
  return <ChatView side="hr" initialThread={t} key={t || "list"} />;
}

export default function ChatPage() {
  return (
    <div className="space-y-3">
      <div>
        <h1 className="page-title">Staff Chat</h1>
        <p className="text-sm text-slate-500">Messages from staff about salary, kharchi / expense, leave or anything else. Reply here; the staff member sees it in their portal (and on WhatsApp when the bot is on).</p>
      </div>
      <Suspense fallback={<Spinner />}>
        <Inner />
      </Suspense>
    </div>
  );
}
