import { describe, it, expect, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import fs from "fs";
import path from "path";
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
} from "@/lib/server/db";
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
} from "@/lib/server/document-security";
import {
  canAccessOfficeRecord,
  canUploadOfficeDocuments,
  canViewStaffRoster,
  getVaultFolderGroupForCategory,
  hasCrossOfficeAccess,
  isPendingReviewStatus,
  isValidDocumentCategory,
  LEGACY_STAGE_ONE_DOCUMENT_CATEGORIES,
  normalizeAuthorizationStatus,
  STAGE_TWO_DOCUMENT_CATEGORIES,
  VALID_DOCUMENT_CATEGORIES,
  VALID_ROLE_IDS,
  usernameToInternalAuthEmail,
  validateDocumentStateConsistency,
} from "@/lib/server/rbac";
import {
  createSignedSessionToken,
  SESSION_COOKIE_NAME,
  verifySignedSessionToken,
} from "@/lib/server/crypto-auth";
import { GET as getStateRoute } from "@/app/api/state/route";
import {
  GET as getDocsRoute,
  POST as postDocsRoute,
  PATCH as patchDocsRoute,
} from "@/app/api/documents/route";
import {
  GET as getStaffRoute,
  POST as postStaffRoute,
  PATCH as patchStaffRoute,
} from "@/app/api/staff/route";
import {
  GET as getOfficesRoute,
  POST as postOfficesRoute,
} from "@/app/api/offices/route";
import manifest from "@/app/manifest";

