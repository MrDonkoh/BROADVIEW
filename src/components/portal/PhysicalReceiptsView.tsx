"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle, Camera, Check, CheckCircle2, ClipboardCopy, Download, FileSpreadsheet, ImageIcon, Loader2,
  RefreshCw, RotateCcw, Search, Send, Upload, X, XCircle,
} from "lucide-react";
import { OFFICE_LABELS } from "@/lib/shared/ledger";
import { prepareFileForUpload } from "@/lib/client/prepare-upload-file";

type Status = "READING" | "NEEDS_CHECK" | "CONFIRMED" | "REJECTED" | "POSTED" | "UNREADABLE";
type Entry = {
  id: string; officeId: string | null; officeName: string; uploadedByUid: string; uploadedByName: string; uploadedAt: string;
  fileName: string; imageMime: string; status: Status;
  receiptNumber: string | null; receiptDate: string | null; clientName: string | null; loanNumber: string | null; amount: number | null;
  paymentMethod: "CASH" | "MOMO" | "CHEQUE" | "BANK" | null; reference: string | null; purpose: string | null; collectedBy: string | null; remarks: string | null;
  aiNotes: string | null; matchedLoan: { loanNumber: string; clientName: string } | null; duplicateWarning: string | null;
  reviewedBy: string | null; reviewedAt: string | null; history: Array<{ at: string; by: string; change: string }>;
};
type Col = { key: keyof Entry; label: string; w: string; type?: "text" | "date" | "money" | "method" };

