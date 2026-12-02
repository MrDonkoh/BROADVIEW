import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { verifyWebhookSignature } from "../../../../../lib/billing/paystack";
import { getControlDb, controlSchema } from "../../../../../lib/control/db";
import { provisionTenant } from "../../../../../lib/provisioning/create-tenant";
import { getTenantDbByConnection } from "../../../../../lib/tenant/db";
import { users as tenantUsers } from "../../../../../../db/tenant-schema/schema";
import { recordPayment, sendReceiptSms, type CollectionMethod } from "../../../../../lib/tenant/ledger";
import type { SessionUser } from "../../../../../types/database";

interface ProvisioningMetadata {
  slug?: string;
  orgName?: string;
  ownerUsername?: string;
  ownerTemporaryPassword?: string;
}

interface LedgerCollectionMetadata {
  kind?: "ledger_collection";
  tenantSlug?: string;
  loanId?: string;
  collectedById?: string;
  momoProvider?: string;
  momoPhone?: string;
}

interface PaystackChargeSuccessEvent {
  event: string;
  data: {
    reference: string;
    amount: number;
    currency: string;
    customer: { email: string };
    metadata?: ProvisioningMetadata & LedgerCollectionMetadata;
  };
}

/**
 * Handles a confirmed ledger collection paid via Paystack mobile money.
 * The charge was initiated by POST /api/ledger/mobile-money/charge, which
 * stashed `{ kind: "ledger_collection", tenantSlug, loanId, collectedById }`
 * in the transaction metadata (a webhook has no hostname to resolve a
 * tenant from, so the slug travels in metadata instead and is looked up
 * directly against the control DB).
 */
async function handleLedgerCollection(meta: LedgerCollectionMetadata, reference: string, amountMinorUnits: number) {
  if (!meta.tenantSlug || !meta.loanId || !meta.collectedById) {
    return NextResponse.json(
      { error: "ledger_collection charge.success missing tenantSlug/loanId/collectedById metadata" },
      { status: 500 }
    );
  }

  const controlDb = getControlDb();
  const [tenant] = await controlDb
    .select()
    .from(controlSchema.tenants)
    .where(eq(controlSchema.tenants.slug, meta.tenantSlug))
    .limit(1);
  if (!tenant) {
    return NextResponse.json({ error: `No tenant registered for slug "${meta.tenantSlug}"` }, { status: 500 });
  }

  const tenantDb = getTenantDbByConnection({ dbName: tenant.dbName, dbHost: tenant.dbHost, dbPort: tenant.dbPort });

  // recordPayment's office-scoping check (canAccessOfficeRecord) needs the
  // collecting officer's REAL officeId/role/authorizer fields, not a stub —
  // a webhook has no session, so rebuild the actor from their user row.
  const [officerRow] = await tenantDb.select().from(tenantUsers).where(eq(tenantUsers.id, meta.collectedById)).limit(1);
  if (!officerRow) {
    return NextResponse.json({ error: `No tenant user ${meta.collectedById} found for ledger collection` }, { status: 500 });
  }
  const actor: SessionUser = {
    uid: officerRow.id,
    username: officerRow.username,
    fullName: officerRow.fullName,
    employeeId: officerRow.employeeId,
    officeId: officerRow.officeId ?? "",
    officeName: officerRow.officeName ?? "",
    position: officerRow.position ?? "",
    role: officerRow.role as SessionUser["role"],
    status: officerRow.status as SessionUser["status"],
    isRegionalAuthorizer: officerRow.isRegionalAuthorizer,
    authorizerSlot: officerRow.authorizerSlot as SessionUser["authorizerSlot"],
    authorizerTitle: officerRow.authorizerTitle,
    mustChangePassword: officerRow.mustChangePassword,
  };

  const result = await recordPayment(tenantDb, actor, {
    loanId: meta.loanId,
    amountGhs: amountMinorUnits / 100,
    method: "MOMO" as CollectionMethod,
    momoProvider: meta.momoProvider ?? null,
    momoReference: null,
    paystackReference: reference,
    officerSignatureRef: "paystack-mobile-money-confirmed",
  });

  if (!result.ok) {
    // collections.paystack_reference is UNIQUE, so a retried webhook delivery
    // for an already-recorded charge surfaces here as an ordinary insert
    // failure from recordPayment's own validation path, not a crash — but
    // recordPayment doesn't special-case that message, so check first.
    return NextResponse.json({ error: `Could not post ledger collection: ${result.message}` }, { status: result.status });
  }
  await sendReceiptSms(tenantDb, { collection: result.collection, receipt: result.receipt, computed: result.computed, officerName: actor.fullName });
  return NextResponse.json({ status: "ok", collection: result.collection.id, receipt: result.receipt.receiptNumber });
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
  // delivery of the same reference must be a no-op, not a second tenant or
  // a second collection. This check is shared by both event kinds below.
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

    if (meta?.kind === "ledger_collection") {
      return handleLedgerCollection(meta, event.data.reference, event.data.amount);
    }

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
