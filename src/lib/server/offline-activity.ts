/**
 * Oversight of work done offline: device check-ins, offline receipts and documents,
 * and System Administrator review of offline receipts.
 */
import fs from "fs";
import path from "path";
import type { SessionUser } from "@/types/database";
import { officeLabel, type LedgerPayment } from "@/lib/shared/ledger";
import { appendAuditLog, loadDatabaseState } from "./db";
import { loadLedger, saveLedger } from "./ledger-store";

export const OVERDUE_HOURS = 24;
const UPLOAD_LOG = path.join(process.cwd(), ".data", "offline-uploads.json");
export const readUploadLog = (): Record<string, string> => { try { return JSON.parse(fs.readFileSync(UPLOAD_LOG, "utf8")); } catch { return {}; } };
export const writeUploadLog = (m: Record<string, string>) => { fs.mkdirSync(path.dirname(UPLOAD_LOG), { recursive: true }); fs.writeFileSync(UPLOAD_LOG, JSON.stringify(m)); };

export type DeviceInfo = {
  deviceId: string; uid: string; userName: string; officeId: string | null; officeName: string;
  lastSeenAt: string; lastSyncAt: string | null; bundleAt: string | null;
  pendingPayments: number; pendingDocs: number; failed: number; userAgent: string;
};
type Devices = Record<string, DeviceInfo>;

export const isOfflineReviewer = (u: SessionUser) => u.role === "SYSTEM_ADMIN";

export function deviceCheckIn(user: SessionUser, b: Record<string, unknown>) {
  const deviceId = String(b.deviceId || "").toUpperCase();
  if (!/^[A-Z0-9]{3,8}$/.test(deviceId)) return { ok: false as const, message: "Invalid device id." };
  const s = loadLedger() as ReturnType<typeof loadLedger> & { devices?: Devices };
  s.devices = s.devices || {};
  const n = (v: unknown) => Math.max(0, Math.min(100000, Number(v) || 0));
  const prev = s.devices[`${deviceId}:${user.uid}`];
  s.devices[`${deviceId}:${user.uid}`] = {
    deviceId, uid: user.uid, userName: user.fullName, officeId: user.officeId, officeName: user.officeName,
    lastSeenAt: new Date().toISOString(),
    lastSyncAt: typeof b.lastSyncAt === "string" ? b.lastSyncAt : prev?.lastSyncAt || null,
    bundleAt: typeof b.bundleAt === "string" ? b.bundleAt : prev?.bundleAt || null,
    pendingPayments: n(b.pendingPayments), pendingDocs: n(b.pendingDocs), failed: n(b.failed),
    userAgent: String(b.userAgent || "").slice(0, 160),
  };
  saveLedger(s);
  return { ok: true as const };
}

const hoursSince = (iso?: string | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : Infinity);
const deviceLabel = (ua: string) =>
  /iPhone|iPad/.test(ua) ? "iPhone / iPad" : /Android/.test(ua) ? "Android phone" : /Macintosh/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "Device";

export function offlineSummary(user: SessionUser) {
  if (!isOfflineReviewer(user)) return null;
  const s = loadLedger() as ReturnType<typeof loadLedger> & { devices?: Devices };
  const devices = Object.values(s.devices || {});
  const overdue = devices.filter((d) => d.failed > 0 || (d.pendingPayments + d.pendingDocs > 0 && hoursSince(d.lastSeenAt) >= OVERDUE_HOURS));
  const toReview = s.payments.filter((p) => p.offlineId && (!p.reviewStatus || p.reviewStatus === "PENDING_REVIEW")).length;
  return { overdueDevices: overdue.length, receiptsToReview: toReview };
}

