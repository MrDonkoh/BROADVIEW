"use client";

import React, { useEffect, useState } from "react";
import { RoleManager, type RoleCatalogue } from "./RoleManager";
import {
  UserPlus,
  ShieldCheck,
  KeyRound,
  Ban,
  CheckCircle2,
  Activity,
  Copy,
  AlertTriangle,
  Lock,
  X,
  Trash2,
} from "lucide-react";
import {
  AuditLogRecord,
  AuthorizerSlot,
  OfficeRecord,
  RoleId,
  SessionUser,
  UserRecord,
} from "@/types/database";

interface StaffManagementProps {
  user: SessionUser;
  staffList: UserRecord[];
  offices: OfficeRecord[];
  auditLogs: AuditLogRecord[];
  onRefresh: () => Promise<void>;
}


export function StaffManagementView({
  user,
  staffList,
  offices,
  auditLogs,
  onRefresh,
}: StaffManagementProps) {
  const isSysAdmin = user.role === "SYSTEM_ADMIN";
  const [cat, setCat] = useState<RoleCatalogue | null>(null);
  const [showRoles, setShowRoles] = useState(false);
  useEffect(() => {
    fetch("/api/roles", { cache: "no-store" }).then((r) => r.json()).then((d) => { if (d.ok) setCat(d); }).catch(() => {});
  }, []);
  const roleOptions: { id: string; label: string }[] = cat
    ? [...cat.builtIn.map((b) => ({ id: b.id, label: b.label })), ...cat.custom.map((c) => ({ id: c.id, label: `${c.name} (custom)` }))]
    : [{ id: "FIELD_OFFICER", label: "District/Field Officer" }];
  const roleLabelFor = (id: string) => roleOptions.find((r) => r.id === id)?.label.replace(" (custom)", "") || id;

  const [officeFilter, setOfficeFilter] = useState<string>("ALL");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Create Staff Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newEmployeeId, setNewEmployeeId] = useState("");
  const [newOfficeId, setNewOfficeId] = useState("DIST-A");
  const [newPosition, setNewPosition] = useState("");
  const [newRole, setNewRole] = useState<string>("FIELD_OFFICER");
  const [newAuthorizerSlot, setNewAuthorizerSlot] =
    useState<AuthorizerSlot>(1);
  const [creating, setCreating] = useState(false);

  // Issued Temporary Password Handover Modal State
  const [issuedCredential, setIssuedCredential] = useState<{
    title: string;
    username: string;
    fullName: string;
    employeeId: string;
    officeName: string;
    role: RoleId;
    temporaryPassword: string;
  } | null>(null);
  const [copiedPassword, setCopiedPassword] = useState(false);

  // Account Activity Drawer State
  const [selectedActivityUser, setSelectedActivityUser] =
    useState<UserRecord | null>(null);

  // Edit Role / Office Modal State
  const [editingStaff, setEditingStaff] = useState<UserRecord | null>(null);
  const [editOfficeId, setEditOfficeId] = useState("");
  const [editRole, setEditRole] = useState<string>("FIELD_OFFICER");
  const [editPosition, setEditPosition] = useState("");
  const [editAuthorizerSlot, setEditAuthorizerSlot] =
    useState<AuthorizerSlot>(1);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const filteredStaff = staffList.filter((st) => {
    if (officeFilter !== "ALL" && st.officeId !== officeFilter) return false;
    if (roleFilter !== "ALL" && (st.customRoleId || st.role) !== roleFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        st.fullName.toLowerCase().includes(q) ||
        st.username.toLowerCase().includes(q) ||
        st.employeeId.toLowerCase().includes(q) ||
        st.position.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          fullName: newFullName,
          employeeId: newEmployeeId,
          officeId: newOfficeId,
          position: newPosition,
          role: newRole,
          authorizerSlot:
            newRole === "REGIONAL_AUTHORIZER" ? newAuthorizerSlot : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Failed to create staff account.",
        });
        setCreating(false);
        return;
      }

      const createdUser = data.user as UserRecord;
      setShowCreateModal(false);
      setNewUsername("");
      setNewFullName("");
      setNewEmployeeId("");
      setNewPosition("");
      await onRefresh();

      setIssuedCredential({
        title: "New Staff Account Provisioned — Temporary Password Issued",
        username: createdUser.username,
        fullName: createdUser.fullName,
        employeeId: createdUser.employeeId,
        officeName: createdUser.officeName,
        role: createdUser.role,
        temporaryPassword: data.temporaryPassword,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while creating staff account.",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleToggleAccountStatus = async (target: UserRecord) => {
    const nextStatus = target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    setFeedback(null);
    try {
      const res = await fetch("/api/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUid: target.uid,
          operation: "UPDATE_ACCOUNT",
          status: nextStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Failed to update account status.",
        });
        return;
      }
      await onRefresh();
      setFeedback({
        type: "success",
        message: `Account ${target.username} (${target.employeeId}) is now ${nextStatus}. Audit log recorded.`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while updating account status.",
      });
    }
  };

  // ---- Delete staff account (System Administrator) ----
  const [deletingStaff, setDeletingStaff] = useState<UserRecord | null>(null);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNeedsConfirm, setDeleteNeedsConfirm] = useState<string[] | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState("");

  const openDeleteModal = (target: UserRecord) => {
    setDeletingStaff(target);
    setDeleteReason("");
    setDeleteError(null);
    setDeleteNeedsConfirm(null);
    setDeleteConfirmId("");
  };

  const handleDeleteStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deletingStaff) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      const res = await fetch("/api/staff", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUid: deletingStaff.uid,
          reason: deleteReason,
          confirmEmployeeId: deleteConfirmId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (data.requiresConfirmation) {
          setDeleteNeedsConfirm(Array.isArray(data.usage) ? data.usage : []);
          setDeleteError(deleteConfirmId ? "The Employee ID you typed does not match." : null);
        } else {
          setDeleteError(data.message || "Failed to delete staff account.");
        }
        return;
      }
      const removed = deletingStaff;
      setDeletingStaff(null);
      await onRefresh();
      setFeedback({
        type: "success",
        message: `Staff account ${removed.fullName} (${removed.employeeId}) was permanently deleted and their access removed. Their past records remain in the audit trail.`,
      });
    } catch {
      setDeleteError("Network error while deleting staff account.");
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleResetPassword = async (target: UserRecord) => {
    setFeedback(null);
    try {
      const res = await fetch("/api/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUid: target.uid,
          operation: "RESET_PASSWORD",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Failed to reset password.",
        });
        return;
      }
      await onRefresh();
      setIssuedCredential({
        title: "Administrator Password Reset — Temporary Password Issued",
        username: target.username,
        fullName: target.fullName,
        employeeId: target.employeeId,
        officeName: target.officeName,
        role: target.role,
        temporaryPassword: data.temporaryPassword,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while resetting staff password.",
      });
    }
  };

  const handleSaveRoleOrOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;
    setFeedback(null);
    try {
      const res = await fetch("/api/staff", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetUid: editingStaff.uid,
          operation: "UPDATE_ACCOUNT",
          officeId: editOfficeId,
          role: editRole,
          position: editPosition,
          authorizerSlot:
            editRole === "REGIONAL_AUTHORIZER" ? editAuthorizerSlot : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Failed to update permissions.",
        });
        return;
      }
      setEditingStaff(null);
      await onRefresh();
      setFeedback({
        type: "success",
        message: `Updated role and office assignment for ${editingStaff.fullName} (${editingStaff.employeeId}).`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while updating staff permissions.",
      });
    }
  };

  const userActivityLogs = selectedActivityUser
    ? auditLogs.filter(
        (log) =>
          log.userId === selectedActivityUser.uid ||
          log.recordReference === `users/${selectedActivityUser.uid}` ||
          log.staffId === selectedActivityUser.employeeId
      )
    : [];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="grims-card-flush p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
            Identity, Role &amp; Access Governance
          </div>
          <h2 className="text-lg font-bold text-[#0A192F] mt-0.5">
            Staff Account Management ({staffList.length} Visible Accounts)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Every employee has an individual corporate account. Users cannot
            change their assigned office or elevate their own permissions.
          </p>
        </div>

        {isSysAdmin ? (
          <div className="flex flex-wrap gap-2">
          {cat?.canManage && (
            <button type="button" onClick={() => setShowRoles(true)} className="inline-flex items-center gap-2 px-4 py-2.5 rounded border border-[#0A192F] text-[#0A192F] hover:bg-slate-50 text-xs font-semibold cursor-pointer">
              <ShieldCheck className="w-4 h-4 text-[#C5A059]" />
              Manage Roles
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const nextNum = String(staffList.length + 1).padStart(3, "0");
              setNewEmployeeId(`GRIMS-EMP-${nextNum}`);
              setShowCreateModal(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <UserPlus className="w-4 h-4 text-[#C5A059]" />
            Create Staff Account
          </button>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-100 border border-slate-300 text-xs text-slate-700">
            <Lock className="w-3.5 h-3.5 text-[#0A192F]" />
            <span>
              Office-Scoped View • Only System Administrator Can Provision or
              Alter Accounts
            </span>
          </div>
        )}
      </div>

      {showRoles && cat && <RoleManager cat={cat} onChange={(c) => { setCat(c); void onRefresh(); }} onClose={() => setShowRoles(false)} />}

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
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="grims-card-flush p-4 shadow-xs grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
            Search Name, Username or Employee ID
          </label>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter staff roster..."
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
            Filter by Assigned Office
          </label>
          <select
            value={officeFilter}
            onChange={(e) => setOfficeFilter(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
          >
            <option value="ALL">All Visible Offices</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.officeName} ({o.officeCode})
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase text-slate-500 mb-1">
            Filter by System Role
          </label>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded bg-white"
          >
            <option value="ALL">All System Roles</option>
            {roleOptions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Staff Roster Table */}
      <div className="grims-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                <th className="py-3 px-4">Employee ID</th>
                <th className="py-3 px-4">Full Name &amp; Position</th>
                <th className="py-3 px-4">Username</th>
                <th className="py-3 px-4">Assigned Office</th>
                <th className="py-3 px-4">System Role</th>
                <th className="py-3 px-4">Account Status</th>
                <th className="py-3 px-4 text-right">Governance Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredStaff.map((st) => (
                <tr key={st.uid} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-bold text-[#0A192F]">
                    {st.employeeId}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900">
                      {st.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {st.position}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700">
                    {st.username}
                  </td>
                  <td className="py-3 px-4">
                    <span className="font-medium text-slate-800">
                      {st.officeName}
                    </span>
                    <div className="text-[10px] font-mono text-slate-400">
                      {st.officeId}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                          st.role === "SYSTEM_ADMIN"
                            ? "bg-slate-900 text-white"
                            : st.role === "REGIONAL_AUTHORIZER"
                            ? "bg-[#0A192F] text-[#C5A059]"
                            : "bg-slate-100 text-slate-800 border border-slate-300"
                        }`}
                      >
                        {roleLabelFor(st.customRoleId || st.role)}
                      </span>
                      {st.isRegionalAuthorizer && st.authorizerSlot && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-mono text-[10px] font-bold">
                          SEAT #{st.authorizerSlot}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          st.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-red-50 text-red-800 border border-red-200"
                        }`}
                      >
                        {st.status}
                      </span>
                      {st.mustChangePassword && (
                        <span className="text-[10px] font-mono text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                          Temp PW (Rotate on Login)
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setSelectedActivityUser(st)}
                        className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                        title="View Account Activity"
                      >
                        <Activity className="w-3 h-3 text-[#0A192F]" />
                        Activity
                      </button>

                      {isSysAdmin && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStaff(st);
                              setEditOfficeId(st.officeId);
                              setEditRole(st.customRoleId || st.role);
                              setEditPosition(st.position);
                              setEditAuthorizerSlot(st.authorizerSlot || 1);
                            }}
                            className="px-2.5 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-medium text-[#0A192F] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldCheck className="w-3 h-3 text-[#C5A059]" />
                            Role/Office
                          </button>

                          <button
                            type="button"
                            onClick={() => handleResetPassword(st)}
                            className="px-2.5 py-1 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[11px] font-medium text-amber-900 inline-flex items-center gap-1 cursor-pointer"
                            title="Reset Password & Generate Temporary Password"
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset PW
                          </button>

                          {st.uid !== user.uid && (
                            <button
                              type="button"
                              onClick={() => handleToggleAccountStatus(st)}
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                st.status === "ACTIVE"
                                  ? "border border-red-300 bg-red-50 hover:bg-red-100 text-red-800"
                                  : "border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {st.status === "ACTIVE" ? (
                                <>
                                  <Ban className="w-3 h-3" />
                                  Suspend
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  Activate
                                </>
                              )}
                            </button>
                          )}

                          {st.uid !== user.uid && (
                            <button
                              type="button"
                              onClick={() => openDeleteModal(st)}
                              className="px-2.5 py-1 rounded border border-red-700 bg-red-700 hover:bg-red-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              title="Permanently delete an unused account"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Staff Account Modal (System Admin Only) */}
      {deletingStaff && isSysAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleDeleteStaff}
            className="grims-card-flush max-w-md w-full p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-red-700">
                  Permanent Account Deletion
                </div>
                <h3 className="text-base font-bold text-[#0A192F]">
                  Delete {deletingStaff.fullName}?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  {deletingStaff.employeeId} • {deletingStaff.position} •{" "}
                  {deletingStaff.officeName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeletingStaff(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded border border-amber-300 bg-amber-50 text-xs text-amber-900 space-y-1">
              <p>
                <strong>Delete</strong> permanently removes this account and all
                of its access and permissions. It cannot be undone, and the person
                is signed out immediately.
              </p>
              <p>
                Documents they uploaded or approved and their audit-log entries
                are kept on record under their name. If you might need the
                account again, use <strong>Suspend</strong> instead.
              </p>
            </div>

            {deleteNeedsConfirm && (
              <div className="p-3 rounded border border-red-300 bg-red-50 text-xs text-red-900 space-y-2">
                <p className="font-semibold">This account has history in GRIMS:</p>
                <ul className="list-disc pl-5">
                  {deleteNeedsConfirm.map((u) => (
                    <li key={u}>It {u}</li>
                  ))}
                </ul>
                <label className="block font-semibold">
                  Type <code className="font-mono">{deletingStaff.employeeId}</code> to
                  confirm deletion:
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={deleteConfirmId}
                  onChange={(e) => setDeleteConfirmId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-red-300 rounded font-mono bg-white text-slate-900"
                  placeholder={deletingStaff.employeeId}
                />
              </div>
            )}

            {deleteError && (
              <div className="p-3 rounded border border-red-300 bg-red-50 text-xs text-red-900">
                {deleteError}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Reason for deletion (recorded in the audit log)
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Duplicate account created by mistake."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingStaff(null)}
                className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={deleteBusy}
                className="px-4 py-2 rounded bg-red-700 hover:bg-red-800 text-white text-xs font-semibold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleteBusy
                  ? "Deleting..."
                  : deleteNeedsConfirm
                  ? "Confirm & delete"
                  : "Delete permanently"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Staff Account Modal (System Admin Only) */}
      {showCreateModal && isSysAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="grims-card-flush max-w-lg w-full p-6 shadow-xl">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
                  Administrator Account Provisioning
                </div>
                <h3 className="text-base font-bold text-[#0A192F]">
                  Create New GRIMS Staff Account
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStaff} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Corporate Username
                  </label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="e.g. kwame.mensah"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Employee ID
                  </label>
                  <input
                    type="text"
                    required
                    value={newEmployeeId}
                    onChange={(e) => setNewEmployeeId(e.target.value)}
                    placeholder="e.g. GRIMS-DOA-005"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Staff Member Full Name
                </label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="e.g. Mr. Kwame Mensah-Boateng"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Assigned Office
                  </label>
                  <select
                    value={newOfficeId}
                    onChange={(e) => setNewOfficeId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {offices.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.officeName} ({o.officeCode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    System Role
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {roleOptions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {newRole === "REGIONAL_AUTHORIZER" && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Designated Regional Authorizer Seat (1, 2, or 3)
                  </label>
                  <select
                    value={newAuthorizerSlot}
                    onChange={(e) =>
                      setNewAuthorizerSlot(
                        Number(e.target.value) as AuthorizerSlot
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white font-mono"
                  >
                    <option value={1}>Seat #1 — Regional Authorizer I</option>
                    <option value={2}>Seat #2 — Regional Authorizer II</option>
                    <option value={3}>Seat #3 — Regional Authorizer III</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Official Position / Job Title
                </label>
                <input
                  type="text"
                  required
                  value={newPosition}
                  onChange={(e) => setNewPosition(e.target.value)}
                  placeholder="e.g. Senior Field Credit Officer"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded p-3 text-xs text-slate-600">
                A cryptographic temporary password will be generated
                automatically. The employee will be required to rotate it upon
                first sign-in.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold cursor-pointer"
                >
                  {creating
                    ? "Provisioning Account..."
                    : "Create Account & Generate Temp Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Staff Role / Office Modal */}
      {editingStaff && isSysAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="grims-card-flush max-w-md w-full p-6 shadow-xl">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <h3 className="text-sm font-bold uppercase tracking-wider text-[#0A192F]">
                Modify Role &amp; Office: {editingStaff.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingStaff(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveRoleOrOffice} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Assigned Office
                </label>
                <select
                  value={editOfficeId}
                  onChange={(e) => setEditOfficeId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  {offices.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.officeName} ({o.officeCode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  System Role
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  {roleOptions.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              {editRole === "REGIONAL_AUTHORIZER" && (
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Regional Authorizer Seat (1, 2, or 3)
                  </label>
                  <select
                    value={editAuthorizerSlot}
                    onChange={(e) =>
                      setEditAuthorizerSlot(
                        Number(e.target.value) as AuthorizerSlot
                      )
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value={1}>Seat #1</option>
                    <option value={2}>Seat #2</option>
                    <option value={3}>Seat #3</option>
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Official Position
                </label>
                <input
                  type="text"
                  required
                  value={editPosition}
                  onChange={(e) => setEditPosition(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingStaff(null)}
                  className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold hover:bg-[#132A4A] cursor-pointer"
                >
                  Save Changes &amp; Log Audit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issued Temporary Password Modal */}
      {issuedCredential && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-md border-2 border-[#0A192F] max-w-md w-full p-6 shadow-xl">
            <div className="border-b border-slate-200 pb-3 mb-4">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
                Single-Use Security Credential Handover
              </div>
              <h3 className="text-base font-bold text-[#0A192F]">
                {issuedCredential.title}
              </h3>
            </div>
            <div className="space-y-3 text-xs text-slate-700">
              <p>
                Provide the following credentials securely to{" "}
                <strong>{issuedCredential.fullName}</strong>. Passwords are
                never stored in plaintext in Firestore and cannot be viewed
                again after closing this window.
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded p-3.5 space-y-1.5 font-mono">
                <div>
                  <span className="text-slate-500">Employee ID:</span>{" "}
                  <strong>{issuedCredential.employeeId}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Username:</span>{" "}
                  <strong>{issuedCredential.username}</strong>
                </div>
                <div>
                  <span className="text-slate-500">Assigned Office:</span>{" "}
                  <strong>{issuedCredential.officeName}</strong>
                </div>
                <div>
                  <span className="text-slate-500">System Role:</span>{" "}
                  <strong>{issuedCredential.role}</strong>
                </div>
                <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      TEMPORARY PASSWORD (MUST CHANGE ON FIRST LOGIN):
                    </span>
                    <span className="text-base font-bold text-[#0A192F]">
                      {issuedCredential.temporaryPassword}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(
                        issuedCredential.temporaryPassword
                      );
                      setCopiedPassword(true);
                      setTimeout(() => setCopiedPassword(false), 2000);
                    }}
                    className="px-2.5 py-1.5 rounded bg-[#0A192F] text-white text-[11px] font-sans font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3 text-[#C5A059]" />
                    {copiedPassword ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setIssuedCredential(null)}
                className="px-5 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold cursor-pointer"
              >
                Acknowledge &amp; Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Activity Drawer Modal */}
      {selectedActivityUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="grims-card-flush max-w-2xl w-full p-6 shadow-xl max-h-[85vh] flex flex-col">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
                  Staff Account Activity History
                </div>
                <h3 className="text-base font-bold text-[#0A192F]">
                  {selectedActivityUser.fullName} (
                  {selectedActivityUser.employeeId} •{" "}
                  {selectedActivityUser.username})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedActivityUser(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200">
              {userActivityLogs.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No audit events recorded for this account yet.
                </p>
              ) : (
                userActivityLogs.map((log) => (
                  <div key={log.id} className="py-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono text-[10px] font-bold text-[#0A192F]">
                        {log.action}
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {new Date(log.timestamp).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-700">{log.metadata?.summary ?? ""}</p>
                    <div className="text-[11px] font-mono text-slate-400">
                      Ref: {log.recordReference} • Actor: {log.userName} (
                      {log.staffId})
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="pt-3 border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedActivityUser(null)}
                className="px-4 py-2 rounded bg-[#0A192F] text-white text-xs font-semibold cursor-pointer"
              >
                Close Activity Log
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
