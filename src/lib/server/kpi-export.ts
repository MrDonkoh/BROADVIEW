/** Staff KPI scorecard export — Excel and PDF — for meetings and reports to head office. */
import ExcelJS from "exceljs";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

type Row = Record<string, number | string | null>;
export type KpiExportInput = {
  monthLabel: string;
  scopeLabel: string;
  generatedBy: string;
  frozen: { at: string; by: string } | null;
  review: { reviewedByName: string; reviewedAt: string } | null;
  visitTarget: number;
  rows: Row[];
  targets: Record<string, { amount?: number | null }>;
  measures: { measure: string; target: string; weight: number; kind: string }[];
  notes: { createdAt: string; authorName: string; officerName: string | null; body: string }[];
};

const n = (v: unknown) => (typeof v === "number" ? v : 0);
const pctOf = (v: unknown) => (typeof v === "number" ? v : null);
const fmtPct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const ghs = (v: number) => `GHS ${Math.round(v).toLocaleString("en-GB")}`;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** One flat, printable record per officer. */
function lines(i: KpiExportInput) {
  return i.rows.map((r) => {
    const name = String(r.name);
    const target = i.targets[name]?.amount ?? n(r.scheduledMonthly);
    const repaid = n(r.repaidThisMonth);
    return {
      name, loans: n(r.loans), repaid, target, vsTarget: target > 0 ? repaid / target : null,
      recovery: pctOf(r.recoveryRate), par: pctOf(r.par),
      settled: n(r.dueForSettlement) > 0 ? `${n(r.settledOfDue)}/${n(r.dueForSettlement)}` : "—",
      receipts: n(r.totalPayments) > 0 ? n(r.receiptsInGrims) / n(r.totalPayments) : null,
      visits: n(r.visitsThisMonth), record: pctOf(r.recordKeepingPct) == null ? null : n(r.recordKeepingPct) / 100,
      score: r.score as number | null, assessed: n(r.assessedWeight),
    };
  }).sort((a, b) => Number(a.name === "Not assigned") - Number(b.name === "Not assigned") || (b.score ?? -1) - (a.score ?? -1));
}

const status = (i: KpiExportInput) =>
  `${i.frozen ? `Frozen ${when(i.frozen.at)} (reviewed figures)` : "Live figures — month not yet reviewed"}${i.review ? ` · Reviewed by ${i.review.reviewedByName}, ${when(i.review.reviewedAt)}` : ""}`;

