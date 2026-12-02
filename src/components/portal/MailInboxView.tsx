"use client";

/**
 * Outlook-style staff inbox: folders (Inbox, Starred, Sent, Trash) on the left,
 * message list in the middle, reading pane on the right. A floating "New message"
 * composer lets staff send mail to any active colleague. Backed by /api/comms/mail,
 * which uses the same storage as the Communication Centre.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArrowLeft, Bold, CheckCheck, CornerUpLeft, Inbox, Italic, Loader2,
  Mail, MailOpen, Pencil, RotateCcw, Search, Send, Sparkles, Star, Trash2, Underline, Users, X,
} from "lucide-react";

type Folder = "inbox" | "starred" | "sent" | "trash";
type Row = { id: string; convId: string; convKind: "DIRECT" | "OFFICE" | "REGION"; convTitle: string; senderUid: string; senderName: string; toLabel: string; subject: string; preview: string; createdAt: string; unread: boolean; starred: boolean; mine: boolean };
type Counts = { inbox: number; inboxUnread: number; sent: number; starred: number; trash: number };
type FullMsg = { id: string; convId: string; convKind: Row["convKind"]; convTitle: string; toLabel: string; recipientUid: string | null; senderUid: string; senderName: string; subject: string; body: string; createdAt: string; mine: boolean; starred: boolean; thread: Array<{ id: string; senderUid: string; senderName: string; subject: string; preview: string; createdAt: string }> };
type Staff = { uid: string; fullName: string; role: string; officeName: string; position: string | null };

const when = (iso: string) => {
  const d = new Date(iso), now = new Date();
  const same = d.toDateString() === now.toDateString();
  if (same) return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const yr = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(yr ? {} : { year: "numeric" }) });
};
const whenLong = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const initials = (n: string) => n.replace(/^(mr|mrs|ms|miss|dr)\.?\s+/i, "").split(" ").filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase();

/* --------------------------------- Folder rail --------------------------------- */

function FolderButton({ active, onClick, icon: Icon, label, count, unread }: { active: boolean; onClick: () => void; icon: React.ComponentType<{ className?: string }>; label: string; count?: number; unread?: number }) {
  return (
    <button onClick={onClick} className={`group flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition ${active ? "bg-[#0A192F] text-white" : "text-slate-700 hover:bg-slate-100"}`}>
      <Icon className={`h-4 w-4 ${active ? "text-[#C5A059]" : "text-slate-500 group-hover:text-slate-700"}`} />
      <span className={`flex-1 truncate ${unread ? "font-bold" : "font-medium"}`}>{label}</span>
      {unread ? <span className="rounded-full bg-[#C5A059] px-2 py-0.5 text-[10px] font-bold text-[#0A192F]">{unread}</span>
        : count ? <span className={`text-[11px] ${active ? "text-slate-300" : "text-slate-400"}`}>{count}</span> : null}
    </button>
  );
}

/* --------------------------------- Compose modal --------------------------------- */

