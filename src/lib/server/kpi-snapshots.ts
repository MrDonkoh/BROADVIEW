/**
 * Month-end freeze of the Staff KPI scorecard. When a month is reviewed, the scorecard figures,
 * targets and weights as they stood at that moment are stored here, so later ledger edits cannot
 * change a past review. One copy per scope (whole region, each office) so office-scoped viewers see
 * only their own figures. Stored in .data/grims-kpi-snapshots.json. Pure storage — no ledger imports.
 */
import fs from "fs";
import path from "path";

const STORE = path.join(process.cwd(), ".data", "grims-kpi-snapshots.json");

export type FrozenScope = { staff: unknown; kpiTargets: unknown; kpiMeasures: unknown; kpiVisitTarget: number };
export type FrozenMonth = { frozenAt: string; frozenByUid: string; frozenByName: string; scopes: Record<string, FrozenScope> };
type Store = { months: Record<string, FrozenMonth> };

let cache: Store | null = null;
function load(): Store {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = { months: {} }; }
  if (!cache!.months) cache!.months = {};
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s));
  fs.renameSync(tmp, STORE);
}

export const getFrozenMonth = (month: string) => load().months[month] || null;
export function getFrozenScope(month: string, scopeKey: string) {
  const m = load().months[month];
  const sc = m?.scopes[scopeKey];
  return m && sc ? { info: { frozenAt: m.frozenAt, frozenByName: m.frozenByName }, scope: sc } : null;
}
export function saveFrozenMonth(month: string, data: FrozenMonth) { const s = load(); s.months[month] = data; save(s); }
export function removeFrozenMonth(month: string) { const s = load(); delete s.months[month]; save(s); }
export const frozenMonthKeys = () => Object.keys(load().months);
