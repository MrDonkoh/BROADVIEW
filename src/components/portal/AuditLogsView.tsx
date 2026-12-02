"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ShieldAlert,
  Lock,
  Search,
  ChevronDown,
  ChevronUp,
  Download,
  Trash2,
  AlertTriangle,
  X,
} from "lucide-react";
import { AuditLogRecord, OfficeRecord, SessionUser } from "@/types/database";
import { DocumentAuditReportModal } from "./DocumentAuditReportModal";

/** Extracts a document id from references like "documents/doc-gar-123". */
function getDocumentIdFromReference(ref: string): string | null {
  const m = /^documents\/([^/]+)$/.exec(ref || "");
  if (!m) return null;
  const id = m[1]!;
  if (["create", "UNKNOWN"].includes(id)) return null;
  return id;
}

interface AuditLogsViewProps {
  user: SessionUser;
  auditLogs: AuditLogRecord[];
  offices: OfficeRecord[];
}

export function AuditLogsView({
  user,
  auditLogs,
  offices,
}: AuditLogsViewProps) {
  const [actionFilter, setActionFilter] = useState("ALL");
  const [officeFilter, setOfficeFilter] = useState("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [reportDocId, setReportDocId] = useState<string | null>(null);

  // Clearing audit logs is allowed for one authorised person only; the server decides.
  const [canClear, setCanClear] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearScope, setClearScope] = useState<"all" | "before">("all");
  const [clearBefore, setClearBefore] = useState("");
  const [clearReason, setClearReason] = useState("");
  const [clearConfirm, setClearConfirm] = useState("");
  const [clearing, setClearing] = useState(false);
  const [clearMsg, setClearMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/audit/clear", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (live) setCanClear(!!d.canClear); })
      .catch(() => {});
    return () => { live = false; };
  }, []);

  const submitClear = async () => {
    setClearing(true);
    setClearMsg(null);
    try {
      const res = await fetch("/api/audit/clear", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirm: clearConfirm,
          reason: clearReason || undefined,
          before: clearScope === "before" && clearBefore ? clearBefore : null,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.ok) throw new Error(d.message || "The logs could not be cleared.");
      setClearMsg({ tone: "ok", text: `Cleared ${d.removed} ${d.removed === 1 ? "entry" : "entries"}; ${d.kept} kept. Refresh to see the updated list.` });
      setClearOpen(false);
      setClearConfirm("");
      setClearReason("");
    } catch (e) {
      setClearMsg({ tone: "err", text: e instanceof Error ? e.message : "The logs could not be cleared." });
    } finally {
      setClearing(false);
    }
  };

  // Normalise records defensively: older or externally-written entries may be
  // missing fields (e.g. metadata), which previously crashed the whole page.
  const safeLogs = useMemo(
    () =>
      (Array.isArray(auditLogs) ? auditLogs : [])
        .filter((l): l is AuditLogRecord => Boolean(l && typeof l === "object"))
        .map((l, idx) => ({
          ...l,
          id: l.id || `aud-missing-${idx}`,
          action: (l.action || "UNKNOWN") as AuditLogRecord["action"],
          userName: l.userName || "Unknown user",
          staffId: l.staffId || "UNKNOWN",
          userId: l.userId || "UNKNOWN",
          officeId: l.officeId || "UNKNOWN",
          recordReference: l.recordReference || "—",
          timestamp: l.timestamp || new Date(0).toISOString(),
          metadata: {
            summary: l.metadata?.summary || "",
            before: l.metadata?.before ?? null,
            after: l.metadata?.after ?? null,
            ipAddress: l.metadata?.ipAddress,
            userAgent: l.metadata?.userAgent,
          },
        }))
        .sort(
          (a, b) =>
            new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
        ),
    [auditLogs]
  );

  const uniqueActions = Array.from(
    new Set(safeLogs.map((l) => l.action))
  ).sort();

  const filteredLogs = safeLogs.filter((log) => {
    if (actionFilter !== "ALL" && log.action !== actionFilter) return false;
    if (officeFilter !== "ALL" && log.officeId !== officeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        log.userName.toLowerCase().includes(q) ||
        log.staffId.toLowerCase().includes(q) ||
        log.recordReference.toLowerCase().includes(q) ||
        log.metadata.summary.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const PAGE_SIZE = 50;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const pagedLogs = filteredLogs.slice(0, visibleCount);

  const formatTimestamp = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
  };

  const exportCsv = () => {
    const esc = (v: unknown) => {
      const str = v === null || v === undefined ? "" : String(v);
      return `"${str.replace(/"/g, '""')}"`;
    };
    const header = [
      "Timestamp (UTC)",
      "Action",
      "Actor",
      "Staff ID",
      "Role",
      "Office ID",
      "Office Name",
      "Record Reference",
      "Summary",
    ];
    const rows = filteredLogs.map((l) =>
      [
        l.timestamp,
        l.action,
        l.userName,
        l.staffId,
        l.userRole,
        l.officeId,
        l.officeName,
        l.recordReference,
        l.metadata.summary,
      ]
        .map(esc)
        .join(",")
    );
    const csv = "\uFEFF" + [header.map(esc).join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `GRIMS_Audit_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      {reportDocId && (
        <DocumentAuditReportModal
          documentId={reportDocId}
          onClose={() => setReportDocId(null)}
        />
      )}

      {clearMsg && (
        <div className={`rounded-md border px-4 py-2.5 text-xs ${clearMsg.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-red-200 bg-red-50 text-red-700"}`}>
          {clearMsg.text}
        </div>
      )}

      {clearOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" onClick={() => !clearing && setClearOpen(false)}>
          <div className="w-full max-w-md grims-card-flush p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-red-700">Clear audit logs</div>
                <h3 className="text-base font-bold text-[#0A192F]">This cannot be undone</h3>
              </div>
              <button type="button" onClick={() => setClearOpen(false)} className="rounded p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"><X className="h-4 w-4" /></button>
            </div>
            <div className="mb-3 flex gap-2 rounded border border-red-300 bg-red-50 p-3 text-xs text-red-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Removed entries are gone for good. A single record of this clearance is kept, showing who cleared the logs, when, and how many. Make sure you have exported a CSV first if you need the history.</span>
            </div>
            <div className="space-y-3 text-xs">
              <div className="space-y-1.5">
                <label className="flex items-center gap-2"><input type="radio" checked={clearScope === "all"} onChange={() => setClearScope("all")} /> Clear <b>all</b> {filteredLogs.length ? `(${auditLogs.length} entries)` : ""}</label>
                <label className="flex items-center gap-2"><input type="radio" checked={clearScope === "before"} onChange={() => setClearScope("before")} /> Clear entries <b>older than</b> a date</label>
                {clearScope === "before" && (
                  <input type="date" value={clearBefore} onChange={(e) => setClearBefore(e.target.value)} className="ml-6 rounded border border-slate-300 px-2 py-1.5 text-sm" />
                )}
              </div>
              <div>
                <label className="mb-1 block font-semibold uppercase text-slate-600">Reason (recorded)</label>
                <input value={clearReason} onChange={(e) => setClearReason(e.target.value)} placeholder="e.g. end-of-year archive taken" className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-semibold uppercase text-slate-600">Type CLEAR to confirm</label>
                <input value={clearConfirm} onChange={(e) => setClearConfirm(e.target.value)} className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-sm font-mono" />
              </div>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setClearOpen(false)} className="rounded border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
              <button
                type="button"
                disabled={clearing || clearConfirm.trim().toUpperCase() !== "CLEAR" || (clearScope === "before" && !clearBefore)}
                onClick={submitClear}
                className="rounded bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {clearing ? "Clearing…" : "Clear logs"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header Banner */}
      <div className="grims-card-flush p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
            Immutable Institutional Security Ledger
          </div>
          <h2 className="text-lg font-bold text-[#0A192F] mt-0.5">
            GRIMS System Audit Logs ({filteredLogs.length} Events)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Records successful and failed sign-ins, staff account provisioning,
            suspensions, password resets, document uploads, regional
            authorizations, and permission changes with before/after metadata.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            disabled={filteredLogs.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0A192F] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            Export Report (CSV)
          </button>
          {canClear && (
            <button
              type="button"
              onClick={() => { setClearOpen(true); setClearMsg(null); }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-red-300 bg-white hover:bg-red-50 text-xs font-semibold text-red-700 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear logs
            </button>
          )}
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#0A192F] text-[#C5A059] text-xs font-mono font-semibold border border-[#C5A059]/40">
            <Lock className="w-3.5 h-3.5" />
            Append-Only • Cleared only by the authorised custodian
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="grims-card-flush p-4 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
            Search Actor, Employee ID, Ref or Summary
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Search audit trail..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded"
            />
          </div>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
            Filter by Audit Action
          </label>
          <select
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white font-mono"
          >
            <option value="ALL">All Audit Actions</option>
            {uniqueActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
            Filter by Office ID
          </label>
          <select
            value={officeFilter}
            onChange={(e) => {
              setOfficeFilter(e.target.value);
              setVisibleCount(PAGE_SIZE);
            }}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
          >
            <option value="ALL">All Permitted Offices ({user.officeId})</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.officeName} ({o.id})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Audit Table */}
      <div className="grims-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-3 px-4">Timestamp (UTC)</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Staff ID &amp; Actor</th>
                <th className="py-3 px-4">Office ID</th>
                <th className="py-3 px-4">Record Reference</th>
                <th className="py-3 px-4">Summary</th>
                <th className="py-3 px-4 text-right">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {pagedLogs.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    {safeLogs.length === 0
                      ? "No audit events are visible for your account and office scope yet."
                      : "No audit events match the current filters."}
                  </td>
                </tr>
              )}
              {pagedLogs.map((log) => {
                const isExpanded = expandedLogId === log.id;
                const isSecurityAlert =
                  log.action.includes("FAILED") ||
                  log.action.includes("BLOCKED") ||
                  log.action.includes("UNAUTHORIZED") ||
                  log.action.includes("SUSPENDED");
                return (
                  <React.Fragment key={log.id}>
                    <tr
                      className={`hover:bg-slate-50 ${
                        isSecurityAlert ? "bg-red-50/40" : ""
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                            isSecurityAlert
                              ? "bg-red-100 text-red-900 border border-red-300"
                              : log.action.includes("APPROVED")
                              ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                              : "bg-slate-100 text-[#0A192F] border border-slate-300"
                          }`}
                        >
                          {isSecurityAlert && (
                            <ShieldAlert className="w-3 h-3 text-red-700" />
                          )}
                          {log.action}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {log.userName}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          Staff ID: {log.staffId} • UID: {log.userId}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {log.officeId}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#0A192F] whitespace-nowrap">
                        {log.recordReference}
                      </td>
                      <td className="py-3 px-4 text-slate-700 max-w-md">
                        {log.metadata.summary}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {getDocumentIdFromReference(log.recordReference) && (
                          <button
                            type="button"
                            onClick={() =>
                              setReportDocId(
                                getDocumentIdFromReference(log.recordReference)
                              )
                            }
                            className="mr-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Preview &amp; Report
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLogId(isExpanded ? null : log.id)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-mono text-slate-700 cursor-pointer"
                        >
                          <span>Diff</span>
                          {isExpanded ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr className="bg-slate-900 text-slate-100">
                        <td colSpan={7} className="p-4">
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 font-mono text-[11px]">
                            <div className="bg-slate-950 p-3 rounded border border-slate-800">
                              <div className="text-[#C5A059] font-bold mb-1">
                                BEFORE METADATA:
                              </div>
                              <pre className="overflow-x-auto text-slate-300">
                                {JSON.stringify(
                                  log.metadata.before ?? null,
                                  null,
                                  2
                                )}
                              </pre>
                            </div>
                            <div className="bg-slate-950 p-3 rounded border border-slate-800">
                              <div className="text-emerald-400 font-bold mb-1">
                                AFTER METADATA:
                              </div>
                              <pre className="overflow-x-auto text-slate-300">
                                {JSON.stringify(
                                  log.metadata.after ?? null,
                                  null,
                                  2
                                )}
                              </pre>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {filteredLogs.length > pagedLogs.length && (
          <div className="p-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span>
              Showing {pagedLogs.length} of {filteredLogs.length} events
            </span>
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
              className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 font-semibold cursor-pointer"
            >
              Load more
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
