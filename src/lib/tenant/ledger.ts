/**
 * BROADVIEW tenant ledger — Postgres-backed port of GRIMS's real
 * repayment-ledger business logic (src/lib/shared/ledger.ts's
 * computeLedgerLoan(), src/lib/server/ledger-store.ts's listLoansForUser(),
 * recordLedgerPayment(), recordOfficeReceipt()).
 *
 * Key difference from the legacy model: a loan's balance/arrears/status are
 * never stored — they're computed here from the loan's input fields
 * (principal/rate/tenure/disbursedAt) plus its collections, exactly like the
 * legacy computeLedgerLoan() did against its denormalized spreadsheet rows.
 */
import { randomBytes } from "crypto";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import type { SessionUser } from "@/types/database";
import { canAccessOfficeRecord, hasCrossOfficeAccess } from "@/lib/server/rbac";
import { ROLE_PERMISSIONS } from "@/lib/tenant/staff";
import { normalizeGhanaPhone, receiptSmsText, sendSms, type SmsResult } from "@/lib/server/sms";
import * as tenantSchema from "../../../db/tenant-schema/schema";
import {
  auditLogs,
  brandingSettings,
  clients,
  collections,
  groups,
  loanProducts,
  loanWriteoffs,
  loans,
  offices,
  receipts,
} from "../../../db/tenant-schema/schema";

export type TenantDb = NodePgDatabase<typeof tenantSchema>;
export type LoanRow = typeof loans.$inferSelect;
export type CollectionRow = typeof collections.$inferSelect;

export type LoanStatus = "APPLIED" | "PENDING_AUTHORIZATION" | "APPROVED" | "DISBURSED" | "CLOSED" | "WRITTEN_OFF";
export type ComputedLoanStatus = "ACTIVE" | "IN_ARREARS" | "CLOSED";
export type CollectionMethod = "CASH" | "MOMO" | "BANK_DEPOSIT" | "CHEQUE";
const COLLECTION_METHODS: CollectionMethod[] = ["CASH", "MOMO", "BANK_DEPOSIT", "CHEQUE"];

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const num = (v: string | number | null | undefined): number => (v == null ? 0 : Number(v)) || 0;

function addMonths(d: Date, n: number): Date {
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return r;
}

export interface ComputedLoan {
  interestGhs: number;
  totalRepayableGhs: number;
  totalPaidGhs: number;
  outstandingGhs: number;
  arrearsGhs: number;
  status: ComputedLoanStatus | LoanStatus;
  expiryDate: string | null;
  lastPaymentDate: string | null;
}

/**
 * Shared simple-interest formula, factored out of computeLoan() so the GL
 * module (src/lib/tenant/accounting.ts) can compute the same total
 * interest figure for accrual purposes without the two formulas drifting
 * apart. ratePerMonthPct is a percent value (e.g. 2 means 2%), so it's
 * divided by 100 here — unlike the legacy GRIMS ledger's ratePerMonth,
 * which was already stored as a plain fraction (0.02).
 */
export function computeTotalInterest(loan: Pick<LoanRow, "principalAmountGhs" | "ratePerMonthPct" | "agreedInterestGhs" | "tenureMonths">): number {
  const principal = num(loan.principalAmountGhs);
  const tenure = loan.tenureMonths || 0;
  return loan.agreedInterestGhs != null ? num(loan.agreedInterestGhs) : principal * (num(loan.ratePerMonthPct) / 100) * tenure;
}

/**
 * Direct port of computeLedgerLoan()'s math onto the new schema's field
 * names. Loans that are APPLIED/APPROVED/WRITTEN_OFF have no disbursement
 * to measure arrears against, so their stored `status` passes through
 * unchanged rather than being computed.
 */
