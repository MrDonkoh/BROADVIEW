import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { SessionUser } from "@/types/database";
import { hasCrossOfficeAccess, canReadAllLedgerOffices } from "@/lib/server/rbac";
import {
  computeLedgerLoan,
  type LedgerLoan,
  type LedgerPayment,
  type LedgerPaymentMethod,
  type LedgerCollectedAt,
} from "@/lib/shared/ledger";
import {
  DEFAULT_LEDGER_TEMPLATE,
  applyV12Layout,
  V12_MARK,
  CORE_LEDGER_KEYS,
  type LedgerTemplateConfig,
  type LedgerTemplateColumn,
} from "@/lib/shared/ledger-template";
import { appendAuditLog } from "./db";
import { offlineAnnouncements } from "./comms";

const DATA_DIR = path.join(process.cwd(), ".data");
const LEDGER_PATH = path.join(DATA_DIR, "grims-ledger.json");
/** The newest ledger-seed-<date>.json in docs/ is the data BROADVIEW starts from, if present. */
const SEED_PATH = (() => {
  const dir = path.join(process.cwd(), "docs");
  try {
    const seeds = fs.readdirSync(dir).filter((f) => /^ledger-seed-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    if (seeds.length) return path.join(dir, seeds[seeds.length - 1]);
  } catch {
    /* no docs folder yet */
  }
  return path.join(dir, "ledger-seed-2026-10-31.json");
})();

export interface LedgerState {
  asAt: string;
  loans: LedgerLoan[];
  payments: LedgerPayment[];
  unmatchedReceipts: Array<Record<string, unknown>>;
  receiptCounters: Record<string, number>;
  template: LedgerTemplateConfig;
  templateHistory: Array<{ version: string; changedAt: string; changedBy: string; summary: string }>;
  /** Saved officer signatures, by user id */
  officerSignatures?: Record<string, { dataUrl: string; updatedAt: string }>;
  /** one-time data fixes already applied */
  migrations?: string[];
}

const SIG_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
export const isValidSignature = (v: unknown): v is string => typeof v === "string" && v.length < 120_000 && SIG_RE.test(v);

export function getSavedSignature(user: SessionUser) {
  return loadLedger().officerSignatures?.[user.uid] || null;
}
export async function saveSignature(user: SessionUser, dataUrl: string | null) {
  const s = loadLedger();
  s.officerSignatures = s.officerSignatures || {};
  if (dataUrl) {
    if (!isValidSignature(dataUrl)) return { ok: false as const, message: "Invalid signature image." };
    s.officerSignatures[user.uid] = { dataUrl, updatedAt: new Date().toISOString() };
  } else delete s.officerSignatures[user.uid];
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_TEMPLATE_UPDATED",
    recordReference: `signatures/${user.uid}`,
    summary: dataUrl ? `${user.fullName} saved a new receipt signature.` : `${user.fullName} removed their saved receipt signature.`,
  });
  return { ok: true as const };
}

/** Lists must not carry signature images (they are only needed on the receipt itself). */
export const withoutSignatures = (p: LedgerPayment) => {
  const { officerSignature, payeeSignature, ...rest } = p;
  return { ...rest, hasOfficerSignature: !!officerSignature, hasPayeeSignature: !!payeeSignature };
};

let cache: LedgerState | null = null;

function seedState(): LedgerState {
  const now = new Date().toISOString();
  let seed: { asAt?: string; loans?: LedgerLoan[]; payments?: Array<Record<string, unknown>>; unmatchedReceipts?: Array<Record<string, unknown>> } = {};
  if (fs.existsSync(SEED_PATH)) {
    seed = JSON.parse(fs.readFileSync(SEED_PATH, "utf8"));
  }
  const loans = (seed.loans || []).map((l) => ({ ...l, deposit: l.deposit || 0, paidBeforeGrims: l.paidBeforeGrims || 0, createdAt: now, updatedAt: now }));
  const payments: LedgerPayment[] = (seed.payments || []).map((p, i) => {
    // Instalments from the E-Tool Ledger keep their column, comment and (where one could
    // be read) date. An instalment with no readable date stays undated rather than being
    // given today's, which would count old money as received this month.
    const fromETool = typeof p.instalmentNo === "number";
    return {
      id: typeof p.id === "string" && p.id.startsWith("pay-import-") ? p.id : `pay-import-${i + 1}`,
      receiptNumber: String(p.receiptNumber || ""),
      loanNumber: String(p.loanNumber),
      paymentDate: fromETool ? String(p.paymentDate || "") : String(p.paymentDate || seed.asAt || now.slice(0, 10)),
      amount: Number(p.amount) || 0,
      method: null,
      collectedAt: null,
      description: fromETool
        ? `Instalment ${p.instalmentNo} — from the E-Tool Ledger${p.sourceComment ? ` (${String(p.sourceComment).replace(/\s*\n\s*/g, " ").trim()})` : ""}`
        : `${p.description || "Repayment"} — imported from Oct 2026 Monthly Credit Report`,
      recordedByName: fromETool ? `Data import (${seed.asAt || now.slice(0, 10)})` : "Data import (31-Oct-2026)",
      isTemporaryReceipt: false,
      ...(fromETool
        ? {
            instalmentNo: p.instalmentNo as number,
            sourceComment: (p.sourceComment as string) || null,
            sourceFormula: (p.sourceFormula as string) || null,
          }
        : {}),
      createdAt: now,
    };
  });
  return {
    asAt: seed.asAt || now.slice(0, 10),
    loans,
    payments,
    unmatchedReceipts: seed.unmatchedReceipts || [],
    receiptCounters: {},
    template: DEFAULT_LEDGER_TEMPLATE,
    templateHistory: [
      { version: "1.1", changedAt: "2026-11-06T00:00:00.000Z", changedBy: "BROADVIEW Admin", summary: "Template approved and loaded with data as at 31-Oct-2026." },
    ],
  };
}

