import crypto from "crypto";

const PAYSTACK_BASE_URL = "https://api.paystack.co";

function secretKey(): string {
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not set");
  return key;
}

/**
 * Use Paystack TEST secret/public keys (sk_test_... / pk_test_...) until
 * this product is ready to take real payments — test mode calls this same
 * API but never moves real money. Switching to live mode later is just
 * swapping the env vars for sk_live_/pk_live_ keys, no code change.
 */
export function isTestMode(): boolean {
  return secretKey().startsWith("sk_test_");
}

export interface InitializeTransactionInput {
  email: string;
  amountMinorUnits: number; // pesewas
  reference: string;
  planCode?: string;
  metadata?: Record<string, unknown>;
}

export async function initializeTransaction(input: InitializeTransactionInput) {
  const res = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: input.email,
      amount: input.amountMinorUnits,
      reference: input.reference,
      currency: "GHS",
      plan: input.planCode,
      metadata: input.metadata,
      callback_url: process.env.PAYSTACK_CALLBACK_URL,
    }),
  });
  if (!res.ok) {
    throw new Error(`Paystack initialize failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as {
    status: boolean;
    data: { authorization_url: string; access_code: string; reference: string };
  };
}

/** Verifies the `x-paystack-signature` header on an incoming webhook request. */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null): boolean {
  if (!signatureHeader) return false;
  const expected = crypto.createHmac("sha512", secretKey()).update(rawBody).digest("hex");
  return expected === signatureHeader;
}

export type GhanaMobileMoneyProvider = "mtn" | "vod" | "atl";

/**
 * Paystack's Ghana mobile-money provider codes, used for both `/charge`
 * (the `mobile_money.provider` field) and transfer-recipient `bank_code`.
 * NOT independently verified against Paystack's current API docs/dashboard
 * for this project — cross-check before relying on this for a real payout.
 */
export const GHANA_MOBILE_MONEY_BANK_CODES: Record<GhanaMobileMoneyProvider, string> = {
  mtn: "MTN",
  vod: "VOD", // Vodafone Cash / Telecel Cash
  atl: "ATL", // AirtelTigo Money
};

function assertTestMode(action: string): void {
  if (!isTestMode()) {
    throw new Error(
      `${action} is only wired up for Paystack test-mode keys right now — refusing to run against a live key.`
    );
  }
}

export interface ChargeMobileMoneyInput {
  phone: string;
  provider: GhanaMobileMoneyProvider;
  amountMinorUnits: number; // pesewas
  reference: string;
  email?: string;
  metadata?: Record<string, unknown>;
}

export interface ChargeMobileMoneyResult {
  status: boolean;
  message: string;
  data: {
    status: string; // e.g. "pay_offline", "success", "failed"
    reference: string;
    display_text?: string;
    [key: string]: unknown;
  };
}

/**
 * Initiates a Paystack mobile-money charge (Ghana: MTN/Vodafone/AirtelTigo).
 * These charges are commonly asynchronous — the customer approves on their
 * phone — so a `pay_offline` status here is expected, not an error; the
 * actual confirmation arrives later via the `charge.success` webhook.
 */
export async function chargeMobileMoney(input: ChargeMobileMoneyInput): Promise<ChargeMobileMoneyResult> {
  assertTestMode("chargeMobileMoney");
  const res = await fetch(`${PAYSTACK_BASE_URL}/charge`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: input.email || `${input.phone}@mobilemoney.broadview.invalid`,
      amount: input.amountMinorUnits,
      currency: "GHS",
      reference: input.reference,
      mobile_money: { phone: input.phone, provider: input.provider },
      metadata: input.metadata,
    }),
  });
  if (!res.ok) {
    throw new Error(`Paystack mobile money charge failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as ChargeMobileMoneyResult;
}

export interface InitiateMobileMoneyTransferInput {
  phone: string;
  provider: GhanaMobileMoneyProvider;
  amountMinorUnits: number; // pesewas
  reason: string;
  reference: string;
  accountName?: string;
}

export interface InitiateMobileMoneyTransferResult {
  status: boolean;
  message: string;
  data: { status: string; reference: string; [key: string]: unknown };
}

/**
 * Disburses straight to a client's mobile-money wallet via Paystack
 * Transfers: create a mobile-money recipient, then transfer to it. Two
 * network calls, not atomic — if the transfer step fails after a recipient
 * was created, the orphaned recipient is harmless (Paystack recipients cost
 * nothing to leave unused) but the caller should still treat this whole
 * function as a single logical step and surface any failure, not retry
 * blindly (Paystack transfers are not idempotent on `reference` the way
 * charges are reference-deduped).
 */
export async function initiateMobileMoneyTransfer(
  input: InitiateMobileMoneyTransferInput
): Promise<InitiateMobileMoneyTransferResult> {
  assertTestMode("initiateMobileMoneyTransfer");

  const recipientRes = await fetch(`${PAYSTACK_BASE_URL}/transferrecipient`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      type: "mobile_money",
      name: input.accountName || input.phone,
      account_number: input.phone,
      bank_code: GHANA_MOBILE_MONEY_BANK_CODES[input.provider],
      currency: "GHS",
    }),
  });
  if (!recipientRes.ok) {
    throw new Error(`Paystack transfer recipient creation failed: ${recipientRes.status} ${await recipientRes.text()}`);
  }
  const recipientJson = (await recipientRes.json()) as { data: { recipient_code: string } };

  const transferRes = await fetch(`${PAYSTACK_BASE_URL}/transfer`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      source: "balance",
      amount: input.amountMinorUnits,
      recipient: recipientJson.data.recipient_code,
      reason: input.reason,
      reference: input.reference,
    }),
  });
  if (!transferRes.ok) {
    throw new Error(`Paystack transfer failed: ${transferRes.status} ${await transferRes.text()}`);
  }
  return (await transferRes.json()) as InitiateMobileMoneyTransferResult;
}