export function computeLoan(loan: LoanRow, loanCollections: CollectionRow[], asAt: Date = new Date()): ComputedLoan {
  const principal = num(loan.principalAmountGhs);
  const tenure = loan.tenureMonths || 0;
  const interest = computeTotalInterest(loan);
  const totalRepayable = principal + interest;
  const totalPaid = loanCollections.reduce((s, c) => s + num(c.amountGhs), 0);
  const outstanding = totalRepayable - totalPaid;

  const disb = loan.disbursedAt ? new Date(loan.disbursedAt) : null;
  const expiry = disb && tenure > 0 ? addMonths(disb, tenure) : null;
  const instalment = tenure > 0 ? totalRepayable / tenure : null;

  let instalmentsDue = 0;
  if (tenure > 0 && disb) {
    const firstDue = addMonths(disb, 1);
    if (asAt >= firstDue) {
      let m = (asAt.getUTCFullYear() - firstDue.getUTCFullYear()) * 12 + (asAt.getUTCMonth() - firstDue.getUTCMonth());
      if (asAt.getUTCDate() < firstDue.getUTCDate()) m -= 1;
      instalmentsDue = Math.min(tenure, Math.max(0, m) + 1);
    }
  }
  const scheduledDue = instalment != null ? Math.min(totalRepayable, instalmentsDue * instalment) : null;
  // A disbursed loan with no readable schedule (shouldn't happen — tenure is required —
  // but guards against tenure=0) treats the whole outstanding balance as overdue, same as
  // the legacy system's "no repayment schedule" handling.
  const amountDue = scheduledDue != null ? scheduledDue : outstanding > 0.5 ? totalRepayable : 0;
  const arrears = Math.max(0, amountDue - totalPaid);

  const lastPaymentDate =
    loanCollections
      .map((c) => c.collectedAt)
      .filter((d): d is Date => d != null)
      .sort((a, b) => a.getTime() - b.getTime())
      .pop() ?? null;

  let status: ComputedLoan["status"] = loan.status as LoanStatus;
  if (loan.status === "DISBURSED") {
    status = outstanding <= 0.5 ? "CLOSED" : arrears > 0.5 ? "IN_ARREARS" : "ACTIVE";
  }

  return {
    interestGhs: round2(interest),
    totalRepayableGhs: round2(totalRepayable),
    totalPaidGhs: round2(totalPaid),
    outstandingGhs: round2(outstanding),
    arrearsGhs: round2(arrears),
    status,
    expiryDate: expiry ? expiry.toISOString().slice(0, 10) : null,
    lastPaymentDate: lastPaymentDate ? lastPaymentDate.toISOString() : null,
  };
}

const PAYMENT_ROLES = new Set([
  "SYSTEM_ADMIN",
  "REGIONAL_AUTHORIZER",
  "DISTRICT_ADMIN",
  "ACCOUNTS_OFFICER",
  "DISTRICT_OFFICER",
  "FIELD_OFFICER",
]);
export const canRecordPayments = (user: SessionUser) => user.status === "ACTIVE" && PAYMENT_ROLES.has(user.role);
export const canEditLoans = canRecordPayments;

