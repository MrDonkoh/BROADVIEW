import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { canViewStaffRoster } from "@/lib/server/rbac";
import {
  appendAuditLog,
  createStaffAccountByAdmin,
  getScopedOperationalSnapshot,
  resetStaffPasswordByAdmin,
  deleteStaffAccountByAdmin,
  updateStaffAccountByAdmin,
} from "@/lib/server/db";
import { AuthorizerSlot, RoleId } from "@/types/database";
import { getCustomRole, isCustomRoleId } from "@/lib/server/custom-roles";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

/** The role picker sends either a built-in role id or a CUSTOM_ id; custom roles are stored on their access level. */
function splitRole(raw: unknown): { role?: RoleId; customRoleId: string | null; error?: string } {
  if (isCustomRoleId(raw)) {
    const c = getCustomRole(raw);
    if (!c) return { customRoleId: null, error: "That role no longer exists." };
    return { role: c.base, customRoleId: c.id };
  }
  return { role: raw as RoleId | undefined, customRoleId: null };
}

export async function GET(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  if (!canViewStaffRoster(user)) {
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `users/roster:${user.officeId}`,
      summary: `Blocked unauthorized staff roster access attempt by ${user.fullName} (${user.role}, ${user.officeName}).`,
    });
    return NextResponse.json(
      {
        ok: false,
        message:
          "Forbidden: Only System Administrators, Regional Authorizers, and District Administrators (within their assigned office) may retrieve the staff roster.",
      },
      { status: 403 }
    );
  }

  const officeFilter = req.nextUrl.searchParams.get("officeId");
  try {
    const snapshot = getScopedOperationalSnapshot(user, officeFilter);
    return NextResponse.json({
      ok: true,
      staff: snapshot.users,
      offices: snapshot.offices,
      roles: snapshot.roles,
    });
  } catch (error) {
    const msg =
      error instanceof Error ? error.message : "Forbidden office access.";
    await appendAuditLog({
      userId: user.uid,
      staffId: user.employeeId,
      userName: user.fullName,
      userRole: user.role,
      officeId: user.officeId,
      officeName: user.officeName,
      action: "UNAUTHORIZED_ACCESS_ATTEMPT",
      recordReference: `offices/${officeFilter || "UNKNOWN"}/staff`,
      summary: `Blocked cross-office staff roster query attempt by ${user.fullName} (${user.officeId}) requesting office '${officeFilter}'.`,
    });
    return NextResponse.json(
      { ok: false, message: msg },
      { status: 403 }
    );
  }
}

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  const body = (await req.json()) as {
    username?: string;
    fullName?: string;
    employeeId?: string;
    officeId?: string;
    position?: string;
    role?: RoleId;
    authorizerSlot?: AuthorizerSlot | null;
  };

  const picked = splitRole(body.role || "FIELD_OFFICER");
  if (picked.error) return NextResponse.json({ ok: false, message: picked.error }, { status: 400 });
  const result = await createStaffAccountByAdmin(user, {
    username: body.username || "",
    fullName: body.fullName || "",
    employeeId: body.employeeId || "",
    officeId: body.officeId || "",
    position: body.position || "",
    role: picked.role || "FIELD_OFFICER",
    customRoleId: picked.customRoleId,
    authorizerSlot: body.authorizerSlot ?? null,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, message: result.message },
      { status: result.status }
    );
  }

  return NextResponse.json({
    ok: true,
    user: result.user,
    temporaryPassword: result.temporaryPassword,
  });
}

export async function PATCH(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  const body = (await req.json()) as {
    targetUid?: string;
    operation?: "UPDATE_ACCOUNT" | "RESET_PASSWORD";
    status?: "ACTIVE" | "SUSPENDED";
    role?: RoleId | string;
    officeId?: string;
    position?: string;
    authorizerSlot?: AuthorizerSlot | null;
  };

  if (!body.targetUid) {
    return NextResponse.json(
      { ok: false, message: "Target user ID is required." },
      { status: 400 }
    );
  }

  if (body.operation === "RESET_PASSWORD") {
    const resetResult = await resetStaffPasswordByAdmin(user, body.targetUid);
    if (!resetResult.ok) {
      return NextResponse.json(
        { ok: false, message: resetResult.message },
        { status: resetResult.status }
      );
    }
    return NextResponse.json({
      ok: true,
      user: resetResult.user,
      temporaryPassword: resetResult.temporaryPassword,
    });
  }

  const picked = splitRole(body.role);
  if (picked.error) return NextResponse.json({ ok: false, message: picked.error }, { status: 400 });
  const updateResult = await updateStaffAccountByAdmin(user, body.targetUid, {
    status: body.status,
    role: picked.role,
    customRoleId: picked.role ? picked.customRoleId : undefined,
    officeId: body.officeId,
    position: body.position,
    authorizerSlot: body.authorizerSlot,
  });

  if (!updateResult.ok) {
    return NextResponse.json(
      { ok: false, message: updateResult.message },
      { status: updateResult.status }
    );
  }

  return NextResponse.json({
    ok: true,
    user: updateResult.user,
  });
}

export async function DELETE(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  let body: { targetUid?: string; reason?: string; confirmEmployeeId?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body */
  }
  if (!body.targetUid) {
    return NextResponse.json(
      { ok: false, message: "Target user ID is required." },
      { status: 400 }
    );
  }

  const result = await deleteStaffAccountByAdmin(
    user,
    body.targetUid,
    body.reason || "",
    body.confirmEmployeeId
  );
  if (!result.ok) {
    return NextResponse.json(
      {
        ok: false,
        message: result.message,
        requiresConfirmation: result.requiresConfirmation ?? false,
        usage: result.usage ?? [],
      },
      { status: result.status }
    );
  }
  return NextResponse.json({ ok: true, deleted: result.deleted });
}
