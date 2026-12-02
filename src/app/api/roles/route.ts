export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { appendAuditLog, countStaffOnCustomRole, LOG_CLEAR_USERNAME } from "@/lib/server/db";
import {
  ASSIGNABLE_MODULES, CUSTOM_ROLE_BASES, createCustomRole, deleteCustomRole, listCustomRoles,
  renameBuiltInRole, roleRenames, updateCustomRole,
} from "@/lib/server/custom-roles";
import { ROLE_DEFINITIONS, VALID_ROLE_IDS } from "@/lib/server/rbac";
import type { RoleId, SessionUser } from "@/types/database";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

/** Only the account named by GRIMS_LOG_CLEAR_USERNAME (emmanuel.donkoh) may change roles. */
const isCustodian = (u: SessionUser) => u.status === "ACTIVE" && u.role === "SYSTEM_ADMIN" && u.username === LOG_CLEAR_USERNAME;

function catalogue(user: SessionUser) {
  const renames = roleRenames();
  const custom = listCustomRoles().map((r) => ({ ...r, staffCount: countStaffOnCustomRole(r.id) }));
  return {
    ok: true,
    canManage: isCustodian(user),
    builtIn: VALID_ROLE_IDS.map((id) => ({ id, label: renames[id] || ROLE_DEFINITIONS[id].roleName, defaultLabel: ROLE_DEFINITIONS[id].roleName })),
    custom,
    bases: CUSTOM_ROLE_BASES,
    modules: ASSIGNABLE_MODULES,
  };
}

async function audit(user: SessionUser, ref: string, summary: string) {
  await appendAuditLog({
    userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role,
    officeId: user.officeId, officeName: user.officeName, action: "ROLE_CATALOGUE_CHANGED", recordReference: ref, summary,
  });
}

export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  return NextResponse.json(catalogue(user), { headers: { "Cache-Control": "private, no-store" } });
}

/** POST { name, description, base, modules[], announce } — create a custom role. */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  if (!isCustodian(user)) return NextResponse.json({ ok: false, message: "Only the system owner can create roles." }, { status: 403 });
  const b = await req.json().catch(() => ({}));
  const r = createCustomRole(b);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  await audit(user, `roles/${r.role.id}`, `${user.fullName} created the custom role "${r.role.name}" (access level ${r.role.base}).`);
  return NextResponse.json(catalogue(user));
}

/** PATCH { id, ...fields } edits a custom role; { builtInId, name } renames a built-in role's display name. */
export async function PATCH(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  if (!isCustodian(user)) return NextResponse.json({ ok: false, message: "Only the system owner can edit roles." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof b.builtInId === "string") {
    if (!VALID_ROLE_IDS.includes(b.builtInId as RoleId)) return NextResponse.json({ ok: false, message: "Unknown role." }, { status: 400 });
    renameBuiltInRole(b.builtInId as RoleId, String(b.name || ""));
    await audit(user, `roles/${b.builtInId}`, `${user.fullName} changed the display name of ${b.builtInId} to "${String(b.name || "").trim() || "(default)"}".`);
    return NextResponse.json(catalogue(user));
  }
  const r = updateCustomRole(String(b.id || ""), b as never);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  await audit(user, `roles/${r.role.id}`, `${user.fullName} edited the custom role "${r.role.name}".`);
  return NextResponse.json(catalogue(user));
}

/** DELETE { id } — remove a custom role no one is using. */
export async function DELETE(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) return NextResponse.json({ ok: false, message: "Authentication required." }, { status: 401 });
  if (!isCustodian(user)) return NextResponse.json({ ok: false, message: "Only the system owner can delete roles." }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { id?: string };
  const id = String(b.id || "");
  const r = deleteCustomRole(id, countStaffOnCustomRole(id));
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  await audit(user, `roles/${id}`, `${user.fullName} deleted the custom role "${r.role.name}".`);
  return NextResponse.json(catalogue(user));
}