export function loadLedger(): LedgerState {
  if (cache) return cache;
  const seedAvailable = fs.existsSync(SEED_PATH);
  if (fs.existsSync(LEDGER_PATH)) {
    const stored = JSON.parse(fs.readFileSync(LEDGER_PATH, "utf8")) as LedgerState;
    // Self-heal: a ledger created before the seed file was in place is empty — load the seed instead.
    const isEmpty = (stored.loans?.length ?? 0) === 0 && (stored.payments?.length ?? 0) === 0;
    if (!(isEmpty && seedAvailable)) {
      cache = stored;
      upgradeLayout(cache);
      fixUnidentifiedPayments(cache);
      scrubTricyclePII(cache);
      return cache;
    }
  }
  const seeded = seedState();
  if (!seedAvailable) {
    // Don't persist an empty ledger — wait until the seed file is present.
    cache = null;
    return seeded;
  }
  cache = seeded;
  upgradeLayout(cache);
  saveLedger(cache);
  fixUnidentifiedPayments(cache);
  scrubTricyclePII(cache);
  return cache;
}

/**
 * Tricycle beneficiaries are identified by their tricycle (loan) number only — their
 * names and contacts are kept out of BROADVIEW entirely. This removes any name, contact
 * person or phone still stored against a tricycle loan, and persists the change so it
 * never comes back. It runs on load, so it also cleans anything added later.
 */
function scrubTricyclePII(s: LedgerState): void {
  let changed = false;
  for (const l of s.loans) {
    if (l.productCode !== "TRICYCLE") continue;
    if (l.clientName !== l.loanNumber) { l.clientName = l.loanNumber; changed = true; }
    if (l.contactPerson != null && l.contactPerson !== "") { l.contactPerson = null; changed = true; }
    if (l.phone != null && l.phone !== "") { l.phone = null; changed = true; }
  }
  if (changed) saveLedger(s);
}

/** One-time move to the v1.2 sheet layout. */
function upgradeLayout(s: LedgerState) {
  s.templateHistory = s.templateHistory || [];
  if (s.templateHistory.some((h) => h.summary === V12_MARK)) return;
  const [maj, min] = (s.template.version || "1.1").split(".").map((n) => parseInt(n, 10) || 0);
  const version = `${maj}.${Math.max(min + 1, 2)}`;
  s.template = { ...s.template, version, approvedBy: "BROADVIEW Admin", approvedAt: "2026-11-06", columns: applyV12Layout(s.template.columns) };
  s.templateHistory.push({ version, changedAt: new Date().toISOString(), changedBy: "BROADVIEW Admin", summary: V12_MARK });
  if (fs.existsSync(LEDGER_PATH)) saveLedger(s);
}

export function saveLedger(state: LedgerState) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  cache = state;
  const tmp = `${LEDGER_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), "utf8");
  fs.renameSync(tmp, LEDGER_PATH);
}

export function canViewLedgerLoan(user: SessionUser, loan: LedgerLoan) {
  if (user.status !== "ACTIVE") return false;
  if (loan.archivedAt) return false; // archived loans are hidden everywhere (see listArchivedLoans)
  if (canReadAllLedgerOffices(user)) return true;
  return !!loan.officeId && loan.officeId === user.officeId;
}

const PAYMENT_ROLES = new Set([
  "SYSTEM_ADMIN",
  "REGIONAL_AUTHORIZER",
  "DISTRICT_ADMIN",
  "ACCOUNTS_OFFICER",
  "DISTRICT_OFFICER",
  "FIELD_OFFICER",
]);
export const canRecordPayments = (user: SessionUser) =>
  user.status === "ACTIVE" && PAYMENT_ROLES.has(user.role);
export const canEditLedgerLoans = canRecordPayments;

export function listLoansForUser(
  user: SessionUser,
  opts: {
    q?: string;
    officeId?: string | null;
    status?: string | null;
    year?: string | null;
    product?: string | null;
    limit?: number;
  }
) {
  const s = loadLedger();
  const q = (opts.q || "").trim().toLowerCase();
  const asAt = new Date();
  const out = [];
  // Disbursement years this user can see, so the year filter only offers real years.
  const years = new Set<string>();
  for (const loan of s.loans) {
    if (!canViewLedgerLoan(user, loan)) continue;
    if (opts.officeId && opts.officeId !== "ALL" && (loan.officeId || "UNASSIGNED") !== opts.officeId) continue;
    const loanYear = (loan.disbursementDate || "").slice(0, 4);
    if (/^\d{4}$/.test(loanYear)) years.add(loanYear);
    if (opts.year && opts.year !== "ALL" && loanYear !== opts.year) continue;
    if (opts.product && opts.product !== "ALL" && (loan.productCode || "") !== opts.product) continue;
    if (q) {
      const hay = `${loan.loanNumber} ${loan.clientName} ${loan.contactPerson || ""} ${loan.phone || ""} ${loan.location || ""} ${loan.assetRegNo || ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const computed = computeLedgerLoan(loan, s.payments, asAt);
    if (opts.status && opts.status !== "ALL" && computed.status !== opts.status) continue;
    out.push({ loan, computed });
  }
  out.sort((a, b) => a.loan.clientName.localeCompare(b.loan.clientName));
  const summary = {
    loans: out.length,
    loanAmount: 0,
    totalRepayable: 0,
    totalPaid: 0,
    outstanding: 0,
    arrears: 0,
    inArrears: 0,
    closed: 0,
  };
  for (const { loan, computed } of out) {
    summary.loanAmount += Number(loan.loanAmount) || 0;
    summary.totalRepayable += computed.totalRepayable;
    summary.totalPaid += computed.totalPaid;
    summary.outstanding += computed.outstanding;
    summary.arrears += computed.arrears ?? 0;
    if (computed.status === "IN ARREARS") summary.inArrears++;
    if (computed.status === "CLOSED") summary.closed++;
  }
  return {
    total: out.length,
    summary,
    items: out.slice(0, opts.limit ?? 200),
    years: [...years].sort((a, b) => b.localeCompare(a)),
  };
}

