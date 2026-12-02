/**
 * Custom roles and role renaming. A custom role is built on one of the built-in "access levels"
 * (which fixes what data the person can reach and what they may change on the server), and then
 * narrows which modules they see and can add Staff KPI access and announcement posting.
 * A custom role can therefore never exceed its access level. Stored in .data/grims-custom-roles.json.
 * Only the log custodian (emmanuel.donkoh by default) may change roles — enforced in the API route.
 * This file must not import db.ts (db.ts imports it).
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import type { RoleId } from "@/types/database";

const STORE = path.join(process.cwd(), ".data", "grims-custom-roles.json");

export type CustomRole = {
  id: string; // CUSTOM_xxxxxx
  name: string;
  description: string;
  base: RoleId; // access level
  modules: string[]; // portal modules the role can open
  announce: boolean; // may post announcements
  createdAt: string;
  updatedAt: string;
};
type Store = { custom: CustomRole[]; renames: Partial<Record<RoleId, string>> };

/** Access levels a custom role may be built on (administrator-level rights can't be cloned). */
export const CUSTOM_ROLE_BASES: { id: RoleId; label: string; note: string }[] = [
  { id: "READ_ONLY_STAFF", label: "Read-only, own office", note: "Views records of their own office; cannot create or change anything." },
  { id: "FIELD_OFFICER", label: "Field work, own office", note: "Onboards clients, records payments and uploads documents for their own office." },
  { id: "DISTRICT_OFFICER", label: "District operations, own office", note: "District operations and document submissions for their own office." },
  { id: "ACCOUNTS_OFFICER", label: "Accounts, own office", note: "Collections and accounting documents for their own office." },
  { id: "DISTRICT_ADMIN", label: "District administration, own office", note: "Manages their own office: staff view, audit events, uploads." },
  { id: "REGIONAL_MONITORING_OFFICER", label: "Region-wide, read-only", note: "Sees every office but cannot change records." },
];
const BASE_IDS = new Set(CUSTOM_ROLE_BASES.map((b) => b.id));

/** Modules a custom role can be given (System Settings, Audit Logs and Offline Oversight stay administrator-only). */
export const ASSIGNABLE_MODULES: { key: string; label: string }[] = [
  { key: "DASHBOARD", label: "Dashboard" },
  { key: "OFFICE_MANAGEMENT", label: "Office Management" },
  { key: "STAFF_MANAGEMENT", label: "Staff Management" },
  { key: "CLIENT_REGISTER", label: "Client Register" },
  { key: "DOCUMENT_VAULT", label: "Document Vault" },
  { key: "LOAN_MANAGEMENT", label: "Loan Management" },
  { key: "REPAYMENT_TRACKING", label: "Repayment Tracking" },
  { key: "COLLECTIONS_RECEIPTS", label: "Collections & Receipts" },
  { key: "PHYSICAL_RECEIPTS", label: "Physical Receipts" },
  { key: "FIELD_OPERATIONS", label: "Field Operations" },
  { key: "COMMUNICATION_CENTRE", label: "Communication Centre" },
  { key: "REPORTS_ANALYTICS", label: "Reports & Analytics" },
  { key: "STAFF_KPI", label: "Staff KPIs (view, comment, review, edit targets)" },
  { key: "AUTHORIZATION_CENTRE", label: "Authorization Centre" },
];
const MODULE_KEYS = new Set(ASSIGNABLE_MODULES.map((m) => m.key));

let cache: Store | null = null;
function load(): Store {
  if (cache) return cache;
  try { cache = JSON.parse(fs.readFileSync(STORE, "utf8")); } catch { cache = { custom: [], renames: {} }; }
  if (!cache!.custom) cache!.custom = [];
  if (!cache!.renames) cache!.renames = {};
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(path.dirname(STORE), { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STORE);
}

export const listCustomRoles = () => load().custom;
export const getCustomRole = (id?: string | null) => (id ? load().custom.find((r) => r.id === id) || null : null);
export const roleRenames = () => load().renames;
export const isCustomRoleId = (v: unknown): v is string => typeof v === "string" && v.startsWith("CUSTOM_");

type Input = { name?: string; description?: string; base?: string; modules?: string[]; announce?: boolean };
function clean(input: Input, store: Store, selfId?: string) {
  const name = String(input.name || "").trim().slice(0, 60);
  if (name.length < 3) return { error: "Give the role a name (at least 3 characters)." };
  const lower = name.toLowerCase();
  if (store.custom.some((r) => r.id !== selfId && r.name.toLowerCase() === lower)) return { error: "A role with that name already exists." };
  if (!BASE_IDS.has(input.base as RoleId)) return { error: "Choose an access level for the role." };
  // The Dashboard is always available so a signed-in person never lands on an empty screen.
  const modules = [...new Set(["DASHBOARD", ...(input.modules || []).filter((m) => MODULE_KEYS.has(m))])];
  return { name, description: String(input.description || "").trim().slice(0, 300), base: input.base as RoleId, modules, announce: !!input.announce };
}

export function createCustomRole(input: Input) {
  const s = load();
  const c = clean(input, s);
  if ("error" in c) return { ok: false as const, status: 400, message: c.error as string };
  const now = new Date().toISOString();
  const role: CustomRole = { id: `CUSTOM_${crypto.randomBytes(4).toString("hex").toUpperCase()}`, ...c, createdAt: now, updatedAt: now };
  s.custom.push(role);
  save(s);
  return { ok: true as const, role };
}

export function updateCustomRole(id: string, input: Input) {
  const s = load();
  const r = s.custom.find((x) => x.id === id);
  if (!r) return { ok: false as const, status: 404, message: "Role not found." };
  const c = clean(input, s, id);
  if ("error" in c) return { ok: false as const, status: 400, message: c.error as string };
  Object.assign(r, c, { updatedAt: new Date().toISOString() });
  save(s);
  return { ok: true as const, role: r };
}

export function deleteCustomRole(id: string, assignedCount: number) {
  const s = load();
  const r = s.custom.find((x) => x.id === id);
  if (!r) return { ok: false as const, status: 404, message: "Role not found." };
  if (assignedCount > 0) return { ok: false as const, status: 409, message: `${assignedCount} staff account${assignedCount === 1 ? " is" : "s are"} still on this role. Move them to another role first.` };
  s.custom = s.custom.filter((x) => x.id !== id);
  save(s);
  return { ok: true as const, role: r };
}

/** Rename how a built-in role is shown (its id and rights are unchanged). Blank restores the default. */
export function renameBuiltInRole(id: RoleId, name: string) {
  const s = load();
  const n = String(name || "").trim().slice(0, 60);
  if (n) s.renames[id] = n; else delete s.renames[id];
  save(s);
  return { ok: true as const };
}
