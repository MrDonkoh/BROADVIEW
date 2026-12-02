/**
 * Physical Receipts Register.
 * Offices photograph / scan the paper (GCR) receipts they issue and submit them in BROADVIEW.
 * BROADVIEW reads each receipt (Gemini) into a register that Accounts check, correct, copy,
 * export and — once confirmed — can post to the repayment ledger.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { ai, flushGeminiObservability, geminiObservabilityOptions } from "@/lib/gemini";
import type { SessionUser } from "@/types/database";
import { hasCrossOfficeAccess } from "@/lib/server/rbac";
import { officeLabel, OFFICE_LABELS, type LedgerPayment } from "@/lib/shared/ledger";
import { appendAuditLog } from "./db";
import { canRecordPayments, loadLedger, saveLedger } from "./ledger-store";
import { readFromLocalVault, writeToLocalVault } from "./storage/local-vault";
import { inspectAndValidateDocumentBuffer } from "./document-security/security-pipeline";

const STORE = path.join(process.cwd(), ".data", "grims-receipt-register.json");

export type ReceiptStatus = "READING" | "NEEDS_CHECK" | "CONFIRMED" | "REJECTED" | "POSTED" | "UNREADABLE";
export type ReceiptEntry = {
  id: string; batchId: string; officeId: string | null; officeName: string;
  uploadedByUid: string; uploadedByName: string; uploadedAt: string;
  imagePath: string; imageMime: string; fileName: string;
  status: ReceiptStatus;
  receiptNumber: string | null; receiptDate: string | null; clientName: string | null; loanNumber: string | null;
  amount: number | null; paymentMethod: "CASH" | "MOMO" | "CHEQUE" | "BANK" | null; reference: string | null;
  purpose: string | null; collectedBy: string | null; remarks: string | null;
  aiNotes: string | null; matchedLoan: { loanNumber: string; clientName: string } | null;
  duplicateWarning: string | null; postedPaymentId: string | null;
  reviewedBy: string | null; reviewedAt: string | null;
  history: Array<{ at: string; by: string; change: string }>;
};
type Store = { entries: ReceiptEntry[] };

let cache: Store | null = null;
function load(): Store {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = { entries: [] }; }
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, STORE);
}

const REVIEW_ROLES = new Set(["SYSTEM_ADMIN", "REGIONAL_AUTHORIZER", "ACCOUNTS_OFFICER"]);
export const canReviewReceipts = (u: SessionUser) => u.status === "ACTIVE" && REVIEW_ROLES.has(u.role);
export const canSubmitReceipts = (u: SessionUser) => canRecordPayments(u);
/** Permanent deletion is for System Administrators only. */
export const canDeleteReceipts = (u: SessionUser) => u.status === "ACTIVE" && u.role === "SYSTEM_ADMIN";
const canSee = (u: SessionUser, e: ReceiptEntry) => hasCrossOfficeAccess(u) || (e.officeId && e.officeId === u.officeId);

// ---------------------------------------------------------------- reading
const SCHEMA = {
  type: "object",
  properties: {
    receipts: {
      type: "array",
      description: "Every separate receipt visible in the image (usually one).",
      items: {
        type: "object",
        properties: {
          receiptNumber: { type: ["string", "null"], description: "Printed/serial receipt number (often red digits, top right)" },
          receiptDate: { type: ["string", "null"], description: "Date on the receipt as YYYY-MM-DD" },
          clientName: { type: ["string", "null"], description: "'Received from' — client or group name" },
          loanNumber: { type: ["string", "null"], description: "Loan number / code no. / account if written" },
          amount: { type: ["number", "null"], description: "Amount in Ghana cedis (figures). Cross-check with the amount in words." },
          amountInWords: { type: ["string", "null"] },
          paymentMethod: { type: ["string", "null"], enum: ["CASH", "MOMO", "CHEQUE", "BANK", null] },
          reference: { type: ["string", "null"], description: "Cheque no., MoMo transaction ID or bank reference" },
          purpose: { type: ["string", "null"], description: "'Being' — what the payment is for" },
          collectedBy: { type: ["string", "null"], description: "Name of the officer/cashier who issued or signed the receipt, if legible" },
          notes: { type: ["string", "null"], description: "Anything unclear, crossed out or illegible" },
        },
        required: ["receiptNumber", "receiptDate", "clientName", "amount"],
      },
    },
  },
  required: ["receipts"],
};
const PROMPT = `You are reading photographs/scans of PHYSICAL payment receipts from a microfinance lending organisation in Ghana.
Extract every receipt in the image. Use only what is written; never guess. If a value is unreadable, use null and say so in notes.
Amounts are Ghana cedis (GH₵). If figures and words disagree, use the words and mention it in notes. Dates in Ghana are day/month/year.`;