export function listPaymentsForUser(
  user: SessionUser,
  opts: { q?: string; officeId?: string | null; from?: string | null; to?: string | null; method?: string | null; limit?: number }
) {
  const s = loadLedger();
  const loans = new Map(s.loans.map((l) => [l.loanNumber, l]));
  const q = (opts.q || "").trim().toLowerCase();
  const items = [];
  let totalAmount = 0;
  for (const p of s.payments) {
    const loan = loans.get(p.loanNumber);
    if (!loan || !canViewLedgerLoan(user, loan)) continue;
    if (opts.officeId && opts.officeId !== "ALL" && (loan.officeId || "UNASSIGNED") !== opts.officeId) continue;
    const day = p.paymentDate.slice(0, 10);
    if (opts.from && day < opts.from) continue;
    if (opts.to && day > opts.to) continue;
    if (opts.method && opts.method !== "ALL" && (p.method || "UNKNOWN") !== opts.method) continue;
    if (q) {
      const hay = `${p.receiptNumber} ${p.loanNumber} ${loan.clientName} ${p.officerName || ""} ${p.reference || ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    if (p.reviewStatus !== "REJECTED") totalAmount += Number(p.amount) || 0;
    items.push({ payment: withoutSignatures(p) as LedgerPayment, loan });
  }
  items.sort((a, b) => (b.payment.paymentDate + b.payment.createdAt).localeCompare(a.payment.paymentDate + a.payment.createdAt));
  return { total: items.length, totalAmount: Math.round(totalAmount * 100) / 100, items: items.slice(0, opts.limit ?? 300) };
}

export function getLoanDetail(user: SessionUser, loanNumber: string) {
  const s = loadLedger();
  const loan = s.loans.find((l) => l.loanNumber === loanNumber);
  if (!loan || !canViewLedgerLoan(user, loan)) return null;
  const payments = s.payments
    .filter((p) => p.loanNumber === loanNumber)
    .sort((a, b) => (a.paymentDate + a.createdAt).localeCompare(b.paymentDate + b.createdAt));
  return { loan, payments, computed: computeLedgerLoan(loan, s.payments) };
}

function nextReceiptNumber(s: LedgerState): string {
  const year = String(new Date().getFullYear());
  s.receiptCounters[year] = (s.receiptCounters[year] || 0) + 1;
  return `GAR-TR-${year}-${String(s.receiptCounters[year]).padStart(6, "0")}`;
}

export async function recordLedgerPayment(
  user: SessionUser,
  input: {
    loanNumber: string;
    amount: number;
    method: LedgerPaymentMethod;
    reference?: string;
    collectedAt?: LedgerCollectedAt;
    notes?: string;
    gpsLat?: number | null;
    gpsLng?: number | null;
    officerSignature?: string | null;
    payeeSignature?: string | null;
    saveOfficerSignature?: boolean;
    /** Payment recorded on a device without internet and synced later */
    offline?: { id: string; receiptNumber: string; recordedAt: string; deviceId: string };
  }
): Promise<{ ok: true; payment: LedgerPayment; loan: LedgerLoan; duplicate?: boolean } | { ok: false; status: number; message: string }> {
  if (!canRecordPayments(user)) {
    return { ok: false, status: 403, message: "Your role does not permit recording payments." };
  }
  const s = loadLedger();
  if (input.offline) {
    const already = s.payments.find((p) => p.offlineId === input.offline!.id);
    if (already) {
      const l = s.loans.find((x) => x.loanNumber === already.loanNumber)!;
      return { ok: true, payment: already, loan: l, duplicate: true };
    }
  }
  const loan = s.loans.find((l) => l.loanNumber === input.loanNumber);
  if (!loan || !canViewLedgerLoan(user, loan)) {
    return { ok: false, status: 404, message: "Loan not found in your office scope." };
  }
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, message: "Enter a payment amount greater than zero." };
  }
  if (amount > 10_000_000) {
    return { ok: false, status: 400, message: "Amount is too large — please check it." };
  }
  if (!["CASH", "MOMO", "BANK_DEPOSIT", "CHEQUE"].includes(input.method)) {
    return { ok: false, status: 400, message: "Choose Cash or MoMo." };
  }
  const reference = (input.reference || "").trim();
  if (input.method === "MOMO" && reference.length < 4) {
    return { ok: false, status: 400, message: "Enter the MoMo transaction ID." };
  }
  const officerSignature = isValidSignature(input.officerSignature) ? input.officerSignature : s.officerSignatures?.[user.uid]?.dataUrl || null;
  if (!officerSignature) {
    return { ok: false, status: 400, message: "Please sign the receipt before issuing it." };
  }
  const payeeSignature = isValidSignature(input.payeeSignature) ? input.payeeSignature : null;
  if (input.saveOfficerSignature && isValidSignature(input.officerSignature)) {
    s.officerSignatures = s.officerSignatures || {};
    s.officerSignatures[user.uid] = { dataUrl: input.officerSignature, updatedAt: new Date().toISOString() };
  }
  const now = new Date();
  let receiptNumber = input.offline ? "" : nextReceiptNumber(s);
  let paymentDate = now.toISOString();
  if (input.offline) {
    const rn = String(input.offline.receiptNumber || "").slice(0, 40);
    receiptNumber = rn && !s.payments.some((p) => p.receiptNumber === rn) ? rn : `${rn || "GAR-TR-OFF"}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const t = new Date(input.offline.recordedAt);
    if (!Number.isNaN(t.getTime()) && t.getTime() <= now.getTime() + 5 * 60_000 && t.getTime() > now.getTime() - 60 * 86_400_000) paymentDate = t.toISOString();
  }
  const payment: LedgerPayment = {
    id: `pay-${now.getTime()}-${crypto.randomBytes(3).toString("hex")}`,
    receiptNumber,
    loanNumber: loan.loanNumber,
    paymentDate,
    amount,
    method: input.method,
    reference: reference || null,
    collectedAt: input.collectedAt || "FIELD_VISIT",
    officerUid: user.uid,
    officerName: user.fullName,
    officerRole: user.position || user.role,
    officeId: loan.officeId,
    description: `Repayment — ${loan.productCode.replace(/_/g, " ").toLowerCase()} loan`,
    recordedByName: user.fullName,
    fieldVisitNotes: (input.notes || "").trim() || null,
    isTemporaryReceipt: true,
    officerSignature,
    payeeSignature,
    ...(input.gpsLat != null && input.gpsLng != null ? { gpsLat: input.gpsLat, gpsLng: input.gpsLng } : {}),
    ...(input.offline ? { offlineId: input.offline.id, offlineDeviceId: input.offline.deviceId, syncedAt: now.toISOString(), reviewStatus: "PENDING_REVIEW" as const } : {}),
    createdAt: input.offline ? paymentDate : now.toISOString(),
  };
  s.payments.push(payment);
  payment.balanceAfter = computeLedgerLoan(loan, s.payments, now).outstanding;
  if (input.gpsLat != null && input.gpsLng != null && loan.gpsLat == null) {
    loan.gpsLat = input.gpsLat;
    loan.gpsLng = input.gpsLng;
    loan.gpsCapturedAt = now.toISOString();
  }
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid,
    staffId: user.employeeId,
    userName: user.fullName,
    userRole: user.role,
    officeId: user.officeId,
    officeName: user.officeName,
    action: "REPAYMENT_RECORDED",
    recordReference: `ledger/${loan.loanNumber}/payments/${payment.id}`,
    summary: `${user.fullName} recorded GH₵${amount.toFixed(2)} (${input.method}) from ${loan.clientName} (${loan.loanNumber}); temporary receipt ${payment.receiptNumber} issued${input.offline ? ` offline on ${new Date(payment.paymentDate).toLocaleString("en-GB", { timeZone: "Africa/Accra" })} and synced` : ""}. Balance now GH₵${(payment.balanceAfter ?? 0).toFixed(2)}.`,
    after: { receiptNumber: payment.receiptNumber, amount, method: input.method, reference: payment.reference, balanceAfter: payment.balanceAfter },
  });
  return { ok: true, payment, loan };
}

