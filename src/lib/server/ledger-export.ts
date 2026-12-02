import ExcelJS from "exceljs";
import {
  contactNameOnly,
  genderLabel,
  computeLedgerLoan,
  officeLabel,
  OFFICE_LABELS,
  PAYMENT_METHOD_LABELS,
  type LedgerLoan,
  type LedgerPayment,
} from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import type { LedgerState } from "./ledger-store";

const NAVY = "FF0A192F";
const CALC = "FF132A4A";
const FLAG = "FFFEF3C7";
const GHS = '#,##0.00;(#,##0.00);"-"';
const PCT = '0.0%;(0.0%);"-"';
const DATE = "dd-mmm-yyyy";
const FIRST = 5;
const SPARE_LOANS = 300;
const SPARE_PAYMENTS = 2000;

function colLetter(n: number): string {
  let s = "";
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
const toDate = (s?: string | null) => (s ? new Date(s.length === 10 ? `${s}T00:00:00Z` : s) : null);
const productName = (code: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === code)?.name.toUpperCase() || code;

function title(ws: ExcelJS.Worksheet, t: string, sub: string) {
  ws.getCell("A1").value = "BROADVIEW LENDING WORKSPACE";
  ws.getCell("A1").font = { name: "Arial", bold: true, size: 12, color: { argb: NAVY } };
  ws.getCell("A2").value = t;
  ws.getCell("A2").font = { name: "Arial", bold: true, size: 14, color: { argb: NAVY } };
  ws.getCell("A3").value = sub;
  ws.getCell("A3").font = { name: "Arial", italic: true, size: 9, color: { argb: "FF475569" } };
}
function header(ws: ExcelJS.Worksheet, cols: { label: string; kind: string; width: number; hidden?: boolean; note?: string }[]) {
  cols.forEach((c, i) => {
    const cell = ws.getCell(4, i + 1);
    cell.value = c.label;
    cell.font = { name: "Arial", bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.kind === "input" ? NAVY : CALC } };
    cell.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
    if (c.note) cell.note = c.note;
    const col = ws.getColumn(i + 1);
    col.width = c.width;
    if (c.hidden) col.hidden = true;
  });
  ws.getRow(4).height = 44;
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: 4 }];
}

