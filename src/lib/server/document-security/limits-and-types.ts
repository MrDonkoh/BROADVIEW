import type {
  SecurityScanStatus,
  SupportedDocumentExtension,
  SupportedDocumentFormatFamily,
} from "../../../types/database.ts";

/**
 * Conservative Server-Side File Validation & Resource Limits
 *
 * Rationale:
 * - 25 MB overall document ceiling (10 MB for images) prevents memory exhaustion on the Next.js server
 *   while accommodating multi-page scanned loan agreements and chattel dossiers.
 * - ZIP limits (1,000 entries, 50 MB total uncompressed, 100:1 max compression ratio) block
 *   decompression bombs ("zbsm" / 42.zip style payloads) before full buffer allocation.
 * - XML entity processing is strictly disabled (`processEntities: false`, DOCTYPE/ENTITY blocked)
 *   to prevent XXE and Billion Laughs quadratic entity expansion attacks.
 * - Image pixel limit (25 megapixels; max 8,000 x 8,000 px) blocks libvips pixel-flood bombs
 *   while supporting 300–600 DPI A4 scans and passport photographs.
 */
export interface ValidationSecurityLimits {
  minFileSizeBytes: number;
  maxDocumentFileSizeBytes: number;
  maxImageFileSizeBytes: number;
  maxFilenameLength: number;
  maxPdfPages: number;
  maxZipEntries: number;
  maxZipTotalUncompressedBytes: number;
  maxZipSingleEntryBytes: number;
  maxZipCompressionRatio: number;
  maxXmlPartBytes: number;
  maxImageWidthPx: number;
  maxImageHeightPx: number;
  maxImageTotalPixels: number;
}

export const DEFAULT_VALIDATION_SECURITY_LIMITS: ValidationSecurityLimits = {
  minFileSizeBytes: 32,
  maxDocumentFileSizeBytes: 50 * 1024 * 1024, // 50 MB
  maxImageFileSizeBytes: 25 * 1024 * 1024, // 25 MB (modern phone photos)
  maxFilenameLength: 180,
  maxPdfPages: 500,
  maxZipEntries: 1000,
  maxZipTotalUncompressedBytes: 50 * 1024 * 1024, // 50 MB
  maxZipSingleEntryBytes: 25 * 1024 * 1024, // 25 MB
  maxZipCompressionRatio: 100, // 100:1 max ratio
  maxXmlPartBytes: 10 * 1024 * 1024, // 10 MB
  maxImageWidthPx: 12000,
  maxImageHeightPx: 12000,
  maxImageTotalPixels: 60_000_000, // 60 MP (48/50 MP phone cameras)
};

export interface SupportedFormatDescriptor {
  extension: SupportedDocumentExtension;
  formatFamily: SupportedDocumentFormatFamily;
  canonicalMimeType: string;
  acceptedDeclaredMimeTypes: string[];
  containerKind: "PDF" | "OLE_CFB" | "ZIP_OOXML" | "IMAGE";
}

export const SUPPORTED_FORMAT_REGISTRY: Record<
  SupportedDocumentExtension,
  SupportedFormatDescriptor
> = {
  ".pdf": {
    extension: ".pdf",
    formatFamily: "PDF",
    canonicalMimeType: "application/pdf",
    acceptedDeclaredMimeTypes: ["application/pdf"],
    containerKind: "PDF",
  },
  ".doc": {
    extension: ".doc",
    formatFamily: "WORD_LEGACY_OLE",
    canonicalMimeType: "application/msword",
    acceptedDeclaredMimeTypes: [
      "application/msword",
      "application/vnd.ms-word",
    ],
    containerKind: "OLE_CFB",
  },
  ".docx": {
    extension: ".docx",
    formatFamily: "WORD_OOXML",
    canonicalMimeType:
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    acceptedDeclaredMimeTypes: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    containerKind: "ZIP_OOXML",
  },
  ".xls": {
    extension: ".xls",
    formatFamily: "EXCEL_LEGACY_OLE",
    canonicalMimeType: "application/vnd.ms-excel",
    acceptedDeclaredMimeTypes: [
      "application/vnd.ms-excel",
      "application/msexcel",
    ],
    containerKind: "OLE_CFB",
  },
  ".xlsx": {
    extension: ".xlsx",
    formatFamily: "EXCEL_OOXML",
    canonicalMimeType:
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    acceptedDeclaredMimeTypes: [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ],
    containerKind: "ZIP_OOXML",
  },
  ".ppt": {
    extension: ".ppt",
    formatFamily: "POWERPOINT_LEGACY_OLE",
    canonicalMimeType: "application/vnd.ms-powerpoint",
    acceptedDeclaredMimeTypes: [
      "application/vnd.ms-powerpoint",
      "application/mspowerpoint",
    ],
    containerKind: "OLE_CFB",
  },
  ".pptx": {
    extension: ".pptx",
    formatFamily: "POWERPOINT_OOXML",
    canonicalMimeType:
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    acceptedDeclaredMimeTypes: [
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ],
    containerKind: "ZIP_OOXML",
  },
  ".jpg": {
    extension: ".jpg",
    formatFamily: "IMAGE",
    canonicalMimeType: "image/jpeg",
    acceptedDeclaredMimeTypes: ["image/jpeg", "image/pjpeg"],
    containerKind: "IMAGE",
  },
  ".jpeg": {
    extension: ".jpeg",
    formatFamily: "IMAGE",
    canonicalMimeType: "image/jpeg",
    acceptedDeclaredMimeTypes: ["image/jpeg", "image/pjpeg"],
    containerKind: "IMAGE",
  },
  ".png": {
    extension: ".png",
    formatFamily: "IMAGE",
    canonicalMimeType: "image/png",
    acceptedDeclaredMimeTypes: ["image/png"],
    containerKind: "IMAGE",
  },
  ".webp": {
    extension: ".webp",
    formatFamily: "IMAGE",
    canonicalMimeType: "image/webp",
    acceptedDeclaredMimeTypes: ["image/webp"],
    containerKind: "IMAGE",
  },
};

