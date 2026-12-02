import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { changeUserPassword } from "@/lib/server/db";
import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

import {
  createSignedSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/server/crypto-auth";

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const sessionUser = await getServerSessionUser(req);
  if (!sessionUser) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  const body = (await req.json()) as {
    currentPassword?: string;
    newPassword?: string;
  };

  if (!body.currentPassword || !body.newPassword) {
    return NextResponse.json(
      {
        ok: false,
        message: "Both your current password and new password are required.",
      },
      { status: 400 }
    );
  }

  const result = await changeUserPassword({
    uid: sessionUser.uid,
    currentPassword: body.currentPassword,
    newPassword: body.newPassword,
  });

  if (!result.ok) {
    return NextResponse.json(result, { status: 400 });
  }

  const refreshedToken = createSignedSessionToken(result.user, false);
  const response = NextResponse.json({
    ok: true,
    user: result.user,
  });

  response.cookies.set(SESSION_COOKIE_NAME, refreshedToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 8,
  });

  return response;
}