/** Office-level review step: APPLIED -> PENDING_AUTHORIZATION. */
export const canReviewLoanOrigination = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canReviewLoanOrigination;
/** Final Regional Authorizer sign-off: PENDING_AUTHORIZATION -> APPROVED. */
export const canAuthorizeLoanOrigination = (user: SessionUser) =>
  user.status === "ACTIVE" && ROLE_PERMISSIONS[user.role].canAuthorizeLoanOrigination;

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${randomBytes(3).toString("hex")}`;
}

export interface ListLoansFilters {
  q?: string | null;
  officeId?: string | null;
  status?: string | null; // ACTIVE | IN_ARREARS | CLOSED | APPLIED | APPROVED | DISBURSED | WRITTEN_OFF | ALL
  year?: string | null; // disbursement year
  product?: string | null; // productId
  limit?: number;
}

export async function listLoansForTenant(db: TenantDb, user: SessionUser, filters: ListLoansFilters) {
  const crossOffice = hasCrossOfficeAccess(user);

  const rows = await db
    .select({
      loan: loans,
      client: clients,
      product: loanProducts,
      office: offices,
    })
    .from(loans)
    .innerJoin(clients, eq(loans.clientId, clients.id))
    .innerJoin(loanProducts, eq(loans.productId, loanProducts.id))
    .innerJoin(offices, eq(loans.officeId, offices.id))
    .orderBy(asc(clients.fullName));

  const loanIds = rows.map((r) => r.loan.id);
  const allCollections = loanIds.length
    ? await db.select().from(collections).where(inArray(collections.loanId, loanIds))
    : [];
  const collectionsByLoan = new Map<string, CollectionRow[]>();
  for (const c of allCollections) {
    const arr = collectionsByLoan.get(c.loanId) ?? [];
    arr.push(c);
    collectionsByLoan.set(c.loanId, arr);
  }

  const q = (filters.q || "").trim().toLowerCase();
  const asAt = new Date();
  const years = new Set<string>();
  const out: Array<{ loan: LoanRow; client: typeof clients.$inferSelect; product: typeof loanProducts.$inferSelect; office: typeof offices.$inferSelect; computed: ComputedLoan }> = [];

  for (const row of rows) {
    if (!canAccessOfficeRecord(user, row.loan.officeId)) continue;
    if (filters.officeId && filters.officeId !== "ALL" && row.loan.officeId !== filters.officeId) continue;
    const loanYear = row.loan.disbursedAt ? String(new Date(row.loan.disbursedAt).getUTCFullYear()) : "";
    if (loanYear) years.add(loanYear);
    if (filters.year && filters.year !== "ALL" && loanYear !== filters.year) continue;
    if (filters.product && filters.product !== "ALL" && row.loan.productId !== filters.product) continue;
    if (q) {
      const hay = `${row.loan.loanNumber} ${row.client.fullName} ${row.client.phone} ${row.client.location || ""}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    const computed = computeLoan(row.loan, collectionsByLoan.get(row.loan.id) ?? [], asAt);
    if (filters.status && filters.status !== "ALL" && computed.status !== filters.status) continue;
    out.push({ ...row, computed });
  }

  const summary = {
    loans: out.length,
    principal: 0,
    totalRepayable: 0,
    totalPaid: 0,
    outstanding: 0,
    arrears: 0,
    inArrears: 0,
    closed: 0,
  };
  for (const { loan, computed } of out) {
    summary.principal += num(loan.principalAmountGhs);
    summary.totalRepayable += computed.totalRepayableGhs;
    summary.totalPaid += computed.totalPaidGhs;
    summary.outstanding += computed.outstandingGhs;
    summary.arrears += computed.arrearsGhs;
    if (computed.status === "IN_ARREARS") summary.inArrears++;
    if (computed.status === "CLOSED") summary.closed++;
  }
  for (const k of Object.keys(summary) as (keyof typeof summary)[]) {
    if (typeof summary[k] === "number") (summary as Record<string, number>)[k] = round2(summary[k] as number);
  }

  return {
    total: out.length,
    summary,
    items: out.slice(0, filters.limit ?? 200),
    years: [...years].sort((a, b) => b.localeCompare(a)),
  };
}

export async function getLoanDetail(db: TenantDb, user: SessionUser, loanId: string) {
  const [row] = await db
    .select({ loan: loans, client: clients, product: loanProducts, office: offices })
    .from(loans)
    .innerJoin(clients, eq(loans.clientId, clients.id))
    .innerJoin(loanProducts, eq(loans.productId, loanProducts.id))
    .innerJoin(offices, eq(loans.officeId, offices.id))
    .where(eq(loans.id, loanId))
    .limit(1);
  if (!row || !canAccessOfficeRecord(user, row.loan.officeId)) return null;
  const loanCollections = await db
    .select()
    .from(collections)
    .where(eq(collections.loanId, loanId))
    .orderBy(asc(collections.collectedAt));
  return { ...row, collections: loanCollections, computed: computeLoan(row.loan, loanCollections) };
}

/** Postgres-sequence receipt numbering — race-safe, year-keyed like the legacy in-memory counter. */
export async function nextReceiptNumber(db: TenantDb, prefix: string): Promise<string> {
  const { rows } = await db.execute(sql`select nextval('receipt_number_seq') as n`);
  const n = Number((rows[0] as { n: string | number }).n);
  const year = new Date().getUTCFullYear();
  return `${prefix}-${year}-${String(n).padStart(6, "0")}`;
}

export interface RecordPaymentInput {
  loanId: string;
  amountGhs: number;
  method: CollectionMethod;
  momoProvider?: string | null;
  momoReference?: string | null;
  paystackReference?: string | null;
  officerSignatureRef?: string | null;
  gpsLat?: number | null;
  gpsLng?: number | null;
  receiptPrefix?: string;
  offlineId?: string | null;
  // Offline-synced entries land as PENDING_REVIEW until an office user verifies them (see
  // src/app/api/offline/payment/route.ts); every other caller keeps the default POSTED status.
  reviewStatus?: "POSTED" | "PENDING_REVIEW";
}

