/**
 * Editable scorecard settings: management can retune each measure's weight and target
 * wording, and the monthly client-visit target. Stored in .data/grims-kpi-settings.json as
 * overrides on top of the defaults from kpi-scorecard. Set only by management roles, audited.
 */
import fs from "fs";
import path from "path";
import type { SessionUser } from "@/types/database";
import { canEditStaffKpis } from "@/lib/server/rbac";
import { DEFAULT_MEASURES, DEFAULT_VISIT_TARGET, type KpiMeasure, type KpiMeasureId } from "@/lib/shared/kpi-scorecard";
import { appendAuditLog } from "./db";

const STORE = path.join(process.cwd(), ".data", "grims-kpi-settings.json");

type Settings = { weights?: Partial<Record<KpiMeasureId, number>>; targets?: Partial<Record<KpiMeasureId, string>>; visitTarget?: number };

let cache: Settings | null = null;
function load(): Settings {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = {}; }
  return cache!;
}
function save(s: Settings) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STORE);
}

export const canEditKpiSettings = (user: SessionUser) => canEditStaffKpis(user);

/** The measures with any management overrides applied, plus the effective visit target. */
export function loadKpiScorecard(): { measures: KpiMeasure[]; visitTarget: number } {
  const s = load();
  const measures = DEFAULT_MEASURES.map((m) => ({
    ...m,
    weight: typeof s.weights?.[m.id] === "number" ? (s.weights![m.id] as number) : m.weight,
    target: typeof s.targets?.[m.id] === "string" && s.targets![m.id] ? (s.targets![m.id] as string) : m.target,
  }));
  return { measures, visitTarget: typeof s.visitTarget === "number" ? s.visitTarget : DEFAULT_VISIT_TARGET };
}

type SettingsPatch = { id?: KpiMeasureId; weight?: number | null; target?: string | null; visitTarget?: number | null };

export async function setKpiSettings(user: SessionUser, patch: SettingsPatch) {
  if (!canEditKpiSettings(user)) return { ok: false as const, status: 403, message: "You cannot change the scorecard." };
  const s = load();
  s.weights = s.weights || {}; s.targets = s.targets || {};
  const parts: string[] = [];

  if (patch.visitTarget !== undefined) {
    if (patch.visitTarget === null) { delete s.visitTarget; parts.push("visit target reset"); }
    else { if (!Number.isFinite(patch.visitTarget) || patch.visitTarget < 0) return { ok: false as const, status: 400, message: "Visit target must be 0 or more." }; s.visitTarget = Math.round(patch.visitTarget); parts.push(`visit target set to ${s.visitTarget}`); }
  }
  if (patch.id) {
    const valid = DEFAULT_MEASURES.some((m) => m.id === patch.id);
    if (!valid) return { ok: false as const, status: 400, message: "Unknown measure." };
    if (patch.weight !== undefined) {
      if (patch.weight === null) { delete s.weights[patch.id]; parts.push(`${patch.id} weight reset`); }
      else { if (!Number.isFinite(patch.weight) || patch.weight < 0 || patch.weight > 100) return { ok: false as const, status: 400, message: "Weight must be 0–100%." }; s.weights[patch.id] = Math.round(patch.weight * 10) / 10; parts.push(`${patch.id} weight set to ${s.weights[patch.id]}%`); }
    }
    if (patch.target !== undefined) {
      if (patch.target === null || patch.target.trim() === "") { delete s.targets[patch.id]; parts.push(`${patch.id} target reset`); }
      else { s.targets[patch.id] = patch.target.trim().slice(0, 200); parts.push(`${patch.id} target reworded`); }
    }
  }
  if (!parts.length) return { ok: false as const, status: 400, message: "Nothing to change." };
  save(s);

  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "STAFF_KPI_TARGET_SET",
    recordReference: "kpi-settings",
    summary: `${user.fullName} changed the scorecard: ${parts.join("; ")}.`,
  });
  return { ok: true as const, message: "Scorecard updated." };
}
