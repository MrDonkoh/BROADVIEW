import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import crypto from "crypto";
import { getControlDb, controlSchema } from "../../../../lib/control/db";

export async function POST(req: NextRequest) {
  const body = await req.json();
  const { orgName, slug, email, planCode } = body as {
    orgName?: string;
    slug?: string;
    email?: string;
    planCode?: string;
  };

  if (!orgName || !slug || !email || !planCode) {
    return NextResponse.json({ error: "orgName, slug, email and planCode are required" }, { status: 400 });
  }
  if (!/^[a-z0-9-]{3,32}$/.test(slug)) {
    return NextResponse.json(
      { error: "slug must be 3-32 lowercase letters, numbers or hyphens" },
      { status: 400 }
    );
  }

  const controlDb = getControlDb();

  const [existingTenant] = await controlDb
    .select()
    .from(controlSchema.tenants)
    .where(eq(controlSchema.tenants.slug, slug))
    .limit(1);
  if (existingTenant) {
    return NextResponse.json({ error: `"${slug}" is already taken` }, { status: 409 });
  }

  const [plan] = await controlDb
    .select()
    .from(controlSchema.plans)
    .where(eq(controlSchema.plans.code, planCode))
    .limit(1);
  if (!plan) {
    return NextResponse.json({ error: `Unknown plan "${planCode}"` }, { status: 400 });
  }

  const [existingPending] = await controlDb
    .select()
    .from(controlSchema.pendingSignups)
    .where(eq(controlSchema.pendingSignups.slug, slug))
    .limit(1);
  if (existingPending && existingPending.status === "awaiting_payment") {
    return NextResponse.json({ error: `"${slug}" already has a signup awaiting payment` }, { status: 409 });
  }

  const ownerUsername = "owner";
  const ownerTemporaryPassword = crypto.randomBytes(9).toString("base64url");
  const reference = `bv_${slug}_${Date.now()}`;

  // No business-registered payment processor account yet (Paystack/Flutterwave
  // both require KYC), so checkout doesn't charge anything here: the customer
  // pays manually via momo/bank transfer quoting `reference`, and a super
  // admin confirms it in /admin-panel/signups, which provisions the tenant.
  await controlDb.insert(controlSchema.pendingSignups).values({
    slug,
    orgName,
    ownerEmail: email,
    planCode,
    reference,
    ownerUsername,
    ownerTemporaryPassword,
  });

  return NextResponse.json({
    reference,
    planName: plan.name,
    priceGhs: plan.priceMinorUnits / 100,
  });
}
