import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { withTenantContext } from "../../../../lib/tenant/resolve";
import { getTenantDb } from "../../../../lib/tenant/db";
import { brandingSettings } from "../../../../../db/tenant-schema/schema";

export const POST = withTenantContext(async (req: Request) => {
  const rawBody = (await req.json()) as {
    companyDisplayName: string;
    logoUrl: string | null;
    primaryColor: string;
    currencyCode: string;
    receiptNumberPrefix: string;
    maxClientExposureGhs?: number | string | null;
  };

  // Empty string or missing = no cap configured (null), never a silent 0.
  const rawCap = rawBody.maxClientExposureGhs;
  const parsedCap = rawCap === "" || rawCap == null ? null : Number(rawCap);
  const maxClientExposureGhs = parsedCap != null && Number.isFinite(parsedCap) ? String(parsedCap) : null;

  const body = {
    companyDisplayName: rawBody.companyDisplayName,
    logoUrl: rawBody.logoUrl,
    primaryColor: rawBody.primaryColor,
    currencyCode: rawBody.currencyCode,
    receiptNumberPrefix: rawBody.receiptNumberPrefix,
    maxClientExposureGhs,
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
