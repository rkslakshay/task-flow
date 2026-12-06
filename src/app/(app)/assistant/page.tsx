"use client";

import { Bot, Check, SendHorizontal, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button, Card, cn, PageHeader } from "@/components/ui";
import { respond, SUGGESTIONS, type AssistantAction, type AssistantReply } from "@/lib/assistant";
import { createFromParsed, createTask, newId, nowIso, updateTask } from "@/lib/client/actions";
import { dispatch, getData, useReadOnly } from "@/lib/client/store";
import { useUI } from "@/lib/client/ui-store";
import type { Command } from "@/lib/commands";
import { todayKey } from "@/lib/dates";

type Message = { id: number; role: "user" | "assistant"; text: string; reply?: AssistantReply };

export default function AssistantPage() {
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [applied, setApplied] = useState<Set<string>>(new Set());
  const end = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  useEffect(() => {
    end.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [messages]);

  const ask = (q: string) => {
    const text = q.trim();
    if (!text) return;
    const reply = respond(text, getData(), todayKey());
    setMessages((m) => [...m, { id: nextId.current++, role: "user", text }, { id: nextId.current++, role: "assistant", text: reply.text, reply }]);
    setInput("");
  };

  const readOnly = useReadOnly();

  const run = (a: AssistantAction, key: string) => {
    switch (a.kind) {
      case "navigate":
        router.push(a.href);
        return;
      case "open-task":
        useUI.getState().openTask(a.taskId);
        return;
      case "create-task":
        // Only confirmed (and marked as done) when the change was actually applied.
        if (!createFromParsed(a.parsed, { inbox: !a.parsed.projectName })) return;
        toast.success("Task added");
        break;
      case "create-tasks":
        if (!a.titles.map((title, i) => createTask({ title, position: Date.now() + i, inbox: true })).every(Boolean)) return;
        toast.success(`${a.titles.length} tasks added to your inbox`);
        break;
      case "create-goal": {
        const goalId = newId();
        const created = dispatch(
          { type: "goal.create", data: { id: goalId, title: a.title, createdAt: nowIso() } },
          ...a.milestones.map((title, i): Command => ({ type: "milestone.create", data: { id: newId(), goalId, title, position: i } })),
        );
        if (!created) return;
        toast.success("Goal created", { action: { label: "View", onClick: () => router.push("/goals") } });
        break;
      }
      case "set-priority":
        if (!updateTask(a.taskId, { priority: a.priority })) return;
        toast.success("Priority updated");
        break;
    }
    setApplied((s) => new Set(s).add(key));
  };

  return (
    <div className="flex h-[calc(100dvh-10.5rem)] min-h-[26rem] flex-col lg:h-[calc(100dvh-7.5rem)]">
      <PageHeader title="Assistant" subtitle="Rule-based planning help from your own data." actions={<span className="flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="size-3.5 text-accent" /> Runs on this device. No AI service, no data leaves.</span>} />
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4" role="log" aria-live="polite">
          {!messages.length && (
            <div className="mx-auto max-w-lg py-6 text-center">
              <span className="mx-auto mb-3 flex size-10 items-center justify-center rounded-xl bg-accent/15 text-accent"><Bot className="size-5" /></span>
              <p className="font-medium">What would help right now?</p>
              <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border border-line bg-surface-2/50 px-3 py-1 text-xs text-muted transition-colors hover:border-line-strong hover:text-ink">{s}</button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={cn("flex", m.role === "user" && "justify-end")}>
              <div data-testid={m.role === "assistant" ? "assistant-reply" : undefined} className={cn("max-w-[88%] rounded-2xl px-3.5 py-2 text-[13px] sm:max-w-[75%]", m.role === "user" ? "rounded-br-md bg-surface-3" : "rounded-bl-md border border-line bg-surface-2/40")}>
                <p>{m.text}</p>
                {m.reply?.bullets?.length ? (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-muted marker:text-faint">
                    {m.reply.bullets.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                ) : null}
                {m.reply?.actions?.length ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {m.reply.actions.map((a, i) => {
                      // A read-only demo account keeps suggestions that only go somewhere.
                      if (readOnly && a.kind !== "navigate" && a.kind !== "open-task") return null;
                      const key = `${m.id}:${i}`;
                      const done = applied.has(key);
                      return (
                        <Button key={key} size="sm" disabled={done} onClick={() => run(a, key)}>
                          {done && <Check />} {a.label}
                        </Button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>
        <form
          className="flex gap-2 border-t border-line p-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input aria-label="Message the assistant" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask about your day, or: add call the bank tomorrow at 10am" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface-2/60 px-3 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" />
          <Button type="submit" variant="primary" size="md" aria-label="Send" disabled={!input.trim()}><SendHorizontal /></Button>
        </form>
      </Card>
    </div>
  );
}