export async function buildKpiXlsx(i: KpiExportInput) {
  const L = lines(i);
  const wb = new ExcelJS.Workbook();
  wb.creator = `GRIMS — ${i.generatedBy}`; wb.created = new Date();
  const navy = "FF0A192F", gold = "FFC5A059";
  const ws = wb.addWorksheet("Scorecard", { views: [{ state: "frozen", ySplit: 6 }], pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.mergeCells("A1:L1"); ws.getCell("A1").value = "GRIMS — Credit Officer Performance Scorecard"; ws.getCell("A1").font = { bold: true, size: 15, color: { argb: navy } };
  ws.mergeCells("A2:L2"); ws.getCell("A2").value = `${i.monthLabel} · ${i.scopeLabel}`; ws.getCell("A2").font = { bold: true, size: 11 };
  ws.mergeCells("A3:L3"); ws.getCell("A3").value = status(i);
  ws.mergeCells("A4:L4"); ws.getCell("A4").value = `Prepared by ${i.generatedBy} on ${when(new Date().toISOString())}. Scored on the "Assigned To" officer; "Not assigned" holds loans with no officer yet. * = some weight not yet assessed.`;
  ws.getCell("A3").font = { italic: true, color: { argb: "FF555555" } }; ws.getCell("A4").font = { italic: true, color: { argb: "FF555555" } };
  const head = ["Officer (Assigned To)", "Loans", "Repaid this month (GHS)", "Monthly target (GHS)", "% of target", "Recovery rate", "PAR", "Loans fully repaid", "GRIMS receipts %", `Visits (target ${i.visitTarget})`, "Record keeping", "Score"];
  const hr = ws.getRow(6); hr.values = head; hr.height = 32;
  hr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: navy } }; c.alignment = { wrapText: true, vertical: "middle", horizontal: "center" }; });
  L.forEach((r, k) => {
    const row = ws.getRow(7 + k);
    row.values = [r.name, r.loans, r.repaid, r.target, r.vsTarget, r.recovery, r.par, r.settled, r.receipts, r.visits, r.record, r.score == null ? "—" : `${r.score}${r.assessed < 100 ? "*" : ""}`];
    [3, 4].forEach((c) => (row.getCell(c).numFmt = "#,##0"));
    [5, 6, 7, 9, 11].forEach((c) => (row.getCell(c).numFmt = "0%"));
    for (let c = 2; c <= 12; c++) row.getCell(c).alignment = { horizontal: "right" };
    if (k % 2) row.eachCell((c) => (c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF4F6F9" } }));
    row.getCell(12).font = { bold: true, color: { argb: navy } };
  });
  const tot = ws.getRow(7 + L.length);
  const last = 6 + L.length;
  tot.values = L.length
    ? ["Total / region", { formula: `SUM(B7:B${last})` }, { formula: `SUM(C7:C${last})` }, { formula: `SUM(D7:D${last})` }, { formula: `IF(D${7 + L.length}>0,C${7 + L.length}/D${7 + L.length},"")` }]
    : ["Total / region", 0, 0, 0];
  tot.getCell(3).numFmt = "#,##0"; tot.getCell(4).numFmt = "#,##0"; tot.getCell(5).numFmt = "0%";
  tot.eachCell((c) => { c.font = { bold: true }; c.border = { top: { style: "medium", color: { argb: gold } } }; });
  ws.columns = [{ width: 30 }, { width: 8 }, { width: 16 }, { width: 16 }, { width: 11 }, { width: 11 }, { width: 9 }, { width: 14 }, { width: 13 }, { width: 14 }, { width: 13 }, { width: 9 }];

  const wm = wb.addWorksheet("Measures & weights");
  wm.addRow(["Measure", "Target", "Weight (%)", "Scored"]).eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: navy } }; });
  i.measures.forEach((m) => wm.addRow([m.measure, m.target, m.weight, m.kind === "auto" ? "Automatic" : "Entered by management"]));
  wm.columns = [{ width: 34 }, { width: 62 }, { width: 12 }, { width: 24 }];

  const wn = wb.addWorksheet("Monitoring notes");
  wn.addRow(["When", "By", "About", "Note"]).eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: navy } }; });
  i.notes.forEach((x) => { const r = wn.addRow([when(x.createdAt), x.authorName, x.officerName || "Whole month", x.body]); r.getCell(4).alignment = { wrapText: true, vertical: "top" }; });
  wn.columns = [{ width: 20 }, { width: 24 }, { width: 24 }, { width: 80 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function buildKpiPdf(i: KpiExportInput) {
  const L = lines(i);
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 842, H = 595, M = 36; // A4 landscape
  const navy = rgb(0.039, 0.098, 0.184), gold = rgb(0.773, 0.627, 0.349), grey = rgb(0.4, 0.4, 0.4);
  // Standard fonts only cover Latin-1: keep text printable.
  const t = (s: string) => s.replace(/[^\x20-\x7E -ÿ]/g, "-");
  let page!: PDFPage, y = 0, pageNo = 0;
  const fit = (s: string, f: PDFFont, size: number, w: number) => { let x = t(s); while (x.length > 1 && f.widthOfTextAtSize(x, size) > w) x = x.slice(0, -2) + "."; return x; };
  const newPage = () => {
    page = pdf.addPage([W, H]); pageNo++;
    page.drawRectangle({ x: 0, y: H - 52, width: W, height: 52, color: navy });
    page.drawText("GRIMS", { x: M, y: H - 33, size: 16, font: bold, color: gold });
    page.drawText("Credit Officer Performance Scorecard", { x: M + 62, y: H - 32, size: 12, font: bold, color: rgb(1, 1, 1) });
    page.drawText(t(`${i.monthLabel} - ${i.scopeLabel}`), { x: W - M - bold.widthOfTextAtSize(t(`${i.monthLabel} - ${i.scopeLabel}`), 10), y: H - 31, size: 10, font: bold, color: rgb(1, 1, 1) });
    page.drawText(t(`Page ${pageNo}  |  Prepared by ${i.generatedBy}  |  ${when(new Date().toISOString())}`), { x: M, y: 18, size: 7.5, font, color: grey });
    y = H - 72;
  };
  newPage();
  page.drawText(t(status(i)), { x: M, y, size: 8.5, font, color: i.frozen ? rgb(0.05, 0.45, 0.25) : grey }); y -= 14;

  const cols: { h: string; w: number; r?: boolean }[] = [
    { h: "Officer (Assigned To)", w: 170 }, { h: "Loans", w: 40, r: true }, { h: "Repaid (GHS)", w: 76, r: true }, { h: "Target (GHS)", w: 76, r: true },
    { h: "% target", w: 52, r: true }, { h: "Recovery", w: 56, r: true }, { h: "PAR", w: 44, r: true }, { h: "Repaid loans", w: 62, r: true },
    { h: "Receipts", w: 54, r: true }, { h: "Visits", w: 44, r: true }, { h: "Rec. keep", w: 52, r: true }, { h: "Score", w: 44, r: true },
  ];
  const drawHead = () => {
    page.drawRectangle({ x: M, y: y - 6, width: W - 2 * M, height: 20, color: navy });
    let x = M + 4;
    cols.forEach((c) => { const tx = t(c.h); page.drawText(tx, { x: c.r ? x + c.w - 8 - bold.widthOfTextAtSize(tx, 7.5) : x, y: y, size: 7.5, font: bold, color: rgb(1, 1, 1) }); x += c.w; });
    y -= 22;
  };
  drawHead();
  L.forEach((r, k) => {
    if (y < 60) { newPage(); drawHead(); }
    if (k % 2) page.drawRectangle({ x: M, y: y - 5, width: W - 2 * M, height: 16, color: rgb(0.957, 0.965, 0.977) });
    const cells = [r.name, String(r.loans), Math.round(r.repaid).toLocaleString("en-GB"), Math.round(r.target).toLocaleString("en-GB"), fmtPct(r.vsTarget), fmtPct(r.recovery), fmtPct(r.par), r.settled, fmtPct(r.receipts), `${r.visits}/${i.visitTarget}`, fmtPct(r.record), r.score == null ? "-" : `${r.score}${r.assessed < 100 ? "*" : ""}`];
    let x = M + 4;
    cols.forEach((c, ci) => {
      const f = ci === 11 ? bold : font; const tx = fit(cells[ci], f, 8, c.w - 10);
      page.drawText(tx, { x: c.r ? x + c.w - 8 - f.widthOfTextAtSize(tx, 8) : x, y, size: 8, font: f, color: ci === 11 ? navy : rgb(0.1, 0.1, 0.1) });
      x += c.w;
    });
    y -= 16;
  });
  if (L.length === 0) { page.drawText("No assigned officers have figures for this month yet.", { x: M, y, size: 9, font, color: grey }); y -= 16; }
  const tr = L.reduce((a, r) => a + r.repaid, 0), tt = L.reduce((a, r) => a + r.target, 0);
  page.drawLine({ start: { x: M, y: y + 10 }, end: { x: W - M, y: y + 10 }, thickness: 1.2, color: gold });
  page.drawText(t(`Region total: ${L.reduce((a, r) => a + r.loans, 0).toLocaleString("en-GB")} loans  |  repaid ${ghs(tr)} of ${ghs(tt)} target (${tt > 0 ? Math.round((tr / tt) * 100) : 0}%)`), { x: M + 4, y: y - 4, size: 9, font: bold, color: navy });
  y -= 18;
  page.drawText("* some weight is not yet assessed.  Score = weighted average of the measures below.", { x: M, y, size: 7.5, font, color: grey }); y -= 22;

  const need = (h: number) => { if (y < 40 + h) { newPage(); } };
  need(20 + i.measures.length * 13);
  page.drawText("Measures, targets and weights", { x: M, y, size: 10, font: bold, color: navy }); y -= 14;
  i.measures.forEach((m) => {
    need(14);
    page.drawText(t(`${m.weight}%`), { x: M, y, size: 8, font: bold, color: navy });
    page.drawText(fit(m.measure, bold, 8, 170), { x: M + 34, y, size: 8, font: bold, color: rgb(0.1, 0.1, 0.1) });
    page.drawText(fit(m.target, font, 8, W - 2 * M - 220), { x: M + 214, y, size: 8, font, color: grey });
    y -= 13;
  });
  if (i.notes.length) {
    y -= 10; need(40);
    page.drawText("Monitoring notes", { x: M, y, size: 10, font: bold, color: navy }); y -= 14;
    for (const x of i.notes) {
      const head = t(`${when(x.createdAt)} - ${x.authorName}${x.officerName ? ` (re ${x.officerName})` : ""}`);
      const words = t(x.body).split(/\s+/); const wrap: string[] = []; let cur = "";
      for (const w of words) { const next = cur ? `${cur} ${w}` : w; if (font.widthOfTextAtSize(next, 8.5) > W - 2 * M - 12) { wrap.push(cur); cur = w; } else cur = next; }
      if (cur) wrap.push(cur);
      need(14 + wrap.length * 11);
      page.drawText(head, { x: M, y, size: 8, font: bold, color: grey }); y -= 11;
      wrap.forEach((ln) => { page.drawText(ln, { x: M + 8, y, size: 8.5, font, color: rgb(0.1, 0.1, 0.1) }); y -= 11; });
      y -= 5;
    }
  }
  return Buffer.from(await pdf.save());
}
