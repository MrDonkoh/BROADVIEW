/**
 * Per-officer scorecard inputs that GRIMS cannot derive on its own:
 *  - amount          the officer's monthly repayment target (overrides the automatic
 *                    schedule figure for the "Repayments received this month" measure)
 *  - recordKeepingPct the officer's record-keeping compliance for the month, 0–100,
 *                    entered by management (GRIMS cannot measure 48-hour upload compliance)
 *
 * Stored in .data/grims-kpi-targets.json, keyed by the officer's name as the ledger holds
 * it. Set only by management roles, and every change is written to the Audit Log.
 */
import fs from "fs";
import path from "path";
import type { SessionUser } from "@/types/database";
import { canEditStaffKpis } from "@/lib/server/rbac";
import { appendAuditLog } from "./db";

const STORE = path.join(process.cwd(), ".data", "grims-kpi-targets.json");

export type OfficerKpi = { amount?: number; recordKeepingPct?: number; updatedByUid: string; updatedByName: string; updatedAt: string };
type Store = { targets: Record<string, OfficerKpi> };

let cache: Store | null = null;
function load(): Store {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = { targets: {} }; }
  if (!cache!.targets) cache!.targets = {};
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STORE);
}

/** Who may set targets — the same management roles that see the staff roster. */
export const canSetKpiTargets = (user: SessionUser) => canEditStaffKpis(user);

/** The manual per-officer inputs, keyed by officer name. */
export function loadKpiTargets(): Record<string, OfficerKpi> {
  return load().targets;
}

type Patch = { amount?: number | null; recordKeepingPct?: number | null };

/**
 * Merge per-officer inputs. A field set to a number stores it; set to null clears it
 * (monthly target returns to the automatic figure; record keeping returns to blank).
 * Fields left undefined are untouched.
 */
export async function setOfficerKpi(user: SessionUser, name: string, patch: Patch) {
  if (!canSetKpiTargets(user)) return { ok: false as const, status: 403, message: "You cannot set staff targets." };
  const key = (name || "").trim();
  if (!key || key === "Not assigned") return { ok: false as const, status: 400, message: "Choose a valid officer." };

  const s = load();
  const cur: OfficerKpi = s.targets[key] || { updatedByUid: user.uid, updatedByName: user.fullName, updatedAt: "" };
  const parts: string[] = [];

  if (patch.amount !== undefined) {
    if (patch.amount === null) { delete cur.amount; parts.push("monthly target cleared (back to the automatic figure)"); }
    else {
      if (!Number.isFinite(patch.amount) || patch.amount < 0) return { ok: false as const, status: 400, message: "Enter a target of 0 or more." };
      cur.amount = Math.round(patch.amount * 100) / 100; parts.push(`monthly target set to GH₵${cur.amount.toFixed(2)}`);
    }
  }
  if (patch.recordKeepingPct !== undefined) {
    if (patch.recordKeepingPct === null) { delete cur.recordKeepingPct; parts.push("record-keeping score cleared"); }
    else {
      if (!Number.isFinite(patch.recordKeepingPct) || patch.recordKeepingPct < 0 || patch.recordKeepingPct > 100) return { ok: false as const, status: 400, message: "Record keeping must be 0–100%." };
      cur.recordKeepingPct = Math.round(patch.recordKeepingPct * 10) / 10; parts.push(`record-keeping set to ${cur.recordKeepingPct}%`);
    }
  }
  if (!parts.length) return { ok: false as const, status: 400, message: "Nothing to change." };

  cur.updatedByUid = user.uid; cur.updatedByName = user.fullName; cur.updatedAt = new Date().toISOString();
  if (cur.amount === undefined && cur.recordKeepingPct === undefined) delete s.targets[key];
  else s.targets[key] = cur;
  save(s);

  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "STAFF_KPI_TARGET_SET",
    recordReference: `kpi-target/${key}`,
    summary: `${user.fullName} updated scorecard inputs for ${key}: ${parts.join("; ")}.`,
  });
  return { ok: true as const, message: "Saved." };
}