const COLS: Col[] = [
  { key: "receiptNumber", label: "Receipt No.", w: "w-28" },
  { key: "receiptDate", label: "Date", w: "w-28", type: "date" },
  { key: "clientName", label: "Client / Group", w: "min-w-[200px]" },
  { key: "loanNumber", label: "Loan No.", w: "w-32" },
  { key: "amount", label: "Amount (GH₵)", w: "w-28", type: "money" },
  { key: "paymentMethod", label: "Method", w: "w-24", type: "method" },
  { key: "reference", label: "Cheque / MoMo Ref.", w: "w-32" },
  { key: "purpose", label: "Being", w: "min-w-[150px]" },
  { key: "collectedBy", label: "Received by", w: "min-w-[130px]" },
  { key: "remarks", label: "Remarks", w: "min-w-[140px]" },
];
const STATUS: Record<Status, [string, string]> = {
  READING: ["Reading…", "bg-slate-100 text-slate-700"],
  NEEDS_CHECK: ["To check", "bg-amber-100 text-amber-900"],
  UNREADABLE: ["Enter by hand", "bg-orange-100 text-orange-900"],
  CONFIRMED: ["Confirmed", "bg-emerald-100 text-emerald-900"],
  POSTED: ["In ledger", "bg-blue-100 text-blue-900"],
  REJECTED: ["Rejected", "bg-red-100 text-red-800"],
};
const money = (n: number | null) => (n === null || n === undefined ? "" : (Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const fmtDate = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "");
const display = (e: Entry, c: Col) => {
  const v = e[c.key] as unknown;
  if (c.type === "money") return money(v as number | null);
  if (c.type === "date") return fmtDate(v as string | null);
  if (c.type === "method") return v ? ({ CASH: "Cash", MOMO: "MoMo", CHEQUE: "Cheque", BANK: "Bank" } as Record<string, string>)[v as string] : "";
  return (v as string) || "";
};

export function PhysicalReceiptsView() {
  const [data, setData] = useState<{ canReview: boolean; canSubmit: boolean; crossOffice: boolean; entries: Entry[] } | null>(null);
  const [q, setQ] = useState("");
  const [office, setOffice] = useState("ALL");
  const [status, setStatus] = useState<"ALL" | Status>("ALL");
  const [month, setMonth] = useState("ALL");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [edit, setEdit] = useState<{ id: string; key: keyof Entry; value: string } | null>(null);
  const [viewer, setViewer] = useState<Entry | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showUpload, setShowUpload] = useState(false);

  const load = useCallback(async () => {
    const j = await (await fetch("/api/receipts", { cache: "no-store" })).json();
    if (j.ok) setData(j);
  }, []);
  useEffect(() => { load(); }, [load]);

  const months = useMemo(() => Array.from(new Set((data?.entries || []).map((e) => (e.receiptDate || e.uploadedAt).slice(0, 7)))).sort().reverse(), [data]);
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (data?.entries || []).filter((e) =>
      (office === "ALL" || (e.officeId || "UNASSIGNED") === office) &&
      (status === "ALL" || e.status === status) &&
      (month === "ALL" || (e.receiptDate || e.uploadedAt).slice(0, 7) === month) &&
      (!t || `${e.receiptNumber} ${e.clientName} ${e.loanNumber} ${e.reference} ${e.collectedBy} ${e.uploadedByName}`.toLowerCase().includes(t)));
  }, [data, q, office, status, month]);
  const total = rows.filter((e) => e.status !== "REJECTED").reduce((a, e) => a + (e.amount || 0), 0);
  const count = (s: Status) => (data?.entries || []).filter((e) => e.status === s).length;
  const selected = rows.filter((e) => sel.has(e.id));
  const target = selected.length ? selected : rows;

  const saveCell = async () => {
    if (!edit) return;
    const { id, key, value } = edit;
    setEdit(null);
    const j = await (await fetch("/api/receipts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, [key]: value }) })).json();
    if (!j.ok) setMsg({ ok: false, text: j.message });
    else setData((d) => d && { ...d, entries: d.entries.map((e) => (e.id === id ? j.entry : e)) });
  };
  const act = async (action: "CONFIRM" | "REJECT" | "REOPEN" | "POST", ids: string[]) => {
    let note: string | undefined;
    if (action === "REJECT") { note = window.prompt("Reason for rejecting:") || ""; if (!note.trim()) return; }
    if (action === "POST" && !window.confirm(`Post ${ids.length} confirmed receipt(s) to the repayment ledger? Client balances will be reduced.`)) return;
    setBusy(true);
    const j = await (await fetch("/api/receipts/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, action, note }) })).json();
    setBusy(false);
    setMsg({ ok: j.ok && !j.skipped?.length, text: j.ok ? `${j.done} receipt(s) ${{ CONFIRM: "confirmed", REJECT: "rejected", REOPEN: "reopened", POST: "posted to the ledger" }[action]}.${j.skipped?.length ? ` Skipped: ${j.skipped.slice(0, 4).join("; ")}${j.skipped.length > 4 ? "…" : ""}` : ""}` : j.message });
    setSel(new Set());
    load();
  };
  const copy = async () => {
    const head = ["Receipt No.", "Date", "Office", "Client / Group", "Loan No.", "Amount (GH₵)", "Method", "Ref.", "Being", "Received by", "Status"];
    const lines = target.map((e) => [e.receiptNumber, e.receiptDate ? fmtDate(e.receiptDate) : "", e.officeName, e.clientName, e.loanNumber, e.amount ?? "", display(e, COLS[5]), e.reference, e.purpose, e.collectedBy, STATUS[e.status][0]].map((v) => String(v ?? "").replace(/[\t\n]/g, " ")).join("\t"));
    await navigator.clipboard.writeText([head.join("\t"), ...lines].join("\n"));
    setMsg({ ok: true, text: `Copied ${target.length} row(s) — paste straight into Excel or your report.` });
  };

  if (!data) return <div className="flex items-center justify-center p-10 text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading receipts…</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 grims-card-flush p-4 shadow-xs">
        <FileSpreadsheet className="h-6 w-6 text-[#C5A059]" />
        <div className="min-w-[200px] flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Repayments</div>
          <h2 className="text-lg font-bold text-[#0A192F]">Physical Receipts Register</h2>
          <p className="text-xs text-slate-500">Offices send photos or scans of the paper receipts they issue. GRIMS reads each one into this register for Accounts to check, copy and report.</p>
        </div>
        {data.canSubmit && (
          <button onClick={() => setShowUpload(true)} className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-[#0A192F] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#132A4A] sm:w-auto">
            <Upload className="h-4 w-4 text-[#C5A059]" /> Submit receipts
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {([
          ["Shown", rows.length.toLocaleString(), "text-[#0A192F]", null],
          ["Total (GH₵)", money(total), "text-[#0A192F]", null],
          ["To check", String(count("NEEDS_CHECK") + count("UNREADABLE")), "text-amber-700", "NEEDS_CHECK"],
          ["Confirmed", String(count("CONFIRMED")), "text-emerald-700", "CONFIRMED"],
          ["In ledger", String(count("POSTED")), "text-blue-700", "POSTED"],
        ] as const).map(([l, v, c, s]) => (
          <button key={l} disabled={!s} onClick={() => s && setStatus(status === s ? "ALL" : (s as Status))} className={`rounded-md border bg-white p-3 text-left shadow-xs ${s && status === s ? "border-[#0A192F]" : "border-slate-200"} ${s ? "hover:border-[#0A192F]" : "cursor-default"}`}>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{l}</div>
            <div className={`mt-0.5 text-xl font-bold tabular-nums ${c}`}>{v}</div>
          </button>
        ))}
      </div>

      {msg && (
        <div className={`flex items-start justify-between gap-2 rounded border p-2.5 text-xs ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
          <span>{msg.text}</span><button onClick={() => setMsg(null)}><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 grims-card-flush p-3 shadow-xs">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search receipt no., client, loan, officer…" className="w-full rounded border border-slate-300 py-2 pl-8 pr-3 text-sm" />
        </div>
        {data.crossOffice && (
          <select value={office} onChange={(e) => setOffice(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-2 text-xs">
            <option value="ALL">All offices</option>
            {Object.entries(OFFICE_LABELS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
          </select>
        )}
        <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded border border-slate-300 bg-white px-2 py-2 text-xs">
          <option value="ALL">All months</option>
          {months.map((m) => <option key={m} value={m}>{new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value as "ALL" | Status)} className="rounded border border-slate-300 bg-white px-2 py-2 text-xs">
          <option value="ALL">All statuses</option>
          {(Object.keys(STATUS) as Status[]).filter((s) => s !== "READING").map((s) => <option key={s} value={s}>{STATUS[s][0]}</option>)}
        </select>
        <button onClick={load} title="Refresh" className="rounded border border-slate-300 p-2"><RefreshCw className="h-3.5 w-3.5" /></button>
        <span className="mx-1 h-6 w-px bg-slate-200" />
        <button onClick={copy} className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-2 text-xs font-semibold"><ClipboardCopy className="h-3.5 w-3.5" /> Copy {selected.length ? `${selected.length} selected` : "all shown"}</button>
        <a href={`/api/receipts/export${selected.length ? `?ids=${selected.map((e) => e.id).join(",")}` : ""}`} className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-2 text-xs font-semibold text-white"><Download className="h-3.5 w-3.5" /> Excel</a>
      </div>

      {data.canReview && selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-[#0A192F] bg-[#0A192F] px-3 py-2 text-xs text-white">
          <span className="font-semibold">{selected.length} selected · GH₵ {money(selected.reduce((a, e) => a + (e.amount || 0), 0))}</span>
          <span className="flex-1" />
          <button disabled={busy} onClick={() => act("CONFIRM", selected.map((e) => e.id))} className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 font-semibold"><CheckCircle2 className="h-3.5 w-3.5" /> Confirm</button>
          <button disabled={busy} onClick={() => act("POST", selected.map((e) => e.id))} className="inline-flex items-center gap-1 rounded bg-blue-600 px-3 py-1.5 font-semibold"><Send className="h-3.5 w-3.5" /> Post to ledger</button>
          <button disabled={busy} onClick={() => act("REOPEN", selected.map((e) => e.id))} className="inline-flex items-center gap-1 rounded bg-white/10 px-3 py-1.5 font-semibold"><RotateCcw className="h-3.5 w-3.5" /> Reopen</button>
          <button disabled={busy} onClick={() => act("REJECT", selected.map((e) => e.id))} className="inline-flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 font-semibold"><XCircle className="h-3.5 w-3.5" /> Reject</button>
          <button onClick={() => setSel(new Set())} className="rounded px-2 py-1.5 text-white/70">Clear</button>
        </div>
      )}

      {/* Phones: one card per receipt — tap to view the photo and correct the details */}
      <div className="space-y-2 md:hidden">
        {rows.length === 0 && <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">No receipts yet.</div>}
        {rows.map((e) => (
          <div key={e.id} className={`flex gap-3 rounded-xl border bg-white p-3 shadow-xs ${sel.has(e.id) ? "border-[#0A192F]" : "border-slate-200"}`}>
            <button onClick={() => setViewer(e)} className="flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
              {e.imageMime.startsWith("image/") ? <img src={`/api/receipts/image?id=${e.id}`} alt="" className="h-full w-full object-cover" loading="lazy" /> : <ImageIcon className="h-5 w-5 text-slate-400" />}
            </button>
            <button onClick={() => setViewer(e)} className="min-w-0 flex-1 text-left">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#0A192F]">{e.receiptNumber || "No number"}</span>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[e.status][1]}`}>{STATUS[e.status][0]}</span>
              </div>
              <div className="truncate text-sm font-semibold text-slate-900">{e.clientName || <span className="text-orange-600">Client missing</span>}</div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">{fmtDate(e.receiptDate) || "no date"} · {e.officeName}</span>
                <span className="font-bold tabular-nums text-[#0A192F]">{e.amount !== null ? `GH₵ ${money(e.amount)}` : <span className="text-orange-600">amount?</span>}</span>
              </div>
              {e.duplicateWarning && <div className="mt-0.5 truncate text-[11px] text-red-700"><AlertTriangle className="mr-0.5 inline h-3 w-3" />{e.duplicateWarning}</div>}
            </button>
            {data.canReview && <input type="checkbox" className="mt-1 h-5 w-5 shrink-0" checked={sel.has(e.id)} onChange={(ev) => { const n = new Set(sel); if (ev.target.checked) n.add(e.id); else n.delete(e.id); setSel(n); }} />}
          </div>
        ))}
        {rows.length > 0 && <div className="rounded-xl bg-[#0A192F] px-4 py-3 text-sm font-bold text-white">Total: GH₵ {money(total)}</div>}
      </div>

      <div className="hidden overflow-x-auto grims-card md:block">
        <table className="w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10">
            <tr className="bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="border-b border-slate-200 px-2 py-2">
                <input type="checkbox" checked={rows.length > 0 && rows.every((e) => sel.has(e.id))} onChange={(ev) => setSel(ev.target.checked ? new Set(rows.map((e) => e.id)) : new Set())} />
              </th>
              <th className="border-b border-slate-200 px-2 py-2">Receipt</th>
              <th className="border-b border-slate-200 px-2 py-2">Status</th>
              {COLS.map((c) => <th key={c.key} className={`border-b border-slate-200 px-2 py-2 ${c.w} ${c.type === "money" ? "text-right" : ""}`}>{c.label}</th>)}
              <th className="border-b border-slate-200 px-2 py-2">Office</th>
              <th className="border-b border-slate-200 px-2 py-2">Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={COLS.length + 5} className="p-10 text-center text-slate-500">No receipts yet. {data.canSubmit ? "Click Submit receipts to send photos of your office's receipts." : ""}</td></tr>}
            {rows.map((e) => {
              const locked = e.status === "POSTED" || (!data.canReview && e.status !== "NEEDS_CHECK" && e.status !== "UNREADABLE");
              return (
                <tr key={e.id} className={`group border-b border-slate-100 ${sel.has(e.id) ? "bg-blue-50/60" : "hover:bg-slate-50"}`}>
                  <td className="px-2 py-1.5"><input type="checkbox" checked={sel.has(e.id)} onChange={(ev) => { const n = new Set(sel); if (ev.target.checked) n.add(e.id); else n.delete(e.id); setSel(n); }} /></td>
                  <td className="px-2 py-1.5">
                    <button onClick={() => setViewer(e)} className="flex h-9 w-9 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50 hover:ring-2 hover:ring-[#C5A059]" title="View receipt">
                      {e.imageMime.startsWith("image/") ? <img src={`/api/receipts/image?id=${e.id}`} alt="" className="h-full w-full object-cover" loading="lazy" /> : <ImageIcon className="h-4 w-4 text-slate-400" />}
                    </button>
                  </td>
                  <td className="px-2 py-1.5">
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[e.status][1]}`}>{STATUS[e.status][0]}</span>
                    {e.duplicateWarning && <AlertTriangle className="ml-1 inline h-3.5 w-3.5 text-red-600" aria-label={e.duplicateWarning} />}
                  </td>
                  {COLS.map((c) => {
                    const isEdit = edit?.id === e.id && edit.key === c.key;
                    const val = display(e, c);
                    return (
                      <td key={c.key} className={`px-1 py-0.5 ${c.w} ${c.type === "money" ? "text-right font-semibold tabular-nums" : ""} ${c.type === "date" || c.type === "money" || c.key === "receiptNumber" ? "whitespace-nowrap" : ""}`}
                        onDoubleClick={() => !locked && setEdit({ id: e.id, key: c.key, value: String(e[c.key] ?? "") })}>
                        {isEdit ? (
                          c.type === "method" ? (
                            <select autoFocus value={edit.value} onChange={(ev) => setEdit({ ...edit, value: ev.target.value })} onBlur={saveCell} className="w-full rounded border border-[#0A192F] px-1 py-1">
                              <option value="">—</option><option value="CASH">Cash</option><option value="MOMO">MoMo</option><option value="CHEQUE">Cheque</option><option value="BANK">Bank</option>
                            </select>
                          ) : (
                            <input autoFocus type={c.type === "date" ? "date" : c.type === "money" ? "number" : "text"} step="0.01" value={edit.value}
                              onChange={(ev) => setEdit({ ...edit, value: ev.target.value })} onBlur={saveCell}
                              onKeyDown={(ev) => { if (ev.key === "Enter") saveCell(); if (ev.key === "Escape") setEdit(null); }}
                              className="w-full rounded border border-[#0A192F] px-1 py-1" />
                          )
                        ) : (
                          <div className={`min-h-[26px] rounded px-1 py-1 ${locked ? "" : "cursor-text hover:bg-amber-50 hover:ring-1 hover:ring-amber-200"} ${!val && (c.key === "receiptNumber" || c.key === "amount" || c.key === "clientName" || c.key === "receiptDate") ? "bg-orange-50" : ""}`}
                            onClick={() => !locked && setEdit({ id: e.id, key: c.key, value: String(e[c.key] ?? "") })}>
                            {val || <span className="text-slate-300">—</span>}
                            {c.key === "loanNumber" && e.matchedLoan && !locked && e.matchedLoan.loanNumber === e.loanNumber && <span className="block text-[10px] text-emerald-700"><Check className="inline h-3 w-3" /> {e.matchedLoan.clientName}</span>}
                            {c.key === "loanNumber" && !e.matchedLoan && e.status !== "REJECTED" && <span className="block text-[10px] text-amber-700">no loan match</span>}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="whitespace-nowrap px-2 py-1.5">{e.officeName}</td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-[11px] text-slate-500">{e.uploadedByName}<br />{new Date(e.uploadedAt).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })}</td>
                </tr>
              );
            })}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr className="bg-slate-50 font-bold">
                <td colSpan={7} className="px-2 py-2 text-right text-xs">Total (excluding rejected)</td>
                <td className="px-2 py-2 text-right tabular-nums">{money(total)}</td>
                <td colSpan={COLS.length - 3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="hidden text-[11px] text-slate-500 md:block">Click any cell to correct it (Enter to save, Esc to cancel). Orange cells are missing. Tick rows to copy, export, confirm or post them. Posting adds confirmed receipts to the repayment ledger; receipt numbers already in the ledger are never posted twice.</p>

      {viewer && (
        <ReceiptViewer
          entry={viewer}
          canReview={data.canReview}
          canEdit={viewer.status !== "POSTED" && (data.canReview || viewer.status === "NEEDS_CHECK" || viewer.status === "UNREADABLE")}
          onClose={() => setViewer(null)}
          onSaved={(e) => { setViewer(e); setData((d) => d && { ...d, entries: d.entries.map((x) => (x.id === e.id ? e : x)) }); }}
          onAction={(a) => { act(a, [viewer.id]); setViewer(null); }}
        />
      )}
      {showUpload && <SubmitReceiptsModal crossOffice={data.crossOffice} onClose={() => setShowUpload(false)} onDone={(t, ok) => { setShowUpload(false); setMsg({ ok, text: t }); load(); }} />}
    </div>
  );
}

function ReceiptViewer({ entry: e, canReview, canEdit, onClose, onSaved, onAction }: { entry: Entry; canReview: boolean; canEdit: boolean; onClose: () => void; onSaved: (e: Entry) => void; onAction: (a: "CONFIRM" | "REJECT" | "POST") => void }) {
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(COLS.map((c) => [c.key, e[c.key] === null || e[c.key] === undefined ? "" : String(e[c.key])])));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const dirty = COLS.some((c) => (draft[c.key] ?? "") !== (e[c.key] === null || e[c.key] === undefined ? "" : String(e[c.key])));
  const save = async () => {
    setSaving(true); setErr(null);
    const j = await (await fetch("/api/receipts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: e.id, ...draft }) })).json();
    setSaving(false);
    if (j.ok) onSaved(j.entry); else setErr(j.message);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/70 sm:items-center sm:p-3" onClick={onClose}>
      <div className="flex max-h-[96vh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-md md:flex-row" onClick={(ev) => ev.stopPropagation()}>
        <div className="flex max-h-[38vh] shrink-0 items-center justify-center overflow-auto bg-slate-900 md:max-h-[92vh] md:flex-1">
          {e.imageMime.startsWith("image/") ? <img src={`/api/receipts/image?id=${e.id}`} alt="Receipt" className="max-h-[38vh] max-w-full object-contain md:max-h-[88vh]" /> : <iframe title="Receipt" src={`/api/receipts/image?id=${e.id}`} className="h-[38vh] w-full bg-white md:h-[80vh]" />}
        </div>
        <div className="w-full space-y-3 overflow-y-auto p-4 text-xs md:w-96" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
          <div className="flex items-start justify-between">
            <div><div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Physical receipt</div><div className="font-mono text-base font-bold text-[#0A192F]">{e.receiptNumber || "No number"}</div></div>
            <button onClick={onClose} className="rounded-full bg-slate-100 p-1.5"><X className="h-4 w-4" /></button>
          </div>
          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STATUS[e.status][1]}`}>{STATUS[e.status][0]}</span>
          {e.duplicateWarning && <div className="rounded border border-red-200 bg-red-50 p-2 text-red-800"><AlertTriangle className="mr-1 inline h-3.5 w-3.5" />{e.duplicateWarning}</div>}
          {err && <div className="rounded border border-red-200 bg-red-50 p-2 text-red-800">{err}</div>}
          <div className="space-y-2">
            {COLS.map((c) => (
              <label key={c.key} className="block">
                <span className="text-[11px] font-semibold text-slate-500">{c.label}</span>
                {!canEdit ? (
                  <div className="mt-0.5 rounded bg-slate-50 px-2.5 py-2 text-sm font-semibold">{display(e, c) || "—"}</div>
                ) : c.type === "method" ? (
                  <select value={draft[c.key]} onChange={(ev) => setDraft({ ...draft, [c.key]: ev.target.value })} className="mt-0.5 w-full rounded border border-slate-300 bg-white px-2.5 py-2 text-sm">
                    <option value="">—</option><option value="CASH">Cash</option><option value="MOMO">MoMo</option><option value="CHEQUE">Cheque</option><option value="BANK">Bank</option>
                  </select>
                ) : (
                  <input type={c.type === "date" ? "date" : c.type === "money" ? "number" : "text"} inputMode={c.type === "money" ? "decimal" : undefined} step="0.01"
                    value={draft[c.key]} onChange={(ev) => setDraft({ ...draft, [c.key]: ev.target.value })}
                    className={`mt-0.5 w-full rounded border px-2.5 py-2 text-sm ${!draft[c.key] && ["receiptNumber", "receiptDate", "clientName", "amount"].includes(c.key) ? "border-orange-300 bg-orange-50" : "border-slate-300"}`} />
                )}
                {c.key === "loanNumber" && e.matchedLoan && <span className="text-[11px] text-emerald-700"><Check className="inline h-3 w-3" /> Matches {e.matchedLoan.clientName}</span>}
              </label>
            ))}
          </div>
          {canEdit && dirty && (
            <button onClick={save} disabled={saving} className="w-full rounded bg-[#0A192F] px-3 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save changes"}</button>
          )}
          {e.aiNotes && <div className="rounded bg-amber-50 p-2 text-amber-900"><b>Reading notes:</b> {e.aiNotes}</div>}
          {canReview && e.status !== "POSTED" && !dirty && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              {e.status !== "CONFIRMED" && <button onClick={() => onAction("CONFIRM")} className="rounded bg-emerald-700 px-3 py-2.5 font-semibold text-white">Confirm</button>}
              {e.status === "CONFIRMED" && <button onClick={() => onAction("POST")} className="rounded bg-blue-700 px-3 py-2.5 font-semibold text-white">Post to ledger</button>}
              {e.status !== "REJECTED" && <button onClick={() => onAction("REJECT")} className="rounded border border-red-200 px-3 py-2.5 font-semibold text-red-700">Reject</button>}
            </div>
          )}
          <details>
            <summary className="cursor-pointer font-semibold text-slate-700">History ({e.history.length})</summary>
            <ul className="mt-1 space-y-1 text-[11px] text-slate-600">{e.history.map((h, i) => <li key={i}>{new Date(h.at).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" })} · {h.by}: {h.change}</li>)}</ul>
          </details>
          <a href={`/api/receipts/image?id=${e.id}`} target="_blank" rel="noreferrer" className="inline-block text-blue-700">Open full size ↗</a>
        </div>
      </div>
    </div>
  );
}

function SubmitReceiptsModal({ crossOffice, onClose, onDone }: { crossOffice: boolean; onClose: () => void; onDone: (text: string, ok: boolean) => void }) {
  const [files, setFiles] = useState<Array<{ fileName: string; mimeType: string; base64: string; size: number; preview: string | null }>>([]);
  const [office, setOffice] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement | null>(null);

  const add = async (list: FileList | null) => {
    if (!list?.length) return;
    setPreparing(true); setErr(null);
    const out = [...files];
    for (const f of Array.from(list).slice(0, 15 - out.length)) {
      try {
        const p = await prepareFileForUpload(f, f.name);
        if (!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(p.mimeType)) { setErr(`${f.name}: use a photo (JPG/PNG) or PDF.`); continue; }
        out.push({ fileName: p.fileName, mimeType: p.mimeType, base64: p.base64, size: p.sizeBytes, preview: p.mimeType.startsWith("image/") ? `data:${p.mimeType};base64,${p.base64}` : null });
      } catch (e) { setErr(e instanceof Error ? e.message : `${f.name} could not be used.`); }
    }
    setFiles(out);
    setPreparing(false);
  };
  const send = async () => {
    setSending(true); setErr(null);
    try {
      const r = await fetch("/api/receipts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ files: files.map(({ fileName, mimeType, base64 }) => ({ fileName, mimeType, base64 })), officeId: office || null }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.message || "Could not submit.");
      onDone(`${j.created} receipt(s) read into the register from ${files.length - (j.problems?.length || 0)} file(s). Check the highlighted rows.${j.problems?.length ? ` Not accepted: ${j.problems.join("; ")}` : ""}`, !j.problems?.length);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not submit.");
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-3 sm:items-center">
      <div className="my-4 w-full max-w-lg space-y-4 rounded-md bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between">
          <div><div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Physical receipts</div><h3 className="text-base font-bold text-[#0A192F]">Submit receipts to the region</h3></div>
          <button onClick={onClose}><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <p className="text-xs text-slate-600">Take clear photos of each receipt (or a scanned PDF). Several receipts in one photo is fine. GRIMS reads the receipt number, date, client, amount and method — you can correct anything afterwards.</p>
        {crossOffice && (
          <select value={office} onChange={(e) => setOffice(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">Office: my office</option>
            {Object.entries(OFFICE_LABELS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
          </select>
        )}
        <div
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
          onClick={() => input.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed p-6 text-center text-xs ${drag ? "border-[#C5A059] bg-amber-50" : "border-slate-300 hover:border-[#0A192F]"}`}
        >
          <Camera className="h-7 w-7 text-slate-400" />
          <span><b>Take photos or choose files</b> — or drag them here</span>
          <span className="text-slate-500">JPG, PNG or PDF · up to 15 at a time</span>
          <input ref={input} type="file" accept="image/*,application/pdf" capture="environment" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
        </div>
        {preparing && <div className="text-xs text-slate-500"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> Preparing…</div>}
        {files.length > 0 && (
          <div className="grid grid-cols-4 gap-2">
            {files.map((f, i) => (
              <div key={i} className="relative overflow-hidden rounded border border-slate-200">
                {f.preview ? <img src={f.preview} alt={f.fileName} className="h-20 w-full object-cover" /> : <div className="flex h-20 items-center justify-center bg-slate-50 text-[10px] text-slate-500">PDF</div>}
                <button onClick={() => setFiles(files.filter((_, j) => j !== i))} className="absolute right-0.5 top-0.5 rounded-full bg-white/90 p-0.5"><X className="h-3 w-3" /></button>
              </div>
            ))}
          </div>
        )}
        {err && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
        <div className="flex items-center justify-end gap-2">
          {sending && <span className="mr-auto text-xs text-slate-500"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> Reading receipts — about 5–10 seconds per photo…</span>}
          <button onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold">Cancel</button>
          <button disabled={!files.length || sending || preparing} onClick={send} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
            <Upload className="h-3.5 w-3.5" /> Submit {files.length || ""} file(s)
          </button>
        </div>
      </div>
    </div>
  );
}
