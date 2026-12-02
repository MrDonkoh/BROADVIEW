import {
  amountInWords,
  officeLabel,
  PAYMENT_METHOD_LABELS,
  type LedgerLoan,
  type LedgerPayment,
} from "@/lib/shared/ledger";
import { BRAND, PLATFORM_LOGO_DATA_URL } from "@/lib/shared/platform-logo";
import { DEFAULT_LOAN_PRODUCTS } from "@/lib/shared/loan-products";

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const money = (n: number | null | undefined) =>
  (Number(n) || 0).toLocaleString("en-GH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Builds the printable temporary receipt (laid out like the official receipt). */
export function buildReceiptHtml(payment: LedgerPayment, loan: LedgerLoan): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const words = amountInWords(payment.amount);
  const product = DEFAULT_LOAN_PRODUCTS.find((p) => p.code === loan.productCode)?.name || loan.productCode;
  const when = new Date(payment.createdAt || payment.paymentDate);
  const date = when.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const time = when.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const method = payment.method ? PAYMENT_METHOD_LABELS[payment.method] : "—";
  const isMomo = payment.method === "MOMO";
  return `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(payment.receiptNumber)}</title>
<style>
  @page { size: A5 landscape; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 0; padding: 16px; background: #fff; }
  .r { max-width: 760px; margin: 0 auto; border: 1.5px solid #334155; padding: 18px 22px; position: relative; overflow: hidden; }
  .r > *:not(.wm) { position: relative; z-index: 1; }
  .wm { position: absolute; z-index: 0; left: 50%; top: 56%; width: 300px; transform: translate(-50%, -50%); opacity: .08; pointer-events: none; }
  .head { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #334155; padding-bottom: 8px; }
  .head .lh { height: 70px; max-width: 72%; object-fit: contain; object-position: left center; }
  .org { flex: 1; }
  .org h1 { margin: 0; font-size: 22px; letter-spacing: .5px; color: #0A192F; line-height: 1.1; }
  .no { font-family: "Courier New", monospace; font-size: 18px; color: #b91c1c; font-weight: bold; text-align: right; }
  .addr { font-family: Georgia, serif; font-size: 10px; text-align: right; margin-top: 4px; color: #334155; }
  .title { text-align: center; margin: 10px 0 2px; font-size: 20px; font-weight: 800; letter-spacing: 1px; color: #0A192F; }
  .temp { text-align: center; font-size: 10px; color: #b45309; font-weight: bold; margin-bottom: 10px; text-transform: uppercase; }
  table.box { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 10px; }
  table.box td { border: 1px solid #334155; padding: 5px 8px; vertical-align: top; }
  .lbl { color: #475569; }
  .line { display: flex; gap: 8px; font-size: 13px; margin: 8px 0; align-items: baseline; }
  .line .v { flex: 1; border-bottom: 1px dotted #64748b; padding: 0 4px 2px; font-weight: bold; }
  .grid { display: flex; gap: 16px; }
  .grid .line { flex: 1; }
  .amt { display: inline-flex; border: 1.5px solid #334155; font-size: 18px; font-weight: bold; margin-top: 6px; }
  .amt span { padding: 6px 10px; }
  .amt span:first-child { border-right: 1.5px solid #334155; font-size: 13px; }
  .foot { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 18px; font-size: 12px; }
  .sig { text-align: center; min-width: 200px; }
  .sig img { display: block; height: 46px; max-width: 190px; margin: 0 auto -4px; object-fit: contain; }
  .sig .s { border-top: 1px dotted #334155; padding-top: 3px; margin-top: 26px; }
  .sig img + .s { margin-top: 0; }
  .officer { font-size: 12px; }
  .note { font-size: 9.5px; color: #64748b; margin-top: 10px; border-top: 1px dashed #cbd5e1; padding-top: 6px; }
  .btns { text-align: center; margin: 14px 0; }
  .btns button { font-size: 14px; padding: 8px 18px; margin: 0 4px; cursor: pointer; }
  @media print { .btns { display: none; } body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head><body>
<div class="btns"><button onclick="window.print()">Print</button><a href="/api/ledger/receipt/pdf?receiptNumber=${encodeURIComponent(payment.receiptNumber)}"><button>Download PDF</button></a><button onclick="window.close()">Close</button></div>
<div class="r">
  <img class="wm" src="${PLATFORM_LOGO_DATA_URL}" alt="">
  <div class="head">
    <img class="lh" src="${origin}${BRAND.letterhead}" alt="Microfinance and Small Loans Centre — Office of the President">
    <div class="org"></div>
    <div>
      <div class="no">${esc(payment.receiptNumber)}</div>
      <div class="addr">${esc(officeLabel(loan.officeId))}</div>
    </div>
  </div>
  <div class="title">OFFICIAL RECEIPT</div>
  <div class="temp">Temporary field receipt</div>
  <table class="box">
    <tr><td style="width:65%"><span class="lbl">Received From:</span> <b>${esc(loan.clientName)}</b></td><td><span class="lbl">Date:</span> <b>${esc(date)} ${esc(time)}</b></td></tr>
    <tr><td><span class="lbl">Address:</span> ${esc(loan.location || loan.gpsAddress || loan.municipalDistrict || "—")}</td><td><span class="lbl">Code No. (Loan):</span> <b>${esc(loan.loanNumber)}</b></td></tr>
  </table>
  <div class="line"><span>The sum of</span><span class="v">${esc(words.cedis)} Ghana Cedis${words.pesewas !== "Zero" ? `, ${esc(words.pesewas)} Pesewas` : ""}</span></div>
  <div class="line"><span>Being</span><span class="v">Repayment of ${esc(/loan/i.test(product) ? product : `${product} loan`)}</span></div>
  <div class="grid">
    <div class="line"><span>Payment method:</span><span class="v">${esc(method)}</span></div>
    <div class="line"><span>${isMomo ? "MoMo Transaction ID:" : "Cash/Cheque No:"}</span><span class="v">${esc(payment.reference || (payment.method === "CASH" ? "Cash" : "—"))}</span></div>
  </div>
  <div class="grid">
    <div class="line"><span>Balance before:</span><span class="v">GH₵ ${money((payment.balanceAfter ?? 0) + payment.amount)}</span></div>
    <div class="line"><span>Balance after payment:</span><span class="v">GH₵ ${money(payment.balanceAfter)}</span></div>
  </div>
  <div class="foot">
    <div>
      <div class="amt"><span>GH₵</span><span>${money(payment.amount)}</span></div>
      <div class="officer" style="margin-top:8px">Issued by: <b>${esc(payment.officerName || "")}</b><br>${esc(payment.officerRole || "")}</div>
    </div>
    <div class="sig">${payment.officerSignature ? `<img src="${payment.officerSignature}" alt="Officer signature">` : ""}<div class="s">Officer&#39;s Signature</div></div>
  </div>
  <div class="note">Generated by GRIMS · Receipt ${esc(payment.receiptNumber)} · Recorded ${esc(new Date(payment.createdAt).toISOString().replace("T", " ").slice(0, 16))} UTC${payment.officerSignature ? " · Signed electronically by the issuing officer" : ""}.</div>
</div>
</body></html>`;
}

export function openReceiptWindow(payment: LedgerPayment, loan: LedgerLoan) {
  const w = window.open("", "_blank", "width=860,height=720");
  if (!w) {
    alert("Please allow pop-ups for GRIMS to print receipts.");
    return;
  }
  const write = (p: LedgerPayment, l: LedgerLoan) => {
    w.document.open();
    w.document.write(buildReceiptHtml(p, l));
    w.document.close();
  };
  const flags = payment as LedgerPayment & { hasOfficerSignature?: boolean; hasPayeeSignature?: boolean };
  if ((flags.hasOfficerSignature && !payment.officerSignature) || (flags.hasPayeeSignature && !payment.payeeSignature)) {
    w.document.write("<p style='font-family:Arial;padding:24px'>Loading receipt…</p>");
    fetch(`/api/ledger/receipt?receiptNumber=${encodeURIComponent(payment.receiptNumber)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? write(j.payment, j.loan) : write(payment, loan)))
      .catch(() => write(payment, loan));
    return;
  }
  write(payment, loan);
}