/**
 * A repayment received at the office against a physical (pre-printed) receipt. The receipt
 * number and date come from the paper receipt, so the ledger, the Excel instalment and its
 * comment all carry the real receipt. No signature is needed — the paper receipt is the proof.
 */
export async function recordOfficeReceipt(
  user: SessionUser,
  input: { loanNumber: string; receiptNumber: string; receiptDate: string; amount: number; method: LedgerPaymentMethod; reference?: string; receivedBy?: string; notes?: string }
): Promise<{ ok: true; payment: LedgerPayment; loan: LedgerLoan } | { ok: false; status: number; message: string }> {
  if (!canRecordPayments(user)) return { ok: false, status: 403, message: "Your role does not permit recording payments." };
  const s = loadLedger();
  const loan = s.loans.find((l) => l.loanNumber === String(input.loanNumber || "").trim());
  if (!loan || !canViewLedgerLoan(user, loan)) return { ok: false, status: 404, message: "Loan not found in your office scope." };
  const receiptNumber = String(input.receiptNumber || "").trim().toUpperCase().slice(0, 40);
  if (receiptNumber.length < 3) return { ok: false, status: 400, message: "Enter the number printed on the physical receipt." };
  const rn = receiptNumber.replace(/\s+/g, "");
  const clash = s.payments.find((p) => (p.receiptNumber || "").replace(/\s+/g, "").toUpperCase() === rn);
  if (clash) return { ok: false, status: 409, message: `Receipt ${receiptNumber} is already in the ledger (${clash.loanNumber}, GH₵${clash.amount.toFixed(2)} on ${clash.paymentDate.slice(0, 10)}).` };
  const receiptDate = String(input.receiptDate || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(receiptDate) || Number.isNaN(new Date(receiptDate).getTime())) return { ok: false, status: 400, message: "Enter the date on the receipt." };
  const now = new Date();
  if (new Date(receiptDate).getTime() > now.getTime() + 86_400_000) return { ok: false, status: 400, message: "The receipt date can't be in the future." };
  if (loan.disbursementDate && receiptDate < String(loan.disbursementDate).slice(0, 10)) return { ok: false, status: 400, message: `The receipt is dated before this loan was disbursed (${String(loan.disbursementDate).slice(0, 10)}).` };
  const amount = Math.round(Number(input.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, status: 400, message: "Enter a payment amount greater than zero." };
  if (amount > 10_000_000) return { ok: false, status: 400, message: "Amount is too large — please check it." };
  if (!["CASH", "MOMO", "BANK_DEPOSIT", "CHEQUE"].includes(input.method)) return { ok: false, status: 400, message: "Choose how the payment was made." };
  const reference = (input.reference || "").trim().slice(0, 80);
  if (input.method !== "CASH" && reference.length < 3) return { ok: false, status: 400, message: "Enter the MoMo / bank / cheque reference." };
  const receivedBy = (input.receivedBy || "").trim().slice(0, 80) || user.fullName;
  const payment: LedgerPayment = {
    id: `pay-office-${now.getTime()}-${crypto.randomBytes(3).toString("hex")}`,
    receiptNumber, loanNumber: loan.loanNumber, paymentDate: receiptDate, amount,
    method: input.method, reference: reference || null, collectedAt: "OFFICE",
    officerUid: user.uid, officerName: receivedBy, officerRole: user.position || user.role, officeId: loan.officeId,
    description: `Repayment at the office — physical receipt ${receiptNumber}`,
    recordedByName: user.fullName, fieldVisitNotes: (input.notes || "").trim().slice(0, 300) || null,
    isTemporaryReceipt: false, createdAt: now.toISOString(),
  };
  s.payments.push(payment);
  payment.balanceAfter = computeLedgerLoan(loan, s.payments, now).outstanding;
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName,
    action: "REPAYMENT_RECORDED", recordReference: `ledger/${loan.loanNumber}/payments/${payment.id}`,
    summary: `${user.fullName} entered physical receipt ${receiptNumber} dated ${receiptDate}: GH₵${amount.toFixed(2)} (${input.method}) from ${loan.clientName} (${loan.loanNumber}), received by ${receivedBy}. Balance now GH₵${(payment.balanceAfter ?? 0).toFixed(2)}.`,
    after: { receiptNumber, amount, method: input.method, reference: payment.reference, paymentDate: receiptDate, balanceAfter: payment.balanceAfter },
  });
  return { ok: true, payment, loan };
}

