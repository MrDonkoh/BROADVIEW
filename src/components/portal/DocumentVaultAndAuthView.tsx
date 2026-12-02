"use client";

import React, { useState } from "react";
import {
  FileUp,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Edit3,
  Trash2,
  ShieldCheck,
  Lock,
  FileText,
  X,
  MoreHorizontal,
  Download,
  FileSearch,
  ShieldAlert,
  MessageSquareWarning,
} from "lucide-react";
import {
  AuthorizationDecisionType,
  AuthorizationRecord,
  DocumentCategory,
  DocumentRecord,
  OfficeRecord,
  SessionUser,
  UserRecord,
} from "@/types/database";
import {
  DOCUMENT_CATEGORY_DESCRIPTORS,
  isPendingReviewStatus,
  VALID_DOCUMENT_CATEGORIES,
} from "@/lib/server/rbac";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import { DocumentAuditReportModal } from "./DocumentAuditReportModal";
import { LoanFormModal } from "./FieldOperationsView";
import {
  buildFinalFileName,
  FILE_INPUT_ACCEPT,
  getExtension,
  prepareFileForUpload,
  stripExtension,
  type PreparedUpload,
} from "@/lib/client/prepare-upload-file";

function isQuarantinedDoc(d: DocumentRecord): boolean {
  return Boolean(d.isQuarantined || d.quarantineState?.isQuarantined);
}

/** Mirrors the server rule: only CLEAN or dev structural-pass files can be approved. */
function isBlockedFromApproval(d: DocumentRecord): boolean {
  if (isQuarantinedDoc(d)) return true;
  if (d.securityScanStatus === "QUARANTINE_PURGED") return false; // file already removed
  return Boolean(
    d.securityScanStatus &&
      d.securityScanStatus !== "CLEAN" &&
      d.securityScanStatus !== "UNSCANNED_STRUCTURAL_PASS"
  );
}

interface DocumentVaultProps {
  mode: "DOCUMENT_VAULT" | "AUTHORIZATION_CENTRE";
  user: SessionUser;
  documents: DocumentRecord[];
  authorizations: AuthorizationRecord[];
  offices: OfficeRecord[];
  regionalAuthorizers: UserRecord[];
  onRefresh: () => Promise<void>;
}

const DOCUMENT_CATEGORIES: { id: DocumentCategory; label: string }[] =
  VALID_DOCUMENT_CATEGORIES.map((id) => ({
    id,
    label: DOCUMENT_CATEGORY_DESCRIPTORS[id].label,
  }));