export async function buildLedgerWorkbook(state: LedgerState, loans: LedgerLoan[], payments: LedgerPayment[], generatedBy: string) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "BROADVIEW";
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;
  const tpl = state.template;
  const asAt = new Date();
  const lastReg = FIRST + loans.length + SPARE_LOANS - 1;
  const lastPay = FIRST + payments.length + SPARE_PAYMENTS - 1;

  const guide = wb.addWorksheet("GUIDE");
  const reg = wb.addWorksheet("LOAN REGISTER");
  const pay = wb.addWorksheet("REPAYMENTS");
  const mc = wb.addWorksheet("MONTHLY REPAYMENTS");
  const sm = wb.addWorksheet("SUMMARY");
  const lists = wb.addWorksheet("LISTS");

  // ---------- LISTS ----------
  lists.getCell("A1").value = "DROPDOWN LISTS & SETTINGS";
  lists.getCell("A1").font = { name: "Arial", bold: true, size: 12, color: { argb: NAVY } };
  const offices = [...Object.values(OFFICE_LABELS), "UNASSIGNED"];
  const products = DEFAULT_LOAN_PRODUCTS.map((p) => p.name.toUpperCase());
  const blocks: [string, string[]][] = [
    ["District Offices", offices], ["Products", products], ["Payment Methods", ["CASH", "MOMO", "BANK DEPOSIT", "CHEQUE"]],
    ["Client Types", ["INDIVIDUAL", "GROUP"]], ["Received At", ["FIELD VISIT", "OFFICE", "BANK", "MOMO (REMOTE)"]],
  ];
  const listRange: Record<string, string> = {};
  blocks.forEach(([name, vals], j) => {
    const L = colLetter(j + 1);
    const h = lists.getCell(`${L}3`); h.value = name; h.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
    vals.forEach((v, i) => { lists.getCell(`${L}${4 + i}`).value = v; });
    lists.getColumn(j + 1).width = 20;
    listRange[name] = `LISTS!$${L}$4:$${L}$${3 + vals.length}`;
  });
  lists.getCell("I3").value = "Settings";
  lists.getCell("I4").value = "Report Date"; lists.getCell("J4").value = { formula: "TODAY()", result: asAt }; lists.getCell("J4").numFmt = DATE;
  lists.getCell("K4").value = "Change to a fixed date for month-end reports.";
  lists.getCell("I5").value = "Repayments Year"; lists.getCell("J5").value = asAt.getFullYear();
  lists.getCell("I6").value = "Template Version"; lists.getCell("J6").value = `${tpl.version} (approved ${tpl.approvedAt} by ${tpl.approvedBy})`;
  lists.getCell("I7").value = "Generated"; lists.getCell("J7").value = `${asAt.toISOString().replace("T", " ").slice(0, 16)} by ${generatedBy}`;
  lists.getColumn(9).width = 18; lists.getColumn(10).width = 50; lists.getColumn(11).width = 40;

  // ---------- LOAN REGISTER ----------
  const cols = tpl.columns;
  const L: Record<string, string> = {};
  cols.forEach((c, i) => { L[c.key] = colLetter(i + 1); });
  title(reg, "LOAN REGISTER — one row per loan", `${loans.length} loans. Generated by BROADVIEW ${asAt.toLocaleDateString("en-GB")}. Navy headers = inputs; dark-blue headers = calculated.`);
  header(reg, cols.map((c) => ({ label: c.label, kind: c.kind, width: c.width, hidden: !c.visible, note: c.note })));
  const P = "REPAYMENTS";
  const f = (key: string, r: number) => `$${L[key]}${r}`;
  const formulas = (r: number): Record<string, string> => {
    const b = `$${L.loanNumber}${r}`, bl = `IF(${b}="","",`;
    const fd = `IF(${f("firstDueDate", r)}="",IF(${f("disbursementDate", r)}="","",EDATE(${f("disbursementDate", r)},1)),${f("firstDueDate", r)})`;
    return {
      no: `IF(${b}="","",ROW()-${FIRST - 1})`,
      maps: `IF(${f("gpsAddress", r)}="","",HYPERLINK("https://www.google.com/maps/search/?api=1&query="&SUBSTITUTE(TRIM(${f("gpsAddress", r)})," ","+"),"Open map"))`,
      interest: `${bl}IF(${f("agreedInterest", r)}<>"",${f("agreedInterest", r)},N(${f("loanAmount", r)})*N(${f("ratePerMonth", r)})*N(${f("tenureMonths", r)})))`,
      totalRepayable: `${bl}N(${f("loanAmount", r)})+${f("interest", r)})`,
      instalment: `${bl}IF(N(${f("tenureMonths", r)})>0,${f("totalRepayable", r)}/${f("tenureMonths", r)},""))`,
      expiryDate: `IF(OR(${b}="",${f("disbursementDate", r)}="",N(${f("tenureMonths", r)})=0),"",EDATE(${f("disbursementDate", r)},${f("tenureMonths", r)}))`,
      totalPaid: `${bl}N(${f("deposit", r)})+N(${f("paidBeforeGrims", r)})+SUMIFS(${P}!$N:$N,${P}!$F:$F,${b}))`,
      outstanding: `${bl}${f("totalRepayable", r)}-${f("totalPaid", r)})`,
      principalPaid: `${bl}IF(${f("totalRepayable", r)}>0,MIN(${f("loanAmount", r)},${f("totalPaid", r)}*N(${f("loanAmount", r)})/${f("totalRepayable", r)}),0))`,
      interestPaid: `${bl}${f("totalPaid", r)}-${f("principalPaid", r)})`,
      principalOutstanding: `${bl}N(${f("loanAmount", r)})-${f("principalPaid", r)})`,
      interestOutstanding: `${bl}${f("interest", r)}-${f("interestPaid", r)})`,
      instalmentsDue: `IF(OR(${b}="",N(${f("tenureMonths", r)})=0,${fd}=""),"",IF(LISTS!$J$4<${fd},0,MIN(${f("tenureMonths", r)},DATEDIF(${fd},LISTS!$J$4,"m")+1)))`,
      amountDue: `IF(OR(${b}="",${f("instalmentsDue", r)}=""),"",MIN(${f("totalRepayable", r)},${f("instalmentsDue", r)}*${f("instalment", r)}))`,
      arrears: `IF(OR(${b}="",${f("amountDue", r)}=""),"",MAX(0,${f("amountDue", r)}-${f("totalPaid", r)}))`,
      recoveryRate: `IF(OR(${b}="",${f("amountDue", r)}=""),"",IF(${f("amountDue", r)}>0,${f("totalPaid", r)}/${f("amountDue", r)},""))`,
      lastPaymentDate: `${bl}IF(COUNTIF(${P}!$F:$F,${b})=0,"",_xlfn.MAXIFS(${P}!$B:$B,${P}!$F:$F,${b})))`,
      status: `${bl}IF(${f("outstanding", r)}<=0.5,"CLOSED",IF(N(${f("arrears", r)})>0.5,"IN ARREARS","ACTIVE")))`,
    };
  };
  const inputValue = (loan: LedgerLoan, key: string): ExcelJS.CellValue => {
    switch (key) {
      case "product": return productName(loan.productCode);
      case "gender": return genderLabel(loan.gender) || null;
      case "contactPerson": return contactNameOnly(loan.contactPerson) || null;
      case "office": return officeLabel(loan.officeId);
      case "gpsAddress": return loan.gpsAddress || (loan.gpsLat != null ? `${loan.gpsLat},${loan.gpsLng}` : null);
      case "disbursementDate": return toDate(loan.disbursementDate);
      case "firstDueDate": return toDate(loan.firstDueDate);
      default:
        if (key.startsWith("custom_")) return loan.custom?.[key] ?? null;
        return ((loan as unknown as Record<string, unknown>)[key] as ExcelJS.CellValue) ?? null;
    }
  };
  const total = loans.length + SPARE_LOANS;
  for (let i = 0; i < total; i++) {
    const r = FIRST + i;
    const loan = loans[i];
    const comp = loan ? computeLedgerLoan(loan, payments, asAt) : null;
    const fm = formulas(r);
    const row = reg.getRow(r);
    cols.forEach((c, j) => {
      const cell = row.getCell(j + 1);
      if (fm[c.key]) {
        let result: unknown = undefined;
        if (comp) {
          const map: Record<string, unknown> = {
            no: i + 1, interest: comp.interest, totalRepayable: comp.totalRepayable, instalment: comp.instalment ?? "",
            expiryDate: comp.expiryDate ? toDate(comp.expiryDate) : "", totalPaid: comp.totalPaid, outstanding: comp.outstanding,
            principalPaid: comp.principalPaid, interestPaid: comp.interestPaid,
            principalOutstanding: Math.round((loan!.loanAmount - comp.principalPaid) * 100) / 100,
            interestOutstanding: Math.round((comp.interest - comp.interestPaid) * 100) / 100,
            instalmentsDue: comp.instalmentsDue ?? "", amountDue: comp.amountDue ?? "", arrears: comp.arrears ?? "",
            recoveryRate: comp.recoveryRate ?? "", lastPaymentDate: comp.lastPaymentDate ? toDate(comp.lastPaymentDate) : "",
            status: comp.status, maps: loan!.gpsAddress ? "Open map" : "",
          };
          result = map[c.key];
        }
        cell.value = { formula: fm[c.key], result } as ExcelJS.CellFormulaValue;
        cell.font = { name: "Arial", size: 10 };
      } else {
        if (loan) cell.value = inputValue(loan, c.key);
        cell.font = { name: "Arial", size: 10, color: { argb: "FF0000FF" } };
      }
      if (c.label.includes("GH₵")) cell.numFmt = GHS;
      else if (c.label.includes("Date") && c.key !== "instalmentsDue") cell.numFmt = DATE;
    });
    if (L.ratePerMonth) row.getCell(cols.findIndex((c) => c.key === "ratePerMonth") + 1).numFmt = "0.00%";
    if (L.recoveryRate) row.getCell(cols.findIndex((c) => c.key === "recoveryRate") + 1).numFmt = PCT;
    if (loan?.reviewNotes?.includes("REVIEW")) {
      cols.forEach((_, j) => { row.getCell(j + 1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: FLAG } }; });
    }
  }
  const dv = (key: string, list: string) => {
    if (!L[key]) return;
    for (let r = FIRST; r <= lastReg; r++) {
      reg.getCell(`${L[key]}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [listRange[list]] };
    }
  };
  dv("office", "District Offices"); dv("product", "Products"); dv("clientType", "Client Types");
  reg.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };

  // ---------- REPAYMENTS ----------
  title(pay, "REPAYMENTS — one row per payment (cash book)", "BROADVIEW adds a row for every payment recorded after a field visit or at the office.");
  const pcols = [
    ["No.", "calc", 6], ["Payment Date", "input", 13], ["Month", "calc", 11], ["Week", "calc", 8], ["Receipt No.", "input", 17],
    ["Loan Number", "input", 16], ["Client / Group Name", "calc", 30], ["Product", "calc", 12], ["District Office", "calc", 13],
    ["Officer Receiving Payment", "input", 22], ["Officer Role / Position", "input", 18], ["Payment Method", "input", 13],
    ["MoMo / Bank Reference", "input", 16], ["Amount Paid (GH₵)", "input", 13], ["Balance After Payment (GH₵)", "calc", 15],
    ["Received At", "input", 12], ["Description", "input", 30], ["Recorded By", "input", 20],
  ] as const;
  header(pay, pcols.map(([label, kind, width]) => ({ label, kind, width })));
  const RL = "'LOAN REGISTER'";
  const look = (key: string, r: number) => `INDEX(${RL}!$${L[key]}$${FIRST}:$${L[key]}$${lastReg},MATCH($F${r},${RL}!$${L.loanNumber}$${FIRST}:$${L.loanNumber}$${lastReg},0))`;
  const sorted = [...payments].sort((a, b) => (a.paymentDate + a.createdAt).localeCompare(b.paymentDate + b.createdAt));
  const loanByNo = new Map(loans.map((l) => [l.loanNumber, l]));
  const methodLabel: Record<string, string> = { CASH: "CASH", MOMO: "MOMO", BANK_DEPOSIT: "BANK DEPOSIT", CHEQUE: "CHEQUE" };
  const atLabel: Record<string, string> = { FIELD_VISIT: "FIELD VISIT", OFFICE: "OFFICE", BANK: "BANK", MOMO_REMOTE: "MOMO (REMOTE)" };
  for (let i = 0; i < sorted.length + SPARE_PAYMENTS; i++) {
    const r = FIRST + i, p = sorted[i], row = pay.getRow(r), bl = `IF($F${r}="","",`;
    const ln = p ? loanByNo.get(p.loanNumber) : undefined;
    const vals: (ExcelJS.CellValue)[] = [
      { formula: `IF($F${r}="","",ROW()-${FIRST - 1})`, result: p ? i + 1 : "" } as ExcelJS.CellFormulaValue,
      p ? toDate(p.paymentDate.slice(0, 10)) : null,
      { formula: `IF($B${r}="","",TEXT($B${r},"mmmm"))` } as ExcelJS.CellFormulaValue,
      { formula: `IF($B${r}="","","Week "&(INT((DAY($B${r})-1)/7)+1))` } as ExcelJS.CellFormulaValue,
      p?.receiptNumber || null, p?.loanNumber || null,
      { formula: `${bl}IFERROR(${look("clientName", r)},"⚠ Loan not found"))`, result: ln?.clientName ?? "" } as ExcelJS.CellFormulaValue,
      { formula: `${bl}IFERROR(${look("product", r)},""))`, result: ln ? productName(ln.productCode) : "" } as ExcelJS.CellFormulaValue,
      { formula: `${bl}IFERROR(${look("office", r)},""))`, result: ln ? officeLabel(ln.officeId) : "" } as ExcelJS.CellFormulaValue,
      p?.officerName || null, p?.officerRole || null, p?.method ? methodLabel[p.method] : null, p?.reference || null, p?.amount ?? null,
      { formula: `${bl}IFERROR(${look("totalRepayable", r)}-N(${look("deposit", r)})-N(${look("paidBeforeGrims", r)})-SUMIFS($N$${FIRST}:$N${r},$F$${FIRST}:$F${r},$F${r}),""))`, result: p?.balanceAfter ?? undefined } as ExcelJS.CellFormulaValue,
      p?.collectedAt ? atLabel[p.collectedAt] : null, p?.description || null, p?.recordedByName || null,
    ];
    vals.forEach((v, j) => {
      const cell = row.getCell(j + 1);
      cell.value = v;
      cell.font = { name: "Arial", size: 10, color: { argb: pcols[j][1] === "input" ? "FF0000FF" : "FF000000" } };
    });
    row.getCell(2).numFmt = DATE; row.getCell(14).numFmt = GHS; row.getCell(15).numFmt = GHS;
    row.getCell(12).dataValidation = { type: "list", allowBlank: true, formulae: [listRange["Payment Methods"]] };
  }
  pay.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: pcols.length } };

  // ---------- MONTHLY REPAYMENTS ----------
  title(mc, "MONTHLY REPAYMENTS — repayments per loan per month", "From REPAYMENTS for the Repayments Year on the LISTS sheet.");
  const months = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  header(mc, [
    { label: "Loan Number", kind: "calc", width: 16 }, { label: "Client / Group Name", kind: "calc", width: 30 },
    { label: "District Office", kind: "calc", width: 13 }, { label: "Product", kind: "calc", width: 12 },
    ...months.map((m) => ({ label: m, kind: "calc", width: 10 })),
    { label: "Year Total (GH₵)", kind: "calc", width: 13 }, { label: "Outstanding Balance (GH₵)", kind: "calc", width: 15 },
  ]);
  for (let i = 0; i < loans.length + SPARE_LOANS; i++) {
    const r = FIRST + i, row = mc.getRow(r), src = `${RL}!$${L.loanNumber}${r}`;
    row.getCell(1).value = { formula: `IF(${src}="","",${src})` } as ExcelJS.CellFormulaValue;
    row.getCell(2).value = { formula: `IF($A${r}="","",${RL}!$${L.clientName}${r})` } as ExcelJS.CellFormulaValue;
    row.getCell(3).value = { formula: `IF($A${r}="","",${RL}!$${L.office}${r})` } as ExcelJS.CellFormulaValue;
    row.getCell(4).value = { formula: `IF($A${r}="","",${RL}!$${L.product}${r})` } as ExcelJS.CellFormulaValue;
    months.forEach((_, k) => {
      const cell = row.getCell(5 + k);
      cell.value = { formula: `IF($A${r}="","",SUMIFS(${P}!$N:$N,${P}!$F:$F,$A${r},${P}!$B:$B,">="&DATE(LISTS!$J$5,${k + 1},1),${P}!$B:$B,"<"&DATE(LISTS!$J$5,${k + 2},1)))` } as ExcelJS.CellFormulaValue;
      cell.numFmt = GHS;
    });
    row.getCell(17).value = { formula: `IF($A${r}="","",SUM(E${r}:P${r}))` } as ExcelJS.CellFormulaValue; row.getCell(17).numFmt = GHS;
    row.getCell(18).value = { formula: `IF($A${r}="","",${RL}!$${L.outstanding}${r})` } as ExcelJS.CellFormulaValue; row.getCell(18).numFmt = GHS;
  }

  // ---------- SUMMARY ----------
  title(sm, "PORTFOLIO SUMMARY", "By District Office and Product, as at the Report Date on the LISTS sheet.");
  const R = (key: string) => `${RL}!$${L[key]}$${FIRST}:$${L[key]}$${lastReg}`;
  const heads = ["No. of Loans", "No. of Beneficiaries", "Loan Amount (GH₵)", "Total Repayable (GH₵)", "Total Paid (GH₵)", "Outstanding (GH₵)", "Arrears (GH₵)", "Recovery Rate"];
  const block = (start: number, label: string, items: string[], key: string) => {
    [label, ...heads].forEach((h, j) => {
      const c = sm.getCell(start, j + 1); c.value = h;
      c.font = { name: "Arial", bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: NAVY } };
      c.alignment = { wrapText: true, horizontal: "center" };
    });
    items.forEach((it, i) => {
      const r = start + 1 + i;
      sm.getCell(r, 1).value = it; sm.getCell(r, 1).font = { name: "Arial", bold: true };
      sm.getCell(r, 2).value = { formula: `COUNTIFS(${R(key)},$A${r})` } as ExcelJS.CellFormulaValue;
      sm.getCell(r, 3).value = { formula: `SUMIFS(${R("beneficiaries")},${R(key)},$A${r})` } as ExcelJS.CellFormulaValue;
      ["loanAmount", "totalRepayable", "totalPaid", "outstanding", "arrears"].forEach((k, j) => {
        const c = sm.getCell(r, 4 + j); c.value = { formula: `SUMIFS(${R(k)},${R(key)},$A${r})` } as ExcelJS.CellFormulaValue; c.numFmt = GHS;
      });
      const c = sm.getCell(r, 9);
      c.value = { formula: `IFERROR(SUMIFS(${R("totalPaid")},${R(key)},$A${r},${R("amountDue")},">0")/SUMIFS(${R("amountDue")},${R(key)},$A${r}),"")` } as ExcelJS.CellFormulaValue;
      c.numFmt = PCT;
    });
    const t = start + 1 + items.length;
    sm.getCell(t, 1).value = "TOTAL"; sm.getCell(t, 1).font = { name: "Arial", bold: true };
    for (let j = 2; j <= 8; j++) {
      const col = colLetter(j), c = sm.getCell(t, j);
      c.value = { formula: `SUM(${col}${start + 1}:${col}${t - 1})` } as ExcelJS.CellFormulaValue;
      c.font = { name: "Arial", bold: true }; c.numFmt = j > 3 ? GHS : "#,##0";
    }
    return t + 2;
  };
  const next = block(5, "DISTRICT OFFICE", offices, "office");
  block(next, "PRODUCT", products, "product");
  sm.getColumn(1).width = 20;
  for (let j = 2; j <= 9; j++) sm.getColumn(j).width = 16;

  // ---------- GUIDE ----------
  title(guide, "BROADVIEW REPAYMENT LEDGER", `Template v${tpl.version} — approved ${tpl.approvedAt} by ${tpl.approvedBy}. Generated by BROADVIEW for ${generatedBy}.`);
  const rows: [string, string][] = [
    ["LOAN REGISTER", "One row per loan with client details, terms and live balances, arrears and status."],
    ["REPAYMENTS", "Every payment, including field-visit receipts, recorded in BROADVIEW."],
    ["MONTHLY REPAYMENTS", "Payments per loan per month."],
    ["SUMMARY", "Totals by District Office and Product."],
    ["LISTS", "Dropdowns and settings (Report Date, Repayments Year, Version)."],
    ["", ""],
    ["Blue text", "Inputs."], ["Black text", "Formulas — do not type over."], ["Yellow rows", "Loans with a REVIEW note."],
    ["", ""],
    ["Payment methods", Object.values(PAYMENT_METHOD_LABELS).join(", ")],
    ["Template history", state.templateHistory.map((h) => `v${h.version} (${h.changedAt.slice(0, 10)}, ${h.changedBy}): ${h.summary}`).join("\n")],
  ];
  rows.forEach(([a, b], i) => {
    guide.getCell(5 + i, 1).value = a; guide.getCell(5 + i, 1).font = { name: "Arial", bold: true };
    guide.getCell(5 + i, 2).value = b; guide.getCell(5 + i, 2).alignment = { wrapText: true, vertical: "top" };
  });
  guide.getColumn(1).width = 24; guide.getColumn(2).width = 110;
  return wb;
}