type Extracted = { receiptNumber: string | null; receiptDate: string | null; clientName: string | null; loanNumber: string | null; amount: number | null; paymentMethod: ReceiptEntry["paymentMethod"]; reference: string | null; purpose: string | null; collectedBy: string | null; notes: string | null };

async function readReceiptImage(buffer: Buffer, mimeType: string, distinctId: string): Promise<Extracted[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Receipt reading is not set up (GEMINI_API_KEY missing) — enter the details by hand.");
  const res = await ai.models.generateContent({
    model: process.env.GEMINI_MODEL || "gemini-3.6-flash",
    contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType, data: buffer.toString("base64") } }] }],
    config: { temperature: 0, responseMimeType: "application/json", responseJsonSchema: SCHEMA },
    ...geminiObservabilityOptions(distinctId),
  });
  await flushGeminiObservability();
  const data = JSON.parse(res.text || "{}") as { receipts?: Array<Record<string, unknown>> };
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.round(v * 100) / 100 : typeof v === "string" && v.trim() && !Number.isNaN(Number(v.replace(/[,\sGH₵]/gi, ""))) ? Number(v.replace(/[,\sGH₵]/gi, "")) : null);
  return (data.receipts || []).map((r) => ({
    receiptNumber: str(r.receiptNumber), receiptDate: str(r.receiptDate) && /^\d{4}-\d{2}-\d{2}$/.test(String(r.receiptDate)) ? String(r.receiptDate) : null,
    clientName: str(r.clientName), loanNumber: str(r.loanNumber), amount: num(r.amount),
    paymentMethod: (["CASH", "MOMO", "CHEQUE", "BANK"] as const).find((m) => m === r.paymentMethod) || null,
    reference: str(r.reference), purpose: str(r.purpose), collectedBy: str(r.collectedBy),
    notes: [str(r.notes), str(r.amountInWords) ? `In words: ${str(r.amountInWords)}` : null].filter(Boolean).join(" · ") || null,
  }));
}

