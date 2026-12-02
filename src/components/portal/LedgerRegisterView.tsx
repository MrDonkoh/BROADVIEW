"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download, Search, RefreshCw, Printer, FileSpreadsheet, Receipt } from "lucide-react";
import {
  officeLabel,
  OFFICE_LABELS,
  PAYMENT_METHOD_LABELS,
  type LedgerLoan,
  type LedgerLoanComputed,
  type LedgerPayment,
} from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import { ReceiptActionsModal } from "./FieldOperationsView";
import { UnidentifiedPayments } from "./UnidentifiedPayments";
import { OfficeReceiptModal } from "./OfficeReceiptModal";

type Mode = "REPAYMENTS" | "COLLECTIONS" | "CLIENTS";

const money = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `GH₵ ${Number(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const productName = (code: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === code)?.name || code;
const statusClass = (s: string) =>
  s === "CLOSED" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : s === "IN ARREARS" ? "bg-red-50 text-red-800 border-red-200" : "bg-blue-50 text-blue-800 border-blue-200";

const TITLES: Record<Mode, { kicker: string; title: string; sub: string }> = {
  REPAYMENTS: { kicker: "Repayment Tracking", title: "Repayment Ledger — Balances & Arrears", sub: "Every loan with its total due, amount paid, outstanding balance and arrears. Download the full Excel ledger, laid out as the E-Tool Ledger, at any time." },
  COLLECTIONS: { kicker: "Repayments and Receipts", title: "Repayments & Receipts", sub: "Every repayment on the ledger: receipts issued in GRIMS and the instalments carried over from the E-Tool Ledger. Reprint, download PDF or SMS any receipt." },
  CLIENTS: { kicker: "Client Register", title: "Client Register", sub: "Clients and groups from the repayment ledger, with contacts and locations. Use Field Operations for directions and payments." },
};

export function LedgerRegisterView({ mode, onOpenFieldOps }: { mode: Mode; onOpenFieldOps?: () => void }) {
  const [q, setQ] = useState("");
  const [officeId, setOfficeId] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [method, setMethod] = useState("ALL");
  const [year, setYear] = useState("ALL");
  const [product, setProduct] = useState("ALL");
  const [years, setYears] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loanRows, setLoanRows] = useState<{ loan: LedgerLoan; computed: LedgerLoanComputed }[]>([]);
  const [payRows, setPayRows] = useState<{ payment: LedgerPayment; loan: LedgerLoan }[]>([]);
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState(0);
  const [crossOffice, setCrossOffice] = useState(false);
  const [receipt, setReceipt] = useState<{ payment: LedgerPayment; loan: LedgerLoan } | null>(null);
  const [canRecord, setCanRecord] = useState(false);
  const [showOfficeReceipt, setShowOfficeReceipt] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (mode === "COLLECTIONS") {
        const res = await fetch(`/api/ledger/payments?${new URLSearchParams({ q, officeId, method, limit: "500" })}`, { cache: "no-store" });
        const d = await res.json();
        if (!res.ok || !d.ok) throw new Error(d.message || "Could not load payments.");
        setPayRows(d.items); setTotal(d.total); setTotalAmount(d.totalAmount);
        const meta = await (await fetch(`/api/ledger/loans?limit=1`, { cache: "no-store" })).json();
        setCrossOffice(!!meta.crossOffice); setCanRecord(!!meta.canRecordPayments);
      } else {
        const res = await fetch(`/api/ledger/loans?${new URLSearchParams({ q, officeId, status, year, product, limit: "500" })}`, { cache: "no-store" });
        const d = await res.json();
        if (!res.ok || !d.ok) throw new Error(d.message || "Could not load the ledger.");
        setLoanRows(d.items); setTotal(d.total); setSummary(d.summary); setCrossOffice(!!d.crossOffice); setCanRecord(!!d.canRecordPayments);
        if (Array.isArray(d.years)) setYears(d.years);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load data.");
    } finally {
      setLoading(false);
    }
  }, [mode, q, officeId, status, method, year, product]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const t = TITLES[mode];
  return (
    <div className="space-y-4">
      <div className="grims-card-flush p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-3xl">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">{t.kicker}</div>
          <h2 className="text-lg font-bold text-[#0A192F]">{t.title}</h2>
          <p className="text-xs text-slate-600 mt-0.5">{t.sub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/ledger/export" className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold">
            <FileSpreadsheet className="w-4 h-4" /> Download Excel Ledger
          </a>
          {canRecord && (
            <button type="button" onClick={() => setShowOfficeReceipt(true)} className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold cursor-pointer">
              <Receipt className="w-4 h-4 text-[#C5A059]" /> Record payment
            </button>
          )}
          {onOpenFieldOps && (
            <button type="button" onClick={onOpenFieldOps} className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0A192F] cursor-pointer">
              Field receipt / directions →
            </button>
          )}
        </div>
      </div>

      {mode === "REPAYMENTS" && summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[
            ["Loans", summary.loans.toLocaleString()],
            ["Total paid", money(summary.totalPaid)],
            ["Outstanding", money(summary.outstanding)],
            ["Arrears", money(summary.arrears)],
            ["Loans in arrears", `${summary.inArrears.toLocaleString()} (${summary.closed.toLocaleString()} closed)`],
          ].map(([k, v]) => (
            <div key={k} className="grims-card-flush p-3 shadow-xs">
              <div className="text-[11px] uppercase font-semibold text-slate-500">{k}</div>
              <div className="text-base font-bold text-[#0A192F] mt-0.5">{v}</div>
            </div>
          ))}
        </div>
      )}
      {mode === "COLLECTIONS" && (
        <div className="grid grid-cols-2 gap-3 max-w-xl">
          <div className="grims-card-flush p-3 shadow-xs"><div className="text-[11px] uppercase font-semibold text-slate-500">Payments</div><div className="text-base font-bold text-[#0A192F]">{total.toLocaleString()}</div></div>
          <div className="grims-card-flush p-3 shadow-xs"><div className="text-[11px] uppercase font-semibold text-slate-500">Total repayments</div><div className="text-base font-bold text-[#0A192F]">{money(totalAmount)}</div></div>
        </div>
      )}
      {mode === "COLLECTIONS" && <UnidentifiedPayments onAssigned={() => load()} />}

      <div className="grims-card-flush p-3 shadow-xs flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === "COLLECTIONS" ? "Search receipt no., client, loan no., officer…" : "Search client, loan no., phone, location…"} className="w-full pl-8 pr-3 py-2 text-sm border border-slate-300 rounded" />
        </div>
        {crossOffice && (
          <select value={officeId} onChange={(e) => setOfficeId(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded bg-white">
            <option value="ALL">All offices</option>
            {Object.entries(OFFICE_LABELS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
            <option value="UNASSIGNED">UNASSIGNED</option>
          </select>
        )}
        {mode !== "COLLECTIONS" ? (
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded bg-white">
            <option value="ALL">All statuses</option><option value="IN ARREARS">In arrears</option><option value="ACTIVE">Active</option><option value="CLOSED">Closed</option>
          </select>
        ) : null}
        {mode === "REPAYMENTS" && (
          <select value={year} onChange={(e) => setYear(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded bg-white" title="Year disbursed">
            <option value="ALL">All years</option>
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        )}
        {mode === "REPAYMENTS" && (
          <select value={product} onChange={(e) => setProduct(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded bg-white" title="Product type">
            <option value="ALL">All product types</option>
            {DEFAULT_LOAN_PRODUCTS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}
          </select>
        )}
        {mode === "COLLECTIONS" && (
          <select value={method} onChange={(e) => setMethod(e.target.value)} className="px-2 py-2 text-xs border border-slate-300 rounded bg-white">
            <option value="ALL">All methods</option><option value="CASH">Cash</option><option value="MOMO">MoMo</option><option value="BANK_DEPOSIT">Bank deposit</option><option value="UNKNOWN">Not recorded (imported)</option>
          </select>
        )}
        {mode === "REPAYMENTS" && (year !== "ALL" || product !== "ALL" || status !== "ALL") && (
          <button type="button" onClick={() => { setYear("ALL"); setProduct("ALL"); setStatus("ALL"); }} className="px-2 py-2 text-xs border border-slate-300 rounded bg-white font-semibold text-slate-600 cursor-pointer hover:bg-slate-50">Clear filters</button>
        )}
        <button type="button" onClick={load} className="p-2 rounded border border-slate-300 cursor-pointer" title="Refresh"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /></button>
      </div>

      {error && <div className="p-3 rounded border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>}

      <div className="grims-card overflow-hidden">
        <div className="overflow-x-auto">
          {mode === "REPAYMENTS" && (
            <table className="w-full text-xs">
              <thead><tr className="bg-slate-50 text-[11px] uppercase text-slate-600 text-left border-b">
                <th className="py-2.5 px-3">Loan No.</th><th className="px-3">Client</th><th className="px-3">Office</th><th className="px-3">Product</th><th className="px-3">Disbursed</th>
                <th className="px-3 text-right">Total repayable</th><th className="px-3 text-right">Paid</th><th className="px-3 text-right">Outstanding</th><th className="px-3 text-right">Arrears</th><th className="px-3">Status</th><th className="px-3">Last payment</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loanRows.map(({ loan, computed }) => (
                  <tr key={loan.loanNumber} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-mono whitespace-nowrap">{loan.loanNumber}</td>
                    <td className="px-3 font-semibold text-slate-900">{loan.clientName}</td>
                    <td className="px-3 whitespace-nowrap">{officeLabel(loan.officeId)}</td>
                    <td className="px-3 whitespace-nowrap">{productName(loan.productCode)}</td>
                    <td className="px-3 whitespace-nowrap">{loan.disbursementDate || "—"}</td>
                    <td className="px-3 text-right whitespace-nowrap">{money(computed.totalRepayable)}</td>
                    <td className="px-3 text-right whitespace-nowrap">{money(computed.totalPaid)}</td>
                    <td className="px-3 text-right whitespace-nowrap font-semibold">{money(computed.outstanding)}</td>
                    <td className="px-3 text-right whitespace-nowrap text-red-700">{computed.arrears ? money(computed.arrears) : "—"}</td>
                    <td className="px-3"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${statusClass(computed.status)}`}>{computed.status}</span></td>
                    <td className="px-3 whitespace-nowrap">{computed.lastPaymentDate || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {mode === "CLIENTS" && (
            <table className="w-full text-xs">
              <thead><tr className="bg-slate-50 text-[11px] uppercase text-slate-600 text-left border-b">
                <th className="py-2.5 px-3">Client / group</th><th className="px-3">Type</th><th className="px-3">Contact</th><th className="px-3">Phone</th><th className="px-3">Location</th><th className="px-3">Office</th><th className="px-3">Credit officer</th><th className="px-3">Loan No.</th><th className="px-3">Status</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {loanRows.map(({ loan, computed }) => (
                  <tr key={loan.loanNumber} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-semibold text-slate-900">{loan.clientName}</td>
                    <td className="px-3">{loan.clientType === "GROUP" ? "Group" : "Individual"}{loan.beneficiaries && loan.clientType === "GROUP" ? ` (${loan.beneficiaries})` : ""}</td>
                    <td className="px-3 max-w-[220px] truncate" title={loan.contactPerson || ""}>{loan.contactPerson || "—"}</td>
                    <td className="px-3 whitespace-nowrap font-mono">{loan.phone || "—"}</td>
                    <td className="px-3 max-w-[220px] truncate" title={loan.location || ""}>{loan.location || loan.municipalDistrict || "—"}</td>
                    <td className="px-3 whitespace-nowrap">{officeLabel(loan.officeId)}</td>
                    <td className="px-3 whitespace-nowrap">{loan.creditOfficer || "—"}</td>
                    <td className="px-3 font-mono whitespace-nowrap">{loan.loanNumber}</td>
                    <td className="px-3"><span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${statusClass(computed.status)}`}>{computed.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {mode === "COLLECTIONS" && (
            <table className="w-full text-xs">
              <thead><tr className="bg-slate-50 text-[11px] uppercase text-slate-600 text-left border-b">
                <th className="py-2.5 px-3">Date</th><th className="px-3">Receipt No.</th><th className="px-3">Client</th><th className="px-3">Loan No.</th><th className="px-3">Office</th><th className="px-3">Method</th><th className="px-3 text-right">Amount</th><th className="px-3 text-right">Balance after</th><th className="px-3">Received by</th><th className="px-3"></th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {payRows.map(({ payment: p, loan }) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 whitespace-nowrap">{p.paymentDate.slice(0, 10) || "Not dated"}</td>
                    <td className="px-3 font-mono whitespace-nowrap">{p.receiptNumber || "—"}</td>
                    <td className="px-3 font-semibold text-slate-900">{loan.clientName}</td>
                    <td className="px-3 font-mono whitespace-nowrap">{loan.loanNumber}</td>
                    <td className="px-3 whitespace-nowrap">{officeLabel(loan.officeId)}</td>
                    <td className="px-3 whitespace-nowrap">{p.method ? PAYMENT_METHOD_LABELS[p.method] : "—"}</td>
                    <td className="px-3 text-right whitespace-nowrap font-semibold">{money(p.amount)}</td>
                    <td className="px-3 text-right whitespace-nowrap">{p.balanceAfter != null ? money(p.balanceAfter) : "—"}</td>
                    <td className="px-3 whitespace-nowrap">{p.officerName || p.recordedByName || "—"}</td>
                    <td className="px-3 whitespace-nowrap">{p.isTemporaryReceipt && (
                      <button type="button" onClick={() => setReceipt({ payment: p, loan })} className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer"><Printer className="w-3 h-3" />Receipt</button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!loading && (mode === "COLLECTIONS" ? payRows.length === 0 : loanRows.length === 0) && (
            <div className="p-8 text-center text-xs text-slate-500">Nothing matches your search.</div>
          )}
        </div>
        {total > (mode === "COLLECTIONS" ? payRows.length : loanRows.length) && (
          <div className="p-3 border-t text-center text-[11px] text-slate-500">
            Showing {(mode === "COLLECTIONS" ? payRows.length : loanRows.length).toLocaleString()} of {total.toLocaleString()} — search or filter to narrow down, or <a href="/api/ledger/export" className="text-blue-700 underline inline-flex items-center gap-1"><Download className="w-3 h-3" />download the full Excel ledger</a>.
          </div>
        )}
      </div>
      {receipt && <ReceiptActionsModal payment={receipt.payment} loan={receipt.loan} onClose={() => setReceipt(null)} />}
      {showOfficeReceipt && <OfficeReceiptModal onClose={() => setShowOfficeReceipt(false)} onSaved={load} />}
    </div>
  );
}
