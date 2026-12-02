export const dynamic = "force-dynamic";
export const maxDuration = 120;
import { NextRequest, NextResponse } from "next/server";
import { loadLedger } from "@/lib/server/ledger-store";
import { buildLedgerXlsx } from "@/lib/server/ledger-xlsx";
import { appendAuditLog } from "@/lib/server/db";
import { requireUser } from "../_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/ledger/export — download the repayment ledger (Excel) for the loans you can see */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const s = loadLedger();
  // The same sheets, formulas and comments as the Loan Management spreadsheet.
  const { wb, loans, payments, comments } = await buildLedgerXlsx(user, `${user.fullName} (${user.employeeId})`);
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_EXPORTED",
    recordReference: "ledger/export",
    summary: `${user.fullName} downloaded the repayment ledger (${loans} loans, ${payments} repayments, ${comments} comments, template v${s.template.version}).`,
  });
  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="GRIMS_Repayment_Ledger_${date}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
