/**
 * Client-side upload preparation for the GRIMS Document Vault.
 *
 * Why this exists:
 * - Phone photos are often 5–15 MB and 12–50 megapixels. Sent as base64 JSON they
 *   exceed request limits and the server's image pixel limit, so they fail while
 *   small PDFs succeed.
 * - The browser sometimes reports an empty MIME type, and iPhones produce HEIC files.
 * - The editable "file name" field could change the extension (e.g. typing ".pdf"
 *   while attaching a .jpg), which the server correctly rejects as a MIME mismatch.
 *
 * This helper always derives the extension and MIME type from the real file, and
 * re-encodes large / HEIC / mislabelled images to a reasonably sized JPEG
 * (which also strips EXIF/GPS metadata and applies camera rotation).
 */

export const SUPPORTED_UPLOAD_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx":
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ppt": "application/vnd.ms-powerpoint",
  ".pptx":
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

/** Image types we can convert in the browser (HEIC works where the browser can decode it, e.g. Safari). */
const CONVERTIBLE_IMAGE_EXTS = new Set([
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".heic",
  ".heif",
]);

export const FILE_INPUT_ACCEPT =
  ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.heic,.heif,image/*";

const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
const MAX_IMAGE_SIDE_PX = 3500; // ~12 MP max, still very readable for ID cards & scans
const KEEP_ORIGINAL_IMAGE_BYTES = 3 * 1024 * 1024;
const KEEP_ORIGINAL_IMAGE_PIXELS = 16_000_000;
const JPEG_QUALITY = 0.85;

export interface PreparedUpload {
  base64: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  originalSizeBytes: number;
  wasConverted: boolean;
}

export function getExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx >= 0 ? name.slice(idx).toLowerCase() : "";
}

export function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(0, idx) : name;
}

/** Builds a safe final file name: user-chosen base name + the REAL extension of the file. */
export function buildFinalFileName(
  preferredName: string,
  fallbackName: string,
  realExtension: string
): string {
  const base =
    stripExtension(preferredName.trim()) || stripExtension(fallbackName) || "document";
  const safeBase = base
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120);
  return `${safeBase || "document"}${realExtension}`;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(blob);
  });
}

async function sniffImageType(file: Blob): Promise<string | null> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47)
    return "image/png";
  const ascii = String.fromCharCode(...head);
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return "image/webp";
  if (ascii.slice(4, 8) === "ftyp") return "image/heic";
  return null;
}

interface DecodedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImage(file: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, {
        imageOrientation: "from-image",
      } as ImageBitmapOptions);
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        cleanup: () => bmp.close(),
      };
    } catch {
      // fall through to <img> decoding
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode failed"));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

async function reencodeAsJpeg(file: Blob): Promise<Blob> {
  const decoded = await decodeImage(file);
  try {
    const scale = Math.min(
      1,
      MAX_IMAGE_SIDE_PX / Math.max(decoded.width, decoded.height)
    );
    const w = Math.max(1, Math.round(decoded.width * scale));
    const h = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas not available");
    ctx.fillStyle = "#ffffff"; // flatten transparent PNGs onto white
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(decoded.source, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
    );
    if (!blob) throw new Error("Image conversion failed");
    return blob;
  } finally {
    decoded.cleanup();
  }
}

/**
 * Prepares a selected file for upload. Throws an Error with a user-friendly
 * message when the file cannot be uploaded.
 */
export async function prepareFileForUpload(
  file: File,
  preferredName: string
): Promise<PreparedUpload> {
  const ext = getExtension(file.name);
  const isImage =
    CONVERTIBLE_IMAGE_EXTS.has(ext) || (file.type || "").startsWith("image/");

  if (!isImage) {
    const mime = SUPPORTED_UPLOAD_TYPES[ext];
    if (!mime) {
      throw new Error(
        `Files of type '${ext || "unknown"}' are not supported. Use PDF, Word, Excel, PowerPoint, JPG, PNG or WEBP.`
      );
    }
    if (file.size > MAX_DOCUMENT_BYTES) {
      throw new Error("File is larger than the 50 MB limit.");
    }
    return {
      base64: await blobToBase64(file),
      fileName: buildFinalFileName(preferredName, file.name, ext),
      mimeType: mime,
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      wasConverted: false,
    };
  }

  // ---- Images ----
  const sniffed = await sniffImageType(file);
  const extMime = SUPPORTED_UPLOAD_TYPES[ext];
  let needsConversion =
    !extMime || // .heic/.heif or unknown image extension
    !sniffed ||
    sniffed === "image/heic" ||
    sniffed !== extMime || // e.g. a PNG saved with a .jpg name
    file.size > KEEP_ORIGINAL_IMAGE_BYTES;

  if (!needsConversion) {
    try {
      const probe = await decodeImage(file);
      const px = probe.width * probe.height;
      probe.cleanup();
      if (px > KEEP_ORIGINAL_IMAGE_PIXELS) needsConversion = true;
    } catch {
      needsConversion = true;
    }
  }

  if (!needsConversion) {
    return {
      base64: await blobToBase64(file),
      fileName: buildFinalFileName(preferredName, file.name, ext),
      mimeType: extMime!,
      sizeBytes: file.size,
      originalSizeBytes: file.size,
      wasConverted: false,
    };
  }

  let jpeg: Blob;
  try {
    jpeg = await reencodeAsJpeg(file);
  } catch {
    if (sniffed === "image/heic" || ext === ".heic" || ext === ".heif") {
      throw new Error(
        "This browser cannot open HEIC (iPhone) photos. Please export the photo as JPG first, or set your iPhone camera to 'Most Compatible' (Settings → Camera → Formats)."
      );
    }
    throw new Error(
      "This image could not be read. It may be damaged — try saving it again as JPG or PNG."
    );
  }

  return {
    base64: await blobToBase64(jpeg),
    fileName: buildFinalFileName(preferredName, file.name, ".jpg"),
    mimeType: "image/jpeg",
    sizeBytes: jpeg.size,
    originalSizeBytes: file.size,
    wasConverted: true,
  };
}
