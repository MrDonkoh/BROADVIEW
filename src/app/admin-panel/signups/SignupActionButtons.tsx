"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function SignupActionButtons({ signupId }: { signupId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(action: "confirm" | "reject") {
    if (action === "reject" && !window.confirm("Reject this signup? The slug will be freed up.")) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/signups/${signupId}/${action}`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Something went wrong");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
      <button onClick={() => act("confirm")} disabled={busy} style={confirmStyle(busy)}>
        Confirm & provision
      </button>
      <button onClick={() => act("reject")} disabled={busy} style={rejectStyle(busy)}>
        Reject
      </button>
      {error && <span style={{ color: "var(--grims-danger)", fontSize: "0.78rem" }}>{error}</span>}
    </div>
  );
}

function confirmStyle(busy: boolean): React.CSSProperties {
  return {
    background: "var(--grims-navy)",
    color: "white",
    border: "none",
    borderRadius: "var(--radius-sm)",
    padding: "0.35rem 0.7rem",
    fontSize: "0.8rem",
    fontWeight: 600,
    cursor: busy ? "default" : "pointer",
    opacity: busy ? 0.7 : 1,
  };
}

function rejectStyle(busy: boolean): React.CSSProperties {
  return {
    background: "transparent",
    border: "1px solid var(--grims-border-strong)",
    borderRadius: "var(--radius-sm)",
    padding: "0.35rem 0.7rem",
    fontSize: "0.8rem",
    cursor: busy ? "default" : "pointer",
  };
}
