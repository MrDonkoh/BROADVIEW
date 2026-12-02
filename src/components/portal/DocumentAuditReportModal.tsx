"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  X,
  FileText,
  Download,
  Printer,
  ShieldAlert,
  ShieldCheck,
  History,
  Eye,
  RefreshCw,
} from "lucide-react";
import type {
  AuditLogRecord,
  AuthorizationRecord,
  DocumentRecord,
} from "@/types/database";

interface DocumentAuditReportModalProps {
  documentId: string;
  onClose: () => void;
}

type PreviewState =
  | { kind: "loading" }
  | { kind: "pdf"; url: string }
  | { kind: "image"; url: string }
  | { kind: "html"; html: string; note?: string }
  | { kind: "unavailable"; message: string };

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const PREVIEW_DOC_STYLE = `
  <style>
    body{font-family:Georgia,'Times New Roman',serif;font-size:14px;line-height:1.55;color:#0f172a;background:#fff;margin:0;padding:24px;}
    table{border-collapse:collapse;font-family:Arial,sans-serif;font-size:12px;margin:8px 0 20px;}
    td,th{border:1px solid #cbd5e1;padding:4px 8px;vertical-align:top;}
    h2.sheet{font-family:Arial,sans-serif;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#0A192F;border-bottom:2px solid #C5A059;padding-bottom:4px;margin:16px 0 8px;}
    .slide{border:1px solid #cbd5e1;border-radius:6px;padding:16px;margin-bottom:14px;font-family:Arial,sans-serif;}
    .slide h3{margin:0 0 8px;font-size:12px;color:#C5A059;text-transform:uppercase;}
    img{max-width:100%;height:auto;}
  </style>`;

