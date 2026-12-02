/**
 * Download Excel: the same workbook Loan Management shows on screen, written out as a
 * real .xlsx — the E-Tool Ledger layout, its formulas left live, and the comment on each
 * instalment. Built from the on-screen workbook so the two can never drift apart.
 */
import ExcelJS from "exceljs";
import type { SessionUser } from "@/types/database";
import { buildLedgerWorkbookJson } from "./ledger-workbook";

type Cell = { v?: string | number | null; f?: string; s?: string; t?: number };
type Sheet = {
  name: string;
  cellData: Record<string, Record<string, Cell>>;
  columnData: Record<string, { w: number }>;
  rowData?: Record<string, { h: number }>;
  freeze?: { xSplit: number; ySplit: number };
};
type Style = { ff?: string; fs?: number; bl?: number; ht?: number; vt?: number; tb?: number; n?: { pattern: string } };
type Note = { note: string };

export async function buildLedgerXlsx(user: SessionUser, generatedBy: string) {
  const { workbook, meta } = buildLedgerWorkbookJson(user);
  const styles = workbook.styles as Record<string, Style>;
  const notes = JSON.parse(workbook.resources[0].data) as Record<string, Record<string, Record<string, Note>>>;

  const wb = new ExcelJS.Workbook();
  wb.creator = `GRIMS — ${generatedBy}`;
  wb.created = new Date();
  // Excel works every formula out afresh when the file is opened.
  wb.calcProperties.fullCalcOnLoad = true;

  for (const id of workbook.sheetOrder) {
    const sh = workbook.sheets[id] as Sheet;
    const frozen = sh.freeze && (sh.freeze.xSplit > 0 || sh.freeze.ySplit > 0);
    const ws = wb.addWorksheet(sh.name, {
      views: [frozen ? { state: "frozen", xSplit: sh.freeze!.xSplit, ySplit: sh.freeze!.ySplit } : { state: "normal" }],
    });
    for (const [c, col] of Object.entries(sh.columnData || {})) {
      ws.getColumn(Number(c) + 1).width = Math.max(3, Math.round((col.w / 7.5) * 10) / 10);
    }
    for (const [r, row] of Object.entries(sh.rowData || {})) ws.getRow(Number(r) + 1).height = row.h * 0.75;

    for (const [r, row] of Object.entries(sh.cellData)) {
      for (const [c, cell] of Object.entries(row)) {
        const x = ws.getCell(Number(r) + 1, Number(c) + 1);
        if (cell.f) {
          x.value = { formula: cell.f.replace(/^=/, ""), result: cell.v ?? undefined } as ExcelJS.CellFormulaValue;
        } else if (cell.v !== undefined && cell.v !== null && cell.v !== "") {
          x.value = cell.v;
        }
        const st = cell.s ? styles[cell.s] : undefined;
        if (st) {
          x.font = { name: st.ff || "Times New Roman", size: st.fs || 11, bold: !!st.bl };
          if (st.n?.pattern) x.numFmt = st.n.pattern;
          if (st.ht || st.vt || st.tb) {
            x.alignment = {
              horizontal: st.ht === 2 ? "center" : undefined,
              vertical: st.vt === 2 ? "middle" : undefined,
              wrapText: st.tb === 3,
            };
          }
        }
      }
    }

    for (const [r, row] of Object.entries(notes[id] || {})) {
      for (const [c, n] of Object.entries(row)) {
        if (n?.note) ws.getCell(Number(r) + 1, Number(c) + 1).note = n.note;
      }
    }
  }

  return { wb, loans: meta.loans, payments: meta.payments, comments: meta.comments };
}
