"use client";
import { ClientMap } from "./ClientMap";
import { SignaturePad } from "./SignaturePad";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  MapPin,
  Navigation,
  Receipt,
  Download,
  Settings2,
  Plus,
  Search,
  LocateFixed,
  X,
  Banknote,
  Smartphone,
  RefreshCw,
  Printer,
  FileSearch,
  MessageSquare,
  FileDown,
  Trash2,
  Archive,
  ArchiveRestore,
} from "lucide-react";
import type { SessionUser } from "@/types/database";
import {
  mapsDirectionsUrl,
  mapsQuery,
  officeLabel,
  OFFICE_LABELS,
  PAYMENT_METHOD_LABELS,
  type LedgerLoan,
  type LedgerLoanComputed,
  type LedgerPayment,
  type LedgerPaymentMethod,
} from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import type { LedgerTemplateColumn, LedgerTemplateConfig } from "@/lib/shared/ledger-template";
import { openReceiptWindow } from "./ReceiptPrint";

type Row = { loan: LedgerLoan; computed: LedgerLoanComputed };

const money = (n: number | null | undefined) =>
  n === null || n === undefined
    ? "—"
    : `GH₵ ${Number(n).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const productName = (code: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === code)?.name || code;
const statusClass = (s: string) =>
  s === "CLOSED"
    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
    : s === "IN ARREARS"
    ? "bg-red-50 text-red-800 border-red-200"
    : "bg-blue-50 text-blue-800 border-blue-200";

export function FieldOperationsView({ user }: { user: SessionUser }) {
  const [q, setQ] = useState("");
  const [officeId, setOfficeId] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [meta, setMeta] = useState<{ asAt: string; templateVersion: string; canRecordPayments: boolean; crossOffice: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ loan: LedgerLoan; computed: LedgerLoanComputed; payments: LedgerPayment[] } | null>(null);
  const [tab, setTab] = useState<"MAP" | "LOAN" | "PAYMENTS">("MAP");
  const [showPay, setShowPay] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showTemplate, setShowTemplate] = useState(false);
  const [showRemove, setShowRemove] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const isSysAdmin = user.role === "SYSTEM_ADMIN";
  const [flash, setFlash] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ payment: LedgerPayment; loan: LedgerLoan } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q, officeId, status, limit: "2000" });
      const res = await fetch(`/api/ledger/loans?${params}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not load clients.");
      setRows(data.items);
      setTotal(data.total);
      setMeta({ asAt: data.asAt, templateVersion: data.templateVersion, canRecordPayments: data.canRecordPayments, crossOffice: data.crossOffice });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load clients.");
    } finally {
      setLoading(false);
    }
  }, [q, officeId, status]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const loadDetail = useCallback(async (loanNumber: string) => {
    const res = await fetch(`/api/ledger/loan?loanNumber=${encodeURIComponent(loanNumber)}`, { cache: "no-store" });
    const data = await res.json();
    if (res.ok && data.ok) setDetail(data);
  }, []);

  useEffect(() => {
    if (selected) loadDetail(selected);
    else setDetail(null);
  }, [selected, loadDetail]);

  const query = detail ? mapsQuery(detail.loan) : null;

  const saveLocation = () => {
    if (!detail) return;
    if (!navigator.geolocation) {
      setFlash("This device cannot share its location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const body = {
          loanNumber: detail.loan.loanNumber,
          gpsLat: Math.round(pos.coords.latitude * 1e6) / 1e6,
          gpsLng: Math.round(pos.coords.longitude * 1e6) / 1e6,
        };
        const res = await fetch("/api/ledger/loan", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const data = await res.json();
        setFlash(res.ok && data.ok ? "Client location saved from your current GPS position." : data.message || "Could not save location.");
        loadDetail(detail.loan.loanNumber);
      },
      () => setFlash("Location permission was denied or GPS is unavailable."),
      { enableHighAccuracy: true, timeout: 15000 }
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="grims-card-flush p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Field Operations</div>
          <h2 className="text-lg font-bold text-[#0A192F]">Client Visits, Directions &amp; Field Receipts</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {total.toLocaleString()} loans in your scope · Opening balances as at {meta?.asAt || "—"} · Ledger template v{meta?.templateVersion || "—"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/ledger/export" className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold">
            <Download className="w-3.5 h-3.5" /> Download Ledger (Excel)
          </a>
          {meta?.canRecordPayments && (
            <button type="button" onClick={() => setShowAdd(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0A192F] cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Add Loan
            </button>
          )}
          <button type="button" onClick={() => setShowTemplate(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0A192F] cursor-pointer">
            <Settings2 className="w-3.5 h-3.5" /> Ledger Template
          </button>
          {isSysAdmin && (
            <button type="button" onClick={() => setShowArchived(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0A192F] cursor-pointer">
              <Archive className="w-3.5 h-3.5" /> Archived clients
            </button>
          )}
        </div>
      </div>

      {flash && (
        <div className="p-3 rounded border border-blue-200 bg-blue-50 text-xs text-blue-900 flex justify-between">
          <span>{flash}</span>
          <button type="button" onClick={() => setFlash(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Client list */}
        <div className={`lg:col-span-2 grims-card flex flex-col ${selected ? "hidden lg:flex" : ""}`}>
          <div className="p-3 border-b border-slate-200 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search client, loan no., phone, location…" className="w-full pl-8 pr-3 py-2 text-sm border border-slate-300 rounded" />
            </div>
            <div className="flex gap-2">
              {meta?.crossOffice && (
                <select value={officeId} onChange={(e) => setOfficeId(e.target.value)} className="flex-1 px-2 py-1.5 text-xs border border-slate-300 rounded bg-white">
                  <option value="ALL">All offices</option>
                  {Object.entries(OFFICE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                  <option value="UNASSIGNED">UNASSIGNED</option>
                </select>
              )}
              <select value={status} onChange={(e) => setStatus(e.target.value)} className="flex-1 px-2 py-1.5 text-xs border border-slate-300 rounded bg-white">
                <option value="ALL">All statuses</option>
                <option value="IN ARREARS">In arrears</option>
                <option value="ACTIVE">Active</option>
                <option value="CLOSED">Closed</option>
              </select>
              <button type="button" onClick={load} title="Refresh" className="p-2 rounded border border-slate-300 cursor-pointer"><RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} /></button>
            </div>
          </div>
          {error && <div className="m-3 p-2 text-xs rounded bg-red-50 text-red-800 border border-red-200">{error}</div>}
          <div className="overflow-y-auto max-h-[65vh] divide-y divide-slate-100">
            {rows.length === 0 && !loading && <div className="p-6 text-center text-xs text-slate-500">No clients match.</div>}
            {rows.map(({ loan, computed }) => (
              <button
                key={loan.loanNumber}
                type="button"
                onClick={() => { setSelected(loan.loanNumber); setTab("MAP"); }}
                className={`w-full text-left px-3 py-2.5 hover:bg-slate-50 cursor-pointer ${selected === loan.loanNumber ? "bg-slate-100" : ""}`}
              >
                <div className="flex justify-between gap-2">
                  <div className="font-semibold text-sm text-slate-900 truncate">{loan.clientName}</div>
                  <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-bold ${statusClass(computed.status)}`}>{computed.status}</span>
                </div>
                <div className="flex justify-between gap-2 text-[11px] text-slate-500 mt-0.5">
                  <span className="truncate font-mono">{loan.loanNumber} · {officeLabel(loan.officeId)} · {productName(loan.productCode)}</span>
                  <span className="shrink-0 font-semibold text-slate-800">{money(computed.outstanding)}</span>
                </div>
                {!mapsQuery(loan) && <div className="text-[10px] text-amber-700 mt-0.5">No address / GPS yet</div>}
              </button>
            ))}
            {total > rows.length && <div className="p-3 text-center text-[11px] text-slate-500">Showing {rows.length} of {total}. Refine your search to see others.</div>}
          </div>
        </div>

        {/* Detail */}
        <div className={`lg:col-span-3 grims-card ${selected ? "" : "hidden lg:block"}`}>
          {!detail ? (
            <div className="p-10 text-center text-sm text-slate-500">
              <MapPin className="w-8 h-8 mx-auto text-slate-300 mb-2" />
              Select a client to see their location, balance and payments.
            </div>
          ) : (
            <div>
              <div className="p-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <button type="button" onClick={() => setSelected(null)} className="lg:hidden text-[11px] text-blue-700 mb-1 cursor-pointer">← Back to list</button>
                  <h3 className="text-base font-bold text-[#0A192F]">{detail.loan.clientName}</h3>
                  <div className="text-[11px] text-slate-500 font-mono">{detail.loan.loanNumber} · {productName(detail.loan.productCode)} · {officeLabel(detail.loan.officeId)}</div>
                  <div className="text-xs text-slate-700 mt-1">{[detail.loan.contactPerson, detail.loan.phone].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-slate-500">Outstanding balance</div>
                  <div className="text-xl font-bold text-[#0A192F]">{money(detail.computed.outstanding)}</div>
                  {(detail.computed.arrears ?? 0) > 0 && <div className="text-[11px] font-semibold text-red-700">Arrears {money(detail.computed.arrears)}</div>}
                </div>
              </div>
              <div className="px-4 pt-3 flex flex-wrap gap-2">
                {meta?.canRecordPayments && (
                  <button type="button" onClick={() => setShowPay(true)} className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold cursor-pointer">
                    <Receipt className="w-4 h-4" /> Record Payment &amp; Issue Receipt
                  </button>
                )}
                {query && (
                  <a href={mapsDirectionsUrl(query)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold">
                    <Navigation className="w-4 h-4" /> Get Directions
                  </a>
                )}
                {isSysAdmin && (
                  <button type="button" onClick={() => setShowRemove(true)} className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded border border-red-200 bg-white hover:bg-red-50 text-red-700 text-xs font-semibold cursor-pointer">
                    <Trash2 className="w-4 h-4" /> Remove client
                  </button>
                )}
              </div>
              <div className="px-4 mt-3 border-b border-slate-200 flex gap-4 text-xs font-semibold">
                {(["MAP", "LOAN", "PAYMENTS"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => setTab(t)} className={`pb-2 cursor-pointer ${tab === t ? "text-[#0A192F] border-b-2 border-[#C5A059]" : "text-slate-500"}`}>
                    {t === "MAP" ? "Map" : t === "LOAN" ? "Loan & Balance" : `Payments (${detail.payments.length})`}
                  </button>
                ))}
              </div>
              <div className="p-4">
                {tab === "MAP" && (
                  <div className="space-y-3">
                    <div className="text-xs text-slate-700">
                      <b>Location:</b> {detail.loan.location || "—"}
                      {detail.loan.gpsAddress && <> · <b>GPS / Ghana Post:</b> {detail.loan.gpsAddress}</>}
                      {detail.loan.gpsLat != null && <> · <b>Saved GPS:</b> {detail.loan.gpsLat}, {detail.loan.gpsLng}</>}
                      {detail.loan.municipalDistrict && <> · {detail.loan.municipalDistrict}</>}
                    </div>
                    {query ? (
                      <ClientMap key={detail.loan.loanNumber} query={query} lat={detail.loan.gpsLat} lng={detail.loan.gpsLng} gpsAddress={detail.loan.gpsAddress} municipality={detail.loan.municipalDistrict} />
                    ) : (
                      <div className="p-6 rounded border border-dashed border-amber-300 bg-amber-50 text-xs text-amber-900 text-center">
                        No address or GPS recorded for this client yet. When you are at the client&apos;s location, tap <b>Save my current location</b>.
                      </div>
                    )}
                    {meta?.canRecordPayments && (
                      <button type="button" onClick={saveLocation} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0A192F] cursor-pointer">
                        <LocateFixed className="w-3.5 h-3.5" /> Save my current location as client location
                      </button>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Directions open in the Google Maps app on phones and start from your current position. Saved GPS points are the most accurate; written addresses are placed approximately.
                    </p>
                  </div>
                )}
                {tab === "LOAN" && (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-xs">
                    {[
                      ["Loan amount", money(detail.loan.loanAmount)],
                      ["Interest", money(detail.computed.interest)],
                      ["Total repayable", money(detail.computed.totalRepayable)],
                      ["Instalment", money(detail.computed.instalment)],
                      ["Tenure", detail.loan.tenureMonths ? `${detail.loan.tenureMonths} months` : "—"],
                      ["Disbursed", detail.loan.disbursementDate || "—"],
                      ["Expiry", detail.computed.expiryDate || "—"],
                      ["Total paid", money(detail.computed.totalPaid)],
                      ["Outstanding", money(detail.computed.outstanding)],
                      ["Amount due to date", money(detail.computed.amountDue)],
                      ["Arrears", money(detail.computed.arrears)],
                      ["Recovery rate", detail.computed.recoveryRate != null ? `${(detail.computed.recoveryRate * 100).toFixed(1)}%` : "—"],
                      ["Credit officer", detail.loan.creditOfficer || "—"],
                      ["Guarantor", detail.loan.guarantor || "—"],
                      ["Asset reg. no.", detail.loan.assetRegNo || "—"],
                    ].map(([k, v]) => (
                      <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-slate-900 break-words">{v}</dd></div>
                    ))}
                    {detail.loan.reviewNotes && (
                      <div className="col-span-full p-2 rounded bg-amber-50 border border-amber-200 text-amber-900"><b>Review notes:</b> {detail.loan.reviewNotes}</div>
                    )}
                  </dl>
                )}
                {tab === "PAYMENTS" && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead><tr className="text-left text-slate-500 border-b"><th className="py-1.5">Date</th><th>Receipt</th><th>Method</th><th className="text-right">Amount</th><th className="text-right">Balance after</th><th>Officer</th><th></th></tr></thead>
                      <tbody className="divide-y divide-slate-100">
                        {detail.loan.paidBeforeGrims > 0 && (
                          <tr><td className="py-1.5">to {meta?.asAt}</td><td colSpan={2} className="text-slate-500">Paid before GRIMS (brought forward)</td><td className="text-right whitespace-nowrap">{money(detail.loan.paidBeforeGrims)}</td><td></td><td></td><td></td></tr>
                        )}
                        {detail.payments.map((p) => (
                          <tr key={p.id}>
                            <td className="py-1.5 whitespace-nowrap">{p.paymentDate.slice(0, 10)}</td>
                            <td className="font-mono">{p.receiptNumber || "—"}</td>
                            <td>{p.method ? PAYMENT_METHOD_LABELS[p.method] : "—"}{p.reference ? ` (${p.reference})` : ""}</td>
                            <td className="text-right font-semibold whitespace-nowrap">{money(p.amount)}</td>
                            <td className="text-right whitespace-nowrap">{p.balanceAfter != null ? money(p.balanceAfter) : "—"}</td>
                            <td>{p.officerName || p.recordedByName || "—"}</td>
                            <td>{p.isTemporaryReceipt && (
                              <button type="button" onClick={() => setReceipt({ payment: p, loan: detail.loan })} className="inline-flex items-center gap-1 text-blue-700 hover:underline cursor-pointer"><Printer className="w-3 h-3" />Receipt</button>
                            )}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {showPay && detail && (
        <PaymentModal
          user={user}
          loan={detail.loan}
          computed={detail.computed}
          onClose={() => setShowPay(false)}
          onDone={(payment, loan) => {
            setShowPay(false);
            setReceipt({ payment, loan });
            setFlash(`Receipt ${payment.receiptNumber} issued. ${loan.clientName}'s balance is now ${money(payment.balanceAfter)}. The ledger has been updated.`);
            loadDetail(loan.loanNumber);
            load();
          }}
        />
      )}
      {receipt && <ReceiptActionsModal payment={receipt.payment} loan={receipt.loan} onClose={() => setReceipt(null)} />}
      {showAdd && <LoanFormModal crossOffice={!!meta?.crossOffice} onClose={() => setShowAdd(false)} onDone={(ln) => { setShowAdd(false); setSelected(ln); load(); setFlash(`Loan ${ln} added to the ledger.`); }} />}
      {showRemove && detail && (
        <RemoveClientModal
          loan={detail.loan}
          payments={detail.payments.length}
          onClose={() => setShowRemove(false)}
          onDone={(msg) => { setShowRemove(false); setSelected(null); setFlash(msg); load(); }}
        />
      )}
      {showArchived && <ArchivedClientsModal onClose={() => setShowArchived(false)} onChanged={(msg) => { setFlash(msg); load(); }} />}
      {showTemplate && <TemplateModal onClose={() => setShowTemplate(false)} onSaved={(v) => { setFlash(`Ledger template updated to v${v}. New downloads use this version.`); load(); }} />}
    </div>
  );
}

function PaymentModal({ user, loan, computed, onClose, onDone }: {
  user: SessionUser; loan: LedgerLoan; computed: LedgerLoanComputed;
  onClose: () => void; onDone: (p: LedgerPayment, l: LedgerLoan) => void;
}) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<LedgerPaymentMethod>("CASH");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [savedSig, setSavedSig] = useState<string | null>(null);
  const [useSaved, setUseSaved] = useState(true);
  const [officerSig, setOfficerSig] = useState<string | null>(null);
  const [saveSig, setSaveSig] = useState(true);
  useEffect(() => {
    fetch("/api/ledger/signature", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (j.ok && j.signature) setSavedSig(j.signature.dataUrl); }).catch(() => {});
  }, []);
  const signed = (useSaved && !!savedSig) || !!officerSig;
  const amt = Number(amount) || 0;
  const after = useMemo(() => Math.round((computed.outstanding - amt) * 100) / 100, [computed.outstanding, amt]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    let gps: { gpsLat?: number; gpsLng?: number } = {};
    if (loan.gpsLat == null && navigator.geolocation) {
      gps = await new Promise((resolve) =>
        navigator.geolocation.getCurrentPosition(
          (p) => resolve({ gpsLat: Math.round(p.coords.latitude * 1e6) / 1e6, gpsLng: Math.round(p.coords.longitude * 1e6) / 1e6 }),
          () => resolve({}),
          { timeout: 8000 }
        )
      );
    }
    try {
      const res = await fetch("/api/ledger/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          loanNumber: loan.loanNumber, amount: amt, method, reference, notes, collectedAt: "FIELD_VISIT", ...gps,
          officerSignature: useSaved && savedSig ? savedSig : officerSig,
          saveOfficerSignature: !(useSaved && savedSig) && saveSig,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not record the payment.");
      onDone(data.payment, data.loan);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not record the payment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <form onSubmit={submit} className="grims-card-flush max-w-md w-full p-5 shadow-xl space-y-4 my-4">
        <div className="flex justify-between items-start">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Field Payment</div>
            <h3 className="text-base font-bold text-[#0A192F]">{loan.clientName}</h3>
            <div className="text-[11px] text-slate-500 font-mono">{loan.loanNumber} · {productName(loan.productCode)}</div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Current balance</div><div className="font-bold">{money(computed.outstanding)}</div></div>
          <div className="p-2 rounded bg-slate-50 border"><div className="text-slate-500">Balance after payment</div><div className={`font-bold ${after < 0 ? "text-amber-700" : ""}`}>{money(after)}</div></div>
        </div>
        {err && <div className="p-2 rounded bg-red-50 border border-red-200 text-xs text-red-800">{err}</div>}
        <div>
          <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Amount paid (GH₵)</label>
          <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full px-3 py-2 text-lg border border-slate-300 rounded font-semibold" placeholder="0.00" autoFocus />
          {after < 0 && <p className="text-[11px] text-amber-700 mt-1">This is more than the balance — the client will be in credit by {money(-after)}.</p>}
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Payment method</label>
          <div className="grid grid-cols-2 gap-2">
            {([["CASH", Banknote], ["MOMO", Smartphone]] as const).map(([m, Icon]) => (
              <button key={m} type="button" onClick={() => setMethod(m)} className={`flex items-center justify-center gap-2 py-2.5 rounded border text-sm font-semibold cursor-pointer ${method === m ? "border-[#0A192F] bg-[#0A192F] text-white" : "border-slate-300 text-slate-700"}`}>
                <Icon className="w-4 h-4" /> {m === "CASH" ? "Cash" : "MoMo"}
              </button>
            ))}
          </div>
        </div>
        {method === "MOMO" && (
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">MoMo transaction ID</label>
            <input required minLength={4} value={reference} onChange={(e) => setReference(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded font-mono" placeholder="e.g. 7721934512" />
          </div>
        )}
        <div>
          <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Visit notes (optional)</label>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded" />
        </div>
        <div className="space-y-2 rounded border border-slate-200 p-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold uppercase text-slate-700">Your signature</label>
            {savedSig && (
              <button type="button" onClick={() => { setUseSaved(!useSaved); setOfficerSig(null); }} className="text-[11px] font-semibold text-blue-700 hover:underline">
                {useSaved ? "Sign again" : "Use my saved signature"}
              </button>
            )}
          </div>
          {useSaved && savedSig ? (
            <div className="flex h-[70px] items-center justify-center rounded border border-slate-200 bg-slate-50">
              <img src={savedSig} alt="Your saved signature" className="max-h-[60px] max-w-full object-contain" />
            </div>
          ) : (
            <>
              <SignaturePad onChange={setOfficerSig} height={120} />
              <label className="flex items-center gap-2 text-[11px] text-slate-600">
                <input type="checkbox" checked={saveSig} onChange={(e) => setSaveSig(e.target.checked)} /> Save this as my signature for future receipts
              </label>
            </>
          )}
        </div>
        <p className="text-[11px] text-slate-500">Receipt issued and signed by <b>{user.fullName}</b> ({user.position || user.role}). It is added to the repayment ledger immediately.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold cursor-pointer">Cancel</button>
          <button type="submit" disabled={busy || amt <= 0 || !signed} title={signed ? "" : "Sign the receipt first"} className="px-4 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5">
            <Receipt className="w-3.5 h-3.5" />{busy ? "Recording…" : "Record & Print Receipt"}
          </button>
        </div>
      </form>
    </div>
  );
}

export function LoanFormModal({
  crossOffice,
  onClose,
  onDone,
  sourceDocumentId,
}: {
  crossOffice: boolean;
  onClose: () => void;
  onDone: (ln: string) => void;
  sourceDocumentId?: string | null;
}) {
  const [f, setF] = useState<Record<string, string>>({ clientType: "INDIVIDUAL", productCode: "INDIVIDUAL", officeId: "", ratePerMonth: "1", frequency: "MONTHLY" });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const [source, setSource] = useState<{ documentId: string; documentCode: string; title: string } | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const applyExtraction = (fields: Record<string, unknown>) => {
    const next: Record<string, string> = { ...f };
    let filled = 0;
    for (const [k, v] of Object.entries(fields)) {
      if (v === null || v === undefined || v === "" || k === "confidenceNotes") continue;
      const key = k === "ratePerMonthPercent" ? "ratePerMonth" : k;
      next[key] = String(v);
      filled++;
    }
    setF(next);
    const notes = typeof fields.confidenceNotes === "string" ? fields.confidenceNotes : "";
    setReadNote(`${filled} fields filled from the form — please check every value before saving.${notes ? ` Unclear: ${notes}` : ""}`);
  };

  const readForm = async (payload: Record<string, unknown>) => {
    setReading(true); setErr(null); setReadNote(null);
    try {
      const res = await fetch("/api/ledger/read-form", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "The form could not be read.");
      if (data.source) setSource(data.source);
      applyExtraction(data.fields);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The form could not be read.");
    } finally {
      setReading(false);
    }
  };

  useEffect(() => {
    if (sourceDocumentId) readForm({ documentId: sourceDocumentId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceDocumentId]);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const { prepareFileForUpload } = await import("@/lib/client/prepare-upload-file");
      const prepared = await prepareFileForUpload(file, file.name);
      await readForm({ fileName: prepared.fileName, fileType: prepared.mimeType, fileContentBase64: prepared.base64 });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "This file could not be read.");
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    const body = {
      ...f,
      loanAmount: Number(f.loanAmount) || 0,
      ratePerMonth: (Number(f.ratePerMonth) || 0) / 100,
      tenureMonths: Number(f.tenureMonths) || null,
      deposit: Number(f.deposit) || 0,
      beneficiaries: f.beneficiaries ? Number(f.beneficiaries) : null,
      officeId: f.officeId || null,
      remarks: [f.remarks, source ? `From loan form ${source.documentCode} (${source.title})` : ""].filter(Boolean).join(" — ") || null,
    };
    const res = await fetch("/api/ledger/loans", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    setBusy(false);
    if (!res.ok || !data.ok) return setErr(data.message || "Could not add the loan.");
    onDone(data.loan.loanNumber);
  };
  const input = (k: string, label: string, type = "text", req = false) => (
    <div><label className="block text-[11px] font-semibold uppercase text-slate-600 mb-0.5">{label}</label>
      <input type={type} required={req} value={f[k] || ""} onChange={set(k)} step={type === "number" ? "any" : undefined} className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded text-slate-900" /></div>
  );

  // What each product actually needs. A group has a chairperson and members; a vehicle
  // or tricycle is bought with a deposit; anything with an engine or a serial plate
  // carries a registration number.
  const isGroup = f.clientType === "GROUP" || f.productCode === "GROUP";
  const hasDeposit = f.productCode === "VEHICLE" || f.productCode === "TRICYCLE";
  const hasAssetNo = ["VEHICLE", "TRICYCLE", "SEWING_MACHINE", "HAIR_DRYER"].includes(f.productCode);

  // Shown, never typed: it follows from the amount, the rate and the tenure, so it can
  // never disagree with the figure the ledger works out.
  const amount = Number(f.loanAmount) || 0;
  const months = Number(f.tenureMonths) || 0;
  const ratePct = Number(f.ratePerMonth) || 0;
  const totalRepayable = amount + amount * (ratePct / 100) * months;
  const repaymentPerMonth = months > 0 ? totalRepayable / months : 0;
  const ghs = (n: number) => `GH₵ ${n.toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-3 overflow-y-auto">
      <form onSubmit={submit} className="bg-white text-slate-900 rounded-md max-w-2xl w-full p-5 shadow-xl space-y-3 my-6">
        <div className="flex justify-between"><h3 className="text-base font-bold text-[#0A192F]">Add Loan to Repayment Ledger</h3><button type="button" onClick={onClose} className="cursor-pointer"><X className="w-4 h-4" /></button></div>
        <div className="p-3 rounded border border-blue-200 bg-blue-50 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            {source ? <>Reading loan form <b>{source.documentCode}</b> ({source.title}).</> : <>Have the loan form? GRIMS can read it and fill this in for you (PDF, photo, Word or Excel).</>}
          </span>
          {!sourceDocumentId && (
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-white font-semibold cursor-pointer">
              <FileSearch className="w-3.5 h-3.5" /> {reading ? "Reading…" : "Read from loan form"}
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.docx,.xlsx,.xls,image/*" capture="environment" onChange={onFile} className="hidden" disabled={reading} />
            </label>
          )}
        </div>
        {reading && <div className="text-xs text-slate-600">Reading the form… this can take up to a minute.</div>}
        {readNote && <div className="p-2 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">{readNote}</div>}
        {err && <div className="p-2 rounded bg-red-50 border border-red-200 text-xs text-red-800">{err}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {input("loanNumber", "Loan number", "text", true)}
          {input("clientName", "Client / group name", "text", true)}
          <div><label className="block text-[11px] font-semibold uppercase text-slate-600 mb-0.5">Client type</label>
            <select
              value={f.clientType}
              onChange={(e) => {
                const next: Record<string, string> = { ...f, clientType: e.target.value };
                if (e.target.value !== "GROUP" && f.productCode !== "GROUP") {
                  delete next.chairpersonName;
                  delete next.chairpersonPhone;
                  delete next.beneficiaries;
                }
                setF(next);
              }}
              className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
            ><option value="INDIVIDUAL">Individual</option><option value="GROUP">Group</option></select></div>
          <div><label className="block text-[11px] font-semibold uppercase text-slate-600 mb-0.5">Product</label>
            <select
              value={f.productCode}
              onChange={(e) => {
                // Drop anything the new product does not use, so a switched form never
                // carries a deposit or a chairperson that no longer belongs to it.
                const code = e.target.value;
                const next: Record<string, string> = { ...f, productCode: code };
                if (code === "GROUP") next.clientType = "GROUP";
                if (!(code === "VEHICLE" || code === "TRICYCLE")) delete next.deposit;
                if (!["VEHICLE", "TRICYCLE", "SEWING_MACHINE", "HAIR_DRYER"].includes(code)) delete next.assetRegNo;
                if (code !== "GROUP" && next.clientType !== "GROUP") {
                  delete next.chairpersonName;
                  delete next.chairpersonPhone;
                  delete next.beneficiaries;
                }
                setF(next);
              }}
              className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
            >{DEFAULT_LOAN_PRODUCTS.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></div>
          {crossOffice && (
            <div><label className="block text-[11px] font-semibold uppercase text-slate-600 mb-0.5">Office</label>
              <select value={f.officeId} onChange={set("officeId")} className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"><option value="">Unassigned</option>{Object.entries(OFFICE_LABELS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}</select></div>
          )}
          {input("creditOfficer", "Credit officer")}
          {input("contactPerson", "Contact person name")}
          {input("phone", "Phone number", "tel")}
          {isGroup && input("chairpersonName", "Name of chairperson")}
          {isGroup && input("chairpersonPhone", "Phone number (chairperson)", "tel")}
          {input("businessActivity", "Business activity")}
          {isGroup && input("beneficiaries", "No. of beneficiaries", "number")}
          {input("municipalDistrict", "Municipal / metro district")}
          {input("location", "Location / address")}
          {input("gpsAddress", "GPS / Ghana Post address")}
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold uppercase text-slate-600 mb-0.5">Guarantor (name &amp; contact, ID details, location)</label>
            <textarea rows={2} value={f.guarantor || ""} onChange={(e) => setF({ ...f, guarantor: e.target.value })} className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded text-slate-900" />
          </div>
          {input("loanAmount", "Loan amount (GH₵)", "number", true)}
          {input("ratePerMonth", "Interest rate (% per month)", "number")}
          {input("tenureMonths", "Tenure (months)", "number", true)}
          {hasDeposit && input("deposit", "Deposit paid (GH₵)", "number")}
          <div>
            <label className="block text-[11px] font-semibold uppercase text-slate-600 mb-0.5">Repayment amount (per month)</label>
            <div className="w-full px-2.5 py-1.5 text-sm border border-slate-200 rounded bg-slate-50 font-semibold text-slate-900">
              {repaymentPerMonth > 0 ? ghs(repaymentPerMonth) : "—"}
            </div>
            <p className="mt-0.5 text-[10px] text-slate-500">
              {totalRepayable > 0 ? `${ghs(totalRepayable)} repayable in total` : "Worked out from the amount, rate and tenure"}
            </p>
          </div>
          {input("disbursementDate", "Disbursement date", "date", true)}
          {input("firstDueDate", "First due date", "date")}
          {hasAssetNo && input("assetRegNo", "Vehicle / tricycle / machine no.")}
          {input("accountNo", "Cheque no.")}
        </div>
        <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className="px-4 py-2 rounded border text-xs font-semibold cursor-pointer">Cancel</button>
          <button type="submit" disabled={busy || reading} className="px-4 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold cursor-pointer disabled:opacity-50">{busy ? "Saving…" : "Save to ledger"}</button></div>
      </form>
    </div>
  );
}

function TemplateModal({ onClose, onSaved }: { onClose: () => void; onSaved: (version: string) => void }) {
  const [tpl, setTpl] = useState<LedgerTemplateConfig | null>(null);
  const [history, setHistory] = useState<Array<{ version: string; changedAt: string; changedBy: string; summary: string }>>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [cols, setCols] = useState<LedgerTemplateColumn[]>([]);
  const [newCol, setNewCol] = useState("");
  const [summary, setSummary] = useState("");
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/ledger/template", { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (d.ok) { setTpl(d.template); setCols(d.template.columns); setHistory(d.history); setCanEdit(d.canEdit); }
    });
  }, []);
  const save = async () => {
    setErr(null);
    const res = await fetch("/api/ledger/template", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ columns: cols, summary }) });
    const d = await res.json();
    if (!res.ok || !d.ok) return setErr(d.message || "Could not save.");
    onSaved(d.template.version);
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center p-3 overflow-y-auto">
      <div className="bg-white rounded-md max-w-3xl w-full p-5 shadow-xl space-y-3 my-6">
        <div className="flex justify-between">
          <div><div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Repayment Ledger Template</div>
            <h3 className="text-base font-bold text-[#0A192F]">Version {tpl?.version} — approved {tpl?.approvedAt} by {tpl?.approvedBy}</h3></div>
          <button type="button" onClick={onClose} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs text-slate-600">
          {canEdit ? "Rename columns, hide columns you no longer need, or add new columns. Saving creates a new version and is recorded in the audit log." : "Only System Administrators can change the template."}
        </p>
        {err && <div className="p-2 rounded bg-red-50 border border-red-200 text-xs text-red-800">{err}</div>}
        <div className="max-h-[50vh] overflow-y-auto border rounded divide-y">
          {cols.map((c, i) => (
            <div key={c.key} className="flex items-center gap-2 px-3 py-1.5 text-xs">
              <span className="w-10 text-slate-400 font-mono">{i + 1}</span>
              <input disabled={!canEdit} value={c.label} onChange={(e) => setCols(cols.map((x) => (x.key === c.key ? { ...x, label: e.target.value } : x)))} className="flex-1 px-2 py-1 border border-slate-200 rounded disabled:bg-slate-50" />
              <span className={`w-16 text-[10px] font-bold ${c.kind === "calc" ? "text-slate-500" : "text-blue-700"}`}>{c.custom ? "CUSTOM" : c.kind === "calc" ? "FORMULA" : "INPUT"}</span>
              <label className="flex items-center gap-1"><input type="checkbox" disabled={!canEdit || c.key === "loanNumber"} checked={c.visible} onChange={(e) => setCols(cols.map((x) => (x.key === c.key ? { ...x, visible: e.target.checked } : x)))} />Show</label>
              {c.custom && canEdit && <button type="button" onClick={() => setCols(cols.filter((x) => x.key !== c.key))} className="text-red-700 cursor-pointer">Remove</button>}
            </div>
          ))}
        </div>
        {canEdit && (
          <>
            <div className="flex gap-2">
              <input value={newCol} onChange={(e) => setNewCol(e.target.value)} placeholder="New column name, e.g. Next Visit Date" className="flex-1 px-2.5 py-1.5 text-sm border border-slate-300 rounded" />
              <button type="button" onClick={() => { if (newCol.trim()) { setCols([...cols, { key: `new_${Date.now()}`, label: newCol.trim(), kind: "input", width: 18, visible: true, custom: true }]); setNewCol(""); } }} className="px-3 py-1.5 rounded border text-xs font-semibold cursor-pointer">Add column</button>
            </div>
            <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="What changed? (recorded in the audit log)" className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded" />
          </>
        )}
        <div className="text-[11px] text-slate-500">
          <b>History:</b> {history.map((h) => `v${h.version} (${h.changedAt.slice(0, 10)}, ${h.changedBy}): ${h.summary}`).join(" · ")}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded border text-xs font-semibold cursor-pointer">Close</button>
          {canEdit && <button type="button" onClick={save} className="px-4 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold cursor-pointer">Save new version</button>}
        </div>
      </div>
    </div>
  );
}

export function ReceiptActionsModal({ payment, loan, onClose }: { payment: LedgerPayment; loan: LedgerLoan; onClose: () => void }) {
  const [phone, setPhone] = useState(loan.phone || "");
  const [sms, setSms] = useState<{ configured: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const rn = encodeURIComponent(payment.receiptNumber);
  useEffect(() => {
    fetch(`/api/ledger/receipt/sms?receiptNumber=${rn}`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (d.ok) { setSms({ configured: d.configured, text: d.text }); if (!loan.phone && d.phone) setPhone(d.phone); }
    });
  }, [rn, loan.phone]);
  const smsHref = sms ? `sms:${phone.replace(/[^\d+]/g, "")}?&body=${encodeURIComponent(sms.text)}` : "#";
  // WhatsApp: first Ghana number in the field, in international form (233XXXXXXXXX)
  const waNumber = (() => {
    const m = phone.replace(/[\s-]/g, "").match(/(\+?233|0)?(\d{9})/);
    return m ? `233${m[2]}` : "";
  })();
  const waHref = sms && waNumber ? `https://wa.me/${waNumber}?text=${encodeURIComponent(sms.text)}` : "";
  const send = async () => {
    setBusy(true); setMsg(null);
    const res = await fetch("/api/ledger/receipt/sms", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ receiptNumber: payment.receiptNumber, phone }) });
    const d = await res.json();
    setBusy(false);
    setMsg(d.ok ? { ok: true, text: `Receipt sent by SMS to ${d.sentTo}.` } : { ok: false, text: d.message || "SMS could not be sent." });
  };
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <div className="bg-white text-slate-900 rounded-md max-w-md w-full p-5 shadow-xl space-y-4 my-4">
        <div className="flex justify-between items-start">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-emerald-700">Receipt issued</div>
            <h3 className="text-base font-bold text-[#0A192F] font-mono">{payment.receiptNumber}</h3>
            <div className="text-xs text-slate-600">{loan.clientName} · {money(payment.amount)} · balance now {money(payment.balanceAfter)}</div>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => openReceiptWindow(payment, loan)} className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded border border-slate-300 text-xs font-semibold cursor-pointer"><Printer className="w-4 h-4" /> Print</button>
          <a href={`/api/ledger/receipt/pdf?receiptNumber=${rn}`} className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded bg-[#0A192F] text-white text-xs font-semibold"><FileDown className="w-4 h-4" /> Download PDF</a>
        </div>
        <div className="border-t pt-3 space-y-2">
          <label className="block text-xs font-semibold uppercase text-slate-700">Send to client (SMS or WhatsApp)</label>
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0244123456" className="w-full px-3 py-2 text-sm border border-slate-300 rounded font-mono" />
          {sms && <pre className="text-[11px] whitespace-pre-wrap bg-slate-50 border rounded p-2 text-slate-700">{sms.text}</pre>}
          {sms?.configured ? (
            <button type="button" disabled={busy || !phone} onClick={send} className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"><MessageSquare className="w-4 h-4" /> {busy ? "Sending…" : "Send SMS"}</button>
          ) : (
            <>
              <a href={smsHref} className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"><MessageSquare className="w-4 h-4" /> Send from my phone&apos;s Messages</a>
              <p className="text-[11px] text-slate-500">No SMS gateway is connected yet, so this opens your phone&apos;s Messages app with the receipt text ready to send. Once an SMS account (Arkesel, Hubtel or mNotify) is added, GRIMS sends it directly.</p>
            </>
          )}
          {waHref ? (
            <a href={waHref} target="_blank" rel="noopener noreferrer" className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded bg-[#25D366] hover:bg-[#1ebe5b] text-white text-xs font-semibold">
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" aria-hidden><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z"/></svg>
              Send on WhatsApp
            </a>
          ) : (
            sms && <p className="text-[11px] text-slate-500">Enter the client&apos;s phone number to send on WhatsApp.</p>
          )}
          {msg && <div className={`p-2 rounded text-xs border ${msg.ok ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-red-50 border-red-200 text-red-800"}`}>{msg.text}</div>}
        </div>
      </div>
    </div>
  );
}


function RemoveClientModal({ loan, payments, onClose, onDone }: { loan: LedgerLoan; payments: number; onClose: () => void; onDone: (msg: string) => void }) {
  const [mode, setMode] = useState<"archive" | "delete">("archive");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ok = reason.trim().length > 2 && confirm.trim() === loan.loanNumber;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const body = JSON.stringify({ action: "archive", loanNumber: loan.loanNumber, reason, confirm });
      const r = mode === "archive"
        ? await fetch("/api/ledger/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body })
        : await fetch("/api/ledger/loan", { method: "DELETE", headers: { "Content-Type": "application/json" }, body });
      const j = await r.json();
      if (!j.ok) throw new Error(j.message || "Could not remove the client.");
      onDone(j.message);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not remove the client.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <form onSubmit={submit} className="bg-white rounded-md max-w-md w-full p-5 shadow-xl space-y-4 my-4">
        <div className="flex justify-between items-start">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-red-700">Remove client</div>
            <h3 className="text-base font-bold text-[#0A192F]">{loan.clientName}</h3>
            <div className="text-[11px] text-slate-500 font-mono">{loan.loanNumber} · {productName(loan.productCode)} · {officeLabel(loan.officeId)}</div>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid gap-2">
          {([
            ["archive", "Archive (recommended)", "Hidden from all lists, sheets and figures. Receipts and payment history are kept, and you can restore it later.", Archive],
            ["delete", "Delete permanently", `Erases the loan and its ${payments} payment record(s) from GRIMS. This cannot be undone — only the Audit Log keeps a copy.`, Trash2],
          ] as const).map(([m, title, text, Icon]) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`flex gap-3 rounded border p-3 text-left ${mode === m ? (m === "delete" ? "border-red-500 bg-red-50" : "border-[#0A192F] bg-slate-50") : "border-slate-200"}`}>
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${m === "delete" ? "text-red-600" : "text-[#0A192F]"}`} />
              <span><span className="block text-sm font-semibold text-slate-900">{title}</span><span className="block text-xs text-slate-600">{text}</span></span>
            </button>
          ))}
        </div>
        {err && <div className="p-2 rounded bg-red-50 border border-red-200 text-xs text-red-800">{err}</div>}
        <div>
          <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Reason</label>
          <input required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. duplicate entry, entered in error" className="w-full px-3 py-2 text-sm border border-slate-300 rounded" />
        </div>
        <div>
          <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Type the loan number <span className="font-mono normal-case">{loan.loanNumber}</span> to confirm</label>
          <input required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="w-full px-3 py-2 text-sm border border-slate-300 rounded font-mono" />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold cursor-pointer">Cancel</button>
          <button type="submit" disabled={!ok || busy} className={`px-4 py-2 rounded text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${mode === "delete" ? "bg-red-600 hover:bg-red-700" : "bg-[#0A192F] hover:bg-[#132A4A]"}`}>
            {busy ? "Working…" : mode === "delete" ? "Delete permanently" : "Archive client"}
          </button>
        </div>
      </form>
    </div>
  );
}

type ArchivedItem = { loanNumber: string; clientName: string; productCode: string; officeId: string | null; archivedAt: string; archivedBy: string; archiveReason: string; payments: number; paidInGrims: number; outstanding: number };

function ArchivedClientsModal({ onClose, onChanged }: { onClose: () => void; onChanged: (msg: string) => void }) {
  const [items, setItems] = useState<ArchivedItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ArchivedItem | null>(null);
  const load = useCallback(() => {
    fetch("/api/ledger/archive", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.ok ? setItems(j.items) : setErr(j.message))).catch(() => setErr("Could not load archived clients."));
  }, []);
  useEffect(() => { load(); }, [load]);
  const restore = async (it: ArchivedItem) => {
    const j = await (await fetch("/api/ledger/archive", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "restore", loanNumber: it.loanNumber }) })).json();
    if (j.ok) { onChanged(j.message); load(); } else setErr(j.message);
  };
  if (deleting) {
    return (
      <RemoveClientModal
        loan={{ loanNumber: deleting.loanNumber, clientName: deleting.clientName, productCode: deleting.productCode, officeId: deleting.officeId } as LedgerLoan}
        payments={deleting.payments}
        onClose={() => setDeleting(null)}
        onDone={(msg) => { setDeleting(null); onChanged(msg); load(); }}
      />
    );
  }
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-start sm:items-center justify-center p-3 overflow-y-auto">
      <div className="bg-white rounded-md max-w-3xl w-full p-5 shadow-xl space-y-4 my-4">
        <div className="flex justify-between items-start">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Field Operations</div>
            <h3 className="text-base font-bold text-[#0A192F]">Archived clients</h3>
            <p className="text-xs text-slate-500">These loans are hidden from every list and figure. Restore one to bring it back, or delete it permanently.</p>
          </div>
          <button type="button" onClick={onClose} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        {err && <div className="p-2 rounded bg-red-50 border border-red-200 text-xs text-red-800">{err}</div>}
        {!items ? (
          <div className="p-6 text-center text-xs text-slate-500">Loading…</div>
        ) : items.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No archived clients.</div>
        ) : (
          <div className="max-h-[60vh] overflow-y-auto divide-y divide-slate-100 rounded border border-slate-200">
            {items.map((it) => (
              <div key={it.loanNumber} className="flex flex-wrap items-center gap-3 p-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm text-slate-900">{it.clientName}</div>
                  <div className="font-mono text-[11px] text-slate-500">{it.loanNumber} · {productName(it.productCode)} · {officeLabel(it.officeId)} · balance {money(it.outstanding)}</div>
                  <div className="text-[11px] text-slate-600">Archived {new Date(it.archivedAt).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })} by {it.archivedBy} — {it.archiveReason}</div>
                </div>
                <button type="button" onClick={() => restore(it)} className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 font-semibold text-[#0A192F] hover:bg-slate-50">
                  <ArchiveRestore className="h-3.5 w-3.5" /> Restore
                </button>
                <button type="button" onClick={() => setDeleting(it)} className="inline-flex items-center gap-1 rounded border border-red-200 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-50">
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
