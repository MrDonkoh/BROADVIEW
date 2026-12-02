import { headers } from "next/headers";
import { eq } from "drizzle-orm";
import { resolveTenantFromHeaders } from "../../../../lib/tenant/resolve";
import { getTenantDbByConnection } from "../../../../lib/tenant/db";
import { brandingSettings } from "../../../../../db/tenant-schema/schema";
import { BrandingForm } from "./BrandingForm";

export const dynamic = "force-dynamic";

export default async function BrandingSettingsPage() {
  const tenant = await resolveTenantFromHeaders(await headers());
  const db = getTenantDbByConnection(tenant);
  const [branding] = await db.select().from(brandingSettings).where(eq(brandingSettings.id, "default")).limit(1);

  return (
    <main style={{ padding: "2rem", background: "var(--grims-bg)", minHeight: "100vh" }}>
      <h1 style={{ fontSize: "1.5rem", fontWeight: 600, marginBottom: "1.5rem" }}>Branding &amp; settings</h1>
      <BrandingForm initial={branding} />
    </main>
  );
}
