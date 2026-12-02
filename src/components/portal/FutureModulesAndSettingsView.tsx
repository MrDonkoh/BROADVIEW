"use client";

import React, { useState } from "react";
import {
  Construction,
  Database,
  KeyRound,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Lock,
} from "lucide-react";
import {
  AnnouncementRecord,
  ClientRecord,
  CollectionRecord,
  FieldVisitRecord,
  LoanRecord,
  NotificationRecord,
  RepaymentScheduleRecord,
  RoleDefinitionRecord,
  SessionUser,
  SystemSettingsRecord,
} from "@/types/database";
import { PwaRegistration } from "@/components/pwa/PwaRegistration";

interface FutureModulesProps {
  moduleKey: string;
  user: SessionUser;
  clients: ClientRecord[];
  loans: LoanRecord[];
  repaymentSchedules: RepaymentScheduleRecord[];
  collections: CollectionRecord[];
  fieldVisits: FieldVisitRecord[];
  announcements: AnnouncementRecord[];
  notifications: NotificationRecord[];
  roles: RoleDefinitionRecord[];
  systemSettings: SystemSettingsRecord;
}

const FIRESTORE_COLLECTIONS_LIST = [
  "offices",
  "users",
  "roles",
  "clients",
  "groups",
  "loans",
  "loanProducts",
  "documents",
  "authorizations",
  "repaymentSchedules",
  "collections",
  "receipts",
  "fieldVisits",
  "announcements",
  "notifications",
  "auditLogs",
  "officeSequences",
  "systemSettings",
];

