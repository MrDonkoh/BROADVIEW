import {
  ClamAvInstreamAdapter,
  type AntivirusScannerAdapter,
} from "./antivirus-adapter.ts";
import { computeSha256HexFromBuffer } from "./checksum.ts";
import {
  sanitizeAndValidateFilename,
  verifyMimeAndBinarySignature,
} from "./file-identifier.ts";
import {
  DEFAULT_VALIDATION_SECURITY_LIMITS,
  type FileValidationOutcome,
  type SecurityEvaluationDecision,
  type ValidationSecurityLimits,
} from "./limits-and-types.ts";
import {
  validateImageStructure,
  validateLegacyOleStructure,
  validateOoxmlStructure,
  validatePdfStructure,
} from "./structural-validators.ts";

export interface ValidateDocumentBufferInput {
  fileName: string;
  declaredMimeType: string;
  buffer: Buffer;
  limits?: Partial<ValidationSecurityLimits>;
}

/**
 * Performs multi-layer server-side file identification, binary signature verification,
 * SHA-256 integrity hashing, and format-specific structural validation.
 *
 * Note: Structural validation verifies container syntax and rejects active/macro/encrypted
 * content, but never substitutes for antivirus clearance.
 */
export async function inspectAndValidateDocumentBuffer(
  input: ValidateDocumentBufferInput
): Promise<FileValidationOutcome> {
  const limits: ValidationSecurityLimits = {
    ...DEFAULT_VALIDATION_SECURITY_LIMITS,
    ...(input.limits || {}),
  };

  const buffer = Buffer.isBuffer(input.buffer)
    ? input.buffer
    : Buffer.from(input.buffer);
  const fileSizeBytes = buffer.byteLength;
  const checksumSha256 = computeSha256HexFromBuffer(buffer);

  // 1. Filename & extension validation
  const nameCheck = sanitizeAndValidateFilename(
    input.fileName,
    limits.maxFilenameLength
  );
  if (!nameCheck.valid || !nameCheck.descriptor) {
    return {
      valid: false,
      sanitizedFileName: nameCheck.sanitizedFileName,
      extension: nameCheck.extension,
      declaredMimeType: input.declaredMimeType,
      detectedMimeType: null,
      formatFamily: null,
      fileSizeBytes,
      checksumSha256,
      failureCode: nameCheck.failureCode,
      failureReason: nameCheck.failureReason,
      shouldQuarantineSuspicious: nameCheck.shouldQuarantineSuspicious,
      structuralDetails: null,
    };
  }

  const descriptor = nameCheck.descriptor;

  // 2. File size bounds enforcement
  if (fileSizeBytes < limits.minFileSizeBytes) {
    return {
      valid: false,
      sanitizedFileName: nameCheck.sanitizedFileName,
      extension: descriptor.extension,
      declaredMimeType: input.declaredMimeType,
      detectedMimeType: null,
      formatFamily: descriptor.formatFamily,
      fileSizeBytes,
      checksumSha256,
      failureCode: "TRUNCATED_OR_CORRUPT_FILE",
      failureReason: `File size (${fileSizeBytes} bytes) is smaller than the minimum valid document size (${limits.minFileSizeBytes} bytes).`,
      shouldQuarantineSuspicious: false,
      structuralDetails: null,
    };
  }

  const maxAllowedBytes =
    descriptor.containerKind === "IMAGE"
      ? Math.min(limits.maxImageFileSizeBytes, limits.maxDocumentFileSizeBytes)
      : limits.maxDocumentFileSizeBytes;

  if (fileSizeBytes > maxAllowedBytes) {
    return {
      valid: false,
      sanitizedFileName: nameCheck.sanitizedFileName,
      extension: descriptor.extension,
      declaredMimeType: input.declaredMimeType,
      detectedMimeType: null,
      formatFamily: descriptor.formatFamily,
      fileSizeBytes,
      checksumSha256,
      failureCode: "FILE_TOO_LARGE",
      failureReason: `File size (${fileSizeBytes} bytes) exceeds maximum allowed size (${maxAllowedBytes} bytes) for '${descriptor.extension}'.`,
      shouldQuarantineSuspicious: false,
      structuralDetails: null,
    };
  }

  // 3. Declared MIME type & binary magic-byte verification
  const sigCheck = await verifyMimeAndBinarySignature(
    buffer,
    descriptor,
    input.declaredMimeType
  );
  if (!sigCheck.valid) {
    return {
      valid: false,
      sanitizedFileName: nameCheck.sanitizedFileName,
      extension: descriptor.extension,
      declaredMimeType: input.declaredMimeType,
      detectedMimeType: sigCheck.detectedMimeType,
      formatFamily: descriptor.formatFamily,
      fileSizeBytes,
      checksumSha256,
      failureCode: sigCheck.failureCode,
      failureReason: sigCheck.failureReason,
      shouldQuarantineSuspicious: sigCheck.shouldQuarantineSuspicious,
      structuralDetails: null,
    };
  }

  // 4. Deep format-specific structural validation
  let structResult;
  switch (descriptor.containerKind) {
    case "PDF":
      structResult = await validatePdfStructure(buffer, descriptor, limits);
      break;
    case "OLE_CFB":
      structResult = validateLegacyOleStructure(buffer, descriptor);
      break;
    case "ZIP_OOXML":
      structResult = validateOoxmlStructure(buffer, descriptor, limits);
      break;
    case "IMAGE":
      structResult = await validateImageStructure(buffer, descriptor, limits);
      break;
  }

  if (!structResult.valid) {
    return {
      valid: false,
      sanitizedFileName: nameCheck.sanitizedFileName,
      extension: descriptor.extension,
      declaredMimeType: input.declaredMimeType,
      detectedMimeType: sigCheck.detectedMimeType,
      formatFamily: descriptor.formatFamily,
      fileSizeBytes,
      checksumSha256,
      failureCode: structResult.failureCode,
      failureReason: structResult.failureReason,
      shouldQuarantineSuspicious: structResult.shouldQuarantineSuspicious,
      structuralDetails: null,
    };
  }

  return {
    valid: true,
    sanitizedFileName: nameCheck.sanitizedFileName,
    extension: descriptor.extension,
    declaredMimeType: input.declaredMimeType,
    detectedMimeType: descriptor.canonicalMimeType,
    formatFamily: descriptor.formatFamily,
    fileSizeBytes,
    checksumSha256,
    failureCode: null,
    failureReason: null,
    shouldQuarantineSuspicious: false,
    structuralDetails: structResult.details,
  };
}