export type RecordPaymentResult =
  | { ok: true; collection: CollectionRow; receipt: typeof receipts.$inferSelect; computed: ComputedLoan }
  | { ok: false; status: number; message: string };

/** The field-officer collection flow: role check, amount bounds, signature, receipt assignment, audit log. */
export async function recordPayment(db: TenantDb, user: SessionUser, input: RecordPaymentInput): Promise<RecordPaymentResult> {
  if (!canRecordPayments(user)) {
    return { ok: false, status: 403, message: "Your role does not permit recording payments." };
  }
  const amount = round2(Number(input.amountGhs));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, message: "Enter a payment amount greater than zero." };
  }
  if (amount > 10_000_000) {
    return { ok: false, status: 400, message: "Amount is too large — please check it." };
  }
  if (!COLLECTION_METHODS.includes(input.method)) {
    return { ok: false, status: 400, message: "Choose a valid payment method." };
  }
  // A Paystack mobile-money charge confirming via webhook supplies paystackReference instead
  // of a manually-typed momoReference — either is acceptable proof for a MOMO collection.
  if (input.method === "MOMO" && !input.momoReference && !input.paystackReference) {
    return { ok: false, status: 400, message: "Enter the MoMo transaction ID." };
  }
  if (!input.officerSignatureRef) {
    return { ok: false, status: 400, message: "Please sign the receipt before issuing it." };
  }

  const [row] = await db.select({ loan: loans }).from(loans).where(eq(loans.id, input.loanId)).limit(1);
  if (!row || !canAccessOfficeRecord(user, row.loan.officeId)) {
    return { ok: false, status: 404, message: "Loan not found in your office scope." };
  }
  if (row.loan.status !== "DISBURSED") {
    return { ok: false, status: 400, message: "Payments can only be recorded against a disbursed loan." };
  }

  const now = new Date();
  const collection = {
    id: genId("col"),
    collectionReference: genId("CREF"),
    loanId: row.loan.id,
    clientId: row.loan.clientId,
    officeId: row.loan.officeId,
    amountGhs: String(amount),
    method: input.method,
    momoProvider: input.method === "MOMO" ? input.momoProvider ?? null : null,
    momoReference: input.momoReference ?? null,
    paystackReference: input.paystackReference ?? null,
    officerSignatureRef: input.officerSignatureRef,
    gpsLat: input.gpsLat != null ? String(input.gpsLat) : null,
    gpsLng: input.gpsLng != null ? String(input.gpsLng) : null,
    recordedById: user.uid,
    collectedAt: now,
    reviewStatus: input.reviewStatus ?? ("POSTED" as const),
    offlineId: input.offlineId ?? null,
  };
  const [insertedCollection] = await db.insert(collections).values(collection).returning();

  const receiptNumber = await nextReceiptNumber(db, input.receiptPrefix || "TXN");
  const [receipt] = await db
    .insert(receipts)
    .values({
      id: genId("rcpt"),
      receiptNumber,
      collectionId: insertedCollection.id,
      officeId: row.loan.officeId,
      clientId: row.loan.clientId,
      amountGhs: String(amount),
      issuedById: user.uid,
      issuedAt: now,
    })
    .returning();

  const allCollections = await db.select().from(collections).where(eq(collections.loanId, row.loan.id));
  const computed = computeLoan(row.loan, allCollections, now);

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "REPAYMENT_RECORDED",
    targetType: "loan",
    targetId: row.loan.id,
    detail: { receiptNumber, amountGhs: amount, method: input.method, outstandingAfterGhs: computed.outstandingGhs },
    createdAt: now,
  });

  return { ok: true, collection: insertedCollection, receipt, computed };
}

export interface RecordOfficeReceiptInput {
  loanId: string;
  receiptNumber: string;
  amountGhs: number;
  method: CollectionMethod;
  momoProvider?: string | null;
  momoReference?: string | null;
  offlineId?: string | null;
}

export type RecordOfficeReceiptResult =
  | { ok: true; collection: CollectionRow; receipt: typeof receipts.$inferSelect; computed: ComputedLoan }
  | { ok: false; status: number; message: string };

