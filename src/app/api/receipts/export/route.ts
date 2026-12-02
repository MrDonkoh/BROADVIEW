export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { listReceipts } from "@/lib/server/receipt-register";
import { requireUser } from "../../ledger/_shared";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

/** GET /api/receipts/export?ids=a,b,c (optional) — the register as an Excel sheet */
export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const want = new Set((req.nextUrl.searchParams.get("ids") || "").split(",").filter(Boolean));
  const rows = listReceipts(user).entries.filter((e) => !want.size || want.has(e.id));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Physical Receipts");
  ws.columns = [
    { header: "Receipt No.", key: "receiptNumber", width: 14 }, { header: "Date", key: "receiptDate", width: 12 },
    { header: "Office", key: "officeName", width: 16 }, { header: "Client / Group", key: "clientName", width: 34 },
    { header: "Loan No.", key: "loanNumber", width: 16 }, { header: "Amount (GH₵)", key: "amount", width: 14 },
    { header: "Method", key: "paymentMethod", width: 9 }, { header: "Cheque / MoMo Ref.", key: "reference", width: 16 },
    { header: "Being", key: "purpose", width: 26 }, { header: "Received By", key: "collectedBy", width: 22 },
    { header: "Status", key: "status", width: 12 }, { header: "Submitted by", key: "uploadedByName", width: 22 },
    { header: "Submitted on", key: "uploadedAt", width: 17 }, { header: "Remarks", key: "remarks", width: 30 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const e of rows) ws.addRow({ ...e, receiptDate: e.receiptDate ? new Date(`${e.receiptDate}T00:00:00Z`) : null, uploadedAt: e.uploadedAt.slice(0, 16).replace("T", " ") });
  ws.getColumn("receiptDate").numFmt = "dd-mmm-yyyy";
  ws.getColumn("amount").numFmt = "#,##0.00";
  const last = rows.length + 1;
  ws.addRow([]);
  const t = ws.addRow({ clientName: "TOTAL", amount: { formula: `SUM(F2:F${last})` } });
  t.font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: `N${last}` };
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="GRIMS_Physical_Receipts_${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
}
