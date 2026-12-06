import { getControlDb, controlSchema } from "../../../lib/control/db";
import { desc } from "drizzle-orm";
import { TenantStatusButton } from "./TenantStatusButton";
import { ImpersonateButton } from "./ImpersonateButton";
import { AdminNav } from "../AdminNav";

export const dynamic = "force-dynamic";

export default async function TenantsPage() {
  const db = getControlDb();
  const tenants = await db.select().from(controlSchema.tenants).orderBy(desc(controlSchema.tenants.createdAt));

  return (
    <main style={{ padding: "2rem", background: "var(--grims-bg)", minHeight: "100vh" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 600, marginBottom: "1rem" }}>Tenants</h1>
      <AdminNav active="tenants" />
      <table style={{ width: "100%", background: "var(--grims-surface)", borderRadius: "var(--radius-md)" }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "1px solid var(--grims-border)" }}>
            <th style={cellStyle}>Organisation</th>
            <th style={cellStyle}>Slug</th>
            <th style={cellStyle}>Owner email</th>
            <th style={cellStyle}>Status</th>
            <th style={cellStyle}>Created</th>
            <th style={cellStyle}></th>
          </tr>
        </thead>
        <tbody>
          {tenants.map((t) => (
            <tr key={t.id} style={{ borderBottom: "1px solid var(--grims-border-subtle)" }}>
              <td style={cellStyle}>{t.name}</td>
              <td style={cellStyle}>{t.slug}</td>
              <td style={cellStyle}>{t.ownerEmail}</td>
              <td style={cellStyle}>{t.status}</td>
              <td style={cellStyle}>{new Date(t.createdAt).toLocaleDateString()}</td>
              <td style={{ ...cellStyle, display: "flex", gap: "0.5rem" }}>
                <TenantStatusButton tenantId={t.id} currentStatus={t.status} />
                {t.status === "active" && <ImpersonateButton tenantId={t.id} />}
              </td>
            </tr>
          ))}
          {tenants.length === 0 && (
            <tr>
              <td style={cellStyle} colSpan={6}>
                No tenants yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </main>
  );
}

const cellStyle: React.CSSProperties = { padding: "0.75rem 1rem", fontSize: "0.9rem" };