export function DocumentVaultAndAuthView({
  mode,
  user,
  documents,
  authorizations,
  offices,
  regionalAuthorizers,
  onRefresh,
}: DocumentVaultProps) {
  const isSysAdmin = user.role === "SYSTEM_ADMIN";
  const isRegionalAuthorizer =
    user.role === "REGIONAL_AUTHORIZER" &&
    user.isRegionalAuthorizer &&
    (user.authorizerSlot === 1 ||
      user.authorizerSlot === 2 ||
      user.authorizerSlot === 3);
  const canAuthorizeOrMutate = isSysAdmin || isRegionalAuthorizer;

  const [statusFilter, setStatusFilter] = useState<string>(
    mode === "AUTHORIZATION_CENTRE" ? "PENDING" : "ALL"
  );
  const [showSoftDeleted, setShowSoftDeleted] = useState(false);

  // Upload Document Modal State
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preparedUpload, setPreparedUpload] = useState<PreparedUpload | null>(
    null
  );
  const [preparingFile, setPreparingFile] = useState(false);
  const [auditReportDocId, setAuditReportDocId] = useState<string | null>(null);
  const [ledgerDocId, setLedgerDocId] = useState<string | null>(null);
  const [ledgerFlash, setLedgerFlash] = useState<string | null>(null);
  const canAddToLedger =
    user.status === "ACTIVE" &&
    ["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "DISTRICT_ADMIN", "ACCOUNTS_OFFICER", "DISTRICT_OFFICER", "FIELD_OFFICER"].includes(user.role);
  const [rowMenu, setRowMenu] = useState<{
    docId: string;
    right: number;
    top: number;
    bottom: number;
    openUp: boolean;
  } | null>(null);

  React.useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [rowMenu]);
  const [fileError, setFileError] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPreparedUpload(null);
    setFileError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    setUploadFileName(stripExtension(file.name));
    setPreparingFile(true);
    try {
      const prepared = await prepareFileForUpload(file, file.name);
      setPreparedUpload(prepared);
    } catch (err) {
      setSelectedFile(null);
      setFileError(
        err instanceof Error ? err.message : "This file could not be prepared."
      );
      e.target.value = "";
    } finally {
      setPreparingFile(false);
    }
  };

  const [uploadTitle, setUploadTitle] = useState("");
  const [uploadCategory, setUploadCategory] =
    useState<DocumentCategory>("KYC_DOSSIER");
  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadFileName, setUploadFileName] = useState("");
  const [uploadOfficeId, setUploadOfficeId] = useState(user.officeId);
  const [uploadClientRef, setUploadClientRef] = useState("");
  const [uploadProduct, setUploadProduct] = useState("");
  const [uploading, setUploading] = useState(false);

  // Authorization / Edit Decision Modal State
  const [selectedDocForAction, setSelectedDocForAction] =
    useState<DocumentRecord | null>(null);
  const [actionDecision, setActionDecision] = useState<
    AuthorizationDecisionType | "HARD_DELETE"
  >("APPROVE");
  const [actionRemarks, setActionRemarks] = useState("");
  const [overrideRetention, setOverrideRetention] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategory, setEditCategory] =
    useState<DocumentCategory>("KYC_DOSSIER");
  const [processingAction, setProcessingAction] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // ---- Quarantine management (System Administrator) ----
  const quarantineCount = documents.filter(
    (d) => d.status !== "SOFT_DELETED" && (isQuarantinedDoc(d) || isBlockedFromApproval(d))
  ).length;
  const [scannerStatus, setScannerStatus] = useState<{
    enabled: boolean;
    connected: boolean;
    version: string | null;
  } | null>(null);
  const [quarantineAction, setQuarantineAction] = useState<{
    doc: DocumentRecord;
    operation: "RESCAN_AND_RELEASE" | "PURGE_QUARANTINED";
  } | null>(null);
  const [quarantineRemarks, setQuarantineRemarks] = useState("");
  const [quarantineBusy, setQuarantineBusy] = useState(false);
  const [quarantineError, setQuarantineError] = useState<string | null>(null);

  const refreshScannerStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/security/scanner", { cache: "no-store" });
      const data = await res.json();
      if (data?.ok) setScannerStatus(data);
    } catch {
      setScannerStatus(null);
    }
  }, []);

  React.useEffect(() => {
    if (statusFilter === "QUARANTINE") refreshScannerStatus();
  }, [statusFilter, refreshScannerStatus]);

  const submitQuarantineAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quarantineAction) return;
    setQuarantineBusy(true);
    setQuarantineError(null);
    try {
      const res = await fetch(
        `/api/documents/${quarantineAction.doc.id}/quarantine`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            operation: quarantineAction.operation,
            remarks: quarantineRemarks,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setQuarantineError(
          data.message || `Request failed (server returned ${res.status}).`
        );
        return;
      }
      const code = quarantineAction.doc.documentCode;
      const op = quarantineAction.operation;
      setQuarantineAction(null);
      setQuarantineRemarks("");
      await onRefresh();
      setFeedback({
        type: "success",
        message:
          op === "RESCAN_AND_RELEASE"
            ? `${code} passed the antivirus scan and was released from quarantine. It can now be approved.`
            : `${code}: the quarantined file was permanently purged and the record marked REJECTED.`,
      });
    } catch {
      setQuarantineError("Network error while contacting the server.");
    } finally {
      setQuarantineBusy(false);
    }
  };

  const visibleDocs = documents.filter((d) => {
    if (!showSoftDeleted && d.status === "SOFT_DELETED") return false;
    if (statusFilter === "QUARANTINE") {
      return isQuarantinedDoc(d) || isBlockedFromApproval(d);
    }
    if (statusFilter !== "ALL") {
      if (statusFilter === "PENDING" || statusFilter === "PENDING_REVIEW") {
        if (!isPendingReviewStatus(d.status)) return false;
      } else if (d.status !== statusFilter) {
        return false;
      }
    }
    return true;
  });

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || !preparedUpload) {
      setFeedback({
        type: "error",
        message: preparingFile
          ? "Please wait — the file is still being prepared."
          : "Please attach a file before submitting.",
      });
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      // Always keep the REAL extension of the attached file, whatever name was typed.
      const finalFileName = buildFinalFileName(
        uploadFileName,
        selectedFile.name,
        getExtension(preparedUpload.fileName)
      );
      const res = await fetch("/api/documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: uploadTitle,
          category: uploadCategory,
          description: uploadDescription,
          fileName: finalFileName,
          officeId: canAuthorizeOrMutate ? uploadOfficeId : user.officeId,
          clientReference: uploadClientRef || null,
          productCode: uploadProduct || null,
          fileContentBase64: preparedUpload.base64,
          fileType: preparedUpload.mimeType,
          fileSizeBytes: preparedUpload.sizeBytes,
        }),
      });
      let data: { ok?: boolean; message?: string; document?: DocumentRecord } =
        {};
      try {
        data = await res.json();
      } catch {
        data = {
          ok: false,
          message:
            res.status === 413
              ? "The file is too large for the server to accept."
              : `Upload failed (server returned ${res.status}).`,
        };
      }
      if (res.ok && data.ok && !data.document) {
        data.ok = false;
        data.message = "Upload response was incomplete. Please refresh and check the vault.";
      }
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Failed to upload document.",
        });
        setUploading(false);
        return;
      }
      setShowUploadModal(false);
      setUploadTitle("");
      setUploadDescription("");
      setUploadFileName("");
      setUploadClientRef("");
      setSelectedFile(null);
      setPreparedUpload(null);
      setFileError(null);
      await onRefresh();
      const uploadedDoc = data.document!;
      const wasQuarantined = Boolean(
        (data as { quarantined?: boolean }).quarantined
      );
      setFeedback({
        type: wasQuarantined ? "error" : "success",
        message: wasQuarantined
          ? `Document ${uploadedDoc.documentCode} ('${uploadedDoc.title}') was received but is held in security quarantine pending a virus scan. An administrator can release it.`
          : `Uploaded document ${uploadedDoc.documentCode} ('${uploadedDoc.title}') for ${uploadedDoc.officeName}. Audit log recorded.`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while uploading document.",
      });
    } finally {
      setUploading(false);
    }
  };

  const openActionModal = (
    doc: DocumentRecord,
    decision: AuthorizationDecisionType | "HARD_DELETE"
  ) => {
    setSelectedDocForAction(doc);
    setActionDecision(decision);
    setActionRemarks("");
    setOverrideRetention(false);
    setEditTitle(doc.title);
    setEditDescription(doc.description);
    setEditCategory(doc.category);
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDocForAction) return;
    setProcessingAction(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/documents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          documentId: selectedDocForAction.id,
          decision: actionDecision,
          remarks: actionRemarks,
          updatedTitle:
            actionDecision === "EDIT_RECORD" ? editTitle : undefined,
          updatedDescription:
            actionDecision === "EDIT_RECORD" ? editDescription : undefined,
          updatedCategory:
            actionDecision === "EDIT_RECORD" ? editCategory : undefined,
          overrideRetention:
            actionDecision === "HARD_DELETE" ? overrideRetention : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Authorization action rejected.",
        });
        setProcessingAction(false);
        return;
      }

      const code = selectedDocForAction.documentCode;
      setSelectedDocForAction(null);
      await onRefresh();
      setFeedback({
        type: "success",
        message: `Executed ${actionDecision} on document ${code}. Recorded in Authorization Register and Audit Logs.`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while executing document decision.",
      });
    } finally {
      setProcessingAction(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="grims-card-flush p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
            {mode === "AUTHORIZATION_CENTRE"
              ? "Regional Multi-Office Authorization Governance"
              : "Protected Office Document Repository"}
          </div>
          <h2 className="text-lg font-bold text-[#0A192F] mt-0.5">
            {mode === "AUTHORIZATION_CENTRE"
              ? "Regional Authorization Centre"
              : "GRIMS Document Vault"}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {canAuthorizeOrMutate
              ? `Signed in with Regional Authority (${
                  isRegionalAuthorizer
                    ? `Regional Authorizer Seat #${user.authorizerSlot} — ${user.fullName}`
                    : `System Administrator — ${user.fullName}`
                }). You may approve, edit, reject, request corrections, and soft-delete documents across all District Offices.`
              : `Signed in as ${user.role} for ${user.officeName} (${user.officeId}). You may upload documents and view permitted records for your office, but cannot edit or delete protected documents.`}
          </p>
        </div>

        {user.role === "READ_ONLY_STAFF" ? (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-100 border border-slate-300 text-xs text-slate-700">
            <Lock className="w-3.5 h-3.5 text-[#0A192F]" />
            <span>Read-Only Role • Document Uploads Disabled</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setUploadOfficeId(user.officeId);
              setFeedback(null);
              setSelectedFile(null);
              setPreparedUpload(null);
              setFileError(null);
              setShowUploadModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <FileUp className="w-4 h-4 text-[#C5A059]" />
            Upload Office Document
          </button>
        )}
      </div>

      {/* Three Designated Regional Authorizers Bar (in Authorization Centre mode) */}
      {mode === "AUTHORIZATION_CENTRE" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {regionalAuthorizers.map((ra) => {
            const isCurrentUser = ra.uid === user.uid;
            return (
              <div
                key={ra.uid}
                className={`rounded-md border p-4 ${
                  isCurrentUser
                    ? "bg-[#0A192F] text-white border-[#C5A059]"
                    : "bg-white text-slate-900 border-slate-200"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="px-2 py-0.5 rounded bg-[#C5A059] text-[#0A192F] font-mono text-[10px] font-bold">
                    REGIONAL AUTHORIZER #{ra.authorizerSlot}
                  </span>
                  {isCurrentUser && (
                    <span className="text-[10px] font-mono text-emerald-300 font-semibold">
                      ● ACTIVE SESSION
                    </span>
                  )}
                </div>
                <div className="font-bold text-sm">{ra.fullName}</div>
                <div
                  className={`text-xs mt-0.5 ${
                    isCurrentUser ? "text-slate-300" : "text-slate-600"
                  }`}
                >
                  {ra.authorizerTitle || ra.position}
                </div>
                <div
                  className={`text-[11px] font-mono mt-2 ${
                    isCurrentUser ? "text-[#C5A059]" : "text-slate-500"
                  }`}
                >
                  Employee ID: {ra.employeeId} • Username: {ra.username}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-md p-4 text-xs border flex items-center gap-2.5 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-300 text-emerald-900"
              : "bg-red-50 border-red-300 text-red-900"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filter Controls */}
      <div className="grims-card-flush p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              "ALL",
              "PENDING",
              "APPROVED",
              "CORRECTION_REQUESTED",
              "REJECTED",
            ] as const
          ).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors ${
                statusFilter === st
                  ? "bg-[#0A192F] text-[#C5A059]"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {st.replace("_", " ")}
            </button>
          ))}
          {canAuthorizeOrMutate && (
            <button
              type="button"
              onClick={() => setStatusFilter("QUARANTINE")}
              className={`px-3 py-1.5 rounded text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                statusFilter === "QUARANTINE"
                  ? "bg-red-700 text-white"
                  : "bg-red-50 text-red-800 border border-red-200 hover:bg-red-100"
              }`}
            >
              QUARANTINE
              <span className="px-1.5 rounded bg-white/90 text-red-800 text-[10px] font-bold">
                {quarantineCount}
              </span>
            </button>
          )}
        </div>

        {canAuthorizeOrMutate && (
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={showSoftDeleted}
              onChange={(e) => setShowSoftDeleted(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Show Soft-Deleted Documents</span>
          </label>
        )}
      </div>

      {statusFilter === "QUARANTINE" && (
        <div
          className={`rounded-md border p-4 text-xs flex flex-wrap items-start justify-between gap-3 ${
            scannerStatus?.connected
              ? "bg-emerald-50 border-emerald-300 text-emerald-900"
              : "bg-amber-50 border-amber-300 text-amber-900"
          }`}
        >
          <div className="space-y-1 max-w-3xl">
            <div className="font-bold uppercase tracking-wider">
              {scannerStatus?.connected
                ? `Antivirus scanner connected — ${scannerStatus.version}`
                : scannerStatus?.enabled
                ? "Antivirus scanner enabled but NOT reachable"
                : "Antivirus scanner not configured"}
            </div>
            <p>
              Documents here are held in security quarantine (or have not been
              verified) and cannot be approved. A System Administrator can{" "}
              <strong>Rescan &amp; Release</strong> a file — it is released only if
              ClamAV returns a CLEAN result — or <strong>Purge</strong> it
              (the file is deleted and the record marked REJECTED). Every
              action is written to the audit log.
            </p>
            {!scannerStatus?.connected && (
              <p>
                Start ClamAV on this computer (<code>clamd</code>) and set{" "}
                <code>GRIMS_CLAMAV_ENABLED=&quot;true&quot;</code> in{" "}
                <code>.env.local</code>, then restart the app.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={refreshScannerStatus}
            className="px-3 py-1.5 rounded border border-current text-[11px] font-semibold cursor-pointer"
          >
            Check scanner
          </button>
        </div>
      )}

      {/* Documents Table */}
      <div className="grims-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-3 px-4">Doc Code</th>
                <th className="py-3 px-4">Document Title &amp; Category</th>
                <th className="py-3 px-4">Office</th>
                <th className="py-3 px-4">Uploaded By</th>
                <th className="py-3 px-4">Authorization Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleDocs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 text-center text-slate-500 text-xs"
                  >
                    No documents match the selected status filter in your
                    permitted office scope.
                  </td>
                </tr>
              ) : (
                visibleDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4 font-mono font-bold text-[#0A192F] whitespace-nowrap">
                      {doc.documentCode}
                    </td>
                    <td className="py-3.5 px-4 max-w-md">
                      <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#0A192F] shrink-0" />
                        <button
                          type="button"
                          onClick={() => setAuditReportDocId(doc.id)}
                          className="text-left hover:underline cursor-pointer"
                          title="Open document preview and audit report"
                        >
                          {doc.title}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed line-clamp-2">
                        {doc.description}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[10px] font-mono text-slate-500">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200">
                          {doc.category}
                        </span>
                        <span className="break-all">{doc.fileName}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-800">
                        {doc.officeName}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {doc.officeId}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-800">
                        {doc.uploadedByName}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {doc.uploadedByEmployeeId} •{" "}
                        {new Date(doc.createdAt).toLocaleDateString()}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            doc.status === "APPROVED"
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : isPendingReviewStatus(doc.status)
                              ? "bg-amber-50 text-amber-900 border border-amber-300"
                              : doc.status === "CORRECTION_REQUESTED"
                              ? "bg-blue-50 text-blue-900 border border-blue-200"
                              : "bg-red-50 text-red-800 border border-red-200"
                          }`}
                        >
                          {doc.status}
                        </span>
                        {isBlockedFromApproval(doc) && (
                          <div>
                            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-red-700 text-white">
                              {isQuarantinedDoc(doc) ? "Quarantined" : "Not verified"}
                            </span>
                            <div className="text-[10px] font-mono text-red-700 mt-0.5">
                              {doc.securityScanStatus}
                            </div>
                          </div>
                        )}
                        {doc.authorizedByName && (
                          <div className="text-[11px] text-slate-600">
                            By:{" "}
                            <strong>
                              {doc.authorizedByName}
                              {doc.authorizedBySlot
                                ? ` (Authorizer #${doc.authorizedBySlot})`
                                : ""}
                            </strong>
                          </div>
                        )}
                        {doc.authorizationNotes && (
                          <div className="text-[11px] italic text-slate-500 max-w-xs">
                            &ldquo;{doc.authorizationNotes}&rdquo;
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 w-px whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setAuditReportDocId(doc.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-semibold cursor-pointer"
                          title="Preview the document and see its full audit trail"
                        >
                          <FileSearch className="w-3.5 h-3.5" />
                          Audit Report
                        </button>

                        {canAuthorizeOrMutate &&
                          isSysAdmin &&
                          isQuarantinedDoc(doc) && (
                            <button
                              type="button"
                              onClick={() => {
                                setQuarantineError(null);
                                setQuarantineRemarks("");
                                setQuarantineAction({ doc, operation: "RESCAN_AND_RELEASE" });
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                            >
                              <ShieldAlert className="w-3.5 h-3.5" />
                              Rescan
                            </button>
                          )}

                        {canAuthorizeOrMutate &&
                          !isQuarantinedDoc(doc) &&
                          doc.status !== "APPROVED" &&
                          doc.status !== "SOFT_DELETED" && (
                            <button
                              type="button"
                              disabled={isBlockedFromApproval(doc)}
                              title={
                                isBlockedFromApproval(doc)
                                  ? "This file has not passed the security scan yet"
                                  : "Approve this document"
                              }
                              onClick={() => openActionModal(doc, "APPROVE")}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Approve
                            </button>
                          )}

                        {!canAuthorizeOrMutate && (
                          <span
                            className="inline-flex items-center p-1.5 rounded border border-slate-200 text-slate-500"
                            title="Protected record — read-only for your role"
                          >
                            <Lock className="w-3.5 h-3.5" />
                          </span>
                        )}

                        <button
                          type="button"
                          aria-label="More actions"
                          title="More actions"
                          onClick={(e) => {
                            const rect = (
                              e.currentTarget as HTMLElement
                            ).getBoundingClientRect();
                            setRowMenu(
                              rowMenu?.docId === doc.id
                                ? null
                                : {
                                    docId: doc.id,
                                    right: window.innerWidth - rect.right,
                                    top: rect.bottom + 4,
                                    bottom: window.innerHeight - rect.top + 4,
                                    openUp: rect.bottom > window.innerHeight - 280,
                                  }
                            );
                          }}
                          className={`p-1.5 rounded border cursor-pointer ${
                            rowMenu?.docId === doc.id
                              ? "border-[#0A192F] bg-slate-100"
                              : "border-slate-300 hover:bg-slate-100"
                          } text-slate-700`}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Regional Authorizations Ledger */}
      <div className="grims-card overflow-hidden">
        <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0A192F]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              Regional Authorization Decision Ledger
            </h3>
          </div>
          <span className="text-[11px] font-mono text-slate-500">
            {authorizations.length} Recorded Decisions
          </span>
        </div>
        <div className="divide-y divide-slate-200 max-h-[260px] overflow-y-auto">
          {authorizations.map((authz) => (
            <div
              key={authz.id}
              className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-50"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-[#0A192F]">
                    {authz.documentCode}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#0A192F] text-[#C5A059] font-mono text-[10px] font-bold">
                    {authz.decision}
                  </span>
                  <span className="font-semibold text-slate-800">
                    {authz.documentTitle}
                  </span>
                </div>
                <p className="text-slate-600">
                  Remarks: &ldquo;{authz.remarks}&rdquo;
                </p>
              </div>
              <div className="text-right font-mono text-[11px] text-slate-500">
                <div className="font-semibold text-[#0A192F]">
                  {authz.authorizerName}{" "}
                  {authz.authorizerSlot
                    ? `(Authorizer #${authz.authorizerSlot})`
                    : ""}
                </div>
                <div>
                  {authz.officeName} •{" "}
                  {new Date(authz.timestamp).toLocaleString()}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {rowMenu &&
        (() => {
          const doc = documents.find((d) => d.id === rowMenu.docId);
          if (!doc) return null;
          const hasFile =
            doc.uploadStatus === "COMPLETED" &&
            Boolean(doc.storageFileId) &&
            !isQuarantinedDoc(doc);
          const item =
            "w-full flex items-center gap-2 px-3 py-2 text-left text-xs cursor-pointer hover:bg-slate-100";
          const run = (fn: () => void) => () => {
            setRowMenu(null);
            fn();
          };
          return (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setRowMenu(null)}
              />
              <div
                role="menu"
                className="fixed z-50 w-56 grims-card-flush text-slate-800 shadow-xl py-1"
                style={
                  rowMenu.openUp
                    ? { right: rowMenu.right, bottom: rowMenu.bottom }
                    : { right: rowMenu.right, top: rowMenu.top }
                }
              >
                <div className="px-3 py-1.5 text-[10px] font-mono font-bold text-slate-500 border-b border-slate-100">
                  {doc.documentCode}
                </div>
                {hasFile && canAddToLedger && (
                  <button
                    type="button"
                    className={`${item} text-blue-800 font-semibold`}
                    onClick={run(() => setLedgerDocId(doc.id))}
                  >
                    <FileSearch className="w-3.5 h-3.5" /> Read loan form into ledger
                  </button>
                )}
                {hasFile ? (
                  <a
                    href={`/api/documents/${doc.id}/file?mode=download`}
                    onClick={() => setRowMenu(null)}
                    className={item}
                  >
                    <Download className="w-3.5 h-3.5" /> Download file
                  </a>
                ) : (
                  <div className={`${item} text-slate-400 cursor-not-allowed hover:bg-transparent`}>
                    <Download className="w-3.5 h-3.5" /> Download unavailable
                  </div>
                )}
                {canAuthorizeOrMutate && (
                  <>
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      className={item}
                      onClick={run(() => openActionModal(doc, "REQUEST_CORRECTION"))}
                    >
                      <MessageSquareWarning className="w-3.5 h-3.5 text-amber-600" />
                      Request correction
                    </button>
                    <button
                      type="button"
                      className={item}
                      onClick={run(() => openActionModal(doc, "REJECT"))}
                    >
                      <XCircle className="w-3.5 h-3.5 text-red-700" />
                      Reject
                    </button>
                    <button
                      type="button"
                      className={item}
                      onClick={run(() => openActionModal(doc, "EDIT_RECORD"))}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit details
                    </button>
                    {isSysAdmin && isQuarantinedDoc(doc) && (
                      <>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          className={item}
                          onClick={run(() => {
                            setQuarantineError(null);
                            setQuarantineRemarks("");
                            setQuarantineAction({ doc, operation: "RESCAN_AND_RELEASE" });
                          })}
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                          Rescan &amp; release
                        </button>
                        <button
                          type="button"
                          className={`${item} text-red-800`}
                          onClick={run(() => {
                            setQuarantineError(null);
                            setQuarantineRemarks("");
                            setQuarantineAction({ doc, operation: "PURGE_QUARANTINED" });
                          })}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Purge quarantined file
                        </button>
                      </>
                    )}
                    {doc.status !== "SOFT_DELETED" && (
                      <>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          className={`${item} text-red-700`}
                          onClick={run(() => openActionModal(doc, "SOFT_DELETE"))}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Soft-delete
                        </button>
                      </>
                    )}
                    {isSysAdmin && (
                      <>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          className={`${item} font-semibold text-red-800`}
                          onClick={run(() => openActionModal(doc, "HARD_DELETE"))}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete permanently
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </>
          );
        })()}

      {quarantineAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={submitQuarantineAction}
            className="grims-card-flush max-w-md w-full p-6 shadow-xl space-y-4"
          >
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-widest text-red-700">
                Quarantine Management — System Administrator
              </div>
              <h3 className="text-base font-bold text-[#0A192F]">
                {quarantineAction.operation === "RESCAN_AND_RELEASE"
                  ? "Rescan & Release"
                  : "Permanently Purge File"}{" "}
                — {quarantineAction.doc.documentCode}
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                {quarantineAction.operation === "RESCAN_AND_RELEASE"
                  ? "The stored file will be re-checked and scanned with ClamAV. It is released only if the scan result is CLEAN."
                  : "The quarantined file will be deleted from the vault. The record is kept (marked REJECTED) for the audit trail. This cannot be undone."}
              </p>
            </div>
            {quarantineError && (
              <div className="p-3 rounded border border-red-300 bg-red-50 text-xs text-red-900">
                {quarantineError}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Remarks (recorded in the audit log)
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={quarantineRemarks}
                onChange={(e) => setQuarantineRemarks(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded text-slate-900"
                placeholder="e.g. Verified with uploader; rescanning after ClamAV setup."
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuarantineAction(null)}
                className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={quarantineBusy}
                className={`px-4 py-2 rounded text-white text-xs font-semibold cursor-pointer disabled:opacity-50 ${
                  quarantineAction.operation === "RESCAN_AND_RELEASE"
                    ? "bg-emerald-700 hover:bg-emerald-800"
                    : "bg-red-800 hover:bg-red-900"
                }`}
              >
                {quarantineBusy
                  ? "Working..."
                  : quarantineAction.operation === "RESCAN_AND_RELEASE"
                  ? "Scan & Release"
                  : "Purge File"}
              </button>
            </div>
          </form>
        </div>
      )}

      {ledgerDocId && (
        <LoanFormModal
          crossOffice={isSysAdmin || isRegionalAuthorizer}
          sourceDocumentId={ledgerDocId}
          onClose={() => setLedgerDocId(null)}
          onDone={(ln) => {
            setLedgerDocId(null);
            setLedgerFlash(`Loan ${ln} was added to the repayment ledger from this form. Open Field Operations to see it.`);
          }}
        />
      )}
      {ledgerFlash && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm p-3 rounded border border-emerald-300 bg-emerald-50 text-xs text-emerald-900 shadow-lg flex gap-2">
          <span>{ledgerFlash}</span>
          <button type="button" onClick={() => setLedgerFlash(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {auditReportDocId && (
        <DocumentAuditReportModal
          documentId={auditReportDocId}
          onClose={() => setAuditReportDocId(null)}
        />
      )}

      {/* Upload Document Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="grims-card-flush max-w-lg w-full p-6 shadow-xl">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
                  GRIMS Document Vault Submission
                </div>
                <h3 className="text-base font-bold text-[#0A192F]">
                  Upload Official Document for Regional Authorization
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUploadSubmit} className="space-y-4">
              {feedback && feedback.type === "error" && (
                <div className="p-3 rounded border border-red-300 bg-red-50 text-xs text-red-900">
                  {feedback.message}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Document Title
                </label>
                <input
                  type="text"
                  required
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="e.g. KYC & Business Permit Pack — Makola Annex Group"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Document Category
                  </label>
                  <select
                    value={uploadCategory}
                    onChange={(e) =>
                      setUploadCategory(e.target.value as DocumentCategory)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {DOCUMENT_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Product Type
                  </label>
                  <select
                    value={uploadProduct}
                    onChange={(e) => setUploadProduct(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="">Not tied to a product</option>
                    {DEFAULT_LOAN_PRODUCTS.map((p) => (
                      <option key={p.code} value={p.code}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-[11px] text-slate-500">
                    The file is kept in this product&apos;s folder in the vault.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Originating Office
                  </label>
                  {canAuthorizeOrMutate ? (
                    <select
                      value={uploadOfficeId}
                      onChange={(e) => setUploadOfficeId(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                    >
                      {offices.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.officeName} ({o.officeCode})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      disabled
                      value={`${user.officeName} (${user.officeId})`}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded bg-slate-100 text-slate-600 font-mono"
                    />
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Attach Document File (PDF, Word, Excel, PowerPoint, JPG, PNG, WEBP)
                </label>
                <input
                  type="file"
                  required
                  accept={FILE_INPUT_ACCEPT}
                  onChange={handleFileChange}
                  className="w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-xs file:font-semibold file:bg-[#0A192F] file:text-white hover:file:bg-[#132A4A] cursor-pointer border border-slate-300 rounded p-1"
                />
                {preparingFile && (
                  <p className="mt-1 text-[11px] text-slate-500">
                    Preparing file…
                  </p>
                )}
                {preparedUpload && !preparingFile && (
                  <p className="mt-1 text-[11px] text-emerald-700">
                    Ready: {preparedUpload.mimeType} •{" "}
                    {(preparedUpload.sizeBytes / 1024 / 1024).toFixed(2)} MB
                    {preparedUpload.wasConverted &&
                      ` (optimised from ${(
                        preparedUpload.originalSizeBytes /
                        1024 /
                        1024
                      ).toFixed(2)} MB)`}
                  </p>
                )}
                {fileError && (
                  <p className="mt-1 text-[11px] text-red-700">{fileError}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  File Name (extension is added automatically)
                </label>
                <div className="flex items-stretch">
                  <input
                    type="text"
                    required
                    value={uploadFileName}
                    onChange={(e) => setUploadFileName(e.target.value)}
                    placeholder="e.g. DOA_KYC_Dossier_Nov2026"
                    className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 rounded-l font-mono"
                  />
                  <span className="px-3 py-2 text-sm border border-l-0 border-slate-300 rounded-r bg-slate-100 font-mono text-slate-600">
                    {preparedUpload
                      ? getExtension(preparedUpload.fileName)
                      : ".ext"}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Executive Summary / Verification Notes
                </label>
                <textarea
                  rows={3}
                  required
                  value={uploadDescription}
                  onChange={(e) => setUploadDescription(e.target.value)}
                  placeholder="Describe the contents and field verification performed..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || preparingFile || !preparedUpload}
                  className="px-5 py-2 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {uploading
                    ? "Uploading..."
                    : preparingFile
                    ? "Preparing file..."
                    : "Submit to Document Vault"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Regional Authorizer / Admin Decision Modal */}
      {selectedDocForAction && canAuthorizeOrMutate && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="grims-card-flush max-w-lg w-full p-6 shadow-xl">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
                  Regional Authorizer Governance Action
                </div>
                <h3 className="text-base font-bold text-[#0A192F]">
                  {actionDecision === "HARD_DELETE" ? "DELETE PERMANENTLY" : actionDecision} — {selectedDocForAction.documentCode}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDocForAction(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmDecision} className="space-y-4">
              {actionDecision === "HARD_DELETE" && (
                <div className="rounded border border-red-300 bg-red-50 p-3 text-xs text-red-900">
                  <strong>This cannot be undone.</strong> The record and the stored file are
                  erased from GRIMS and from the vault. Nothing is left to restore, and the
                  document disappears from the vault, the dashboard and every report. Only the
                  audit log entry remains. Use <strong>Soft-delete</strong> instead if the
                  document may be needed again.
                  <label className="mt-2 flex items-start gap-2 font-normal">
                    <input
                      type="checkbox"
                      checked={overrideRetention}
                      onChange={(e) => setOverrideRetention(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0"
                    />
                    <span>
                      Delete even though the retention period has not run out. Tick this only
                      for a record uploaded in error or for testing. The override is recorded
                      in the audit log under your name. A document under a legal or
                      investigation hold cannot be deleted at all.
                    </span>
                  </label>
                </div>
              )}
              <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs space-y-1">
                <div>
                  <strong>Document:</strong> {selectedDocForAction.title}
                </div>
                <div>
                  <strong>Originating Office:</strong>{" "}
                  {selectedDocForAction.officeName} (
                  {selectedDocForAction.officeId})
                </div>
                <div>
                  <strong>Acting Authority:</strong> {user.fullName}{" "}
                  {user.authorizerSlot
                    ? `(Regional Authorizer #${user.authorizerSlot})`
                    : "(System Administrator)"}
                </div>
              </div>

              {actionDecision === "EDIT_RECORD" && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                      Updated Document Title
                    </label>
                    <input
                      type="text"
                      required
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                      Updated Category
                    </label>
                    <select
                      value={editCategory}
                      onChange={(e) =>
                        setEditCategory(e.target.value as DocumentCategory)
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                    >
                      {DOCUMENT_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                      Updated Description
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Official Authorization Remarks / Audit Justification
                </label>
                <textarea
                  rows={3}
                  required
                  value={actionRemarks}
                  onChange={(e) => setActionRemarks(e.target.value)}
                  placeholder="Enter formal remarks to be permanently recorded in the Authorization Ledger and Audit Log..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSelectedDocForAction(null)}
                  className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processingAction}
                  className={`px-5 py-2 rounded text-white text-xs font-semibold cursor-pointer ${actionDecision === "HARD_DELETE" ? "bg-red-700 hover:bg-red-800" : "bg-[#0A192F] hover:bg-[#132A4A]"}`}
                >
                  {processingAction
                    ? "Recording Decision..."
                    : actionDecision === "HARD_DELETE"
                      ? "Delete permanently"
                      : `Confirm ${actionDecision}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