export function FutureModulesAndSettingsView({
  moduleKey,
  user,
  clients,
  loans,
  repaymentSchedules,
  collections,
  fieldVisits,
  announcements,
  notifications,
  roles,
  systemSettings,
}: FutureModulesProps) {
  // Password Change State for System Settings
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwFeedback, setPwFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [pwUpdating, setPwUpdating] = useState(false);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword !== confirmPassword) {
      setPwFeedback({
        type: "error",
        message: "New password and confirmation do not match.",
      });
      return;
    }
    setPwUpdating(true);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setPwFeedback({
          type: "error",
          message: data.message || "Failed to update password.",
        });
        setPwUpdating(false);
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwFeedback({
        type: "success",
        message:
          "Corporate password updated and recorded in the security audit trail.",
      });
    } catch {
      setPwFeedback({
        type: "error",
        message: "Network error while changing password.",
      });
    } finally {
      setPwUpdating(false);
    }
  };

  if (moduleKey === "SYSTEM_SETTINGS") {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-md border border-slate-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
              System Governance, Security &amp; PWA Configuration
            </div>
            <h2 className="text-lg font-bold text-[#0A192F] mt-0.5">
              GRIMS System Settings &amp; Security Architecture
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Manage your corporate password, inspect the 5 RBAC role
              definitions, and review the 18 Firestore collections governed by
              default-deny security rules.
            </p>
          </div>
          <PwaRegistration compact />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Password Rotation Panel */}
          <div className="lg:col-span-5 bg-white rounded-md border border-slate-200 p-5 shadow-xs">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3 mb-4">
              <KeyRound className="w-4 h-4 text-[#0A192F]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
                Change Corporate Password
              </h3>
            </div>
            {pwFeedback && (
              <div
                className={`mb-4 rounded p-3 text-xs border flex items-center gap-2 ${
                  pwFeedback.type === "success"
                    ? "bg-emerald-50 border-emerald-300 text-emerald-900"
                    : "bg-red-50 border-red-300 text-red-900"
                }`}
              >
                {pwFeedback.type === "success" ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <span>{pwFeedback.message}</span>
              </div>
            )}
            <form onSubmit={handlePasswordChange} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  New Password (min 8 chars, upper, lower, digit)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <button
                type="submit"
                disabled={pwUpdating}
                className="w-full py-2.5 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold cursor-pointer"
              >
                {pwUpdating ? "Updating Password..." : "Rotate Password"}
              </button>
            </form>
          </div>

          {/* Global System Configuration & 18 Firestore Collections */}
          <div className="lg:col-span-7 bg-white rounded-md border border-slate-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
              <Database className="w-4 h-4 text-[#0A192F]" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
                Cloud Firestore Schema (18 Collections with Office Isolation)
              </h3>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {FIRESTORE_COLLECTIONS_LIST.map((col, idx) => (
                <div
                  key={col}
                  className="px-3 py-2 rounded bg-slate-50 border border-slate-200 font-mono text-xs text-[#0A192F] flex items-center justify-between"
                >
                  <span>
                    {idx + 1}. {col}
                  </span>
                  <Lock className="w-3 h-3 text-[#C5A059]" />
                </div>
              ))}
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded p-3.5 text-xs text-slate-700 space-y-1">
              <div>
                <strong>Public Self-Registration:</strong>{" "}
                <span className="font-mono text-red-700 font-bold">
                  DISABLED ({String(systemSettings.publicRegistrationEnabled)})
                </span>
              </div>
              <div>
                <strong>Regional Headquarters:</strong>{" "}
                {systemSettings.regionalHeadquartersName} (
                {systemSettings.regionalHeadquartersCode})
              </div>
              <div>
                <strong>Designated Regional Authorizers:</strong>{" "}
                {systemSettings.designatedAuthorizerCount} Individually
                Identifiable Seats
              </div>
            </div>
          </div>
        </div>

        {/* Role Matrix Table */}
        <div className="bg-white rounded-md border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0A192F]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              GRIMS Role-Based Access Control (RBAC) Matrix
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Scope</th>
                  <th className="py-2.5 px-4">Cross-Office</th>
                  <th className="py-2.5 px-4">Manage Staff/Offices</th>
                  <th className="py-2.5 px-4">Upload Docs</th>
                  <th className="py-2.5 px-4">Approve/Edit/Soft-Delete Docs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-bold text-[#0A192F]">
                      {r.roleName}
                      <div className="font-mono text-[10px] text-slate-500">
                        {r.roleId}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px]">
                      {r.scope}
                    </td>
                    <td className="py-2.5 px-4">
                      {r.permissions.canAccessAllOffices ? "YES" : "NO (Own Office Only)"}
                    </td>
                    <td className="py-2.5 px-4">
                      {r.permissions.canManageStaff ? "YES" : "NO"}
                    </td>
                    <td className="py-2.5 px-4">
                      {r.permissions.canUploadDocuments ? "YES" : "NO"}
                    </td>
                    <td className="py-2.5 px-4">
                      {r.permissions.canAuthorizeDocuments ? "YES" : "NO"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // Stage One Development Placeholder + Scoped Read Preview for Stage Two Operational Modules
  const moduleMeta: Record<
    string,
    { title: string; subtitle: string; stageTwoNote: string }
  > = {
    CLIENT_REGISTER: {
      title: "Client Register & Solidarity Groups",
      subtitle:
        "Office-scoped demonstration client records from the `clients` and `groups` Firestore collections.",
      stageTwoNote:
        "Stage One Foundation Complete: Office-level read isolation is active and tested. Biometric KYC capture and automated client onboarding workflows are scheduled for Stage Two.",
    },
    LOAN_MANAGEMENT: {
      title: "Loan Management & Credit Portfolio",
      subtitle:
        "Office-scoped demonstration loan facilities from the `loans` and `loanProducts` Firestore collections.",
      stageTwoNote:
        "Stage One Development Placeholder: Automated loan amortization calculations, interest engine, and disbursement workflows are scheduled for Stage Two per project roadmap.",
    },
    REPAYMENT_TRACKING: {
      title: "Repayment Tracking & Schedules",
      subtitle:
        "Office-scoped demonstration installment schedules from the `repaymentSchedules` Firestore collection.",
      stageTwoNote:
        "Stage One Development Placeholder: Automated arrears aging, penalty calculation, and repayment reconciliation engines are scheduled for Stage Two.",
    },
    COLLECTIONS_RECEIPTS: {
      title: "Repayments and Receipts Ledger",
      subtitle:
        "Office-scoped demonstration collection postings from the `collections` and `receipts` Firestore collections.",
      stageTwoNote:
        "Stage One Development Placeholder: Live teller receipt generation and payment gateway integration are scheduled for Stage Two.",
    },
    FIELD_OPERATIONS: {
      title: "Field Operations & Inspection Log",
      subtitle:
        "Office-scoped field officer inspection records from the `fieldVisits` Firestore collection.",
      stageTwoNote:
        "Stage One Development Placeholder: GPS field check-in and group meeting attendance sheets are scheduled for Stage Two.",
    },
    COMMUNICATION_CENTRE: {
      title: "Regional & District Communication Centre",
      subtitle:
        "Regional directives and office notifications from the `announcements` and `notifications` Firestore collections.",
      stageTwoNote:
        "Stage One Foundation Active: Regional announcements and security notifications are live. Interactive inter-branch dispatch is scheduled for Stage Two.",
    },
    REPORTS_ANALYTICS: {
      title: "Reports and Portfolio Analytics",
      subtitle:
        "Regional and District regulatory reporting module.",
      stageTwoNote:
        "Stage One Development Placeholder: Bank of Ghana microfinance prudential export templates and PDF/Excel report generators are scheduled for Stage Two.",
    },
  };

  const meta = moduleMeta[moduleKey] || {
    title: moduleKey,
    subtitle: "GRIMS Enterprise Module",
    stageTwoNote:
      "Development Placeholder — Scheduled for Stage Two implementation.",
  };

  return (
    <div className="space-y-6">
      {/* Explicit Development Placeholder Banner per Requirement 8 & 14 */}
      <div className="bg-amber-50 border-2 border-amber-300 rounded-md p-5 shadow-xs">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded bg-[#0A192F] text-[#C5A059] flex items-center justify-center shrink-0">
            <Construction className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#0A192F] text-[#C5A059] font-mono text-[10px] font-bold uppercase">
                Stage One Development Placeholder
              </span>
              <span className="text-xs font-mono text-amber-900 font-semibold">
                Scope: {user.officeName} ({user.officeId})
              </span>
            </div>
            <h2 className="text-base font-bold text-[#0A192F]">{meta.title}</h2>
            <p className="text-xs text-slate-700 leading-relaxed">
              {meta.stageTwoNote}
            </p>
          </div>
        </div>
      </div>

      {/* Office-Scoped Demonstration Records Preview */}
      {moduleKey === "CLIENT_REGISTER" && (
        <div className="bg-white rounded-md border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              Permitted Demonstration Client Records ({clients.length})
            </h3>
            <span className="text-[11px] font-mono text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              FICTIONAL DEMO DATA ONLY
            </span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <th className="py-2.5 px-4">Client Code</th>
                <th className="py-2.5 px-4">Full Name (Demo)</th>
                <th className="py-2.5 px-4">Trade Sector</th>
                <th className="py-2.5 px-4">Office ID</th>
                <th className="py-2.5 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {clients.map((cl) => (
                <tr key={cl.id}>
                  <td className="py-2.5 px-4 font-mono font-bold text-[#0A192F]">
                    {cl.clientCode}
                  </td>
                  <td className="py-2.5 px-4 font-medium">{cl.fullName}</td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {cl.tradeSector}
                  </td>
                  <td className="py-2.5 px-4 font-mono">{cl.officeId}</td>
                  <td className="py-2.5 px-4">{cl.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {moduleKey === "LOAN_MANAGEMENT" && (
        <div className="bg-white rounded-md border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              Permitted Demonstration Loan Facilities ({loans.length})
            </h3>
            <span className="text-[11px] font-mono text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
              FICTIONAL DEMO DATA ONLY
            </span>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <th className="py-2.5 px-4">Loan Ref</th>
                <th className="py-2.5 px-4">Client Name</th>
                <th className="py-2.5 px-4">Product</th>
                <th className="py-2.5 px-4">Office</th>
                <th className="py-2.5 px-4 text-right">Principal (GH₵)</th>
                <th className="py-2.5 px-4 text-right">Outstanding (GH₵)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loans.map((ln) => (
                <tr key={ln.id}>
                  <td className="py-2.5 px-4 font-mono font-bold text-[#0A192F]">
                    {ln.loanReference}
                  </td>
                  <td className="py-2.5 px-4">{ln.clientName}</td>
                  <td className="py-2.5 px-4 text-slate-600">
                    {ln.productName}
                  </td>
                  <td className="py-2.5 px-4 font-mono">{ln.officeId}</td>
                  <td className="py-2.5 px-4 text-right font-mono">
                    {ln.principalAmountGhs.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold">
                    {ln.outstandingBalanceGhs.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {moduleKey === "REPAYMENT_TRACKING" && (
        <div className="bg-white rounded-md border border-slate-200 p-5 text-xs text-slate-600">
          Permitted demonstration repayment schedule entries in current office
          scope: <strong>{repaymentSchedules.length}</strong>.
        </div>
      )}

      {moduleKey === "COLLECTIONS_RECEIPTS" && (
        <div className="bg-white rounded-md border border-slate-200 p-5 text-xs text-slate-600">
          Permitted demonstration repayment records in current office scope:{" "}
          <strong>{collections.length}</strong>.
        </div>
      )}

      {moduleKey === "FIELD_OPERATIONS" && (
        <div className="bg-white rounded-md border border-slate-200 p-5 text-xs text-slate-600">
          Permitted demonstration field inspection records in current office
          scope: <strong>{fieldVisits.length}</strong>.
        </div>
      )}

      {moduleKey === "COMMUNICATION_CENTRE" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-md border border-slate-200 p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              Regional Directives &amp; Announcements ({announcements.length})
            </h3>
            {announcements.map((a) => (
              <div
                key={a.id}
                className="p-3 rounded bg-slate-50 border border-slate-200 text-xs space-y-1"
              >
                <div className="font-bold text-[#0A192F]">{a.title}</div>
                <p className="text-slate-600">{a.body}</p>
                <div className="text-[10px] font-mono text-slate-400">
                  By {a.publishedByName} • Target: {a.targetOfficeId}
                </div>
              </div>
            ))}
          </div>
          <div className="bg-white rounded-md border border-slate-200 p-5 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0A192F]">
              Scoped Notifications ({notifications.length})
            </h3>
            {notifications.map((n) => (
              <div
                key={n.id}
                className="p-3 rounded bg-slate-50 border border-slate-200 text-xs space-y-1"
              >
                <div className="font-bold text-[#0A192F]">{n.title}</div>
                <p className="text-slate-600">{n.message}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
