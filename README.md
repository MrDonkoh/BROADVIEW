# BROADVIEW — Lending Management Platform

**BROADVIEW** is a multi-tenant SaaS platform for microfinance and small-loans organisations in Ghana. Each customer signs up, pays via Paystack, and gets its own isolated, brandable workspace — clients, loans, repayments, documents, staff and reporting, all in one place.

It is built with **Next.js (App Router) + TypeScript**, **Tailwind CSS**, **Postgres** (one database per tenant), and **Progressive Web App (PWA)** support for Android, iOS, and desktop workstations.

This codebase started as a derivative of GRIMS, a single-tenant platform built for a specific lender, de-identified and generalised into a standalone multi-tenant product.

---

## 1. Key Architectural & Security Features

- **Mandatory Login Gate & Zero Public Registration**:
  - Unauthenticated requests to `/` or `/dashboard` are redirected to `/login` by edge middleware (`src/middleware.ts`) and server session guards (`src/lib/server/auth-guard.ts`).
  - Public self-registration is strictly disabled (`publicRegistrationEnabled: false`). Only a System Administrator can create staff accounts; new tenant workspaces are provisioned automatically after payment.
- **Corporate Username-to-Internal-Identity Mapping**:
  - Employees sign in with corporate usernames (e.g., `sysadmin`, `authorizer.one`, `dist.admin.a`) mapped to internal identities (`{username}@auth.broadview.internal`).
  - Plaintext passwords are **never** stored alongside user records — only salted password hashes.
  - Newly created or administrator-reset accounts receive a cryptographic temporary password and must complete password rotation on first login (`mustChangePassword: true`).
- **Configurable Organisational Hierarchy**:
  - A Head Office (`REG-HQ`) and up to six branch/district offices (`DIST-A`..`DIST-F`) ship as a starting layout; a System Administrator can create and configure additional offices dynamically.
- **Five System Roles & Three Individually Identifiable Regional Authorizers**:
  1. `SYSTEM_ADMIN` — System Administrator
  2. `REGIONAL_AUTHORIZER` — Three individually identifiable seats with cross-office authority to approve, edit, reject, request corrections, and soft-delete documents across all branch offices.
  3. `DISTRICT_ADMIN` — Branch Administrator (isolated to assigned `officeId`)
  4. `ACCOUNTS_OFFICER` — Accounts Officer (isolated to assigned `officeId`)
  5. `FIELD_OFFICER` — Branch/Field Officer (isolated to assigned `officeId`)
- **Immutable Audit Logging (`auditLogs`)**:
  - Records successful/failed logins, suspended login blocks, staff creation, account suspension/activation, password changes/resets, document uploads, authorizations, and permission changes with `before` and `after` metadata.
- **Progressive Web App (PWA)**:
  - Includes Web App Manifest (`src/app/manifest.ts`, `public/manifest.json`), vector & raster icons (`public/icons/`), Service Worker (`public/sw.js`), and Offline Application Shell (`/offline`) without offline financial transactions.

---

## 2. Installation & Local Development

```bash
# 1. Copy environment variables template
cp .env.example .env.local

# 2. Install dependencies
npm install

# 3. Run the automated acceptance & security test suite
npm test

# 4. Start the development server
npm run dev
```

Open `http://localhost:3000` — you will be directed to `/login`.

---

## 3. Development Demonstration Accounts

All demonstration data is explicitly labelled as **fictional development data**. You can click any account card on the `/login` page to autofill credentials:

| Role / Scenario | Username | Password | Assigned Office |
|---|---|---|---|
| **System Administrator** | `sysadmin` | `GrimsAdmin#2026` | Head Office (`REG-HQ`) |
| **Regional Authorizer #1** | `authorizer.one` | `GrimsAuth1#2026` | Head Office (`REG-HQ`) |
| **Regional Authorizer #2** | `authorizer.two` | `GrimsAuth2#2026` | Head Office (`REG-HQ`) |
| **Regional Authorizer #3** | `authorizer.three` | `GrimsAuth3#2026` | Head Office (`REG-HQ`) |
| **District Office A Admin** | `dist.admin.a` | `GrimsDistA#2026` | District Office A (`DIST-A`) |
| **District Office A Accounts Officer** | `accounts.a` | `GrimsAccA#2026` | District Office A (`DIST-A`) |
| **District Office A Field Officer** | `field.a` | `GrimsFieldA#2026` | District Office A (`DIST-A`) |
| **District Office B Admin** | `dist.admin.b` | `GrimsDistB#2026` | District Office B (`DIST-B`) |
| **First-Login Temporary Password User** | `new.officer.a` | `TempPass#9026` | District Office A (`DIST-A` — forces password change) |
| **Suspended Staff Account** | `suspended.staff` | `GrimsSusp#2026` | District Office B (`DIST-B` — blocks sign-in & logs audit) |
