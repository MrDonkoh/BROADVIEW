export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { offlineActivity, offlineSummary, reviewOfflineReceipt } from "@/lib/server/offline-activity";
import { requireUser } from "../../ledger/_shared";

/** GET /api/offline/activity[?summary=1] — offline receipts, documents and devices (System Administrators) */
export async function GET(req: NextRequest) {
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  if (req.nextUrl.searchParams.get("summary")) {
    const s = offlineSummary(user);
    return NextResponse.json({ ok: true, allowed: !!s, ...(s || {}) });
  }
  const a = offlineActivity(user);
  if (!a) return NextResponse.json({ ok: false, message: "Only System Administrators can view offline activity." }, { status: 403 });
  return NextResponse.json({ ok: true, ...a });
}

/** POST /api/offline/activity { offlineId, action: "VERIFY" | "REJECT", note } */
export async function POST(req: NextRequest) {
  const { user, res } = await requireUser(req);
  if (!user) return res!;
  const b = await req.json().catch(() => ({}));
  const action = b.action === "REJECT" ? "REJECT" : "VERIFY";
  const r = await reviewOfflineReceipt(user, String(b.offlineId || ""), action, String(b.note || ""));
  return NextResponse.json(r, { status: r.ok ? 200 : r.status });
}
