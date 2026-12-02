/**
 * Builds the repayment ledger as an in-browser spreadsheet (Univer workbook JSON)
 * for Loan Management, and applies edits made there back to the ledger.
 *
 * The loan sheets follow the GAR E-Tool Ledger workbook the region keeps: the same
 * columns in the same order, the same formulas, the 24 instalment columns, and the
 * comment on each instalment (who entered it, the date, the receipt number).
 * Sheets: CASH LOANS, TRICYCLE, REPAYMENTS, SUMMARY. Vehicle loans are held back.
 */
import type { SessionUser } from "@/types/database";
import {
  contactNameOnly,
  genderLabel,
  officeLabel,
  OFFICE_LABELS,
  type LedgerLoan,
  type LedgerPayment,
} from "@/lib/shared/ledger";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";
import { canViewLedgerLoan, loadLedger, upsertLedgerLoan, type LedgerState } from "./ledger-store";

const INSTALMENTS = 24;
const SPARE_ROWS = 25;

/** Columns staff may edit in the spreadsheet (written back to GRIMS). */
export const SHEET_EDITABLE_KEYS = new Set([
  "clientName", "clientType", "product", "office", "creditOfficer", "assignedTo", "contactPerson", "phone", "gender", "beneficiaries",
  "businessActivity", "municipalDistrict", "constituency", "location", "gpsAddress", "guarantor", "assetRegNo",
  "accountNo", "loanAmount", "ratePerMonth", "tenureMonths", "frequency", "agreedInterest", "deposit",
  "disbursementDate", "firstDueDate", "reviewNotes", "remarks",
]);

const productName = (code: string) => DEFAULT_LOAN_PRODUCTS.find((p) => p.code === code)?.name.toUpperCase() || code;
const toSerial = (iso?: string | null) => {
  if (!iso) return null;
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(1899, 11, 30)) / 86400000);
};
const fromSerial = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);