function Compose({ staff, me, draft, onClose, onSent }: { staff: Staff[]; me: { uid: string }; draft: { toUid?: string; subject?: string; body?: string; replyToId?: string } | null; onClose: () => void; onSent: () => void }) {
  const [toUid, setToUid] = useState<string>(draft?.toUid || "");
  const [toQuery, setToQuery] = useState<string>("");
  const [showPicker, setShowPicker] = useState(false);
  const [subject, setSubject] = useState<string>(draft?.subject || "");
  const [body, setBody] = useState<string>(draft?.body || "");
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const to = staff.find((s) => s.uid === toUid);
  const filtered = toQuery ? staff.filter((s) => `${s.fullName} ${s.position || ""} ${s.officeName}`.toLowerCase().includes(toQuery.toLowerCase())).slice(0, 10) : staff.slice(0, 10);
  useEffect(() => { if (!to) setShowPicker(true); if (subject) setTimeout(() => bodyRef.current?.focus(), 50); }, [to, subject]);

  const wrap = (open: string, close: string) => {
    const el = bodyRef.current; if (!el) return;
    const s = el.selectionStart, e = el.selectionEnd;
    const next = body.slice(0, s) + open + body.slice(s, e) + close + body.slice(e);
    setBody(next); setTimeout(() => { el.focus(); el.setSelectionRange(s + open.length, e + open.length); }, 0);
  };

  const send = async () => {
    if (!toUid) return setErr("Choose who to send this to.");
    if (!body.trim()) return setErr("Add a message.");
    setSending(true); setErr(null);
    try {
      const r = await fetch("/api/comms/mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "send", toUid, subject, body, replyToId: draft?.replyToId }) });
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.message || "Could not send.");
      onSent();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not send."); } finally { setSending(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="flex max-h-[96vh] w-full max-w-2xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-lg">
        <div className="flex items-center justify-between bg-[#0A192F] px-4 py-3 text-white">
          <div className="flex items-center gap-2"><Pencil className="h-4 w-4 text-[#C5A059]" /><div><div className="text-sm font-bold">{draft?.replyToId ? "Reply" : "New message"}</div></div></div>
          <button onClick={onClose} className="rounded p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {err && <div className="mx-4 mt-3 rounded border border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-900">{err}</div>}

          <div className="relative border-b border-slate-100 px-4 py-2.5">
            <label className="mb-0.5 block text-[10px] font-bold uppercase tracking-wider text-slate-500">To</label>
            {to && !showPicker ? (
              <button onClick={() => { setShowPicker(true); setToQuery(""); }} className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3 text-sm hover:bg-slate-100">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#C5A059]/20 text-[10px] font-bold text-[#7a5c1f]">{initials(to.fullName)}</span>
                <span><b>{to.fullName}</b> <span className="text-xs text-slate-500">· {to.officeName}</span></span>
                <X className="h-3 w-3 text-slate-400" />
              </button>
            ) : (
              <>
                <input autoFocus value={toQuery} onChange={(e) => { setToQuery(e.target.value); setShowPicker(true); }} placeholder="Type a colleague's name…" className="w-full bg-transparent text-sm outline-none" />
                {showPicker && (
                  <div className="absolute left-4 right-4 top-full z-10 mt-1 max-h-60 overflow-y-auto grims-card-flush shadow-lg">
                    {filtered.length === 0 ? <div className="p-4 text-center text-xs text-slate-500">No one matches.</div> :
                      filtered.filter((s) => s.uid !== me.uid).map((s) => (
                        <button key={s.uid} onClick={() => { setToUid(s.uid); setShowPicker(false); setToQuery(""); }} className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-amber-50">
                          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#C5A059]/20 text-[10px] font-bold text-[#7a5c1f]">{initials(s.fullName)}</span>
                          <span className="flex-1 truncate"><b>{s.fullName}</b> <span className="text-xs text-slate-500">· {s.position || s.role.replace(/_/g, " ").toLowerCase()} · {s.officeName}</span></span>
                        </button>
                      ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="border-b border-slate-100 px-4 py-2">
            <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" maxLength={140} className="w-full bg-transparent text-sm font-semibold outline-none placeholder:text-slate-400" />
          </div>

          <div className="flex items-center gap-1 border-b border-slate-100 bg-slate-50 px-3 py-1.5">
            <button onClick={() => wrap("**", "**")} className="rounded p-1 hover:bg-slate-200" title="Bold"><Bold className="h-3.5 w-3.5 text-slate-600" /></button>
            <button onClick={() => wrap("*", "*")} className="rounded p-1 hover:bg-slate-200" title="Italic"><Italic className="h-3.5 w-3.5 text-slate-600" /></button>
            <button onClick={() => wrap("__", "__")} className="rounded p-1 hover:bg-slate-200" title="Underline"><Underline className="h-3.5 w-3.5 text-slate-600" /></button>
          </div>

          <textarea ref={bodyRef} value={body} onChange={(e) => setBody(e.target.value)} placeholder={draft?.replyToId ? "Write your reply…" : "Write your message…"}
            maxLength={8000} rows={12} className="min-h-[220px] w-full resize-none bg-white px-4 py-3 text-sm leading-relaxed outline-none" />
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-400">{body.length.toLocaleString()} / 8,000</div>
          <div className="flex gap-2">
            <button onClick={onClose} className="rounded px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">Discard</button>
            <button onClick={send} disabled={sending || !toUid || !body.trim()} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-5 py-2 text-xs font-semibold text-white hover:bg-[#132A4A] disabled:opacity-40">
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5 text-[#C5A059]" />} Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* --------------------------------- Light body renderer --------------------------------- */

function Body({ text }: { text: string }) {
  // Render linebreaks and the simple **bold** / *italic* / __underline__ we offered in the composer.
  const out: React.ReactNode[] = [];
  text.split(/\r?\n/).forEach((line, li) => {
    const parts: React.ReactNode[] = [];
    const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|__[^_]+__)/g;
    let last = 0, m: RegExpExecArray | null, k = 0;
    while ((m = re.exec(line))) {
      if (m.index > last) parts.push(line.slice(last, m.index));
      const t = m[0];
      if (t.startsWith("**")) parts.push(<b key={`b${li}${k++}`}>{t.slice(2, -2)}</b>);
      else if (t.startsWith("__")) parts.push(<u key={`u${li}${k++}`}>{t.slice(2, -2)}</u>);
      else parts.push(<i key={`i${li}${k++}`}>{t.slice(1, -1)}</i>);
      last = m.index + t.length;
    }
    if (last < line.length) parts.push(line.slice(last));
    out.push(<React.Fragment key={li}>{parts.length ? parts : line}{li < text.split(/\r?\n/).length - 1 && <br />}</React.Fragment>);
  });
  return <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-800">{out}</div>;
}

/* --------------------------------- Main view --------------------------------- */

export function MailInboxView({ onUnreadChange }: { onUnreadChange?: () => void }) {
  const [folder, setFolder] = useState<Folder>("inbox");
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<Counts>({ inbox: 0, inboxUnread: 0, sent: 0, starred: 0, trash: 0 });
  const [staff, setStaff] = useState<Staff[]>([]);
  const [me, setMe] = useState<{ uid: string } | null>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [opened, setOpened] = useState<FullMsg | null>(null);
  const [loading, setLoading] = useState(true);
  const [composer, setComposer] = useState<null | { toUid?: string; subject?: string; body?: string; replyToId?: string }>(null);
  const [acting, setActing] = useState(false);

  const loadDirectory = useCallback(async () => {
    const r = await fetch("/api/comms", { cache: "no-store" });
    const d = await r.json(); if (!d.ok) return;
    setStaff(d.staff); setMe(d.me);
  }, []);
  const loadFolder = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch(`/api/comms/mail?folder=${folder}${query ? `&q=${encodeURIComponent(query)}` : ""}`, { cache: "no-store" });
      const d = await r.json();
      if (d.ok) { setRows(d.rows); setCounts(d.counts); }
    } finally { setLoading(false); }
    onUnreadChange?.();
  }, [folder, query, onUnreadChange]);
  useEffect(() => { loadDirectory(); }, [loadDirectory]);
  useEffect(() => { loadFolder(); const t = setInterval(loadFolder, 25000); return () => clearInterval(t); }, [loadFolder]);

  const open = useCallback(async (id: string) => {
    setActive(id);
    const r = await fetch(`/api/comms/mail?msg=${id}`, { cache: "no-store" });
    const d = await r.json();
    if (d.ok) { setOpened(d.message); setRows((prev) => prev.map((x) => x.id === id ? { ...x, unread: false } : x)); setCounts((c) => ({ ...c, inboxUnread: Math.max(0, c.inboxUnread - 1) })); onUnreadChange?.(); }
  }, [onUnreadChange]);

  const act = async (id: string, action: "STAR" | "UNSTAR" | "READ" | "UNREAD" | "TRASH" | "RESTORE" | "DELETE", refresh = true) => {
    setActing(true);
    try {
      await fetch("/api/comms/mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "action", id, action }) });
      if (action === "TRASH" || action === "DELETE") { if (opened?.id === id) { setOpened(null); setActive(null); } }
      if (action === "STAR" || action === "UNSTAR") { setRows((prev) => prev.map((x) => x.id === id ? { ...x, starred: action === "STAR" } : x)); if (opened?.id === id) setOpened({ ...opened, starred: action === "STAR" }); }
      if (action === "UNREAD") { setRows((prev) => prev.map((x) => x.id === id ? { ...x, unread: true } : x)); setCounts((c) => ({ ...c, inboxUnread: c.inboxUnread + 1 })); }
      if (refresh) loadFolder();
    } finally { setActing(false); }
  };

  const folderMeta = useMemo(() => ({
    inbox: { label: "Inbox", icon: Inbox, empty: "Your inbox is empty." },
    starred: { label: "Starred", icon: Star, empty: "Nothing starred yet." },
    sent: { label: "Sent", icon: Send, empty: "You haven't sent anything yet." },
    trash: { label: "Trash", icon: Trash2, empty: "Trash is empty." },
  } as const), []);

  return (
    <div className="flex h-[calc(100vh-11rem)] min-h-[560px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
      {/* --- Folder rail --- */}
      <aside className={`${active ? "hidden" : "flex"} w-full flex-col border-r border-slate-200 bg-slate-50/50 sm:flex sm:w-56 sm:shrink-0`}>
        <div className="p-3">
          <button onClick={() => setComposer({})} className="flex w-full items-center justify-center gap-2 rounded-md bg-[#0A192F] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#132A4A]">
            <Pencil className="h-4 w-4 text-[#C5A059]" /> New message
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          <FolderButton active={folder === "inbox"} onClick={() => { setFolder("inbox"); setActive(null); setOpened(null); }} icon={Inbox} label="Inbox" count={counts.inbox} unread={counts.inboxUnread} />
          <FolderButton active={folder === "starred"} onClick={() => { setFolder("starred"); setActive(null); setOpened(null); }} icon={Star} label="Starred" count={counts.starred} />
          <FolderButton active={folder === "sent"} onClick={() => { setFolder("sent"); setActive(null); setOpened(null); }} icon={Send} label="Sent" count={counts.sent} />
          <FolderButton active={folder === "trash"} onClick={() => { setFolder("trash"); setActive(null); setOpened(null); }} icon={Trash2} label="Trash" count={counts.trash} />
        </nav>
        <div className="border-t border-slate-200 p-3 text-[10px] text-slate-400">
          Messages stay inside GRIMS. Only staff with active accounts can read or send them.
        </div>
      </aside>

      {/* --- Message list --- */}
      <section className={`${active && opened ? "hidden" : "flex"} w-full flex-col border-r border-slate-200 sm:flex sm:w-[22rem] sm:shrink-0`}>
        <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#0A192F]">
            {(() => { const F = folderMeta[folder].icon; return <F className="h-4 w-4 text-[#C5A059]" />; })()}
            {folderMeta[folder].label}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-slate-400" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search" className="w-32 rounded border border-slate-200 bg-slate-50 py-1 pl-7 pr-2 text-xs focus:bg-white focus:outline-none" />
            </div>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto">
          {loading && rows.length === 0 ? (
            <div className="flex items-center justify-center p-10 text-xs text-slate-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…</div>
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-10 text-center text-xs text-slate-500">
              {(() => { const F = folderMeta[folder].icon; return <F className="mb-2 h-10 w-10 text-slate-200" />; })()}
              {folderMeta[folder].empty}
              {folder === "inbox" && <button onClick={() => setComposer({})} className="mt-3 rounded bg-[#0A192F] px-3 py-1.5 text-[11px] font-semibold text-white">Send one now</button>}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => {
                const sel = active === r.id;
                const who = folder === "sent" ? `To: ${r.toLabel}` : r.senderName;
                return (
                  <li key={r.id}>
                    <button onClick={() => open(r.id)} className={`flex w-full gap-2.5 px-4 py-2.5 text-left transition hover:bg-slate-50 ${sel ? "bg-amber-50" : ""} ${r.unread ? "border-l-2 border-[#C5A059]" : "border-l-2 border-transparent"}`}>
                      <span className={`mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${r.unread ? "bg-[#0A192F] text-[#C5A059]" : "bg-slate-200 text-slate-600"}`}>{initials(folder === "sent" ? r.toLabel : r.senderName)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={`truncate text-sm ${r.unread ? "font-bold text-[#0A192F]" : "font-semibold text-slate-800"}`}>{who}</span>
                          {r.starred && <Star className="h-3 w-3 shrink-0 fill-[#C5A059] text-[#C5A059]" />}
                          <span className={`ml-auto shrink-0 text-[11px] ${r.unread ? "font-bold text-[#0A192F]" : "text-slate-400"}`}>{when(r.createdAt)}</span>
                        </span>
                        <span className={`mt-0.5 block truncate text-[13px] ${r.unread ? "font-semibold text-slate-800" : "text-slate-600"}`}>{r.subject}</span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-slate-500">{r.preview}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* --- Reading pane --- */}
      <section className={`${active && opened ? "flex" : "hidden sm:flex"} flex-1 flex-col`}>
        {opened ? (
          <>
            <header className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <button onClick={() => { setActive(null); setOpened(null); }} className="rounded p-1.5 text-slate-500 hover:bg-slate-100 sm:hidden"><ArrowLeft className="h-4 w-4" /></button>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-[#0A192F]">{opened.subject}</div>
              </div>
              <div className="flex items-center gap-1">
                <button disabled={acting} onClick={() => act(opened.id, opened.starred ? "UNSTAR" : "STAR")} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title={opened.starred ? "Unstar" : "Star"}>
                  <Star className={`h-4 w-4 ${opened.starred ? "fill-[#C5A059] text-[#C5A059]" : ""}`} />
                </button>
                {!opened.mine && <button disabled={acting} onClick={() => act(opened.id, "UNREAD")} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title="Mark unread"><MailOpen className="h-4 w-4" /></button>}
                {folder === "trash" ? (
                  <>
                    <button disabled={acting} onClick={() => act(opened.id, "RESTORE")} className="rounded p-1.5 text-slate-500 hover:bg-slate-100" title="Restore to inbox"><RotateCcw className="h-4 w-4" /></button>
                    {opened.mine && <button disabled={acting} onClick={() => { if (confirm("Delete this message forever?")) act(opened.id, "DELETE"); }} className="rounded p-1.5 text-red-600 hover:bg-red-50" title="Delete forever"><Trash2 className="h-4 w-4" /></button>}
                  </>
                ) : (
                  <button disabled={acting} onClick={() => act(opened.id, "TRASH")} className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700" title="Move to trash"><Archive className="h-4 w-4" /></button>
                )}
              </div>
            </header>

            <div className="flex-1 overflow-y-auto">
              <div className="border-b border-slate-100 px-4 py-4 sm:px-6">
                <div className="flex gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C5A059]/20 text-[11px] font-bold text-[#7a5c1f]">{initials(opened.senderName)}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-bold text-[#0A192F]">{opened.senderName}</span>
                      <span className="text-[11px] text-slate-400">{opened.mine ? "You" : ""}</span>
                      <span className="ml-auto text-[11px] text-slate-500">{whenLong(opened.createdAt)}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">To: <b className="text-slate-700">{opened.toLabel}</b></div>
                  </div>
                </div>
                <div className="mt-4 ml-0 sm:ml-13"><Body text={opened.body} /></div>

                {opened.convKind === "DIRECT" && !opened.mine && (
                  <div className="mt-4 ml-0 flex gap-2 sm:ml-13">
                    <button onClick={() => setComposer({ toUid: opened.senderUid, subject: /^re:/i.test(opened.subject) ? opened.subject : `Re: ${opened.subject}`, replyToId: opened.id })} className="inline-flex items-center gap-1.5 rounded border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-[#0A192F] hover:bg-slate-50">
                      <CornerUpLeft className="h-3.5 w-3.5 text-[#C5A059]" /> Reply
                    </button>
                  </div>
                )}
              </div>

              {opened.thread.length > 0 && (
                <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 sm:px-6">
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500"><Users className="h-3 w-3" /> Earlier in this conversation</div>
                  <ul className="space-y-1">
                    {opened.thread.slice().reverse().map((t) => (
                      <li key={t.id}>
                        <button onClick={() => open(t.id)} className="flex w-full gap-2 rounded px-2 py-1.5 text-left hover:bg-white">
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-600">{initials(t.senderName)}</span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline gap-2"><b className="truncate text-[12px] text-slate-700">{t.senderName}</b><span className="ml-auto text-[10px] text-slate-400">{when(t.createdAt)}</span></span>
                            <span className="block truncate text-[11.5px] text-slate-500">{t.preview}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </>
        ) : (
          <div className="flex h-full items-center justify-center bg-slate-50/40 p-8 text-center text-sm text-slate-400">
            <div>
              <Mail className="mx-auto mb-3 h-12 w-12 text-slate-200" />
              <div className="font-semibold text-slate-500">Select a message to read it</div>
              <div className="mt-1 text-xs">Or start a new one with the button on the left.</div>
            </div>
          </div>
        )}
      </section>

      {composer && me && <Compose staff={staff} me={me} draft={composer} onClose={() => setComposer(null)} onSent={() => { setComposer(null); loadFolder(); }} />}
    </div>
  );
}