export function offlineActivity(user: SessionUser) {
  if (!isOfflineReviewer(user)) return null;
  const s = loadLedger() as ReturnType<typeof loadLedger> & { devices?: Devices };
  const loans = new Map(s.loans.map((l) => [l.loanNumber, l]));
  const payments = s.payments
    .filter((p) => p.offlineId)
    .sort((a, b) => String(b.syncedAt || b.createdAt).localeCompare(String(a.syncedAt || a.createdAt)))
    .map((p: LedgerPayment) => {
      const l = loans.get(p.loanNumber);
      const lag = p.syncedAt ? (new Date(p.syncedAt).getTime() - new Date(p.paymentDate).getTime()) / 3_600_000 : null;
      return {
        offlineId: p.offlineId, receiptNumber: p.receiptNumber, loanNumber: p.loanNumber, clientName: l?.clientName || "(loan removed)",
        office: officeLabel(l?.officeId ?? null), amount: p.amount, method: p.method, reference: p.reference || null,
        officerName: p.officerName, deviceId: p.offlineDeviceId || null, issuedAt: p.paymentDate, syncedAt: p.syncedAt || null,
        hoursToSync: lag === null ? null : Math.max(0, Math.round(lag * 10) / 10),
        gps: p.gpsLat != null ? `${p.gpsLat},${p.gpsLng}` : null,
        reviewStatus: p.reviewStatus || "PENDING_REVIEW", reviewedBy: p.reviewedBy || null, reviewedAt: p.reviewedAt || null, reviewNote: p.reviewNote || null,
        hasSignature: !!p.officerSignature,
      };
    });
  const unidentified = (s.unmatchedReceipts || []).filter((u) => u.offlineId).map((u) => ({ receiptNumber: u.receiptNumber, amount: u.amount, note: u.note, paymentDate: u.paymentDate }));
  const log = readUploadLog();
  const ids = new Set(Object.values(log));
  const db = loadDatabaseState();
  const documents = db.documents
    .filter((d) => ids.has(d.id))
    .map((d) => {
      const r = d as unknown as Record<string, unknown>;
      return {
        id: d.id, documentCode: String(r.documentCode || ""), title: d.title, status: String(r.status || ""),
        officeName: String(r.officeName || ""), uploadedByName: String(r.uploadedByName || ""), uploadedAt: String(r.uploadedAt || r.createdAt || ""),
        description: String(r.description || ""), securityScanStatus: String(r.securityScanStatus || ""),
      };
    })
    .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  const devices = Object.values(s.devices || {})
    .map((d) => ({
      ...d,
      device: deviceLabel(d.userAgent),
      hoursSinceSeen: Math.round(hoursSince(d.lastSeenAt) * 10) / 10,
      overdue: d.failed > 0 || (d.pendingPayments + d.pendingDocs > 0 && hoursSince(d.lastSeenAt) >= OVERDUE_HOURS),
    }))
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || b.lastSeenAt.localeCompare(a.lastSeenAt));
  return { overdueHours: OVERDUE_HOURS, payments, unidentified, documents, devices };
}

export async function reviewOfflineReceipt(user: SessionUser, offlineId: string, action: "VERIFY" | "REJECT", note: string) {
  if (!isOfflineReviewer(user)) return { ok: false as const, status: 403, message: "Only System Administrators can review offline receipts." };
  if (action === "REJECT" && note.trim().length < 3) return { ok: false as const, status: 400, message: "Give a reason for rejecting this receipt." };
  const s = loadLedger();
  const p = s.payments.find((x) => x.offlineId === offlineId);
  if (!p) return { ok: false as const, status: 404, message: "Offline receipt not found." };
  const loan = s.loans.find((l) => l.loanNumber === p.loanNumber);
  const before = p.reviewStatus || "PENDING_REVIEW";
  p.reviewStatus = action === "VERIFY" ? "VERIFIED" : "REJECTED";
  p.reviewedBy = user.fullName;
  p.reviewedAt = new Date().toISOString();
  p.reviewNote = note.trim() || null;
  saveLedger(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: action === "VERIFY" ? "OFFLINE_RECEIPT_VERIFIED" : "OFFLINE_RECEIPT_REJECTED",
    recordReference: `ledger/${p.loanNumber}/${p.receiptNumber}`,
    summary: action === "VERIFY"
      ? `${user.fullName} verified offline receipt ${p.receiptNumber} (GH₵${p.amount.toFixed(2)}, ${loan?.clientName || p.loanNumber}, issued by ${p.officerName}).`
      : `${user.fullName} rejected offline receipt ${p.receiptNumber} (GH₵${p.amount.toFixed(2)}, ${loan?.clientName || p.loanNumber}, issued by ${p.officerName}); it no longer counts towards the balance. Reason: ${note.trim()}`,
    before: { reviewStatus: before }, after: { reviewStatus: p.reviewStatus, note: p.reviewNote },
  });
  return { ok: true as const, message: action === "VERIFY" ? `Receipt ${p.receiptNumber} verified.` : `Receipt ${p.receiptNumber} rejected and removed from the client's balance.` };
}