const colLetter = (n: number) => {
  let s = "";
  n += 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

type Cell = { v?: string | number | null; f?: string; s?: string; t?: number };
type Rows = Record<number, Record<number, Cell>>;
type Note = { id: string; row: number; col: number; width: number; height: number; note: string };
type SheetColumn = { key: string; col: number; label: string; editable: boolean };

/** Which sheet a loan is shown on. Vehicle loans are not shown until their data is loaded. */
const sheetFor = (l: LedgerLoan): "cash" | "tricycle" | null =>
  l.productCode === "VEHICLE" ? null : l.productCode === "TRICYCLE" ? "tricycle" : "cash";

/** The comment shown on an instalment: the file's own comment, or the GRIMS receipt behind it. */
function instalmentNote(p: LedgerPayment): string {
  if (p.sourceComment) return p.sourceComment;
  // An instalment that came from the file with no comment stays without one.
  if (typeof p.instalmentNo === "number") return "";
  const who = p.officerName || p.recordedByName;
  return [
    "GRIMS:",
    p.paymentDate ? p.paymentDate.slice(0, 10).split("-").reverse().join("/") : null,
    p.receiptNumber || null,
    who ? `Received by ${who}` : null,
    p.method ? String(p.method).replace(/_/g, " ") : null,
  ].filter(Boolean).join("\n");
}

/**
 * Lays a loan's payments out across the 24 instalment columns. Instalments that came
 * from the file keep the column they had; receipts issued in GRIMS take the next free
 * columns in date order. Anything beyond the 24th column is added into it.
 */
function layOutInstalments(pays: LedgerPayment[]) {
  const slots: Array<{ amount: number; formula: string | null; notes: string[] } | null> = Array(INSTALMENTS).fill(null);
  const later: LedgerPayment[] = [];
  for (const p of pays) {
    const i = (p.instalmentNo ?? 0) - 1;
    if (i >= 0 && i < INSTALMENTS && !slots[i]) slots[i] = { amount: p.amount, formula: p.sourceFormula || null, notes: [instalmentNote(p)] };
    else later.push(p);
  }
  later.sort((a, b) => (a.paymentDate + a.createdAt).localeCompare(b.paymentDate + b.createdAt));
  for (const p of later) {
    let i = slots.findIndex((x) => !x);
    if (i === -1) i = INSTALMENTS - 1;
    const cur = slots[i];
    if (!cur) slots[i] = { amount: p.amount, formula: null, notes: [instalmentNote(p)] };
    else {
      const parts = cur.formula ? cur.formula.replace(/^=/, "") : String(cur.amount);
      slots[i] = { amount: cur.amount + p.amount, formula: `=${parts}+${p.amount}`, notes: [...cur.notes, instalmentNote(p)] };
    }
  }
  return slots;
}

export function buildLedgerWorkbookJson(user: SessionUser) {
  const s: LedgerState = loadLedger();
  const order = (l: LedgerLoan) => l.sourceOrder ?? Number.MAX_SAFE_INTEGER;
  const loans = s.loans
    .filter((l) => canViewLedgerLoan(user, l) && sheetFor(l))
    .sort((a, b) => order(a) - order(b) || a.loanNumber.localeCompare(b.loanNumber, undefined, { numeric: true }));
  const nums = new Set(loans.map((l) => l.loanNumber));
  const payments = s.payments.filter((p) => nums.has(p.loanNumber) && p.reviewStatus !== "REJECTED")
    .sort((a, b) => (a.paymentDate + a.createdAt).localeCompare(b.paymentDate + b.createdAt));
  const byLoan = new Map<string, LedgerPayment[]>();
  for (const p of payments) { const a = byLoan.get(p.loanNumber) || []; a.push(p); byLoan.set(p.loanNumber, a); }
  const asAt = new Date();

  const base = { ff: "Times New Roman", fs: 11 };
  const styles: Record<string, Record<string, unknown>> = {
    title: { ...base, bl: 1, fs: 12 },
    sub: { ...base },
    band: { ...base, bl: 1, ht: 2, vt: 2 },
    hIn: { ...base, bl: 1, ht: 2, vt: 2, tb: 3 },
    in: { ...base },
    inMoney: { ...base, n: { pattern: "#,##0.00" } },
    inDate: { ...base, n: { pattern: "d-mmm-yy" } },
    inPct: { ...base, n: { pattern: "0%" } },
    calc: { ...base },
    calcMoney: { ...base, n: { pattern: "#,##0.00" } },
    calcDate: { ...base, n: { pattern: "dd-mmm-yyyy" } },
    bold: { ...base, bl: 1 },
    boldMoney: { ...base, bl: 1, n: { pattern: "#,##0.00" } },
  };

  const notes: Record<string, Record<number, Record<number, Note>>> = {};
  let noteSeq = 0;
  const addNote = (sheetId: string, row: number, col: number, text: string) => {
    const lines = text.split("\n");
    ((notes[sheetId] ||= {})[row] ||= {})[col] = {
      id: `n${++noteSeq}`, row, col,
      width: Math.min(320, Math.max(150, Math.max(...lines.map((l) => l.length)) * 7 + 24)),
      height: Math.min(260, Math.max(60, lines.length * 18 + 20)),
      note: text,
    };
  };
  const text = (v: string | null | undefined, st = "in"): Cell => (v ? { v, s: st, t: 1 } : { s: st });
  const money = (v: number | null | undefined, st = "inMoney"): Cell => (v === null || v === undefined ? { s: st } : { v, s: st });
  /** A date cell; where the file only had something like a bare year, that is shown as it was written. */
  const dateCell = (l: LedgerLoan): Cell => {
    const n = toSerial(l.disbursementDate);
    return n !== null ? { v: n, s: "inDate" } : l.disbursementNote ? { v: l.disbursementNote, s: "in", t: 1 } : { s: "inDate" };
  };
  const paidOf = (l: LedgerLoan) => (byLoan.get(l.loanNumber) || []).reduce((t, p) => t + p.amount, 0);

  type Def = {
    id: "cash" | "tricycle"; name: string; headerRow: number; first: number; instCol: number; freezeX: number;
    bands: Array<[number, string]>; heads: string[]; widths: number[]; keys: Record<string, number>; defaultProduct: string | null;
    row: (l: LedgerLoan, rx: number, paid: number) => Record<number, Cell>;
    totals: number[];
  };
  const instHeads = Array.from({ length: INSTALMENTS }, (_, i) => `Instalmt ${i + 1}`);
  const span = (rx: number, from: number) => `${colLetter(from)}${rx}:${colLetter(from + INSTALMENTS - 1)}${rx}`;

  const CASH: Def = {
    id: "cash", name: "CASH LOANS", headerRow: 2, first: 3, instCol: 20, freezeX: 2, defaultProduct: null,
    bands: [[9, "DISBURSEMENT DETAILS"], [15, "INSTALLMENT PAYMENT"], [18, "OUTSTANDING BALANCE"], [20, "PAYMENT"]],
    heads: ["No.", "LOAN NUMBER", "TYPE OF LOAN", "Credit Officer", "Assigned to", "District", "Constituency", "Location/ Address", "Date Disbursed",
      "Loan Amount", "Rate(%)", "Months", "Amount Disbursed", "Interest", "Total", "Principal", "Interest", "TOTAL REPAYMENT", "Outstanding  Balance", "",
      ...instHeads, "TOTAL", "RETURNED AMOUNT", "DISTRICT OFFICE", "CLIENT / GROUP NAME"],
    widths: [5, 15, 14, 24, 24, 22, 18, 26, 13, 14, 8, 8, 15, 13, 14, 14, 13, 16, 16, 3, ...Array(INSTALMENTS).fill(11), 14, 14, 16, 30],
    keys: { loanNumber: 1, clientType: 2, creditOfficer: 3, assignedTo: 4, municipalDistrict: 5, constituency: 6, location: 7, disbursementDate: 8,
      loanAmount: 9, ratePerMonth: 10, tenureMonths: 11, office: 46, clientName: 47 },
    totals: [9, 12, 13, 14, 15, 16, 17, 18, 44],
    row: (l, rx, paid) => {
      const amt = Number(l.loanAmount) || 0, rate = Number(l.ratePerMonth) || 0, m = Number(l.tenureMonths) || 0;
      const interest = rate * amt * m;
      return {
        0: { f: `=ROW()-3`, v: rx - 3, s: "calc" },
        1: text(l.loanNumber),
        2: text(l.clientType === "GROUP" ? "GROUP" : "INDIVIDUAL"),
        3: text(l.creditOfficer), 4: text(l.assignedTo), 5: text(l.municipalDistrict), 6: text(l.constituency), 7: text(l.location),
        8: dateCell(l),
        9: l.sourceFormulas?.loanAmount ? { f: l.sourceFormulas.loanAmount, v: amt, s: "inMoney" } : money(amt),
        10: { v: rate, s: "inPct" },
        11: m ? { v: m, s: "in" } : { s: "in" },
        12: { f: `=J${rx}-(J${rx}*0.025)`, v: amt - amt * 0.025, s: "calcMoney" },
        13: { f: `=K${rx}*J${rx}*L${rx}`, v: interest, s: "calcMoney" },
        14: { f: `=J${rx}+N${rx}`, v: amt + interest, s: "calcMoney" },
        15: { f: `=SUM(${span(rx, 20)})*0.89286`, v: paid * 0.89286, s: "calcMoney" },
        16: { f: `=SUM(${span(rx, 20)})*0.10714`, v: paid * 0.10714, s: "calcMoney" },
        17: { f: `=P${rx}+Q${rx}`, v: paid, s: "calcMoney" },
        18: { f: `=O${rx}-R${rx}`, v: amt + interest - paid, s: "calcMoney" },
        44: { f: `=SUM(${span(rx, 20)})`, v: paid, s: "calcMoney" },
        45: { s: "inMoney" },
        46: text(l.officeId ? officeLabel(l.officeId) : null),
        47: text(l.clientName && l.clientName !== l.loanNumber ? l.clientName : null),
      };
    },
  };
  const TRICYCLE: Def = {
    id: "tricycle", name: "TRICYCLE", headerRow: 1, first: 2, instCol: 16, freezeX: 2, defaultProduct: productName("TRICYCLE"),
    bands: [[1, "TRICYCLE DETAILS"], [6, "DISBURSEMENT DETAILS"], [9, "INSTALLMENT PAYMENT"], [12, "REPAYMENT"], [16, "PAYMENT"]],
    heads: ["No.", "VEHICLE TYPE", "TRICYCLE NO.", "REGION", "No. of Benefic", "DATE RELEASED", "PRINCIPAL", "INTEREST", "TOTAL",
      "Amount Disbursed", "Interest", "Total", "Principal", "Interest", "TOTAL REPAYMENT", "OUTSTANDING BALANCE", ...instHeads, "TOTAL"],
    widths: [5, 13, 15, 16, 9, 14, 13, 11, 13, 14, 11, 12, 13, 12, 15, 16, ...Array(INSTALMENTS).fill(11), 14],
    keys: { loanNumber: 2, beneficiaries: 4, disbursementDate: 5, loanAmount: 6, agreedInterest: 7 },
    totals: [6, 7, 8, 12, 13, 14, 15, 40],
    row: (l, rx, paid) => {
      const amt = Number(l.loanAmount) || 0, interest = Number(l.agreedInterest) || 0;
      return {
        0: { f: `=ROW()-2`, v: rx - 2, s: "calc" },
        // Tricycles carry no name or contact — identified by the tricycle number only.
        1: text("TRICYCLE"), 2: text(l.loanNumber), 3: text("GREATER ACCRA"),
        4: l.beneficiaries ? { v: l.beneficiaries, s: "in" } : { s: "in" },
        5: dateCell(l),
        6: l.sourceFormulas?.loanAmount ? { f: l.sourceFormulas.loanAmount, v: amt, s: "inMoney" } : money(amt),
        7: interest ? money(interest) : { s: "inMoney" },
        8: { f: `=${colLetter(6)}${rx}+${colLetter(7)}${rx}`, v: amt + interest, s: "calcMoney" },
        9: money(l.instalmentPlan?.principal), 10: money(l.instalmentPlan?.interest), 11: money(l.instalmentPlan?.total),
        12: { f: `=SUM(${span(rx, 16)})*0.89286`, v: paid * 0.89286, s: "calcMoney" },
        13: { f: `=SUM(${span(rx, 16)})*0.10714`, v: paid * 0.10714, s: "calcMoney" },
        14: { f: `=${colLetter(12)}${rx}+${colLetter(13)}${rx}`, v: paid, s: "calcMoney" },
        15: { f: `=${colLetter(8)}${rx}-${colLetter(14)}${rx}`, v: amt + interest - paid, s: "calcMoney" },
        40: { f: `=SUM(${span(rx, 16)})`, v: paid, s: "calcMoney" },
      };
    },
  };

  const lastData: Record<string, number> = {}; // Excel row number of the last loan on each sheet
  const lastRow: Record<string, number> = {};
  const sheetColumns: Record<string, SheetColumn[]> = {};
  const counts: Record<string, number> = {};

  const buildLoanSheet = (def: Def) => {
    const list = loans.filter((l) => sheetFor(l) === def.id);
    counts[def.id] = list.length;
    const rows: Rows = {};
    rows[def.headerRow - 1] = {};
    for (const [c, label] of def.bands) rows[def.headerRow - 1][c] = { v: label, s: "band" };
    rows[def.headerRow] = {};
    def.heads.forEach((h, i) => { if (h) rows[def.headerRow][i] = { v: h, s: "hIn" }; });
    list.forEach((loan, i) => {
      const r0 = def.first + i, rx = r0 + 1;
      const pays = byLoan.get(loan.loanNumber) || [];
      const row = def.row(loan, rx, paidOf(loan));
      layOutInstalments(pays).forEach((slot, n) => {
        if (!slot) { row[def.instCol + n] = { s: "inMoney" }; return; }
        row[def.instCol + n] = slot.formula ? { f: slot.formula, v: slot.amount, s: "inMoney" } : { v: slot.amount, s: "inMoney" };
        const note = slot.notes.filter(Boolean).join("\n\n");
        if (note) addNote(def.id, r0, def.instCol + n, note);
      });
      for (const [field, note] of Object.entries(loan.cellNotes || {})) {
        if (def.keys[field] !== undefined && note) addNote(def.id, r0, def.keys[field], note);
      }
      rows[r0] = row;
    });
    const firstX = def.first + 1, endX = def.first + list.length; // Excel rows of the first and last loan
    lastData[def.id] = Math.max(endX, firstX);
    // Totals sit straight under the loans, as in the file.
    const t0 = def.first + list.length;
    rows[t0] = {};
    for (const c of def.totals) rows[t0][c] = { f: `=SUM(${colLetter(c)}${firstX}:${colLetter(c)}${lastData[def.id]})`, s: "boldMoney" };
    // Room to add loans: type them here, Save, then Reload to see their formulas.
    rows[t0 + 2] = { 1: { v: "NEW LOANS — type below this line, click Save changes to ledger, then Reload", s: "bold" } };
    for (let i = 0; i < SPARE_ROWS; i++) {
      const r0 = t0 + 3 + i;
      rows[r0] = {};
      for (const [key, c] of Object.entries(def.keys)) rows[r0][c] = { s: key === "disbursementDate" ? "inDate" : key === "ratePerMonth" ? "inPct" : key === "loanAmount" || key === "agreedInterest" ? "inMoney" : "in" };
    }
    lastRow[def.id] = t0 + 3 + SPARE_ROWS;
    sheetColumns[def.id] = Object.entries(def.keys).map(([key, col]) => ({ key, col, label: def.heads[col], editable: key !== "loanNumber" && SHEET_EDITABLE_KEYS.has(key) }));
    const columnData: Record<number, { w: number }> = {};
    def.widths.forEach((w, i) => { columnData[i] = { w: Math.round(w * 7.5) }; });
    return sheet(def.id, def.name, rows, columnData, lastRow[def.id] + 20, def.heads.length + 2, { x: def.freezeX, y: def.first }, def.headerRow);
  };

  function sheet(id: string, name: string, cellData: Rows, columnData: Record<number, { w: number }>, rowCount: number, columnCount: number, freeze?: { x: number; y: number }, headerRow = 3) {
    return {
      id, name, cellData, columnData, rowCount, columnCount,
      defaultColumnWidth: 90, defaultRowHeight: 22,
      rowData: { [headerRow]: { h: 44 } },
      freeze: freeze ? { xSplit: freeze.x, ySplit: freeze.y, startRow: freeze.y, startColumn: freeze.x } : { xSplit: 0, ySplit: 0, startRow: -1, startColumn: -1 },
      showGridlines: 1,
      mergeData: [],
    };
  }

  const DEFS = [CASH, TRICYCLE];
  const loanSheets = DEFS.map(buildLoanSheet);

  // ---------------- REPAYMENTS ----------------
  const HDR_ROW = 3, FIRST = 4;
  const pHeads = ["No.", "Payment Date", "Month", "Week", "Receipt No.", "Loan Number", "Client / Group Name", "Product Type", "District Office", "Received By", "Officer Role", "Payment Method", "MoMo / Bank Ref.", "Amount Paid (GH₵)", "Balance After Payment (GH₵)", "Received At", "Description"];
  const pWidths = [6, 13, 11, 8, 18, 18, 30, 14, 14, 22, 18, 13, 16, 13, 15, 12, 46];
  const payCells: Rows = {};
  payCells[0] = { 0: { v: "REPAYMENTS — one row per payment (record new payments with receipts in Field Operations)", s: "title" } };
  payCells[HDR_ROW] = {};
  pHeads.forEach((h, i) => { payCells[HDR_ROW][i] = { v: h, s: "hIn" }; });
  const loanBy = new Map(loans.map((l) => [l.loanNumber, l]));
  payments.forEach((p: LedgerPayment, i) => {
    const r0 = FIRST + i, rx = r0 + 1, ln = loanBy.get(p.loanNumber)!;
    payCells[r0] = {
      0: { v: i + 1, s: "calc" },
      1: { v: toSerial(p.paymentDate.slice(0, 10)), s: "calcDate" },
      2: { f: `=IF(B${rx}="","",TEXT(B${rx},"mmmm"))`, s: "calc" },
      3: { f: `=IF(B${rx}="","","Week "&(INT((DAY(B${rx})-1)/7)+1))`, s: "calc" },
      4: { v: p.receiptNumber || "", s: "calc", t: 1 },
      5: { v: p.loanNumber, s: "calc", t: 1 },
      6: { v: ln.clientName, s: "calc" },
      7: { v: productName(ln.productCode), s: "calc" },
      8: { v: officeLabel(ln.officeId), s: "calc" },
      9: { v: p.officerName || p.recordedByName || "", s: "calc" },
      10: { v: p.officerRole || "", s: "calc" },
      11: { v: p.method || "", s: "calc" },
      12: { v: p.reference || "", s: "calc" },
      13: { v: p.amount, s: "calcMoney" },
      14: { v: p.balanceAfter ?? null, s: "calcMoney" },
      15: { v: p.collectedAt || "", s: "calc" },
      16: { v: p.description || "", s: "calc" },
    };
  });
  const payColumns: Record<number, { w: number }> = {};
  pWidths.forEach((w, i) => { payColumns[i] = { w: w * 7.5 }; });
  const payLast = FIRST + payments.length + 50;

  // ---------------- SUMMARY (live formulas over the loan sheets) ----------------
  const cr = (c: string) => `'CASH LOANS'!$${c}$${CASH.first + 1}:$${c}$${lastData.cash}`;
  const tr = (c: string) => `TRICYCLE!$${c}$${TRICYCLE.first + 1}:$${c}$${lastData.tricycle}`;
  const sumHeads = ["No. of Loans", "Loan Amount (GH₵)", "Interest (GH₵)", "Total Portfolio (GH₵)", "Total Repayment (GH₵)", "Outstanding Balance (GH₵)"];
  const cashCols = ["J", "N", "O", "R", "S"], triCols = ["I", "J", "K", "Q", "R"];
  const sumCells: Rows = {};
  sumCells[0] = { 0: { v: "PORTFOLIO SUMMARY (live formulas over CASH LOANS and TRICYCLE)", s: "title" } };
  const block = (start: number, label: string, items: Array<{ name: string; count: string; sums: string[] }>) => {
    sumCells[start] = {};
    [label, ...sumHeads].forEach((h, j) => { sumCells[start][j] = { v: h, s: "hIn" }; });
    items.forEach((it, i) => {
      const r0 = start + 1 + i;
      sumCells[r0] = { 0: { v: it.name, s: "bold" }, 1: { f: `=${it.count}`, s: "calc" } };
      it.sums.forEach((f, j) => { sumCells[r0][j + 2] = { f: `=${f}`, s: "calcMoney" }; });
    });
    const t0 = start + 1 + items.length;
    sumCells[t0] = { 0: { v: "TOTAL", s: "bold" } };
    for (let j = 1; j <= sumHeads.length; j++) {
      const c = colLetter(j);
      sumCells[t0][j] = { f: `=SUM(${c}${start + 2}:${c}${t0})`, s: j === 1 ? "bold" : "boldMoney" };
    }
    return t0 + 2;
  };
  const byType = (t: string) => ({ name: `CASH LOANS — ${t}`, count: `COUNTIFS(${cr("C")},"${t}")`, sums: cashCols.map((c) => `SUMIFS(${cr(c)},${cr("C")},"${t}")`) });
  const next = block(2, "PRODUCT", [
    byType("GROUP"), byType("INDIVIDUAL"),
    { name: "TRICYCLE", count: `COUNTA(${tr("E")})`, sums: triCols.map((c) => `SUM(${tr(c)})`) },
  ]);
  const offices = Object.values(OFFICE_LABELS);
  block(next, "CASH LOANS BY DISTRICT OFFICE", [
    ...offices.map((o) => ({ name: o, count: `COUNTIFS(${cr("AU")},"${o}")`, sums: cashCols.map((c) => `SUMIFS(${cr(c)},${cr("AU")},"${o}")`) })),
    { name: "UNASSIGNED", count: `COUNTIFS(${cr("B")},"<>",${cr("AU")},"")`, sums: cashCols.map((c) => `SUMIFS(${cr(c)},${cr("B")},"<>",${cr("AU")},"")`) },
  ]);
  const sumColumns: Record<number, { w: number }> = { 0: { w: 230 } };
  for (let j = 1; j <= sumHeads.length; j++) sumColumns[j] = { w: 150 };

  const sheets: Record<string, unknown> = {};
  for (const ls of loanSheets) sheets[ls.id] = ls;
  sheets.repayments = sheet("repayments", "REPAYMENTS", payCells, payColumns, payLast + 50, 20, { x: 0, y: FIRST });
  const summarySheet = sheet("summary", "SUMMARY", sumCells, sumColumns, 60, 10, undefined, 2);
  (summarySheet.rowData as Record<number, { h: number }>)[next] = { h: 44 };
  sheets.summary = summarySheet;

  const workbook = {
    id: `grims-ledger-${Date.now()}`,
    name: "GRIMS Repayment Ledger",
    appVersion: "1.0.0",
    locale: "enUS",
    styles,
    sheetOrder: [...DEFS.map((d) => d.id), "repayments", "summary"],
    sheets,
    // The comments from the file, and one for every receipt issued in GRIMS.
    resources: [{ name: "SHEET_NOTE_PLUGIN", data: JSON.stringify(notes) }],
  };
  return {
    workbook,
    meta: {
      loanSheets: DEFS.map((d) => ({
        id: d.id, name: d.name, defaultProduct: d.defaultProduct, firstDataRow: d.first, lastRow: lastRow[d.id], loans: counts[d.id], columns: sheetColumns[d.id],
      })),
      lists: { offices, loanTypes: ["GROUP", "INDIVIDUAL"] },
      loans: loans.length,
      payments: payments.length,
      comments: noteSeq,
      templateVersion: s.template.version,
      asAt: asAt.toISOString(),
    },
  };
}

/** Normalises a spreadsheet cell value for a ledger field. */
function normalise(key: string, raw: unknown): unknown {
  if (raw === undefined) return undefined;
  if (raw === null || (typeof raw === "string" && raw.trim() === "")) return null;
  const str = String(raw).trim();
  const num = () => { const n = typeof raw === "number" ? raw : Number(str.replace(/[,\s₵GHS]/gi, "")); return Number.isFinite(n) ? n : null; };
  switch (key) {
    case "loanAmount": case "agreedInterest": case "deposit": case "tenureMonths": case "beneficiaries": return num();
    case "ratePerMonth": { const n = num(); return n === null ? null : n >= 0.5 ? n / 100 : n; }
    case "disbursementDate": case "firstDueDate": {
      if (typeof raw === "number") return fromSerial(raw);
      const d = new Date(str);
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
    case "product": {
      const p = DEFAULT_LOAN_PRODUCTS.find((x) => x.name.toUpperCase() === str.toUpperCase() || x.code === str.toUpperCase());
      return p ? p.code : undefined;
    }
    case "office": {
      if (str.toUpperCase() === "UNASSIGNED") return null;
      const hit = Object.entries(OFFICE_LABELS).find(([id, label]) => label === str.toUpperCase() || id === str.toUpperCase());
      return hit ? hit[0] : undefined;
    }
    case "clientType": return str.toUpperCase().startsWith("G") ? "GROUP" : "INDIVIDUAL";
    case "gender": { const g = str.toUpperCase(); return g.startsWith("M") ? "MALE" : g.startsWith("F") ? "FEMALE" : null; }
    default: return str;
  }
}

export async function applySheetEdits(user: SessionUser, rows: Array<Record<string, unknown>>) {
  const s = loadLedger();
  const result = { updated: 0, created: 0, unchanged: 0, skipped: [] as string[], errors: [] as string[] };
  for (const row of rows.slice(0, 5000)) {
    const loanNumber = String(row.loanNumber ?? "").trim();
    if (!loanNumber) continue;
    const existing = s.loans.find((l) => l.loanNumber === loanNumber);
    const patch: Record<string, unknown> = { loanNumber };
    for (const [key, raw] of Object.entries(row)) {
      if (key === "loanNumber") continue;
      if (!(SHEET_EDITABLE_KEYS.has(key) || key.startsWith("custom_"))) continue;
      const v = normalise(key, raw);
      if (v === undefined) continue;
      const field = key === "product" ? "productCode" : key === "office" ? "officeId" : key;
      if (key.startsWith("custom_")) {
        patch.custom = { ...(existing?.custom || {}), ...((patch.custom as Record<string, string>) || {}), [key]: v === null ? "" : String(v) };
        continue;
      }
      if (field === "productCode" && v === null) continue;
      // A blank name means "identified by loan number for now", not "erase the name".
      if (key === "clientName" && v === null) continue;
      // Shown as written in the file (a bare year, say); leave it until a real date is typed.
      if (existing && key === "disbursementDate" && existing.disbursementNote && String(raw ?? "").trim() === existing.disbursementNote) continue;
      if (existing && key === "agreedInterest" && v === null && !existing.agreedInterest) continue;
      // display-only clean-ups must not overwrite stored data unless the user really changed them
      if (existing && key === "contactPerson" && (v ?? "") === contactNameOnly(existing.contactPerson)) continue;
      if (existing && key === "gender" && (v === null ? "" : genderLabel(String(v))) === genderLabel(existing.gender)) continue;
      patch[field] = v;
    }
    if (patch.productCode && patch.productCode !== existing?.productCode) patch.clientType = patch.productCode === "GROUP" ? "GROUP" : "INDIVIDUAL";
    if (existing) {
      const changed = Object.entries(patch).some(([k, v]) => k !== "loanNumber" && JSON.stringify((existing as unknown as Record<string, unknown>)[k] ?? null) !== JSON.stringify(v ?? null));
      if (!changed) { result.unchanged++; continue; }
      const r = await upsertLedgerLoan(user, patch as unknown as LedgerLoan, "update");
      if (r.ok) result.updated++; else result.errors.push(`${loanNumber}: ${r.message}`);
    } else {
      // Loans are identified by number for now, so a new row needs no name.
      if (!patch.clientName) patch.clientName = loanNumber;
      if (!patch.productCode) patch.productCode = patch.clientType === "GROUP" ? "GROUP" : "INDIVIDUAL";
      const r = await upsertLedgerLoan(user, patch as unknown as LedgerLoan, "create");
      if (r.ok) result.created++; else result.errors.push(`${loanNumber}: ${r.message}`);
    }
  }
  return result;
}