/** Paper-receipt path: receipt number comes from the physical receipt, no signature required. */
export async function recordOfficeReceipt(db: TenantDb, user: SessionUser, input: RecordOfficeReceiptInput): Promise<RecordOfficeReceiptResult> {
  if (!canRecordPayments(user)) {
    return { ok: false, status: 403, message: "Your role does not permit recording payments." };
  }
  const receiptNumber = String(input.receiptNumber || "").trim().toUpperCase().slice(0, 40);
  if (receiptNumber.length < 3) {
    return { ok: false, status: 400, message: "Enter the number printed on the physical receipt." };
  }
  const amount = round2(Number(input.amountGhs));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, status: 400, message: "Enter a payment amount greater than zero." };
  }
  if (amount > 10_000_000) {
    return { ok: false, status: 400, message: "Amount is too large — please check it." };
  }
  if (!COLLECTION_METHODS.includes(input.method)) {
    return { ok: false, status: 400, message: "Choose how the payment was made." };
  }

  const [row] = await db.select({ loan: loans }).from(loans).where(eq(loans.id, input.loanId)).limit(1);
  if (!row || !canAccessOfficeRecord(user, row.loan.officeId)) {
    return { ok: false, status: 404, message: "Loan not found in your office scope." };
  }
  if (row.loan.status !== "DISBURSED") {
    return { ok: false, status: 400, message: "Payments can only be recorded against a disbursed loan." };
  }

  const now = new Date();
  const collection = {
    id: genId("col"),
    collectionReference: genId("CREF"),
    loanId: row.loan.id,
    clientId: row.loan.clientId,
    officeId: row.loan.officeId,
    amountGhs: String(amount),
    method: input.method,
    momoProvider: input.method === "MOMO" ? input.momoProvider ?? null : null,
    momoReference: input.momoReference ?? null,
    paystackReference: null,
    officerSignatureRef: null,
    gpsLat: null,
    gpsLng: null,
    recordedById: user.uid,
    collectedAt: now,
    reviewStatus: "POSTED" as const,
    offlineId: input.offlineId ?? null,
  };

  let insertedCollection: CollectionRow;
  let receipt: typeof receipts.$inferSelect;
  try {
    [insertedCollection] = await db.insert(collections).values(collection).returning();
    [receipt] = await db
      .insert(receipts)
      .values({
        id: genId("rcpt"),
        receiptNumber,
        collectionId: insertedCollection.id,
        officeId: row.loan.officeId,
        clientId: row.loan.clientId,
        amountGhs: String(amount),
        issuedById: user.uid,
        issuedAt: now,
      })
      .returning();
  } catch (err) {
    // receipts.receiptNumber is unique — a clash means this physical receipt is already in the ledger.
    const message = err instanceof Error ? err.message : String(err);
    if (/duplicate key|unique constraint/i.test(message)) {
      return { ok: false, status: 409, message: `Receipt ${receiptNumber} is already in the ledger.` };
    }
    throw err;
  }

  const allCollections = await db.select().from(collections).where(eq(collections.loanId, row.loan.id));
  const computed = computeLoan(row.loan, allCollections, now);

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "REPAYMENT_RECORDED",
    targetType: "loan",
    targetId: row.loan.id,
    detail: { receiptNumber, amountGhs: amount, method: input.method, officeReceipt: true, outstandingAfterGhs: computed.outstandingGhs },
    createdAt: now,
  });

  return { ok: true, collection: insertedCollection, receipt, computed };
}

export interface CreateLoanInput {
  clientId: string;
  productId: string;
  officeId?: string | null; // only honored for cross-office users
  assignedOfficerId?: string | null;
  principalAmountGhs: number;
  ratePerMonthPct?: number | null;
  agreedInterestGhs?: number | null;
  tenureMonths: number;
}

export type CreateLoanResult = { ok: true; loan: LoanRow } | { ok: false; status: number; message: string };

