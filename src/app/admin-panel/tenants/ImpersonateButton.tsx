"use client";

import { useState } from "react";

export function ImpersonateButton({ tenantId }: { tenantId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function viewAsTenant() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/tenants/${tenantId}/impersonate`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not open workspace");
        return;
      }
      window.location.href = data.url;
    } finally {
      setBusy(false);
    }
  }

  return (
    <span>
      <button
        onClick={viewAsTenant}
        disabled={busy}
        style={{
          background: "transparent",
          border: "1px solid var(--grims-border-strong)",
          borderRadius: "var(--radius-sm)",
          padding: "0.3rem 0.6rem",
          fontSize: "0.8rem",
          cursor: busy ? "default" : "pointer",
        }}
      >
        {busy ? "Opening…" : "View as tenant"}
      </button>
      {error && <span style={{ color: "var(--grims-danger)", fontSize: "0.78rem", marginLeft: "0.5rem" }}>{error}</span>}
    </span>
  );
}