export function getReceipt(user: SessionUser, receiptNumber: string) {
  const s = loadLedger();
  const payment = s.payments.find((p) => p.receiptNumber === receiptNumber);
  if (!payment) return null;
  const loan = s.loans.find((l) => l.loanNumber === payment.loanNumber);
  if (!loan || !canViewLedgerLoan(user, loan)) return null;
  return { payment, loan };
}

const EDITABLE_FIELDS: (keyof LedgerLoan)[] = [
  "clientName", "clientType", "productCode", "officeId", "creditOfficer", "assignedTo", "contactPerson", "phone",
  "chairpersonName", "chairpersonPhone", "gender",
  "beneficiaries", "businessActivity", "municipalDistrict", "constituency", "location", "gpsAddress", "gpsLat", "gpsLng",
  "guarantor", "assetRegNo", "accountNo", "loanAmount", "ratePerMonth", "tenureMonths", "frequency", "agreedInterest",
  "deposit", "disbursementDate", "firstDueDate", "remarks", "reviewNotes", "custom",
];

export async function upsertLedgerLoan(
  user: SessionUser,
  input: Partial<LedgerLoan> & { loanNumber: string },
  mode: "create" | "update"
): Promise<{ ok: true; loan: LedgerLoan } | { ok: false; status: number; message: string }> {
  if (!canEditLedgerLoans(user)) return { ok: false, status: 403, message: "Your role cannot edit loan records." };
  const s = loadLedger();
  const loanNumber = String(input.loanNumber || "").trim();
  if (!loanNumber) return { ok: false, status: 400, message: "Loan number is required." };
  const existing = s.loans.find((l) => l.loanNumber === loanNumber);
  const cross = hasCrossOfficeAccess(user);
  const now = new Date().toISOString();
  if (mode === "create") {
    if (existing) return { ok: false, status: 409, message: `Loan number ${loanNumber} already exists.` };
    if (!input.clientName?.trim()) return { ok: false, status: 400, message: "Client name is required." };
    const officeId = cross ? input.officeId ?? null : user.officeId;
    const loan: LedgerLoan = {
      loanNumber,
      clientName: input.clientName.trim(),
      clientType: input.clientType === "GROUP" ? "GROUP" : "INDIVIDUAL",
      productCode: input.productCode || "INDIVIDUAL",
      officeId,
      loanAmount: Number(input.loanAmount) || 0,
      ratePerMonth: Number(input.ratePerMonth) || 0,
      tenureMonths: input.tenureMonths ? Number(input.tenureMonths) : null,
      deposit: Number(input.deposit) || 0,
      disbursementDate: input.disbursementDate || null,
      firstDueDate: input.firstDueDate || null,
      paidBeforeGrims: 0,
      dataSource: `Entered in BROADVIEW by ${user.fullName}`,
      createdAt: now,
      updatedAt: now,
    };
    for (const f of EDITABLE_FIELDS) if (input[f] !== undefined && !(f in loan)) (loan as unknown as Record<string, unknown>)[f] = input[f];
    s.loans.push(loan);
    saveLedger(s);
    await appendAuditLog({
      userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
      officeId: user.officeId, officeName: user.officeName, action: "LEDGER_LOAN_CREATED",
      recordReference: `ledger/${loanNumber}`, summary: `${user.fullName} added loan ${loanNumber} (${loan.clientName}) to the repayment ledger.`,
      after: loan as unknown as Record<string, unknown>,
    });
    return { ok: true, loan };
  }
  if (!existing || !canViewLedgerLoan(user, existing)) return { ok: false, status: 404, message: "Loan not found in your office scope." };
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const f of EDITABLE_FIELDS) {
    if (input[f] === undefined) continue;
    if (f === "officeId" && !cross) continue;
    if (JSON.stringify(existing[f]) !== JSON.stringify(input[f])) {
      before[f] = existing[f] ?? null;
      after[f] = input[f];
      (existing as unknown as Record<string, unknown>)[f] = input[f];
    }
  }
  if (!Object.keys(after).length) return { ok: true, loan: existing };
  if ("gpsLat" in after) existing.gpsCapturedAt = now;
  existing.updatedAt = now;
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_LOAN_UPDATED",
    recordReference: `ledger/${existing.loanNumber}`,
    summary: `${user.fullName} updated ${Object.keys(after).join(", ")} for loan ${existing.loanNumber} (${existing.clientName}).`,
    before, after,
  });
  return { ok: true, loan: existing };
}

