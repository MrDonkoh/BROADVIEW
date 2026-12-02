import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { verifyWebhookSignature } from "../../../../../lib/billing/paystack";
import { getControlDb, controlSchema } from "../../../../../lib/control/db";
import { provisionTenant } from "../../../../../lib/provisioning/create-tenant";

interface PaystackChargeSuccessEvent {
  event: string;
  data: {
    reference: string;
    amount: number;
    currency: string;
    customer: { email: string };
    metadata?: {
      slug?: string;
      orgName?: string;
      ownerUsername?: string;
      ownerTemporaryPassword?: string;
    };
  };
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-paystack-signature");

  if (!verifyWebhookSignature(rawBody, signature)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 401 });
  }

  const event = JSON.parse(rawBody) as PaystackChargeSuccessEvent;
  const controlDb = getControlDb();

  // Idempotency: Paystack retries webhooks on timeout, so a duplicate
  // delivery of the same reference must be a no-op, not a second tenant.
  const [existing] = await controlDb
    .select()
    .from(controlSchema.payments)
    .where(eq(controlSchema.payments.paystackReference, event.data.reference))
    .limit(1);
  if (existing) {
    return NextResponse.json({ status: "already processed" });
  }

  await controlDb.insert(controlSchema.payments).values({
    paystackReference: event.data.reference,
    amountMinorUnits: event.data.amount,
    currency: event.data.currency,
    status: event.event,
    rawPayload: event,
  });

  if (event.event === "charge.success") {
    const meta = event.data.metadata;
    if (!meta?.slug || !meta.orgName || !meta.ownerUsername || !meta.ownerTemporaryPassword) {
      // Payment succeeded but we're missing the signup details we stashed in
      // metadata when initializing the transaction — surface loudly rather
      // than silently dropping a paid customer's workspace.
      return NextResponse.json(
        { error: "charge.success missing signup metadata; manual provisioning required" },
        { status: 500 }
      );
    }

    await provisionTenant({
      slug: meta.slug,
      name: meta.orgName,
      ownerEmail: event.data.customer.email,
      ownerUsername: meta.ownerUsername,
      ownerTemporaryPassword: meta.ownerTemporaryPassword,
    });
  }

  return NextResponse.json({ status: "ok" });
}
