export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { appendAuditLog } from "@/lib/server/db";
import { addPhoto, listGallery, removePhoto } from "@/lib/server/gallery";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../lib/server/legacy-store-guard";

/** GET /api/gallery — public list for the homepage slideshow. */
export async function GET() {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  return NextResponse.json({ ok: true, items: listGallery() }, { headers: { "Cache-Control": "no-store" } });
}

async function adminOnly(req: NextRequest) {
  const user = await getServerSessionUser(req);
  if (!user) return { error: NextResponse.json({ ok: false, message: "Please sign in." }, { status: 401 }) };
  if (user.role !== "SYSTEM_ADMIN") return { error: NextResponse.json({ ok: false, message: "Only System Administrators can change the gallery." }, { status: 403 }) };
  return { user };
}

/** POST /api/gallery — System Administrators add a picture (multipart: file, caption). */
export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const g = await adminOnly(req);
  if (g.error) return g.error;
  const user = g.user!;
  let form: FormData;
  try { form = await req.formData(); } catch { return NextResponse.json({ ok: false, message: "Could not read the upload." }, { status: 400 }); }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ ok: false, message: "Choose a picture first." }, { status: 400 });
  const r = addPhoto(Buffer.from(await file.arrayBuffer()), file.type, String(form.get("caption") || ""), user.fullName);
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  await appendAuditLog({ userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName,
    action: "GALLERY_PHOTO_ADDED", recordReference: `gallery/${r.item.id}`, summary: `${user.fullName} added a picture to the public gallery ("${r.item.caption}").` });
  return NextResponse.json({ ok: true, items: listGallery() });
}

/** DELETE /api/gallery?id=… — System Administrators remove a picture. */
export async function DELETE(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const g = await adminOnly(req);
  if (g.error) return g.error;
  const user = g.user!;
  const r = removePhoto(req.nextUrl.searchParams.get("id") || "");
  if (!r.ok) return NextResponse.json({ ok: false, message: r.message }, { status: r.status });
  await appendAuditLog({ userId: user.uid, staffId: user.employeeId, userName: user.fullName, userRole: user.role, officeId: user.officeId, officeName: user.officeName,
    action: "GALLERY_PHOTO_REMOVED", recordReference: `gallery/${r.item.id}`, summary: `${user.fullName} removed a picture from the public gallery ("${r.item.caption}").` });
  return NextResponse.json({ ok: true, items: listGallery() });
}
