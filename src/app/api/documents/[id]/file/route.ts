export const dynamic = "force-dynamic";

import fs from "fs";
import { Readable } from "stream";
import { NextRequest, NextResponse } from "next/server";
import { getServerSessionUser } from "@/lib/server/auth-guard";
import { checkDocumentPreviewAndDownloadGate } from "@/lib/server/db";
import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../../lib/server/legacy-store-guard";

import {
  readFromLocalVault,
  sha256Hex,
  statLocalVault,
} from "@/lib/server/storage/local-vault";

const INLINE_SAFE_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "text/plain",
]);

/**
 * Re-hashing a file proves it has not been altered, but it means reading every byte
 * before anything reaches the screen. A scanned loan dossier runs to tens of megabytes,
 * so hashing it each time a reviewer opens the preview is what made previews slow.
 * Small files are still verified on preview; larger ones are verified on download,
 * which is when a copy actually leaves GRIMS.
 */
const VERIFY_ON_PREVIEW_MAX_BYTES = 4 * 1024 * 1024;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  const user = await getServerSessionUser(req);
  if (!user) {
    return NextResponse.json(
      { ok: false, message: "Authentication required." },
      { status: 401 }
    );
  }

  const { id } = await params;
  const mode =
    req.nextUrl.searchParams.get("mode") === "download"
      ? "DOWNLOAD"
      : "PREVIEW";

  // Role, office isolation, quarantine, scan policy and audit logging all live in this gate.
  const gate = await checkDocumentPreviewAndDownloadGate(user, {
    documentId: id,
    mode,
  });
  if (!gate.ok) {
    return NextResponse.json(
      { ok: false, message: gate.message },
      { status: gate.status }
    );
  }

  const doc = gate.document;
  if (doc.storageProvider !== "LOCAL_VAULT" || !doc.storageFileId) {
    return NextResponse.json(
      { ok: false, message: "No stored file exists for this record." },
      { status: 404 }
    );
  }

  const contentType = doc.fileType || "application/octet-stream";
  const inline = mode === "PREVIEW" && INLINE_SAFE_TYPES.has(contentType);
  const safeName = (doc.fileName || "document").replace(/[^\w.\- ]+/g, "_");
  const disposition = `${inline ? "inline" : "attachment"}; filename="${safeName}"`;
  // Private to this signed-in viewer and never a shared cache, but the browser may reuse
  // it while the reviewer pages through the document instead of fetching it all again.
  const cacheControl = "private, max-age=300, must-revalidate";

  const stat = statLocalVault(doc.storageFileId);
  const streamIt =
    !!stat && mode === "PREVIEW" && stat.size > VERIFY_ON_PREVIEW_MAX_BYTES;

  // Large previews stream straight from the vault, and the viewer may ask for one
  // page at a time instead of waiting for the whole file.
  if (stat && streamIt) {
    const etag = `"${doc.checksumSha256 || `${stat.size}-${Math.round(stat.mtimeMs)}`}"`;
    if (req.headers.get("if-none-match") === etag) {
      return new NextResponse(null, {
        status: 304,
        headers: { ETag: etag, "Cache-Control": cacheControl },
      });
    }

    const baseHeaders: Record<string, string> = {
      "Content-Type": inline ? contentType : "application/octet-stream",
      "Content-Disposition": disposition,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": cacheControl,
      "Accept-Ranges": "bytes",
      ETag: etag,
    };

    const match = /^bytes=(\d*)-(\d*)$/.exec((req.headers.get("range") || "").trim());
    if (match && (match[1] !== "" || match[2] !== "")) {
      let start = match[1] === "" ? stat.size - Number(match[2]) : Number(match[1]);
      let end = match[1] === "" || match[2] === "" ? stat.size - 1 : Number(match[2]);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start >= stat.size) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${stat.size}`, "Accept-Ranges": "bytes" },
        });
      }
      start = Math.max(0, Math.min(start, stat.size - 1));
      end = Math.max(start, Math.min(end, stat.size - 1));
      const partial = Readable.toWeb(
        fs.createReadStream(stat.fullPath, { start, end })
      ) as unknown as ReadableStream<Uint8Array>;
      return new NextResponse(partial, {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Content-Length": String(end - start + 1),
        },
      });
    }

    const whole = Readable.toWeb(
      fs.createReadStream(stat.fullPath)
    ) as unknown as ReadableStream<Uint8Array>;
    return new NextResponse(whole, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(stat.size) },
    });
  }

  // Small previews, and every download, are read whole and checked against the checksum.
  let bytes: Buffer | null = null;
  try {
    bytes = readFromLocalVault(doc.storageFileId);
  } catch {
    bytes = null;
  }
  if (!bytes) {
    return NextResponse.json(
      { ok: false, message: "The stored file could not be found." },
      { status: 404 }
    );
  }

  if (
    doc.checksumSha256 &&
    sha256Hex(bytes).toLowerCase() !== doc.checksumSha256.toLowerCase()
  ) {
    return NextResponse.json(
      {
        ok: false,
        message: "Integrity check failed: the stored file does not match its recorded checksum.",
      },
      { status: 500 }
    );
  }

  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": inline ? contentType : "application/octet-stream",
      "Content-Disposition": disposition,
      "Content-Length": String(bytes.byteLength),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": mode === "DOWNLOAD" ? "private, no-store" : cacheControl,
      "Accept-Ranges": "bytes",
    },
  });
}
