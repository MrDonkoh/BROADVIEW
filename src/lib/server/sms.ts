/**
 * SMS gateway adapter (Ghana). Configure ONE provider in .env.local:
 *
 *   GRIMS_SMS_PROVIDER=arkesel | hubtel | mnotify
 *   GRIMS_SMS_SENDER_ID=BROADVIEW       (registered sender ID, max 11 characters — tenant-configurable later)
 *   GRIMS_SMS_API_KEY=...               (Arkesel / mNotify API key)
 *   GRIMS_SMS_CLIENT_ID=... GRIMS_SMS_CLIENT_SECRET=...   (Hubtel only)
 *
 * If no provider is configured, BROADVIEW falls back to opening the officer's phone
 * Messages app with the receipt text filled in.
 */
export type SmsResult = { ok: true; provider: string; providerRef?: string | null } | { ok: false; message: string; notConfigured?: boolean };

export function smsConfigured(): boolean {
  const p = (process.env.GRIMS_SMS_PROVIDER || "").toLowerCase();
  if (p === "hubtel") return !!(process.env.GRIMS_SMS_CLIENT_ID && process.env.GRIMS_SMS_CLIENT_SECRET);
  if (p === "arkesel" || p === "mnotify") return !!process.env.GRIMS_SMS_API_KEY;
  return false;
}

/** Converts Ghana numbers like 024 412 3456 / +233244123456 to 233244123456. */
export function normalizeGhanaPhone(raw: string): string | null {
  const d = (raw || "").replace(/[^\d]/g, "");
  if (/^233\d{9}$/.test(d)) return d;
  if (/^0\d{9}$/.test(d)) return `233${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) return `233${d}`;
  return null;
}

async function post(url: string, init: RequestInit) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { res, json, text };
  } finally {
    clearTimeout(t);
  }
}

export async function sendSms(phone233: string, message: string): Promise<SmsResult> {
  const provider = (process.env.GRIMS_SMS_PROVIDER || "").toLowerCase();
  const sender = (process.env.GRIMS_SMS_SENDER_ID || "BROADVIEW").slice(0, 11);
  if (!smsConfigured()) return { ok: false, notConfigured: true, message: "No SMS gateway is set up yet." };
  try {
    if (provider === "arkesel") {
      const { res, json } = await post("https://sms.arkesel.com/api/v2/sms/send", {
        method: "POST",
        headers: { "api-key": process.env.GRIMS_SMS_API_KEY!, "Content-Type": "application/json" },
        body: JSON.stringify({ sender, message, recipients: [phone233] }),
      });
      const j = json as { status?: string; message?: string } | null;
      if (res.ok && j?.status === "success") return { ok: true, provider };
      return { ok: false, message: `Arkesel: ${j?.message || res.statusText}` };
    }
    if (provider === "mnotify") {
      const { res, json } = await post(`https://api.mnotify.com/api/sms/quick?key=${encodeURIComponent(process.env.GRIMS_SMS_API_KEY!)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipient: [`0${phone233.slice(3)}`], sender, message, is_schedule: false, schedule_date: "" }),
      });
      const j = json as { status?: string; message?: string; summary?: { _id?: string } } | null;
      if (res.ok && j?.status === "success") return { ok: true, provider, providerRef: j.summary?._id ?? null };
      return { ok: false, message: `mNotify: ${j?.message || res.statusText}` };
    }
    if (provider === "hubtel") {
      const q = new URLSearchParams({
        clientid: process.env.GRIMS_SMS_CLIENT_ID!, clientsecret: process.env.GRIMS_SMS_CLIENT_SECRET!,
        from: sender, to: phone233, content: message,
      });
      const { res, json } = await post(`https://smsc.hubtel.com/v1/messages/send?${q}`, { method: "GET" });
      const j = json as { messageId?: string; status?: number } | null;
      if (res.ok) return { ok: true, provider, providerRef: j?.messageId ?? null };
      return { ok: false, message: `Hubtel: ${res.status} ${res.statusText}` };
    }
    return { ok: false, notConfigured: true, message: `Unknown SMS provider '${provider}'.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error && e.name === "AbortError" ? "The SMS gateway did not respond." : "Could not reach the SMS gateway." };
  }
}

export function receiptSmsText(p: { receiptNumber: string; amount: number; method: string | null; reference?: string | null; createdAt: string; balanceAfter?: number | null; officerName?: string | null }, l: { clientName: string; loanNumber: string }, link?: string | null) {
  const d = new Date(p.createdAt).toLocaleDateString("en-GB", { timeZone: "Africa/Accra" });
  const method = p.method === "MOMO" ? `MoMo ${p.reference || ""}`.trim() : p.method === "CASH" ? "Cash" : p.method || "";
  const m = (n: number | null | undefined) => (Number(n) || 0).toFixed(2);
  return [
    `RECEIPT ${p.receiptNumber}`,
    `Received GHS ${m(p.amount)} (${method}) from ${l.clientName}, loan ${l.loanNumber}, ${d}.`,
    `Balance: GHS ${m(p.balanceAfter)}`,
    `Officer: ${p.officerName || ""}`,
    link ? `Receipt PDF: ${link}` : "Thank you.",
  ].join("\n");
}
