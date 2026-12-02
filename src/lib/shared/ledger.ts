/**
 * BROADVIEW Repayment Ledger — shared types and balance calculations.
 * The calculations mirror the approved Excel template (v1.1) exactly, so the
 * app and the downloaded workbook always show the same balances.
 */

export type LedgerPaymentMethod = "CASH" | "MOMO" | "BANK_DEPOSIT" | "CHEQUE";
export type LedgerCollectedAt = "FIELD_VISIT" | "OFFICE" | "BANK" | "MOMO_REMOTE";

export interface LedgerLoan {
  loanNumber: string;
  clientName: string;
  clientType: "INDIVIDUAL" | "GROUP";
  productCode: string; // see DEFAULT_LOAN_PRODUCTS
  reportCategory?: string | null; // e.g. MICRO CREDIT (legacy report grouping)
  officeId: string | null; // REG-HQ, DIST-A … ; null = unassigned
  creditOfficer?: string | null;
  /** The member of staff the loan is currently assigned to for follow-up (E-Tool "Assigned to"). */
  assignedTo?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
  /** Group loans only: the chairperson who answers for the group. */
  chairpersonName?: string | null;
  chairpersonPhone?: string | null;
  gender?: string | null;
  beneficiaries?: number | null;
  businessActivity?: string | null;
  municipalDistrict?: string | null;
  constituency?: string | null;
  location?: string | null;
  gpsAddress?: string | null;
  gpsLat?: number | null;
  gpsLng?: number | null;
  gpsCapturedAt?: string | null;
  guarantor?: string | null;
  assetRegNo?: string | null;
  accountNo?: string | null;
  loanAmount: number;
  ratePerMonth: number;
  tenureMonths: number | null;
  frequency?: string | null;
  agreedInterest?: number | null;
  deposit: number;
  disbursementDate: string | null;
  firstDueDate: string | null;
  paidBeforeGrims: number;
  dataSource?: string | null;
  reviewNotes?: string | null;
  /** Archived (removed from all lists and figures, can be restored) */
  archivedAt?: string | null;
  archivedBy?: string | null;
  archiveReason?: string | null;
  remarks?: string | null;
  /** Carried over from the E-Tool Ledger so the spreadsheet can show the loan as the file does. */
  sourceSheet?: "CASH LOANS" | "TRICYCLE" | null;
  sourceOrder?: number | null;
  /** What the file says where a proper date could not be read (for example a bare year). */
  disbursementNote?: string | null;
  /** Comments attached to this loan's own cells in the file, by field. */
  cellNotes?: Record<string, string> | null;
  /** Formulas typed into the file in place of a figure, by field (for example "=9679*2"). */
  sourceFormulas?: Record<string, string> | null;
  /** Tricycles: the monthly instalment set out in the file. */
  instalmentPlan?: { principal: number | null; interest: number | null; total: number | null } | null;
  custom?: Record<string, string>;
  createdAt?: string;
  updatedAt?: string;
}

export interface LedgerPayment {
  id: string;
  receiptNumber: string;
  loanNumber: string;
  paymentDate: string; // ISO date (yyyy-mm-dd) or datetime
  amount: number;
  method: LedgerPaymentMethod | null;
  reference?: string | null; // MoMo / bank reference
  collectedAt: LedgerCollectedAt | null;
  officerUid?: string | null;
  officerName?: string | null;
  officerRole?: string | null;
  officeId?: string | null;
  description?: string | null;
  balanceAfter?: number | null;
  recordedByName?: string | null;
  fieldVisitNotes?: string | null;
  isTemporaryReceipt?: boolean;
  /** Officer's handwritten signature (PNG data URL) captured when the receipt was issued */
  officerSignature?: string | null;
  /** Client's signature (optional, signed on the officer's device) */
  payeeSignature?: string | null;
  /** Set when the receipt was issued offline and synced later */
  offlineId?: string | null;
  /** Where the officer was when the receipt was issued (if the device had GPS) */
  gpsLat?: number | null;
  gpsLng?: number | null;
  offlineDeviceId?: string | null;
  syncedAt?: string | null;
  /** Offline receipts are reviewed by a System Administrator after syncing */
  reviewStatus?: "PENDING_REVIEW" | "VERIFIED" | "REJECTED" | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewNote?: string | null;
  /** Instalment column (1–24) this payment sits in on the E-Tool Ledger, when it came from there. */
  instalmentNo?: number | null;
  /** The comment on that instalment in the file: who entered it, the date and the receipt number. */
  sourceComment?: string | null;
  sourceFormula?: string | null;
  createdAt: string;
}

