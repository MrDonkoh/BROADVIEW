export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { loadLedger, recordLedgerPayment, saveLedger } from "@/lib/server/ledger-store";
import { appendAuditLog } from "@/lib/server/db";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/**
 * POST /api/offline/payment — sync ONE payment recorded offline.
 * Safe to repeat: the same offline id is only ever recorded once.
 * If the loan no longer exists (deleted/archived), the money is kept as an unidentified payment.
 */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const offline = {
    id: String(b.offlineId || ""),
    receiptNumber: String(b.receiptNumber || ""),
    recordedAt: String(b.recordedAt || ""),
    deviceId: String(b.deviceId || ""),
  };
  if (!/^off-[A-Za-z0-9-]{6,80}$/.test(offline.id)) return NextResponse.json({ ok: false, message: "Invalid offline id." }, { status: 400 });
  const r = await recordLedgerPayment(user, {
    loanNumber: String(b.loanNumber || ""),
    amount: Number(b.amount),
    method: b.method,
    reference: b.reference,
    notes: b.notes,
    collectedAt: "FIELD_VISIT",
    gpsLat: typeof b.gpsLat === "number" ? b.gpsLat : null,
    gpsLng: typeof b.gpsLng === "number" ? b.gpsLng : null,
    officerSignature: typeof b.officerSignature === "string" ? b.officerSignature : null,
    offline,
  });
  if (r.ok) return NextResponse.json({ ok: true, duplicate: !!r.duplicate, receiptNumber: r.payment.receiptNumber, balanceAfter: r.payment.balanceAfter });
  if (r.status === 404) {
    // Loan gone since the device last synced — keep the money visible for Accounts to place.
    const s = loadLedger();
    if (!s.unmatchedReceipts.some((u) => u.offlineId === offline.id)) {
      s.unmatchedReceipts.push({
        id: `unid-${offline.id}`, offlineId: offline.id, paymentDate: offline.recordedAt.slice(0, 10) || new Date().toISOString().slice(0, 10),
        clientName: String(b.clientName || b.loanNumber || "Unknown"), product: null, receiptNumber: offline.receiptNumber,
        amount: Number(b.amount) || 0, note: `Offline receipt for loan ${b.loanNumber}, which was not found when it synced (recorded by ${user.fullName}).`,
      });
      saveLedger(s);
      await appendAuditLog({
        userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
        officeId: user.officeId, officeName: user.officeName, action: "REPAYMENT_RECORDED",
        recordReference: `ledger/unidentified/${offline.receiptNumber}`,
        summary: `${user.fullName} synced offline receipt ${offline.receiptNumber} (GH₵${Number(b.amount).toFixed(2)}) for loan ${b.loanNumber}, which no longer exists — kept as an unidentified payment.`,
      });
    }
    return NextResponse.json({ ok: true, unidentified: true, receiptNumber: offline.receiptNumber });
  }
  return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
}
