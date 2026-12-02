"use client";

import { useEffect, useState } from "react";

interface OfficeRow {
  office: {
    id: string;
    officeName: string;
    officeType: string;
    officeCode: string;
    location: string;
    officeStatus: string;
    contactPhone: string | null;
  };
  staffCount: number;
}

interface ListResponse {
  ok: boolean;
  items: OfficeRow[];
  total: number;
  message?: string;
}

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: "var(--grims-success)",
  INACTIVE: "var(--grims-ink-tertiary)",
  MAINTENANCE: "var(--grims-warning)",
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

export function OfficesWorkspace() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<OfficeRow | null>(null);

  async function load() {
    setLoading(true);
    const res = await fetch("/api/offices");
    const json = (await res.json()) as ListResponse;
    setData(json);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function createOffice(form: Record<string, string>) {
    const res = await fetch("/api/offices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not create the office.");
      return;
    }
    setNotice(`${json.office.officeName} created.`);
    setCreating(false);
    await load();
  }

  async function saveOffice(id: string, form: Record<string, string>) {
    const res = await fetch("/api/offices", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...form }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not update the office.");
      return;
    }
    setNotice("Office updated.");
    setEditing(null);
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

      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button className="grims-btn-primary" onClick={() => setCreating(true)}>
          New office
        </button>
      </div>

      <div className="grims-card-flush" style={{ overflow: "auto" }}>
        <table className="grims-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Type</th>
              <th>Location</th>
              <th>Staff</th>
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
                <td colSpan={7}>No offices found.</td>
              </tr>
            )}
            {data?.items.map((row) => (
              <tr key={row.office.id}>
                <td>{row.office.officeCode}</td>
                <td>{row.office.officeName}</td>
                <td>{row.office.officeType.replace(/_/g, " ")}</td>
                <td>{row.office.location}</td>
                <td>{row.staffCount}</td>
                <td>
                  <span style={{ color: STATUS_COLORS[row.office.officeStatus] || "var(--grims-ink)", fontWeight: 600 }}>
                    {row.office.officeStatus}
                  </span>
                </td>
                <td>
                  <button className="grims-btn-ghost" onClick={() => setEditing(row)}>
                    Edit
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && <OfficeModal title="New office" onClose={() => setCreating(false)} onSubmit={createOffice} />}
      {editing && (
        <OfficeModal
          title={`Edit — ${editing.office.officeName}`}
          initial={editing.office}
          onClose={() => setEditing(null)}
          onSubmit={(form) => saveOffice(editing.office.id, form)}
        />
      )}
    </div>
  );
}

function OfficeModal({
  title,
  initial,
  onClose,
  onSubmit,
}: {
  title: string;
  initial?: Partial<OfficeRow["office"]>;
  onClose: () => void;
  onSubmit: (form: Record<string, string>) => void;
}) {
  const isEdit = !!initial;
  const [officeName, setOfficeName] = useState(initial?.officeName || "");
  const [officeCode, setOfficeCode] = useState(initial?.officeCode || "");
  const [location, setLocation] = useState(initial?.location || "");
  const [contactPhone, setContactPhone] = useState(initial?.contactPhone || "");
  const [officeStatus, setOfficeStatus] = useState(initial?.officeStatus || "ACTIVE");

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(11,15,23,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
      onClick={onClose}
    >
      <div
        className="grims-card"
        style={{ padding: "1.5rem", width: 400, display: "flex", flexDirection: "column", gap: "0.7rem" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ fontSize: "1.05rem", fontWeight: 600 }}>{title}</h2>
        <label style={labelStyle}>
          Office name
          <input value={officeName} onChange={(e) => setOfficeName(e.target.value)} style={inputStyle} />
        </label>
        {!isEdit && (
          <label style={labelStyle}>
            Office code
            <input value={officeCode} onChange={(e) => setOfficeCode(e.target.value)} placeholder="BR-A" style={inputStyle} />
          </label>
        )}
        <label style={labelStyle}>
          Location
          <input value={location} onChange={(e) => setLocation(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Contact phone
          <input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} style={inputStyle} />
        </label>
        {isEdit && (
          <label style={labelStyle}>
            Status
            <select value={officeStatus} onChange={(e) => setOfficeStatus(e.target.value)} style={inputStyle}>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="MAINTENANCE">Maintenance</option>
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
            onClick={() => onSubmit(isEdit ? { officeName, location, contactPhone, officeStatus } : { officeName, officeCode, location, contactPhone })}
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
