"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, CloudOff, FileText, Loader2, MapPin, RefreshCw, Smartphone, XCircle } from "lucide-react";

type Pay = {
  offlineId: string; receiptNumber: string; loanNumber: string; clientName: string; office: string; amount: number; method: string | null;
  reference: string | null; officerName: string | null; deviceId: string | null; issuedAt: string; syncedAt: string | null; hoursToSync: number | null;
  gps: string | null; reviewStatus: "PENDING_REVIEW" | "VERIFIED" | "REJECTED"; reviewedBy: string | null; reviewedAt: string | null; reviewNote: string | null; hasSignature: boolean;
};
type Doc = { id: string; documentCode: string; title: string; status: string; officeName: string; uploadedByName: string; uploadedAt: string; description: string; securityScanStatus: string };
type Dev = {
  deviceId: string; userName: string; officeName: string; device: string; lastSeenAt: string; lastSyncAt: string | null; bundleAt: string | null;
  pendingPayments: number; pendingDocs: number; failed: number; hoursSinceSeen: number; overdue: boolean;
};
type Data = { overdueHours: number; payments: Pay[]; documents: Doc[]; devices: Dev[]; unidentified: Array<{ receiptNumber: string; amount: number; note: string }> };

const money = (n: number) => `GH₵ ${(Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "—");
const ago = (h: number) => (h < 1 ? "under an hour ago" : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`);
const pendingDoc = (s: string) => ["PENDING", "PENDING_REVIEW"].includes(s);

