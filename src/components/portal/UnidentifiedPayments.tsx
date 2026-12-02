"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { officeLabel } from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";

type Suggestion = { loanNumber: string; clientName: string; productCode: string; officeId: string | null; outstanding: number };
type Item = { id: string; paymentDate: string; clientName: string; product: string | null; receiptNumber: string; amount: number; note?: string | null; suggestions: Suggestion[] };

const money = (n: number) => `GH₵ ${(Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const productName = (c: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === c)?.name || c;

/** Repayments & Receipts: payments from the Oct 2026 credit report that could not be matched to a loan. */
export function UnidentifiedPayments({ onAssigned }: { onAssigned?: () => void }) {
  const [data, setData] = useState<{ allowed: boolean; total: number; totalAmount: number; items: Item[] } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    fetch("/api/ledger/unidentified", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ok && setData(j)).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!data || !data.allowed || data.total === 0) return null;

  const assign = async (it: Item, loanNumber: string) => {
    if (!loanNumber.trim()) return;
    if (!window.confirm(`Add ${money(it.amount)} (receipt ${it.receiptNumber}, ${it.paymentDate}) to loan ${loanNumber}?`)) return;
    setBusy(it.id);
    setMsg(null);
    try {
      const j = await (await fetch("/api/ledger/unidentified", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: it.id, loanNumber }) })).json();
      setMsg({ ok: !!j.ok, text: j.message });
      if (j.ok) { load(); onAssigned?.(); }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 shadow-xs">
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        <AlertTriangle className="h-4 w-4 text-amber-600" />
        <span className="flex-1 text-sm text-amber-900">
          <b>{data.total} unidentified payments</b> ({money(data.totalAmount)}) are not on any loan yet. Assign each one to its loan number.
        </span>
        <span className="text-xs font-semibold text-amber-900">{open ? "Hide" : "Sort them"}</span>
        {open ? <ChevronUp className="h-4 w-4 text-amber-700" /> : <ChevronDown className="h-4 w-4 text-amber-700" />}
      </button>
      {open && (
        <div className="space-y-2 border-t border-amber-200 bg-white p-3">
          <p className="text-xs text-slate-600">
            Each payment shows loans with a similar name. Pick the right one, or type the loan number if it isn&apos;t listed. Several clients have two loans in the same name — check the receipt before choosing. Payments you can&apos;t place stay here.
          </p>
          {msg && (
            <div className={`flex items-center gap-2 rounded border p-2 text-xs ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
              {msg.ok && <CheckCircle2 className="h-4 w-4" />}{msg.text}
            </div>
          )}
          <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto rounded border border-slate-200">
            {data.items.map((it) => (
              <div key={it.id} className="space-y-2 p-3 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900">{it.clientName}</span>{" "}
                    <span className="text-slate-500">· {it.product ? productName(it.product) : "product not stated"} · receipt <span className="font-mono">{it.receiptNumber}</span> · {it.paymentDate}</span>
                  </div>
                  <div className="font-bold text-[#0A192F]">{money(it.amount)}</div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {it.suggestions.map((sg) => (
                    <button key={sg.loanNumber} type="button" disabled={busy === it.id} onClick={() => assign(it, sg.loanNumber)}
                      className="rounded border border-slate-300 bg-white px-2 py-1 text-left hover:border-[#0A192F] hover:bg-slate-50 disabled:opacity-50">
                      <span className="font-mono font-semibold">{sg.loanNumber}</span> · {sg.clientName}
                      <span className="block text-[10px] text-slate-500">{productName(sg.productCode)} · {officeLabel(sg.officeId)} · balance {money(sg.outstanding)}</span>
                    </button>
                  ))}
                  {it.suggestions.length === 0 && <span className="text-slate-500">No similar names found.</span>}
                </div>
                <div className="flex gap-1.5">
                  <input value={typed[it.id] || ""} onChange={(e) => setTyped({ ...typed, [it.id]: e.target.value })} placeholder="or type a loan number" className="flex-1 rounded border border-slate-300 px-2 py-1 font-mono" />
                  <button type="button" disabled={busy === it.id || !(typed[it.id] || "").trim()} onClick={() => assign(it, typed[it.id] || "")} className="rounded bg-[#0A192F] px-3 py-1 font-semibold text-white disabled:opacity-50">
                    {busy === it.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Assign"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
