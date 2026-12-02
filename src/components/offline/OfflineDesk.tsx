"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowLeft, Banknote, CheckCircle2, CloudOff, CloudUpload, FileUp, Loader2, LocateFixed,
  Megaphone, Navigation, Phone, Pin, Printer, Receipt, RefreshCw, Search, Smartphone, Trash2, Wifi, X,
} from "lucide-react";
import {
  getBundle, isBundleStale, listDocs, listPayments, newId, nextOfflineReceiptNumber, getDeviceId,
  putDoc, putPayment, deleteDoc, OFFLINE_EVENT, BUNDLE_MAX_AGE_DAYS,
  type OfflineBundle, type OfflineClient, type OfflineDoc, type OfflinePayment,
} from "@/lib/client/offline-store";
import { syncNow } from "@/lib/client/offline-sync";
import { officeLabel, type LedgerLoan, type LedgerPayment } from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import { BRAND } from "@/lib/shared/platform-logo";
import { buildReceiptHtml } from "@/components/portal/ReceiptPrint";
import { SignaturePad } from "@/components/portal/SignaturePad";
import { FILE_INPUT_ACCEPT, prepareFileForUpload } from "@/lib/client/prepare-upload-file";
import { DOCUMENT_CATEGORY_DESCRIPTORS, VALID_DOCUMENT_CATEGORIES } from "@/lib/server/rbac";