export async function createLoan(db: TenantDb, user: SessionUser, input: CreateLoanInput): Promise<CreateLoanResult> {
  if (!canEditLoans(user)) return { ok: false, status: 403, message: "Your role cannot create loans." };
  const principal = Number(input.principalAmountGhs);
  if (!Number.isFinite(principal) || principal <= 0) {
    return { ok: false, status: 400, message: "Enter a loan principal greater than zero." };
  }
  const tenure = Number(input.tenureMonths);
  if (!Number.isInteger(tenure) || tenure <= 0) {
    return { ok: false, status: 400, message: "Enter a tenure in whole months." };
  }
  const cross = hasCrossOfficeAccess(user);
  const officeId = cross && input.officeId ? input.officeId : user.officeId;
  if (!officeId) return { ok: false, status: 400, message: "No office to assign this loan to." };

  const year = new Date().getUTCFullYear();
  const loanNumber = `LN-${year}-${officeId}-${genId("").slice(1).toUpperCase()}`;
  const [loan] = await db
    .insert(loans)
    .values({
      id: genId("loan"),
      loanNumber,
      clientId: input.clientId,
      productId: input.productId,
      officeId,
      assignedOfficerId: input.assignedOfficerId ?? null,
      principalAmountGhs: String(principal),
      ratePerMonthPct: input.ratePerMonthPct != null ? String(input.ratePerMonthPct) : null,
      agreedInterestGhs: input.agreedInterestGhs != null ? String(input.agreedInterestGhs) : null,
      tenureMonths: tenure,
      status: "APPLIED",
      createdBy: user.uid,
    })
    .returning();

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "LOAN_CREATED",
    targetType: "loan",
    targetId: loan.id,
    detail: { loanNumber, principalAmountGhs: principal, tenureMonths: tenure },
    createdAt: new Date(),
  });

  return { ok: true, loan };
}

export type UpdateLoanStatusResult = { ok: true; loan: LoanRow } | { ok: false; status: number; message: string };

const VALID_TRANSITIONS: Record<LoanStatus, LoanStatus[]> = {
  APPLIED: ["PENDING_AUTHORIZATION", "WRITTEN_OFF"],
  PENDING_AUTHORIZATION: ["APPROVED", "WRITTEN_OFF"],
  APPROVED: ["DISBURSED", "WRITTEN_OFF"],
  DISBURSED: ["CLOSED", "WRITTEN_OFF"],
  CLOSED: [],
  WRITTEN_OFF: [],
};

/**
 * Sums a client's gross open principal: every loan of theirs whose status is
 * NOT CLOSED and NOT WRITTEN_OFF (so APPLIED, PENDING_AUTHORIZATION, APPROVED
 * and DISBURSED all count). This is gross open principal, not net of
 * repayment — the schema has no principal/interest split on a collection, so
 * there's nothing to net a partial repayment against without guessing an
 * allocation. `excludeLoanId` lets a caller add a specific loan's principal
 * back in on top of this (e.g. the loan currently under review, which is
 * still APPLIED and so is already excluded by nothing — pass its id here to
 * be explicit and add it back deliberately at the call site).
 */
export async function getClientOpenPrincipalExposure(db: TenantDb, clientId: string, excludeLoanId?: string): Promise<number> {
  const rows = await db.select({ id: loans.id, principalAmountGhs: loans.principalAmountGhs, status: loans.status }).from(loans).where(eq(loans.clientId, clientId));
  let total = 0;
  for (const row of rows) {
    if (row.id === excludeLoanId) continue;
    if (row.status === "CLOSED" || row.status === "WRITTEN_OFF") continue;
    total += num(row.principalAmountGhs);
  }
  return round2(total);
}