// ---------------------------------------------------------------- matching & duplicates
const tokens = (x: string) => new Set(String(x || "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 1));
function matchLoan(e: Pick<ReceiptEntry, "loanNumber" | "clientName" | "officeId">) {
  const s = loadLedger();
  const loans = s.loans.filter((l) => !l.archivedAt);
  if (e.loanNumber) {
    const norm = (x: string) => x.toUpperCase().replace(/\s+/g, "");
    const hit = loans.find((l) => norm(l.loanNumber) === norm(e.loanNumber!));
    if (hit) return { loanNumber: hit.loanNumber, clientName: hit.clientName };
  }
  if (!e.clientName) return null;
  const ut = tokens(e.clientName);
  let best: { score: number; l: (typeof loans)[number] } | null = null;
  let tie = false;
  for (const l of loans) {
    const lt = tokens(l.clientName);
    let inter = 0;
    for (const t of ut) if (lt.has(t)) inter++;
    let score = inter / Math.max(ut.size, lt.size, 1);
    if (e.officeId && l.officeId === e.officeId) score += 0.05;
    if (!best || score > best.score + 0.001) { best = { score, l }; tie = false; } else if (Math.abs(score - best.score) <= 0.001) tie = true;
  }
  return best && best.score >= 0.8 && !tie ? { loanNumber: best.l.loanNumber, clientName: best.l.clientName } : null;
}
function duplicateCheck(st: Store, e: ReceiptEntry): string | null {
  if (!e.receiptNumber) return null;
  const rn = e.receiptNumber.replace(/\s+/g, "");
  const other = st.entries.find((x) => x.id !== e.id && x.status !== "REJECTED" && x.receiptNumber && x.receiptNumber.replace(/\s+/g, "") === rn);
  if (other) return `Receipt ${e.receiptNumber} was also submitted by ${other.uploadedByName} on ${other.uploadedAt.slice(0, 10)}.`;
  const inLedger = loadLedger().payments.find((p) => p.receiptNumber.replace(/\s+/g, "") === rn);
  if (inLedger && inLedger.id !== e.postedPaymentId) return `Receipt ${e.receiptNumber} is already in the repayment ledger (loan ${inLedger.loanNumber}).`;
  return null;
}

// ---------------------------------------------------------------- actions
export async function submitReceipts(user: SessionUser, files: Array<{ fileName: string; mimeType: string; base64: string }>, officeId?: string | null) {
  if (!canSubmitReceipts(user)) return { ok: false as const, status: 403, message: "Your role cannot submit receipts." };
  if (!files.length) return { ok: false as const, status: 400, message: "Attach at least one receipt photo or PDF." };
  if (files.length > 15) return { ok: false as const, status: 400, message: "Submit at most 15 files at a time." };
  const office = hasCrossOfficeAccess(user) && officeId && OFFICE_LABELS[officeId] ? officeId : user.officeId;
  const st = load();
  const batchId = `rb-${Date.now().toString(36)}`;
  const created: ReceiptEntry[] = [];
  const problems: string[] = [];
  for (const f of files) {
    const buf = Buffer.from(f.base64 || "", "base64");
    if (!/^image\/(jpeg|png|webp)$|^application\/pdf$/.test(f.mimeType)) { problems.push(`${f.fileName}: only photos (JPG/PNG) or PDF.`); continue; }
    const check = await inspectAndValidateDocumentBuffer({ fileName: f.fileName, declaredMimeType: f.mimeType, buffer: buf, limits: { maxPdfPages: 20 } });
    if (!check.valid) { problems.push(`${f.fileName}: ${check.failureReason || "failed the security check"}`); continue; }
    const ext = f.mimeType === "application/pdf" ? ".pdf" : f.mimeType === "image/png" ? ".png" : f.mimeType === "image/webp" ? ".webp" : ".jpg";
    const month = new Date().toISOString().slice(0, 7);
    const rel = `PHYSICAL_RECEIPTS/${office || "UNASSIGNED"}/${month}/${batchId}-${crypto.randomBytes(4).toString("hex")}${ext}`;
    writeToLocalVault(rel, buf);
    let rows: Extracted[] = [];
    let readError: string | null = null;
    try { rows = await readReceiptImage(buf, f.mimeType, user.uid); } catch (e) { readError = e instanceof Error ? e.message : "Could not read this file."; }
    if (!rows.length) rows = [{ receiptNumber: null, receiptDate: null, clientName: null, loanNumber: null, amount: null, paymentMethod: null, reference: null, purpose: null, collectedBy: null, notes: readError || "No receipt could be read — enter the details by hand." }];
    for (const r of rows) {
      const now = new Date().toISOString();
      const e: ReceiptEntry = {
        id: `rcp-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`, batchId, officeId: office, officeName: officeLabel(office),
        uploadedByUid: user.uid, uploadedByName: user.fullName, uploadedAt: now, imagePath: rel, imageMime: f.mimeType, fileName: f.fileName,
        status: readError && !r.amount ? "UNREADABLE" : "NEEDS_CHECK",
        receiptNumber: r.receiptNumber, receiptDate: r.receiptDate, clientName: r.clientName, loanNumber: r.loanNumber, amount: r.amount,
        paymentMethod: r.paymentMethod, reference: r.reference, purpose: r.purpose, collectedBy: r.collectedBy, remarks: null,
        aiNotes: r.notes, matchedLoan: null, duplicateWarning: null, postedPaymentId: null, reviewedBy: null, reviewedAt: null,
        history: [{ at: now, by: user.fullName, change: readError ? "Submitted (could not be read automatically)" : "Submitted and read automatically" }],
      };
      e.matchedLoan = matchLoan(e);
      if (!e.loanNumber && e.matchedLoan) e.loanNumber = e.matchedLoan.loanNumber;
      e.duplicateWarning = duplicateCheck(st, e);
      st.entries.push(e);
      created.push(e);
    }
  }
  save(st);
  if (created.length) {
    await appendAuditLog({
      userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
      officeId: user.officeId, officeName: user.officeName, action: "PHYSICAL_RECEIPTS_SUBMITTED",
      recordReference: `receipts/${batchId}`,
      summary: `${user.fullName} submitted ${files.length - problems.length} file(s) of physical receipts for ${officeLabel(office)}; ${created.length} receipt(s) read into the register (total GH₵${created.reduce((a, e) => a + (e.amount || 0), 0).toFixed(2)}).`,
    });
  }
  return { ok: true as const, created: created.length, entries: created, problems };
}

export function listReceipts(user: SessionUser) {
  const st = load();
  return {
    canReview: canReviewReceipts(user),
    canSubmit: canSubmitReceipts(user),
    canDelete: canDeleteReceipts(user),
    crossOffice: hasCrossOfficeAccess(user),
    entries: st.entries.filter((e) => canSee(user, e)).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)),
  };
}