const money = (n: number | null | undefined) => `GH₵ ${(Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const productName = (c: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === c)?.name || c;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** A directions link to the client's cached location. Opens the maps app even offline (route needs data). */
function directionsUrl(c: OfflineClient): string | null {
  if (c.gpsLat != null && c.gpsLng != null) return `https://www.google.com/maps/dir/?api=1&destination=${c.gpsLat},${c.gpsLng}`;
  const q = [c.location, c.gpsAddress, c.municipalDistrict].filter(Boolean).join(", ");
  return q ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}` : null;
}
function clientStatusStyle(s: string): string {
  const u = (s || "").toUpperCase();
  if (/ARREAR|OVERDUE|DEFAULT|DELINQ/.test(u)) return "bg-red-100 text-red-800";
  if (/CLOSE|PAID|COMPLETE|SETTLED|WRITTEN/.test(u)) return "bg-slate-200 text-slate-700";
  return "bg-emerald-100 text-emerald-800";
}

function printReceipt(p: OfflinePayment, c: OfflineClient | undefined) {
  const payment = {
    id: p.offlineId, receiptNumber: p.finalReceiptNumber || p.receiptNumber, loanNumber: p.loanNumber, paymentDate: p.recordedAt,
    amount: p.amount, method: p.method, reference: p.reference || null, collectedAt: "FIELD_VISIT", officerName: p.officerName,
    officerRole: p.officerRole, balanceAfter: Math.round((p.balanceBefore - p.amount) * 100) / 100, officerSignature: p.officerSignature,
    fieldVisitNotes: p.notes || null, createdAt: p.recordedAt,
  } as LedgerPayment;
  const loan = {
    loanNumber: p.loanNumber, clientName: p.clientName, productCode: c?.productCode || "INDIVIDUAL", officeId: c?.officeId || null,
    location: c?.location || null, gpsAddress: c?.gpsAddress || null, municipalDistrict: c?.municipalDistrict || null,
  } as LedgerLoan;
  const w = window.open("", "_blank", "width=860,height=720");
  if (!w) { alert("Please allow pop-ups to print receipts."); return; }
  w.document.write(buildReceiptHtml(payment, loan).replace("Temporary field receipt", p.status === "synced" ? "Temporary field receipt" : "Temporary field receipt · issued offline"));
  w.document.close();
}

export function OfflineDesk() {
  const [online, setOnline] = useState(true);
  const [bundle, setBundle] = useState<OfflineBundle | null | undefined>(undefined);
  const [payments, setPayments] = useState<OfflinePayment[]>([]);
  const [docs, setDocs] = useState<OfflineDoc[]>([]);
  const [tab, setTab] = useState<"CLIENTS" | "NOTICES" | "DOCS" | "SYNC">("CLIENTS");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<OfflineClient | null>(null);
  const [paying, setPaying] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);

  const reload = useCallback(async () => {
    try {
      const b = await getBundle();
      setBundle(b || null);
      const uid = b?.user.uid;
      setPayments((await listPayments()).filter((p) => !uid || p.uid === uid).sort((a, b2) => b2.recordedAt.localeCompare(a.recordedAt)));
      setDocs((await listDocs()).filter((d) => !uid || d.uid === uid).sort((a, b2) => b2.capturedAt.localeCompare(a.capturedAt)));
    } catch {
      setBundle(null);
    }
  }, []);

  const doSync = useCallback(async () => {
    setSyncing(true);
    try {
      const r = await syncNow();
      if (r.needsSignIn) setFlash({ ok: false, text: "Your session has ended. Sign in again (with internet) to send the items waiting on this device." });
      else if (r.offline) setFlash({ ok: false, text: "Still no connection — everything stays safely on this device." });
      else setFlash({ ok: true, text: `Synced ${r.paymentsSynced} receipt(s) and ${r.docsSynced} document(s)${r.failed ? `; ${r.failed} need attention (see Sync tab)` : ""}.` });
    } finally {
      setSyncing(false);
      reload();
    }
  }, [reload]);

  useEffect(() => {
    setOnline(navigator.onLine);
    reload();
    const on = () => { setOnline(true); doSync(); };
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    window.addEventListener(OFFLINE_EVENT, reload);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener(OFFLINE_EVENT, reload); };
  }, [reload, doSync]);

  const pendingFor = useCallback((ln: string) => payments.filter((p) => p.loanNumber === ln && p.status === "pending").reduce((a, p) => a + p.amount, 0), [payments]);
  const clients = useMemo(() => {
    const list = bundle?.clients || [];
    const t = q.trim().toLowerCase();
    const f = t ? list.filter((c) => `${c.clientName} ${c.loanNumber} ${c.phone || ""} ${c.contactPerson || ""} ${c.location || ""}`.toLowerCase().includes(t)) : list;
    return f.slice(0, 300);
  }, [bundle, q]);

  const waiting = payments.filter((p) => p.status === "pending").length + docs.filter((d) => d.status === "pending").length;
  const failed = payments.filter((p) => p.status === "failed").length + docs.filter((d) => d.status === "failed").length;
  const stale = bundle ? isBundleStale(bundle) : false;

  if (bundle === undefined) return <div className="flex min-h-screen items-center justify-center text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Opening offline desk…</div>;

  return (
    <div className="min-h-screen bg-slate-100">
      <header className="sticky top-0 z-20 bg-[#0A192F] text-white shadow">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="shrink-0 rounded bg-white p-0.5"><img src={BRAND.emblem} alt="BROADVIEW" className="h-8 w-8 object-contain" /></div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">GRIMS · Offline desk</div>
              <div className="truncate text-xs text-slate-300">{bundle ? `${bundle.user.fullName} · ${bundle.user.officeName}` : "Not prepared on this device"}</div>
            </div>
            <span className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${online ? "bg-emerald-500/20 text-emerald-200" : "bg-amber-500/20 text-amber-200"}`}>
              {online ? <Wifi className="h-3.5 w-3.5" /> : <CloudOff className="h-3.5 w-3.5" />} {online ? "Online" : "Offline"}
            </span>
          </div>
          {online && (
            <div className="flex w-full gap-2 sm:w-auto">
              <button onClick={doSync} disabled={syncing} className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-white/10 px-2.5 py-1.5 text-xs font-semibold hover:bg-white/20 disabled:opacity-50 sm:flex-none">
                {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Sync now
              </button>
              <a href="/dashboard" className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-[#C5A059] px-2.5 py-1.5 text-xs font-semibold text-[#0A192F] sm:flex-none"><ArrowLeft className="h-3.5 w-3.5" /> Full GRIMS</a>
            </div>
          )}
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4">
          {([["CLIENTS", "Clients & receipts"], ["NOTICES", `Notices${bundle?.announcements?.length ? ` (${bundle.announcements.length})` : ""}`], ["DOCS", "Capture document"], ["SYNC", `Waiting to sync${waiting ? ` (${waiting})` : ""}`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} className={`whitespace-nowrap rounded-t px-3 py-2 text-xs font-semibold ${tab === k ? "bg-slate-100 text-[#0A192F]" : "text-slate-300 hover:text-white"}`}>
              {l}{k === "SYNC" && failed > 0 && <span className="ml-1 rounded bg-red-600 px-1 text-[10px] text-white">{failed}</span>}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl space-y-3 p-4">
        {flash && (
          <div className={`flex items-start justify-between gap-2 rounded border p-3 text-xs ${flash.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            <span>{flash.text}</span><button onClick={() => setFlash(null)}><X className="h-3.5 w-3.5" /></button>
          </div>
        )}
        {!bundle ? (
          <div className="rounded-md border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
            <CloudOff className="mx-auto mb-2 h-8 w-8 text-slate-300" />
            This device has not been prepared for offline work yet.<br />
            Sign in to GRIMS once <b>with internet</b> — your office&apos;s clients are then saved on this device automatically.
            {online && <div className="mt-4"><a href="/login" className="rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white">Sign in</a></div>}
          </div>
        ) : stale ? (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="mr-1 inline h-4 w-4" /> Client data on this device is more than {BUNDLE_MAX_AGE_DAYS} days old, so it has been locked for safety. Connect to the internet and sign in to refresh it. Items waiting to sync are still kept.
          </div>
        ) : null}

        {bundle && !stale && tab === "CLIENTS" && (
          <div className="grid gap-3 lg:grid-cols-5">
            <div className={`min-w-0 rounded-md border border-slate-200 bg-white lg:col-span-2 ${sel ? "hidden lg:block" : ""}`}>
              <div className="border-b border-slate-200 p-3">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, loan no., phone…" className="w-full rounded border border-slate-300 py-2 pl-8 pr-3 text-sm" />
                </div>
                <div className="mt-1.5 text-[11px] text-slate-500">{bundle.clients.length.toLocaleString()} clients · balances as at {when(bundle.generatedAt)}</div>
              </div>
              <div className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
                {clients.map((c) => {
                  const pend = pendingFor(c.loanNumber);
                  return (
                    <button key={c.loanNumber} onClick={() => setSel(c)} className={`w-full px-3 py-2.5 text-left hover:bg-slate-50 ${sel?.loanNumber === c.loanNumber ? "bg-slate-100" : ""}`}>
                      <div className="flex justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-900">{c.clientName}</span><span className="shrink-0 text-xs font-semibold">{money(c.outstanding - pend)}</span></div>
                      <div className="truncate font-mono text-[11px] text-slate-500">{c.loanNumber} · {officeLabel(c.officeId)} · {productName(c.productCode)}{pend ? ` · ${money(pend)} waiting to sync` : ""}</div>
                    </button>
                  );
                })}
                {clients.length === 0 && <div className="p-6 text-center text-xs text-slate-500">No clients match.</div>}
              </div>
            </div>
            <div className={`min-w-0 rounded-md border border-slate-200 bg-white lg:col-span-3 ${sel ? "" : "hidden lg:block"}`}>
              {!sel ? (
                <div className="p-10 text-center text-sm text-slate-500">Select a client.</div>
              ) : (
                <div className="space-y-3 p-4">
                  <button onClick={() => setSel(null)} className="text-xs font-semibold text-blue-700 lg:hidden">← Back to clients</button>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-[#0A192F]">{sel.clientName}</h2>
                        {sel.status && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${clientStatusStyle(sel.status)}`}>{sel.status.replace(/_/g, " ")}</span>}
                      </div>
                      <div className="font-mono text-[11px] text-slate-500">{sel.loanNumber} · {productName(sel.productCode)} · {officeLabel(sel.officeId)}</div>
                      <div className="mt-1 text-xs text-slate-700">{[sel.contactPerson, sel.phone].filter(Boolean).join(" · ") || "No contact on file"}</div>
                      {sel.creditOfficer && <div className="text-[11px] text-slate-500">Credit officer: {sel.creditOfficer}</div>}
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-slate-500">Balance (incl. offline payments)</div>
                      <div className="text-xl font-bold text-[#0A192F]">{money(sel.outstanding - pendingFor(sel.loanNumber))}</div>
                      {(sel.arrears ?? 0) > 0 && <div className="text-[11px] font-semibold text-red-700">Arrears at last sync {money(sel.arrears)}</div>}
                    </div>
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded bg-slate-50 p-2"><dt className="text-slate-500">Instalment</dt><dd className="font-semibold">{money(sel.instalment)}</dd></div>
                    <div className="rounded bg-slate-50 p-2"><dt className="text-slate-500">Last payment</dt><dd className="font-semibold">{sel.lastPaymentDate || "—"}</dd></div>
                    <div className="col-span-2 rounded bg-slate-50 p-2"><dt className="text-slate-500">Location</dt><dd className="font-semibold">{[sel.location, sel.gpsAddress, sel.municipalDistrict].filter(Boolean).join(" · ") || "—"}</dd></div>
                  </dl>
                  {(directionsUrl(sel) || sel.phone) && (
                    <div className="flex gap-2">
                      {directionsUrl(sel) && (
                        <a href={directionsUrl(sel)!} target="_blank" rel="noopener noreferrer" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-[#0A192F] hover:bg-slate-50">
                          <Navigation className="h-3.5 w-3.5" /> Directions
                        </a>
                      )}
                      {sel.phone && (
                        <a href={`tel:${sel.phone.replace(/[^+\d]/g, "")}`} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-[#0A192F] hover:bg-slate-50">
                          <Phone className="h-3.5 w-3.5" /> Call
                        </a>
                      )}
                    </div>
                  )}
                  {bundle.canRecordPayments ? (
                    <button onClick={() => setPaying(true)} className="inline-flex w-full items-center justify-center gap-1.5 rounded bg-[#0A192F] px-4 py-3 text-sm font-semibold text-white hover:bg-[#132A4A]">
                      <Receipt className="h-4 w-4" /> Record payment &amp; issue receipt
                    </button>
                  ) : <p className="text-xs text-slate-500">Your role cannot record payments.</p>}
                  {payments.filter((p) => p.loanNumber === sel.loanNumber).slice(0, 5).map((p) => (
                    <div key={p.offlineId} className="flex items-center justify-between rounded border border-slate-200 p-2 text-xs">
                      <span><b>{money(p.amount)}</b> · {when(p.recordedAt)} · <span className="font-mono">{p.finalReceiptNumber || p.receiptNumber}</span></span>
                      <span className="flex items-center gap-2">
                        <StatusPill s={p.status} />
                        <button onClick={() => printReceipt(p, sel)} className="text-blue-700"><Printer className="h-3.5 w-3.5" /></button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {bundle && tab === "NOTICES" && (
          <div className="space-y-3">
            <div className="rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-600">
              Notices for your office and the region, saved on this device as at {when(bundle.generatedAt)}. They refresh whenever you sign in with internet.
            </div>
            {(bundle.announcements || []).length === 0 ? (
              <div className="rounded-md border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                <Megaphone className="mx-auto mb-2 h-7 w-7 text-slate-300" /> No notices saved on this device yet.
              </div>
            ) : (
              (bundle.announcements || []).map((a) => (
                <div key={a.id} className={`rounded-md border bg-white p-4 ${a.priority === "URGENT" ? "border-red-300" : "border-slate-200"}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    {a.pinned && <Pin className="h-3.5 w-3.5 text-[#C5A059]" />}
                    <h3 className="text-sm font-bold text-[#0A192F]">{a.title}</h3>
                    {a.priority === "URGENT" && <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">URGENT</span>}
                    <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{a.audienceLabel}</span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-slate-700">{a.body}</p>
                  <div className="mt-2 text-[11px] text-slate-500">{a.createdByName} · {a.createdByRole.replace(/_/g, " ")} · {when(a.createdAt)}</div>
                </div>
              ))
            )}
          </div>
        )}

        {bundle && !stale && tab === "DOCS" && <CaptureDocument bundle={bundle} onSaved={(t) => { setFlash({ ok: true, text: t }); reload(); }} />}

        {tab === "SYNC" && (
          <div className="space-y-3">
            <div className="rounded-md border border-slate-200 bg-white p-4 text-xs text-slate-600">
              Items recorded on this device are sent to GRIMS automatically when there is internet. {online ? "You are online now." : "You are offline — they will be sent later."} Approvals for documents are done online in the Authorization Centre.
            </div>
            <Section title="Receipts">
              {payments.length === 0 && <Empty />}
              {payments.map((p) => (
                <div key={p.offlineId} className="flex flex-wrap items-center gap-2 p-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">{p.clientName} · {money(p.amount)} ({p.method === "MOMO" ? "MoMo" : "Cash"})</div>
                    <div className="font-mono text-[11px] text-slate-500">{p.finalReceiptNumber || p.receiptNumber} · {p.loanNumber} · {when(p.recordedAt)}</div>
                    {p.error && <div className={`text-[11px] ${p.status === "failed" ? "text-red-700" : "text-amber-700"}`}>{p.error}</div>}
                  </div>
                  <StatusPill s={p.status} />
                  <button onClick={() => printReceipt(p, bundle?.clients.find((c) => c.loanNumber === p.loanNumber))} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 font-semibold"><Printer className="h-3.5 w-3.5" /> Receipt</button>
                  {p.status === "failed" && <button onClick={async () => { await putPayment({ ...p, status: "pending", error: null }); doSync(); }} className="rounded border border-slate-300 px-2 py-1 font-semibold">Retry</button>}
                </div>
              ))}
            </Section>
            <Section title="Documents">
              {docs.length === 0 && <Empty />}
              {docs.map((d) => (
                <div key={d.uploadId} className="flex flex-wrap items-center gap-2 p-3 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">{d.title}</div>
                    <div className="text-[11px] text-slate-500">{d.fileName} · {(d.sizeBytes / 1048576).toFixed(1)} MB · {when(d.capturedAt)}{d.clientName ? ` · ${d.clientName}` : ""}</div>
                    {d.error && <div className={`text-[11px] ${d.status === "failed" ? "text-red-700" : "text-amber-700"}`}>{d.error}</div>}
                    {d.status === "synced" && <div className="text-[11px] text-slate-500">Now waiting for approval in the Authorization Centre.</div>}
                  </div>
                  <StatusPill s={d.status} />
                  {d.status === "failed" && (
                    <>
                      <button onClick={async () => { await putDoc({ ...d, status: "pending", error: null }); doSync(); }} className="rounded border border-slate-300 px-2 py-1 font-semibold">Retry</button>
                      <button onClick={async () => { if (confirm(`Remove "${d.title}" from this device? It has not been uploaded.`)) { await deleteDoc(d.uploadId); reload(); } }} className="rounded border border-red-200 px-2 py-1 font-semibold text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>
                    </>
                  )}
                </div>
              ))}
            </Section>
          </div>
        )}
      </main>

      {paying && sel && bundle && (
        <OfflinePaymentModal
          bundle={bundle}
          client={sel}
          balance={sel.outstanding - pendingFor(sel.loanNumber)}
          onClose={() => setPaying(false)}
          onSaved={(p) => {
            setPaying(false);
            setFlash({ ok: true, text: `Receipt ${p.receiptNumber} issued${online ? "" : " offline"} — ${money(p.amount)} from ${p.clientName}.${online ? "" : " It will sync when you are back online."}` });
            reload();
            printReceipt(p, sel);
            if (navigator.onLine) doSync();
          }}
        />
      )}
    </div>
  );
}

function StatusPill({ s }: { s: OfflinePayment["status"] }) {
  const m = { pending: ["Waiting to sync", "bg-amber-100 text-amber-900"], synced: ["Synced", "bg-emerald-100 text-emerald-900"], failed: ["Needs attention", "bg-red-100 text-red-800"] }[s];
  return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${m[1]}`}>{m[0]}</span>;
}
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="rounded-md border border-slate-200 bg-white"><div className="border-b border-slate-200 px-3 py-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]">{title}</div><div className="divide-y divide-slate-100">{children}</div></div>
);
const Empty = () => <div className="p-4 text-center text-xs text-slate-500">Nothing here.</div>;

function OfflinePaymentModal({ bundle, client, balance, onClose, onSaved }: { bundle: OfflineBundle; client: OfflineClient; balance: number; onClose: () => void; onSaved: (p: OfflinePayment) => void }) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"CASH" | "MOMO">("CASH");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [useSaved, setUseSaved] = useState(!!bundle.savedSignature);
  const [sig, setSig] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const amt = Math.round((Number(amount) || 0) * 100) / 100;
  const signature = useSaved && bundle.savedSignature ? bundle.savedSignature : sig;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (amt <= 0) return setErr("Enter the amount paid.");
    if (method === "MOMO" && reference.trim().length < 4) return setErr("Enter the MoMo transaction ID.");
    if (!signature) return setErr("Sign the receipt first.");
    setBusy(true);
    let gps: { lat: number | null; lng: number | null } = { lat: null, lng: null };
    if (client.gpsLat == null && navigator.geolocation) {
      gps = await new Promise((resolve) => navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: Math.round(p.coords.latitude * 1e6) / 1e6, lng: Math.round(p.coords.longitude * 1e6) / 1e6 }),
        () => resolve({ lat: null, lng: null }), { timeout: 8000 }));
    }
    try {
      const p: OfflinePayment = {
        offlineId: newId("off"), uid: bundle.user.uid, deviceId: await getDeviceId(), receiptNumber: await nextOfflineReceiptNumber(),
        recordedAt: new Date().toISOString(), loanNumber: client.loanNumber, clientName: client.clientName, amount: amt, method,
        reference: reference.trim(), notes: notes.trim(), gpsLat: gps.lat, gpsLng: gps.lng, officerSignature: signature,
        officerName: bundle.user.fullName, officerRole: bundle.user.position || bundle.user.role, balanceBefore: balance, status: "pending",
      };
      await putPayment(p);
      onSaved(p);
    } catch {
      setErr("Could not save on this device. Check that the browser is not in private mode.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-3 sm:items-center">
      <form onSubmit={save} className="my-4 w-full max-w-md space-y-4 rounded-md bg-white p-5 shadow-xl">
        <div className="flex items-start justify-between">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Field payment {navigator.onLine ? "" : "· offline"}</div>
            <h3 className="text-base font-bold text-[#0A192F]">{client.clientName}</h3>
            <div className="font-mono text-[11px] text-slate-500">{client.loanNumber}</div>
          </div>
          <button type="button" onClick={onClose}><X className="h-4 w-4 text-slate-400" /></button>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded border bg-slate-50 p-2"><div className="text-slate-500">Balance now</div><div className="font-bold">{money(balance)}</div></div>
          <div className="rounded border bg-slate-50 p-2"><div className="text-slate-500">After payment</div><div className="font-bold">{money(balance - amt)}</div></div>
        </div>
        {err && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
        <div>
          <label className="mb-1 block text-xs font-semibold uppercase text-slate-700">Amount paid (GH₵)</label>
          <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded border border-slate-300 px-3 py-2 text-lg font-semibold" autoFocus />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {([["CASH", Banknote, "Cash"], ["MOMO", Smartphone, "MoMo"]] as const).map(([m, Icon, l]) => (
            <button key={m} type="button" onClick={() => setMethod(m)} className={`flex items-center justify-center gap-2 rounded border py-2.5 text-sm font-semibold ${method === m ? "border-[#0A192F] bg-[#0A192F] text-white" : "border-slate-300 text-slate-700"}`}><Icon className="h-4 w-4" /> {l}</button>
          ))}
        </div>
        {method === "MOMO" && <input required minLength={4} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="MoMo transaction ID" className="w-full rounded border border-slate-300 px-3 py-2 font-mono text-sm" />}
        <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Visit notes (optional)" className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
        <div className="space-y-2 rounded border border-slate-200 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase text-slate-700">Your signature</span>
            {bundle.savedSignature && <button type="button" onClick={() => { setUseSaved(!useSaved); setSig(null); }} className="text-[11px] font-semibold text-blue-700">{useSaved ? "Sign again" : "Use my saved signature"}</button>}
          </div>
          {useSaved && bundle.savedSignature ? (
            <div className="flex h-[70px] items-center justify-center rounded border bg-slate-50"><img src={bundle.savedSignature} alt="Saved signature" className="max-h-[60px]" /></div>
          ) : <SignaturePad onChange={setSig} height={120} />}
        </div>
        <p className="flex items-start gap-1 text-[11px] text-slate-500"><LocateFixed className="mt-0.5 h-3 w-3 shrink-0" /> Saved on this device first, then sent to GRIMS automatically. The receipt number ending in OFF-… stays valid after syncing.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold">Cancel</button>
          <button type="submit" disabled={busy || amt <= 0 || !signature} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
            <Receipt className="h-3.5 w-3.5" /> {busy ? "Saving…" : "Save & print receipt"}
          </button>
        </div>
      </form>
    </div>
  );
}

const CATEGORIES = VALID_DOCUMENT_CATEGORIES.map((id) => ({ id, label: DOCUMENT_CATEGORY_DESCRIPTORS[id].label }));

function CaptureDocument({ bundle, onSaved }: { bundle: OfflineBundle; onSaved: (t: string) => void }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0]?.id || "KYC_DOSSIER");
  const [description, setDescription] = useState("");
  const [clientQ, setClientQ] = useState("");
  const [client, setClient] = useState<OfflineClient | null>(null);
  const [prepared, setPrepared] = useState<{ base64: string; fileName: string; mimeType: string; sizeBytes: number } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const matches = clientQ.trim().length >= 2 ? bundle.clients.filter((c) => `${c.clientName} ${c.loanNumber}`.toLowerCase().includes(clientQ.trim().toLowerCase())).slice(0, 6) : [];

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    setPrepared(null); setErr(null);
    if (!f) return;
    setPreparing(true);
    try {
      const p = await prepareFileForUpload(f, f.name);
      setPrepared({ base64: p.base64, fileName: p.fileName, mimeType: p.mimeType, sizeBytes: p.sizeBytes });
      if (!title) setTitle(f.name.replace(/\.[^.]+$/, ""));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "This file cannot be used.");
      e.target.value = "";
    } finally { setPreparing(false); }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prepared) return setErr("Choose a file or take a photo first.");
    setBusy(true);
    try {
      await putDoc({
        uploadId: newId("offdoc"), uid: bundle.user.uid, capturedAt: new Date().toISOString(), title: title.trim(), category, description: description.trim(),
        fileName: prepared.fileName, fileType: prepared.mimeType, sizeBytes: prepared.sizeBytes, base64: prepared.base64,
        loanNumber: client?.loanNumber || null, clientName: client?.clientName || null, status: "pending",
      });
      onSaved(`"${title.trim()}" saved on this device. It uploads automatically when you are online, then waits for approval.`);
      setTitle(""); setDescription(""); setPrepared(null); setClient(null); setClientQ("");
    } catch {
      setErr("Could not save on this device — it may be out of storage space.");
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={save} className="max-w-xl space-y-3 rounded-md border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-[#0A192F]"><FileUp className="h-4 w-4 text-[#C5A059]" /> Capture a document</div>
      <p className="text-xs text-slate-500">Take a photo or pick a file. It is kept on this device until there is internet, then uploaded through the normal security checks. Approval happens online.</p>
      {err && <div className="rounded border border-red-200 bg-red-50 p-2 text-xs text-red-800">{err}</div>}
      <input type="file" accept={FILE_INPUT_ACCEPT} onChange={onFile} className="block w-full text-xs" />
      {preparing && <div className="text-xs text-slate-500"><Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" /> Preparing file…</div>}
      {prepared && <div className="text-xs text-emerald-700"><CheckCircle2 className="mr-1 inline h-3.5 w-3.5" /> {prepared.fileName} · {(prepared.sizeBytes / 1048576).toFixed(1)} MB</div>}
      <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Document title" className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
      <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm">
        {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      <div>
        {client ? (
          <div className="flex items-center justify-between rounded border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
            <span>Client: <b>{client.clientName}</b> <span className="font-mono">({client.loanNumber})</span></span>
            <button type="button" onClick={() => setClient(null)}><X className="h-3.5 w-3.5" /></button>
          </div>
        ) : (
          <>
            <input value={clientQ} onChange={(e) => setClientQ(e.target.value)} placeholder="Link to a client (optional) — type a name or loan no." className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
            {matches.length > 0 && (
              <div className="mt-1 divide-y rounded border border-slate-200">
                {matches.map((c) => <button key={c.loanNumber} type="button" onClick={() => setClient(c)} className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50">{c.clientName} <span className="font-mono text-slate-500">{c.loanNumber}</span></button>)}
              </div>
            )}
          </>
        )}
      </div>
      <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Notes (optional)" className="w-full rounded border border-slate-300 px-3 py-2 text-sm" />
      <button type="submit" disabled={busy || preparing || !prepared || !title.trim()} className="inline-flex items-center gap-1.5 rounded bg-[#0A192F] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
        <CloudUpload className="h-3.5 w-3.5" /> {busy ? "Saving…" : "Save for upload"}
      </button>
    </form>
  );
}
