"use client";

import { useEffect, useState } from "react";

interface DocumentRow {
  document: {
    id: string;
    category: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    status: string;
    relatedClientId: string | null;
    relatedLoanId: string | null;
    createdAt: string;
  };
  office: { id: string; officeName: string };
}

interface ListResponse {
  ok: boolean;
  items: DocumentRow[];
  total: number;
  message?: string;
}

const STATUS_COLORS: Record<string, string> = {
  PENDING_REVIEW: "var(--grims-warning)",
  APPROVED: "var(--grims-success)",
  REJECTED: "var(--grims-danger)",
  QUARANTINED: "var(--grims-danger)",
};

const CATEGORIES = ["KYC_ID", "LOAN_AGREEMENT", "COLLATERAL", "OTHER"];

const inputStyle: React.CSSProperties = {
  display: "block",
  width: "100%",
  marginTop: "0.3rem",
  padding: "0.55rem 0.7rem",
  borderRadius: "var(--radius-sm)",
  border: "1px solid var(--grims-border)",
};
const labelStyle: React.CSSProperties = { fontSize: "0.85rem", color: "var(--grims-ink-secondary)" };

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      // strip the "data:<mime>;base64," prefix FileReader adds
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function DocumentsWorkspace() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [status, setStatus] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  async function load() {
    setLoading(true);
    const sp = new URLSearchParams();
    if (status !== "ALL") sp.set("status", status);
    const res = await fetch(`/api/documents?${sp.toString()}`);
    const json = (await res.json()) as ListResponse;
    setData(json);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  async function upload(form: { file: File; category: string; clientId: string; loanId: string }) {
    const base64Content = await fileToBase64(form.file);
    const res = await fetch("/api/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: form.file.name,
        mimeType: form.file.type,
        base64Content,
        category: form.category,
        clientId: form.clientId || null,
        loanId: form.loanId || null,
      }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not upload the document.");
      return;
    }
    setNotice(
      json.document.status === "QUARANTINED"
        ? `${json.document.fileName} was quarantined by the security scan and is not accessible until reviewed.`
        : `${json.document.fileName} uploaded — pending authorization.`
    );
    setUploading(false);
    await load();
  }

  async function decide(documentId: string, decision: "APPROVE" | "REJECT") {
    const res = await fetch(`/api/documents/${documentId}/quarantine`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision }),
    });
    const json = await res.json();
    if (!json.ok) {
      setNotice(json.message || "Could not record the decision.");
      return;
    }
    setNotice(`Document ${decision === "APPROVE" ? "approved" : "rejected"}.`);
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

      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
        <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ ...inputStyle, width: "auto", marginTop: 0 }}>
          <option value="ALL">All statuses</option>
          <option value="PENDING_REVIEW">Pending review</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="QUARANTINED">Quarantined</option>
        </select>
        <div style={{ flex: 1 }} />
        <button className="grims-btn-primary" onClick={() => setUploading(true)}>
          Upload document
        </button>
      </div>

      <div className="grims-card-flush" style={{ overflow: "auto" }}>
        <table className="grims-table" style={{ width: "100%" }}>
          <thead>
            <tr>
              <th>File</th>
              <th>Category</th>
              <th>Office</th>
              <th>Size</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={6}>Loading…</td>
              </tr>
            )}
            {!loading && data?.items.length === 0 && (
              <tr>
                <td colSpan={6}>No documents found.</td>
              </tr>
            )}
            {data?.items.map((row) => (
              <tr key={row.document.id}>
                <td>
                  <a href={`/api/documents/${row.document.id}/file`} target="_blank" rel="noreferrer">
                    {row.document.fileName}
                  </a>
                </td>
                <td>{row.document.category.replace("_", " ")}</td>
                <td>{row.office.officeName}</td>
                <td>{(row.document.sizeBytes / 1024).toFixed(1)} KB</td>
                <td>
                  <span style={{ color: STATUS_COLORS[row.document.status] || "var(--grims-ink)", fontWeight: 600 }}>
                    {row.document.status.replace("_", " ")}
                  </span>
                </td>
                <td style={{ display: "flex", gap: "0.4rem" }}>
                  {row.document.status === "PENDING_REVIEW" && (
                    <>
                      <button className="grims-btn-ghost" onClick={() => decide(row.document.id, "APPROVE")}>
                        Approve
                      </button>
                      <button className="grims-btn-ghost" onClick={() => decide(row.document.id, "REJECT")}>
                        Reject
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {uploading && <UploadModal onClose={() => setUploading(false)} onSubmit={upload} />}
    </div>
  );
}

function UploadModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (form: { file: File; category: string; clientId: string; loanId: string }) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [clientId, setClientId] = useState("");
  const [loanId, setLoanId] = useState("");
  const [submitting, setSubmitting] = useState(false);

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
        <h2 style={{ fontSize: "1.05rem", fontWeight: 600 }}>Upload document</h2>
        <label style={labelStyle}>
          File
          <input type="file" onChange={(e) => setFile(e.target.files?.[0] || null)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Category
          <select value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.replace("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <label style={labelStyle}>
          Related client ID (optional)
          <input value={clientId} onChange={(e) => setClientId(e.target.value)} style={inputStyle} />
        </label>
        <label style={labelStyle}>
          Related loan ID (optional)
          <input value={loanId} onChange={(e) => setLoanId(e.target.value)} style={inputStyle} />
        </label>
        <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}>
          <button className="grims-btn-ghost" onClick={onClose} style={{ flex: 1 }}>
            Cancel
          </button>
          <button
            className="grims-btn-primary"
            style={{ flex: 1 }}
            disabled={!file || submitting}
            onClick={async () => {
              if (!file) return;
              setSubmitting(true);
              await onSubmit({ file, category, clientId, loanId });
              setSubmitting(false);
            }}
          >
            {submitting ? "Uploading…" : "Upload"}
          </button>
        </div>
      </div>
    </div>
  );
}
