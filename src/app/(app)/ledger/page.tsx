import { headers } from "next/headers";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { resolveTenantFromHeaders } from "@/lib/tenant/resolve";
import { getTenantDbByConnection } from "@/lib/tenant/db";
import { users } from "../../../../db/tenant-schema/schema";
import { eq } from "drizzle-orm";
import { verifySignedSessionToken, SESSION_COOKIE_NAME } from "@/lib/server/crypto-auth";
import { canViewAccountingReports } from "@/lib/tenant/accounting";
import type { SessionUser } from "@/types/database";
import { LedgerWorkspace } from "./LedgerWorkspace";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  const h = await headers();
  const tenant = await resolveTenantFromHeaders(h);
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = token ? verifySignedSessionToken(token) : null;
  if (!payload) redirect("/login");

  const db = getTenantDbByConnection(tenant);
  const [user] = await db.select().from(users).where(eq(users.id, payload.uid)).limit(1);
  if (!user || user.status !== "ACTIVE") redirect("/login");

  return (
    <main style={{ padding: "2rem", background: "var(--grims-bg)", minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: "0.25rem" }}>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 600 }}>Repayment ledger</h1>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <a href="/ledger/clients" className="grims-btn-ghost">
            Clients
          </a>
          <a href="/staff" className="grims-btn-ghost">
            Staff
          </a>
          <a href="/offices" className="grims-btn-ghost">
            Offices
          </a>
          <a href="/documents" className="grims-btn-ghost">
            Documents
          </a>
          {canViewAccountingReports(user as unknown as SessionUser) && (
            <a href="/ledger/gl" className="grims-btn-ghost">
              General Ledger
            </a>
          )}
        </div>
      </div>
      <p style={{ color: "var(--grims-ink-secondary)", marginBottom: "1.5rem", fontSize: "0.9rem" }}>
        Loans, collections and receipts for {user.officeName || "your office"}.
      </p>
      <LedgerWorkspace currentUserRole={user.role} />
    </main>
  );
}