export async function updateLedgerTemplate(
  user: SessionUser,
  columns: LedgerTemplateColumn[],
  summary: string
): Promise<{ ok: true; template: LedgerTemplateConfig } | { ok: false; status: number; message: string }> {
  if (user.role !== "SYSTEM_ADMIN" || user.status !== "ACTIVE") {
    return { ok: false, status: 403, message: "Only System Administrators can change the ledger template." };
  }
  const s = loadLedger();
  const current = s.template;
  const byKey = new Map(current.columns.map((c) => [c.key, c]));
  const next: LedgerTemplateColumn[] = [];
  for (const col of current.columns) {
    const incoming = columns.find((c) => c.key === col.key);
    if (!incoming && !CORE_LEDGER_KEYS.has(col.key)) continue; // custom column removed
    const label = (incoming?.label || col.label).trim().slice(0, 60) || col.label;
    next.push({ ...col, label, visible: incoming ? incoming.visible !== false || col.key === "loanNumber" : col.visible, width: incoming?.width ? Math.max(5, Math.min(60, Number(incoming.width))) : col.width });
  }
  for (const col of columns) {
    if (byKey.has(col.key)) continue;
    const key = `custom_${String(col.label || "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30)}`;
    if (!col.label?.trim() || next.some((c) => c.key === key)) continue;
    next.push({ key, label: col.label.trim().slice(0, 60), kind: "input", width: 18, visible: true, custom: true });
  }
  const [maj, min] = current.version.split(".").map((n) => parseInt(n, 10) || 0);
  const version = `${maj}.${min + 1}`;
  s.template = { version, approvedBy: user.fullName, approvedAt: new Date().toISOString().slice(0, 10), columns: next };
  s.templateHistory.push({ version, changedAt: new Date().toISOString(), changedBy: user.fullName, summary: summary || "Template updated" });
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_TEMPLATE_UPDATED",
    recordReference: "ledger/template", summary: `${user.fullName} updated the repayment ledger template to v${version}: ${summary || "changes saved"}.`,
    before: { version: current.version }, after: { version },
  });
  return { ok: true, template: s.template };
}


// ---------------------------------------------------------------------------
// Removing clients: archive (reversible) or delete permanently — System Administrators only
// ---------------------------------------------------------------------------
type RemoveResult = { ok: true; message: string } | { ok: false; status: number; message: string };

function checkRemoval(user: SessionUser, loanNumber: string, confirm: string, reason: string): RemoveResult | null {
  if (user.role !== "SYSTEM_ADMIN") return { ok: false, status: 403, message: "Only System Administrators can remove clients." };
  if (!reason.trim()) return { ok: false, status: 400, message: "Give a reason for removing this client." };
  if (confirm.trim() !== loanNumber.trim()) return { ok: false, status: 400, message: "Type the loan number exactly to confirm." };
  return null;
}

export function listArchivedLoans(user: SessionUser) {
  if (user.role !== "SYSTEM_ADMIN") return [];
  const s = loadLedger();
  return s.loans
    .filter((l) => l.archivedAt)
    .map((l) => {
      const pays = s.payments.filter((p) => p.loanNumber === l.loanNumber);
      return {
        loanNumber: l.loanNumber, clientName: l.clientName, productCode: l.productCode, officeId: l.officeId,
        archivedAt: l.archivedAt, archivedBy: l.archivedBy, archiveReason: l.archiveReason,
        payments: pays.length, paidInGrims: Math.round(pays.reduce((a, p) => a + p.amount, 0) * 100) / 100,
        outstanding: computeLedgerLoan(l, s.payments).outstanding,
      };
    })
    .sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
}

