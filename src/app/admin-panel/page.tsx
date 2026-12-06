import { getControlDb, controlSchema } from "../../lib/control/db";
import { PRICING_PLANS } from "../../lib/shared/pricing-plans";
import { AdminNav } from "./AdminNav";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage() {
  const db = getControlDb();
  const [tenants, signups] = await Promise.all([
    db.select().from(controlSchema.tenants),
    db.select().from(controlSchema.pendingSignups),
  ]);

  const activeTenants = tenants.filter((t) => t.status === "active").length;
  const suspendedTenants = tenants.filter((t) => t.status === "suspended").length;
  const awaitingPayment = signups.filter((s) => s.status === "awaiting_payment").length;

  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);
  const confirmedThisMonth = signups.filter(
    (s) => s.status === "confirmed" && s.confirmedAt && new Date(s.confirmedAt) >= startOfMonth
  );
  const priceByPlan = new Map(PRICING_PLANS.map((p) => [p.code, p.priceGhs]));
  const revenueThisMonth = confirmedThisMonth.reduce((sum, s) => sum + (priceByPlan.get(s.planCode) ?? 0), 0);

  const stats = [
    { label: "Total tenants", value: tenants.length },
    { label: "Active", value: activeTenants },
    { label: "Suspended", value: suspendedTenants },
    { label: "Awaiting payment", value: awaitingPayment },
    { label: "Confirmed this month", value: confirmedThisMonth.length },
    { label: "Revenue this month (GH₵)", value: revenueThisMonth },
  ];

  return (
    <main style={{ padding: "2rem", background: "var(--grims-bg)", minHeight: "100vh" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 600, marginBottom: "1rem" }}>Admin overview</h1>
      <AdminNav active="overview" />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "1rem" }}>
        {stats.map((s) => (
          <div
            key={s.label}
            style={{
              background: "var(--grims-surface)",
              borderRadius: "var(--radius-md)",
              padding: "1.25rem",
              boxShadow: "var(--shadow-sm)",
            }}
          >
            <div style={{ fontSize: "0.78rem", color: "var(--grims-ink-tertiary)", textTransform: "uppercase", letterSpacing: "0.03em" }}>
              {s.label}
            </div>
            <div style={{ fontSize: "1.8rem", fontWeight: 700, color: "var(--grims-ink)", marginTop: "0.3rem" }}>{s.value}</div>
          </div>
        ))}
      </div>
    </main>
  );
}
