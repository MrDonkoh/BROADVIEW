"use client";

import React, { useState } from "react";
import {
  Building2,
  Plus,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  MapPin,
  Users,
  Shield,
  ArrowUp,
  ArrowDown,
  GripVertical,
  ArrowUpDown,
  Save,
  X,
} from "lucide-react";
import {
  OfficeRecord,
  OfficeStatus,
  SessionUser,
  UserRecord,
} from "@/types/database";

interface OfficeManagementProps {
  user: SessionUser;
  offices: OfficeRecord[];
  staffList: UserRecord[];
  onRefresh: () => Promise<void>;
}

export function OfficeManagementView({
  user,
  offices,
  staffList,
  onRefresh,
}: OfficeManagementProps) {
  const isSysAdmin = user.role === "SYSTEM_ADMIN";

  const [showModal, setShowModal] = useState(false);
  const [editingOfficeId, setEditingOfficeId] = useState<string | null>(null);
  const [officeName, setOfficeName] = useState("");
  const [officeCode, setOfficeCode] = useState("");
  const [location, setLocation] = useState("");
  const [officeAdminId, setOfficeAdminId] = useState("");
  const [officeStatus, setOfficeStatus] = useState<OfficeStatus>("ACTIVE");
  const [contactPhone, setContactPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [staffOffice, setStaffOffice] = useState<OfficeRecord | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const regionalHq = offices.find((o) => o.officeType === "REGIONAL");
  const sortedDistricts = offices
    .filter((o) => o.officeType === "DISTRICT")
    .sort((a, b) => (a.displayOrder ?? 999) - (b.displayOrder ?? 999) || a.id.localeCompare(b.id));

  // Rearranging (System Administrator): drag cards or use the arrows, then Save order
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const districtOffices = order
    ? order.map((id) => sortedDistricts.find((o) => o.id === id)!).filter(Boolean)
    : sortedDistricts;
  const move = (id: string, to: number) => {
    setOrder((cur) => {
      if (!cur) return cur;
      const from = cur.indexOf(id);
      if (from < 0 || to < 0 || to >= cur.length || from === to) return cur;
      const next = [...cur];
      next.splice(from, 1);
      next.splice(to, 0, id);
      return next;
    });
  };
  const saveOrder = async () => {
    if (!order) return;
    setSavingOrder(true);
    try {
      const res = await fetch("/api/offices", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order }) });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not save the new order.");
      await onRefresh();
      setOrder(null);
      setFeedback({ type: "success", message: "New office order saved. It is recorded in the Audit Log." });
    } catch (e) {
      setFeedback({ type: "error", message: e instanceof Error ? e.message : "Could not save the new order." });
    } finally {
      setSavingOrder(false);
    }
  };

  const openCreateModal = () => {
    setEditingOfficeId(null);
    const nextLetter = String.fromCharCode(65 + districtOffices.length);
    setOfficeName(`District Office ${nextLetter}`);
    setOfficeCode(`GAR-DO-${nextLetter}`);
    setLocation("");
    setOfficeAdminId("");
    setOfficeStatus("ACTIVE");
    setContactPhone("+233 30 200 0000");
    setFeedback(null);
    setShowModal(true);
  };

  const openEditModal = (office: OfficeRecord) => {
    setEditingOfficeId(office.id);
    setOfficeName(office.officeName);
    setOfficeCode(office.officeCode);
    setLocation(office.location);
    setOfficeAdminId(office.officeAdministratorId || "");
    setOfficeStatus(office.officeStatus);
    setContactPhone(office.contactPhone || "");
    setFeedback(null);
    setShowModal(true);
  };

  const handleSaveOffice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/offices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingOfficeId || undefined,
          officeName,
          officeCode,
          location,
          officeAdministratorId: officeAdminId || null,
          officeStatus,
          contactPhone,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setFeedback({
          type: "error",
          message: data.message || "Failed to save office configuration.",
        });
        setSubmitting(false);
        return;
      }

      await onRefresh();
      setShowModal(false);
      setFeedback({
        type: "success",
        message: editingOfficeId
          ? `Updated ${data.office.officeName} (${data.office.officeCode}).`
          : `Created new District Office: ${data.office.officeName} (${data.office.officeCode}).`,
      });
    } catch {
      setFeedback({
        type: "error",
        message: "Network error while saving office configuration.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="grims-card-flush p-5 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">
            Organisational Hierarchy &amp; Branch Configuration
          </div>
          <h2 className="text-lg font-bold text-[#0A192F] mt-0.5">
            Head Office &amp; Branch Offices ({districtOffices.length}{" "}
            Districts Configured)
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Every office maintains an isolated Office ID, code, location,
            assigned administrator, staff roster, and operational status.
          </p>
        </div>
        {isSysAdmin ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#C5A059]" />
            Configure New District Office
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-100 border border-slate-300 text-xs text-slate-700">
            <Shield className="w-3.5 h-3.5 text-[#0A192F]" />
            Read-Only View (System Administrator required to modify hierarchy)
          </span>
        )}
      </div>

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

      {/* Visual Organisational Tree */}
      {regionalHq && (
        <div className="grims-card-flush p-6 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Active Organisational Structure
            </h3>
            {isSysAdmin && (order ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500">Drag the offices, or use the arrows.</span>
                <button type="button" onClick={() => setOrder(null)} className="inline-flex items-center gap-1 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">
                  <X className="h-3.5 w-3.5" /> Cancel
                </button>
                <button type="button" onClick={saveOrder} disabled={savingOrder} className="inline-flex items-center gap-1 rounded bg-[#0A192F] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#132A4A] disabled:opacity-60">
                  <Save className="h-3.5 w-3.5 text-[#C5A059]" /> {savingOrder ? "Saving…" : "Save order"}
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setOrder(sortedDistricts.map((o) => o.id))} className="inline-flex items-center gap-1.5 rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-[#0A192F] hover:bg-slate-50">
                <ArrowUpDown className="h-3.5 w-3.5" /> Rearrange offices
              </button>
            ))}
          </div>
          <div className="bg-[#0A192F] text-white rounded-md p-4 border-l-4 border-[#C5A059] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-[#C5A059] text-[#0A192F] font-mono text-[10px] font-bold">
                  {regionalHq.officeCode}
                </span>
                <span className="font-bold text-sm">
                  {regionalHq.officeName}
                </span>
                <span className="text-xs text-slate-300">
                  (Office ID: <span className="font-mono">{regionalHq.id}</span>)
                </span>
              </div>
              <div className="text-xs text-slate-300 mt-1 flex items-center gap-4 flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#C5A059]" />
                  {regionalHq.location}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="w-3.5 h-3.5 text-[#C5A059]" />
                  <button
                    type="button"
                    onClick={() => setStaffOffice(regionalHq)}
                    className="underline decoration-dotted underline-offset-2 hover:text-[#C5A059] cursor-pointer"
                  >
                    {regionalHq.staffCount} Regional Staff (including 3 Designated
                    Regional Authorizers)
                  </button>
                </span>
              </div>
            </div>
            {isSysAdmin && (
              <button
                type="button"
                onClick={() => openEditModal(regionalHq)}
                className="px-3 py-1.5 rounded bg-[#132A4A] hover:bg-slate-800 border border-[#C5A059]/40 text-xs font-medium text-[#C5A059] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit HQ
              </button>
            )}
          </div>

          {/* Connected District Offices Grid */}
          <div className="mt-4 pl-4 sm:pl-8 border-l-2 border-slate-300 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {districtOffices.map((dist, idx) => (
              <div
                key={dist.id}
                draggable={!!order}
                onDragStart={() => setDragId(dist.id)}
                onDragEnd={() => setDragId(null)}
                onDragOver={(e) => { if (order) e.preventDefault(); }}
                onDrop={(e) => { e.preventDefault(); if (dragId) move(dragId, idx); setDragId(null); }}
                className={`bg-slate-50 rounded-md border p-4 flex flex-col justify-between transition-colors ${
                  order ? `cursor-move border-dashed ${dragId === dist.id ? "opacity-40 border-[#0A192F]" : "border-slate-400 hover:border-[#C5A059]"}` : "border-slate-200 hover:border-[#0A192F]"
                }`}
              >
                {order && (
                  <div className="mb-3 flex items-center justify-between rounded bg-white px-2 py-1 ring-1 ring-slate-200">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                      <GripVertical className="h-4 w-4 text-slate-400" /> Position {idx + 1}
                    </span>
                    <span className="flex gap-1">
                      <button type="button" aria-label="Move up" disabled={idx === 0} onClick={() => move(dist.id, idx - 1)} className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30">
                        <ArrowUp className="h-4 w-4" />
                      </button>
                      <button type="button" aria-label="Move down" disabled={idx === districtOffices.length - 1} onClick={() => move(dist.id, idx + 1)} className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30">
                        <ArrowDown className="h-4 w-4" />
                      </button>
                    </span>
                  </div>
                )}
                <div
                  role={order ? undefined : "button"}
                  tabIndex={order ? undefined : 0}
                  onClick={() => { if (!order) setStaffOffice(dist); }}
                  onKeyDown={(e) => { if (!order && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); setStaffOffice(dist); } }}
                  className={order ? undefined : "cursor-pointer"}
                  title={order ? undefined : `Open the staff list for ${dist.officeName}`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-300 font-mono text-[11px] font-bold text-[#0A192F]">
                      {dist.officeCode}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${
                        dist.officeStatus === "ACTIVE"
                          ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                          : "bg-amber-100 text-amber-900 border border-amber-300"
                      }`}
                    >
                      {dist.officeStatus}
                    </span>
                  </div>
                  <h4 className="font-bold text-sm text-[#0A192F]">
                    |— {dist.officeName}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1">{dist.location}</p>
                  <div className="mt-3 pt-2.5 border-t border-slate-200 space-y-1 text-xs text-slate-600">
                    <div>
                      <strong>Office ID:</strong>{" "}
                      <span className="font-mono">{dist.officeId}</span>
                    </div>
                    <div>
                      <strong>Administrator:</strong>{" "}
                      {dist.officeAdministratorName}
                    </div>
                    <div className="font-semibold text-[#0A192F]">
                      <strong>Assigned Staff:</strong> {dist.staffCount}{" "}
                      member(s) — click to see them
                    </div>
                  </div>
                </div>
                {isSysAdmin && !order && (
                  <div className="mt-3 pt-2 border-t border-slate-200 flex justify-end">
                    <button
                      type="button"
                      onClick={() => openEditModal(dist)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0A192F] hover:underline cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Configure Office
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Staff of one office */}
      {staffOffice && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 overflow-y-auto" onClick={() => setStaffOffice(null)}>
          <div className="bg-white rounded-lg shadow-xl w-full max-w-3xl my-8" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-widest text-[#C5A059]">Office staff</div>
                <h3 className="text-lg font-bold text-[#0A192F]">{staffOffice.officeName}</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  {staffOffice.officeCode} · {staffOffice.location}
                  {staffOffice.officeAdministratorName ? ` · Administrator: ${staffOffice.officeAdministratorName}` : ""}
                </p>
              </div>
              <button type="button" onClick={() => setStaffOffice(null)} className="rounded p-1 text-slate-500 hover:bg-slate-100 cursor-pointer" aria-label="Close">
                <X className="w-5 h-5" />
              </button>
            </div>
            {(() => {
              const members = staffList
                .filter((st) => st.officeId === staffOffice.id)
                .sort((a, b) => a.fullName.localeCompare(b.fullName));
              if (!members.length) {
                return (
                  <p className="px-5 py-8 text-center text-sm text-slate-600">
                    No staff are assigned to this office yet. Add them in Staff Management.
                  </p>
                );
              }
              return (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 text-[11px] uppercase text-slate-600 text-left border-b border-slate-200">
                        <th className="py-2.5 px-4">Name</th>
                        <th className="px-4">Employee ID</th>
                        <th className="px-4">Role</th>
                        <th className="px-4">Position</th>
                        <th className="px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {members.map((st) => (
                        <tr key={st.uid} className="hover:bg-slate-50">
                          <td className="py-2 px-4 font-semibold text-slate-900">{st.fullName}</td>
                          <td className="px-4 font-mono">{st.employeeId}</td>
                          <td className="px-4">{st.role.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</td>
                          <td className="px-4">{st.position || "—"}</td>
                          <td className="px-4">
                            <span className={`px-1.5 py-0.5 rounded border text-[10px] font-bold ${st.status === "ACTIVE" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-amber-50 text-amber-900 border-amber-300"}`}>
                              {st.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="px-4 py-3 text-[11px] text-slate-500 border-t border-slate-100">
                    {members.length} staff member(s). Roles and offices are changed in Staff Management.
                  </p>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Create / Edit Office Modal */}
      {showModal && isSysAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="grims-card-flush max-w-lg w-full p-6 shadow-xl">
            <div className="border-b border-slate-200 pb-3 mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-[#0A192F]" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-[#0A192F]">
                  {editingOfficeId
                    ? `Configure Office (${editingOfficeId})`
                    : "Configure New District Office"}
                </h3>
              </div>
            </div>
            <form onSubmit={handleSaveOffice} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Office Name
                  </label>
                  <input
                    type="text"
                    required
                    value={officeName}
                    onChange={(e) => setOfficeName(e.target.value)}
                    placeholder="e.g. District Office G"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Office Code
                  </label>
                  <input
                    type="text"
                    required
                    value={officeCode}
                    onChange={(e) => setOfficeCode(e.target.value)}
                    placeholder="e.g. GAR-DO-G"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Physical Location / Municipality
                </label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Adentan Municipal — Ritz Junction Commercial Area"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Office Administrator
                  </label>
                  <select
                    value={officeAdminId}
                    onChange={(e) => setOfficeAdminId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="">-- Select Staff Member --</option>
                    {staffList.map((st) => (
                      <option key={st.uid} value={st.uid}>
                        {st.fullName} ({st.employeeId})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                    Operational Status
                  </label>
                  <select
                    value={officeStatus}
                    onChange={(e) =>
                      setOfficeStatus(e.target.value as OfficeStatus)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="MAINTENANCE">MAINTENANCE</option>
                    <option value="INACTIVE">INACTIVE</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded bg-[#0A192F] hover:bg-[#132A4A] text-white text-xs font-semibold cursor-pointer"
                >
                  {submitting ? "Saving..." : "Save Office Configuration"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