export async function archiveLedgerLoan(user: SessionUser, loanNumber: string, reason: string, confirm: string): Promise<RemoveResult> {
  const bad = checkRemoval(user, loanNumber, confirm, reason);
  if (bad) return bad;
  const s = loadLedger();
  const loan = s.loans.find((l) => l.loanNumber === loanNumber);
  if (!loan) return { ok: false, status: 404, message: "Loan not found." };
  if (loan.archivedAt) return { ok: false, status: 409, message: "This client is already archived." };
  loan.archivedAt = new Date().toISOString();
  loan.archivedBy = user.fullName;
  loan.archiveReason = reason.trim();
  loan.updatedAt = loan.archivedAt;
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_LOAN_ARCHIVED",
    recordReference: `ledger/${loanNumber}`,
    summary: `${user.fullName} archived loan ${loanNumber} (${loan.clientName}). Reason: ${reason.trim()}`,
  });
  return { ok: true, message: `${loan.clientName} (${loanNumber}) was archived. You can restore it from Archived clients.` };
}

export async function restoreLedgerLoan(user: SessionUser, loanNumber: string): Promise<RemoveResult> {
  if (user.role !== "SYSTEM_ADMIN") return { ok: false, status: 403, message: "Only System Administrators can restore clients." };
  const s = loadLedger();
  const loan = s.loans.find((l) => l.loanNumber === loanNumber && l.archivedAt);
  if (!loan) return { ok: false, status: 404, message: "Archived loan not found." };
  const was = loan.archiveReason;
  loan.archivedAt = null;
  loan.archivedBy = null;
  loan.archiveReason = null;
  loan.updatedAt = new Date().toISOString();
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_LOAN_RESTORED",
    recordReference: `ledger/${loanNumber}`,
    summary: `${user.fullName} restored archived loan ${loanNumber} (${loan.clientName})${was ? ` — it had been archived for: ${was}` : ""}.`,
  });
  return { ok: true, message: `${loan.clientName} (${loanNumber}) is back in the ledger.` };
}

export async function deleteLedgerLoan(user: SessionUser, loanNumber: string, reason: string, confirm: string): Promise<RemoveResult> {
  const bad = checkRemoval(user, loanNumber, confirm, reason);
  if (bad) return bad;
  const s = loadLedger();
  const loan = s.loans.find((l) => l.loanNumber === loanNumber);
  if (!loan) return { ok: false, status: 404, message: "Loan not found." };
  const payments = s.payments.filter((p) => p.loanNumber === loanNumber);
  s.loans = s.loans.filter((l) => l.loanNumber !== loanNumber);
  s.payments = s.payments.filter((p) => p.loanNumber !== loanNumber);
  saveLedger(s);
  const total = Math.round(payments.reduce((a, p) => a + p.amount, 0) * 100) / 100;
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "LEDGER_LOAN_DELETED",
    recordReference: `ledger/${loanNumber}`,
    summary: `${user.fullName} permanently deleted loan ${loanNumber} (${loan.clientName}) and its ${payments.length} payment record(s) totalling GH₵${total.toFixed(2)}. Reason: ${reason.trim()}`,
    before: {
      loan: { ...loan },
      payments: payments.map(({ officerSignature, payeeSignature, ...p }) => p),
    } as unknown as Record<string, unknown>,
  });
  return { ok: true, message: `${loan.clientName} (${loanNumber}) was permanently deleted, with ${payments.length} payment record(s).` };
}


// ---------------------------------------------------------------------------
// Unidentified payments (October 2026 credit report receipts that matched no loan)
// ---------------------------------------------------------------------------
type Unidentified = { id: string; paymentDate: string; clientName: string; product: string | null; receiptNumber: string; amount: number; note?: string | null };

/** Confident matches checked by hand on 8-Nov-2026 (same product, same person, only one possible loan). */
const CONFIDENT_MATCHES: Record<string, string> = {
  "0162624": "GAR-VEH-0142", // SALIFU IBRAHIM → IBRAHIM SALIFU (vehicle)
  "0160733": "GAR-VEH-0128", // MAJOR STEPHEN ANTWI-BOATENG → STEPHEN ANTWI-BOATENG (MAJOR)
};

function importedPayment(u: Unidentified, loanNumber: string, by: string): LedgerPayment {
  return {
    id: `pay-import-assigned-${u.receiptNumber}-${Date.now().toString(36)}`,
    receiptNumber: u.receiptNumber,
    loanNumber,
    paymentDate: u.paymentDate,
    amount: Number(u.amount) || 0,
    method: null,
    collectedAt: null,
    description: `Repayment — imported from Oct 2026 Monthly Credit Report (receipt in the name of "${u.clientName}", assigned by ${by})`,
    recordedByName: by,
    isTemporaryReceipt: false,
    createdAt: new Date().toISOString(),
  };
}

function fixUnidentifiedPayments(s: LedgerState) {
  s.migrations = s.migrations || [];
  let changed = false;
  s.unmatchedReceipts = (s.unmatchedReceipts || []).map((r, i) => {
    if (r.id) return r;
    changed = true;
    return { ...r, id: `unid-${String(r.receiptNumber || "x")}-${i}` };
  });
  if (!s.migrations.includes("confident-matches-2026-11-08")) {
    const keep: Array<Record<string, unknown>> = [];
    for (const r of s.unmatchedReceipts as unknown as Unidentified[]) {
      const ln = CONFIDENT_MATCHES[r.receiptNumber];
      if (ln && s.loans.some((l) => l.loanNumber === ln) && !s.payments.some((p) => p.receiptNumber === r.receiptNumber && p.loanNumber === ln)) {
        s.payments.push(importedPayment(r, ln, "BROADVIEW data check"));
      } else keep.push(r as unknown as Record<string, unknown>);
    }
    s.unmatchedReceipts = keep;
    s.migrations.push("confident-matches-2026-11-08");
    changed = true;
  }
  if (changed && fs.existsSync(LEDGER_PATH)) saveLedger(s);
}

