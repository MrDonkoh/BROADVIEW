/**
 * Public photo gallery for the BROADVIEW homepage. Ships with no seed photos — each tenant
 * adds its own. Uploaded photos live in .data/gallery; the list is kept in .data/grims-gallery.json.
 * Only System Administrators may add or remove photos (enforced in the API route); every change
 * is written to the Audit Log.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";

const DATA_DIR = path.join(process.cwd(), ".data");
const FILE_DIR = path.join(DATA_DIR, "gallery");
const STORE = path.join(DATA_DIR, "grims-gallery.json");

export type GalleryItem = {
  id: string;
  caption: string;
  /** Seed photos are served from /public/gallery; uploads from the API. */
  file: string;
  seed: boolean;
  addedBy?: string;
  addedAt: string;
};

// No seed photos ship with BROADVIEW — each tenant uploads its own via System Settings.
const SEED: Omit<GalleryItem, "seed" | "addedAt">[] = [];

type Store = { items: GalleryItem[] };
let cache: Store | null = null;

function load(): Store {
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(STORE, "utf8"));
    if (!cache || !Array.isArray(cache.items)) throw new Error("bad");
  } catch {
    cache = { items: SEED.map((s) => ({ ...s, seed: true, addedAt: "2026-01-01T00:00:00.000Z" })) };
    save(cache);
  }
  return cache!;
}
function save(s: Store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  cache = s;
  const tmp = `${STORE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, STORE);
}

export const srcFor = (it: GalleryItem) => (it.seed ? `/gallery/${it.file}` : `/api/gallery/file/${it.id}`);

export function listGallery() {
  return load().items.map((it) => ({ id: it.id, caption: it.caption, src: srcFor(it), seed: it.seed, addedBy: it.addedBy || null, addedAt: it.addedAt }));
}

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
export const MAX_BYTES = 8 * 1024 * 1024;

export function addPhoto(bytes: Buffer, mime: string, caption: string, by: string) {
  const ext = EXT[mime];
  if (!ext) return { ok: false as const, status: 400, message: "Only JPG, PNG or WebP pictures are allowed." };
  if (bytes.length > MAX_BYTES) return { ok: false as const, status: 413, message: "That picture is larger than 8 MB." };
  const s = load();
  const id = `ph-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
  const file = `${id}.${ext}`;
  fs.mkdirSync(FILE_DIR, { recursive: true });
  fs.writeFileSync(path.join(FILE_DIR, file), bytes);
  const item: GalleryItem = { id, file, seed: false, caption: caption.trim().slice(0, 120) || "Photo", addedBy: by, addedAt: new Date().toISOString() };
  save({ items: [...s.items, item] });
  return { ok: true as const, item };
}

export function removePhoto(id: string) {
  const s = load();
  const it = s.items.find((x) => x.id === id);
  if (!it) return { ok: false as const, status: 404, message: "Picture not found." };
  if (!it.seed) { try { fs.unlinkSync(path.join(FILE_DIR, it.file)); } catch { /* already gone */ } }
  save({ items: s.items.filter((x) => x.id !== id) });
  return { ok: true as const, item: it };
}

export function readUpload(id: string) {
  const it = load().items.find((x) => x.id === id && !x.seed);
  if (!it) return null;
  try {
    const bytes = fs.readFileSync(path.join(FILE_DIR, it.file));
    const mime = it.file.endsWith(".png") ? "image/png" : it.file.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return { bytes, mime };
  } catch { return null; }
}