export interface EvaluateDocumentSecurityInput extends ValidateDocumentBufferInput {
  environmentPolicy:
    | "DEV_ALLOW_STRUCTURAL_PASS"
    | "PROD_QUARANTINE_UNTIL_CLEAN";
  scannerAdapter?: AntivirusScannerAdapter;
  scanTimeoutMs?: number;
}

/**
 * Executes the complete Phase 2B Document Security & Quarantine Decision Engine:
 * 1. Runs `inspectAndValidateDocumentBuffer` (extension, MIME, magic signature, structural parser, SHA-256).
 * 2. If structural inspection detects suspicious/active/macro/encrypted/bomb anomalies, classifies for
 *    `_QUARANTINE_MALWARE_SUSPICIOUS`.
 * 3. If structural inspection passes, streams the payload to the `AntivirusScannerAdapter` (ClamAV INSTREAM).
 * 4. Enforces the hybrid Development/Test (`DEV_ALLOW_STRUCTURAL_PASS`) vs Production (`PROD_QUARANTINE_UNTIL_CLEAN`)
 *    policy without ever representing structural validation or scanner unavailability as `CLEAN`.
 */
export async function evaluateDocumentSecurityAndQuarantine(
  input: EvaluateDocumentSecurityInput
): Promise<SecurityEvaluationDecision> {
  const validationOutcome = await inspectAndValidateDocumentBuffer(input);

  // If structural validation failed, never invoke AV as a bypass; classify rejection/quarantine
  if (!validationOutcome.valid) {
    if (validationOutcome.shouldQuarantineSuspicious) {
      return {
        allowedToProceed: false,
        securityScanStatus: "QUARANTINED_SUSPICIOUS",
        isQuarantined: true,
        quarantineType:
          validationOutcome.failureCode === "MACRO_CONTENT_DETECTED" ||
          validationOutcome.failureCode === "ACTIVE_CONTENT_DETECTED" ||
          validationOutcome.failureCode === "PROHIBITED_BINARY_SIGNATURE" ||
          validationOutcome.failureCode === "PROHIBITED_EXTENSION"
            ? "MALWARE_SUSPICIOUS"
            : "STRUCTURAL_ANOMALY",
        quarantineFolderGroup: "_QUARANTINE_MALWARE_SUSPICIOUS",
        quarantineReason:
          validationOutcome.failureReason ||
          "Rejected and quarantined due to structural security anomaly.",
        securityScanSummary: `Structural security failure (${validationOutcome.failureCode}): ${validationOutcome.failureReason}`,
        validationOutcome,
        antivirusResult: null,
      };
    }

    return {
      allowedToProceed: false,
      securityScanStatus: "UNSCANNED_PENDING",
      isQuarantined: false,
      quarantineType: "NONE",
      quarantineFolderGroup: null,
      quarantineReason: validationOutcome.failureReason,
      securityScanSummary: `Validation rejected (${validationOutcome.failureCode}): ${validationOutcome.failureReason}`,
      validationOutcome,
      antivirusResult: null,
    };
  }

  // Structural validation passed -> run Antivirus Scanner Adapter
  const scanner = input.scannerAdapter || new ClamAvInstreamAdapter();
  const avResult = await scanner.scanBuffer(input.buffer, {
    timeoutMs: input.scanTimeoutMs,
  });

  if (avResult.verdict === "CLEAN") {
    return {
      allowedToProceed: true,
      securityScanStatus: "CLEAN",
      isQuarantined: false,
      quarantineType: "NONE",
      quarantineFolderGroup: null,
      quarantineReason: null,
      securityScanSummary: `Passed structural validation and verified CLEAN by ${avResult.scannerEngine}${
        avResult.scannerVersion ? ` (${avResult.scannerVersion})` : ""
      }.`,
      validationOutcome,
      antivirusResult: avResult,
    };
  }

  if (avResult.verdict === "INFECTED") {
    const reason = `Antivirus scanner (${avResult.scannerEngine}) detected threat signature '${
      avResult.signatureName || "SUSPICIOUS_PAYLOAD"
    }'.`;
    return {
      allowedToProceed: false,
      securityScanStatus: "QUARANTINED_SUSPICIOUS",
      isQuarantined: true,
      quarantineType: "MALWARE_SUSPICIOUS",
      quarantineFolderGroup: "_QUARANTINE_MALWARE_SUSPICIOUS",
      quarantineReason: reason,
      securityScanSummary: reason,
      validationOutcome,
      antivirusResult: avResult,
    };
  }

  // Scanner timeout or scanner error -> ALWAYS quarantine in both Dev and Prod
  if (
    avResult.verdict === "SCANNER_TIMEOUT" ||
    avResult.verdict === "SCANNER_ERROR"
  ) {
    const reason = `Antivirus scan did not complete (${avResult.verdict}): ${avResult.diagnosticSummary} Document held in quarantine pending verified scan.`;
    return {
      allowedToProceed: false,
      securityScanStatus: "QUARANTINED_UNSCANNED",
      isQuarantined: true,
      quarantineType: "UNSCANNED_HOLD",
      quarantineFolderGroup: "_QUARANTINE_UNSCANNED_HOLD",
      quarantineReason: reason,
      securityScanSummary: reason,
      validationOutcome,
      antivirusResult: avResult,
    };
  }

  // Verdict is SCANNER_UNAVAILABLE
  if (input.environmentPolicy === "PROD_QUARANTINE_UNTIL_CLEAN") {
    const reason =
      "Production policy enforced: Antivirus scanner is unavailable; document held in _QUARANTINE_UNSCANNED_HOLD until scanned and verified CLEAN.";
    return {
      allowedToProceed: false,
      securityScanStatus: "QUARANTINED_UNSCANNED",
      isQuarantined: true,
      quarantineType: "UNSCANNED_HOLD",
      quarantineFolderGroup: "_QUARANTINE_UNSCANNED_HOLD",
      quarantineReason: reason,
      securityScanSummary: reason,
      validationOutcome,
      antivirusResult: avResult,
    };
  }

  // Development & automated testing only (DEV_ALLOW_STRUCTURAL_PASS when scanner is unavailable)
  return {
    allowedToProceed: true,
    securityScanStatus: "UNSCANNED_STRUCTURAL_PASS",
    isQuarantined: false,
    quarantineType: "NONE",
    quarantineFolderGroup: null,
    quarantineReason: null,
    securityScanSummary:
      "Development/test synthetic file passed structural validation; external antivirus scanner unavailable (UNSCANNED_STRUCTURAL_PASS — not antivirus clearance).",
    validationOutcome,
    antivirusResult: avResult,
  };
}