export function OfflineActivityView() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<"RECEIPTS" | "DOCS" | "DEVICES">("RECEIPTS");
  const [filter, setFilter] = useState<"PENDING_REVIEW" | "ALL">("PENDING_REVIEW");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const j = await (await fetch("/api/offline/activity", { cache: "no-store" })).json();
      if (!j.ok) throw new Error(j.message);
      setD(j);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not load offline activity.");
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const review = async (p: Pay, action: "VERIFY" | "REJECT") => {
    let note = "";
    if (action === "REJECT") {
      note = window.prompt(`Reject receipt ${p.receiptNumber} (${money(p.amount)}, ${p.clientName})?\nIt will no longer count towards the client's balance.\n\nReason:`) || "";
      if (note.trim().length < 3) return;
    }
    setBusy(p.offlineId);
    const j = await (await fetch("/api/offline/activity", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ offlineId: p.offlineId, action, note }) })).json();
    setBusy(null);
    setMsg({ ok: !!j.ok, text: j.message });
    load();
  };
  const decideDoc = async (doc: Doc, decision: "APPROVE" | "REJECT" | "REQUEST_CORRECTION") => {
    let remarks = "";
    if (decision !== "APPROVE") {
      remarks = window.prompt(`${decision === "REJECT" ? "Reject" : "Request correction for"} "${doc.title}". Remarks:`) || "";
      if (!remarks.trim()) return;
    }
    setBusy(doc.id);
    const j = await (await fetch("/api/documents", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documentId: doc.id, decision, remarks: remarks || "Approved from Offline Activity" }) })).json();
    setBusy(null);
    setMsg({ ok: !!j.ok, text: j.ok ? `"${doc.title}" — ${decision === "APPROVE" ? "approved" : decision === "REJECT" ? "rejected" : "correction requested"}.` : j.message });
    load();
  };

  if (err) return <div className="rounded border border-red-200 bg-red-50 p-4 text-sm text-red-800">{err}</div>;
  if (!d) return <div className="flex items-center justify-center p-10 text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading offline activity…</div>;

  const toReview = d.payments.filter((p) => p.reviewStatus === "PENDING_REVIEW");
  const docsPending = d.documents.filter((x) => pendingDoc(x.status));
  const overdue = d.devices.filter((x) => x.overdue);
  const lags = d.payments.map((p) => p.hoursToSync).filter((x): x is number => x !== null);
  const avgLag = lags.length ? lags.reduce((a, b) => a + b, 0) / lags.length : null;
  const shown = filter === "ALL" ? d.payments : toReview;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-white p-4 shadow-xs">
        <CloudOff className="h-5 w-5 text-[#C5A059]" />
        <div className="flex-1">
          <h2 className="text-base font-bold text-[#0A192F]">Offline Activity</h2>
          <p className="text-xs text-slate-500">Receipts and documents created without internet, after they synced — plus every device that works offline. Review offline receipts and approve offline documents here.</p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-2 text-xs font-semibold"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Receipts to review", toReview.length, toReview.length ? "text-amber-700" : "text-emerald-700"],
          ["Documents awaiting approval", docsPending.length, docsPending.length ? "text-amber-700" : "text-emerald-700"],
          [`Devices overdue (> ${d.overdueHours} h)`, overdue.length, overdue.length ? "text-red-700" : "text-emerald-700"],
          ["Average time to sync", avgLag === null ? "—" : avgLag < 1 ? "< 1 h" : `${avgLag.toFixed(1)} h`, "text-[#0A192F]"],
        ].map(([l, v, c]) => (
          <div key={String(l)} className="rounded-md border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{l}</div>
            <div className={`mt-1 text-2xl font-bold ${c}`}>{v}</div>
          </div>
        ))}
      </div>

      {msg && <div className={`rounded border p-2 text-xs ${msg.ok ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>{msg.text}</div>}
      {overdue.length > 0 && (
        <div className="flex items-start gap-2 rounded border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span><b>{overdue.length} device(s)</b> have items that haven&apos;t reached GRIMS: {overdue.map((x) => `${x.userName} (${x.device} ${x.deviceId}, last seen ${ago(x.hoursSinceSeen)})`).join("; ")}. Ask the officer to connect to the internet and open GRIMS.</span>
        </div>
      )}

      <div className="flex gap-1 border-b border-slate-200">
        {([["RECEIPTS", `Offline receipts (${d.payments.length})`], ["DOCS", `Offline documents (${d.documents.length})`], ["DEVICES", `Devices (${d.devices.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-2 text-xs font-semibold ${tab === k ? "border-b-2 border-[#C5A059] text-[#0A192F]" : "text-slate-500"}`}>{l}</button>
        ))}
      </div>

      {tab === "RECEIPTS" && (
        <div className="space-y-2">
          <div className="flex gap-2 text-xs">
            {([["PENDING_REVIEW", `To review (${toReview.length})`], ["ALL", "All"]] as const).map(([k, l]) => (
              <button key={k} onClick={() => setFilter(k)} className={`rounded-full border px-3 py-1 font-semibold ${filter === k ? "border-[#0A192F] bg-[#0A192F] text-white" : "border-slate-300 bg-white"}`}>{l}</button>
            ))}
          </div>
          <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
            {shown.length === 0 && <div className="p-6 text-center text-xs text-slate-500">{filter === "ALL" ? "No offline receipts yet." : "Nothing to review."}</div>}
            {shown.map((p) => (
              <div key={p.offlineId} className="flex flex-wrap items-center gap-3 p-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-900">{p.clientName} · {money(p.amount)} <span className="font-normal text-slate-500">({p.method === "MOMO" ? `MoMo ${p.reference || ""}` : "Cash"})</span></div>
                  <div className="font-mono text-[11px] text-slate-500">{p.receiptNumber} · {p.loanNumber} · {p.office}</div>
                  <div className="text-[11px] text-slate-600">
                    Issued by <b>{p.officerName}</b> on {when(p.issuedAt)} · synced {when(p.syncedAt)}{p.hoursToSync !== null ? ` (${p.hoursToSync < 1 ? "< 1 h" : `${p.hoursToSync} h`} later)` : ""}{p.deviceId ? ` · device ${p.deviceId}` : ""}
                    {p.gps && <> · <a href={`https://www.google.com/maps/search/?api=1&query=${p.gps}`} target="_blank" rel="noreferrer" className="text-blue-700"><MapPin className="inline h-3 w-3" /> where issued</a></>}
                    {!p.hasSignature && <span className="ml-1 text-red-700">· no signature</span>}
                  </div>
                  {p.reviewStatus !== "PENDING_REVIEW" && <div className="text-[11px] text-slate-500">{p.reviewStatus === "VERIFIED" ? "Verified" : "Rejected"} by {p.reviewedBy} · {when(p.reviewedAt)}{p.reviewNote ? ` — ${p.reviewNote}` : ""}</div>}
                </div>
                {p.reviewStatus === "PENDING_REVIEW" ? (
                  <>
                    <button disabled={busy === p.offlineId} onClick={() => review(p, "VERIFY")} className="inline-flex items-center gap-1 rounded bg-emerald-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50"><CheckCircle2 className="h-3.5 w-3.5" /> Verify</button>
                    <button disabled={busy === p.offlineId} onClick={() => review(p, "REJECT")} className="inline-flex items-center gap-1 rounded border border-red-200 px-3 py-1.5 font-semibold text-red-700 disabled:opacity-50"><XCircle className="h-3.5 w-3.5" /> Reject</button>
                  </>
                ) : (
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.reviewStatus === "VERIFIED" ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-800"}`}>{p.reviewStatus === "VERIFIED" ? "Verified" : "Rejected"}</span>
                )}
              </div>
            ))}
          </div>
          {d.unidentified.length > 0 && <p className="text-xs text-amber-800">{d.unidentified.length} offline receipt(s) were for loans that no longer exist — they are in Repayments & Receipts → unidentified payments.</p>}
          <p className="text-[11px] text-slate-500">Offline receipts count towards balances as soon as they sync. Rejecting one reverses it (it stays on record and in the Audit Log).</p>
        </div>
      )}

      {tab === "DOCS" && (
        <div className="divide-y divide-slate-100 rounded-md border border-slate-200 bg-white">
          {d.documents.length === 0 && <div className="p-6 text-center text-xs text-slate-500">No documents captured offline yet.</div>}
          {d.documents.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 p-3 text-xs">
              <FileText className="h-4 w-4 text-slate-400" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-900">{x.title} <span className="font-mono font-normal text-slate-500">{x.documentCode}</span></div>
                <div className="text-[11px] text-slate-600">{x.uploadedByName} · {x.officeName} · {x.description}</div>
                <div className="text-[11px] text-slate-500">Status: <b>{x.status.replace(/_/g, " ").toLowerCase()}</b> · security check: {x.securityScanStatus.replace(/_/g, " ").toLowerCase() || "—"}</div>
              </div>
              {pendingDoc(x.status) ? (
                <>
                  <button disabled={busy === x.id} onClick={() => decideDoc(x, "APPROVE")} className="rounded bg-emerald-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50">Approve</button>
                  <button disabled={busy === x.id} onClick={() => decideDoc(x, "REQUEST_CORRECTION")} className="rounded border border-slate-300 px-3 py-1.5 font-semibold disabled:opacity-50">Request correction</button>
                  <button disabled={busy === x.id} onClick={() => decideDoc(x, "REJECT")} className="rounded border border-red-200 px-3 py-1.5 font-semibold text-red-700 disabled:opacity-50">Reject</button>
                </>
              ) : null}
            </div>
          ))}
          <div className="p-3 text-[11px] text-slate-500">Open a document to view it in the Document Vault. Approvals here go through the same rules as the Authorization Centre (quarantined files can&apos;t be approved).</div>
        </div>
      )}

      {tab === "DEVICES" && (
        <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <thead><tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wide text-slate-500">
              <th className="px-3 py-2">Officer</th><th className="px-3 py-2">Device</th><th className="px-3 py-2">Last online</th><th className="px-3 py-2">Last sync</th><th className="px-3 py-2">Client data from</th><th className="px-3 py-2 text-right">Waiting</th><th className="px-3 py-2"></th>
            </tr></thead>
            <tbody>
              {d.devices.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-500">No devices have checked in yet. Devices appear after they open GRIMS online.</td></tr>}
              {d.devices.map((x) => (
                <tr key={`${x.deviceId}${x.userName}`} className={`border-b border-slate-100 ${x.overdue ? "bg-red-50" : ""}`}>
                  <td className="px-3 py-2"><div className="font-semibold">{x.userName}</div><div className="text-[11px] text-slate-500">{x.officeName}</div></td>
                  <td className="px-3 py-2"><Smartphone className="mr-1 inline h-3.5 w-3.5 text-slate-400" />{x.device} <span className="font-mono text-slate-500">{x.deviceId}</span></td>
                  <td className="px-3 py-2">{when(x.lastSeenAt)}<div className="text-[11px] text-slate-500">{ago(x.hoursSinceSeen)}</div></td>
                  <td className="px-3 py-2">{when(x.lastSyncAt)}</td>
                  <td className="px-3 py-2">{when(x.bundleAt)}</td>
                  <td className="px-3 py-2 text-right">{x.pendingPayments} receipts · {x.pendingDocs} docs{x.failed ? <div className="font-semibold text-red-700">{x.failed} failed</div> : null}</td>
                  <td className="px-3 py-2">{x.overdue ? <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">Overdue</span> : <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">OK</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 text-[11px] text-slate-500">Each device reports in whenever it is online. A device is <b>overdue</b> when it still holds receipts or documents and hasn&apos;t been online for more than {d.overdueHours} hours, or when items failed to sync.</p>
        </div>
      )}
    </div>
  );
}