const EDITABLE = ["receiptNumber", "receiptDate", "clientName", "loanNumber", "amount", "paymentMethod", "reference", "purpose", "collectedBy", "remarks"] as const;
export async function updateReceipt(user: SessionUser, id: string, patch: Record<string, unknown>) {
  const st = load();
  const e = st.entries.find((x) => x.id === id);
  if (!e || !canSee(user, e)) return { ok: false as const, status: 404, message: "Receipt not found." };
  const mine = e.uploadedByUid === user.uid && ["NEEDS_CHECK", "UNREADABLE"].includes(e.status);
  if (!canReviewReceipts(user) && !mine) return { ok: false as const, status: 403, message: "Only Accounts can change a receipt after it has been checked." };
  if (e.status === "POSTED") return { ok: false as const, status: 409, message: "This receipt is already posted to the ledger and can't be edited." };
  const changes: string[] = [];
  for (const k of EDITABLE) {
    if (!(k in patch)) continue;
    let v = patch[k] as unknown;
    if (k === "amount") v = v === null || v === "" ? null : Math.round(Number(String(v).replace(/[,\s₵GHS]/gi, "")) * 100) / 100;
    else if (k === "paymentMethod") v = ["CASH", "MOMO", "CHEQUE", "BANK"].includes(String(v)) ? v : null;
    else if (k === "receiptDate") v = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? v : null;
    else v = typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null;
    if (k === "amount" && v !== null && !Number.isFinite(v as number)) continue;
    const old = (e as unknown as Record<string, unknown>)[k];
    if (JSON.stringify(old ?? null) !== JSON.stringify(v ?? null)) {
      changes.push(`${k}: "${old ?? ""}" → "${v ?? ""}"`);
      (e as unknown as Record<string, unknown>)[k] = v;
    }
  }
  if (!changes.length) return { ok: true as const, entry: e };
  if ("loanNumber" in patch || "clientName" in patch) {
    e.matchedLoan = matchLoan(e);
    if (!e.loanNumber && e.matchedLoan) e.loanNumber = e.matchedLoan.loanNumber;
  }
  e.duplicateWarning = duplicateCheck(st, e);
  if (e.status === "UNREADABLE" && e.amount) e.status = "NEEDS_CHECK";
  e.history.push({ at: new Date().toISOString(), by: user.fullName, change: changes.join("; ") });
  save(st);
  return { ok: true as const, entry: e };
}

