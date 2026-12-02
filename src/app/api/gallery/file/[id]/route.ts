export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { readUpload } from "@/lib/server/gallery";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

/** GET /api/gallery/file/<id> — serves an uploaded gallery picture (public). */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const { id } = await ctx.params;
  const f = readUpload(id.replace(/[^\w-]/g, ""));
  if (!f) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(f.bytes), { headers: { "Content-Type": f.mime, "Cache-Control": "public, max-age=86400" } });
}
