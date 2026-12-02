"use client";

import { useEffect, useState } from "react";

interface StaffRow {
  staff: {
    id: string;
    username: string;
    fullName: string;
    employeeId: string;
    officeId: string;
    position: string | null;
    role: string;
    status: string;
    isRegionalAuthorizer: boolean;
    authorizerSlot: number | null;
  };
  office: { id: string; officeName: string };
}

interface ListResponse {
  ok: boolean;
  items: StaffRow[];
  total: number;
  message?: string;
}

interface OfficeOption {
  office: { id: string; officeName: string };
}

const ROLE_OPTIONS = [
  "SYSTEM_ADMIN",
  "REGIONAL_AUTHORIZER",
  "DISTRICT_ADMIN",
  "REGIONAL_MONITORING_OFFICER",
  "ACCOUNTS_OFFICER",
  "DISTRICT_OFFICER",
  "FIELD_OFFICER",
  "READ_ONLY_STAFF",
];

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "var(--grims-success)",
  SUSPENDED: "var(--grims-warning)",
  LOCKED: "var(--grims-danger)",
};

const inputStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginTop: "0.3rem",
  padding: "0.55rem 0.7rem",
  borderRadius: "var(--radius-sm)",
  border: "1px solid var(--grims-border)",
};
const labelStyle: React.CSSProperties = { fontSize: "0.85rem", color: "var(--grims-ink-secondary)" };