export async function updateLoanStatus(
  db: TenantDb,
  user: SessionUser,
  loanId: string,
  newStatus: LoanStatus,
  extra?: { reason?: string }
): Promise<UpdateLoanStatusResult> {
  const [loan] = await db.select().from(loans).where(eq(loans.id, loanId)).limit(1);
  if (!loan || !canAccessOfficeRecord(user, loan.officeId)) {
    return { ok: false, status: 404, message: "Loan not found in your office scope." };
  }
  const allowed = VALID_TRANSITIONS[loan.status as LoanStatus] || [];
  if (!allowed.includes(newStatus)) {
    return { ok: false, status: 400, message: `Cannot move a ${loan.status} loan to ${newStatus}.` };
  }

  // Gate each transition on the right permission for that step.
  if (newStatus === "PENDING_AUTHORIZATION") {
    if (!canReviewLoanOrigination(user)) {
      return { ok: false, status: 403, message: "Your role cannot review a loan for office approval." };
    }
  } else if (newStatus === "APPROVED") {
    if (!canAuthorizeLoanOrigination(user)) {
      return { ok: false, status: 403, message: "Your role cannot give final sign-off on a loan." };
    }
    // SYSTEM_ADMIN bypasses the slot check; a Regional Authorizer must be an
    // active, slotted authorizer — mirrors hasCrossOfficeAccess()'s check in
    // src/lib/server/rbac.ts.
    if (user.role === "REGIONAL_AUTHORIZER" && !(user.isRegionalAuthorizer === true && [1, 2, 3].includes(user.authorizerSlot as number))) {
      return { ok: false, status: 403, message: "Only an active Regional Authorizer with an assigned slot can give final sign-off." };
    }
  } else if (newStatus === "DISBURSED" || newStatus === "WRITTEN_OFF") {
    if (!canEditLoans(user)) return { ok: false, status: 403, message: "Your role cannot change loan status." };
  } else {
    if (!canEditLoans(user)) return { ok: false, status: 403, message: "Your role cannot change loan status." };
  }

  const now = new Date();
  const patch: Partial<LoanRow> = { status: newStatus };

  if (newStatus === "PENDING_AUTHORIZATION") {
    // Underwriting exposure cap — never blocks when the tenant hasn't set one.
    const [branding] = await db.select().from(brandingSettings).where(eq(brandingSettings.id, "default")).limit(1);
    const cap = branding?.maxClientExposureGhs != null ? num(branding.maxClientExposureGhs) : null;
    if (cap != null) {
      const [client] = await db.select().from(clients).where(eq(clients.id, loan.clientId)).limit(1);
      const existingExposure = await getClientOpenPrincipalExposure(db, loan.clientId, loan.id);
      const thisLoanPrincipal = num(loan.principalAmountGhs);
      const totalExposure = round2(existingExposure + thisLoanPrincipal);
      if (totalExposure > cap) {
        const who = client?.fullName || loan.clientId;
        return {
          ok: false,
          status: 400,
          message: `${who}'s open principal exposure of GHS ${existingExposure.toFixed(2)} plus this loan's GHS ${thisLoanPrincipal.toFixed(2)} would exceed the tenant's GHS ${cap.toFixed(2)} cap.`,
        };
      }
    }
    patch.officeReviewedById = user.uid;
    patch.officeReviewedAt = now;
  }
  if (newStatus === "APPROVED") {
    patch.approvedById = user.uid;
    patch.approvedAt = now;
  }
  if (newStatus === "DISBURSED") {
    patch.disbursedAt = now;
  }
  if (newStatus === "CLOSED") {
    patch.closedAt = now;
  }
  if (newStatus === "WRITTEN_OFF") {
    const reason = (extra?.reason || "").trim();
    if (!reason) return { ok: false, status: 400, message: "A reason is required to write off a loan." };
    await db.insert(loanWriteoffs).values({
      id: genId("wo"),
      loanId: loan.id,
      reason,
      approvedById: user.uid,
      approvedAt: now,
    });
  }

  const [updated] = await db.update(loans).set(patch).where(eq(loans.id, loanId)).returning();

  const actionType =
    newStatus === "PENDING_AUTHORIZATION" ? "LOAN_OFFICE_REVIEWED" : newStatus === "APPROVED" ? "LOAN_AUTHORIZED" : "LOAN_STATUS_CHANGED";
  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType,
    targetType: "loan",
    targetId: loanId,
    detail: { from: loan.status, to: newStatus, reason: extra?.reason ?? null },
    createdAt: now,
  });

  return { ok: true, loan: updated };
}

/**
 * Best-effort receipt SMS, fired after a successful recordPayment()/
 * recordOfficeReceipt() call. Never throws — a failed send must not undo an
 * already-recorded payment. Returns null when there's no phone to text or
 * no SMS gateway is configured, so callers can skip surfacing anything.
 */
