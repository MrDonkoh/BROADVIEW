"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, Building2, CheckCheck, Globe2, Loader2, Megaphone, MessageSquare, Pin, Plus, Search, Send, Trash2, Users, X } from "lucide-react";

type Ann = {
  id: string; title: string; body: string; audience: string; audienceLabel: string; priority: "NORMAL" | "URGENT"; pinned: boolean;
  createdByUid: string; createdByName: string; createdAt: string; acknowledged: boolean; ackCount: number; canRemove: boolean;
};
type Conv = { id: string; kind: "DIRECT" | "OFFICE" | "REGION"; title: string; lastMessage: { body: string; senderName: string; createdAt: string } | null; unread: number; lastMessageAt: string };
type Staff = { uid: string; fullName: string; role: string; officeName: string; position: string | null };
type Overview = {
  me: { uid: string; canAnnounce: boolean; regional: boolean; officeId: string };
  offices: Array<{ id: string; label: string }>;
  announcements: Ann[]; conversations: Conv[]; staff: Staff[]; unread: { messages: number; announcements: number };
};
type Msg = { id: string; senderUid: string; senderName: string; body: string; createdAt: string };

const when = (iso: string) => {
  const d = new Date(iso), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
};
const initials = (n: string) => n.replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, "").split(" ").filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();
const role = (r: string) => r.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function CommunicationCentreView({ onUnreadChange }: { onUnreadChange?: () => void }) {
  const [o, setO] = useState<Overview | null>(null);
  const [tab, setTab] = useState<"ANN" | "MSG">("ANN");
  const load = useCallback(async () => {
    const j = await (await fetch("/api/comms", { cache: "no-store" })).json();
    if (j.ok) setO(j);
    onUnreadChange?.();
  }, [onUnreadChange]);
  useEffect(() => { load(); const t = setInterval(load, 20000); return () => clearInterval(t); }, [load]);

  if (!o) return <div className="flex items-center justify-center p-10 text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading…</div>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 grims-card-flush p-4 shadow-xs">
        <MessageSquare className="h-6 w-6 text-[#C5A059]" />
        <div className="flex-1">
          <h2 className="text-lg font-bold text-[#0A192F]">Communication Centre</h2>
          <p className="text-xs text-slate-500">Announcements from the region and offices, and messages between staff.</p>
        </div>
        <div className="flex rounded-md border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
          {([["ANN", "Announcements", o.unread.announcements, Megaphone], ["MSG", "Messages", o.unread.messages, MessageSquare]] as const).map(([k, l, n, Icon]) => (
            <button key={k} onClick={() => setTab(k)} className={`inline-flex items-center gap-1.5 rounded px-3 py-1.5 ${tab === k ? "bg-[#0A192F] text-white" : "text-slate-600"}`}>
              <Icon className="h-3.5 w-3.5" /> {l}{n > 0 && <span className="rounded-full bg-red-600 px-1.5 text-[10px] text-white">{n}</span>}
            </button>
          ))}
        </div>
      </div>
      {tab === "ANN" ? <Announcements o={o} reload={load} /> : <Messages o={o} reload={load} />}
    </div>
  );
}

