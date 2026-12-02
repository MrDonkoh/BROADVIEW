import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { getControlDb, controlSchema } from "../../../../lib/control/db";
import { createAdminSessionToken, verifyAdminPassword, ADMIN_SESSION_COOKIE_NAME } from "../../../../lib/admin/auth";

export async function POST(req: NextRequest) {
  const { email, password } = (await req.json()) as { email?: string; password?: string };
  if (!email || !password) {
    return NextResponse.json({ error: "email and password are required" }, { status: 400 });
  }

  const db = getControlDb();
  const [admin] = await db
    .select()
    .from(controlSchema.superAdmins)
    .where(eq(controlSchema.superAdmins.email, email.toLowerCase()))
    .limit(1);

  if (!admin || !verifyAdminPassword(password, admin.passwordHash)) {
    return NextResponse.json({ error: "invalid credentials" }, { status: 401 });
  }

  const token = createAdminSessionToken(admin);
  const res = NextResponse.json({ status: "ok" });
  res.cookies.set(ADMIN_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return res;
}
