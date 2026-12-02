import { NextResponse } from "next/server";
import { withTenantContext } from "../../../../lib/tenant/resolve";
import { authenticateTenantUser, SESSION_COOKIE_NAME } from "../../../../lib/tenant/auth";

export const POST = withTenantContext(async (req: Request) => {
  const body = (await req.json()) as {
    username?: string;
    password?: string;
    rememberSession?: boolean;
  };

  const username = body.username?.trim() || "";
  const password = body.password || "";
  const rememberSession = Boolean(body.rememberSession);

  if (!username || !password) {
    return NextResponse.json(
      { ok: false, code: "MISSING_CREDENTIALS", message: "Please enter both your username and password." },
      { status: 400 }
    );
  }

  const result = await authenticateTenantUser(username, password, rememberSession);

  if (!result.ok) {
    const status = result.code === "INVALID_CREDENTIALS" ? 401 : 403;
    return NextResponse.json(result, { status });
  }

  const maxAge = rememberSession ? 60 * 60 * 24 * 7 : 60 * 60 * 8;
  const response = NextResponse.json({ ok: true, user: result.user });
  response.cookies.set(SESSION_COOKIE_NAME, result.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge,
  });
  return response;
});
