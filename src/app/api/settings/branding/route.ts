import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { withTenantContext } from "../../../../lib/tenant/resolve";
import { getTenantDb } from "../../../../lib/tenant/db";
import { brandingSettings } from "../../../../../db/tenant-schema/schema";

export const POST = withTenantContext(async (req: Request) => {
  const body = (await req.json()) as {
    companyDisplayName: string;
    logoUrl: string | null;
    primaryColor: string;
    currencyCode: string;
    receiptNumberPrefix: string;
  };

  const db = getTenantDb();
  await db
    .insert(brandingSettings)
    .values({ id: "default", ...body, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: brandingSettings.id,
      set: { ...body, updatedAt: new Date() },
    });

  return NextResponse.json({ status: "ok" });
});
