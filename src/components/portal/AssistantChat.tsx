"use client";

import React, { useEffect, useRef, useState } from "react";
import { Bot, Check, Copy, Globe, Loader2, RotateCcw, Send, Sparkles, X } from "lucide-react";

type Msg = { role: "user" | "assistant"; text: string; steps?: string[]; sources?: { title: string; uri: string }[]; error?: boolean };

/* ---------- tiny safe markdown (no HTML injection) ---------- */
function inline(text: string, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*[^*\s][^*]*\*)/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("**")) out.push(<strong key={`${key}${i++}`} className="font-semibold text-[#0A192F]">{t.slice(2, -2)}</strong>);
    else if (t.startsWith("`")) out.push(<code key={`${key}${i++}`} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-800">{t.slice(1, -1)}</code>);
    else if (t.startsWith("[")) { const mm = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/.exec(t)!; out.push(<a key={`${key}${i++}`} href={mm[2]} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">{mm[1]}</a>); }
    else out.push(<em key={`${key}${i++}`}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) {
      const cells = (l: string) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line); i += 2; const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      blocks.push(
        <div key={k++} className="my-2 overflow-x-auto rounded border border-slate-200">
          <table className="w-full text-[11.5px]">
            <thead className="bg-[#0A192F] text-white"><tr>{head.map((h, j) => <th key={j} className="px-2.5 py-1.5 text-left font-semibold">{inline(h, `h${j}`)}</th>)}</tr></thead>
            <tbody>{rows.map((r, a) => <tr key={a} className={a % 2 ? "bg-slate-50" : ""}>{r.map((c, b) => <td key={b} className="px-2.5 py-1.5 align-top">{inline(c, `c${a}${b}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      continue;
    }
    const ul = /^\s*[-*•]\s+/, ol = /^\s*\d+[.)]\s+/;
    if (ul.test(line) || ol.test(line)) {
      const ordered = ol.test(line); const items: string[] = [];
      while (i < lines.length && (ordered ? ol : ul).test(lines[i])) items.push(lines[i++].replace(ordered ? ol : ul, ""));
      const Tag = ordered ? "ol" : "ul";
      blocks.push(<Tag key={k++} className={`my-1.5 space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"} marker:text-[#C5A059]`}>{items.map((t, j) => <li key={j}>{inline(t, `l${j}`)}</li>)}</Tag>);
      continue;
    }
    const h = /^#{1,4}\s+(.*)/.exec(line);
    if (h) { blocks.push(<div key={k++} className="mt-2 mb-1 text-[13px] font-bold text-[#0A192F]">{inline(h[1], "hd")}</div>); i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^\s*([-*•]|\d+[.)])\s+/.test(lines[i]) && !/^\s*\|/.test(lines[i]) && !/^#{1,4}\s/.test(lines[i])) para.push(lines[i++]);
    blocks.push(<p key={k++} className="my-1.5 leading-relaxed">{para.map((p, j) => <React.Fragment key={j}>{j > 0 && <br />}{inline(p, `p${j}`)}</React.Fragment>)}</p>);
  }
  return <div className="text-[13px] text-slate-800">{blocks}</div>;
}

const WELCOME_HINT = "I can guide you around GRIMS, answer questions about the data you can see, do calculations, and look things up on the web.";

export function AssistantChat({ firstName, roleLabel }: { firstName: string; roleLabel: string }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState<string[]>([]);
  const [configured, setConfigured] = useState(true);
  const [copied, setCopied] = useState<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open || suggest.length) return;
    fetch("/api/assistant", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (d.ok) { setSuggest(d.suggestions || []); setConfigured(d.configured !== false); } }).catch(() => {});
  }, [open, suggest.length]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy, open]);
  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus(), 80); }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...msgs, { role: "user", text: t }];
    setMsgs(next); setInput(""); setBusy(true);
    try {
      const r = await fetch("/api/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text })) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) setMsgs([...next, { role: "assistant", text: d.message || "Something went wrong. Please try again.", error: true }]);
      else setMsgs([...next, { role: "assistant", text: d.reply, steps: d.steps, sources: d.sources }]);
    } catch { setMsgs([...next, { role: "assistant", text: "I couldn't reach the server. Check your connection and try again.", error: true }]); }
    finally { setBusy(false); }
  };

  const copy = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* ignore */ }
  };

  return (
    <>
      {!open && (
        <button type="button" onClick={() => setOpen(true)} aria-label="Open GRIMS Assistant"
          className="fixed bottom-4 right-4 z-40 flex cursor-pointer items-center gap-2 rounded-full border border-[#C5A059]/60 bg-[#0A192F] py-3 pl-3.5 pr-5 text-white shadow-xl shadow-slate-900/30 transition hover:scale-[1.03] hover:bg-[#132A4A] sm:bottom-6 sm:right-6">
          <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[#C5A059] text-[#0A192F]"><Sparkles className="h-4 w-4" /><span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400 ring-2 ring-[#0A192F]" /></span>
          <span className="text-sm font-semibold">Ask GRIMS</span>
        </button>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-white shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[640px] sm:max-h-[calc(100vh-3rem)] sm:w-[410px] sm:rounded-2xl sm:border sm:border-slate-200" role="dialog" aria-label="GRIMS Assistant">
          {/* header */}
          <div className="flex items-center gap-3 bg-[#0A192F] px-4 py-3 text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#C5A059] text-[#0A192F]"><Bot className="h-5 w-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold leading-tight">GRIMS Assistant</div>
              <div className="truncate text-[11px] text-slate-300">Answers for your role · {roleLabel}</div>
            </div>
            {msgs.length > 0 && <button onClick={() => { setMsgs([]); setInput(""); }} title="New conversation" className="rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"><RotateCcw className="h-4 w-4" /></button>}
            <button onClick={() => setOpen(false)} title="Close" className="rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"><X className="h-4 w-4" /></button>
          </div>

          {/* conversation */}
          <div className="flex-1 space-y-3 overflow-y-auto bg-gradient-to-b from-slate-50 to-white px-3.5 py-4">
            {msgs.length === 0 && (
              <div className="space-y-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="text-sm font-bold text-[#0A192F]">Hello, {firstName}.</div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600">{WELCOME_HINT}</p>
                  {!configured && <p className="mt-2 rounded bg-amber-50 p-2 text-[11px] text-amber-900">The assistant isn&apos;t switched on yet — the server needs its AI key.</p>}
                </div>
                <div>
                  <div className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Try asking</div>
                  <div className="flex flex-wrap gap-1.5">
                    {suggest.map((s) => (
                      <button key={s} onClick={() => send(s)} className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-left text-xs text-slate-700 transition hover:border-[#C5A059] hover:bg-amber-50">{s}</button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {msgs.map((m, i) => m.role === "user" ? (
              <div key={i} className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[#0A192F] px-3.5 py-2 text-[13px] text-white">{m.text}</div></div>
            ) : (
              <div key={i} className="flex gap-2">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C5A059] text-[#0A192F]"><Sparkles className="h-3.5 w-3.5" /></span>
                <div className="min-w-0 max-w-[88%]">
                  <div className={`rounded-2xl rounded-tl-sm border px-3.5 py-2 shadow-xs ${m.error ? "border-red-200 bg-red-50" : "border-slate-200 bg-white"}`}>
                    {m.steps && m.steps.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap gap-1">{m.steps.map((s) => <span key={s} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">{s === "Searched the web" ? <Globe className="h-3 w-3" /> : <Check className="h-3 w-3 text-emerald-600" />}{s}</span>)}</div>
                    )}
                    {m.error ? <p className="text-[13px] text-red-800">{m.text}</p> : <Markdown text={m.text} />}
                    {m.sources && m.sources.length > 0 && (
                      <div className="mt-2 border-t border-slate-100 pt-1.5 text-[10.5px] text-slate-500">
                        <span className="font-semibold">From the web: </span>
                        {m.sources.map((s, j) => <a key={s.uri} href={s.uri} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline">{s.title}{j < m.sources!.length - 1 ? ", " : ""}</a>)}
                      </div>
                    )}
                  </div>
                  {!m.error && <button onClick={() => copy(i, m.text)} className="mt-0.5 inline-flex items-center gap-1 px-1 text-[10px] text-slate-400 hover:text-slate-700">{copied === i ? <><Check className="h-3 w-3" /> Copied</> : <><Copy className="h-3 w-3" /> Copy</>}</button>}
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex gap-2">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#C5A059] text-[#0A192F]"><Loader2 className="h-3.5 w-3.5 animate-spin" /></span>
                <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3">
                  {[0, 1, 2].map((d) => <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#C5A059]" style={{ animationDelay: `${d * 0.15}s` }} />)}
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* composer */}
          <div className="border-t border-slate-200 bg-white p-3">
            <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2 focus-within:border-[#C5A059] focus-within:ring-2 focus-within:ring-[#C5A059]/20">
              <textarea ref={inputRef} value={input} rows={1} maxLength={1500} onChange={(e) => { setInput(e.target.value); e.target.style.height = "auto"; e.target.style.height = `${Math.min(e.target.scrollHeight, 110)}px`; }}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }}
                placeholder="Ask about GRIMS, your data, or anything…" className="max-h-28 flex-1 resize-none bg-transparent text-[13px] outline-none placeholder:text-slate-400" />
              <button onClick={() => send(input)} disabled={busy || !input.trim()} aria-label="Send" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0A192F] text-white transition hover:bg-[#132A4A] disabled:opacity-40"><Send className="h-4 w-4" /></button>
            </div>
            <div className="mt-1.5 text-center text-[10px] text-slate-400">Answers are limited to what your role allows. Check important figures before acting.</div>
          </div>
        </div>
      )}
    </>
  );
}