/** A rejected (reversed) receipt stays on record for audit but no longer counts as money received. */
export const countsAsPaid = (p: LedgerPayment) => p.reviewStatus !== "REJECTED";

export interface LedgerLoanComputed {
  interest: number;
  totalRepayable: number;
  instalment: number | null;
  expiryDate: string | null;
  totalPaid: number;
  outstanding: number;
  principalPaid: number;
  interestPaid: number;
  instalmentsDue: number | null;
  amountDue: number | null;
  arrears: number | null;
  recoveryRate: number | null;
  lastPaymentDate: string | null;
  status: "ACTIVE" | "IN ARREARS" | "CLOSED";
}

export const OFFICE_LABELS: Record<string, string> = {
  "REG-HQ": "REGIONAL OFFICE",
  "DIST-A": "MADINA",
  "DIST-B": "NEWTOWN",
  "DIST-C": "DOME",
  "DIST-D": "TEMA",
  "DIST-E": "AMA ZONAL",
  "DIST-F": "WEIJA",
};
export const officeLabel = (id: string | null | undefined) =>
  (id && OFFICE_LABELS[id]) || "UNASSIGNED";

export const PAYMENT_METHOD_LABELS: Record<LedgerPaymentMethod, string> = {
  CASH: "Cash",
  MOMO: "Mobile Money (MoMo)",
  BANK_DEPOSIT: "Bank Deposit",
  CHEQUE: "Cheque",
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}
function addMonths(d: Date, n: number): Date {
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return r;
}
/** Excel DATEDIF(start, end, "m"): completed months. */
function fullMonths(start: Date, end: Date): number {
  let m = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + (end.getUTCMonth() - start.getUTCMonth());
  if (end.getUTCDate() < start.getUTCDate()) m -= 1;
  return Math.max(0, m);
}
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function computeLedgerLoan(
  loan: LedgerLoan,
  payments: LedgerPayment[],
  asAt: Date = new Date()
): LedgerLoanComputed {
  payments = payments.filter(countsAsPaid);
  const amount = Number(loan.loanAmount) || 0;
  const tenure = Number(loan.tenureMonths) || 0;
  const interest =
    loan.agreedInterest !== null && loan.agreedInterest !== undefined
      ? Number(loan.agreedInterest)
      : amount * (Number(loan.ratePerMonth) || 0) * tenure;
  const totalRepayable = amount + interest;
  const instalment = tenure > 0 ? totalRepayable / tenure : null;
  const disb = parseDate(loan.disbursementDate);
  const expiry = disb && tenure > 0 ? addMonths(disb, tenure) : null;
  const own = payments.filter((p) => p.loanNumber === loan.loanNumber);
  const repaid = own.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const totalPaid = (Number(loan.deposit) || 0) + (Number(loan.paidBeforeGrims) || 0) + repaid;
  const outstanding = totalRepayable - totalPaid;
  const principalPaid = totalRepayable > 0 ? Math.min(amount, (totalPaid * amount) / totalRepayable) : 0;
  const firstDue = parseDate(loan.firstDueDate) || (disb ? addMonths(disb, 1) : null);
  let instalmentsDue: number | null = null;
  if (tenure > 0 && firstDue) {
    instalmentsDue = asAt < firstDue ? 0 : Math.min(tenure, fullMonths(firstDue, asAt) + 1);
  }
  const scheduledDue =
    instalmentsDue !== null && instalment !== null ? Math.min(totalRepayable, instalmentsDue * instalment) : null;
  // A loan on the book with no repayment schedule (no release date / tenure) has no
  // instalment-based "amount due". Rather than drop it from the arrears picture, the whole
  // outstanding balance is treated as overdue, so every owing loan is accounted for and the
  // reports reconcile with loans on book (region decision, 12-Nov-2026).
  const amountDue =
    scheduledDue !== null ? scheduledDue : outstanding > 0.5 ? totalRepayable : null;
  const arrears = amountDue !== null ? Math.max(0, amountDue - totalPaid) : null;
  const recoveryRate = amountDue && amountDue > 0 ? totalPaid / amountDue : null;
  const last = own
    .map((p) => p.paymentDate)
    .filter(Boolean)
    .sort()
    .pop() || null;
  const status: LedgerLoanComputed["status"] =
    outstanding <= 0.5 ? "CLOSED" : (arrears ?? 0) > 0.5 ? "IN ARREARS" : "ACTIVE";
  return {
    interest: round2(interest),
    totalRepayable: round2(totalRepayable),
    instalment: instalment === null ? null : round2(instalment),
    expiryDate: isoDate(expiry),
    totalPaid: round2(totalPaid),
    outstanding: round2(outstanding),
    principalPaid: round2(principalPaid),
    interestPaid: round2(totalPaid - principalPaid),
    instalmentsDue,
    amountDue: amountDue === null ? null : round2(amountDue),
    arrears: arrears === null ? null : round2(arrears),
    recoveryRate,
    lastPaymentDate: last ? last.slice(0, 10) : null,
    status,
  };
}