/**
 * Storage-Agnostic Intake Contract for Phase 2C Connection
 *
 * Documenting the decoupled boundary between Phase 2B (Security Engine) and Phase 2C (Storage Provider):
 * - Phase 2B produces a `SecurityEvaluationDecision` containing `checksumSha256`, `sanitizedFileName`,
 *   `canonicalMimeType`, `securityScanStatus`, and the target folder group (either an operational
 *   `VaultFolderGroup` `01..05` or a quarantine folder `_QUARANTINE_UNSCANNED_HOLD` / `_QUARANTINE_MALWARE_SUSPICIOUS`).
 * - Phase 2B never imports Google Drive SDKs or writes directly to cloud storage.
 * - During binary upload intake, `uploadStatus` remains `'UPLOADING'` (or `'INTENT_CREATED'`) and only
 *   transitions to `'COMPLETED'` after the Phase 2C storage provider confirms durable binary storage
 *   and matching `checksumSha256`.
 */
export interface StorageProviderIntakeDescriptor {
  documentId: string;
  documentCode: string;
  officeCode: string;
  sanitizedFileName: string;
  canonicalMimeType: string;
  fileSizeBytes: number;
  checksumSha256: string;
  targetFolderGroup: string;
  securityDecision: SecurityEvaluationDecision;
}