export async function sendReceiptSms(
  db: TenantDb,
  params: { collection: CollectionRow; receipt: typeof receipts.$inferSelect; computed: ComputedLoan; officerName: string }
): Promise<SmsResult | null> {
  try {
    const [client] = await db.select().from(clients).where(eq(clients.id, params.collection.clientId)).limit(1);
    if (!client?.phone) return null;
    const phone233 = normalizeGhanaPhone(client.phone);
    if (!phone233) return null;

    const [loan] = await db.select({ loanNumber: loans.loanNumber }).from(loans).where(eq(loans.id, params.collection.loanId)).limit(1);
    const text = receiptSmsText(
      {
        receiptNumber: params.receipt.receiptNumber,
        amount: num(params.collection.amountGhs),
        method: params.collection.method,
        reference: params.collection.momoReference || params.collection.paystackReference,
        createdAt: params.receipt.issuedAt.toISOString(),
        balanceAfter: params.computed.outstandingGhs,
        officerName: params.officerName,
      },
      { clientName: client.fullName, loanNumber: loan?.loanNumber || "" }
    );
    const result = await sendSms(phone233, text);
    return result;
  } catch {
    // Best-effort — a reachability/parsing failure in the SMS gateway must never surface to the caller.
    return null;
  }
}

export interface BulkCollectionRow {
  loanId: string;
  amountGhs: number;
  method: CollectionMethod;
  momoProvider?: string | null;
  momoReference?: string | null;
}

export type BulkCollectionRowResult =
  | { loanId: string; ok: true; collection: CollectionRow; receipt: typeof receipts.$inferSelect; computed: ComputedLoan }
  | { loanId: string; ok: false; status: number; message: string };

export type BulkCollectionResult =
  | { ok: true; results: BulkCollectionRowResult[] }
  | { ok: false; status: number; message: string };

/**
 * Posts a group-collection sheet: one recordPayment() per row. Every loan in
 * the batch must belong to a client in `groupId`, and the caller must have
 * office access to that group — the whole batch is rejected up front if
 * either check fails. Individual rows can still fail afterward (insufficient
 * funds info, wrong loan status, etc.) — those are reported per-row rather
 * than rolling back the rows that already succeeded, since a field officer
 * needs to know which collections actually posted, not an all-or-nothing
 * transaction across a dozen independent households.
 */
export async function recordBulkGroupCollection(
  db: TenantDb,
  user: SessionUser,
  groupId: string,
  rows: BulkCollectionRow[]
): Promise<BulkCollectionResult> {
  if (!canRecordPayments(user)) {
    return { ok: false, status: 403, message: "Your role does not permit recording payments." };
  }
  if (!rows.length) return { ok: false, status: 400, message: "No collection rows were submitted." };

  const [group] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!group || !canAccessOfficeRecord(user, group.officeId)) {
    return { ok: false, status: 404, message: "Group not found in your office scope." };
  }

  const loanIds = rows.map((r) => r.loanId);
  const memberLoans = await db
    .select({ loanId: loans.id, clientGroupId: clients.groupId })
    .from(loans)
    .innerJoin(clients, eq(loans.clientId, clients.id))
    .where(inArray(loans.id, loanIds));
  const loanGroupById = new Map(memberLoans.map((r) => [r.loanId, r.clientGroupId]));
  const stray = loanIds.find((id) => loanGroupById.get(id) !== groupId);
  if (stray) {
    return { ok: false, status: 400, message: `Loan ${stray} is not a member of this group.` };
  }

  const results: BulkCollectionRowResult[] = [];
  for (const row of rows) {
    const r = await recordPayment(db, user, {
      loanId: row.loanId,
      amountGhs: row.amountGhs,
      method: row.method,
      momoProvider: row.momoProvider ?? null,
      momoReference: row.momoReference ?? null,
      // A bulk group sheet is a paper-collection-style batch entered by the officer at the
      // meeting, not an individually re-signed receipt per member — the officer's single
      // signature for the sheet covers every row.
      officerSignatureRef: "bulk-group-sheet",
    });
    results.push(r.ok ? { loanId: row.loanId, ...r } : { loanId: row.loanId, ok: false, status: r.status, message: r.message });
  }

  await db.insert(auditLogs).values({
    id: genId("audit"),
    actorId: user.uid,
    actionType: "BULK_GROUP_COLLECTION",
    targetType: "group",
    targetId: groupId,
    detail: {
      rowCount: rows.length,
      succeeded: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
    },
    createdAt: new Date(),
  });

  return { ok: true, results };
}