/**
 * Permanently deletes uploaded receipts: the register entry is removed and the stored photo
 * is overwritten with an empty file. Receipts already posted to the ledger are refused —
 * their payment must be reversed in the ledger first. The audit log keeps who deleted what and why.
 */
async function deleteReceipts(user: SessionUser, ids: string[], reason?: string) {
  if (!canDeleteReceipts(user)) return { ok: false as const, status: 403, message: "Only System Administrators can permanently delete receipts." };
  const why = (reason || "").trim();
  if (why.length < 5) return { ok: false as const, status: 400, message: "Give a reason for deleting (a few words, recorded in the Audit Log)." };
  const st = load();
  const gone: ReceiptEntry[] = [];
  const skipped: string[] = [];
  for (const id of ids.slice(0, 500)) {
    const e = st.entries.find((x) => x.id === id);
    if (!e || !canSee(user, e)) continue;
    if (e.status === "POSTED") { skipped.push(`${e.receiptNumber || e.fileName}: already posted to the ledger — reverse the payment in the ledger first`); continue; }
    gone.push(e);
  }
  if (!gone.length) return { ok: true as const, done: 0, skipped };
  const goneIds = new Set(gone.map((e) => e.id));
  st.entries = st.entries.filter((e) => !goneIds.has(e.id));
  // One photo can hold several receipts: erase it only when no remaining entry still uses it.
  for (const p of new Set(gone.map((e) => e.imagePath))) {
    if (st.entries.some((e) => e.imagePath === p)) continue;
    try { writeToLocalVault(p, Buffer.alloc(0)); } catch { skipped.push(`photo ${p.split("/").pop()}: the entry was deleted but the photo file could not be erased`); }
  }
  // A duplicate warning that pointed at a deleted receipt is no longer true.
  const numbers = new Set(gone.map((e) => (e.receiptNumber || "").replace(/\s+/g, "")).filter(Boolean));
  for (const e of st.entries) if (e.receiptNumber && numbers.has(e.receiptNumber.replace(/\s+/g, ""))) e.duplicateWarning = duplicateCheck(st, e);
  save(st);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "PHYSICAL_RECEIPTS_REVIEWED",
    recordReference: "receipts/register",
    summary: `${user.fullName} PERMANENTLY DELETED ${gone.length} uploaded physical receipt(s) (GH₵${gone.reduce((a, e) => a + (e.amount || 0), 0).toFixed(2)}): ${gone.slice(0, 20).map((e) => e.receiptNumber || e.fileName).join(", ")}${gone.length > 20 ? "…" : ""}. Reason: ${why}`,
    before: { deletedReceipts: gone.map((e) => ({ id: e.id, receiptNumber: e.receiptNumber, receiptDate: e.receiptDate, clientName: e.clientName, loanNumber: e.loanNumber, amount: e.amount, status: e.status, officeName: e.officeName, uploadedByName: e.uploadedByName, uploadedAt: e.uploadedAt, fileName: e.fileName })) } as unknown as Record<string, unknown>,
  });
  return { ok: true as const, done: gone.length, skipped };
}

