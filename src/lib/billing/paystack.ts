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
