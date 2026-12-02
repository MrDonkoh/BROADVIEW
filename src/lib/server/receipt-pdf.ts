import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { amountInWords, officeLabel, PAYMENT_METHOD_LABELS, type LedgerLoan, type LedgerPayment } from "@/lib/shared/ledger";
import { PLATFORM_LOGO_DATA_URL } from "@/lib/shared/platform-logo";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";

const NAVY = rgb(10 / 255, 25 / 255, 47 / 255);
const SLATE = rgb(51 / 255, 65 / 255, 85 / 255);
const GREY = rgb(100 / 255, 116 / 255, 139 / 255);
const RED = rgb(185 / 255, 28 / 255, 28 / 255);
const AMBER = rgb(180 / 255, 83 / 255, 9 / 255);
const money = (n: number | null | undefined) =>
  (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Standard PDF fonts cannot draw the cedi sign, so "GHS" is used.
const safe = (s: unknown) => String(s ?? "").replace(/₵/g, "S").replace(/[^\x20-\x7E]/g, "?");

function fit(text: string, font: PDFFont, size: number, max: number) {
  let t = safe(text);
  while (t.length > 3 && font.widthOfTextAtSize(t, size) > max) t = t.slice(0, -2);
  return t.length < safe(text).length ? `${t.slice(0, -1)}…`.replace("…", "...") : t;
}

/** Builds an A5-landscape PDF receipt. Letterhead/logo come from the tenant's own branding once set. */
export async function buildReceiptPdf(payment: LedgerPayment, loan: LedgerLoan): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Receipt ${payment.receiptNumber}`);
  pdf.setAuthor("BROADVIEW");
  const page: PDFPage = pdf.addPage([595.28, 419.53]);
  const reg = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.CourierBold);
  const logo = await pdf.embedPng(Buffer.from(PLATFORM_LOGO_DATA_URL.split(",")[1]!, "base64"));
  const W = page.getWidth();
  const L = 28, R = W - 28;
  page.drawRectangle({ x: 18, y: 14, width: W - 36, height: 392, borderColor: SLATE, borderWidth: 1.2 });

  // Watermark: platform emblem, faint, centred behind the receipt body
  const wmH = 210, wmW = (logo.width / logo.height) * wmH;
  page.drawImage(logo, { x: (W - wmW) / 2, y: 70, width: wmW, height: wmH, opacity: 0.08 });

  // Letterhead: a tenant's uploaded letterhead/logo takes over here once branding settings exist;
  // falls back to the platform emblem + name.
  let letterhead: Awaited<ReturnType<typeof pdf.embedPng>> | null = null;
  try {
    letterhead = await pdf.embedPng(fs.readFileSync(path.join(process.cwd(), "public", "brand", "tenant-letterhead.png")));
  } catch { /* not installed */ }
  if (letterhead) {
    const hh = 58, hw = Math.min((letterhead.width / letterhead.height) * hh, 330);
    page.drawImage(letterhead, { x: L, y: 340, width: hw, height: (hw / letterhead.width) * letterhead.height });
  } else {
    const lh = 52, lw = (logo.width / logo.height) * lh;
    page.drawImage(logo, { x: L, y: 342, width: lw, height: lh });
    page.drawText("BROADVIEW", { x: L + lw + 12, y: 374, size: 17, font: bold, color: NAVY });
    page.drawText("LENDING PLATFORM", { x: L + lw + 12, y: 354, size: 17, font: bold, color: NAVY });
  }
  const no = safe(payment.receiptNumber);
  page.drawText(no, { x: R - mono.widthOfTextAtSize(no, 14), y: 376, size: 14, font: mono, color: RED });
  const sub1 = officeLabel(loan.officeId);
  page.drawText(sub1, { x: R - reg.widthOfTextAtSize(sub1, 8), y: 362, size: 8, font: reg, color: SLATE });
  page.drawLine({ start: { x: L, y: 336 }, end: { x: R, y: 336 }, thickness: 1.5, color: SLATE });

  const t = "OFFICIAL RECEIPT";
  page.drawText(t, { x: (W - bold.widthOfTextAtSize(t, 16)) / 2, y: 314, size: 16, font: bold, color: NAVY });
  const tmp = "TEMPORARY FIELD RECEIPT";
  page.drawText(tmp, { x: (W - bold.widthOfTextAtSize(tmp, 7.5)) / 2, y: 302, size: 7.5, font: bold, color: AMBER });

  // Box: Received from / Date / Address / Code
  const bx = L, by = 252, bw = R - L, bh = 42, split = bx + bw * 0.64;
  page.drawRectangle({ x: bx, y: by, width: bw, height: bh, borderColor: SLATE, borderWidth: 0.8 });
  page.drawLine({ start: { x: bx, y: by + bh / 2 }, end: { x: bx + bw, y: by + bh / 2 }, thickness: 0.8, color: SLATE });
  page.drawLine({ start: { x: split, y: by }, end: { x: split, y: by + bh }, thickness: 0.8, color: SLATE });
  const when = new Date(payment.createdAt || payment.paymentDate);
  const dateStr = when.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Accra" });
  const cell = (label: string, value: string, x: number, y: number, max: number) => {
    page.drawText(label, { x: x + 5, y, size: 9, font: reg, color: GREY });
    const lx = x + 5 + reg.widthOfTextAtSize(label, 9) + 4;
    page.drawText(fit(value, bold, 9.5, max - (lx - x) - 6), { x: lx, y, size: 9.5, font: bold, color: NAVY });
  };
  cell("Received From:", loan.clientName, bx, by + bh / 2 + 7, split - bx);
  cell("Date:", dateStr, split, by + bh / 2 + 7, bx + bw - split);
  cell("Address:", loan.location || loan.gpsAddress || loan.municipalDistrict || "-", bx, by + 7, split - bx);
  cell("Loan No.:", loan.loanNumber, split, by + 7, bx + bw - split);

  const line = (label: string, value: string, x: number, y: number, w: number) => {
    page.drawText(label, { x, y, size: 10, font: reg, color: SLATE });
    const vx = x + reg.widthOfTextAtSize(label, 10) + 6;
    page.drawLine({ start: { x: vx, y: y - 3 }, end: { x: x + w, y: y - 3 }, thickness: 0.5, color: GREY, dashArray: [1.5, 1.5] });
    page.drawText(fit(value, bold, 10, x + w - vx - 4), { x: vx + 3, y, size: 10, font: bold, color: NAVY });
  };
  const words = amountInWords(payment.amount);
  line("The sum of", `${words.cedis} Ghana Cedis${words.pesewas !== "Zero" ? `, ${words.pesewas} Pesewas` : ""}`, L, 228, R - L);
  const product = DEFAULT_LOAN_PRODUCTS.find((p) => p.code === loan.productCode)?.name || loan.productCode;
  line("Being", `Repayment of ${/loan/i.test(product) ? product : `${product} loan`}`, L, 206, R - L);
  const half = (R - L - 16) / 2;
  line("Payment method:", payment.method ? PAYMENT_METHOD_LABELS[payment.method] : "-", L, 184, half);
  line(payment.method === "MOMO" ? "MoMo Transaction ID:" : "Cash/Cheque No:", payment.reference || (payment.method === "CASH" ? "Cash" : "-"), L + half + 16, 184, half);
  line("Balance before:", `GHS ${money((payment.balanceAfter ?? 0) + payment.amount)}`, L, 162, half);
  line("Balance after payment:", `GHS ${money(payment.balanceAfter)}`, L + half + 16, 162, half);

  // Amount box
  const amt = money(payment.amount);
  const aw = bold.widthOfTextAtSize(amt, 16) + 20;
  page.drawRectangle({ x: L, y: 110, width: 40 + aw, height: 30, borderColor: SLATE, borderWidth: 1.2 });
  page.drawLine({ start: { x: L + 40, y: 110 }, end: { x: L + 40, y: 140 }, thickness: 1.2, color: SLATE });
  page.drawText("GHS", { x: L + 8, y: 121, size: 10, font: bold, color: NAVY });
  page.drawText(amt, { x: L + 50, y: 119, size: 16, font: bold, color: NAVY });
  page.drawText("Issued by:", { x: L, y: 92, size: 9, font: reg, color: GREY });
  page.drawText(fit(payment.officerName || "", bold, 9.5, 180), { x: L + 46, y: 92, size: 9.5, font: bold, color: NAVY });
  page.drawText(fit(payment.officerRole || "", reg, 9, 220), { x: L, y: 80, size: 9, font: reg, color: SLATE });

  const sig = async (label: string, x: number, dataUrl?: string | null) => {
    if (dataUrl && /^data:image\/png;base64,/.test(dataUrl)) {
      try {
        const img = await pdf.embedPng(Buffer.from(dataUrl.split(",")[1]!, "base64"));
        const h = Math.min(36, img.height), w = Math.min(140, (img.width / img.height) * h);
        const hh = (w / img.width) * img.height;
        page.drawImage(img, { x: x + (150 - w) / 2, y: 105, width: w, height: Math.min(hh, 40) });
      } catch { /* unreadable signature — leave the line blank */ }
    }
    page.drawLine({ start: { x, y: 104 }, end: { x: x + 150, y: 104 }, thickness: 0.6, color: SLATE, dashArray: [1.5, 1.5] });
    page.drawText(label, { x: x + (150 - reg.widthOfTextAtSize(label, 9)) / 2, y: 92, size: 9, font: reg, color: SLATE });
  };
  await sig("Officer's Signature", R - 150, payment.officerSignature);

  page.drawLine({ start: { x: L, y: 62 }, end: { x: R, y: 62 }, thickness: 0.4, color: GREY, dashArray: [2, 2] });
  const foot = `Generated by BROADVIEW  |  Receipt ${payment.receiptNumber}${payment.officerSignature ? "  |  Signed electronically by the issuing officer" : ""}`;
  page.drawText(fit(foot, reg, 7.5, R - L), { x: L, y: 50, size: 7.5, font: reg, color: GREY });
  if (payment.fieldVisitNotes) {
    page.drawText(fit(`Visit notes: ${payment.fieldVisitNotes}`, reg, 7.5, R - L), { x: L, y: 38, size: 7.5, font: reg, color: GREY });
  }
  return pdf.save();
}

/** Signed token so a client can open their receipt PDF from an SMS link without logging in. */
export function receiptToken(receiptNumber: string): string {
  const secret = process.env.GRIMS_SESSION_SECRET || "broadview-dev-only-insecure-default-hmac-secret";
  return crypto.createHmac("sha256", `receipt:${secret}`).update(receiptNumber).digest("base64url").slice(0, 24);
}
export function verifyReceiptToken(receiptNumber: string, token: string): boolean {
  const expected = receiptToken(receiptNumber);
  return token.length === expected.length && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected));
}
export function publicReceiptUrl(receiptNumber: string): string | null {
  const base = (process.env.GRIMS_PUBLIC_BASE_URL || "").replace(/\/$/, "");
  if (!base) return null;
  return `${base}/api/public/receipt?r=${encodeURIComponent(receiptNumber)}&t=${receiptToken(receiptNumber)}`;
}
