"use client";

import { useEffect, useState } from "react";

interface ClientRow {
  client: {
    id: string;
    clientCode: string;
    fullName: string;
    phone: string;
    contactPerson: string | null;
    gender: string | null;
    tradeSector: string | null;
    guarantorName: string | null;
    guarantorPhone: string | null;
    groupId: string | null;
    location: string | null;
    kycStatus: string;
    status: string;
  };
  office: { id: string; officeName: string };
  group: { id: string; groupName: string } | null;
}

interface ListResponse {
  ok: boolean;
  items: ClientRow[];
  total: number;
  message?: string;
}

interface LoanProduct {
  id: string;
  productName: string;
  defaultInterestRatePerMonthPct: string;
  maxTenureMonths: number;
}

const KYC_COLORS: Record<string, string> = {
  VERIFIED: "var(--grims-success)",
  PENDING: "var(--grims-warning)",
  REJECTED: "var(--grims-danger)",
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

export function ClientsWorkspace() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ClientRow | null>(null);
  const [loaningFor, setLoaningFor] = useState<ClientRow | null>(null);
  const [products, setProducts] = useState<LoanProduct[]>([]);

  async function load() {
    setLoading(true);
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    const res = await fetch(`/api/ledger/clients?${sp.toString()}`);
    const json = (await res.json()) as ListResponse;
    setData(json);
    setLoading(false);
  }

  useEffect(() => {
    load();
    fetch("/api/ledger/reference")
      .then((r) => r.json())
      .then((j) => j.ok && setProducts(j.products));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function onSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    await load();
  }

  async function createClient(form: Record<string, string>) {
    const res = await fetch("/api/ledger/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not register the client.");
      return;
    }
    setNotice(`${json.client.fullName} registered as ${json.client.clientCode}.`);
    setCreating(false);
    await load();
  }

  async function saveClient(id: string, form: Record<string, string>) {
    const res = await fetch(`/api/ledger/clients/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not update the client.");
      return;
    }
    setNotice("Client updated.");
    setEditing(null);
    await load();
  }

  async function createLoan(clientId: string, form: { productId: string; principalAmountGhs: number; ratePerMonthPct: number; tenureMonths: number }) {
    const res = await fetch("/api/ledger/loans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, ...form }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not create the loan.");
      return;
    }
    setNotice(`Loan ${json.loan.loanNumber} created — approve and disburse it from the ledger to start collecting.`);
    setLoaningFor(null);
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
            placeholder="Search by name, client code or phone"
            style={{ flex: 1, padding: "0.55rem 0.8rem", borderRadius: "var(--radius-sm)", border: "1px solid var(--grims-border)" }}
          />
          <button className="grims-btn-primary" type="submit">
            Search
          </button>
        </form>
        <button className="grims-btn-primary" onClick={() => setCreating(true)}>
          New client
        </button>
      </div>

      <div className="grims-card-flush" style={{ overflow: "auto" }}>
        <table className="grims-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>Client #</th>
              <th>Name</th>
              <th>Phone</th>
              <th>Group</th>
              <th>KYC</th>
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
                <td colSpan={7}>No clients found.</td>
              </tr>
            )}
            {data?.items.map((row) => (
              <tr key={row.client.id}>
                <td>{row.client.clientCode}</td>
                <td>{row.client.fullName}</td>
                <td>{row.client.phone}</td>
                <td>{row.group?.groupName || "—"}</td>
                <td>
                  <span style={{ color: KYC_COLORS[row.client.kycStatus] || "var(--grims-ink)", fontWeight: 600 }}>
                    {row.client.kycStatus}
                  </span>
                </td>
                <td>{row.client.status}</td>
                <td style={{ display: "flex", gap: "0.4rem" }}>
                  <button className="grims-btn-ghost" onClick={() => setEditing(row)}>
                    Edit
                  </button>
                  <button className="grims-btn-ghost" onClick={() => setLoaningFor(row)}>
                    New loan
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && <ClientModal title="Register client" onClose={() => setCreating(false)} onSubmit={createClient} />}
      {editing && (
        <ClientModal
          title={`Edit — ${editing.client.fullName}`}
          initial={editing.client}
          onClose={() => setEditing(null)}
          onSubmit={(form) => saveClient(editing.client.id, form)}
        />
      )}
      {loaningFor && (
        <LoanModal
          client={loaningFor}
          products={products}
          onClose={() => setLoaningFor(null)}
          onSubmit={(form) => createLoan(loaningFor.client.id, form)}
        />
      )}
    </div>
  );
}

function ClientModal({
  title,
  initial,
  onClose,
  onSubmit,
}: {
  title: string;
  initial?: Partial<ClientRow["client"]>;
  onClose: () => void;
  onSubmit: (form: Record<string, string>) => void;
}) {
  const [fullName, setFullName] = useState(initial?.fullName || "");
  const [phone, setPhone] = useState(initial?.phone || "");
  const [contactPerson, setContactPerson] = useState(initial?.contactPerson || "");
  const [tradeSector, setTradeSector] = useState(initial?.tradeSector || "");
  const [guarantorName, setGuarantorName] = useState(initial?.guarantorName || "");
  const [guarantorPhone, setGuarantorPhone] = useState(initial?.guarantorPhone || "");
  const [location, setLocation] = useState(initial?.location || "");
  const [kycStatus, setKycStatus] = useState(initial?.kycStatus || "PENDING");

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
        <label style={labelStyle}>
          Full name
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Phone
          <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0241234567" style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Contact person (optional)
          <input value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Trade / business sector
          <input value={tradeSector} onChange={(e) => setTradeSector(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Guarantor name
          <input value={guarantorName} onChange={(e) => setGuarantorName(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Guarantor phone
          <input value={guarantorPhone} onChange={(e) => setGuarantorPhone(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Location
          <input value={location} onChange={(e) => setLocation(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          KYC status
          <select value={kycStatus} onChange={(e) => setKycStatus(e.target.value)} style={inputStyle}>
            <option value="PENDING">Pending</option>
            <option value="VERIFIED">Verified</option>
            <option value="REJECTED">Rejected</option>
          </select>
        </label>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
          <button className="grims-btn-ghost" onClick={onClose} style={{ flex: 1 }}>
            Cancel
          </button>
          <button
            className="grims-btn-primary"
            style={{ flex: 1 }}
            onClick={() =>
              onSubmit({ fullName, phone, contactPerson, tradeSector, guarantorName, guarantorPhone, location, kycStatus })
            }
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}

function LoanModal({
  client,
  products,
  onClose,
  onSubmit,
}: {
  client: ClientRow;
  products: LoanProduct[];
  onClose: () => void;
  onSubmit: (form: { productId: string; principalAmountGhs: number; ratePerMonthPct: number; tenureMonths: number }) => void;
}) {
  const [productId, setProductId] = useState(products[0]?.id || "");
  const [principal, setPrincipal] = useState("");
  const [rate, setRate] = useState(products[0]?.defaultInterestRatePerMonthPct || "2");
  const [tenure, setTenure] = useState(String(products[0]?.maxTenureMonths || 6));

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(11,15,23,0.4)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50 }}
      onClick={onClose}
    >
      <div
        className="grims-card"
        style={{ padding: "1.5rem", width: 380, display: "flex", flexDirection: "column", gap: "0.7rem" }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={{ fontSize: "1.05rem", fontWeight: 600 }}>New loan — {client.client.fullName}</h2>
        <label style={labelStyle}>
          Product
          <select
            value={productId}
            onChange={(e) => {
              const p = products.find((x) => x.id === e.target.value);
              setProductId(e.target.value);
              if (p) {
                setRate(p.defaultInterestRatePerMonthPct);
                setTenure(String(p.maxTenureMonths));
              }
            }}
            style={inputStyle}
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.productName}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Principal (GH₵)
          <input type="number" value={principal} onChange={(e) => setPrincipal(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Rate per month (%)
          <input type="number" value={rate} onChange={(e) => setRate(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Tenure (months)
          <input type="number" value={tenure} onChange={(e) => setTenure(e.target.value)} style={inputStyle} />
        </label>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
          <button className="grims-btn-ghost" onClick={onClose} style={{ flex: 1 }}>
            Cancel
          </button>
          <button
            className="grims-btn-primary"
            style={{ flex: 1 }}
            onClick={() =>
              onSubmit({
                productId,
                principalAmountGhs: Number(principal),
                ratePerMonthPct: Number(rate),
                tenureMonths: Number(tenure),
              })
            }
          >
            Create loan application
          </button>
        </div>
      </div>
    </div>
  );
}
