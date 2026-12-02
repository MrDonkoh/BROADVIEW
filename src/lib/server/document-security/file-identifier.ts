import { fileTypeFromBuffer } from "file-type";
import type { SupportedDocumentExtension } from "../../../types/database.ts";
import {
  DEFAULT_VALIDATION_SECURITY_LIMITS,
  PROHIBITED_MACRO_AND_EXECUTABLE_EXTENSIONS,
  SUPPORTED_FORMAT_REGISTRY,
  type SupportedFormatDescriptor,
  type ValidationFailureCode,
} from "./limits-and-types.ts";

export interface FilenameValidationResult {
  valid: boolean;
  sanitizedFileName: string;
  extension: SupportedDocumentExtension | string;
  descriptor: SupportedFormatDescriptor | null;
  failureCode: ValidationFailureCode | null;
  failureReason: string | null;
  shouldQuarantineSuspicious: boolean;
}

/**
 * Validates and sanitizes an uploaded filename:
 * - Blocks path traversal (`..`, `/`, `\`), null bytes, control chars, and Windows device names.
 * - Blocks prohibited macro-enabled Office extensions (`.docm`, `.xlsm`, `.pptm`), executables,
 *   scripts, HTML, SVG, and raw archives — even when disguised in double extensions (`invoice.docm.docx`).
 * - Verifies the final extension belongs to the 11 supported GRIMS document formats.
 */
export function sanitizeAndValidateFilename(
  rawFileName: string,
  maxFilenameLength: number = DEFAULT_VALIDATION_SECURITY_LIMITS.maxFilenameLength
): FilenameValidationResult {
  const trimmed = (rawFileName || "").trim();
  if (!trimmed || trimmed.length > maxFilenameLength) {
    return {
      valid: false,
      sanitizedFileName: "invalid_filename",
      extension: "",
      descriptor: null,
      failureCode: "UNSAFE_FILENAME",
      failureReason:
        "Filename is empty or exceeds the maximum permitted length (180 characters).",
      shouldQuarantineSuspicious: false,
    };
  }

  // Block null bytes, control characters, path separators, parent directory traversal, and drive prefixes
  if (
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..") ||
    /^[a-zA-Z]:/.test(trimmed) ||
    trimmed.startsWith(".") ||
    trimmed.endsWith(".")
  ) {
    return {
      valid: false,
      sanitizedFileName: trimmed.replace(/[^a-zA-Z0-9._-]/g, "_"),
      extension: "",
      descriptor: null,
      failureCode: "UNSAFE_FILENAME",
      failureReason:
        "Filename contains unsafe path traversal, separator, or control characters.",
      shouldQuarantineSuspicious: true,
    };
  }

  const parts = trimmed.split(".");
  if (parts.length < 2) {
    return {
      valid: false,
      sanitizedFileName: trimmed.replace(/[^a-zA-Z0-9._-]/g, "_"),
      extension: "",
      descriptor: null,
      failureCode: "UNSUPPORTED_EXTENSION",
      failureReason: "Filename must include a valid file extension.",
      shouldQuarantineSuspicious: false,
    };
  }

  // Inspect all extension segments for prohibited macro/executable/script extensions (double-extension spoofing defense)
  for (let i = 1; i < parts.length; i++) {
    const extCandidate = `.${parts[i]!.toLowerCase()}`;
    if (PROHIBITED_MACRO_AND_EXECUTABLE_EXTENSIONS.has(extCandidate)) {
      return {
        valid: false,
        sanitizedFileName: trimmed.replace(/[^a-zA-Z0-9._-]/g, "_"),
        extension: extCandidate,
        descriptor: null,
        failureCode: "PROHIBITED_EXTENSION",
        failureReason: `Prohibited file extension '${extCandidate}' detected (macro-enabled Office files, executables, scripts, HTML, SVG, and raw archives are forbidden).`,
        shouldQuarantineSuspicious: true,
      };
    }
  }

  const finalExt = `.${parts[parts.length - 1]!.toLowerCase()}`;
  const descriptor =
    SUPPORTED_FORMAT_REGISTRY[finalExt as SupportedDocumentExtension] || null;
  if (!descriptor) {
    return {
      valid: false,
      sanitizedFileName: trimmed.replace(/[^a-zA-Z0-9._-]/g, "_"),
      extension: finalExt,
      descriptor: null,
      failureCode: "UNSUPPORTED_EXTENSION",
      failureReason: `Unsupported file extension '${finalExt}'. Supported extensions: ${Object.keys(
        SUPPORTED_FORMAT_REGISTRY
      ).join(", ")}.`,
      shouldQuarantineSuspicious: false,
    };
  }

  const baseName = parts
    .slice(0, -1)
    .join("_")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 120);

  const sanitizedFileName = `${baseName || "document"}${descriptor.extension}`;

  return {
    valid: true,
    sanitizedFileName,
    extension: descriptor.extension,
    descriptor,
    failureCode: null,
    failureReason: null,
    shouldQuarantineSuspicious: false,
  };
}