function getExt(doc: DocumentRecord): string {
  const fromRecord = (doc.fileExtension || "").toLowerCase();
  if (fromRecord) return fromRecord.startsWith(".") ? fromRecord : `.${fromRecord}`;
  const name = doc.fileName || "";
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

function formatBytes(n?: number) {
  if (!n && n !== 0) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function fmt(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

async function fetchFileBytes(docId: string): Promise<ArrayBuffer> {
  const res = await fetch(`/api/documents/${docId}/file?mode=preview`, {
    cache: "no-store",
  });
  if (!res.ok) {
    let message = `Preview unavailable (server returned ${res.status}).`;
    try {
      const j = await res.json();
      if (j?.message) message = j.message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  return res.arrayBuffer();
}

async function buildPreview(doc: DocumentRecord): Promise<PreviewState> {
  if (doc.isQuarantined) {
    return {
      kind: "unavailable",
      message:
        "This file is held in security quarantine. Preview is disabled until it is scanned and released.",
    };
  }
  if (doc.uploadStatus && doc.uploadStatus !== "COMPLETED") {
    return {
      kind: "unavailable",
      message: `The file upload has not completed (status: ${doc.uploadStatus}).`,
    };
  }
  if (!doc.storageFileId) {
    return {
      kind: "unavailable",
      message: "No stored file is attached to this record (metadata-only entry).",
    };
  }

  const ext = getExt(doc);
  const mime = (doc.fileType || "").toLowerCase();

  if (ext === ".pdf" || mime === "application/pdf") {
    const bytes = await fetchFileBytes(doc.id);
    const url = URL.createObjectURL(
      new Blob([bytes], { type: "application/pdf" })
    );
    return { kind: "pdf", url };
  }

  if ([".jpg", ".jpeg", ".png", ".webp"].includes(ext) || mime.startsWith("image/")) {
    const bytes = await fetchFileBytes(doc.id);
    const type =
      ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    return { kind: "image", url };
  }

  if (ext === ".docx") {
    const bytes = await fetchFileBytes(doc.id);
    const mammoth = await import("mammoth");
    const result = await mammoth.convertToHtml({ arrayBuffer: bytes });
    return {
      kind: "html",
      html: result.value || "<p><em>The document has no readable text.</em></p>",
      note: "Word preview — layout is simplified; download for the exact formatting.",
    };
  }

  if (ext === ".xls") {
    return {
      kind: "html",
      html: "<p><em>Preview is not available for old .xls workbooks. Download the file to open it in Excel.</em></p>",
      note: "Old Excel format (.xls).",
    };
  }

  if (ext === ".xlsx") {
    const bytes = await fetchFileBytes(doc.id);
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes);
    const sheets = wb.worksheets;
    const parts = sheets.slice(0, 10).map((ws) => {
      const rows: string[] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const cells: string[] = [];
        for (let c = 1; c <= Math.min(ws.columnCount, 60); c++) cells.push(`<td>${escapeHtml(String(row.getCell(c).text ?? ""))}</td>`);
        if (rows.length < 2000) rows.push(`<tr>${cells.join("")}</tr>`);
      });
      return `<h2 class="sheet">${escapeHtml(ws.name)}</h2><table>${rows.join("")}</table>`;
    });
    return {
      kind: "html",
      html: parts.join("") || "<p><em>The workbook is empty.</em></p>",
      note:
        sheets.length > 10
          ? `Showing the first 10 of ${sheets.length} sheets.`
          : "Spreadsheet preview — values only (no charts or formatting).",
    };
  }

  if (ext === ".pptx") {
    const bytes = await fetchFileBytes(doc.id);
    const { unzipSync, strFromU8 } = await import("fflate");
    const files = unzipSync(new Uint8Array(bytes), {
      filter: (f) => /^ppt\/slides\/slide\d+\.xml$/.test(f.name),
    });
    const slides = Object.keys(files)
      .sort(
        (a, b) =>
          Number(a.match(/(\d+)\.xml$/)?.[1] || 0) -
          Number(b.match(/(\d+)\.xml$/)?.[1] || 0)
      )
      .map((name, idx) => {
        const xml = strFromU8(files[name]!);
        const paragraphs = xml
          .split(/<\/a:p>/)
          .map((p) =>
            Array.from(p.matchAll(/<a:t>([^<]*)<\/a:t>/g))
              .map((m) => m[1])
              .join("")
          )
          .filter((t) => t.trim().length > 0);
        return `<div class="slide"><h3>Slide ${idx + 1}</h3>${
          paragraphs.map((t) => `<p>${t}</p>`).join("") ||
          "<p><em>(no text on this slide)</em></p>"
        }</div>`;
      });
    return {
      kind: "html",
      html: slides.join("") || "<p><em>No slides found.</em></p>",
      note: "PowerPoint preview — slide text only; download to see the full design.",
    };
  }

  return {
    kind: "unavailable",
    message: `In-browser preview is not available for '${ext || mime}' files (older .doc / .ppt formats). Use Download to open it.`,
  };
}

export function DocumentAuditReportModal({
  documentId,
  onClose,
}: DocumentAuditReportModalProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [trail, setTrail] = useState<AuditLogRecord[]>([]);
  const [auths, setAuths] = useState<AuthorizationRecord[]>([]);
  const [preview, setPreview] = useState<PreviewState>({ kind: "loading" });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [readingForm, setReadingForm] = useState(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  /** Reads the loan form and files the key details on this document. */
  const readCaseSummary = useCallback(async () => {
    if (!doc) return;
    setReadingForm(true);
    setSummaryError(null);
    try {
      const res = await fetch(`/api/documents/${doc.id}/case-summary`, { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "The form could not be read.");
      setDoc((d) => (d ? { ...d, caseSummary: data.caseSummary } : d));
    } catch (e) {
      setSummaryError(e instanceof Error ? e.message : "The form could not be read.");
    } finally {
      setReadingForm(false);
    }
  }, [doc]);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/documents/${documentId}/audit`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        throw new Error(data.message || `Could not load report (${res.status}).`);
      }
      setDoc(data.document);
      setTrail(Array.isArray(data.auditTrail) ? data.auditTrail : []);
      setAuths(Array.isArray(data.authorizations) ? data.authorizations : []);
      return data.document as DocumentRecord;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the audit report.");
      return null;
    } finally {
      setLoading(false);
    }
  }, [documentId]);

  // Load report + preview once
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    (async () => {
      const d = await loadReport();
      if (!d || cancelled) return;
      setPreview({ kind: "loading" });
      try {
        const p = await buildPreview(d);
        if (cancelled) {
          if (p.kind === "pdf" || p.kind === "image") URL.revokeObjectURL(p.url);
          return;
        }
        if (p.kind === "pdf" || p.kind === "image") objectUrl = p.url;
        setPreview(p);
      } catch (e) {
        if (!cancelled) {
          setPreview({
            kind: "unavailable",
            message:
              e instanceof Error ? e.message : "The preview could not be generated.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [loadReport]);

  // Close on Escape
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isAlert = (action: string) =>
    /FAILED|BLOCKED|UNAUTHORIZED|QUARANTIN|REJECTED|DELETED/.test(action);

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/70 flex items-start justify-center p-2 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        id="grims-audit-report"
        className="bg-white text-slate-900 rounded-md border border-slate-200 w-full max-w-6xl shadow-2xl my-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3 bg-[#0A192F] text-white rounded-t-md">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
              Document Audit Report
            </div>
            <h3 className="text-base font-bold truncate">
              {doc ? `${doc.documentCode} — ${doc.title}` : "Loading…"}
            </h3>
            {doc && (
              <div className="text-[11px] text-slate-300 mt-0.5">
                {doc.officeName} ({doc.officeId}) • {doc.category} • Generated{" "}
                {new Date().toLocaleString()}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 print:hidden">
            <button
              type="button"
              onClick={() => loadReport()}
              className="p-2 rounded border border-slate-600 hover:bg-slate-800 cursor-pointer"
              title="Refresh audit trail"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-600 hover:bg-slate-800 text-xs font-semibold cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print
            </button>
            {doc?.storageFileId && !doc.isQuarantined && (
              <a
                href={`/api/documents/${doc.id}/file?mode=download`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#C5A059] hover:bg-[#b08d4a] text-[#0A192F] text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5" /> Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded hover:bg-slate-800 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="m-5 p-3 rounded border border-red-300 bg-red-50 text-xs text-red-900">
            {error}
          </div>
        )}

        {doc && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-0">
            {/* Preview */}
            <div className="lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 p-4">
              <div className="flex items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]">
                <Eye className="w-4 h-4" /> Document Preview
                <span className="ml-auto font-mono font-normal normal-case text-slate-500">
                  {doc.fileName}
                </span>
              </div>
              <div className="rounded border border-slate-200 bg-slate-100 h-[60vh] min-h-[360px] overflow-hidden flex items-center justify-center">
                {preview.kind === "loading" && (
                  <div className="text-xs text-slate-500">Generating preview…</div>
                )}
                {preview.kind === "pdf" && (
                  <iframe
                    title="PDF preview"
                    src={preview.url}
                    className="w-full h-full bg-white"
                  />
                )}
                {preview.kind === "image" && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview.url}
                    alt={doc.title}
                    className="max-w-full max-h-full object-contain"
                  />
                )}
                {preview.kind === "html" && (
                  <iframe
                    title="Document preview"
                    sandbox=""
                    srcDoc={`<!doctype html><html><head><meta charset="utf-8">${PREVIEW_DOC_STYLE}</head><body>${preview.html}</body></html>`}
                    className="w-full h-full bg-white"
                  />
                )}
                {preview.kind === "unavailable" && (
                  <div className="text-center px-6">
                    <FileText className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                    <p className="text-xs text-slate-600 max-w-sm">{preview.message}</p>
                  </div>
                )}
              </div>

              {/* What the loan form says, so the case can be read without paging through the scan */}
              <div className="mt-4">
                <div className="flex flex-wrap items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]">
                  <FileText className="w-4 h-4" /> Case Summary
                  {doc.productCode && (
                    <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold normal-case tracking-normal text-slate-700">
                      {doc.productCode}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={readCaseSummary}
                    disabled={readingForm || !doc.storageFileId || doc.isQuarantined}
                    className="ml-auto inline-flex items-center gap-1.5 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold normal-case tracking-normal text-slate-700 hover:bg-slate-50 disabled:opacity-50 print:hidden cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${readingForm ? "animate-spin" : ""}`} />
                    {readingForm ? "Reading the form…" : doc.caseSummary ? "Read again" : "Read the form"}
                  </button>
                </div>

                {summaryError && (
                  <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                    {summaryError}
                  </div>
                )}

                {!doc.caseSummary && !summaryError && (
                  <p className="rounded border border-slate-200 bg-slate-50 px-3 py-3 text-[11px] text-slate-600">
                    {readingForm
                      ? "Reading the form. This takes up to a minute for a long scan."
                      : "No case summary yet. Use “Read the form” to pull the client, loan and guarantor details off this document."}
                  </p>
                )}

                {doc.caseSummary && (
                  <div className="rounded border border-slate-200 overflow-hidden">
                    <dl className="divide-y divide-slate-100 text-xs">
                      {(
                        [
                          ["Client / group", doc.caseSummary.clientName],
                          ["Client type", doc.caseSummary.clientType],
                          ["Loan number", doc.caseSummary.loanNumber],
                          ["Product", doc.caseSummary.productCode],
                          ["Credit officer", doc.caseSummary.creditOfficer],
                          ["Contact person", doc.caseSummary.contactPerson],
                          ["Phone", doc.caseSummary.phone],
                          ["Beneficiaries", doc.caseSummary.beneficiaries],
                          ["Business activity", doc.caseSummary.businessActivity],
                          ["Municipal / district", doc.caseSummary.municipalDistrict],
                          ["Location", doc.caseSummary.location],
                          ["GPS / Ghana Post", doc.caseSummary.gpsAddress],
                          ["Guarantor", doc.caseSummary.guarantor],
                          ["Vehicle / machine no.", doc.caseSummary.assetRegNo],
                          ["Account / cheque no.", doc.caseSummary.accountNo],
                          [
                            "Loan amount",
                            doc.caseSummary.loanAmount === null
                              ? null
                              : `GH₵ ${doc.caseSummary.loanAmount.toLocaleString("en-GH", { minimumFractionDigits: 2 })}`,
                          ],
                          [
                            "Interest",
                            doc.caseSummary.ratePerMonthPercent === null
                              ? null
                              : `${doc.caseSummary.ratePerMonthPercent}% per month`,
                          ],
                          [
                            "Tenure",
                            doc.caseSummary.tenureMonths === null
                              ? null
                              : `${doc.caseSummary.tenureMonths} months`,
                          ],
                          [
                            "Deposit",
                            doc.caseSummary.deposit === null
                              ? null
                              : `GH₵ ${doc.caseSummary.deposit.toLocaleString("en-GH", { minimumFractionDigits: 2 })}`,
                          ],
                          ["Disbursed", doc.caseSummary.disbursementDate],
                          ["First due", doc.caseSummary.firstDueDate],
                        ] as Array<[string, string | number | null]>
                      )
                        .filter(([, v]) => v !== null && v !== undefined && v !== "")
                        .map(([k, v]) => (
                          <div key={k} className="flex gap-3 px-3 py-1.5">
                            <dt className="w-40 shrink-0 font-semibold text-slate-600">{k}</dt>
                            <dd className="min-w-0 break-words text-slate-900">{v}</dd>
                          </div>
                        ))}
                    </dl>
                    <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-[10px] text-slate-500">
                      Read from the form{doc.caseSummary.readByName ? ` for ${doc.caseSummary.readByName}` : ""} on{" "}
                      {new Date(doc.caseSummary.readAt).toLocaleString()}
                      {doc.caseSummary.editedByName
                        ? ` · corrected by ${doc.caseSummary.editedByName}`
                        : ""}
                      . Checked against the form itself, which remains the record.
                      {doc.caseSummary.confidenceNotes
                        ? ` Unclear on the form: ${doc.caseSummary.confidenceNotes}`
                        : ""}
                    </div>
                  </div>
                )}
              </div>
              {(preview.kind === "pdf" || preview.kind === "image") && (
                <a
                  href={preview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-block text-[11px] text-blue-700 hover:underline print:hidden"
                >
                  Open full size in a new tab
                </a>
              )}
              {preview.kind === "html" && preview.note && (
                <p className="mt-1.5 text-[11px] text-slate-500">{preview.note}</p>
              )}
            </div>

            {/* Details */}
            <div className="lg:col-span-2 p-4 space-y-4">
              <div>
                <div className="flex items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]">
                  {doc.isQuarantined ? (
                    <ShieldAlert className="w-4 h-4 text-red-700" />
                  ) : (
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  )}
                  Record &amp; Integrity
                </div>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
                  {[
                    ["Status", doc.status],
                    ["Uploaded by", `${doc.uploadedByName} (${doc.uploadedByEmployeeId})`],
                    ["Uploaded at", fmt((doc as { createdAt?: string }).createdAt)],
                    [
                      "Authorized by",
                      doc.authorizedByName
                        ? `${doc.authorizedByName}${doc.authorizedBySlot ? ` (Authorizer #${doc.authorizedBySlot})` : ""}`
                        : "—",
                    ],
                    ["Authorized at", fmt(doc.authorizedAt)],
                    ["File type", doc.fileType || "—"],
                    ["File size", formatBytes(doc.fileSizeBytes)],
                    ["Security scan", doc.securityScanStatus || "—"],
                    ["Quarantined", doc.isQuarantined ? "Yes" : "No"],
                    ["Client ref.", doc.clientReference || "—"],
                    ["Version", String(doc.versionNumber ?? 1)],
                  ].map(([k, v]) => (
                    <React.Fragment key={k}>
                      <dt className="text-slate-500 font-semibold whitespace-nowrap">{k}</dt>
                      <dd className="text-slate-900 break-words">{v}</dd>
                    </React.Fragment>
                  ))}
                  <dt className="text-slate-500 font-semibold">SHA-256</dt>
                  <dd className="font-mono text-[10px] break-all text-slate-700">
                    {doc.checksumSha256 || "—"}
                  </dd>
                </dl>
                {doc.securityScanSummary && (
                  <p className="mt-2 text-[11px] text-slate-600 italic">
                    {doc.securityScanSummary}
                  </p>
                )}
              </div>

              {auths.length > 0 && (
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-[#0A192F] mb-1.5">
                    Authorization Decisions ({auths.length})
                  </div>
                  <ul className="space-y-1.5">
                    {auths.map((a) => (
                      <li key={a.id} className="text-[11px] border border-slate-200 rounded p-2">
                        <div className="flex justify-between gap-2">
                          <strong>{a.decision}</strong>
                          <span className="text-slate-500">{fmt(a.timestamp)}</span>
                        </div>
                        <div className="text-slate-600">
                          {a.authorizerName}
                          {a.authorizerSlot ? ` (#${a.authorizerSlot})` : ""} •{" "}
                          {a.previousStatus} → {a.newStatus}
                        </div>
                        {a.remarks && (
                          <div className="italic text-slate-500">&ldquo;{a.remarks}&rdquo;</div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Audit trail */}
        {doc && (
          <div className="border-t border-slate-200 p-4">
            <div className="flex items-center gap-2 mb-2 text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              <History className="w-4 h-4" /> Audit Trail ({trail.length} events)
            </div>
            {trail.length === 0 ? (
              <p className="text-xs text-slate-500">
                No audit events recorded for this document yet.
              </p>
            ) : (
              <ol className="relative border-l-2 border-slate-200 ml-2 space-y-3">
                {trail.map((log) => (
                  <li key={log.id} className="ml-4">
                    <span
                      className={`absolute -left-[7px] mt-1 w-3 h-3 rounded-full border-2 border-white ${
                        isAlert(log.action) ? "bg-red-600" : "bg-[#C5A059]"
                      }`}
                    />
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono font-bold text-[10px] border ${
                          isAlert(log.action)
                            ? "bg-red-50 text-red-900 border-red-300"
                            : "bg-slate-100 text-[#0A192F] border-slate-300"
                        }`}
                      >
                        {log.action}
                      </span>
                      <span className="font-semibold">{log.userName}</span>
                      <span className="font-mono text-slate-500">
                        {log.staffId} • {log.userRole}
                      </span>
                      <span className="text-slate-500 ml-auto">{fmt(log.timestamp)}</span>
                    </div>
                    <p className="text-xs text-slate-700 mt-0.5">
                      {log.metadata?.summary || ""}
                    </p>
                    {(log.metadata?.before || log.metadata?.after) && (
                      <button
                        type="button"
                        onClick={() => setExpanded(expanded === log.id ? null : log.id)}
                        className="text-[11px] text-blue-700 hover:underline cursor-pointer print:hidden"
                      >
                        {expanded === log.id ? "Hide details" : "Show details"}
                      </button>
                    )}
                    {expanded === log.id && (
                      <pre className="mt-1 p-2 rounded bg-slate-900 text-slate-200 text-[10px] overflow-x-auto">
                        {JSON.stringify(
                          { before: log.metadata?.before ?? null, after: log.metadata?.after ?? null },
                          null,
                          2
                        )}
                      </pre>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
