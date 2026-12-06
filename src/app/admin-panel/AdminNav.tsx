import Link from "next/link";

export function AdminNav({ active }: { active: "overview" | "tenants" | "signups" }) {
  const items: { href: string; label: string; key: typeof active }[] = [
    { href: "/", label: "Overview", key: "overview" },
    { href: "/tenants", label: "Tenants", key: "tenants" },
    { href: "/signups", label: "Signups", key: "signups" },
  ];

  return (
    <nav style={{ display: "flex", gap: "1.25rem", marginBottom: "1.5rem", borderBottom: "1px solid var(--grims-border)", paddingBottom: "0.75rem" }}>
      {items.map((item) => (
        <Link
          key={item.key}
          href={item.href}
          style={{
            fontSize: "0.9rem",
            fontWeight: 600,
            color: active === item.key ? "var(--grims-navy)" : "var(--grims-ink-tertiary)",
            borderBottom: active === item.key ? "2px solid var(--grims-navy)" : "2px solid transparent",
            paddingBottom: "0.5rem",
          }}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
