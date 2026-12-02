import { describe, it, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  authenticateCorporateUser,
  changeUserPassword,
  checkDocumentPreviewAndDownloadGate,
  confirmDocumentBinaryStorageCommitted,
  createOrUpdateOfficeByAdmin,
  createStaffAccountByAdmin,
  deleteOrResetSystemSettingByAdmin,
  getScopedOperationalSnapshot,
  loadDatabaseState,
  manageDocumentRetentionHold,
  manageQuarantinedDocumentByAdmin,
  mutateDocumentByAuthorizerOrAdmin,
  resetDatabaseToInitialSeed,
  resetStaffPasswordByAdmin,
  saveDatabaseState,
  toSessionUser,
  updateCategoryRetentionPolicyByAdmin,
  updateStaffAccountByAdmin,
  updateStorageVaultConfigByAdmin,
  uploadDocumentRecord,
} from "../src/lib/server/db.ts";
import {
  buildCorruptPngBuffer,
  buildDisguisedHtmlScriptBuffer,
  buildDocxWithEmbeddedVbaProjectBuffer,
  buildDocxWithExternalTemplateInjectionBuffer,
  buildDocxWithXxeEntityBuffer,
  buildEncryptedLegacyXlsBuffer,
  buildEncryptedOoxmlOleWrapperBuffer,
  buildEncryptedPdfBuffer,
  buildExcessiveDimensionPngBuffer,
  buildFakeExecutableBuffer,
  buildHighRatioZipBombDocxBuffer,
  buildLegacyDocWithVbaMacrosBuffer,
  buildPdfWithEmbeddedJavaScriptBuffer,
  buildTruncatedPdfBuffer,
  buildValidSyntheticDocBuffer,
  buildValidSyntheticDocxBuffer,
  buildValidSyntheticImageBuffer,
  buildValidSyntheticPdfBuffer,
  buildValidSyntheticPptBuffer,
  buildValidSyntheticPptxBuffer,
  buildValidSyntheticXlsBuffer,
  buildValidSyntheticXlsxBuffer,
  ClamAvInstreamAdapter,
  computeSha256HexFromBuffer,
  evaluateDocumentSecurityAndQuarantine,
  inspectAndValidateDocumentBuffer,
  sanitizeAndValidateFilename,
  startLocalClamAvInstreamTestServer,
  verifySha256Digest,
} from "../src/lib/server/document-security/index.ts";
import {
  canAccessOfficeRecord,
  canUploadOfficeDocuments,
  canViewStaffRoster,
  detectForbiddenClientDocumentFields,
  getVaultFolderGroupForCategory,
  hasCrossOfficeAccess,
  isPendingReviewStatus,
  isValidDocumentCategory,
  LEGACY_STAGE_ONE_DOCUMENT_CATEGORIES,
  normalizeAuthorizationStatus,
  ROLE_DEFINITIONS,
  STAGE_TWO_DOCUMENT_CATEGORIES,
  VALID_DOCUMENT_CATEGORIES,
  VALID_ROLE_IDS,
  usernameToInternalAuthEmail,
  validateDocumentStateConsistency,
} from "../src/lib/server/rbac.ts";
import {
  createSignedSessionToken,
  verifySignedSessionToken,
} from "../src/lib/server/crypto-auth.ts";
import manifest from "../src/app/manifest.ts";