function makeAuthenticatedRequest(
  url: string,
  method: string,
  token: string,
  body?: unknown
): NextRequest {
  const headers = new Headers({
    cookie: `${SESSION_COOKIE_NAME}=${token}`,
    authorization: `Bearer ${token}`,
  });
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return new NextRequest(new URL(url, "http://localhost:3000"), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("GRIMS Stage One Acceptance & Security Verification Suite", () => {
  beforeEach(() => {
    resetDatabaseToInitialSeed();
  });

  it("1. Enforces corporate username-to-internal-auth-identity mapping and never stores plaintext passwords in Firestore user documents", () => {
    const mapped = usernameToInternalAuthEmail("Kwame.Mensah");
    expect(mapped).toBe("kwame.mensah@auth.broadview.internal");

    const db = loadDatabaseState();
    expect(db.users.length).toBeGreaterThanOrEqual(10);

    for (const userDoc of db.users) {
      const rawJson = JSON.stringify(userDoc);
      expect(rawJson).not.toContain("GrimsAdmin#2026");
      expect(rawJson).not.toContain("passwordHash");
      expect("password" in userDoc).toBe(false);
    }
  });

  it("2. Configures Head Office and 6 District Offices (A through F) with configurable hierarchy", async () => {
    const db = loadDatabaseState();
    const regionalHq = db.offices.find((o) => o.officeType === "REGIONAL");
    const districts = db.offices.filter((o) => o.officeType === "DISTRICT");

    expect(regionalHq?.officeName).toBe("Head Office");
    expect(districts.map((d) => d.officeName)).toEqual([
      "District Office A",
      "District Office B",
      "District Office C",
      "District Office D",
      "District Office E",
      "District Office F",
    ]);

    const sysAdmin = toSessionUser(
      db.users.find((u) => u.role === "SYSTEM_ADMIN")!
    );
    const created = await createOrUpdateOfficeByAdmin(sysAdmin, {
      officeName: "District Office G",
      officeCode: "GAR-DO-G",
      location: "Adentan Municipal — Commercial Precinct",
      officeStatus: "ACTIVE",
    });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.office.officeName).toBe("District Office G");
    }
  });

  it("3. Authenticates valid staff, blocks suspended accounts, and logs both successful and failed logins in auditLogs", async () => {
    const badLogin = await authenticateCorporateUser({
      username: "sysadmin",
      password: "WrongPassword123",
    });
    expect(badLogin.ok).toBe(false);
    if (!badLogin.ok) {
      expect(badLogin.code).toBe("INVALID_CREDENTIALS");
    }

    const suspendedLogin = await authenticateCorporateUser({
      username: "suspended.staff",
      password: "GrimsSusp#2026",
    });
    expect(suspendedLogin.ok).toBe(false);
    if (!suspendedLogin.ok) {
      expect(suspendedLogin.code).toBe("ACCOUNT_SUSPENDED");
    }

    const goodLogin = await authenticateCorporateUser({
      username: "sysadmin",
      password: "GrimsAdmin#2026",
    });
    expect(goodLogin.ok).toBe(true);
    if (goodLogin.ok) {
      expect(goodLogin.user.role).toBe("SYSTEM_ADMIN");
      const token = createSignedSessionToken(goodLogin.user, false);
      const verified = verifySignedSessionToken(token);
      expect(verified?.uid).toBe(goodLogin.user.uid);
    }

    const db = loadDatabaseState();
    const actions = db.auditLogs.slice(0, 3).map((l) => l.action);
    expect(actions).toContain("LOGIN_SUCCESS");
    expect(actions).toContain("LOGIN_BLOCKED_SUSPENDED");
    expect(actions).toContain("LOGIN_FAILED");
  });

  it("4. Allows System Administrator to create staff accounts with temporary password and requires password rotation on first login", async () => {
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

    expect(createRes.ok).toBe(true);
    if (!createRes.ok) return;

    expect(createRes.user.mustChangePassword).toBe(true);
    expect(createRes.temporaryPassword).toMatch(/^Grims/);

    const firstLogin = await authenticateCorporateUser({
      username: "ama.mensah",
      password: createRes.temporaryPassword,
    });
    expect(firstLogin.ok).toBe(true);
    if (!firstLogin.ok) return;
    expect(firstLogin.user.mustChangePassword).toBe(true);

    const rotated = await changeUserPassword({
      uid: firstLogin.user.uid,
      currentPassword: createRes.temporaryPassword,
      newPassword: "NewStrong#2026",
    });
    expect(rotated.ok).toBe(true);
    if (rotated.ok) {
      expect(rotated.user.mustChangePassword).toBe(false);
    }
  });

  it("5. Blocks non-admin staff from creating accounts, changing their assigned office, or elevating their own permissions", async () => {
    const db = loadDatabaseState();
    const fieldOfficerA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );

    const createAttempt = await createStaffAccountByAdmin(fieldOfficerA, {
      username: "rogue.user",
      fullName: "Rogue User",
      employeeId: "GRIMS-ROG-001",
      officeId: "DIST-A",
      position: "Officer",
      role: "SYSTEM_ADMIN",
    });
    expect(createAttempt.ok).toBe(false);
    if (!createAttempt.ok) {
      expect(createAttempt.status).toBe(403);
    }

    const elevateAttempt = await updateStaffAccountByAdmin(
      fieldOfficerA,
      fieldOfficerA.uid,
      {
        role: "SYSTEM_ADMIN",
        officeId: "DIST-B",
      }
    );
    expect(elevateAttempt.ok).toBe(false);
    if (!elevateAttempt.ok) {
      expect(elevateAttempt.status).toBe(403);
    }
  });

  it("6. Enforces strict District Office isolation: District A users cannot read or upload records for District B", async () => {
    const db = loadDatabaseState();
    const distAdminA = toSessionUser(
      db.users.find((u) => u.username === "dist.admin.a")!
    );

    expect(canAccessOfficeRecord(distAdminA, "DIST-A")).toBe(true);
    expect(canAccessOfficeRecord(distAdminA, "DIST-B")).toBe(false);

    const snapshotA = getScopedOperationalSnapshot(distAdminA, null);
    expect(snapshotA.scopeMode).toBe("DISTRICT_ISOLATED");
    expect(snapshotA.clients.every((c) => c.officeId === "DIST-A")).toBe(true);
    expect(snapshotA.documents.every((d) => d.officeId === "DIST-A")).toBe(true);

    expect(() => getScopedOperationalSnapshot(distAdminA, "DIST-B")).toThrow(
      /FORBIDDEN_OFFICE_ACCESS/
    );

    const crossOfficeUpload = await uploadDocumentRecord(distAdminA, {
      title: "Spoofed Cross-Office Document",
      category: "KYC_DOSSIER",
      description: "Attempted upload to District B",
      fileName: "spoof.pdf",
      officeId: "DIST-B",
    });
    expect(crossOfficeUpload.ok).toBe(false);
    if (!crossOfficeUpload.ok) {
      expect(crossOfficeUpload.status).toBe(403);
    }
  });

  it("7. Verifies the 3 individually identifiable Regional Authorizers can access and authorize records across all District Offices, while District staff cannot edit or delete protected documents", async () => {
    const db = loadDatabaseState();
    const authorizers = db.users.filter(
      (u) => u.role === "REGIONAL_AUTHORIZER" && u.isRegionalAuthorizer
    );

    expect(authorizers.length).toBe(3);
    expect(authorizers.map((a) => a.authorizerSlot).sort()).toEqual([1, 2, 3]);

    const authorizerOne = toSessionUser(
      authorizers.find((a) => a.authorizerSlot === 1)!
    );
    const fieldOfficerA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );

    expect(hasCrossOfficeAccess(authorizerOne)).toBe(true);

    const uploadRes = await uploadDocumentRecord(fieldOfficerA, {
      title: "Field Inspection Pack — District A",
      category: "KYC_DOSSIER",
      description: "Submitted by Field Officer A",
      fileName: "DOA_Field_Pack.pdf",
    });
    expect(uploadRes.ok).toBe(true);
    if (!uploadRes.ok) return;

    const unauthorizedApprove = await mutateDocumentByAuthorizerOrAdmin(
      fieldOfficerA,
      {
        documentId: uploadRes.document.id,
        decision: "APPROVE",
        remarks: "Trying to self-approve",
      }
    );
    expect(unauthorizedApprove.ok).toBe(false);
    if (!unauthorizedApprove.ok) {
      expect(unauthorizedApprove.status).toBe(403);
    }

    const approveRes = await mutateDocumentByAuthorizerOrAdmin(authorizerOne, {
      documentId: uploadRes.document.id,
      decision: "APPROVE",
      remarks: "Verified and approved by Regional Authorizer I.",
    });
    expect(approveRes.ok).toBe(true);
    if (approveRes.ok) {
      expect(approveRes.document?.status).toBe("APPROVED");
      expect(approveRes.document?.authorizedBySlot).toBe(1);
    }

    const authorizerTwo = toSessionUser(
      authorizers.find((a) => a.authorizerSlot === 2)!
    );
    const softDeleteRes = await mutateDocumentByAuthorizerOrAdmin(
      authorizerTwo,
      {
        documentId: "doc-gar-003",
        decision: "SOFT_DELETE",
        remarks: "Duplicate valuation upload; soft-deleted by Regional Authorizer II.",
      }
    );
    expect(softDeleteRes.ok).toBe(true);
    if (softDeleteRes.ok) {
      expect(softDeleteRes.document?.status).toBe("SOFT_DELETED");
      expect(softDeleteRes.authorization?.authorizerSlot).toBe(2);
    }
  });

  it("8. Verifies all 18 required collections exist and Firestore Security Rules enforce default-deny, all 7 roles, anti-escalation, office isolation, and audit log immutability", () => {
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
      expect(col in db).toBe(true);
    }

    const rulesPath = path.join(process.cwd(), "firestore.rules");
    expect(fs.existsSync(rulesPath)).toBe(true);
    const rulesContent = fs.readFileSync(rulesPath, "utf8");

    for (const col of expectedCollections) {
      expect(rulesContent).toContain(`match /${col}/`);
    }

    for (const role of VALID_ROLE_IDS) {
      expect(rulesContent).toContain(`'${role}'`);
    }

    expect(rulesContent).toMatch(
      /match \/auditLogs\/\{logId\}[\s\S]*?allow update, delete: if false;/
    );
    expect(rulesContent).toMatch(
      /match \/officeSequences\/\{sequenceId\}[\s\S]*?allow delete: if false;/
    );
    expect(rulesContent).toMatch(
      /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/
    );
  });

  it("9. Verifies PWA manifest and offline service worker shell are properly configured", () => {
    const pwaManifest = manifest();
    expect(pwaManifest.short_name).toBe("GRIMS");
    expect(pwaManifest.display).toBe("standalone");
    expect(pwaManifest.theme_color).toBe("#0A192F");
    expect(pwaManifest.icons?.length).toBeGreaterThanOrEqual(2);

    const swPath = path.join(process.cwd(), "public", "sw.js");
    expect(fs.existsSync(swPath)).toBe(true);
  });

  it("10. Regression: Provisions and validates DISTRICT_OFFICER and READ_ONLY_STAFF with strict office isolation, upload/mutation restrictions, and anti-escalation", async () => {
    const db = loadDatabaseState();
    const sysAdmin = toSessionUser(
      db.users.find((u) => u.role === "SYSTEM_ADMIN")!
    );
    const sysToken = createSignedSessionToken(sysAdmin, false);

    // 1) Provision DISTRICT_OFFICER via POST /api/staff
    const provDistOfficerRes = await postStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff",
        "POST",
        sysToken,
        {
          username: "dist.officer.a",
          fullName: "Mr. Kobby Mensah",
          employeeId: "GRIMS-DOA-010",
          officeId: "DIST-A",
          position: "District Operations Officer",
          role: "DISTRICT_OFFICER",
        }
      )
    );
    expect(provDistOfficerRes.status).toBe(200);
    const distOfficerData = await provDistOfficerRes.json();
    expect(distOfficerData.ok).toBe(true);
    expect(distOfficerData.user.role).toBe("DISTRICT_OFFICER");

    // 2) Provision READ_ONLY_STAFF via POST /api/staff
    const provReadOnlyRes = await postStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff",
        "POST",
        sysToken,
        {
          username: "readonly.a",
          fullName: "Ms. Esi Boadu",
          employeeId: "GRIMS-DOA-011",
          officeId: "DIST-A",
          position: "Read-Only Audit Clerk",
          role: "READ_ONLY_STAFF",
        }
      )
    );
    expect(provReadOnlyRes.status).toBe(200);
    const readOnlyData = await provReadOnlyRes.json();
    expect(readOnlyData.ok).toBe(true);
    expect(readOnlyData.user.role).toBe("READ_ONLY_STAFF");

    // Rotate their temporary passwords so they can access operational APIs
    await changeUserPassword({
      uid: distOfficerData.user.uid,
      currentPassword: distOfficerData.temporaryPassword,
      newPassword: "DistOfficer#2026",
    });
    await changeUserPassword({
      uid: readOnlyData.user.uid,
      currentPassword: readOnlyData.temporaryPassword,
      newPassword: "ReadOnly#2026",
    });

    const distOfficer = toSessionUser(
      loadDatabaseState().users.find((u) => u.uid === distOfficerData.user.uid)!
    );
    const readOnlyStaff = toSessionUser(
      loadDatabaseState().users.find((u) => u.uid === readOnlyData.user.uid)!
    );
    const distOfficerToken = createSignedSessionToken(distOfficer, false);
    const readOnlyToken = createSignedSessionToken(readOnlyStaff, false);

    // 3) District-office isolation for both roles
    expect(canAccessOfficeRecord(distOfficer, "DIST-A")).toBe(true);
    expect(canAccessOfficeRecord(distOfficer, "DIST-B")).toBe(false);
    expect(canAccessOfficeRecord(readOnlyStaff, "DIST-A")).toBe(true);
    expect(canAccessOfficeRecord(readOnlyStaff, "DIST-B")).toBe(false);

    const doCrossState = await getStateRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/state?officeId=DIST-B",
        "GET",
        distOfficerToken
      )
    );
    expect(doCrossState.status).toBe(403);

    const roCrossState = await getStateRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/state?officeId=DIST-B",
        "GET",
        readOnlyToken
      )
    );
    expect(roCrossState.status).toBe(403);

    // 4) DISTRICT_OFFICER can upload documents to own office, but NOT other offices
    expect(canUploadOfficeDocuments(distOfficer)).toBe(true);
    const doUploadOwn = await postDocsRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/documents",
        "POST",
        distOfficerToken,
        {
          title: "District Officer Valid Submission",
          category: "KYC_DOSSIER",
          description: "Valid upload for DIST-A",
          fileName: "do_valid.pdf",
          officeId: "DIST-A",
        }
      )
    );
    expect(doUploadOwn.status).toBe(200);

    // 5) READ_ONLY_STAFF is blocked from uploading documents (even to own office) and from mutating/deleting documents
    expect(canUploadOfficeDocuments(readOnlyStaff)).toBe(false);
    const roUploadAttempt = await postDocsRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/documents",
        "POST",
        readOnlyToken,
        {
          title: "Read-Only Upload Attempt",
          category: "KYC_DOSSIER",
          description: "Should fail with 403",
          fileName: "ro_fail.pdf",
          officeId: "DIST-A",
        }
      )
    );
    expect(roUploadAttempt.status).toBe(403);

    for (const decision of [
      "APPROVE",
      "REJECT",
      "REQUEST_CORRECTION",
      "EDIT_RECORD",
      "SOFT_DELETE",
      "HARD_DELETE",
    ] as const) {
      const roMutate = await patchDocsRoute(
        makeAuthenticatedRequest(
          "http://localhost:3000/api/documents",
          "PATCH",
          readOnlyToken,
          {
            documentId: "doc-gar-001",
            decision,
            remarks: `Read-only attempting ${decision}`,
          }
        )
      );
      expect(roMutate.status).toBe(403);
    }

    // 6) Prevention of privilege escalation & office change by both roles
    for (const [actor, token] of [
      [distOfficer, distOfficerToken],
      [readOnlyStaff, readOnlyToken],
    ] as const) {
      const escRes = await patchStaffRoute(
        makeAuthenticatedRequest(
          "http://localhost:3000/api/staff",
          "PATCH",
          token,
          {
            targetUid: actor.uid,
            operation: "UPDATE_ACCOUNT",
            role: "SYSTEM_ADMIN",
            officeId: "REG-HQ",
          }
        )
      );
      expect(escRes.status).toBe(403);
    }
  });

  it("11. Regression: Enforces staff roster visibility across all 7 roles and logs every unauthorized 403 rejection path without duplicates", async () => {
    const db = loadDatabaseState();
    const sysAdmin = toSessionUser(
      db.users.find((u) => u.role === "SYSTEM_ADMIN")!
    );
    const auth1 = toSessionUser(
      db.users.find((u) => u.username === "authorizer.one")!
    );
    const distAdminA = toSessionUser(
      db.users.find((u) => u.username === "dist.admin.a")!
    );
    const accountsA = toSessionUser(
      db.users.find((u) => u.username === "accounts.a")!
    );
    const fieldA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );

    const doCreated = await createStaffAccountByAdmin(sysAdmin, {
      username: "do.test.roster",
      fullName: "Mr. DO Roster",
      employeeId: "GRIMS-DOA-020",
      officeId: "DIST-A",
      position: "District Officer",
      role: "DISTRICT_OFFICER",
    });
    const roCreated = await createStaffAccountByAdmin(sysAdmin, {
      username: "ro.test.roster",
      fullName: "Ms. RO Roster",
      employeeId: "GRIMS-DOA-021",
      officeId: "DIST-A",
      position: "Read-Only Staff",
      role: "READ_ONLY_STAFF",
    });
    expect(doCreated.ok && roCreated.ok).toBe(true);
    if (!doCreated.ok || !roCreated.ok) return;

    const distOfficerA = toSessionUser(doCreated.user);
    const readOnlyA = toSessionUser(roCreated.user);

    // Allowed staff roster roles: SYSTEM_ADMIN (all), REGIONAL_AUTHORIZER (all), DISTRICT_ADMIN (own office)
    const sysRosterRes = await getStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff",
        "GET",
        createSignedSessionToken(sysAdmin, false)
      )
    );
    expect(sysRosterRes.status).toBe(200);
    const sysRosterData = await sysRosterRes.json();
    expect(sysRosterData.staff.length).toBeGreaterThan(10);

    const authRosterRes = await getStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff",
        "GET",
        createSignedSessionToken(auth1, false)
      )
    );
    expect(authRosterRes.status).toBe(200);

    const distAdminRosterRes = await getStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff",
        "GET",
        createSignedSessionToken(distAdminA, false)
      )
    );
    expect(distAdminRosterRes.status).toBe(200);
    const distAdminRosterData = await distAdminRosterRes.json();
    expect(
      distAdminRosterData.staff.every(
        (u: { officeId: string }) => u.officeId === "DIST-A"
      )
    ).toBe(true);

    // DISTRICT_ADMIN requesting another office's staff roster -> 403 + 1 audit log
    const countBeforeCrossRoster = loadDatabaseState().auditLogs.length;
    const distAdminCrossRosterRes = await getStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff?officeId=DIST-B",
        "GET",
        createSignedSessionToken(distAdminA, false)
      )
    );
    expect(distAdminCrossRosterRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(countBeforeCrossRoster + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // Denied staff roster roles: ACCOUNTS_OFFICER, DISTRICT_OFFICER, FIELD_OFFICER, READ_ONLY_STAFF -> 403 + 1 audit log each
    for (const deniedActor of [accountsA, distOfficerA, fieldA, readOnlyA]) {
      const beforeCount = loadDatabaseState().auditLogs.length;
      const res = await getStaffRoute(
        makeAuthenticatedRequest(
          "http://localhost:3000/api/staff",
          "GET",
          createSignedSessionToken(deniedActor, false)
        )
      );
      expect(res.status).toBe(403);
      expect(loadDatabaseState().auditLogs.length).toBe(beforeCount + 1);
      expect(loadDatabaseState().auditLogs[0]?.action).toBe(
        "UNAUTHORIZED_ACCESS_ATTEMPT"
      );
      expect(loadDatabaseState().auditLogs[0]?.userId).toBe(deniedActor.uid);
    }

    // Verify every previously-missing 403 path logs exactly 1 UNAUTHORIZED_ACCESS_ATTEMPT entry:
    // Path A: GET /api/documents?officeId=DIST-B
    const beforeGetDocs = loadDatabaseState().auditLogs.length;
    const crossDocsRes = await getDocsRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/documents?officeId=DIST-B",
        "GET",
        createSignedSessionToken(fieldA, false)
      )
    );
    expect(crossDocsRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(beforeGetDocs + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // Path B: PATCH /api/staff with RESET_PASSWORD by non-admin
    const beforeResetPw = loadDatabaseState().auditLogs.length;
    const resetPwRes = await patchStaffRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/staff",
        "PATCH",
        createSignedSessionToken(distAdminA, false),
        {
          targetUid: sysAdmin.uid,
          operation: "RESET_PASSWORD",
        }
      )
    );
    expect(resetPwRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(beforeResetPw + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // Path C: POST /api/offices by non-admin
    const beforePostOffice = loadDatabaseState().auditLogs.length;
    const postOfficeRes = await postOfficesRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/offices",
        "POST",
        createSignedSessionToken(distAdminA, false),
        {
          officeName: "Unauthorized Office",
          officeCode: "GAR-UNA",
          location: "Accra",
        }
      )
    );
    expect(postOfficeRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(beforePostOffice + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // Path D: GET /api/offices?officeId=DIST-B by District A user
    const beforeGetOffice = loadDatabaseState().auditLogs.length;
    const getOfficeRes = await getOfficesRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/offices?officeId=DIST-B",
        "GET",
        createSignedSessionToken(fieldA, false)
      )
    );
    expect(getOfficeRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(beforeGetOffice + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // Path E: PATCH /api/documents with HARD_DELETE by Regional Authorizer
    const beforeHardDel = loadDatabaseState().auditLogs.length;
    const hardDelRes = await patchDocsRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/documents",
        "PATCH",
        createSignedSessionToken(auth1, false),
        {
          documentId: "doc-gar-001",
          decision: "HARD_DELETE",
          remarks: "Regional authorizer attempting hard delete",
        }
      )
    );
    expect(hardDelRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(beforeHardDel + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );
  });

  it("12. Stage Two — Phase 2A: Verifies 13 new + 5 legacy categories, PENDING_REVIEW & legacy PENDING compatibility, separate upload/scan/quarantine/soft-delete/versioning fields, configurable retention policy, legal/audit holds, and STORAGE_VAULT_CONFIG isolation", async () => {
    // 1. All 13 Stage Two categories and 5 legacy Stage One categories are registered
    expect(STAGE_TWO_DOCUMENT_CATEGORIES.length).toBe(13);
    expect(LEGACY_STAGE_ONE_DOCUMENT_CATEGORIES.length).toBe(6);
    expect(VALID_DOCUMENT_CATEGORIES.length).toBe(18);
    for (const cat of VALID_DOCUMENT_CATEGORIES) {
      expect(isValidDocumentCategory(cat)).toBe(true);
      expect(getVaultFolderGroupForCategory(cat)).toMatch(/^0[1-5]_/);
    }

    // 2. Existing seeded records preserve legacy PENDING status and remain compatible
    const db = loadDatabaseState();
    const legacyPending = db.documents.find((d) => d.id === "doc-gar-002")!;
    expect(legacyPending.status).toBe("PENDING");
    expect(isPendingReviewStatus(legacyPending.status)).toBe(true);
    expect(normalizeAuthorizationStatus(legacyPending.status)).toBe(
      "PENDING_REVIEW"
    );

    const sysAdmin = toSessionUser(
      db.users.find((u) => u.role === "SYSTEM_ADMIN")!
    );
    const auth1 = toSessionUser(
      db.users.find((u) => u.username === "authorizer.one")!
    );
    const fieldA = toSessionUser(
      db.users.find((u) => u.username === "field.a")!
    );

    // 3. Server-only STORAGE_VAULT_CONFIG is present in server state but never leaked in operational snapshot
    expect(db.storageVaultConfig?.id).toBe("STORAGE_VAULT_CONFIG");
    const fieldSnap = getScopedOperationalSnapshot(fieldA, null);
    expect(fieldSnap.systemSettings.id).toBe("GLOBAL_CONFIG");
    expect("storageVaultConfig" in fieldSnap).toBe(false);

    // 4. New uploads receive canonical PENDING_REVIEW and distinct lifecycle, scan, quarantine, soft-delete, versioning, and retention fields
    const newDocRes = await uploadDocumentRecord(fieldA, {
      title: "Industrial Hairdryer Equipment Invoice — Makola",
      category: "SEWING_HAIRDRYER_PURCHASE_DOC",
      description: "Vendor pro-forma invoice and serial registry",
      fileName: "DOA_Hairdryer_Invoice.pdf",
      clientReference: "GRIMS-CL-DOA-2026-0001",
      loanReference: "GRIMS-LN-DOA-2026-0001",
    });
    expect(newDocRes.ok).toBe(true);
    if (!newDocRes.ok) return;

    const doc = newDocRes.document;
    expect(doc.status).toBe("PENDING_REVIEW");
    expect(doc.uploadStatus).toBe("COMPLETED");
    expect(doc.securityScanStatus).toBe("UNSCANNED_STRUCTURAL_PASS");
    expect(doc.isQuarantined).toBe(false);
    expect(doc.quarantineState?.isQuarantined).toBe(false);
    expect(doc.softDeleteState?.isSoftDeleted).toBe(false);
    expect(doc.versionNumber).toBe(1);
    expect(doc.previousVersionId).toBeNull();
    expect(doc.previousVersions).toEqual([]);
    expect(doc.categoryGroup).toBe("04_ASSET_AND_CHATTEL_FINANCING");
    expect(doc.appliedRetentionPolicy?.category).toBe(
      "SEWING_HAIRDRYER_PURCHASE_DOC"
    );
    expect(doc.appliedRetentionPolicy?.isProvisionalPolicy).toBe(true);

    // 5. Updating category retention policy does not overwrite existing document snapshots
    const prevDays = doc.appliedRetentionPolicy?.retentionDurationDays;
    const polRes = await updateCategoryRetentionPolicyByAdmin(sysAdmin, {
      category: "SEWING_HAIRDRYER_PURCHASE_DOC",
      retentionDurationDays: 1825,
      retentionStartTrigger: "LOAN_CLOSURE_DATE",
      isProvisionalPolicy: false,
      policyBasisNotes: "Confirmed 5-year micro-equipment retention policy.",
    });
    expect(polRes.ok).toBe(true);
    const unchangedDoc = loadDatabaseState().documents.find(
      (d) => d.id === doc.id
    )!;
    expect(unchangedDoc.appliedRetentionPolicy?.retentionDurationDays).toBe(
      prevDays
    );

    // 6. Soft-delete uses 06_SOFT_DELETED_ARCHIVE (never malware quarantine) and supports RESTORE
    const softDel = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: doc.id,
      decision: "SOFT_DELETE",
      remarks: "Archiving superseded invoice into 06_SOFT_DELETED_ARCHIVE.",
    });
    expect(softDel.ok).toBe(true);
    if (softDel.ok) {
      expect(softDel.document?.status).toBe("SOFT_DELETED");
      expect(softDel.document?.softDeleteState?.isSoftDeleted).toBe(true);
      expect(softDel.document?.softDeleteState?.archiveStoragePath).toContain(
        "06_SOFT_DELETED_ARCHIVE"
      );
      expect(softDel.document?.isQuarantined).toBe(false);
    }

    const restored = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: doc.id,
      decision: "RESTORE",
      remarks: "Restored to active vault.",
    });
    expect(restored.ok).toBe(true);
    if (restored.ok) {
      expect(restored.document?.status).toBe("PENDING_REVIEW");
      expect(restored.document?.softDeleteState?.isSoftDeleted).toBe(false);
    }

    // 7. Legal/audit hold blocks HARD_DELETE even after retentionUntil expires
    const expireState = loadDatabaseState();
    const target = expireState.documents.find((d) => d.id === doc.id)!;
    target.retentionUntil = "2020-01-01T00:00:00.000Z";
    if (target.appliedRetentionPolicy) {
      target.appliedRetentionPolicy.retentionUntil = "2020-01-01T00:00:00.000Z";
    }
    saveDatabaseState(expireState);

    const holdRes = await manageDocumentRetentionHold(auth1, {
      documentId: doc.id,
      operation: "PLACE_HOLD",
      holdType: "AUDIT_HOLD",
      reason: "Internal audit verification hold.",
    });
    expect(holdRes.ok).toBe(true);
    if (!holdRes.ok) return;
    expect(holdRes.document.hasActiveHold).toBe(true);

    const blockedDelete = await mutateDocumentByAuthorizerOrAdmin(sysAdmin, {
      documentId: doc.id,
      decision: "HARD_DELETE",
      remarks: "Attempting hard delete under active AUDIT_HOLD.",
    });
    expect(blockedDelete.ok).toBe(false);
    if (!blockedDelete.ok) {
      expect(blockedDelete.status).toBe(409);
    }

    // Release hold and verify HARD_DELETE succeeds
    const holdId = holdRes.document.retentionHolds![0]!.holdId;
    const relRes = await manageDocumentRetentionHold(auth1, {
      documentId: doc.id,
      operation: "RELEASE_HOLD",
      holdId,
      reason: "Audit completed.",
    });
    expect(relRes.ok).toBe(true);

    const allowedDelete = await mutateDocumentByAuthorizerOrAdmin(sysAdmin, {
      documentId: doc.id,
      decision: "HARD_DELETE",
      remarks: "Retention expired and audit hold released.",
    });
    expect(allowedDelete.ok).toBe(true);

    // 8. Verify Firestore rules include all 18 valid category literals, PENDING_REVIEW, server-only writes on documents/authorizations/auditLogs, and GLOBAL_CONFIG read restriction
    const rulesContent = fs.readFileSync(
      path.join(process.cwd(), "firestore.rules"),
      "utf8"
    );
    for (const cat of VALID_DOCUMENT_CATEGORIES) {
      expect(rulesContent).toContain(`'${cat}'`);
    }
    expect(rulesContent).toContain("'PENDING_REVIEW'");
    expect(rulesContent).toMatch(
      /match \/documents\/\{documentId\}[\s\S]*?allow create: if false;[\s\S]*?allow update: if false;[\s\S]*?allow delete: if false;/
    );
    expect(rulesContent).toMatch(
      /match \/authorizations\/\{authId\}[\s\S]*?allow create, update, delete: if false;/
    );
    expect(rulesContent).toMatch(
      /match \/auditLogs\/\{logId\}[\s\S]*?allow create: if false;[\s\S]*?allow update, delete: if false;/
    );
    expect(rulesContent).toContain(
      "allow read: if isSystemAdmin() || (isActiveUser() && settingId == 'GLOBAL_CONFIG');"
    );
  });

  it("13. Phase 2A Final Security Verification Gate: Blocks client spoofing of COMPLETED/CLEAN/storage/checksum/quarantine fields, prevents direct Firestore deletion & audit log forgery, and enforces state consistency", async () => {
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

    const fieldToken = createSignedSessionToken(fieldA, false);
    const auth1Token = createSignedSessionToken(auth1, false);

    // 1. Ordinary staff cannot create a document claiming COMPLETED, CLEAN, storageFileId, checksumSha256, status=APPROVED, or released quarantine
    const logsBeforeSpoofCreate = loadDatabaseState().auditLogs.length;
    const spoofCreateRes = await postDocsRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/documents",
        "POST",
        fieldToken,
        {
          title: "Spoofed Clean & Approved Document",
          category: "CLIENT_IDENTIFICATION",
          description: "Attempted client spoofing of server-owned fields",
          fileName: "spoofed_id.pdf",
          uploadStatus: "COMPLETED",
          securityScanStatus: "CLEAN",
          storageProvider: "GOOGLE_DRIVE",
          storageFileId: "drive-file-spoof-999",
          checksumSha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
          versionNumber: 5,
          status: "APPROVED",
          isQuarantined: false,
          quarantineState: {
            isQuarantined: false,
            quarantineType: "NONE",
            releasedByAdminId: sysAdmin.uid,
          },
        }
      )
    );
    expect(spoofCreateRes.status).toBe(403);
    const spoofCreateJson = await spoofCreateRes.json();
    expect(spoofCreateJson.ok).toBe(false);
    expect(loadDatabaseState().auditLogs.length).toBe(logsBeforeSpoofCreate + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // 2. Ordinary staff and Regional Authorizers cannot modify server-owned storage or security fields via PATCH /api/documents
    const logsBeforeSpoofPatch = loadDatabaseState().auditLogs.length;
    const spoofPatchRes = await patchDocsRoute(
      makeAuthenticatedRequest(
        "http://localhost:3000/api/documents",
        "PATCH",
        auth1Token,
        {
          documentId: "doc-gar-002",
          decision: "EDIT_RECORD",
          remarks: "Attempt to tamper with storageFileId and securityScanStatus",
          storageFileId: "tampered-drive-id",
          securityScanStatus: "CLEAN",
          isQuarantined: false,
          retentionUntil: "2000-01-01T00:00:00.000Z",
          hasActiveHold: false,
        }
      )
    );
    expect(spoofPatchRes.status).toBe(403);
    expect(loadDatabaseState().auditLogs.length).toBe(logsBeforeSpoofPatch + 1);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "UNAUTHORIZED_ACCESS_ATTEMPT"
    );

    // 3. Direct Firestore deletion is blocked for all clients (including SYSTEM_ADMIN) via `allow delete: if false;`,
    // and backend HARD_DELETE rechecks retentionHolds even if hasActiveHold were stale/false
    const stateStaleHold = loadDatabaseState();
    const docStale = stateStaleHold.documents.find(
      (d) => d.id === "doc-gar-002"
    )!;
    docStale.retentionUntil = "2020-01-01T00:00:00.000Z";
    if (docStale.appliedRetentionPolicy) {
      docStale.appliedRetentionPolicy.retentionUntil =
        "2020-01-01T00:00:00.000Z";
    }
    docStale.hasActiveHold = false; // Simulate stale boolean flag
    docStale.retentionHolds = [
      {
        holdId: "hold-dispute-001",
        holdType: "DISPUTE_HOLD",
        isActive: true,
        reason: "Client repayment dispute under investigation",
        placedByUserId: auth1.uid,
        placedByStaffId: auth1.employeeId,
        placedByName: auth1.fullName,
        placedAt: new Date().toISOString(),
      },
    ];
    saveDatabaseState(stateStaleHold);

    const deleteWithStaleFlag = await mutateDocumentByAuthorizerOrAdmin(
      sysAdmin,
      {
        documentId: "doc-gar-002",
        decision: "HARD_DELETE",
        remarks: "Attempting hard delete when hasActiveHold=false but retentionHolds has active DISPUTE_HOLD",
      }
    );
    expect(deleteWithStaleFlag.ok).toBe(false);
    if (!deleteWithStaleFlag.ok) {
      expect(deleteWithStaleFlag.status).toBe(409);
      expect(deleteWithStaleFlag.message).toContain("DISPUTE_HOLD");
    }

    // 4. Verify state consistency blocks approving an incomplete upload or soft-deleted document without RESTORE
    const stateIncomplete = loadDatabaseState();
    const docIncomplete = stateIncomplete.documents.find(
      (d) => d.id === "doc-gar-003"
    )!;
    docIncomplete.uploadStatus = "UPLOADING";
    saveDatabaseState(stateIncomplete);

    const approveIncomplete = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: "doc-gar-003",
      decision: "APPROVE",
      remarks: "Attempting to approve UPLOADING document",
    });
    expect(approveIncomplete.ok).toBe(false);
    if (!approveIncomplete.ok) {
      expect(approveIncomplete.status).toBe(409);
    }

    // Restore uploadStatus = COMPLETED, soft-delete, and verify direct APPROVE without RESTORE is rejected with 409
    const stateRestoreUpload = loadDatabaseState();
    stateRestoreUpload.documents.find(
      (d) => d.id === "doc-gar-003"
    )!.uploadStatus = "COMPLETED";
    saveDatabaseState(stateRestoreUpload);

    const softDelRes = await mutateDocumentByAuthorizerOrAdmin(auth1, {
      documentId: "doc-gar-003",
      decision: "SOFT_DELETE",
      remarks: "Soft-deleting before testing direct approve block",
    });
    expect(softDelRes.ok).toBe(true);

    const approveWhileSoftDeleted = await mutateDocumentByAuthorizerOrAdmin(
      auth1,
      {
        documentId: "doc-gar-003",
        decision: "APPROVE",
        remarks: "Trying to approve while still SOFT_DELETED",
      }
    );
    expect(approveWhileSoftDeleted.ok).toBe(false);
    if (!approveWhileSoftDeleted.ok) {
      expect(approveWhileSoftDeleted.status).toBe(409);
    }

    // 5. Verify validateDocumentStateConsistency detects all invalid combinations
    const cleanDoc = loadDatabaseState().documents.find(
      (d) => d.id === "doc-gar-001"
    )!;
    expect(validateDocumentStateConsistency(cleanDoc).valid).toBe(true);
    expect(
      validateDocumentStateConsistency({
        ...cleanDoc,
        status: "APPROVED",
        securityScanStatus: "QUARANTINED_UNSCANNED",
        isQuarantined: true,
      }).valid
    ).toBe(false);

    // 6. Verify systemSettings Firestore rules block all client writes/deletions and server workflows protect & audit GLOBAL_CONFIG and STORAGE_VAULT_CONFIG
    const rulesContent = fs.readFileSync(
      path.join(process.cwd(), "firestore.rules"),
      "utf8"
    );
    expect(rulesContent).toMatch(
      /match \/systemSettings\/\{settingId\}[\s\S]*?allow read: if isSystemAdmin\(\) \|\| \(isActiveUser\(\) && settingId == 'GLOBAL_CONFIG'\);[\s\S]*?allow create, update, delete: if false;/
    );

    const nonAdminStorageRes = await updateStorageVaultConfigByAdmin(auth1, {
      activeStorageProvider: "GOOGLE_DRIVE",
    });
    expect(nonAdminStorageRes.ok).toBe(false);
    if (!nonAdminStorageRes.ok) {
      expect(nonAdminStorageRes.status).toBe(403);
    }

    const adminStorageRes = await updateStorageVaultConfigByAdmin(sysAdmin, {
      activeStorageProvider: "GOOGLE_DRIVE",
      unscannedFilePolicy: "PROD_QUARANTINE_UNTIL_CLEAN",
      maxMultipartPayloadBytes: 20_971_520,
    });
    expect(adminStorageRes.ok).toBe(true);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "STORAGE_CONFIG_UPDATED"
    );

    const delGlobalRes = await deleteOrResetSystemSettingByAdmin(sysAdmin, {
      settingId: "GLOBAL_CONFIG",
      operation: "DELETE",
    });
    expect(delGlobalRes.ok).toBe(false);
    if (!delGlobalRes.ok) {
      expect(delGlobalRes.status).toBe(409);
    }

    const delStorageRes = await deleteOrResetSystemSettingByAdmin(sysAdmin, {
      settingId: "STORAGE_VAULT_CONFIG",
      operation: "DELETE",
    });
    expect(delStorageRes.ok).toBe(false);
    if (!delStorageRes.ok) {
      expect(delStorageRes.status).toBe(409);
    }

    const recoverRes = await deleteOrResetSystemSettingByAdmin(sysAdmin, {
      settingId: "STORAGE_VAULT_CONFIG",
      operation: "RECOVER_DEFAULTS",
      justification: "Controlled recovery of default storage settings.",
    });
    expect(recoverRes.ok).toBe(true);
    expect(loadDatabaseState().auditLogs[0]?.action).toBe(
      "SYSTEM_CONFIG_RECOVERED"
    );
  });

  it("14. Stage Two — Phase 2B: Validates all 11 supported binary formats, rejects corrupt/macro/encrypted/ZIP-bomb/oversized payloads, enforces ClamAV zINSTREAM & hybrid dev/prod quarantine policies, and audits all transitions", async () => {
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

    // 1. Validate all 11 supported binary formats + SHA-256 hashing
    const validFormats = [
      {
        ext: ".pdf",
        name: "ghana_card_scan.pdf",
        mime: "application/pdf",
        buf: await buildValidSyntheticPdfBuffer(),
        family: "PDF",
      },
      {
        ext: ".doc",
        name: "application_legacy.doc",
        mime: "application/msword",
        buf: buildValidSyntheticDocBuffer(),
        family: "WORD_LEGACY_OLE",
      },
      {
        ext: ".docx",
        name: "loan_agreement.docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        buf: buildValidSyntheticDocxBuffer(),
        family: "WORD_OOXML",
      },
      {
        ext: ".xls",
        name: "cashbook_legacy.xls",
        mime: "application/vnd.ms-excel",
        buf: buildValidSyntheticXlsBuffer(),
        family: "EXCEL_LEGACY_OLE",
      },
      {
        ext: ".xlsx",
        name: "repayment_schedule.xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buf: buildValidSyntheticXlsxBuffer(),
        family: "EXCEL_OOXML",
      },
      {
        ext: ".ppt",
        name: "credit_committee_legacy.ppt",
        mime: "application/vnd.ms-powerpoint",
        buf: buildValidSyntheticPptBuffer(),
        family: "POWERPOINT_LEGACY_OLE",
      },
      {
        ext: ".pptx",
        name: "credit_committee.pptx",
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        buf: buildValidSyntheticPptxBuffer(),
        family: "POWERPOINT_OOXML",
      },
      {
        ext: ".jpg",
        name: "client_passport.jpg",
        mime: "image/jpeg",
        buf: await buildValidSyntheticImageBuffer("jpeg", 160, 120),
        family: "IMAGE",
      },
      {
        ext: ".jpeg",
        name: "guarantor_passport.jpeg",
        mime: "image/jpeg",
        buf: await buildValidSyntheticImageBuffer("jpeg", 140, 140),
        family: "IMAGE",
      },
      {
        ext: ".png",
        name: "tricycle_chassis.png",
        mime: "image/png",
        buf: await buildValidSyntheticImageBuffer("png", 180, 120),
        family: "IMAGE",
      },
      {
        ext: ".webp",
        name: "sewing_machine_serial.webp",
        mime: "image/webp",
        buf: await buildValidSyntheticImageBuffer("webp", 180, 120),
        family: "IMAGE",
      },
    ];

    for (const item of validFormats) {
      const res = await inspectAndValidateDocumentBuffer({
        fileName: item.name,
        declaredMimeType: item.mime,
        buffer: item.buf,
      });
      expect(res.valid).toBe(true);
      expect(res.extension).toBe(item.ext);
      expect(res.formatFamily).toBe(item.family);
      expect(res.checksumSha256).toHaveLength(64);
      expect(
        verifySha256Digest(
          res.checksumSha256,
          computeSha256HexFromBuffer(item.buf)
        )
      ).toBe(true);
    }

    // 2. Reject prohibited extensions, double extensions, and path traversal
    expect(sanitizeAndValidateFilename("macro.docm").valid).toBe(false);
    expect(sanitizeAndValidateFilename("macro.xlsm").valid).toBe(false);
    expect(sanitizeAndValidateFilename("macro.pptm").valid).toBe(false);
    expect(sanitizeAndValidateFilename("spoofed.xlsm.xlsx").failureCode).toBe(
      "PROHIBITED_EXTENSION"
    );
    expect(sanitizeAndValidateFilename("../secret/file.pdf").failureCode).toBe(
      "UNSAFE_FILENAME"
    );

    // 3. Reject binary signature mismatches, truncated files, macros, XXE, ZIP bombs, oversized images, and encrypted files
    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "disguised_exe.pdf",
          declaredMimeType: "application/pdf",
          buffer: buildFakeExecutableBuffer(),
        })
      ).failureCode
    ).toBe("PROHIBITED_BINARY_SIGNATURE");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "disguised_html.jpg",
          declaredMimeType: "image/jpeg",
          buffer: buildDisguisedHtmlScriptBuffer(),
        })
      ).failureCode
    ).toBe("PROHIBITED_BINARY_SIGNATURE");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "wrong_ooxml.docx",
          declaredMimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: buildValidSyntheticXlsxBuffer(),
        })
      ).failureCode
    ).toBe("STRUCTURAL_MISMATCH");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "truncated.pdf",
          declaredMimeType: "application/pdf",
          buffer: buildTruncatedPdfBuffer(),
        })
      ).failureCode
    ).toBe("TRUNCATED_OR_CORRUPT_FILE");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "corrupt.png",
          declaredMimeType: "image/png",
          buffer: buildCorruptPngBuffer(),
        })
      ).failureCode
    ).toBe("TRUNCATED_OR_CORRUPT_FILE");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "js_action.pdf",
          declaredMimeType: "application/pdf",
          buffer: await buildPdfWithEmbeddedJavaScriptBuffer(),
        })
      ).failureCode
    ).toBe("ACTIVE_CONTENT_DETECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "vba_macro.doc",
          declaredMimeType: "application/msword",
          buffer: buildLegacyDocWithVbaMacrosBuffer(),
        })
      ).failureCode
    ).toBe("MACRO_CONTENT_DETECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "vba_project.docx",
          declaredMimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: buildDocxWithEmbeddedVbaProjectBuffer(),
        })
      ).failureCode
    ).toBe("MACRO_CONTENT_DETECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "xxe.docx",
          declaredMimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: buildDocxWithXxeEntityBuffer(),
        })
      ).failureCode
    ).toBe("EXTERNAL_ENTITY_OR_DTD_DETECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "remote_rel.docx",
          declaredMimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: buildDocxWithExternalTemplateInjectionBuffer(),
        })
      ).failureCode
    ).toBe("EXTERNAL_RELATIONSHIP_DETECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "bomb.docx",
          declaredMimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: buildHighRatioZipBombDocxBuffer(),
        })
      ).failureCode
    ).toBe("ZIP_BOMB_OR_LIMIT_EXCEEDED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "oversized.png",
          declaredMimeType: "image/png",
          buffer: await buildExcessiveDimensionPngBuffer(),
        })
      ).failureCode
    ).toBe("IMAGE_DIMENSION_LIMIT_EXCEEDED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "enc.pdf",
          declaredMimeType: "application/pdf",
          buffer: await buildEncryptedPdfBuffer(),
        })
      ).failureCode
    ).toBe("ENCRYPTED_DOCUMENT_REJECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "enc.xls",
          declaredMimeType: "application/vnd.ms-excel",
          buffer: buildEncryptedLegacyXlsBuffer(),
        })
      ).failureCode
    ).toBe("ENCRYPTED_DOCUMENT_REJECTED");

    expect(
      (
        await inspectAndValidateDocumentBuffer({
          fileName: "enc.docx",
          declaredMimeType:
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          buffer: buildEncryptedOoxmlOleWrapperBuffer(),
        })
      ).failureCode
    ).toBe("ENCRYPTED_DOCUMENT_REJECTED");

    // 4. ClamAV zINSTREAM TCP test server & Quarantine / Release / Purge lifecycle
    const clamdServer = await startLocalClamAvInstreamTestServer("CLEAN");
    try {
      const liveScanner = new ClamAvInstreamAdapter({
        enabled: true,
        host: clamdServer.host,
        port: clamdServer.port,
        timeoutMs: 1500,
      });
      const deadScanner = new ClamAvInstreamAdapter({
        enabled: true,
        host: "127.0.0.1",
        port: 1,
        timeoutMs: 250,
      });
      const pdfBuf = await buildValidSyntheticPdfBuffer();

      // CLEAN
      clamdServer.setMode("CLEAN");
      const cleanEval = await evaluateDocumentSecurityAndQuarantine({
        fileName: "clean.pdf",
        declaredMimeType: "application/pdf",
        buffer: pdfBuf,
        environmentPolicy: "PROD_QUARANTINE_UNTIL_CLEAN",
        scannerAdapter: liveScanner,
      });
      expect(cleanEval.allowedToProceed).toBe(true);
      expect(cleanEval.securityScanStatus).toBe("CLEAN");

      // INFECTED
      clamdServer.setMode("INFECTED");
      const infectedEval = await evaluateDocumentSecurityAndQuarantine({
        fileName: "infected.pdf",
        declaredMimeType: "application/pdf",
        buffer: pdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: liveScanner,
      });
      expect(infectedEval.allowedToProceed).toBe(false);
      expect(infectedEval.isQuarantined).toBe(true);
      expect(infectedEval.securityScanStatus).toBe("QUARANTINED_SUSPICIOUS");

      // SCANNER_ERROR
      clamdServer.setMode("SCANNER_ERROR");
      const errEval = await evaluateDocumentSecurityAndQuarantine({
        fileName: "error.pdf",
        declaredMimeType: "application/pdf",
        buffer: pdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: liveScanner,
      });
      expect(errEval.allowedToProceed).toBe(false);
      expect(errEval.isQuarantined).toBe(true);
      expect(errEval.securityScanStatus).toBe("QUARANTINED_UNSCANNED");

      // SCANNER_TIMEOUT
      clamdServer.setMode("SCANNER_TIMEOUT");
      const timeoutScanner = new ClamAvInstreamAdapter({
        enabled: true,
        host: clamdServer.host,
        port: clamdServer.port,
        timeoutMs: 100,
      });
      const timeoutEval = await evaluateDocumentSecurityAndQuarantine({
        fileName: "timeout.pdf",
        declaredMimeType: "application/pdf",
        buffer: pdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: timeoutScanner,
      });
      expect(timeoutEval.allowedToProceed).toBe(false);
      expect(timeoutEval.isQuarantined).toBe(true);
      expect(timeoutEval.antivirusResult?.verdict).toBe("SCANNER_TIMEOUT");

      // SCANNER_UNAVAILABLE: Dev vs Prod policy
      const devUnavail = await evaluateDocumentSecurityAndQuarantine({
        fileName: "dev_unscanned.pdf",
        declaredMimeType: "application/pdf",
        buffer: pdfBuf,
        environmentPolicy: "DEV_ALLOW_STRUCTURAL_PASS",
        scannerAdapter: deadScanner,
      });
      expect(devUnavail.allowedToProceed).toBe(true);
      expect(devUnavail.securityScanStatus).toBe("UNSCANNED_STRUCTURAL_PASS");

      const prodUnavail = await evaluateDocumentSecurityAndQuarantine({
        fileName: "prod_unscanned.pdf",
        declaredMimeType: "application/pdf",
        buffer: pdfBuf,
        environmentPolicy: "PROD_QUARANTINE_UNTIL_CLEAN",
        scannerAdapter: deadScanner,
      });
      expect(prodUnavail.allowedToProceed).toBe(false);
      expect(prodUnavail.isQuarantined).toBe(true);
      expect(prodUnavail.securityScanStatus).toBe("QUARANTINED_UNSCANNED");

      // End-to-end DB upload -> quarantine -> preview block -> authorizer approve block -> SYSTEM_ADMIN rescan & release
      clamdServer.setMode("INFECTED");
      const uploadRes = await uploadDocumentRecord(fieldA, {
        title: "Quarantined Client ID",
        category: "CLIENT_IDENTIFICATION",
        description: "Flagged by ClamAV during upload",
        fileName: "quarantined_id.pdf",
        fileType: "application/pdf",
        fileBuffer: pdfBuf,
        scannerAdapter: liveScanner,
      });
      expect(uploadRes.ok).toBe(true);
      if (!uploadRes.ok) return;
      expect(uploadRes.quarantined).toBe(true);
      expect(uploadRes.document.uploadStatus).toBe("UPLOADING");

      await confirmDocumentBinaryStorageCommitted({
        documentId: uploadRes.document.id,
        storageProvider: "LOCAL_VAULT",
        storageFileId: "local-quarantine-101",
        storageFolderId: "quarantine-malware-suspicious",
        storagePath: uploadRes.document.storagePath!,
        verifiedChecksumSha256: uploadRes.document.checksumSha256!,
      });

      const blockedPreview = await checkDocumentPreviewAndDownloadGate(fieldA, {
        documentId: uploadRes.document.id,
        mode: "PREVIEW",
      });
      expect(blockedPreview.ok).toBe(false);
      if (!blockedPreview.ok) {
        expect(blockedPreview.status).toBe(423);
      }

      const blockedCrossOffice = await checkDocumentPreviewAndDownloadGate(
        fieldB,
        {
          documentId: uploadRes.document.id,
          mode: "DOWNLOAD",
        }
      );
      expect(blockedCrossOffice.ok).toBe(false);
      if (!blockedCrossOffice.ok) {
        expect(blockedCrossOffice.status).toBe(403);
      }

      const blockedApprove = await mutateDocumentByAuthorizerOrAdmin(auth1, {
        documentId: uploadRes.document.id,
        decision: "APPROVE",
        remarks: "Trying to approve quarantined file",
      });
      expect(blockedApprove.ok).toBe(false);
      if (!blockedApprove.ok) {
        expect(blockedApprove.status).toBe(409);
      }

      const nonAdminRelease = await manageQuarantinedDocumentByAdmin(auth1, {
        documentId: uploadRes.document.id,
        operation: "RESCAN_AND_RELEASE",
        remarks: "Authorizer trying to release quarantine",
        fileBuffer: pdfBuf,
        scannerAdapter: liveScanner,
      });
      expect(nonAdminRelease.ok).toBe(false);
      if (!nonAdminRelease.ok) {
        expect(nonAdminRelease.status).toBe(403);
      }

      // Admin release fails while scanner still returns INFECTED
      const infectedRelease = await manageQuarantinedDocumentByAdmin(sysAdmin, {
        documentId: uploadRes.document.id,
        operation: "RESCAN_AND_RELEASE",
        remarks: "Still infected",
        fileBuffer: pdfBuf,
        scannerAdapter: liveScanner,
      });
      expect(infectedRelease.ok).toBe(false);
      if (!infectedRelease.ok) {
        expect(infectedRelease.status).toBe(422);
      }

      // Switch ClamAV test server to CLEAN -> SYSTEM_ADMIN release succeeds
      clamdServer.setMode("CLEAN");
      const cleanRelease = await manageQuarantinedDocumentByAdmin(sysAdmin, {
        documentId: uploadRes.document.id,
        operation: "RESCAN_AND_RELEASE",
        remarks: "Verified CLEAN by ClamAV rescan.",
        fileBuffer: pdfBuf,
        scannerAdapter: liveScanner,
      });
      expect(cleanRelease.ok).toBe(true);
      if (cleanRelease.ok) {
        expect(cleanRelease.document.isQuarantined).toBe(false);
        expect(cleanRelease.document.securityScanStatus).toBe("CLEAN");
      }
      expect(loadDatabaseState().auditLogs[0]?.action).toBe(
        "QUARANTINE_RELEASED"
      );

      const allowedPreview = await checkDocumentPreviewAndDownloadGate(fieldA, {
        documentId: uploadRes.document.id,
        mode: "PREVIEW",
        environmentPolicyOverride: "PROD_QUARANTINE_UNTIL_CLEAN",
      });
      expect(allowedPreview.ok).toBe(true);
    } finally {
      await clamdServer.close();
    }
  });
});