/** Google Maps helpers (no API key needed). */
export function mapsQuery(loan: Pick<LedgerLoan, "gpsLat" | "gpsLng" | "gpsAddress" | "location" | "municipalDistrict">): string | null {
  if (loan.gpsLat != null && loan.gpsLng != null) return `${loan.gpsLat},${loan.gpsLng}`;
  const parts = [loan.gpsAddress, loan.location, loan.municipalDistrict].filter(Boolean) as string[];
  if (!parts.length) return null;
  const text = parts.join(", ");
  return /ghana/i.test(text) ? text : `${text}, Ghana`;
}
export const mapsDirectionsUrl = (q: string) =>
  `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(q)}&travelmode=driving`;
export const mapsEmbedUrl = (q: string) =>
  `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=16&hl=en&output=embed`;

/** Amount in words, Ghana Cedis and Pesewas (as shown on the receipt). */
export function amountInWords(amount: number): { cedis: string; pesewas: string } {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const under1000 = (n: number): string => {
    const h = Math.floor(n / 100), r = n % 100;
    const rest = r < 20 ? ones[r] : `${tens[Math.floor(r / 10)]}${r % 10 ? "-" + ones[r % 10] : ""}`;
    return [h ? `${ones[h]} Hundred` : "", rest].filter(Boolean).join(h && rest ? " and " : "");
  };
  const words = (n: number): string => {
    if (n === 0) return "Zero";
    const parts: string[] = [];
    for (const [v, name] of [[1e9, "Billion"], [1e6, "Million"], [1e3, "Thousand"]] as const) {
      if (n >= v) { parts.push(`${under1000(Math.floor(n / v))} ${name}`); n %= v; }
    }
    if (n) parts.push(under1000(n));
    return parts.join(" ");
  };
  const total = Math.round(amount * 100);
  return { cedis: words(Math.floor(total / 100)), pesewas: words(total % 100) };
}

/** Contact person without phone numbers ("Ama Mensah (0244…), Kofi (0277…)" → "Ama Mensah, Kofi"). */
export function contactNameOnly(v?: string | null): string {
  if (!v) return "";
  return v
    .replace(/\(\s*[+\d][\d\s\-/]*\)/g, ",")
    .replace(/\+?\d[\d\s\-/]{6,}\d/g, ",")
    .replace(/\(\s*\)/g, "")
    .split(/[,;/]|\s{2,}/)
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter((x) => x && /[A-Za-z]/.test(x))
    .join(", ");
}

/** Gender for display: Male / Female only (groups and unknown → blank). */
export function genderLabel(v?: string | null): string {
  const g = String(v || "").trim().toUpperCase();
  return g === "MALE" || g === "M" ? "Male" : g === "FEMALE" || g === "F" ? "Female" : "";
}
