"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Receipt, Search, X } from "lucide-react";
import type { LedgerLoan, LedgerLoanComputed } from "@/lib/shared/ledger";

type Found = { loan: LedgerLoan; computed: LedgerLoanComputed };
const money = (n: number) => `GH₵ ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const today = () => new Date().toISOString().slice(0, 10);

/** Enter a repayment received at the office against a physical receipt. Updates the ledger, the Excel and every report at once. */
export function OfficeReceiptModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [sel, setSel] = useState<Found | null>(null);
  const [receiptNumber, setReceiptNumber] = useState("");
  const [receiptDate, setReceiptDate] = useState(today());
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"CASH" | "MOMO" | "BANK_DEPOSIT" | "CHEQUE">("CASH");
  const [reference, setReference] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<{ receiptNumber: string; amount: number; client: string; balanceAfter: number } | null>(null);

  useEffect(() => {
    if (sel || q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await fetch(`/api/ledger/loans?${new URLSearchParams({ q: q.trim(), limit: "8" })}`, { cache: "no-store" });
        const d = await r.json();
        if (r.ok && d.ok) setHits((d.items as Found[]).filter((x) => x.loan.productCode !== "VEHICLE"));
      } catch { /* ignore */ } finally { setSearching(false); }
    }, 250);
    return () => clearTimeout(t);
  }, [q, sel]);

  const reset = () => { setSel(null); setQ(""); setReceiptNumber(""); setReceiptDate(today()); setAmount(""); setMethod("CASH"); setReference(""); setNotes(""); setErr(null); setDone(null); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sel) { setErr("Choose the loan first."); return; }
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/ledger/office-receipt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ loanNumber: sel.loan.loanNumber, receiptNumber, receiptDate, amount: Number(amount), method, reference, receivedBy, notes }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.ok) throw new Error(d.message || "Could not save the receipt.");
      setDone({ receiptNumber: d.payment.receiptNumber, amount: d.payment.amount, client: d.loan.clientName, balanceAfter: d.payment.balanceAfter ?? 0 });
      onSaved();
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not save the receipt."); } finally { setBusy(false); }
  };

  const field = "w-full rounded border border-slate-300 px-3 py-2 text-sm focus:border-[#C5A059] focus:outline-none focus:ring-2 focus:ring-[#C5A059]/20";
  const label = "mb-1 block text-[11px] font-semibold uppercase tracking-wide text-slate-600";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 p-3 sm:p-6">
      <form onSubmit={save} className="my-4 w-full max-w-xl rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#0A192F] px-5 py-3 text-white sm:rounded-t-lg">
          <div className="flex items-center gap-2"><Receipt className="h-4 w-4 text-[#C5A059]" /><div><div className="text-sm font-bold">Record payment — physical receipt</div><div className="text-[11px] text-slate-300">Updates the ledger, the Excel and all reports at once</div></div></div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-300 hover:bg-white/10"><X className="h-4 w-4" /></button>
        </div>

        {done ? (
          <div className="space-y-4 p-6 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
            <div className="text-base font-bold text-[#0A192F]">Receipt {done.receiptNumber} recorded</div>
            <p className="text-sm text-slate-600">{money(done.amount)} from <b>{done.client}</b>. Balance now <b>{money(done.balanceAfter)}</b>. The Excel instalment and its comment are updated.</p>
            <div className="flex justify-center gap-2">
              <button type="button" onClick={reset} className="rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white">Enter another receipt</button>
              <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">Close</button>
            </div>
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {err && <div className="rounded border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900">{err}</div>}

            <div>
              <label className={label}>Loan</label>
              {sel ? (
                <div className="flex items-start justify-between gap-3 rounded border border-emerald-300 bg-emerald-50 px-3 py-2">
                  <div className="text-sm">
                    <div className="font-bold text-[#0A192F]">{sel.loan.clientName} <span className="font-mono text-xs font-normal text-slate-600">{sel.loan.loanNumber}</span></div>
                    <div className="text-xs text-slate-600">{sel.loan.productCode.replace(/_/g, " ")} · {sel.loan.officeId || "Unassigned"} · Outstanding <b>{money(sel.computed.outstanding)}</b>{sel.computed.arrears ? <> · Arrears <b className="text-red-700">{money(sel.computed.arrears)}</b></> : null}</div>
                  </div>
                  <button type="button" onClick={() => { setSel(null); setQ(""); }} className="text-xs font-semibold text-slate-600 underline">Change</button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type the loan number or client name…" className={`${field} pl-9`} />
                  {(hits.length > 0 || searching) && (
                    <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded border border-slate-200 bg-white shadow-lg">
                      {searching && hits.length === 0 && <div className="px-3 py-2 text-xs text-slate-500">Searching…</div>}
                      {hits.map((h) => (
                        <button type="button" key={h.loan.loanNumber} onClick={() => { setSel(h); setHits([]); }} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-amber-50">
                          <span><span className="font-semibold">{h.loan.clientName}</span> <span className="font-mono text-xs text-slate-500">{h.loan.loanNumber}</span></span>
                          <span className="whitespace-nowrap text-xs text-slate-600">{money(h.computed.outstanding)} owing</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={label}>Receipt number (on the paper)</label><input required value={receiptNumber} onChange={(e) => setReceiptNumber(e.target.value.toUpperCase())} placeholder="e.g. 004512" className={`${field} font-mono`} /></div>
              <div><label className={label}>Receipt date</label><input required type="date" max={today()} value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} className={field} /></div>
              <div><label className={label}>Amount (GH₵)</label><input required type="number" min="0.01" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={`${field} text-right font-semibold`} /></div>
              <div><label className={label}>Paid by</label>
                <select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} className={field}>
                  <option value="CASH">Cash</option><option value="MOMO">Mobile money</option><option value="BANK_DEPOSIT">Bank deposit</option><option value="CHEQUE">Cheque</option>
                </select></div>
              {method !== "CASH" && <div className="sm:col-span-2"><label className={label}>{method === "MOMO" ? "MoMo transaction ID" : method === "CHEQUE" ? "Cheque number" : "Bank reference"}</label><input required value={reference} onChange={(e) => setReference(e.target.value)} className={field} /></div>}
              <div><label className={label}>Received by (cashier / officer)</label><input value={receivedBy} onChange={(e) => setReceivedBy(e.target.value)} placeholder="Leave blank for yourself" className={field} /></div>
              <div><label className={label}>Note (optional)</label><input value={notes} onChange={(e) => setNotes(e.target.value)} className={field} /></div>
            </div>

            {sel && amount && Number(amount) > 0 && (
              <div className="rounded bg-slate-50 px-3 py-2 text-xs text-slate-700">After this payment, <b>{sel.loan.clientName}</b> will owe about <b>{money(Math.max(0, sel.computed.outstanding - Number(amount)))}</b>.</div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">Cancel</button>
              <button type="submit" disabled={busy || !sel} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50"><Receipt className="h-3.5 w-3.5" /> {busy ? "Saving…" : "Record receipt"}</button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