const UNIDENTIFIED_ROLES = new Set(["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "ACCOUNTS_OFFICER"]);
export const canSortUnidentified = (u: SessionUser) => UNIDENTIFIED_ROLES.has(u.role);

const tokens = (x: string) => new Set(String(x || "").toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter((t) => t.length > 1));

export function listUnidentified(user: SessionUser) {
  if (!canSortUnidentified(user)) return null;
  const s = loadLedger();
  const loans = s.loans.filter((l) => !l.archivedAt);
  const items = (s.unmatchedReceipts as unknown as Unidentified[]).map((u) => {
    const ut = tokens(u.clientName);
    const suggestions = loans
      .map((l) => {
        const lt = tokens(l.clientName);
        let inter = 0;
        for (const t of ut) if (lt.has(t)) inter++;
        let score = inter / Math.max(ut.size, lt.size, 1);
        if (u.product && l.productCode === u.product) score += 0.15;
        return { score, l };
      })
      .filter((x) => x.score >= 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map(({ l }) => ({ loanNumber: l.loanNumber, clientName: l.clientName, productCode: l.productCode, officeId: l.officeId, outstanding: computeLedgerLoan(l, s.payments).outstanding }));
    return { ...u, suggestions };
  });
  return { total: items.length, totalAmount: Math.round(items.reduce((a, i) => a + (Number(i.amount) || 0), 0) * 100) / 100, items };
}

export async function assignUnidentified(user: SessionUser, id: string, loanNumber: string) {
  if (!canSortUnidentified(user)) return { ok: false as const, status: 403, message: "Your role cannot assign unidentified payments." };
  const s = loadLedger();
  const idx = s.unmatchedReceipts.findIndex((r) => r.id === id);
  if (idx < 0) return { ok: false as const, status: 404, message: "That payment is no longer in the unidentified list." };
  const loan = s.loans.find((l) => l.loanNumber === loanNumber.trim() && !l.archivedAt);
  if (!loan) return { ok: false as const, status: 404, message: `Loan ${loanNumber} was not found.` };
  const u = s.unmatchedReceipts[idx] as unknown as Unidentified;
  s.payments.push(importedPayment(u, loan.loanNumber, user.fullName));
  s.unmatchedReceipts.splice(idx, 1);
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "UNIDENTIFIED_PAYMENT_ASSIGNED",
    recordReference: `ledger/${loan.loanNumber}`,
    summary: `${user.fullName} assigned unidentified payment GH₵${Number(u.amount).toFixed(2)} (receipt ${u.receiptNumber}, ${u.paymentDate}, "${u.clientName}") to loan ${loan.loanNumber} (${loan.clientName}).`,
  });
  return { ok: true as const, message: `GH₵${Number(u.amount).toFixed(2)} (receipt ${u.receiptNumber}) is now on ${loan.clientName}'s loan ${loan.loanNumber}.` };
}

export async function noteUnidentified(user: SessionUser, id: string, note: string) {
  if (!canSortUnidentified(user)) return { ok: false as const, status: 403, message: "Not allowed." };
  const s = loadLedger();
  const r = s.unmatchedReceipts.find((x) => x.id === id);
  if (!r) return { ok: false as const, status: 404, message: "Not found." };
  r.note = note.slice(0, 300);
  saveLedger(s);
  return { ok: true as const, message: "Note saved." };
}


/** Data a device needs to work offline: the clients in the user's scope with balances. */
export function buildOfflineBundle(user: SessionUser) {
  const s = loadLedger();
  const asAt = new Date();
  const byLoan = new Map<string, LedgerPayment[]>();
  for (const p of s.payments) { const a = byLoan.get(p.loanNumber) || []; a.push(p); byLoan.set(p.loanNumber, a); }
  const clients = s.loans
    .filter((l) => canViewLedgerLoan(user, l))
    .map((l) => {
      const c = computeLedgerLoan(l, byLoan.get(l.loanNumber) || [], asAt);
      return {
        loanNumber: l.loanNumber, clientName: l.clientName, productCode: l.productCode, officeId: l.officeId,
        contactPerson: l.contactPerson || null, phone: l.phone || null, location: l.location || null,
        gpsAddress: l.gpsAddress || null, gpsLat: l.gpsLat ?? null, gpsLng: l.gpsLng ?? null, municipalDistrict: l.municipalDistrict || null,
        creditOfficer: l.creditOfficer || null,
        outstanding: c.outstanding, arrears: c.arrears, instalment: c.instalment, status: c.status, lastPaymentDate: c.lastPaymentDate,
      };
    });
  return {
    generatedAt: asAt.toISOString(),
    user: { uid: user.uid, fullName: user.fullName, role: user.role, position: user.position || null, officeId: user.officeId, officeName: user.officeName },
    canRecordPayments: canRecordPayments(user),
    savedSignature: s.officerSignatures?.[user.uid]?.dataUrl || null,
    clients,
    announcements: offlineAnnouncements(user),
  };
}
