export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { withTenantContext } from "@/lib/tenant/resolve";
import { getTenantDb } from "@/lib/tenant/db";
import { buildGeneralLedger, canViewAccountingReports } from "@/lib/tenant/accounting";
import { requireUser } from "../../_shared";

function parseDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** GET /api/ledger/gl/export?asAt=&periodFrom=&periodTo= — the General Ledger report as an XLSX workbook */
export const GET = withTenantContext(async (req: Request) => {
  const { user, res } = await requireUser(req as NextRequest);
  if (!user) return res!;
  if (!canViewAccountingReports(user)) {
    return NextResponse.json({ ok: false, message: "Your role cannot view accounting reports." }, { status: 403 });
  }

  const sp = new URL(req.url).searchParams;
  const asAt = parseDate(sp.get("asAt")) ?? new Date();
  const periodFrom = parseDate(sp.get("periodFrom"));
  const periodTo = parseDate(sp.get("periodTo"));

  const db = getTenantDb();
  const report = await buildGeneralLedger(db, user, { asAt, periodFrom, periodTo });

  const wb = new ExcelJS.Workbook();

  const journalSheet = wb.addWorksheet("Journal Entries");
  journalSheet.columns = [
    { header: "Date", key: "date", width: 14 },
    { header: "Loan Number", key: "loanNumber", width: 20 },
    { header: "Description", key: "description", width: 36 },
    { header: "Debit Account", key: "debitAccount", width: 20 },
    { header: "Credit Account", key: "creditAccount", width: 20 },
    { header: "Amount GHS", key: "amountGhs", width: 16 },
  ];
  journalSheet.getRow(1).font = { bold: true };
  for (const e of report.entries) {
    journalSheet.addRow({
      date: e.date,
      loanNumber: e.loanNumber,
      description: e.description,
      debitAccount: e.debitAccount,
      creditAccount: e.creditAccount,
      amountGhs: e.amountGhs,
    });
  }
  journalSheet.getColumn("date").numFmt = "dd-mmm-yyyy";
  journalSheet.getColumn("amountGhs").numFmt = "#,##0.00";
  journalSheet.views = [{ state: "frozen", ySplit: 1 }];

  const trialBalanceSheet = wb.addWorksheet("Trial Balance");
  trialBalanceSheet.columns = [
    { header: "Account", key: "account", width: 22 },
    { header: "Debit GHS", key: "debitGhs", width: 16 },
    { header: "Credit GHS", key: "creditGhs", width: 16 },
    { header: "Balance GHS", key: "balanceGhs", width: 16 },
  ];
  trialBalanceSheet.getRow(1).font = { bold: true };
  for (const row of report.trialBalance) {
    trialBalanceSheet.addRow(row);
  }
  trialBalanceSheet.getColumn("debitGhs").numFmt = "#,##0.00";
  trialBalanceSheet.getColumn("creditGhs").numFmt = "#,##0.00";
  trialBalanceSheet.getColumn("balanceGhs").numFmt = "#,##0.00";

  const incomeStatementSheet = wb.addWorksheet("Income Statement");
  incomeStatementSheet.columns = [
    { header: "Line", key: "line", width: 28 },
    { header: "Amount GHS", key: "amountGhs", width: 16 },
  ];
  incomeStatementSheet.getRow(1).font = { bold: true };
  incomeStatementSheet.addRow({ line: "Interest Income", amountGhs: report.incomeStatement.interestIncomeGhs });
  incomeStatementSheet.addRow({ line: "Bad Debt Expense", amountGhs: report.incomeStatement.badDebtExpenseGhs });
  incomeStatementSheet.getColumn("amountGhs").numFmt = "#,##0.00";

  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="BROADVIEW_General_Ledger_${new Date().toISOString().slice(0, 10)}.xlsx"`,
    },
  });
});
