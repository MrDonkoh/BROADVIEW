"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function TenantStatusButton({
  tenantId,
  currentStatus,
}: {
  tenantId: string;
  currentStatus: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const nextStatus = currentStatus === "suspended" ? "active" : "suspended";
  if (currentStatus !== "active" && currentStatus !== "suspended") return null;

  async function toggle() {
    setBusy(true);
    try {
      await fetch(`/api/admin/tenants/${tenantId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={toggle}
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
      {nextStatus === "suspended" ? "Suspend" : "Reactivate"}
    </button>
  );
}