function Announcements({ o, reload }: { o: Overview; reload: () => void }) {
  const [composing, setComposing] = useState(false);
  const [readers, setReaders] = useState<{ ann: Ann; acknowledged: Array<{ name: string; office: string; at: string }>; pending: Array<{ name: string; office: string }> } | null>(null);
  const act = async (id: string, action: "ACK" | "REMOVE" | "PIN" | "UNPIN") => {
    if (action === "REMOVE" && !confirm("Remove this announcement for everyone?")) return;
    await fetch("/api/comms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "announcement-action", id, action }) });
    reload();
  };
  const showReaders = async (a: Ann) => {
    const j = await (await fetch(`/api/comms?readers=${a.id}`)).json();
    if (j.ok) setReaders({ ann: a, acknowledged: j.acknowledged, pending: j.pending });
  };
  return (
    <div className="space-y-3">
      {o.me.canAnnounce && (
        composing ? <Compose o={o} onClose={() => setComposing(false)} onDone={() => { setComposing(false); reload(); }} /> : (
          <button onClick={() => setComposing(true)} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white"><Plus className="h-4 w-4 text-[#C5A059]" /> New announcement</button>
        )
      )}
      {o.announcements.length === 0 && <div className="grims-card-flush p-10 text-center text-sm text-slate-500"><Megaphone className="mx-auto mb-2 h-8 w-8 text-slate-300" />No announcements yet.</div>}
      {o.announcements.map((a) => (
        <article key={a.id} className={`rounded-md border bg-white p-4 shadow-xs ${a.priority === "URGENT" ? "border-red-300" : a.pinned ? "border-[#C5A059]" : "border-slate-200"} ${!a.acknowledged && a.createdByUid !== o.me.uid ? "ring-2 ring-amber-200" : ""}`}>
          <div className="flex flex-wrap items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                {a.pinned && <Pin className="h-3.5 w-3.5 text-[#C5A059]" />}
                {a.priority === "URGENT" && <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">URGENT</span>}
                <h3 className="text-sm font-bold text-[#0A192F]">{a.title}</h3>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {a.createdByName} · {when(a.createdAt)} · <span className="inline-flex items-center gap-0.5">{a.audience === "ALL" ? <Globe2 className="h-3 w-3" /> : <Building2 className="h-3 w-3" />} {a.audienceLabel}</span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {o.me.regional && <button onClick={() => act(a.id, a.pinned ? "UNPIN" : "PIN")} title={a.pinned ? "Unpin" : "Pin to top"} className="rounded p-1.5 text-slate-500 hover:bg-slate-100"><Pin className="h-3.5 w-3.5" /></button>}
              {a.canRemove && <button onClick={() => act(a.id, "REMOVE")} title="Remove" className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
          </div>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{a.body}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2 text-xs">
            {a.createdByUid !== o.me.uid && (a.acknowledged
              ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCheck className="h-3.5 w-3.5" /> You acknowledged this</span>
              : <button onClick={() => act(a.id, "ACK")} className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-1.5 font-semibold text-white"><CheckCheck className="h-3.5 w-3.5" /> Acknowledge</button>)}
            {(a.createdByUid === o.me.uid || o.me.regional) && <button onClick={() => showReaders(a)} className="ml-auto text-blue-700 hover:underline">{a.ackCount} acknowledged — see who</button>}
          </div>
        </article>
      ))}
      {readers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3" onClick={() => setReaders(null)}>
          <div className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-md bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between"><h3 className="text-sm font-bold text-[#0A192F]">{readers.ann.title}</h3><button onClick={() => setReaders(null)}><X className="h-4 w-4" /></button></div>
            <div className="mb-1 text-xs font-semibold text-emerald-700">Acknowledged ({readers.acknowledged.length})</div>
            <ul className="mb-3 space-y-0.5 text-xs">{readers.acknowledged.map((r, i) => <li key={i}>{r.name} <span className="text-slate-500">· {r.office} · {when(r.at)}</span></li>)}</ul>
            <div className="mb-1 text-xs font-semibold text-amber-700">Not yet ({readers.pending.length})</div>
            <ul className="space-y-0.5 text-xs text-slate-600">{readers.pending.map((r, i) => <li key={i}>{r.name} <span className="text-slate-500">· {r.office}</span></li>)}</ul>
            <p className="mt-3 text-[11px] text-slate-500">Only staff with active GRIMS accounts are listed.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function Compose({ o, onClose, onDone }: { o: Overview; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState(o.me.regional ? "ALL" : o.me.officeId);
  const [urgent, setUrgent] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setErr(null);
    const j = await (await fetch("/api/comms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "announce", title, body, audience, priority: urgent ? "URGENT" : "NORMAL", pinned }) })).json();
    setBusy(false);
    if (j.ok) onDone(); else setErr(j.message);
  };
  return (
    <div className="space-y-3 rounded-md border border-[#0A192F] bg-white p-4 shadow-xs">
      <div className="flex items-center justify-between"><h3 className="text-sm font-bold text-[#0A192F]">New announcement</h3><button onClick={onClose}><X className="h-4 w-4" /></button></div>
      {err && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="w-full rounded border border-slate-300 px-3 py-2 text-sm font-semibold" />
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={5} placeholder="Message to staff…" className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-1.5">To
          <select value={audience} disabled={!o.me.regional} onChange={(e) => setAudience(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-1.5">
            {o.me.regional && <option value="ALL">All offices</option>}
            {o.offices.filter((x) => o.me.regional || x.id === o.me.officeId).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} /> <AlertTriangle className="h-3.5 w-3.5 text-red-600" /> Urgent</label>
        {o.me.regional && <label className="flex items-center gap-1.5"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pin to top</label>}
        <button disabled={busy || !title.trim() || !body.trim()} onClick={send} className="ml-auto inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-4 py-2 font-semibold text-white disabled:opacity-50"><Megaphone className="h-3.5 w-3.5 text-[#C5A059]" /> Publish</button>
      </div>
    </div>
  );
}

function Messages({ o, reload }: { o: Overview; reload: () => void }) {
  const [active, setActive] = useState<string | null>(null);
  const [newChat, setNewChat] = useState(false);
  const [q, setQ] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);
  const conv = o.conversations.find((c) => c.id === active) || null;

  const loadMsgs = useCallback(async (id: string) => {
    const j = await (await fetch(`/api/comms?conv=${encodeURIComponent(id)}`, { cache: "no-store" })).json();
    if (j.ok) setMsgs(j.messages);
  }, []);
  useEffect(() => {
    if (!active) return;
    loadMsgs(active).then(reload);
    const t = setInterval(() => loadMsgs(active), 8000);
    return () => clearInterval(t);
  }, [active, loadMsgs, reload]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);

  const send = async (toUid?: string) => {
    if (!text.trim()) return;
    setSending(true);
    const j = await (await fetch("/api/comms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(toUid ? { type: "message", toUid, body: text } : { type: "message", convId: active, body: text }) })).json();
    setSending(false);
    if (j.ok) { setText(""); setNewChat(false); setActive(j.convId); await loadMsgs(j.convId); reload(); }
  };
  const staff = useMemo(() => o.staff.filter((s) => `${s.fullName} ${s.officeName} ${s.role}`.toLowerCase().includes(q.trim().toLowerCase())), [o.staff, q]);
  const icon = (c: Conv) => (c.kind === "REGION" ? <Globe2 className="h-4 w-4" /> : c.kind === "OFFICE" ? <Building2 className="h-4 w-4" /> : <span className="text-[11px] font-bold">{initials(c.title)}</span>);

  return (
    <div className="grid h-[calc(100vh-240px)] min-h-[480px] overflow-hidden grims-card md:grid-cols-[300px_1fr]">
      <aside className={`flex flex-col border-r border-slate-200 ${active || newChat ? "hidden md:flex" : "flex"}`}>
        <div className="flex items-center justify-between border-b border-slate-200 p-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">Conversations</span>
          <button onClick={() => { setNewChat(true); setActive(null); }} className="inline-flex items-center gap-1 rounded bg-[#0A192F] px-2.5 py-1.5 text-[11px] font-semibold text-white"><Plus className="h-3.5 w-3.5" /> New</button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {o.conversations.map((c) => (
            <button key={c.id} onClick={() => { setActive(c.id); setNewChat(false); }} className={`flex w-full items-center gap-3 border-b border-slate-100 px-3 py-2.5 text-left hover:bg-slate-50 ${active === c.id ? "bg-slate-100" : ""}`}>
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${c.kind === "DIRECT" ? "bg-[#C5A059]/20 text-[#7a5c1f]" : "bg-[#0A192F] text-[#C5A059]"}`}>{icon(c)}</span>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2"><span className={`truncate text-sm ${c.unread ? "font-bold text-slate-900" : "font-semibold text-slate-800"}`}>{c.title}</span>{c.lastMessage && <span className="shrink-0 text-[10px] text-slate-400">{when(c.lastMessage.createdAt)}</span>}</span>
                <span className="flex justify-between gap-2"><span className="truncate text-[11px] text-slate-500">{c.lastMessage ? `${c.lastMessage.senderName.split(" ").slice(-1)[0]}: ${c.lastMessage.body}` : "No messages yet"}</span>{c.unread > 0 && <span className="shrink-0 rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white">{c.unread}</span>}</span>
              </span>
            </button>
          ))}
        </div>
      </aside>
      <section className={`flex min-w-0 flex-col ${active || newChat ? "flex" : "hidden md:flex"}`}>
        {newChat ? (
          <div className="flex h-full flex-col">
            <div className="flex items-center gap-2 border-b border-slate-200 p-3">
              <button onClick={() => setNewChat(false)} className="md:hidden"><ArrowLeft className="h-4 w-4" /></button>
              <span className="text-sm font-bold text-[#0A192F]">New message</span>
            </div>
            <div className="p-3">
              <div className="relative"><Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a colleague…" className="w-full rounded border border-slate-300 py-2 pl-8 pr-3 text-sm" /></div>
            </div>
            <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
              {staff.map((s) => (
                <button key={s.uid} onClick={async () => {
                  const existing = o.conversations.find((c) => c.kind === "DIRECT" && c.title === s.fullName);
                  if (existing) { setActive(existing.id); setNewChat(false); } else { setActive(`new:${s.uid}`); setNewChat(false); setMsgs([]); }
                }} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#C5A059]/20 text-[11px] font-bold text-[#7a5c1f]">{initials(s.fullName)}</span>
                  <span><span className="block text-sm font-semibold">{s.fullName}</span><span className="block text-[11px] text-slate-500">{s.position || role(s.role)} · {s.officeName}</span></span>
                </button>
              ))}
              {staff.length === 0 && <div className="p-6 text-center text-xs text-slate-500"><Users className="mx-auto mb-1 h-5 w-5 text-slate-300" />Only staff with active accounts can be messaged.</div>}
            </div>
          </div>
        ) : active ? (
          <>
            <div className="flex items-center gap-2 border-b border-slate-200 p-3">
              <button onClick={() => setActive(null)} className="md:hidden"><ArrowLeft className="h-4 w-4" /></button>
              <span className="text-sm font-bold text-[#0A192F]">{active.startsWith("new:") ? o.staff.find((s) => s.uid === active.slice(4))?.fullName : conv?.title}</span>
              {conv && conv.kind !== "DIRECT" && <span className="text-[11px] text-slate-500">{conv.kind === "REGION" ? "Everyone in the region can read this" : "Staff of this office and the Regional Office"}</span>}
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 p-4">
              {msgs.length === 0 && <div className="pt-10 text-center text-xs text-slate-400">No messages yet — say hello.</div>}
              {msgs.map((m, i) => {
                const mine = m.senderUid === o.me.uid;
                const showName = !mine && (i === 0 || msgs[i - 1].senderUid !== m.senderUid);
                return (
                  <div key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? "rounded-br-sm bg-[#0A192F] text-white" : "rounded-bl-sm bg-white text-slate-800"}`}>
                      {showName && conv?.kind !== "DIRECT" && <div className="mb-0.5 text-[11px] font-semibold text-[#C5A059]">{m.senderName}</div>}
                      <div className="whitespace-pre-wrap break-words">{m.body}</div>
                      <div className={`mt-0.5 text-right text-[10px] ${mine ? "text-slate-300" : "text-slate-400"}`}>{when(m.createdAt)}</div>
                    </div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </div>
            <form onSubmit={(e) => { e.preventDefault(); send(active.startsWith("new:") ? active.slice(4) : undefined); }} className="flex items-end gap-2 border-t border-slate-200 p-3">
              <textarea value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(active.startsWith("new:") ? active.slice(4) : undefined); } }} rows={1} placeholder="Type a message… (Enter to send)" className="max-h-32 flex-1 resize-none rounded-2xl border border-slate-300 px-4 py-2 text-sm" />
              <button disabled={sending || !text.trim()} className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0A192F] text-[#C5A059] disabled:opacity-40">{sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</button>
            </form>
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-center text-sm text-slate-400"><div><MessageSquare className="mx-auto mb-2 h-10 w-10 text-slate-200" />Choose a conversation, or start a new one.</div></div>
        )}
      </section>
    </div>
  );
}
