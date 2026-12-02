export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { deviceCheckIn } from "@/lib/server/offline-activity";
import { requireUser } from "../../ledger/_shared";

/** POST /api/offline/checkin — a device reports what it is still holding (sent whenever it is online) */
export async function POST(req: NextRequest) {
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const r = deviceCheckIn(user, { ...b, userAgent: req.headers.get("user-agent") || "" });
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