export async function receiptAction(user: SessionUser, ids: string[], action: "CONFIRM" | "REJECT" | "REOPEN" | "POST" | "DELETE", note?: string) {
  if (!canReviewReceipts(user)) return { ok: false as const, status: 403, message: "Only Accounts, Regional Authorizers and System Administrators can do this." };
  if (action === "DELETE") return deleteReceipts(user, ids, note);
  const st = load();
  const done: string[] = [], skipped: string[] = [];
  let ledger: ReturnType<typeof loadLedger> | null = null;
  for (const id of ids.slice(0, 500)) {
    const e = st.entries.find((x) => x.id === id);
    if (!e || !canSee(user, e)) continue;
    const now = new Date().toISOString();
    if (action === "CONFIRM") {
      if (!e.receiptNumber || !e.amount || !e.receiptDate || !e.clientName) { skipped.push(`${e.receiptNumber || e.fileName}: fill in receipt no., date, client and amount first`); continue; }
      if (e.status === "POSTED") { skipped.push(`${e.receiptNumber}: already posted`); continue; }
      e.status = "CONFIRMED";
    } else if (action === "REJECT") {
      if (e.status === "POSTED") { skipped.push(`${e.receiptNumber}: already posted — reverse it in the ledger instead`); continue; }
      e.status = "REJECTED";
      e.remarks = note?.trim() || e.remarks;
    } else if (action === "REOPEN") {
      if (e.status === "POSTED") { skipped.push(`${e.receiptNumber}: already posted`); continue; }
      e.status = "NEEDS_CHECK";
    } else if (action === "POST") {
      if (e.status !== "CONFIRMED") { skipped.push(`${e.receiptNumber || e.fileName}: confirm it first`); continue; }
      ledger = ledger || loadLedger();
      const loan = ledger.loans.find((l) => l.loanNumber === (e.matchedLoan?.loanNumber || e.loanNumber) && !l.archivedAt);
      if (!loan) { skipped.push(`${e.receiptNumber}: no matching loan — type the correct loan number`); continue; }
      const rn = String(e.receiptNumber).replace(/\s+/g, "");
      if (ledger.payments.some((p) => p.receiptNumber.replace(/\s+/g, "") === rn)) { skipped.push(`${e.receiptNumber}: already in the ledger`); continue; }
      const p: LedgerPayment = {
        id: `pay-physical-${e.id}`, receiptNumber: String(e.receiptNumber), loanNumber: loan.loanNumber, paymentDate: String(e.receiptDate),
        amount: Number(e.amount), method: e.paymentMethod === "MOMO" ? "MOMO" : e.paymentMethod === "CHEQUE" ? "CHEQUE" : e.paymentMethod === "BANK" ? "BANK_DEPOSIT" : "CASH",
        reference: e.reference, collectedAt: "OFFICE", officerName: e.collectedBy || e.uploadedByName, officeId: loan.officeId,
        description: `Physical receipt submitted by ${e.officeName} via BROADVIEW (${e.uploadedByName}); posted by ${user.fullName}`,
        recordedByName: user.fullName, isTemporaryReceipt: false, createdAt: now,
      } as LedgerPayment;
      ledger.payments.push(p);
      e.postedPaymentId = p.id;
      e.loanNumber = loan.loanNumber;
      e.status = "POSTED";
    }
    e.reviewedBy = user.fullName;
    e.reviewedAt = now;
    const label = { CONFIRM: "Confirmed", REJECT: "Rejected", REOPEN: "Reopened for checking", POST: "Posted to the repayment ledger" }[action];
    e.history.push({ at: now, by: user.fullName, change: `${label}${note ? ` — ${note}` : ""}` });
    done.push(e.receiptNumber || e.fileName);
  }
  if (ledger) saveLedger(ledger);
  save(st);
  if (done.length) {
    await appendAuditLog({
      userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
      officeId: user.officeId, officeName: user.officeName, action: action === "POST" ? "PHYSICAL_RECEIPTS_POSTED" : "PHYSICAL_RECEIPTS_REVIEWED",
      recordReference: "receipts/register",
      summary: `${user.fullName} ${{ CONFIRM: "confirmed", REJECT: "rejected", REOPEN: "reopened", POST: "posted to the ledger" }[action]} ${done.length} physical receipt(s): ${done.slice(0, 20).join(", ")}${done.length > 20 ? "…" : ""}${note ? `. Note: ${note}` : ""}`,
    });
  }
  return { ok: true as const, done: done.length, skipped };
}

export function receiptImage(user: SessionUser, id: string) {
  const e = load().entries.find((x) => x.id === id);
  if (!e || !canSee(user, e)) return null;
  const bytes = readFromLocalVault(e.imagePath);
  return bytes ? { bytes, mime: e.imageMime, fileName: e.fileName } : null;
}