export interface BinarySignatureCheckResult {
  valid: boolean;
  detectedMimeType: string | null;
  failureCode: ValidationFailureCode | null;
  failureReason: string | null;
  shouldQuarantineSuspicious: boolean;
}

/**
 * Inspects declared MIME type, magic bytes, and `file-type` signature detection.
 * Rejects executables, scripts, HTML/SVG, and any mismatch between extension, MIME type, and binary header.
 */
export async function verifyMimeAndBinarySignature(
  buffer: Buffer,
  descriptor: SupportedFormatDescriptor,
  declaredMimeType: string
): Promise<BinarySignatureCheckResult> {
  const normalizedDeclaredMime = (declaredMimeType || "")
    .split(";")[0]!
    .trim()
    .toLowerCase();

  if (
    !normalizedDeclaredMime ||
    !descriptor.acceptedDeclaredMimeTypes.includes(normalizedDeclaredMime)
  ) {
    return {
      valid: false,
      detectedMimeType: null,
      failureCode: "MIME_TYPE_MISMATCH",
      failureReason: `Declared MIME type '${
        declaredMimeType || "empty"
      }' does not match expected MIME type '${
        descriptor.canonicalMimeType
      }' for extension '${descriptor.extension}'.`,
      shouldQuarantineSuspicious: true,
    };
  }

  // 1. Check for prohibited executable / script / HTML / SVG signatures masquerading as documents
  if (buffer.byteLength >= 2) {
    // Windows MZ / PE executable
    if (buffer[0] === 0x4d && buffer[1] === 0x5a) {
      return {
        valid: false,
        detectedMimeType: "application/x-msdownload",
        failureCode: "PROHIBITED_BINARY_SIGNATURE",
        failureReason:
          "Windows PE/MZ executable signature detected inside uploaded file.",
        shouldQuarantineSuspicious: true,
      };
    }
    // Shell script shebang (#!)
    if (buffer[0] === 0x23 && buffer[1] === 0x21) {
      return {
        valid: false,
        detectedMimeType: "text/x-shellscript",
        failureCode: "PROHIBITED_BINARY_SIGNATURE",
        failureReason:
          "Executable script shebang (#!) signature detected inside uploaded file.",
        shouldQuarantineSuspicious: true,
      };
    }
  }

  if (buffer.byteLength >= 4) {
    // ELF binary (7F 45 4C 46)
    if (
      buffer[0] === 0x7f &&
      buffer[1] === 0x45 &&
      buffer[2] === 0x4c &&
      buffer[3] === 0x46
    ) {
      return {
        valid: false,
        detectedMimeType: "application/x-elf",
        failureCode: "PROHIBITED_BINARY_SIGNATURE",
        failureReason: "ELF executable binary signature detected.",
        shouldQuarantineSuspicious: true,
      };
    }
    // Mach-O magic numbers
    const magic32 = buffer.readUInt32BE(0);
    if (
      magic32 === 0xfeedface ||
      magic32 === 0xfeedfacf ||
      magic32 === 0xcefaedfe ||
      magic32 === 0xcffaedfe
    ) {
      return {
        valid: false,
        detectedMimeType: "application/x-mach-binary",
        failureCode: "PROHIBITED_BINARY_SIGNATURE",
        failureReason: "Mach-O executable binary signature detected.",
        shouldQuarantineSuspicious: true,
      };
    }
  }

  // Check leading text prefix for HTML, SVG, XML, or script payloads
  const headAscii = buffer
    .subarray(0, Math.min(buffer.byteLength, 512))
    .toString("utf8")
    .trimStart()
    .toLowerCase();
  if (
    headAscii.startsWith("<!doctype html") ||
    headAscii.startsWith("<html") ||
    headAscii.startsWith("<script") ||
    headAscii.startsWith("<svg") ||
    headAscii.startsWith("<?xml")
  ) {
    return {
      valid: false,
      detectedMimeType: headAscii.includes("<svg") ? "image/svg+xml" : "text/html",
      failureCode: "PROHIBITED_BINARY_SIGNATURE",
      failureReason:
        "HTML, SVG, XML, or script markup detected at start of binary payload.",
      shouldQuarantineSuspicious: true,
    };
  }

  // 2. Verify exact container magic bytes & `file-type` detection
  const fileTypeResult = await fileTypeFromBuffer(buffer);
  const detectedMime = fileTypeResult?.mime || null;

  switch (descriptor.containerKind) {
    case "PDF": {
      // PDF must begin with %PDF- (25 50 44 46 2D)
      const isPdfMagic =
        buffer.byteLength >= 5 &&
        buffer[0] === 0x25 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x44 &&
        buffer[3] === 0x46 &&
        buffer[4] === 0x2d;
      if (!isPdfMagic || (detectedMime && detectedMime !== "application/pdf")) {
        return {
          valid: false,
          detectedMimeType: detectedMime,
          failureCode: "MAGIC_SIGNATURE_MISMATCH",
          failureReason:
            "File does not begin with a valid '%PDF-' binary signature.",
          shouldQuarantineSuspicious: true,
        };
      }
      return {
        valid: true,
        detectedMimeType: "application/pdf",
        failureCode: null,
        failureReason: null,
        shouldQuarantineSuspicious: false,
      };
    }

    case "OLE_CFB": {
      // OLE2 Compound File Binary must begin with D0 CF 11 E0 A1 B1 1A E1
      const isOleMagic =
        buffer.byteLength >= 8 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0 &&
        buffer[4] === 0xa1 &&
        buffer[5] === 0xb1 &&
        buffer[6] === 0x1a &&
        buffer[7] === 0xe1;
      if (!isOleMagic) {
        return {
          valid: false,
          detectedMimeType: detectedMime,
          failureCode: "MAGIC_SIGNATURE_MISMATCH",
          failureReason: `File '${descriptor.extension}' does not begin with a valid OLE2 Compound File Binary signature (D0 CF 11 E0 A1 B1 1A E1).`,
          shouldQuarantineSuspicious: true,
        };
      }
      return {
        valid: true,
        detectedMimeType: descriptor.canonicalMimeType,
        failureCode: null,
        failureReason: null,
        shouldQuarantineSuspicious: false,
      };
    }

    case "ZIP_OOXML": {
      // Note: Encrypted OOXML files are wrapped in an OLE2 CFB container (D0 CF 11 E0...).
      // Detect that specific case so we return ENCRYPTED_DOCUMENT_REJECTED rather than generic signature mismatch.
      if (
        buffer.byteLength >= 8 &&
        buffer[0] === 0xd0 &&
        buffer[1] === 0xcf &&
        buffer[2] === 0x11 &&
        buffer[3] === 0xe0
      ) {
        const asciiStr = buffer.toString("latin1");
        if (
          asciiStr.includes("EncryptedPackage") ||
          asciiStr.includes("EncryptionInfo")
        ) {
          return {
            valid: false,
            detectedMimeType: "application/x-cfb",
            failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
            failureReason:
              "Encrypted or password-protected Office Open XML document detected; encrypted containers cannot be safely inspected.",
            shouldQuarantineSuspicious: true,
          };
        }
      }

      // Standard OOXML must start with PK\x03\x04 (50 4B 03 04)
      const isPkZipMagic =
        buffer.byteLength >= 4 &&
        buffer[0] === 0x50 &&
        buffer[1] === 0x4b &&
        buffer[2] === 0x03 &&
        buffer[3] === 0x04;
      const isOleEncrypted =
      buffer.byteLength >= 4 &&
      buffer[0] === 0xD0 &&
      buffer[1] === 0xCF &&
      buffer[2] === 0x11 &&
      buffer[3] === 0xE0;

    if (isOleEncrypted) {
      return {
        valid: false,
        detectedMimeType: "application/x-ole-storage",
        failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
        failureReason: "Encrypted or password-protected Office document detected.",
        shouldQuarantineSuspicious: false,
      };
    }

    if (!isPkZipMagic) {
        return {
          valid: false,
          detectedMimeType: detectedMime,
          failureCode: "MAGIC_SIGNATURE_MISMATCH",
          failureReason: `File '${descriptor.extension}' does not begin with a valid PKZIP/OOXML local file header signature (50 4B 03 04).`,
          shouldQuarantineSuspicious: true,
        };
      }

      // If `file-type` identified a macro-enabled MIME or raw non-Office archive, reject immediately
      if (detectedMime && detectedMime.includes("macroenabled")) {
        return {
          valid: false,
          detectedMimeType: detectedMime,
          failureCode: "MACRO_CONTENT_DETECTED",
          failureReason: `Detected macro-enabled Office MIME signature '${detectedMime}'.`,
          shouldQuarantineSuspicious: true,
        };
      }

      return {
        valid: true,
        detectedMimeType: detectedMime || descriptor.canonicalMimeType,
        failureCode: null,
        failureReason: null,
        shouldQuarantineSuspicious: false,
      };
    }

    case "IMAGE": {
      let magicMatches = false;
      if (
        descriptor.extension === ".jpg" ||
        descriptor.extension === ".jpeg"
      ) {
        magicMatches =
          buffer.byteLength >= 3 &&
          buffer[0] === 0xff &&
          buffer[1] === 0xd8 &&
          buffer[2] === 0xff &&
          detectedMime === "image/jpeg";
      } else if (descriptor.extension === ".png") {
        magicMatches =
          buffer.byteLength >= 8 &&
          buffer[0] === 0x89 &&
          buffer[1] === 0x50 &&
          buffer[2] === 0x4e &&
          buffer[3] === 0x47 &&
          buffer[4] === 0x0d &&
          buffer[5] === 0x0a &&
          buffer[6] === 0x1a &&
          buffer[7] === 0x0a &&
          detectedMime === "image/png";
      } else if (descriptor.extension === ".webp") {
        magicMatches =
          buffer.byteLength >= 12 &&
          buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
          buffer.subarray(8, 12).toString("ascii") === "WEBP" &&
          detectedMime === "image/webp";
      }

      if (!magicMatches) {
        return {
          valid: false,
          detectedMimeType: detectedMime,
          failureCode: "MAGIC_SIGNATURE_MISMATCH",
          failureReason: `Binary signature (${
            detectedMime || "unknown"
          }) does not match expected image format '${
            descriptor.canonicalMimeType
          }' for extension '${descriptor.extension}'.`,
          shouldQuarantineSuspicious: true,
        };
      }

      return {
        valid: true,
        detectedMimeType: descriptor.canonicalMimeType,
        failureCode: null,
        failureReason: null,
        shouldQuarantineSuspicious: false,
      };
    }
  }
}
