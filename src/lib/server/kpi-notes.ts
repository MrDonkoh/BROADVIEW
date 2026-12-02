/**
 * Monitoring notes and monthly reviews on the Staff KPI scorecard. Lets the Regional
 * Monitoring Officer (and management) record observations against a month — optionally about
 * one officer — and mark a month reviewed. Stored in .data/grims-kpi-notes.json; every entry
 * is written to the Audit Log. Read by anyone who can view the scorecard; written by reviewers.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { SessionUser } from "@/types/database";
import { canReviewKpis, canViewStaffKpis } from "@/lib/server/rbac";
import { appendAuditLog } from "./db";

const STORE = path.join(process.cwd(), ".data", "grims-kpi-notes.json");

export type KpiNote = { id: string; month: string; officerName: string | null; body: string; authorUid: string; authorName: string; authorRole: string; createdAt: string };
export type KpiReview = { reviewedByUid: string; reviewedByName: string; reviewedAt: string };
type Store = { notes: KpiNote[]; reviews: Record<string, KpiReview> };

let cache: Store | null = null;
function load(): Store {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = { notes: [], reviews: {} }; }
  if (!cache!.notes) cache!.notes = [];
  if (!cache!.reviews) cache!.reviews = {};
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STORE);
}
const id = () => `note-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
const okMonth = (m: string) => /^\d{4}-\d{2}$/.test(m);

/** Notes for a month (newest first) and that month's review status. */
export function notesForMonth(user: SessionUser, month: string) {
  if (!canViewStaffKpis(user)) return { ok: false as const, status: 403, message: "Not allowed." };
  if (!okMonth(month)) return { ok: false as const, status: 400, message: "Bad month." };
  const s = load();
  return {
    ok: true as const,
    notes: s.notes.filter((n) => n.month === month).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    review: s.reviews[month] || null,
    canComment: canReviewKpis(user),
    canReopen: user.status === "ACTIVE" && user.role === "SYSTEM_ADMIN",
  };
}

export async function addNote(user: SessionUser, input: { month: string; officerName?: string | null; body: string }) {
  if (!canReviewKpis(user)) return { ok: false as const, status: 403, message: "You cannot add monitoring notes." };
  if (!okMonth(input.month)) return { ok: false as const, status: 400, message: "Bad month." };
  const body = String(input.body || "").trim().slice(0, 2000);
  if (!body) return { ok: false as const, status: 400, message: "Type a note first." };
  const s = load();
  const note: KpiNote = {
    id: id(), month: input.month, officerName: (input.officerName || "").trim() || null, body,
    authorUid: user.uid, authorName: user.fullName, authorRole: user.role, createdAt: new Date().toISOString(),
  };
  s.notes.push(note);
  save(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "STAFF_KPI_NOTE",
    recordReference: `kpi-note/${input.month}`,
    summary: `${user.fullName} added a monitoring note on the ${input.month} scorecard${note.officerName ? ` (about ${note.officerName})` : ""}.`,
  });
  return { ok: true as const, note };
}

export async function markReviewed(user: SessionUser, month: string) {
  if (!canReviewKpis(user)) return { ok: false as const, status: 403, message: "You cannot mark reviews." };
  if (!okMonth(month)) return { ok: false as const, status: 400, message: "Bad month." };
  const s = load();
  s.reviews[month] = { reviewedByUid: user.uid, reviewedByName: user.fullName, reviewedAt: new Date().toISOString() };
  save(s);
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "STAFF_KPI_NOTE",
    recordReference: `kpi-review/${month}`,
    summary: `${user.fullName} marked the ${month} staff scorecard as reviewed.`,
  });
  return { ok: true as const, review: s.reviews[month] };
}

/** Clear a month's review so it can be corrected and reviewed again (System Administrator; caller checks). */
export async function reopenReview(month: string) {
  const s = load();
  delete s.reviews[month];
  save(s);
}