describe("GRIMS Stage One Acceptance & Security Verification Suite", () => {
  beforeEach(() => {
    resetDatabaseToInitialSeed();
  });

  after(() => {
    resetDatabaseToInitialSeed();
  });

  it("Criterion 1 & 2: Login Gate & Middleware Redirect Protection for Unauthorized Users", () => {
    const middlewareCode = fs.readFileSync(
      path.join(process.cwd(), "src", "middleware.ts"),
      "utf8"
    );
    assert.ok(middlewareCode.includes('new URL("/login", req.url)'));
    assert.ok(middlewareCode.includes("hasSessionCookie"));

    const homePageCode = fs.readFileSync(
      path.join(process.cwd(), "src", "app", "page.tsx"),
      "utf8"
    );
    assert.ok(homePageCode.includes('redirect("/login")'));
  });

  it("Criterion 3 & 5: Corporate Username-to-Internal-Identity Mapping & Zero Plaintext Passwords in Firestore", () => {
    const mapped = usernameToInternalAuthEmail("Kwame.Mensah");
    assert.equal(mapped, "kwame.mensah@auth.grims.internal");

    const db = loadDatabaseState();
    assert.equal(db.systemSettings[0]?.publicRegistrationEnabled, false);
    assert.ok(db.users.length >= 15);

    for (const userDoc of db.users) {
      const serialized = JSON.stringify(userDoc);
      assert.equal(serialized.includes("GrimsAdmin#2026"), false);
      assert.equal(serialized.includes("scrypt$"), false);
      assert.equal("password" in userDoc, false);
    }
  });

  it("Criterion 4 & 5: Administrator Staff Creation, Temporary Password Issuance, and Mandatory First-Login Password Rotation", async () => {
    const db = loadDatabaseState();
    const sysAdmin = toSessionUser(
      db.users.find((u) => u.role === "SYSTEM_ADMIN")!
    );

    const createRes = await createStaffAccountByAdmin(sysAdmin, {
      username: "ama.mensah",
      fullName: "Ms. Ama Mensah",
      employeeId: "GRIMS-DOB-099",
      officeId: "DIST-B",
      position: "Field Credit Officer",
      role: "FIELD_OFFICER",
    });

    assert.equal(createRes.ok, true);
    if (!createRes.ok) return;

    assert.equal(createRes.user.mustChangePassword, true);
    assert.match(createRes.temporaryPassword, /^Grims/);

    const loginRes = await authenticateCorporateUser({
      username: "ama.mensah",
      password: createRes.temporaryPassword,
    });
    assert.equal(loginRes.ok, true);
    if (!loginRes.ok) return;
    assert.equal(loginRes.user.mustChangePassword, true);

    const rotateRes = await changeUserPassword({
      uid: loginRes.user.uid,
      currentPassword: createRes.temporaryPassword,
      newPassword: "NewStrong#2026",
    });
    assert.equal(rotateRes.ok, true);
    if (rotateRes.ok) {
      assert.equal(rotateRes.user.mustChangePassword, false);
    }
  });

  it("Criterion 5 & 9: Account Suspension Handling & Login Audit Logging", async () => {
    const badLogin = await authenticateCorporateUser({
      username: "sysadmin",
      password: "WrongPassword999",
    });
    assert.equal(badLogin.ok, false);
    if (!badLogin.ok) {
      assert.equal(badLogin.code, "INVALID_CREDENTIALS");
    }

    const suspendedLogin = await authenticateCorporateUser({
      username: "suspended.staff",
      password: "GrimsSusp#2026",
    });
    assert.equal(suspendedLogin.ok, false);
    if (!suspendedLogin.ok) {
      assert.equal(suspendedLogin.code, "ACCOUNT_SUSPENDED");
    }

    const validLogin = await authenticateCorporateUser({
      username: "sysadmin",
      password: "GrimsAdmin#2026",
    });
    assert.equal(validLogin.ok, true);
    if (validLogin.ok) {
      const token = createSignedSessionToken(validLogin.user, false);
      const verified = verifySignedSessionToken(token);
      assert.equal(verified?.uid, validLogin.user.uid);
    }

    const db = loadDatabaseState();
    const recentActions = db.auditLogs.slice(0, 3).map((l) => l.action);
    assert.ok(recentActions.includes("LOGIN_FAILED"));
    assert.ok(recentActions.includes("LOGIN_BLOCKED_SUSPENDED"));
    assert.ok(recentActions.includes("LOGIN_SUCCESS"));
  });

  it("Criterion 6: Anti-Escalation — Users Cannot Change Their Assigned Office or Elevate Permissions", async () => {
    const db = loadDatabaseState();
    const fieldOfficerA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );

    const createAttempt = await createStaffAccountByAdmin(fieldOfficerA, {
      username: "rogue.admin",
      fullName: "Rogue Admin",
      employeeId: "GRIMS-ROG-001",
      officeId: "REG-HQ",
      position: "Rogue",
      role: "SYSTEM_ADMIN",
    });
    assert.equal(createAttempt.ok, false);
    if (!createAttempt.ok) {
      assert.equal(createAttempt.status, 403);
    }

    const elevateAttempt = await updateStaffAccountByAdmin(
      fieldOfficerA,
      fieldOfficerA.uid,
      {
        role: "SYSTEM_ADMIN",
        officeId: "REG-HQ",
      }
    );
    assert.equal(elevateAttempt.ok, false);
    if (!elevateAttempt.ok) {
      assert.equal(elevateAttempt.status, 403);
    }

    const resetAttempt = await resetStaffPasswordByAdmin(
      fieldOfficerA,
      "usr-sysadmin-001"
    );
    assert.equal(resetAttempt.ok, false);
    if (!resetAttempt.ok) {
      assert.equal(resetAttempt.status, 403);
    }
  });

  it("Criterion 7: Strict District Office Isolation — District A Staff Cannot Read or Write District B Records", async () => {
    const db = loadDatabaseState();
    const distAdminA = toSessionUser(
      db.users.find((u) => u.username === "dist.admin.a")!
    );

    assert.equal(canAccessOfficeRecord(distAdminA, "DIST-A"), true);
    assert.equal(canAccessOfficeRecord(distAdminA, "DIST-B"), false);

    const snapshotA = getScopedOperationalSnapshot(distAdminA, null);
    assert.equal(snapshotA.scopeMode, "DISTRICT_ISOLATED");
    assert.equal(
      snapshotA.clients.every((c) => c.officeId === "DIST-A"),
      true
    );
    assert.equal(
      snapshotA.documents.every((d) => d.officeId === "DIST-A"),
      true
    );

    assert.throws(
      () => getScopedOperationalSnapshot(distAdminA, "DIST-B"),
      /FORBIDDEN_OFFICE_ACCESS/
    );

    const spoofUpload = await uploadDocumentRecord(distAdminA, {
      title: "Cross-Office Spoofed Upload",
      category: "KYC_DOSSIER",
      description: "Attempted upload to District B",
      fileName: "spoof.pdf",
      officeId: "DIST-B",
    });
    assert.equal(spoofUpload.ok, false);
    if (!spoofUpload.ok) {
      assert.equal(spoofUpload.status, 403);
    }
  });

  it("Criterion 8: Three Individually Identifiable Regional Authorizers Can Authorize Records Across All Offices; District Staff Cannot Edit/Delete Protected Docs", async () => {
    const db = loadDatabaseState();
    const authorizers = db.users.filter(
      (u) => u.role === "REGIONAL_AUTHORIZER" && u.isRegionalAuthorizer
    );
    assert.equal(authorizers.length, 3);
    assert.deepEqual(
      authorizers.map((a) => a.authorizerSlot).sort(),
      [1, 2, 3]
    );

    const authorizerOne = toSessionUser(
      authorizers.find((a) => a.authorizerSlot === 1)!
    );
    const authorizerTwo = toSessionUser(
      authorizers.find((a) => a.authorizerSlot === 2)!
    );
    const fieldOfficerA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );

    assert.equal(hasCrossOfficeAccess(authorizerOne), true);

    const uploadRes = await uploadDocumentRecord(fieldOfficerA, {
      title: "Makola Market Verification Pack",
      category: "KYC_DOSSIER",
      description: "Field verification dossier for District Office A",
      fileName: "DOA_Makola_KYC.pdf",
    });
    assert.equal(uploadRes.ok, true);
    if (!uploadRes.ok) return;

    const illegalApprove = await mutateDocumentByAuthorizerOrAdmin(
      fieldOfficerA,
      {
        documentId: uploadRes.document.id,
        decision: "APPROVE",
        remarks: "Self-approval attempt",
      }
    );
    assert.equal(illegalApprove.ok, false);
    if (!illegalApprove.ok) {
      assert.equal(illegalApprove.status, 403);
    }

    const approveRes = await mutateDocumentByAuthorizerOrAdmin(authorizerOne, {
      documentId: uploadRes.document.id,
      decision: "APPROVE",
      remarks: "Approved by Regional Authorizer Seat #1.",
    });
    assert.equal(approveRes.ok, true);
    if (approveRes.ok) {
      assert.equal(approveRes.document?.status, "APPROVED");
      assert.equal(approveRes.document?.authorizedBySlot, 1);
    }

    const softDelRes = await mutateDocumentByAuthorizerOrAdmin(authorizerTwo, {
      documentId: "doc-gar-003",
      decision: "SOFT_DELETE",
      remarks: "Superseded valuation; soft-deleted by Regional Authorizer #2.",
    });
    assert.equal(softDelRes.ok, true);
    if (softDelRes.ok) {
      assert.equal(softDelRes.document?.status, "SOFT_DELETED");
      assert.equal(softDelRes.authorization?.authorizerSlot, 2);
    }
  });

  it("Regression Suite: All 7 Roles (including DISTRICT_OFFICER & READ_ONLY_STAFF), Staff Roster Restrictions, and Complete Unauthorized-Access Audit Logging", async () => {
    assert.deepEqual(VALID_ROLE_IDS, [
      "SYSTEM_ADMIN",
      "REGIONAL_AUTHORIZER",
      "DISTRICT_ADMIN",
      "ACCOUNTS_OFFICER",
      "DISTRICT_OFFICER",
      "FIELD_OFFICER",
      "READ_ONLY_STAFF",
    ]);
    assert.equal(ROLE_DEFINITIONS.DISTRICT_OFFICER.permissions.canUploadDocuments, true);
    assert.equal(ROLE_DEFINITIONS.READ_ONLY_STAFF.permissions.canUploadDocuments, false);

    const db = loadDatabaseState();
    const sysAdmin = toSessionUser(db.users.find((u) => u.role === "SYSTEM_ADMIN")!);
    const auth1 = toSessionUser(db.users.find((u) => u.username === "authorizer.one")!);
    const distAdminA = toSessionUser(db.users.find((u) => u.username === "dist.admin.a")!);
    const accountsA = toSessionUser(db.users.find((u) => u.username === "accounts.a")!);
    const fieldA = toSessionUser(db.users.find((u) => u.username === "field.a")!);

    // Provision DISTRICT_OFFICER and READ_ONLY_STAFF
    const createDistOfficer = await createStaffAccountByAdmin(sysAdmin, {
      username: "dist.officer.a",
      fullName: "Mr. Kobby Mensah",
      employeeId: "GRIMS-DOA-010",
      officeId: "DIST-A",
      position: "District Operations Officer",
      role: "DISTRICT_OFFICER",
    });
    assert.equal(createDistOfficer.ok, true);
    if (!createDistOfficer.ok) return;

    const createReadOnly = await createStaffAccountByAdmin(sysAdmin, {
      username: "readonly.a",
      fullName: "Ms. Esi Boadu",
      employeeId: "GRIMS-DOA-011",
      officeId: "DIST-A",
      position: "District Read-Only Compliance Clerk",
      role: "READ_ONLY_STAFF",
    });
    assert.equal(createReadOnly.ok, true);
    if (!createReadOnly.ok) return;

    const distOfficerUser = toSessionUser(createDistOfficer.user);
    const readOnlyUser = toSessionUser(createReadOnly.user);

    // Verify staff roster visibility across all 7 roles
    assert.equal(canViewStaffRoster(sysAdmin), true);
    assert.equal(canViewStaffRoster(auth1), true);
    assert.equal(canViewStaffRoster(distAdminA), true);
    assert.equal(canViewStaffRoster(accountsA), false);
    assert.equal(canViewStaffRoster(distOfficerUser), false);
    assert.equal(canViewStaffRoster(fieldA), false);
    assert.equal(canViewStaffRoster(readOnlyUser), false);

    // Snapshot for non-admin district roles only returns their own profile in `users`
    const roSnap = getScopedOperationalSnapshot(readOnlyUser, null);
    assert.equal(roSnap.users.length, 1);
    assert.equal(roSnap.users[0]?.uid, readOnlyUser.uid);

    // DISTRICT_OFFICER can upload to DIST-A, but NOT DIST-B
    assert.equal(canUploadOfficeDocuments(distOfficerUser), true);
    const doValidUpload = await uploadDocumentRecord(distOfficerUser, {
      title: "District Officer Valid Upload",
      category: "KYC_DOSSIER",
      description: "Uploaded by District Officer",
      fileName: "do_valid.pdf",
      officeId: "DIST-A",
    });
    assert.equal(doValidUpload.ok, true);

    // READ_ONLY_STAFF cannot upload documents even to their own office (403 + Audit Log)
    assert.equal(canUploadOfficeDocuments(readOnlyUser), false);
    const logsBeforeRoUpload = loadDatabaseState().auditLogs.length;
    const roUploadAttempt = await uploadDocumentRecord(readOnlyUser, {
      title: "Read-Only Upload Attempt",
      category: "KYC_DOSSIER",
      description: "Should be blocked",
      fileName: "ro_blocked.pdf",
      officeId: "DIST-A",
    });
    assert.equal(roUploadAttempt.ok, false);
    if (!roUploadAttempt.ok) {
      assert.equal(roUploadAttempt.status, 403);
    }
    assert.equal(loadDatabaseState().auditLogs.length, logsBeforeRoUpload + 1);
    assert.equal(loadDatabaseState().auditLogs[0]?.action, "UNAUTHORIZED_ACCESS_ATTEMPT");

    // Unauthorized RESET_PASSWORD logs exactly 1 UNAUTHORIZED_ACCESS_ATTEMPT
    const logsBeforeReset = loadDatabaseState().auditLogs.length;
    const resetRes = await resetStaffPasswordByAdmin(distOfficerUser, sysAdmin.uid);
    assert.equal(resetRes.ok, false);
    if (!resetRes.ok) assert.equal(resetRes.status, 403);
    assert.equal(loadDatabaseState().auditLogs.length, logsBeforeReset + 1);
    assert.equal(loadDatabaseState().auditLogs[0]?.action, "UNAUTHORIZED_ACCESS_ATTEMPT");

    // Unauthorized Office Creation logs exactly 1 UNAUTHORIZED_ACCESS_ATTEMPT
    const logsBeforeOffice = loadDatabaseState().auditLogs.length;
    const officeRes = await createOrUpdateOfficeByAdmin(distOfficerUser, {
      officeName: "Rogue Office",
      officeCode: "GAR-ROG",
      location: "Accra",
    });
    assert.equal(officeRes.ok, false);
    if (!officeRes.ok) assert.equal(officeRes.status, 403);
    assert.equal(loadDatabaseState().auditLogs.length, logsBeforeOffice + 1);
    assert.equal(loadDatabaseState().auditLogs[0]?.action, "UNAUTHORIZED_ACCESS_ATTEMPT");

    // Unauthorized HARD_DELETE by Regional Authorizer logs exactly 1 UNAUTHORIZED_ACCESS_ATTEMPT
    const logsBeforeHardDel = loadDatabaseState().auditLogs.length;
    const hardDelRes = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: "doc-gar-001",
      decision: "HARD_DELETE",
      remarks: "Authorizer attempting hard delete",
    });
    assert.equal(hardDelRes.ok, false);
    if (!hardDelRes.ok) assert.equal(hardDelRes.status, 403);
    assert.equal(loadDatabaseState().auditLogs.length, logsBeforeHardDel + 1);
    assert.equal(loadDatabaseState().auditLogs[0]?.action, "UNAUTHORIZED_ACCESS_ATTEMPT");
  });

  it("Criterion 10, 11 & 12: Verifies Organisational Hierarchy, PWA Foundation, All 18 Firestore Collections, and Firestore Security Rules Red-Team Checks", async () => {
    const db = loadDatabaseState();
    const expectedCollections = [
      "offices",
      "users",
      "roles",
      "clients",
      "groups",
      "loans",
      "loanProducts",
      "documents",
      "authorizations",
      "repaymentSchedules",
      "collections",
      "receipts",
      "fieldVisits",
      "announcements",
      "notifications",
      "auditLogs",
      "officeSequences",
      "systemSettings",
    ];
    for (const col of expectedCollections) {
      assert.equal(col in db, true, `Missing collection: ${col}`);
    }

    const pwaManifest = manifest();
    assert.equal(pwaManifest.short_name, "GRIMS");
    assert.equal(pwaManifest.display, "standalone");

    const rules = fs.readFileSync(
      path.join(process.cwd(), "firestore.rules"),
      "utf8"
    );
    for (const roleId of VALID_ROLE_IDS) {
      assert.ok(
        rules.includes(`'${roleId}'`),
        `firestore.rules missing role ${roleId}`
      );
    }
    assert.ok(rules.includes("function isDistrictOfficer()"));
    assert.ok(rules.includes("function isReadOnlyStaff()"));
    assert.match(
      rules,
      /match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/
    );
  });

  it("Stage Two — Phase 2A: Document Vault Schema, 13 New + 5 Legacy Categories, PENDING_REVIEW Backward Compatibility, Separate Lifecycle/Scan/Quarantine/SoftDelete/Version Fields, Configurable Retention Policy, and Hold Gate", async () => {
    // 1. Verify all 13 Stage Two categories + 5 legacy categories
    assert.equal(STAGE_TWO_DOCUMENT_CATEGORIES.length, 13);
    assert.equal(LEGACY_STAGE_ONE_DOCUMENT_CATEGORIES.length, 6);
    assert.equal(VALID_DOCUMENT_CATEGORIES.length, 18);
    for (const cat of VALID_DOCUMENT_CATEGORIES) {
      assert.equal(isValidDocumentCategory(cat), true);
      assert.ok(getVaultFolderGroupForCategory(cat).startsWith("0"));
    }

    // 2. Verify backward compatibility with existing seeded PENDING records
    const db = loadDatabaseState();
    const legacyPendingDoc = db.documents.find((d) => d.id === "doc-gar-002")!;
    assert.equal(legacyPendingDoc.status, "PENDING");
    assert.equal(isPendingReviewStatus(legacyPendingDoc.status), true);
    assert.equal(normalizeAuthorizationStatus(legacyPendingDoc.status), "PENDING_REVIEW");

    const sysAdmin = toSessionUser(db.users.find((u) => u.role === "SYSTEM_ADMIN")!);
    const auth1 = toSessionUser(db.users.find((u) => u.username === "authorizer.one")!);
    const fieldA = toSessionUser(db.users.find((u) => u.username === "field.a")!);

    // 3. New document uploads use canonical PENDING_REVIEW and populate separate lifecycle, scan, quarantine, soft-delete, versioning, and retention fields
    const newDocRes = await uploadDocumentRecord(fieldA, {
      title: "Tricycle Pragya Purchase Invoice — Kantamanto",
      category: "VEHICLE_TRICYCLE_MOTORBIKE_DOC",
      description: "Chattel ownership & DVLA registration pack",
      fileName: "DOA_Pragya_Invoice.pdf",
      clientReference: "GRIMS-CL-DOA-2026-0001",
      loanReference: "GRIMS-LN-DOA-2026-0001",
    });
    assert.equal(newDocRes.ok, true);
    if (!newDocRes.ok) return;

    const uploaded = newDocRes.document;
    assert.equal(uploaded.status, "PENDING_REVIEW");
    assert.equal(uploaded.uploadStatus, "COMPLETED");
    assert.equal(uploaded.securityScanStatus, "UNSCANNED_STRUCTURAL_PASS");
    assert.equal(uploaded.isQuarantined, false);
    assert.equal(uploaded.quarantineState?.isQuarantined, false);
    assert.equal(uploaded.softDeleteState?.isSoftDeleted, false);
    assert.equal(uploaded.versionNumber, 1);
    assert.equal(uploaded.previousVersionId, null);
    assert.deepEqual(uploaded.previousVersions, []);
    assert.equal(uploaded.categoryGroup, "04_ASSET_AND_CHATTEL_FINANCING");
    assert.ok(uploaded.appliedRetentionPolicy);
    assert.equal(uploaded.appliedRetentionPolicy?.category, "VEHICLE_TRICYCLE_MOTORBIKE_DOC");
    assert.equal(uploaded.appliedRetentionPolicy?.isProvisionalPolicy, true);

    // 4. Configurable retention policy update applies to future documents without rewriting existing document snapshots
    const oldRetentionDays = uploaded.appliedRetentionPolicy?.retentionDurationDays;
    const updatePolicyRes = await updateCategoryRetentionPolicyByAdmin(sysAdmin, {
      category: "VEHICLE_TRICYCLE_MOTORBIKE_DOC",
      retentionDurationDays: 3650,
      retentionStartTrigger: "LOAN_CLOSURE_DATE",
      isProvisionalPolicy: false,
      policyBasisNotes: "Updated by compliance committee for 10-year chattel title retention.",
    });
    assert.equal(updatePolicyRes.ok, true);

    const existingAfterUpdate = loadDatabaseState().documents.find((d) => d.id === uploaded.id)!;
    assert.equal(existingAfterUpdate.appliedRetentionPolicy?.retentionDurationDays, oldRetentionDays);

    // 5. Soft deletion uses 06_SOFT_DELETED_ARCHIVE (separate from malware quarantine) and supports RESTORE
    const softDel = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: uploaded.id,
      decision: "SOFT_DELETE",
      remarks: "Soft-deleting into 06_SOFT_DELETED_ARCHIVE for test.",
    });
    assert.equal(softDel.ok, true);
    if (softDel.ok) {
      assert.equal(softDel.document?.status, "SOFT_DELETED");
      assert.equal(softDel.document?.softDeleteState?.isSoftDeleted, true);
      assert.ok(
        softDel.document?.softDeleteState?.archiveStoragePath?.includes(
          "06_SOFT_DELETED_ARCHIVE"
        )
      );
      assert.equal(softDel.document?.isQuarantined, false);
    }

    const restoreRes = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: uploaded.id,
      decision: "RESTORE",
      remarks: "Restored to active vault.",
    });
    assert.equal(restoreRes.ok, true);
    if (restoreRes.ok) {
      assert.equal(restoreRes.document?.status, "PENDING_REVIEW");
      assert.equal(restoreRes.document?.softDeleteState?.isSoftDeleted, false);
    }

    // 6. Quarantined documents cannot be approved by a Regional Authorizer
    const stateForQuarantine = loadDatabaseState();
    const docToQuarantine = stateForQuarantine.documents.find((d) => d.id === uploaded.id)!;
    docToQuarantine.isQuarantined = true;
    docToQuarantine.securityScanStatus = "QUARANTINED_SUSPICIOUS";
    docToQuarantine.quarantineState = {
      isQuarantined: true,
      quarantineType: "MALWARE_SUSPICIOUS",
      quarantinedAt: new Date().toISOString(),
      quarantineReason: "Synthetic suspicious payload test",
      quarantineStoragePath: "GRIMS_INSTITUTIONAL_VAULT/_QUARANTINE_MALWARE_SUSPICIOUS/test.pdf",
      releasedAt: null,
      releasedByAdminId: null,
      releaseScanReference: null,
    };
    saveDatabaseState(stateForQuarantine);

    const approveQuarantined = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: uploaded.id,
      decision: "APPROVE",
      remarks: "Attempting to approve quarantined document",
    });
    assert.equal(approveQuarantined.ok, false);
    if (!approveQuarantined.ok) {
      assert.equal(approveQuarantined.status, 409);
    }

    // Clear quarantine for retention/hold deletion test
    const stateClearQ = loadDatabaseState();
    const docCleared = stateClearQ.documents.find((d) => d.id === uploaded.id)!;
    docCleared.isQuarantined = false;
    docCleared.securityScanStatus = "UNSCANNED_STRUCTURAL_PASS";
    saveDatabaseState(stateClearQ);

    // 7. Permanent deletion (HARD_DELETE) is blocked while retention period or legal/audit hold is active
    const blockedByRetention = await mutateDocumentByAuthorizerOrAdmin(sysAdmin, {
      documentId: uploaded.id,
      decision: "HARD_DELETE",
      remarks: "Attempting hard delete while retention period is active",
    });
    assert.equal(blockedByRetention.ok, false);
    if (!blockedByRetention.ok) {
      assert.equal(blockedByRetention.status, 409);
    }

    // Expire retentionUntil, then place an active LEGAL_HOLD
    const stateExpireRet = loadDatabaseState();
    const docExpiredRet = stateExpireRet.documents.find((d) => d.id === uploaded.id)!;
    docExpiredRet.retentionUntil = "2020-01-01T00:00:00.000Z";
    if (docExpiredRet.appliedRetentionPolicy) {
      docExpiredRet.appliedRetentionPolicy.retentionUntil = "2020-01-01T00:00:00.000Z";
    }
    saveDatabaseState(stateExpireRet);

    const placeHoldRes = await manageDocumentRetentionHold(auth1, {
      documentId: uploaded.id,
      operation: "PLACE_HOLD",
      holdType: "LEGAL_HOLD",
      reason: "Active litigation discovery hold.",
    });
    assert.equal(placeHoldRes.ok, true);
    if (!placeHoldRes.ok) return;
    assert.equal(placeHoldRes.document.hasActiveHold, true);

    const blockedByHold = await mutateDocumentByAuthorizerOrAdmin(sysAdmin, {
      documentId: uploaded.id,
      decision: "HARD_DELETE",
      remarks: "Attempting hard delete while LEGAL_HOLD is active",
    });
    assert.equal(blockedByHold.ok, false);
    if (!blockedByHold.ok) {
      assert.equal(blockedByHold.status, 409);
    }

    // Release hold and verify HARD_DELETE succeeds once both hold and retention are cleared
    const activeHoldId = placeHoldRes.document.retentionHolds![0]!.holdId;
    const releaseHoldRes = await manageDocumentRetentionHold(auth1, {
      documentId: uploaded.id,
      operation: "RELEASE_HOLD",
      holdId: activeHoldId,
      reason: "Discovery concluded; hold released.",
    });
    assert.equal(releaseHoldRes.ok, true);
    if (releaseHoldRes.ok) {
      assert.equal(releaseHoldRes.document.hasActiveHold, false);
    }

    const validHardDelete = await mutateDocumentByAuthorizerOrAdmin(sysAdmin, {
      documentId: uploaded.id,
      decision: "HARD_DELETE",
      remarks: "Retention expired and legal hold released; executing hard delete.",
    });
    assert.equal(validHardDelete.ok, true);

    // 8. Verify Firestore rules enforce Phase 2A schema, categories, server-only document/authorization/auditLog writes, and STORAGE_VAULT_CONFIG isolation
    const rulesContent = fs.readFileSync(
      path.join(process.cwd(), "firestore.rules"),
      "utf8"
    );
    for (const cat of VALID_DOCUMENT_CATEGORIES) {
      assert.ok(
        rulesContent.includes(`'${cat}'`),
        `firestore.rules missing category ${cat}`
      );
    }
    assert.ok(rulesContent.includes("'PENDING_REVIEW'"));
    assert.match(
      rulesContent,
      /match \/documents\/\{documentId\}[\s\S]*?allow create: if false;[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/
    );
    assert.match(
      rulesContent,
      /match \/authorizations\/\{authId\}[\s\S]*?allow create, update, delete: if false;/
    );
    assert.match(
      rulesContent,
      /match \/auditLogs\/\{logId\}[\s\S]*?allow create: if false;[\s\S]*?allow update, delete: if false;/
    );
    assert.ok(
      rulesContent.includes(
        "allow read: if isSystemAdmin() || (isActiveUser() && settingId == 'GLOBAL_CONFIG');"
      )
    );

    // 9. Verify state consistency validator catches contradictory states and passes valid states
    const freshSeed = loadDatabaseState();
    for (const seededDoc of freshSeed.documents) {
      const check = validateDocumentStateConsistency(seededDoc);
      assert.equal(check.valid, true, `Seeded doc ${seededDoc.id} failed consistency: ${check.errors.join(", ")}`);
    }

    const baseDoc = { ...freshSeed.documents[0]! };
    // Contradiction A: uploadStatus UPLOADING + status APPROVED
    assert.equal(
      validateDocumentStateConsistency({
        ...baseDoc,
        uploadStatus: "UPLOADING",
        status: "APPROVED",
      }).valid,
      false
    );
    // Contradiction B: isQuarantined true + securityScanStatus CLEAN
    assert.equal(
      validateDocumentStateConsistency({
        ...baseDoc,
        status: "PENDING_REVIEW",
        isQuarantined: true,
        securityScanStatus: "CLEAN",
        quarantineState: {
          ...baseDoc.quarantineState!,
          isQuarantined: true,
          quarantineType: "MALWARE_SUSPICIOUS",
        },
      }).valid,
      false
    );
    // Contradiction C: status SOFT_DELETED but softDeleteState.isSoftDeleted = false
    assert.equal(
      validateDocumentStateConsistency({
        ...baseDoc,
        status: "SOFT_DELETED",
        softDeleteState: {
          ...baseDoc.softDeleteState!,
          isSoftDeleted: false,
        },
      }).valid,
      false
    );
    // Contradiction D: hasActiveHold = false while retentionHolds contains an active hold
    assert.equal(
      validateDocumentStateConsistency({
        ...baseDoc,
        hasActiveHold: false,
        retentionHolds: [
          {
            holdId: "hold-test",
            holdType: "LEGAL_HOLD",
            isActive: true,
            reason: "Test",
            placedByUserId: sysAdmin.uid,
            placedByStaffId: sysAdmin.employeeId,
            placedByName: sysAdmin.fullName,
            placedAt: new Date().toISOString(),
          },
        ],
      }).valid,
      false
    );

    // 10. Verify detectForbiddenClientDocumentFields blocks client injection of server-authoritative fields
    const spoofedFields = detectForbiddenClientDocumentFields({
      title: "Spoofed Document",
      category: "CLIENT_IDENTIFICATION",
      uploadStatus: "COMPLETED",
      securityScanStatus: "CLEAN",
      storageProvider: "GOOGLE_DRIVE",
      storageFileId: "12345",
      checksumSha256: "deadbeef",
      versionNumber: 3,
      isQuarantined: false,
      status: "APPROVED",
    });
    assert.deepEqual(spoofedFields, [
      "checksumSha256",
      "storageProvider",
      "storageFileId",
      "uploadStatus",
      "securityScanStatus",
      "isQuarantined",
      "versionNumber",
      "status",
    ]);

    // 11. Verify systemSettings Firestore rules block all client writes/deletions and server workflows audit & protect GLOBAL_CONFIG and STORAGE_VAULT_CONFIG
    assert.match(
      rulesContent,
      /match \/systemSettings\/\{settingId\}[\s\S]*?allow read: if isSystemAdmin\(\) \|\| \(isActiveUser\(\) && settingId == 'GLOBAL_CONFIG'\);[\s\S]*?allow create, update, delete: if false;/
    );

    const unauthStorageUpdate = await updateStorageVaultConfigByAdmin(auth1, {
      activeStorageProvider: "GOOGLE_DRIVE",
    });
    assert.equal(unauthStorageUpdate.ok, false);
    if (!unauthStorageUpdate.ok) {
      assert.equal(unauthStorageUpdate.status, 403);
    }

    const adminStorageUpdate = await updateStorageVaultConfigByAdmin(sysAdmin, {
      activeStorageProvider: "GOOGLE_DRIVE",
      unscannedFilePolicy: "PROD_QUARANTINE_UNTIL_CLEAN",
      maxMultipartPayloadBytes: 15_728_640,
    });
    assert.equal(adminStorageUpdate.ok, true);
    assert.equal(loadDatabaseState().auditLogs[0]?.action, "STORAGE_CONFIG_UPDATED");

    const blockedGlobalDelete = await deleteOrResetSystemSettingByAdmin(sysAdmin, {
      settingId: "GLOBAL_CONFIG",
      operation: "DELETE",
    });
    assert.equal(blockedGlobalDelete.ok, false);
    if (!blockedGlobalDelete.ok) {
      assert.equal(blockedGlobalDelete.status, 409);
    }

    const blockedStorageDelete = await deleteOrResetSystemSettingByAdmin(sysAdmin, {
      settingId: "STORAGE_VAULT_CONFIG",
      operation: "DELETE",
    });
    assert.equal(blockedStorageDelete.ok, false);
    if (!blockedStorageDelete.ok) {
      assert.equal(blockedStorageDelete.status, 409);
    }

    const recoveredStorage = await deleteOrResetSystemSettingByAdmin(sysAdmin, {
      settingId: "STORAGE_VAULT_CONFIG",
      operation: "RECOVER_DEFAULTS",
      justification: "Restoring baseline storage configuration after test.",
    });
    assert.equal(recoveredStorage.ok, true);
    assert.equal(loadDatabaseState().auditLogs[0]?.action, "SYSTEM_CONFIG_RECOVERED");
  });

  it("Criterion 11: Stage Two — Phase 2B File Validation, Structural Inspection, SHA-256 Integrity & ClamAV zINSTREAM Malware Protection", async () => {
    const db = loadDatabaseState();
    const sysAdmin = toSessionUser(
      db.users.find((u) => u.role === "SYSTEM_ADMIN")!
    );
    const auth1 = toSessionUser(
      db.users.find((u) => u.username === "authorizer.one")!
    );
    const fieldA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );
    const fieldB = toSessionUser(
      db.users.find((u) => u.username === "field.b")!
    );

    // 1. All 11 supported file formats pass structural & binary signature validation with deterministic SHA-256
    const validSamples: Array<{
      ext: string;
      fileName: string;
      mime: string;
      buffer: Buffer;
      expectedFamily: string;
    }> = [
      {
        ext: ".pdf",
        fileName: "client_id_card.pdf",
        mime: "application/pdf",
        buffer: await buildValidSyntheticPdfBuffer(),
        expectedFamily: "PDF",
      },
      {
        ext: ".doc",
        fileName: "loan_application_legacy.doc",
        mime: "application/msword",
        buffer: buildValidSyntheticDocBuffer(),
        expectedFamily: "WORD_LEGACY_OLE",
      },
      {
        ext: ".docx",
        fileName: "loan_agreement_modern.docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        buffer: buildValidSyntheticDocxBuffer(),
        expectedFamily: "WORD_OOXML",
      },
      {
        ext: ".xls",
        fileName: "repayment_schedule_legacy.xls",
        mime: "application/vnd.ms-excel",
        buffer: buildValidSyntheticXlsBuffer(),
        expectedFamily: "EXCEL_LEGACY_OLE",
      },
      {
        ext: ".xlsx",
        fileName: "repayment_schedule_modern.xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: buildValidSyntheticXlsxBuffer(),
        expectedFamily: "EXCEL_OOXML",
      },
      {
        ext: ".ppt",
        fileName: "committee_briefing_legacy.ppt",
        mime: "application/vnd.ms-powerpoint",
        buffer: buildValidSyntheticPptBuffer(),
        expectedFamily: "POWERPOINT_LEGACY_OLE",
      },
      {
        ext: ".pptx",
        fileName: "committee_briefing_modern.pptx",
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        buffer: buildValidSyntheticPptxBuffer(),
        expectedFamily: "POWERPOINT_OOXML",
      },
      {
        ext: ".jpg",
        fileName: "passport_photo.jpg",
        mime: "image/jpeg",
        buffer: await buildValidSyntheticImageBuffer("jpeg", 160, 120),
        expectedFamily: "IMAGE",
      },
      {
        ext: ".jpeg",
        fileName: "guarantor_photo.jpeg",
        mime: "image/jpeg",
        buffer: await buildValidSyntheticImageBuffer("jpeg", 140, 140),
        expectedFamily: "IMAGE",
      },
      {
        ext: ".png",
        fileName: "chattel_serial_plate.png",
        mime: "image/png",
        buffer: await buildValidSyntheticImageBuffer("png", 180, 120),
        expectedFamily: "IMAGE",
      },
      {
        ext: ".webp",
        fileName: "field_visit_capture.webp",
        mime: "image/webp",
        buffer: await buildValidSyntheticImageBuffer("webp", 180, 120),
        expectedFamily: "IMAGE",
      },
    ];

    for (const sample of validSamples) {
      const outcome = await inspectAndValidateDocumentBuffer({
        fileName: sample.fileName,
        declaredMimeType: sample.mime,
        buffer: sample.buffer,
      });
      assert.equal(
        outcome.valid,
        true,
        `Expected ${sample.fileName} (${sample.ext}) to pass validation, got failure: ${outcome.failureCode} - ${outcome.failureReason}`
      );
      assert.equal(outcome.extension, sample.ext);
      assert.equal(outcome.formatFamily, sample.expectedFamily);
      assert.equal(outcome.checksumSha256.length, 64);
      assert.equal(
        verifySha256Digest(
          outcome.checksumSha256,
          computeSha256HexFromBuffer(sample.buffer)
        ),
        true
      );
    }

    // 2. Reject prohibited extensions, double-extension spoofing, and path traversal
    assert.equal(sanitizeAndValidateFilename("macro_payload.docm").valid, false);
    assert.equal(sanitizeAndValidateFilename("macro_sheet.xlsm").valid, false);
    assert.equal(sanitizeAndValidateFilename("macro_deck.pptm").valid, false);
    assert.equal(
      sanitizeAndValidateFilename("disguised.docm.docx").failureCode,
      "PROHIBITED_EXTENSION"
    );
    assert.equal(
      sanitizeAndValidateFilename("../../etc/passwd.pdf").failureCode,
      "UNSAFE_FILENAME"
    );
    assert.equal(sanitizeAndValidateFilename("script.svg").valid, false);
    assert.equal(sanitizeAndValidateFilename("installer.exe").valid, false);

    // 3. Reject MIME/signature mismatches & disguised executables/scripts
    const peAsPdf = await inspectAndValidateDocumentBuffer({
      fileName: "client_id.pdf",
      declaredMimeType: "application/pdf",
      buffer: buildFakeExecutableBuffer(),
    });
    assert.equal(peAsPdf.valid, false);
    assert.equal(peAsPdf.failureCode, "PROHIBITED_BINARY_SIGNATURE");
    assert.equal(peAsPdf.shouldQuarantineSuspicious, true);

    const htmlAsJpg = await inspectAndValidateDocumentBuffer({
      fileName: "photo.jpg",
      declaredMimeType: "image/jpeg",
      buffer: buildDisguisedHtmlScriptBuffer(),
    });
    assert.equal(htmlAsJpg.valid, false);
    assert.equal(htmlAsJpg.failureCode, "PROHIBITED_BINARY_SIGNATURE");

    const xlsxAsDocx = await inspectAndValidateDocumentBuffer({
      fileName: "wrong_ooxml_type.docx",
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: buildValidSyntheticXlsxBuffer(),
    });
    assert.equal(xlsxAsDocx.valid, false);
    assert.equal(xlsxAsDocx.failureCode, "STRUCTURAL_MISMATCH");

    // 4. Reject truncated & corrupt files
    const truncPdf = await inspectAndValidateDocumentBuffer({
      fileName: "truncated.pdf",
      declaredMimeType: "application/pdf",
      buffer: buildTruncatedPdfBuffer(),
    });
    assert.equal(truncPdf.valid, false);
    assert.equal(truncPdf.failureCode, "TRUNCATED_OR_CORRUPT_FILE");

    const corruptPng = await inspectAndValidateDocumentBuffer({
      fileName: "corrupt.png",
      declaredMimeType: "image/png",
      buffer: buildCorruptPngBuffer(),
    });
    assert.equal(corruptPng.valid, false);
    assert.equal(corruptPng.failureCode, "TRUNCATED_OR_CORRUPT_FILE");

    // 5. Reject embedded macros & active content in PDF, legacy OLE, and OOXML
    const pdfJs = await inspectAndValidateDocumentBuffer({
      fileName: "active_js.pdf",
      declaredMimeType: "application/pdf",
      buffer: await buildPdfWithEmbeddedJavaScriptBuffer(),
    });
    assert.equal(pdfJs.valid, false);
    assert.equal(pdfJs.failureCode, "ACTIVE_CONTENT_DETECTED");
    assert.equal(pdfJs.shouldQuarantineSuspicious, true);

    const docVba = await inspectAndValidateDocumentBuffer({
      fileName: "legacy_macro.doc",
      declaredMimeType: "application/msword",
      buffer: buildLegacyDocWithVbaMacrosBuffer(),
    });
    assert.equal(docVba.valid, false);
    assert.equal(docVba.failureCode, "MACRO_CONTENT_DETECTED");
    assert.equal(docVba.shouldQuarantineSuspicious, true);

    const docxVba = await inspectAndValidateDocumentBuffer({
      fileName: "ooxml_macro.docx",
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: buildDocxWithEmbeddedVbaProjectBuffer(),
    });
    assert.equal(docxVba.valid, false);
    assert.equal(docxVba.failureCode, "MACRO_CONTENT_DETECTED");
    assert.equal(docxVba.shouldQuarantineSuspicious, true);

    // 6. Reject XXE entity expansion, external relationship injection, ZIP bombs, and excessive image dimensions
    const xxeDocx = await inspectAndValidateDocumentBuffer({
      fileName: "xxe_attack.docx",
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: buildDocxWithXxeEntityBuffer(),
    });
    assert.equal(xxeDocx.valid, false);
    assert.equal(xxeDocx.failureCode, "EXTERNAL_ENTITY_OR_DTD_DETECTED");

    const extRelDocx = await inspectAndValidateDocumentBuffer({
      fileName: "remote_template.docx",
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: buildDocxWithExternalTemplateInjectionBuffer(),
    });
    assert.equal(extRelDocx.valid, false);
    assert.equal(extRelDocx.failureCode, "EXTERNAL_RELATIONSHIP_DETECTED");

    const zipBombDocx = await inspectAndValidateDocumentBuffer({
      fileName: "zip_bomb.docx",
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: buildHighRatioZipBombDocxBuffer(),
    });
    assert.equal(zipBombDocx.valid, false);
    assert.equal(zipBombDocx.failureCode, "ZIP_BOMB_OR_LIMIT_EXCEEDED");

    const hugeImg = await inspectAndValidateDocumentBuffer({
      fileName: "oversized_dimensions.png",
      declaredMimeType: "image/png",
      buffer: await buildExcessiveDimensionPngBuffer(),
    });
    assert.equal(hugeImg.valid, false);
    assert.equal(hugeImg.failureCode, "IMAGE_DIMENSION_LIMIT_EXCEEDED");

    // 7. Reject encrypted / password-protected PDF, legacy OLE, and OOXML documents
    const encPdf = await inspectAndValidateDocumentBuffer({
      fileName: "encrypted.pdf",
      declaredMimeType: "application/pdf",
      buffer: await buildEncryptedPdfBuffer(),
    });
    assert.equal(encPdf.valid, false);
    assert.equal(encPdf.failureCode, "ENCRYPTED_DOCUMENT_REJECTED");

    const encXls = await inspectAndValidateDocumentBuffer({
      fileName: "encrypted.xls",
      declaredMimeType: "application/vnd.ms-excel",
      buffer: buildEncryptedLegacyXlsBuffer(),
    });
    assert.equal(encXls.valid, false);
    assert.equal(encXls.failureCode, "ENCRYPTED_DOCUMENT_REJECTED");

    const encDocx = await inspectAndValidateDocumentBuffer({
      fileName: "encrypted.docx",
      declaredMimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      buffer: buildEncryptedOoxmlOleWrapperBuffer(),
    });
    assert.equal(encDocx.valid, false);
    assert.equal(encDocx.failureCode, "ENCRYPTED_DOCUMENT_REJECTED");

    // 8. ClamAV zINSTREAM protocol integration over local ephemeral TCP server:
    //    Verify CLEAN, INFECTED, SCANNER_UNAVAILABLE, SCANNER_TIMEOUT, and SCANNER_ERROR
    const clamdServer = await startLocalClamAvInstreamTestServer("CLEAN");
    try {
      const liveAdapter = new ClamAvInstreamAdapter({
        enabled: true,
        host: clamdServer.host,
        port: clamdServer.port,
        timeoutMs: 1500,
      });
      const unavailableAdapter = new ClamAvInstreamAdapter({
        enabled: true,
        host: "127.0.0.1",
        port: 1, // Unreachable port
        timeoutMs: 300,
      });
      const validPdfBuf = await buildValidSyntheticPdfBuffer();

      // 8a. CLEAN verdict
      clamdServer.setMode("CLEAN");
      const cleanDecision = await evaluateDocumentSecurityAndQuarantine({
        fileName: "clean_dossier.pdf",
        declaredMimeType: "application/pdf",
        buffer: validPdfBuf,
        environmentPolicy: "PROD_QUARANTINE_UNTIL_CLEAN",
        scannerAdapter: liveAdapter,
      });
      assert.equal(cleanDecision.allowedToProceed, true);
      assert.equal(cleanDecision.securityScanStatus, "CLEAN");
      assert.equal(cleanDecision.isQuarantined, false);

      // 8b. INFECTED verdict
      clamdServer.setMode("INFECTED");
      const infectedDecision = await evaluateDocumentSecurityAndQuarantine({
        fileName: "infected_dossier.pdf",
        declaredMimeType: "application/pdf",
        buffer: validPdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: liveAdapter,
      });
      assert.equal(infectedDecision.allowedToProceed, false);
      assert.equal(infectedDecision.securityScanStatus, "QUARANTINED_SUSPICIOUS");
      assert.equal(infectedDecision.isQuarantined, true);
      assert.equal(infectedDecision.quarantineType, "MALWARE_SUSPICIOUS");
      assert.equal(
        infectedDecision.quarantineFolderGroup,
        "_QUARANTINE_MALWARE_SUSPICIOUS"
      );
      assert.equal(
        infectedDecision.antivirusResult?.signatureName,
        "Win.Test.EICAR_HDB-1"
      );

      // 8c. SCANNER_ERROR verdict (never treated as CLEAN)
      clamdServer.setMode("SCANNER_ERROR");
      const errorDecision = await evaluateDocumentSecurityAndQuarantine({
        fileName: "scanner_error.pdf",
        declaredMimeType: "application/pdf",
        buffer: validPdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: liveAdapter,
      });
      assert.equal(errorDecision.allowedToProceed, false);
      assert.equal(errorDecision.securityScanStatus, "QUARANTINED_UNSCANNED");
      assert.equal(errorDecision.isQuarantined, true);

      // 8d. SCANNER_TIMEOUT verdict (never treated as CLEAN)
      clamdServer.setMode("SCANNER_TIMEOUT");
      const timeoutAdapter = new ClamAvInstreamAdapter({
        enabled: true,
        host: clamdServer.host,
        port: clamdServer.port,
        timeoutMs: 120,
      });
      const timeoutDecision = await evaluateDocumentSecurityAndQuarantine({
        fileName: "scanner_timeout.pdf",
        declaredMimeType: "application/pdf",
        buffer: validPdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: timeoutAdapter,
      });
      assert.equal(timeoutDecision.allowedToProceed, false);
      assert.equal(timeoutDecision.securityScanStatus, "QUARANTINED_UNSCANNED");
      assert.equal(timeoutDecision.isQuarantined, true);
      assert.equal(
        timeoutDecision.antivirusResult?.verdict,
        "SCANNER_TIMEOUT"
      );

      // 8e. SCANNER_UNAVAILABLE under Dev/Test vs Production policy
      const devUnavailDecision = await evaluateDocumentSecurityAndQuarantine({
        fileName: "dev_unscanned.pdf",
        declaredMimeType: "application/pdf",
        buffer: validPdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: unavailableAdapter,
      });
      assert.equal(devUnavailDecision.allowedToProceed, true);
      assert.equal(
        devUnavailDecision.securityScanStatus,
        "UNSCANNED_STRUCTURAL_PASS"
      );
      assert.equal(devUnavailDecision.isQuarantined, false);

      const prodUnavailDecision = await evaluateDocumentSecurityAndQuarantine({
        fileName: "prod_unscanned.pdf",
        declaredMimeType: "application/pdf",
        buffer: validPdfBuf,
        environmentPolicy: "PROD_QUARANTINE_UNTIL_CLEAN",
        scannerAdapter: unavailableAdapter,
      });
      assert.equal(prodUnavailDecision.allowedToProceed, false);
      assert.equal(
        prodUnavailDecision.securityScanStatus,
        "QUARANTINED_UNSCANNED"
      );
      assert.equal(prodUnavailDecision.isQuarantined, true);
      assert.equal(prodUnavailDecision.quarantineType, "UNSCANNED_HOLD");

      // 9. End-to-end DB workflow: uploadStatus remains UPLOADING until storage commit;
      //    quarantine blocks preview/download and Regional Authorizer approval;
      //    SYSTEM_ADMIN rescan & release requires verified CLEAN scan
      clamdServer.setMode("INFECTED");
      const quarantinedUpload = await uploadDocumentRecord(fieldA, {
        title: "Quarantined Loan Agreement",
        category: "LOAN_AGREEMENT",
        description: "Flagged by ClamAV during upload",
        fileName: "loan_agreement.pdf",
        fileType: "application/pdf",
        fileBuffer: validPdfBuf,
        scannerAdapter: liveAdapter,
      });
      assert.equal(quarantinedUpload.ok, true);
      if (!quarantinedUpload.ok) return;
      assert.equal(quarantinedUpload.quarantined, true);
      const qDoc = quarantinedUpload.document;
      assert.equal(qDoc.uploadStatus, "UPLOADING");
      assert.equal(qDoc.isQuarantined, true);
      assert.equal(qDoc.securityScanStatus, "QUARANTINED_SUSPICIOUS");

      // Complete storage commitment seam so we can test quarantine blocks on COMPLETED records
      const commitRes = await confirmDocumentBinaryStorageCommitted({
        documentId: qDoc.id,
        storageProvider: "LOCAL_VAULT",
        storageFileId: "local-quarantine-001",
        storageFolderId: "quarantine-malware-suspicious",
        storagePath: qDoc.storagePath!,
        verifiedChecksumSha256: qDoc.checksumSha256!,
      });
      assert.equal(commitRes.ok, true);

      // Standard preview/download is blocked (423 Locked) for quarantined document
      const previewBlocked = await checkDocumentPreviewAndDownloadGate(fieldA, {
        documentId: qDoc.id,
        mode: "PREVIEW",
      });
      assert.equal(previewBlocked.ok, false);
      if (!previewBlocked.ok) {
        assert.equal(previewBlocked.status, 423);
      }

      // Cross-office preview is blocked with 403 Forbidden
      const crossPreview = await checkDocumentPreviewAndDownloadGate(fieldB, {
        documentId: qDoc.id,
        mode: "DOWNLOAD",
      });
      assert.equal(crossPreview.ok, false);
      if (!crossPreview.ok) {
        assert.equal(crossPreview.status, 403);
      }

      // Regional Authorizer cannot approve a quarantined document (409 Conflict)
      const approveQuarantined = await mutateDocumentByAuthorizerOrAdmin(
        auth1,
        {
          documentId: qDoc.id,
          decision: "APPROVE",
          remarks: "Attempting to approve quarantined document",
        }
      );
      assert.equal(approveQuarantined.ok, false);
      if (!approveQuarantined.ok) {
        assert.equal(approveQuarantined.status, 409);
      }

      // Regional Authorizer cannot run the SYSTEM_ADMIN quarantine release workflow (403 Forbidden)
      const authReleaseAttempt = await manageQuarantinedDocumentByAdmin(auth1, {
        documentId: qDoc.id,
        operation: "RESCAN_AND_RELEASE",
        remarks: "Authorizer attempting quarantine release",
        fileBuffer: validPdfBuf,
        scannerAdapter: liveAdapter,
      });
      assert.equal(authReleaseAttempt.ok, false);
      if (!authReleaseAttempt.ok) {
        assert.equal(authReleaseAttempt.status, 403);
      }

      // SYSTEM_ADMIN rescan while scanner still reports INFECTED or SCANNER_UNAVAILABLE is denied (422)
      const releaseWhileInfected = await manageQuarantinedDocumentByAdmin(
        sysAdmin,
        {
          documentId: qDoc.id,
          operation: "RESCAN_AND_RELEASE",
          remarks: "Attempting release while still infected",
          fileBuffer: validPdfBuf,
          scannerAdapter: liveAdapter,
        }
      );
      assert.equal(releaseWhileInfected.ok, false);
      if (!releaseWhileInfected.ok) {
        assert.equal(releaseWhileInfected.status, 422);
      }

      const releaseWhileUnavailable = await manageQuarantinedDocumentByAdmin(
        sysAdmin,
        {
          documentId: qDoc.id,
          operation: "RESCAN_AND_RELEASE",
          remarks: "Attempting release when scanner unavailable",
          fileBuffer: validPdfBuf,
          scannerAdapter: unavailableAdapter,
        }
      );
      assert.equal(releaseWhileUnavailable.ok, false);
      if (!releaseWhileUnavailable.ok) {
        assert.equal(releaseWhileUnavailable.status, 422);
      }

      // Switch ClamAV test server to CLEAN -> SYSTEM_ADMIN RESCAN_AND_RELEASE succeeds!
      clamdServer.setMode("CLEAN");
      const releaseClean = await manageQuarantinedDocumentByAdmin(sysAdmin, {
        documentId: qDoc.id,
        operation: "RESCAN_AND_RELEASE",
        remarks: "Signature false-positive cleared; verified CLEAN by ClamAV.",
        fileBuffer: validPdfBuf,
        scannerAdapter: liveAdapter,
      });
      assert.equal(releaseClean.ok, true);
      if (releaseClean.ok) {
        assert.equal(releaseClean.document.isQuarantined, false);
        assert.equal(releaseClean.document.securityScanStatus, "CLEAN");
      }
      assert.equal(
        loadDatabaseState().auditLogs[0]?.action,
        "QUARANTINE_RELEASED"
      );

      // Now preview succeeds in both Dev and Prod policies!
      const previewAfterRelease = await checkDocumentPreviewAndDownloadGate(
        fieldA,
        {
          documentId: qDoc.id,
          mode: "PREVIEW",
          environmentPolicyOverride: "PROD_QUARANTINE_UNTIL_CLEAN",
        }
      );
      assert.equal(previewAfterRelease.ok, true);

      // Verify PURGE_QUARANTINED by SYSTEM_ADMIN on a newly quarantined file
      clamdServer.setMode("INFECTED");
      const secondQuarantined = await uploadDocumentRecord(fieldA, {
        title: "Confirmed Malicious Upload",
        category: "CLIENT_IDENTIFICATION",
        description: "To be purged by SYSTEM_ADMIN",
        fileName: "malicious_id.pdf",
        fileType: "application/pdf",
        fileBuffer: validPdfBuf,
        scannerAdapter: liveAdapter,
      });
      assert.equal(secondQuarantined.ok, true);
      if (secondQuarantined.ok) {
        const purgeRes = await manageQuarantinedDocumentByAdmin(sysAdmin, {
          documentId: secondQuarantined.document.id,
          operation: "PURGE_QUARANTINED",
          remarks: "Confirmed malware signature; purging binary.",
        });
        assert.equal(purgeRes.ok, true);
        if (purgeRes.ok) {
          assert.equal(
            purgeRes.document.securityScanStatus,
            "QUARANTINE_PURGED"
          );
          assert.equal(purgeRes.document.storageFileId, null);
        }
        assert.equal(
          loadDatabaseState().auditLogs[0]?.action,
          "QUARANTINED_FILE_PURGED"
        );
      }
    } finally {
      await clamdServer.close();
    }
  });
});