export function StaffWorkspace() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [offices, setOffices] = useState<OfficeOption[]>([]);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<StaffRow | null>(null);
  const [tempPassword, setTempPassword] = useState<{ username: string; password: string } | null>(null);

  async function load() {
    setLoading(true);
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    const res = await fetch(`/api/staff?${sp.toString()}`);
    const json = (await res.json()) as ListResponse;
    setData(json);
    setLoading(false);
  }

  useEffect(() => {
    load();
    fetch("/api/offices")
      .then((r) => r.json())
      .then((j) => j.ok && setOffices(j.items));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    await load();
  }

  async function createStaff(form: Record<string, string>) {
    const res = await fetch("/api/staff", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not create the staff account.");
      return;
    }
    setCreating(false);
    setTempPassword({ username: json.staff.username, password: json.temporaryPassword });
    await load();
  }

  async function saveStaff(id: string, form: Record<string, string>) {
    const res = await fetch("/api/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...form }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not update the staff account.");
      return;
    }
    setNotice("Staff account updated.");
    setEditing(null);
    await load();
  }

  async function resetPassword(row: StaffRow) {
    const res = await fetch("/api/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: row.staff.id, action: "reset-password" }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not reset the password.");
      return;
    }
    setTempPassword({ username: json.staff.username, password: json.temporaryPassword });
  }

  async function deactivate(row: StaffRow) {
    const res = await fetch("/api/staff", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: row.staff.id, action: "deactivate" }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not deactivate the account.");
      return;
    }
    setNotice(`${row.staff.fullName} deactivated.`);
    await load();
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      {notice && (
        <div
          style={{
            background: "var(--grims-gold-muted)",
            border: "1px solid var(--grims-border)",
            borderRadius: "var(--radius-sm)",
            padding: "0.6rem 0.9rem",
            fontSize: "0.85rem",
          }}
        >
          {notice}
        </div>
      )}

      <div style={{ display: "flex", gap: "0.5rem" }}>
        <form onSubmit={onSearchSubmit} style={{ display: "flex", gap: "0.5rem", flex: 1 }}>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, username or employee ID"
            style={{ flex: 1, padding: "0.55rem 0.8rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          />
          <button className="grims-btn-primary" type="submit">
            Search
          </button>
        </form>
        <button className="grims-btn-primary" onClick={() => setCreating(true)}>
          New staff
        </button>
      </div>

      <div className="grims-card-flush" style={{ overflow: "auto" }}>
        <table className="grims-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Username</th>
              <th>Name</th>
              <th>Employee ID</th>
              <th>Office</th>
              <th>Role</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={7}>Loading…</td>
              </tr>
            )}
            {!loading && data?.items.length === 0 && (
              <tr>
                <td colSpan={7}>No staff found.</td>
              </tr>
            )}
            {data?.items.map((row) => (
              <tr key={row.staff.id}>
                <td>{row.staff.username}</td>
                <td>{row.staff.fullName}</td>
                <td>{row.staff.employeeId}</td>
                <td>{row.office.officeName}</td>
                <td>
                  {row.staff.role.replace(/_/g, " ")}
                  {row.staff.isRegionalAuthorizer ? ` (slot ${row.staff.authorizerSlot})` : ""}
                </td>
                <td>
                  <span style={{ color: STATUS_COLORS[row.staff.status] || "var(--grims-ink)", fontWeight: 600 }}>
                    {row.staff.status}
                  </span>
                </td>
                <td style={{ display: "flex", gap: "0.4rem" }}>
                  <button className="grims-btn-ghost" onClick={() => setEditing(row)}>
                    Edit
                  </button>
                  <button className="grims-btn-ghost" onClick={() => resetPassword(row)}>
                    Reset password
                  </button>
                  {row.staff.status === "ACTIVE" && (
                    <button className="grims-btn-ghost" onClick={() => deactivate(row)}>
                      Deactivate
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && <StaffModal title="New staff account" offices={offices} onClose={() => setCreating(false)} onSubmit={createStaff} />}
      {editing && (
        <StaffModal
          title={`Edit — ${editing.staff.fullName}`}
          offices={offices}
          initial={editing.staff}
          onClose={() => setEditing(null)}
          onSubmit={(form) => saveStaff(editing.staff.id, form)}
        />
      )}
      {tempPassword && (
        <div
          style={{ position: "fixed", inset: 0, background: "rgba(11,15,23,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
          onClick={() => setTempPassword(null)}
        >
          <div className="grims-card" style={{ padding: "1.5rem", width: 380 }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: "1.05rem", fontWeight: 600, marginBottom: "0.6rem" }}>Temporary password</h2>
            <p style={{ fontSize: "0.85rem", color: "var(--grims-ink-secondary)", marginBottom: "0.6rem" }}>
              Give this to <strong>{tempPassword.username}</strong> now — it will not be shown again. They must change it on first sign-in.
            </p>
            <div
              style={{
                fontFamily: "monospace",
                fontSize: "1.1rem",
                fontWeight: 700,
                padding: "0.7rem",
                background: "var(--grims-bg)",
                borderRadius: "var(--radius-sm)",
                border: "1px solid var(--grims-border)",
                textAlign: "center",
                marginBottom: "0.8rem",
              }}
            >
              {tempPassword.password}
            </div>
            <button className="grims-btn-primary" style={{ width: "100%" }} onClick={() => setTempPassword(null)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function StaffModal({
  title,
  offices,
  initial,
  onClose,
  onSubmit,
}: {
  title: string;
  offices: OfficeOption[];
  initial?: Partial<StaffRow["staff"]>;
  onClose: () => void;
  onSubmit: (form: Record<string, string>) => void;
}) {
  const isEdit = !!initial;
  const [username, setUsername] = useState(initial?.username || "");
  const [fullName, setFullName] = useState(initial?.fullName || "");
  const [employeeId, setEmployeeId] = useState(initial?.employeeId || "");
  const [officeId, setOfficeId] = useState(initial?.officeId || offices[0]?.office.id || "");
  const [position, setPosition] = useState(initial?.position || "");
  const [role, setRole] = useState(initial?.role || "FIELD_OFFICER");
  const [authorizerSlot, setAuthorizerSlot] = useState(String(initial?.authorizerSlot || 1));
  const [status, setStatus] = useState(initial?.status || "ACTIVE");

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(11,15,23,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
      onClick={onClose}
    >
      <div
        className="grims-card"
        style={{ padding: "1.5rem", width: 420, maxHeight: "85vh", overflow: "auto", display: "flex", flexDirection: "column", gap: "0.7rem" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ fontSize: "1.05rem", fontWeight: 600 }}>{title}</h2>
        {!isEdit && (
          <>
            <label style={labelStyle}>
              Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="firstname.lastname" style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Full name
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Employee ID
              <input value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} style={inputStyle} />
            </label>
          </>
        )}
        <label style={labelStyle}>
          Position
          <input value={position} onChange={(e) => setPosition(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Office
          <select value={officeId} onChange={(e) => setOfficeId(e.target.value)} style={inputStyle}>
            {offices.map((o) => (
              <option key={o.office.id} value={o.office.id}>
                {o.office.officeName}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value)} style={inputStyle}>
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r.replace(/_/g, " ")}
              </option>
            ))}
          </select>
        </label>
        {role === "REGIONAL_AUTHORIZER" && (
          <label style={labelStyle}>
            Authorizer slot
            <select value={authorizerSlot} onChange={(e) => setAuthorizerSlot(e.target.value)} style={inputStyle}>
              <option value="1">1</option>
              <option value="2">2</option>
              <option value="3">3</option>
            </select>
          </label>
        )}
        {isEdit && (
          <label style={labelStyle}>
            Status
            <select value={status} onChange={(e) => setStatus(e.target.value)} style={inputStyle}>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="LOCKED">Locked</option>
            </select>
          </label>
        )}
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
          <button className="grims-btn-ghost" onClick={onClose} style={{ flex: 1 }}>
            Cancel
          </button>
          <button
            className="grims-btn-primary"
            style={{ flex: 1 }}
            onClick={() =>
              onSubmit(
                isEdit
                  ? { role, officeId, position, status, authorizerSlot }
                  : { username, fullName, employeeId, officeId, position, role, authorizerSlot }
              )
            }
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
