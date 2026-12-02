export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { recordPayment, recordOfficeReceipt, type CollectionMethod } from "@/lib/tenant/ledger";
import { requireUser } from "../../ledger/_shared";
import { collections, receipts } from "../../../../../db/tenant-schema/schema";

interface OfflinePaymentRow {
  offlineId: string;
  loanId: string;
  amountGhs: number;
  method: CollectionMethod;
  momoProvider?: string | null;
  momoReference?: string | null;
  officerSignatureRef?: string | null; // present = field-officer collection; absent = office-entered paper receipt
  receiptNumber?: string | null; // required for the office-receipt path
  gpsLat?: number | null;
  gpsLng?: number | null;
}

type RowResult =
  | { offlineId: string; ok: true; duplicate: boolean; receiptNumber: string; outstandingGhs: number }
  | { offlineId: string; ok: false; status: number; message: string };

/**
 * POST /api/offline/payment — sync one or many payments captured offline.
 * Safe to retry: every row carries a client-generated offlineId, checked
 * against collections.offlineId (unique) before re-recording it. Unlike
 * GRIMS's JSON-era version, a loan that no longer exists is reported back
 * as a per-row failure rather than filed as an "unidentified receipt" —
 * that subsystem doesn't exist in the new schema and isn't being rebuilt
 * here; the device should surface it for manual follow-up.
 */
export const POST = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  const db = getTenantDb();
  const body = await req.json().catch(() => ({}));
  const rows: OfflinePaymentRow[] = Array.isArray(body.payments) ? body.payments : [body];

  const results: RowResult[] = [];
  for (const row of rows) {
    const offlineId = String(row.offlineId || "");
    if (!/^off-[A-Za-z0-9-]{6,80}$/.test(offlineId)) {
      results.push({ offlineId, ok: false, status: 400, message: "Invalid offline id." });
      continue;
    }

    const [existing] = await db
      .select({ receiptNumber: receipts.receiptNumber })
      .from(collections)
      .innerJoin(receipts, eq(receipts.collectionId, collections.id))
      .where(eq(collections.offlineId, offlineId))
      .limit(1);
    if (existing) {
      results.push({ offlineId, ok: true, duplicate: true, receiptNumber: existing.receiptNumber, outstandingGhs: 0 });
      continue;
    }

    const r = row.officerSignatureRef
      ? await recordPayment(db, user, {
          loanId: row.loanId,
          amountGhs: row.amountGhs,
          method: row.method,
          momoProvider: row.momoProvider ?? null,
          momoReference: row.momoReference ?? null,
          officerSignatureRef: row.officerSignatureRef,
          gpsLat: row.gpsLat ?? null,
          gpsLng: row.gpsLng ?? null,
          offlineId,
          reviewStatus: "PENDING_REVIEW",
        })
      : await recordOfficeReceipt(db, user, {
          loanId: row.loanId,
          receiptNumber: String(row.receiptNumber || ""),
          amountGhs: row.amountGhs,
          method: row.method,
          momoProvider: row.momoProvider ?? null,
          momoReference: row.momoReference ?? null,
          offlineId,
        });

    results.push(
      r.ok
        ? { offlineId, ok: true, duplicate: false, receiptNumber: r.receipt.receiptNumber, outstandingGhs: r.computed.outstandingGhs }
        : { offlineId, ok: false, status: r.status, message: r.message }
    );
  }

  return NextResponse.json({ ok: true, results });
});
