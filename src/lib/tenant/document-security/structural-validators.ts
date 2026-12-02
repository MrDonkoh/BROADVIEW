import { PDFDocument } from "pdf-lib";
import CFB from "cfb";
import { unzipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { inflateSync } from "node:zlib";
import sharp from "sharp";
import {
  DEFAULT_VALIDATION_SECURITY_LIMITS,
  type StructuralValidationDetails,
  type SupportedFormatDescriptor,
  type ValidationFailureCode,
  type ValidationSecurityLimits,
} from "./limits-and-types.ts";

export interface StructuralValidationResult {
  valid: boolean;
  failureCode: ValidationFailureCode | null;
  failureReason: string | null;
  shouldQuarantineSuspicious: boolean;
  details: StructuralValidationDetails | null;
}

/**
 * Returns the PDF's object/dictionary syntax with the binary bodies of
 * `stream ... endstream` blocks removed, plus the inflated text of any
 * compressed object streams (/Type /ObjStm), which contain real dictionaries.
 */
function extractPdfObjectSyntax(buffer: Buffer, rawLatin1: string): string {
  const MAX_INFLATED_TOTAL = 64 * 1024 * 1024;
  const parts: string[] = [];
  const streamRe = /stream\r?\n/g;
  let cursor = 0;
  let inflatedTotal = 0;
  let m: RegExpExecArray | null;

  while ((m = streamRe.exec(rawLatin1)) !== null) {
    // Ignore the "stream" inside "endstream"
    if (m.index >= 3 && rawLatin1.slice(m.index - 3, m.index) === "end") continue;
    const dataStart = m.index + m[0].length;
    const endIdx = rawLatin1.indexOf("endstream", dataStart);
    if (endIdx === -1) break;

    const dictText = rawLatin1.slice(cursor, m.index);
    parts.push(dictText);

    // Look at this stream's own dictionary (text after the last "obj")
    const objIdx = dictText.lastIndexOf("obj");
    const ownDict = objIdx >= 0 ? dictText.slice(objIdx) : dictText.slice(-2048);
    if (
      /\/Type\s*\/ObjStm/.test(ownDict) &&
      /\/FlateDecode/.test(ownDict) &&
      inflatedTotal < MAX_INFLATED_TOTAL
    ) {
      try {
        const inflated = inflateSync(buffer.subarray(dataStart, endIdx), {
          maxOutputLength: MAX_INFLATED_TOTAL - inflatedTotal,
        });
        inflatedTotal += inflated.byteLength;
        parts.push(inflated.toString("latin1"));
      } catch {
        // Unreadable object stream: fall back to scanning its raw bytes (strict)
        parts.push(rawLatin1.slice(dataStart, endIdx));
      }
    }

    cursor = endIdx + "endstream".length;
    streamRe.lastIndex = cursor;
  }
  parts.push(rawLatin1.slice(cursor));
  return parts.join("\n");
}

/**
 * 1. PDF Structural Validator (`pdf-lib` + active-content & trailer verification)
 */
export async function validatePdfStructure(
  buffer: Buffer,
  descriptor: SupportedFormatDescriptor,
  limits: ValidationSecurityLimits = DEFAULT_VALIDATION_SECURITY_LIMITS
): Promise<StructuralValidationResult> {
  // Check for %%EOF marker near the end of the file to catch truncated PDFs
  const tailSlice = buffer
    .subarray(Math.max(0, buffer.byteLength - 1024))
    .toString("latin1");
  if (!tailSlice.includes("%%EOF")) {
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason:
        "PDF file is truncated or corrupt (missing '%%EOF' end-of-file trailer).",
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }

  const rawLatin1 = buffer.toString("latin1");

  // Detect PDF encryption dictionary before or during parsing
  if (/\/Encrypt\b/.test(rawLatin1)) {
    return {
      valid: false,
      failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
      failureReason:
        "Encrypted or password-protected PDF documents are rejected because their internal streams cannot be safely inspected.",
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  // Only inspect PDF *object syntax* (dictionaries), not the binary contents of
  // image/font/page streams. Compressed image data in scanned PDFs can contain the
  // bytes "/JS" by pure chance, which previously caused false quarantines.
  // Compressed object streams (/Type /ObjStm) hold real dictionaries, so those are
  // inflated and inspected too.
  const objectSyntax = extractPdfObjectSyntax(buffer, rawLatin1);

  // Detect prohibited active content inside PDF objects (matched as real PDF keys)
  const prohibitedPdfTokens: { pattern: RegExp; label: string }[] = [
    { pattern: /\/JavaScript(?![A-Za-z0-9])/, label: "/JavaScript action" },
    {
      // "/JS" used as a key: followed by a string, hex string, or object reference
      pattern: /\/JS\s*(?:\(|<|\d+\s+\d+\s+R)/,
      label: "/JS script object",
    },
    { pattern: /\/Launch(?![A-Za-z0-9])/, label: "/Launch executable action" },
    { pattern: /\/EmbeddedFiles(?![A-Za-z0-9])/, label: "/EmbeddedFiles attachment tree" },
    { pattern: /\/RichMedia(?![A-Za-z0-9])/, label: "/RichMedia Flash/multimedia object" },
    { pattern: /\/SubmitForm(?![A-Za-z0-9])/, label: "/SubmitForm external exfiltration action" },
    { pattern: /\/ImportData(?![A-Za-z0-9])/, label: "/ImportData action" },
    { pattern: /\/GoToE(?![A-Za-z0-9])/, label: "/GoToE embedded goto action" },
    { pattern: /\(\s*javascript\s*:/i, label: "javascript: URI scheme" },
  ];

  for (const token of prohibitedPdfTokens) {
    if (token.pattern.test(objectSyntax)) {
      return {
        valid: false,
        failureCode: "ACTIVE_CONTENT_DETECTED",
        failureReason: `Prohibited active or embedded PDF content detected (${token.label}).`,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
  }

  try {
    const pdfDoc = await PDFDocument.load(buffer, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });

    if (pdfDoc.isEncrypted) {
      return {
        valid: false,
        failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
        failureReason: "Encrypted PDF document rejected.",
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }

    const pageCount = pdfDoc.getPageCount();
    if (pageCount < 1 || pageCount > limits.maxPdfPages) {
      return {
        valid: false,
        failureCode: "TRUNCATED_OR_CORRUPT_FILE",
        failureReason: `PDF page count (${pageCount}) is outside allowed bounds (1..${limits.maxPdfPages}).`,
        shouldQuarantineSuspicious: false,
        details: null,
      };
    }

    return {
      valid: true,
      failureCode: null,
      failureReason: null,
      shouldQuarantineSuspicious: false,
      details: {
        formatFamily: descriptor.formatFamily,
        canonicalMimeType: descriptor.canonicalMimeType,
        extension: descriptor.extension,
        pageCount,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt/i.test(msg)) {
      return {
        valid: false,
        failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
        failureReason: "Encrypted PDF document rejected.",
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: `Malformed or corrupt PDF structure: ${msg.slice(0, 180)}`,
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }
}

/**
 * 2. Legacy OLE2 Compound File Binary Validator (`cfb` for `.doc`, `.xls`, `.ppt`)
 */
export function validateLegacyOleStructure(
  buffer: Buffer,
  descriptor: SupportedFormatDescriptor
): StructuralValidationResult {
  // Minimum valid OLE2 CFB header is 512 bytes and must not be an incomplete sector
  if (buffer.byteLength < 512 || buffer.byteLength % 512 !== 0) {
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason:
        "Legacy Office OLE2 container is truncated (file size must be at least 512 bytes and sector-aligned).",
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }

  let container: CFB.CFB$Container;
  try {
    container = CFB.read(buffer, { type: "buffer" });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: `Corrupt or malformed OLE2 Compound File Binary container: ${msg.slice(
        0,
        160
      )}`,
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }

  const fullPaths = container.FullPaths || [];
  const entries = container.FileIndex || [];
  if (fullPaths.length === 0 || entries.length === 0) {
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: "OLE2 Compound File Binary directory is empty or unreadable.",
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }

  const entryNames = entries
    .map((e) => (e.name || "").trim())
    .filter((n) => n.length > 0);
  const lowerPaths = fullPaths.map((p) => p.toLowerCase());
  const lowerNames = entryNames.map((n) => n.toLowerCase());

  // 1. Check for encrypted OLE streams or password protection
  if (
    lowerNames.includes("encryptedpackage") ||
    lowerNames.includes("encryptioninfo") ||
    lowerNames.includes("cryptpackage") ||
    lowerPaths.some(
      (p) =>
        p.includes("encryptedpackage") ||
        p.includes("encryptioninfo") ||
        p.includes("cryptpackage")
    )
  ) {
    return {
      valid: false,
      failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
      failureReason:
        "Encrypted or password-protected Office OLE2 document detected and rejected.",
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  // 2. Check for prohibited VBA macros, active scripts, or embedded native packages (`Ole10Native`)
  const macroIndicators = [
    "macros",
    "vba",
    "_vba_project_cur",
    "_vba_project",
    "vba_project",
    "dir",
    "ole10native",
  ];
  for (const pathItem of lowerPaths) {
    const segments = pathItem.split("/").filter(Boolean);
    if (
      segments.some((seg) => macroIndicators.includes(seg)) ||
      pathItem.includes("/vba/") ||
      pathItem.includes("/macros/") ||
      pathItem.includes("_vba_project") ||
      pathItem.includes("ole10native")
    ) {
      return {
        valid: false,
        failureCode: "MACRO_CONTENT_DETECTED",
        failureReason: `Prohibited VBA macro or embedded native package stream ('${pathItem}') detected inside legacy Office document.`,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
  }

  // 3. Verify required format-specific primary stream and check format-specific encryption flags
  const wordEntry = entries.find((e) => e.name === "WordDocument");
  const excelEntry = entries.find(
    (e) => e.name === "Workbook" || e.name === "Book"
  );
  const pptEntry = entries.find((e) => e.name === "PowerPoint Document");

  if (descriptor.extension === ".doc") {
    if (!wordEntry || !wordEntry.content || wordEntry.content.length < 32) {
      return {
        valid: false,
        failureCode: "STRUCTURAL_MISMATCH",
        failureReason:
          "File declared as '.doc' does not contain a valid 'WordDocument' OLE stream.",
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
    // Check Word FIB fEncrypted bit (offset 0x0B bit 0x01)
    const fibFlags = wordEntry.content[0x0b] ?? 0;
    if ((fibFlags & 0x01) !== 0) {
      return {
        valid: false,
        failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
        failureReason:
          "Password-protected or encrypted Microsoft Word (.doc) file detected via FIB encryption flag.",
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
  } else if (descriptor.extension === ".xls") {
    if (!excelEntry || !excelEntry.content || excelEntry.content.length < 16) {
      return {
        valid: false,
        failureCode: "STRUCTURAL_MISMATCH",
        failureReason:
          "File declared as '.xls' does not contain a valid 'Workbook' or 'Book' BIFF stream.",
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
    // Check BIFF stream for FILEPASS (0x002F) encryption record near beginning of stream
    const wbBuf = Buffer.from(excelEntry.content);
    let pos = 0;
    while (pos + 4 <= Math.min(wbBuf.byteLength, 4096)) {
      const recId = wbBuf.readUInt16LE(pos);
      const recLen = wbBuf.readUInt16LE(pos + 2);
      if (recId === 0x002f) {
        return {
          valid: false,
          failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
          failureReason:
            "Encrypted Microsoft Excel (.xls) workbook detected (BIFF FILEPASS record present).",
          shouldQuarantineSuspicious: true,
          details: null,
        };
      }
      if (recLen < 0 || pos + 4 + recLen > wbBuf.byteLength) break;
      pos += 4 + recLen;
    }
  } else if (descriptor.extension === ".ppt") {
    if (!pptEntry || !pptEntry.content || pptEntry.content.length < 16) {
      return {
        valid: false,
        failureCode: "STRUCTURAL_MISMATCH",
        failureReason:
          "File declared as '.ppt' does not contain a valid 'PowerPoint Document' stream.",
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
    // Check CurrentUserAtom or DocumentEncryptionAtom (0x2F14) in PowerPoint stream
    const currentUserEntry = entries.find((e) => e.name === "Current User");
    if (currentUserEntry?.content && currentUserEntry.content.length >= 16) {
      const cuBuf = Buffer.from(currentUserEntry.content);
      const magic = cuBuf.readUInt32LE(12);
      // 0xF3D1C4DF indicates an encrypted PowerPoint presentation
      if (magic === 0xf3d1c4df) {
        return {
          valid: false,
          failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
          failureReason:
            "Encrypted Microsoft PowerPoint (.ppt) presentation detected.",
          shouldQuarantineSuspicious: true,
          details: null,
        };
      }
    }
  }

  return {
    valid: true,
    failureCode: null,
    failureReason: null,
    shouldQuarantineSuspicious: false,
    details: {
      formatFamily: descriptor.formatFamily,
      canonicalMimeType: descriptor.canonicalMimeType,
      extension: descriptor.extension,
      oleStreamNames: entryNames,
    },
  };
}

/**
 * Helper: Pre-scans PKZIP Central Directory headers before decompression to enforce
 * entry count, uncompressed byte limits, compression ratio limits, encryption flags,
 * and path traversal safety without allocating decompressed buffers.
 */
function inspectZipCentralDirectory(
  buffer: Buffer,
  limits: ValidationSecurityLimits
): {
  ok: true;
  entryCount: number;
  declaredTotalUncompressedBytes: number;
} | {
  ok: false;
  failureCode: ValidationFailureCode;
  failureReason: string;
  shouldQuarantineSuspicious: boolean;
} {
  // Locate End of Central Directory (EOCD) signature 0x06054b50 in the last 65 KB
  const minEocdOffset = Math.max(0, buffer.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = buffer.byteLength - 22; i >= minEocdOffset; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    return {
      ok: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason:
        "Truncated or corrupt OOXML/ZIP archive: End of Central Directory (EOCD) record is missing.",
      shouldQuarantineSuspicious: false,
    };
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries < 1) {
    return {
      ok: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: "OOXML/ZIP archive contains zero entries.",
      shouldQuarantineSuspicious: false,
    };
  }

  if (totalEntries > limits.maxZipEntries) {
    return {
      ok: false,
      failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
      failureReason: `OOXML/ZIP archive entry count (${totalEntries}) exceeds maximum allowed (${limits.maxZipEntries}).`,
      shouldQuarantineSuspicious: true,
    };
  }

  if (cdOffset + cdSize > buffer.byteLength) {
    return {
      ok: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason:
        "Truncated OOXML/ZIP archive: Central Directory extends past end of file.",
      shouldQuarantineSuspicious: false,
    };
  }

  let offset = cdOffset;
  let declaredTotalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (offset + 46 > buffer.byteLength) {
      return {
        ok: false,
        failureCode: "TRUNCATED_OR_CORRUPT_FILE",
        failureReason:
          "Truncated OOXML/ZIP Central Directory header entry.",
        shouldQuarantineSuspicious: false,
      };
    }

    const sig = buffer.readUInt32LE(offset);
    if (sig !== 0x02014b50) {
      return {
        ok: false,
        failureCode: "TRUNCATED_OR_CORRUPT_FILE",
        failureReason:
          "Invalid Central Directory file header signature in OOXML/ZIP archive.",
        shouldQuarantineSuspicious: false,
      };
    }

    const gpFlags = buffer.readUInt16LE(offset + 8);
    // Bit 0 of General Purpose Bit Flag indicates encrypted ZIP entry
    if ((gpFlags & 0x0001) !== 0) {
      return {
        ok: false,
        failureCode: "ENCRYPTED_DOCUMENT_REJECTED",
        failureReason:
          "Encrypted ZIP entry detected inside OOXML container.",
        shouldQuarantineSuspicious: true,
      };
    }

    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const fileNameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);

    if (offset + 46 + fileNameLen + extraLen + commentLen > buffer.byteLength) {
      return {
        ok: false,
        failureCode: "TRUNCATED_OR_CORRUPT_FILE",
        failureReason:
          "Truncated filename or extra field in OOXML/ZIP Central Directory.",
        shouldQuarantineSuspicious: false,
      };
    }

    const entryName = buffer
      .subarray(offset + 46, offset + 46 + fileNameLen)
      .toString("utf8");

    // Check entry path for Zip-Slip / path traversal
    if (
      entryName.includes("..") ||
      entryName.startsWith("/") ||
      entryName.includes("\\") ||
      entryName.includes("\x00") ||
      /^[a-zA-Z]:/.test(entryName)
    ) {
      return {
        ok: false,
        failureCode: "UNSAFE_FILENAME",
        failureReason: `Unsafe Zip-Slip path '${entryName}' detected inside OOXML archive.`,
        shouldQuarantineSuspicious: true,
      };
    }

    const lowerEntry = entryName.toLowerCase();
    // Reject macro binaries, ActiveX controls, embedded executables, and nested archives
    if (
      lowerEntry.endsWith("vbaproject.bin") ||
      lowerEntry.endsWith("vbadata.xml") ||
      lowerEntry.includes("/macrosheets/") ||
      lowerEntry.includes("/dialogsheets/") ||
      lowerEntry.includes("activex/") ||
      lowerEntry.endsWith(".exe") ||
      lowerEntry.endsWith(".dll") ||
      lowerEntry.endsWith(".vbs") ||
      lowerEntry.endsWith(".js") ||
      lowerEntry.endsWith(".ps1") ||
      lowerEntry.endsWith(".bat") ||
      lowerEntry.endsWith(".cmd") ||
      lowerEntry.endsWith(".scr") ||
      lowerEntry.endsWith(".hta")
    ) {
      return {
        ok: false,
        failureCode: "MACRO_CONTENT_DETECTED",
        failureReason: `Prohibited macro, ActiveX, or executable part ('${entryName}') detected inside OOXML archive.`,
        shouldQuarantineSuspicious: true,
      };
    }

    if (
      lowerEntry.endsWith(".zip") ||
      lowerEntry.endsWith(".rar") ||
      lowerEntry.endsWith(".7z") ||
      lowerEntry.endsWith(".jar") ||
      lowerEntry.endsWith(".cab")
    ) {
      return {
        ok: false,
        failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
        failureReason: `Nested archive ('${entryName}') is prohibited inside OOXML documents.`,
        shouldQuarantineSuspicious: true,
      };
    }

    if (uncompressedSize > limits.maxZipSingleEntryBytes) {
      return {
        ok: false,
        failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
        failureReason: `ZIP entry '${entryName}' uncompressed size (${uncompressedSize} bytes) exceeds single-entry limit (${limits.maxZipSingleEntryBytes} bytes).`,
        shouldQuarantineSuspicious: true,
      };
    }

    if (uncompressedSize > 1024) {
      const ratio = uncompressedSize / Math.max(compressedSize, 1);
      if (ratio > limits.maxZipCompressionRatio) {
        return {
          ok: false,
          failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
          failureReason: `ZIP bomb detected: Entry '${entryName}' has compression ratio ${ratio.toFixed(
            1
          )}:1 (max allowed ${limits.maxZipCompressionRatio}:1).`,
          shouldQuarantineSuspicious: true,
        };
      }
    }

    declaredTotalUncompressed += uncompressedSize;
    if (declaredTotalUncompressed > limits.maxZipTotalUncompressedBytes) {
      return {
        ok: false,
        failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
        failureReason: `Total uncompressed OOXML archive size (${declaredTotalUncompressed} bytes) exceeds limit (${limits.maxZipTotalUncompressedBytes} bytes).`,
        shouldQuarantineSuspicious: true,
      };
    }

    offset += 46 + fileNameLen + extraLen + commentLen;
  }

  return {
    ok: true,
    entryCount: totalEntries,
    declaredTotalUncompressedBytes: declaredTotalUncompressed,
  };
}

/**
 * Safe XML inspection helper using `fast-xml-parser` with entity processing disabled.
 * Blocks DTD (`<!DOCTYPE`) and XML Entity (`<!ENTITY`) declarations to prevent XXE & Billion Laughs.
 */
function parseAndValidateSafeXml(
  xmlBytes: Uint8Array,
  partName: string,
  limits: ValidationSecurityLimits
): {
  ok: true;
  parsed: Record<string, unknown>;
  rawXml: string;
} | {
  ok: false;
  failureCode: ValidationFailureCode;
  failureReason: string;
  shouldQuarantineSuspicious: boolean;
} {
  if (xmlBytes.byteLength > limits.maxXmlPartBytes) {
    return {
      ok: false,
      failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
      failureReason: `XML part '${partName}' exceeds maximum allowed XML size (${limits.maxXmlPartBytes} bytes).`,
      shouldQuarantineSuspicious: true,
    };
  }

  const rawXml = Buffer.from(xmlBytes).toString("utf8");

  // Explicitly reject DOCTYPE, ENTITY, or SYSTEM/PUBLIC external DTD declarations
  if (/<!DOCTYPE\b/i.test(rawXml) || /<!ENTITY\b/i.test(rawXml)) {
    return {
      ok: false,
      failureCode: "EXTERNAL_ENTITY_OR_DTD_DETECTED",
      failureReason: `Prohibited XML DOCTYPE or ENTITY declaration detected in '${partName}' (XXE / entity expansion protection).`,
      shouldQuarantineSuspicious: true,
    };
  }

  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: "@_",
      processEntities: false,
      allowBooleanAttributes: true,
    });
    const parsed = parser.parse(rawXml) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") {
      return {
        ok: false,
        failureCode: "TRUNCATED_OR_CORRUPT_FILE",
        failureReason: `XML part '${partName}' did not parse into a valid XML element tree.`,
        shouldQuarantineSuspicious: false,
      };
    }
    return { ok: true, parsed, rawXml };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: `Malformed XML in '${partName}': ${msg.slice(0, 160)}`,
      shouldQuarantineSuspicious: false,
    };
  }
}

/**
 * 3. OOXML / ZIP Structural Validator (`fflate` + `fast-xml-parser` for `.docx`, `.xlsx`, `.pptx`)
 */
export function validateOoxmlStructure(
  buffer: Buffer,
  descriptor: SupportedFormatDescriptor,
  limits: ValidationSecurityLimits = DEFAULT_VALIDATION_SECURITY_LIMITS
): StructuralValidationResult {
  const cdCheck = inspectZipCentralDirectory(buffer, limits);
  if (!cdCheck.ok) {
    return {
      valid: false,
      failureCode: cdCheck.failureCode,
      failureReason: cdCheck.failureReason,
      shouldQuarantineSuspicious: cdCheck.shouldQuarantineSuspicious,
      details: null,
    };
  }

  let unzipped: Record<string, Uint8Array>;
  try {
    let runningOriginalBytes = 0;
    unzipped = unzipSync(new Uint8Array(buffer), {
      filter(file) {
        if (file.originalSize > limits.maxZipSingleEntryBytes) {
          throw new Error(
            `ZIP_LIMIT_EXCEEDED: Entry '${file.name}' exceeds single-entry uncompressed limit.`
          );
        }
        if (
          file.originalSize > 1024 &&
          file.originalSize / Math.max(file.size, 1) >
            limits.maxZipCompressionRatio
        ) {
          throw new Error(
            `ZIP_BOMB_RATIO: Entry '${file.name}' exceeds maximum compression ratio.`
          );
        }
        runningOriginalBytes += file.originalSize;
        if (runningOriginalBytes > limits.maxZipTotalUncompressedBytes) {
          throw new Error(
            "ZIP_LIMIT_EXCEEDED: Total uncompressed size exceeds maximum budget."
          );
        }
        return true;
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("ZIP_BOMB") || msg.includes("ZIP_LIMIT_EXCEEDED")) {
      return {
        valid: false,
        failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
        failureReason: msg,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: `Corrupt or truncated DEFLATE stream in OOXML archive: ${msg.slice(
        0,
        160
      )}`,
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }

  // Verify actual decompressed byte sum against limits (defends against spoofed central directory sizes)
  let actualUncompressedBytes = 0;
  const entryKeys = Object.keys(unzipped);
  if (entryKeys.length > limits.maxZipEntries) {
    return {
      valid: false,
      failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
      failureReason: `Decompressed entry count (${entryKeys.length}) exceeds limit (${limits.maxZipEntries}).`,
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  for (const [entryName, entryData] of Object.entries(unzipped)) {
    actualUncompressedBytes += entryData.byteLength;
    if (
      entryData.byteLength > limits.maxZipSingleEntryBytes ||
      actualUncompressedBytes > limits.maxZipTotalUncompressedBytes
    ) {
      return {
        valid: false,
        failureCode: "ZIP_BOMB_OR_LIMIT_EXCEEDED",
        failureReason: `Actual decompressed size (${actualUncompressedBytes} bytes) at entry '${entryName}' exceeded safety budget.`,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
  }

  // 1. Validate `[Content_Types].xml`
  const contentTypesBytes = unzipped["[Content_Types].xml"];
  if (!contentTypesBytes) {
    return {
      valid: false,
      failureCode: "STRUCTURAL_MISMATCH",
      failureReason:
        "Invalid OOXML container: required '[Content_Types].xml' manifest is missing.",
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  const contentTypesXml = parseAndValidateSafeXml(
    contentTypesBytes,
    "[Content_Types].xml",
    limits
  );
  if (!contentTypesXml.ok) {
    return {
      valid: false,
      failureCode: contentTypesXml.failureCode,
      failureReason: contentTypesXml.failureReason,
      shouldQuarantineSuspicious: contentTypesXml.shouldQuarantineSuspicious,
      details: null,
    };
  }

  if (
    /macroEnabled/i.test(contentTypesXml.rawXml) ||
    /vbaProject/i.test(contentTypesXml.rawXml) ||
    /activeX/i.test(contentTypesXml.rawXml)
  ) {
    return {
      valid: false,
      failureCode: "MACRO_CONTENT_DETECTED",
      failureReason:
        "Macro-enabled or ActiveX content type declared in '[Content_Types].xml'.",
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  // 2. Verify format-specific main part and root XML element
  const requiredPartMap: Record<
    string,
    { partPath: string; expectedRootPattern: RegExp }
  > = {
    ".docx": {
      partPath: "word/document.xml",
      expectedRootPattern: /<(?:\w+:)?document\b/,
    },
    ".xlsx": {
      partPath: "xl/workbook.xml",
      expectedRootPattern: /<(?:\w+:)?workbook\b/,
    },
    ".pptx": {
      partPath: "ppt/presentation.xml",
      expectedRootPattern: /<(?:\w+:)?presentation\b/,
    },
  };

  const requiredSpec = requiredPartMap[descriptor.extension];
  if (!requiredSpec) {
    return {
      valid: false,
      failureCode: "UNSUPPORTED_EXTENSION",
      failureReason: `Unsupported OOXML extension '${descriptor.extension}'.`,
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }

  const mainPartBytes = unzipped[requiredSpec.partPath];
  if (!mainPartBytes) {
    return {
      valid: false,
      failureCode: "STRUCTURAL_MISMATCH",
      failureReason: `OOXML structural mismatch: File declared as '${descriptor.extension}' is missing required part '${requiredSpec.partPath}'.`,
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  const mainPartXml = parseAndValidateSafeXml(
    mainPartBytes,
    requiredSpec.partPath,
    limits
  );
  if (!mainPartXml.ok) {
    return {
      valid: false,
      failureCode: mainPartXml.failureCode,
      failureReason: mainPartXml.failureReason,
      shouldQuarantineSuspicious: mainPartXml.shouldQuarantineSuspicious,
      details: null,
    };
  }

  if (!requiredSpec.expectedRootPattern.test(mainPartXml.rawXml)) {
    return {
      valid: false,
      failureCode: "STRUCTURAL_MISMATCH",
      failureReason: `Primary XML part '${requiredSpec.partPath}' does not contain the expected root element for '${descriptor.extension}'.`,
      shouldQuarantineSuspicious: true,
      details: null,
    };
  }

  // 3. Inspect all XML and `.rels` parts for XXE/DTD and suspicious external relationships (Template Injection / Follina / remote OLE)
  for (const [entryName, entryBytes] of Object.entries(unzipped)) {
    if (entryName.endsWith(".xml") || entryName.endsWith(".rels")) {
      const xmlCheck = parseAndValidateSafeXml(entryBytes, entryName, limits);
      if (!xmlCheck.ok) {
        return {
          valid: false,
          failureCode: xmlCheck.failureCode,
          failureReason: xmlCheck.failureReason,
          shouldQuarantineSuspicious: xmlCheck.shouldQuarantineSuspicious,
          details: null,
        };
      }

      if (entryName.endsWith(".rels")) {
        const rawRels = xmlCheck.rawXml;
        // Block external attachedTemplate, oleObject, frame, subDocument, or script URI schemes
        if (
          /TargetMode\s*=\s*["']External["']/i.test(rawRels) &&
          /(attachedTemplate|oleObject|frame|subDocument|control|package)/i.test(
            rawRels
          )
        ) {
          return {
            valid: false,
            failureCode: "EXTERNAL_RELATIONSHIP_DETECTED",
            failureReason: `Prohibited external template, OLE, or frame relationship detected in '${entryName}'.`,
            shouldQuarantineSuspicious: true,
            details: null,
          };
        }
        if (/(javascript|vbscript|mhtml|ms-msdt|file)\s*:/i.test(rawRels)) {
          return {
            valid: false,
            failureCode: "ACTIVE_CONTENT_DETECTED",
            failureReason: `Prohibited URI protocol scheme detected in relationship part '${entryName}'.`,
            shouldQuarantineSuspicious: true,
            details: null,
          };
        }
      }
    }
  }

  return {
    valid: true,
    failureCode: null,
    failureReason: null,
    shouldQuarantineSuspicious: false,
    details: {
      formatFamily: descriptor.formatFamily,
      canonicalMimeType: descriptor.canonicalMimeType,
      extension: descriptor.extension,
      zipEntryCount: entryKeys.length,
      zipTotalUncompressedBytes: actualUncompressedBytes,
    },
  };
}

/**
 * 4. Image Structural & Pixel-Decode Validator (`sharp` for `.jpg`, `.jpeg`, `.png`, `.webp`)
 */
export async function validateImageStructure(
  buffer: Buffer,
  descriptor: SupportedFormatDescriptor,
  limits: ValidationSecurityLimits = DEFAULT_VALIDATION_SECURITY_LIMITS
): Promise<StructuralValidationResult> {
  try {
    const img = sharp(buffer, {
      limitInputPixels: limits.maxImageTotalPixels,
      failOn: "error",
      sequentialRead: true,
    });

    const metadata = await img.metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    const format = metadata.format;

    const expectedFormat =
      descriptor.extension === ".jpg" || descriptor.extension === ".jpeg"
        ? "jpeg"
        : descriptor.extension === ".png"
        ? "png"
        : "webp";

    if (format !== expectedFormat) {
      return {
        valid: false,
        failureCode: "STRUCTURAL_MISMATCH",
        failureReason: `Decoded image format ('${
          format || "unknown"
        }') does not match extension '${descriptor.extension}'.`,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }

    if (
      width < 1 ||
      height < 1 ||
      width > limits.maxImageWidthPx ||
      height > limits.maxImageHeightPx ||
      width * height > limits.maxImageTotalPixels
    ) {
      return {
        valid: false,
        failureCode: "IMAGE_DIMENSION_LIMIT_EXCEEDED",
        failureReason: `Image dimensions (${width}x${height} px, ${
          width * height
        } pixels) exceed security limits (max ${limits.maxImageWidthPx}x${
          limits.maxImageHeightPx
        } px, ${limits.maxImageTotalPixels} total pixels).`,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }

    // Force full raster scanline decode via stats() to catch truncated or corrupt pixel data
    await img.stats();

    return {
      valid: true,
      failureCode: null,
      failureReason: null,
      shouldQuarantineSuspicious: false,
      details: {
        formatFamily: descriptor.formatFamily,
        canonicalMimeType: descriptor.canonicalMimeType,
        extension: descriptor.extension,
        imageWidth: width,
        imageHeight: height,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/pixel limit|exceeds the maximum/i.test(msg)) {
      return {
        valid: false,
        failureCode: "IMAGE_DIMENSION_LIMIT_EXCEEDED",
        failureReason: `Image pixel limit exceeded: ${msg.slice(0, 160)}`,
        shouldQuarantineSuspicious: true,
        details: null,
      };
    }
    return {
      valid: false,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: `Corrupt or truncated image payload: ${msg.slice(0, 160)}`,
      shouldQuarantineSuspicious: false,
      details: null,
    };
  }
}