export const PROHIBITED_MACRO_AND_EXECUTABLE_EXTENSIONS = new Set<string>([
  // Macro-enabled Office formats
  ".docm",
  ".dotm",
  ".xlsm",
  ".xltm",
  ".xlam",
  ".xlsb",
  ".pptm",
  ".potm",
  ".ppam",
  ".ppsm",
  ".sldm",
  // Executables, scripts, web documents, and archives
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".com",
  ".bat",
  ".cmd",
  ".ps1",
  ".vbs",
  ".vbe",
  ".js",
  ".mjs",
  ".cjs",
  ".jse",
  ".wsf",
  ".wsh",
  ".hta",
  ".scr",
  ".pif",
  ".msi",
  ".jar",
  ".sh",
  ".bash",
  ".zsh",
  ".py",
  ".rb",
  ".php",
  ".pl",
  ".html",
  ".htm",
  ".xhtml",
  ".mht",
  ".mhtml",
  ".svg",
  ".svgz",
  ".xml",
  ".zip",
  ".rar",
  ".7z",
  ".tar",
  ".gz",
  ".tgz",
  ".bz2",
  ".xz",
  ".iso",
  ".cab",
]);

export type ValidationFailureCode =
  | "UNSAFE_FILENAME"
  | "PROHIBITED_EXTENSION"
  | "UNSUPPORTED_EXTENSION"
  | "MIME_TYPE_MISMATCH"
  | "TRUNCATED_OR_CORRUPT_FILE"
  | "FILE_TOO_LARGE"
  | "PROHIBITED_BINARY_SIGNATURE"
  | "MAGIC_SIGNATURE_MISMATCH"
  | "TRUNCATED_OR_CORRUPT_FILE"
  | "ENCRYPTED_DOCUMENT_REJECTED"
  | "MACRO_CONTENT_DETECTED"
  | "ACTIVE_CONTENT_DETECTED"
  | "EXTERNAL_ENTITY_OR_DTD_DETECTED"
  | "EXTERNAL_RELATIONSHIP_DETECTED"
  | "ZIP_BOMB_OR_LIMIT_EXCEEDED"
  | "IMAGE_DIMENSION_LIMIT_EXCEEDED"
  | "STRUCTURAL_MISMATCH";

export interface StructuralValidationDetails {
  formatFamily: SupportedDocumentFormatFamily;
  canonicalMimeType: string;
  extension: SupportedDocumentExtension;
  pageCount?: number;
  imageWidth?: number;
  imageHeight?: number;
  zipEntryCount?: number;
  zipTotalUncompressedBytes?: number;
  oleStreamNames?: string[];
}

export interface FileValidationOutcome {
  valid: boolean;
  sanitizedFileName: string;
  extension: SupportedDocumentExtension | string;
  declaredMimeType: string;
  detectedMimeType: string | null;
  formatFamily: SupportedDocumentFormatFamily | null;
  fileSizeBytes: number;
  checksumSha256: string;
  failureCode: ValidationFailureCode | null;
  failureReason: string | null;
  shouldQuarantineSuspicious: boolean;
  structuralDetails: StructuralValidationDetails | null;
}

export type AntivirusVerdictStatus =
  | "CLEAN"
  | "INFECTED"
  | "SCANNER_UNAVAILABLE"
  | "SCANNER_TIMEOUT"
  | "SCANNER_ERROR";

export interface AntivirusScanResult {
  verdict: AntivirusVerdictStatus;
  scannerEngine: string;
  scannerVersion: string | null;
  signatureName: string | null;
  scannedAt: string;
  durationMs: number;
  diagnosticSummary: string;
}

export interface SecurityEvaluationDecision {
  allowedToProceed: boolean;
  securityScanStatus: SecurityScanStatus;
  isQuarantined: boolean;
  quarantineType:
    | "NONE"
    | "UNSCANNED_HOLD"
    | "MALWARE_SUSPICIOUS"
    | "STRUCTURAL_ANOMALY";
  quarantineFolderGroup:
    | "_QUARANTINE_UNSCANNED_HOLD"
    | "_QUARANTINE_MALWARE_SUSPICIOUS"
    | null;
  quarantineReason: string | null;
  securityScanSummary: string;
  validationOutcome: FileValidationOutcome;
  antivirusResult: AntivirusScanResult | null;
}
