# Implementation Record: VMV Firebase Single-Collection (`vmv_units`) Persistence

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Status:** Implemented & Verified Locally (`typecheck`, `23/23` test files / `157/157` tests, `lint`, `build`). Live Firebase Console configuration, rules/index deployment, and production verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original prompt supplied for this task:

````markdown
# Implement VMV Firebase — One Collection, One Document Per Unit

Implement Firebase Firestore persistence for VMV in the existing `vastally` Next.js application.

The objective is to manage VMV units and their UnitAdmins using one Firestore collection and one document per unit.

Yet Vast Auth remains the sole identity and authentication provider. Firebase is only the VMV application data layer.

## 1. Mandatory architecture

Use exactly one Firestore collection:

`vmv_units`

Use exactly one document per unit.

Every document represents one VMV unit. All information belonging to that unit must be stored in that same document.

Do not create:

- Separate UnitAdmin collections.
- Separate UnitAdmin assignment collections.
- Separate application collections.
- Separate slug-index collections.
- Separate platform-settings collections.
- Separate audit-log collections.
- Separate session-revocation collections.
- Multiple document types or record types.
- A `recordType` discriminator.
- Child documents for unit-related information.

There is no separate Unit Application entity or application workflow.

A unit's lifecycle is represented by its own `status` field. For example, a unit can be `PENDING`, `ACTIVE`, `SUSPENDED`, or `REJECTED`, depending on the existing business requirements.

Do not create application-specific fields, application arrays, application records, or application collections.

## 2. Inspect before implementing

First inspect:

- Existing Firebase initialization and database registry.
- Existing VMV stores, services, types, and API routes.
- Yet Vast Auth integration and session validation.
- Existing VMV Admin and UnitAdmin interfaces.
- Existing unit provisioning and per-unit data storage.
- Existing Firestore rules, indexes, and environment configuration.
- Previous VMV architecture and implementation documentation.

Reuse existing implementations wherever possible.

This is an incremental enhancement, not an architectural rewrite.

Preserve existing unit IDs, slugs, assignments, provisioning states, storage configuration, and per-unit data.

Do not replace working functionality or refactor unrelated modules.

## 3. Firebase configuration

Use the Firebase project created under the YetVastSolutions organization.

Use Firebase Admin SDK exclusively for server-side Firestore operations.

Use these environment variables:

- `VMV_FIREBASE_PROJECT_ID`
- `VMV_FIREBASE_CLIENT_EMAIL`
- `VMV_FIREBASE_PRIVATE_KEY`

Support `GOOGLE_APPLICATION_CREDENTIALS` only if compatible with the existing deployment environment.

Requirements:

- Keep credentials server-side.
- Normalize private-key newline characters.
- Initialize Firebase Admin through a singleton.
- Avoid duplicate Firebase app initialization.
- Do not expose Admin SDK functionality to client components.
- Do not introduce Firebase Authentication.
- Initialize Firebase lazily when persistence is required.
- Do not introduce an in-memory production fallback.
- Avoid conflicts with Firebase configuration belonging to other Yet Vast Solutions applications.

**Critical:** Firebase must not become a prerequisite for Yet Vast Auth login or session issuance. Missing Firebase configuration or a Firestore outage must not independently invalidate a valid Yet Vast Auth session.

## 4. Single unit document structure

Use `vmv_units` as the only VMV central control-plane collection.

Each document represents one unit.

Use the existing unit ID as the Firestore document ID wherever compatible with the current implementation.

Suggested document structure:

### Unit information

- `unitId`
- `name`
- `displayName`
- `slug`
- `description`
- `contact`
- `branding`
- `theme`
- `features`
- `status`
- `provisioningState`
- `storageConfig`
- `createdAt`
- `updatedAt`
- `createdByYvUserId`
- `updatedByYvUserId`

### UnitAdmin information

Store UnitAdmin assignments inside the same unit document.

Suggested structure:

`unitAdmins: []`

Each entry should contain:

- `yvUserId`
- `email`
- `displayName`
- `status`
- `assignedAt`
- `assignedByYvUserId`
- `updatedAt`

Requirements:

- A unit can have any number of UnitAdmins.
- The same UnitAdmin can be assigned to any number of units.
- Use verified Yet Vast Auth `yvUserId` as the identity.
- Do not create separate UnitAdmin identity documents.
- Do not use email as the primary identity key.
- Prevent duplicate UnitAdmin assignments within a unit.
- Suspending or removing an assignment from one unit must not affect assignments to other units.
- Preserve the same `yvUserId` across all units.

### Other unit-specific configuration

Keep unit-specific settings inside the same unit document, using existing configuration structures where possible.

Examples:

- Branding
- Theme
- Feature configuration
- Contact details
- Unit-specific operational settings
- Existing storage configuration

Do not introduce separate collections or unrelated nested entities.

## 5. Unit status and lifecycle

The unit's `status` field represents its lifecycle.

Inspect the existing VMV lifecycle implementation and preserve its established status values and transitions.

If the existing implementation does not cover all required states, use an appropriate status model such as:

- `PENDING` — Unit created but awaiting approval or activation.
- `ACTIVE` — Unit approved and operational.
- `SUSPENDED` — Unit temporarily disabled.
- `REJECTED` — Unit creation or activation request rejected.

Do not create a separate application status or application entity.

Use `provisioningState` only for technical provisioning progress, not business approval status.

Keep business lifecycle and technical provisioning state distinct:

- `status`: business lifecycle of the unit.
- `provisioningState`: technical setup and provisioning progress.

Preserve existing provisioning and approval behavior wherever implemented.

## 6. Many-to-many UnitAdmin relationship

The data model must support:

- One unit having multiple UnitAdmins.
- One UnitAdmin managing multiple units.

Since all UnitAdmin assignments are stored inside their respective unit documents:

- Assigning a UnitAdmin updates that unit's `unitAdmins` array.
- Removing or suspending an assignment updates only that unit's document.
- Retrieving a UnitAdmin's assigned units queries `vmv_units` for documents containing their `yvUserId` in `unitAdmins`.
- Retrieving a unit's UnitAdmins reads its `unitAdmins` field.

Do not create a separate assignment collection or global UnitAdmin identity collection.

Yet Vast Auth remains responsible for canonical user identity.

## 7. Yet Vast Auth integration

Yet Vast Auth is the sole identity provider.

Use the existing trusted integration to obtain and verify:

- `yvUserId`
- Email
- Display name
- Trusted application role or administrative claims, where applicable.

Requirements:

1. Never trust `yvUserId`, role, or authorization claims submitted by the browser.
2. Never allow a client to impersonate another user by modifying request payloads.
3. Do not introduce Firebase Authentication.
4. Do not require UnitAdmins or Seekers to have Firebase accounts.
5. Do not require UnitAdmins or Seekers to have GitHub accounts.
6. Preserve existing Yet Vast Auth session and account-switching behavior.
7. Do not modify the working login flow.

A UnitAdmin entry must be created only using a verified Yet Vast Auth identity.

## 8. Role-based access control

Use the existing canonical roles:

- `VMV_ADMIN`
- `UNIT_ADMIN`
- `SEEKER`

### VMV_ADMIN

VMV Admin can:

- List and search all units.
- Create units.
- View and modify any unit.
- Change unit status according to permitted lifecycle transitions.
- Suspend and reactivate units.
- Add, update, suspend, or remove UnitAdmins in any unit.
- Access existing administrative functionality.

Determine VMV Admin privileges through trusted Yet Vast Auth claims or the existing server-side administrator allowlist.

### UNIT_ADMIN

UnitAdmin can:

- View only units where their verified `yvUserId` exists in the unit's `unitAdmins` array with active status.
- Manage permitted details of assigned units.
- Use existing unit-specific functionality.

UnitAdmin cannot:

- List all VMV units.
- Discover unassigned units.
- View or modify another unit.
- Assign themselves to another unit.
- Add, remove, or modify other UnitAdmins unless explicitly authorized by an existing business rule.
- Modify protected unit identifiers, lifecycle status, provisioning configuration, or storage configuration.
- Access platform administration functionality.

Enforce authorization server-side on every request.

### SEEKER

A Seeker must not receive VMV Admin or UnitAdmin privileges.

Preserve existing Seeker functionality.

## 9. VMV Admin interfaces

Implement or update existing VMV Admin interfaces.

### Unit management

VMV Admin must be able to:

- List and search all units.
- Create units.
- View unit details.
- Edit permitted unit details.
- Change unit status.
- Suspend and reactivate units.
- View UnitAdmins assigned to each unit.

The unit creation and approval lifecycle must operate on the same unit document.

Do not create a separate application submission or approval workflow.

### UnitAdmin management

VMV Admin must be able to:

- Find existing Yet Vast Auth users through an existing trusted lookup mechanism, if available.
- Assign a user to a unit.
- Assign the same user to multiple units.
- Assign multiple users to the same unit.
- View and manage UnitAdmin assignments.
- Suspend, reactivate, or remove an assignment.

All changes must update the corresponding unit document's `unitAdmins` array.

Do not invent a new Yet Vast Auth user lookup API. Inspect the existing integration first. If no suitable lookup exists, report the gap.

## 10. UnitAdmin experience

After authentication:

1. Resolve the verified `yvUserId`.
2. Query `vmv_units` for documents whose `unitAdmins` array contains that identity with active status.
3. Display only those units.
4. If the user has one assigned unit, provide direct access.
5. If the user has multiple assigned units, provide a unit selection experience.
6. If the user has no active assignments, do not grant UnitAdmin access.

For every unit request:

- Verify the Yet Vast Auth session.
- Resolve the trusted identity.
- Verify the active UnitAdmin entry in the requested unit document.
- Authorize the requested operation.
- Only then access or modify unit data.

An unassigned UnitAdmin requesting a unit must receive `403 Forbidden`, even if they know its ID or slug.

Do not rely on frontend filtering for authorization.

## 11. Unit creation and updates

When creating a unit:

- Create one document in `vmv_units`.
- Initialize all required unit information and configuration fields.
- Initialize `unitAdmins` as an empty array unless the existing creation workflow assigns an administrator.
- Set the initial `status` according to the existing unit lifecycle.
- Initialize `provisioningState` according to the existing provisioning workflow.

When updating a unit:

- Update the existing unit document.
- Do not create additional documents for related unit information.
- Use transactions or atomic updates where concurrent changes could otherwise overwrite UnitAdmin assignments or other fields.
- Prevent duplicate slugs.
- Preserve unrelated fields during partial updates.

Use server-side field allowlists for UnitAdmin updates.

## 12. Firestore security

Because Firebase Admin SDK bypasses Firestore Security Rules:

- Enforce all authorization in the server-side application.
- Never expose Admin SDK operations to the browser.
- Restrict direct client access to `vmv_units`.
- Configure restrictive Firestore rules.
- Do not assume Firestore Security Rules replace application-level RBAC.

## 13. Document size and operational limits

All unit information belongs in one unit document.

Inspect actual data volume and Firestore's document-size and transaction limits before implementation.

Do not silently introduce child documents or additional collections to work around limits.

If the expected unit data could exceed Firestore's document-size limit, explain the concrete limitation and propose a solution for approval before changing the required data model.

For normal VMV unit administration, keep the document structure simple and avoid unnecessary duplicated data.

## 14. Migration and compatibility

Before changing persistence:

1. Inspect existing Firestore collections and document structures.
2. Identify existing unit records, UnitAdmin assignments, and provisioning data.
3. Map existing data into the single unit document structure where necessary.
4. Preserve existing unit IDs, slugs, assignments, statuses, storage configuration, and provisioning state.
5. Make migrations idempotent.
6. Do not delete or overwrite existing data.
7. Do not migrate unrelated application data.
8. Do not introduce application-specific entities or collections.

Do not introduce additional VMV collections.

## 15. Critical login and session invariant

Firebase must not become a dependency of Yet Vast Auth login or session issuance.

Preserve the recently fixed login behavior.

Specifically:

- A user must be able to authenticate through Yet Vast Auth without VMV Firestore being available.
- Firebase initialization must happen only when a VMV persistence operation requires it.
- Missing Firebase configuration must not cause Yet Vast Auth login to fail.
- A Firestore outage must not independently invalidate a valid Yet Vast Auth session.
- VMV persistence operations may return an appropriate persistence error when Firestore is unavailable.
- Do not change authentication ownership or session-cookie behavior.
- Do not regress cross-origin Yet Vast Auth integration or account-switching behavior.

## 16. Testing requirements

Use generated test identities and unit data. Do not hardcode real user names, emails, or production IDs.

Test:

### Identity

- UnitAdmin identity comes from verified Yet Vast Auth.
- Client cannot submit another user's `yvUserId`.
- Client cannot elevate their role.
- The same identity works across multiple unit documents.

### UnitAdmin assignments

- One unit can have multiple UnitAdmins.
- One UnitAdmin can manage multiple units.
- Duplicate assignments are prevented.
- Suspending or removing one assignment does not affect assignments in other unit documents.
- Updating one UnitAdmin entry does not overwrite other UnitAdmin entries.

### Unit lifecycle

- Unit creation creates one document.
- Unit status transitions persist correctly.
- Approval, rejection, suspension, and reactivation operate on the unit's `status` field.
- `provisioningState` remains independent of business lifecycle status.

### Authorization

- VMV Admin can list all units.
- UnitAdmin sees only assigned units.
- UnitAdmin cannot list all units.
- UnitAdmin cannot view or modify unassigned units.
- UnitAdmin cannot modify protected fields.
- Seeker cannot access administrative operations.
- Suspended and removed assignments do not grant access.

### Persistence

- Unit creation and updates persist correctly.
- UnitAdmin assignments are stored inside the correct unit document.
- Duplicate slugs are rejected safely.
- Concurrent updates do not accidentally overwrite UnitAdmin arrays or unrelated unit fields.
- Existing unit data and provisioning behavior remain intact.
- No additional VMV Firestore collections are introduced.

### Login regression

- Yet Vast Auth login works when Firebase is not configured.
- Yet Vast Auth session issuance works when Firestore is unavailable.
- VMV persistence operations correctly report Firebase configuration or connectivity failures.

## 17. Final verification

After implementation:

1. Run relevant test suites.
2. Run TypeScript checks.
3. Run linting.
4. Run the production build.
5. Verify Firestore rules and indexes.
6. Inspect the final diff for unrelated changes.
7. Confirm `vmv_units` is the only VMV central control-plane collection.
8. Confirm there is exactly one document per unit.
9. Confirm all unit-related information is stored in that unit document.
10. Confirm there are no application entities, application fields, record types, or separate VMV collections.
11. Confirm Yet Vast Auth login remains independent of Firebase.

Provide an implementation report containing:

- Files created or modified.
- Existing architecture reused.
- Final unit document schema.
- UnitAdmin assignment implementation.
- Unit lifecycle and status implementation.
- Authorization behavior.
- Required Firebase environment variables.
- Indexes and rules changed.
- Migration requirements, if any.
- Tests and build results.
- Remaining manual Firebase Console configuration.

Do not claim a test, deployment, or Firebase configuration succeeded unless it was actually performed and verified.

**Final architectural requirement: One Firestore collection (`vmv_units`), one document per unit, one document structure. All unit information, including UnitAdmins and unit lifecycle status, belongs in that unit's document. No applications, separate collections, record types, or child documents.**
````

### Defined Scope & Acceptance Criteria
- Single Firestore control-plane collection: `vmv_units` (one document per unit keyed by `unitId`).
- Zero separate UnitAdmin, slug-index, idempotency, application, settings, audit-log, or session-revocation collections, and zero `recordType` discriminators or child documents.
- Dedicated server-side VMV Firebase Admin SDK singleton initialized lazily from `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, `VMV_FIREBASE_PRIVATE_KEY` (with optional `GOOGLE_APPLICATION_CREDENTIALS` fallback), isolated from unrelated `FIREBASE_*` variables.
- Yet Vast Auth remains sole identity/auth provider; login/session issuance never require Firebase.
- Many-to-many UnitAdmin assignments embedded inside `vmv_units/{unitId}.unitAdmins[]`, with duplicate prevention and atomic transactions.
- Distinct business `status` lifecycle vs technical `provisioningState`.
- Strict server-side RBAC across `VMV_ADMIN`, `UNIT_ADMIN`, and `SEEKER`.

---

## Part B — Initial Repository Findings

1. **Multi-Collection Control Plane (Pre-Implementation Gap):**
   - `lib/db/firestore-vmv-store.ts` previously created and queried **5 separate Firestore collections**: `vmv_units`, `vmv_unit_slug_index`, `vmv_unit_admins`, `vmv_revoked_sessions`, and `vmv_unit_idempotency`.
2. **Firebase Environment Variable Coupling:**
   - `lib/db/firebase-registry.ts` and `lib/db/index.ts` read generic `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` on the default `[DEFAULT]` Firebase Admin app instead of VMV-scoped `VMV_FIREBASE_*` variables and a named singleton app.
3. **Global Session Revocation Side Effect on UnitAdmin Removal:**
   - `services/vmv-platform.service.ts` called `revokeAllUserSessionsBefore(prev.yvUserId, "unit_admin_removed")` unconditionally when removing an email from a unit, which could disrupt a multi-unit UnitAdmin's active session on other units.
4. **Unit Lifecycle & Admin API Gaps:**
   - `UnitStatus` had `PENDING_SETUP | ACTIVE | SUSPENDED | ARCHIVED` (missing `PENDING` and `REJECTED`).
   - There were no dedicated VMV Admin API routes for lifecycle status transitions or per-unit embedded UnitAdmin management, and `VmvUnitsListClient` lacked search/status filtering.
   - `updateUnitByUnitAdmin()` blocked `role`, `platformRole`, `assignedUnitIds`, and `targetUnitId`, but did not explicitly reject attempts to mutate `status`, `provisioningState`, `dataStoreConfig`, `storageConfig`, `unitAdmins`, or `idempotencyKey`.
5. **Yet Vast Auth User Lookup Gap (Inspected `@yetvast/auth/dist/**/*.d.ts`):**
   - `@yetvast/auth` does **not** expose a consumer-app HTTP user directory/search API. `getUserById` exists only on the central auth server's internal persistence contract. Per Section 9, no fake lookup API was invented.
6. **Preserved Working Architecture:**
   - OAuth PKCE flow (`lib/auth/oauth.ts`, `lib/auth/session.ts`, `app/api/auth/callback/route.ts`), Firebase-independent login guards (`isVmvControlPlanePersistenceConfigured()` in `lib/db/index.ts`, `lib/auth/rbac.ts`, `lib/auth/revocation.ts`), GitHub central storage provisioning (`lib/github/github-storage.ts`), and per-unit data plane (`getUnitDataPlane()`) were already clean and were reused.
7. **Firestore Document Size Check:**
   - Each `vmv_units/{unitId}` document stores unit metadata, configuration, and `unitAdmins[]` (~1–5 KB typical, comfortably below Firestore's 1 MiB document limit; binary selection images are stored in central GitHub storage with only paths/URLs referenced in Firestore).

---

## Part C — Implementation Report

### Files Created
1. [lib/db/vmv-unit-normalizer.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/vmv-unit-normalizer.ts) — Shared normalization, `unitAdmins[]` ↔ `UnitAdminAssignmentRecord` projection, duplicate-safe upsert helper, and derived index-array computation (`unitAdminEmails`, `unitAdminYvUserIds`, `activeUnitAdminYvUserIds`).
2. [app/api/vmv-admin/units/[unitId]/status/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/%5BunitId%5D/status/route.ts) — `PATCH` endpoint for VMV Admin unit lifecycle `status` transitions.
3. [app/api/vmv-admin/units/[unitId]/admins/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/%5BunitId%5D/admins/route.ts) — `GET`, `POST`, `PATCH`, `DELETE` endpoints for VMV Admin management of embedded `unitAdmins[]` inside `vmv_units/{unitId}`.
4. [components/vmv/UnitLifecycleAndAdminsPanel.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitLifecycleAndAdminsPanel.tsx) — VMV Admin UI panel for lifecycle status controls and embedded UnitAdmin assignment management.
5. [firestore.indexes.json](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.indexes.json) — Single-field index overrides for `vmv_units` (`slug`, `idempotencyKey`, `unitAdminYvUserIds`, `unitAdminEmails`).
6. [tests/vmv-firebase-single-collection.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-firebase-single-collection.test.ts) — Tests proving single-collection access (`vmv_units` only), env isolation, many-to-many UnitAdmins, concurrency safety, lifecycle transitions, and strict RBAC.
7. [docs/implementation/2026-12-22-vmv-firebase-single-collection.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-22-vmv-firebase-single-collection.md) — This implementation record.

### Files Modified
1. [types/vmv.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/vmv.ts) — Added `PENDING` and `REJECTED` to `UnitStatus`; added `UnitAdminEntry`, `UnitContactConfig`, `UnitBrandingConfig`, `ManageUnitAdminInput`, `UpdateUnitStatusInput`, and embedded fields on `UnitRecord`.
2. [lib/db/firebase-registry.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firebase-registry.ts) — Added named lazy singleton app `vmv-control-plane`, `hasVmvServiceAccountEnv()`, `hasPartialVmvServiceAccountEnv()`, `hasVmvFirebaseConfig()`, `getVmvControlPlaneApp()`, and `getVmvFirestore()`. Reads `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, `VMV_FIREBASE_PRIVATE_KEY` (and optional `VMV_FIREBASE_DATABASE_ID` / `GOOGLE_APPLICATION_CREDENTIALS`), normalizing private-key newlines and isolating from unrelated `FIREBASE_*` variables.
3. [lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts) — Wired `isVmvControlPlanePersistenceConfigured()` and production `getVmvControlPlaneStore()` to `hasVmvFirebaseConfig()` (fail-closed `503 FIRESTORE_UNAVAILABLE` in production; zero in-memory fallback).
4. [lib/db/vmv-types.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/vmv-types.ts) — Added `unitId?` parameter to `claimUnitAdminAssignment()` and optional `removeUnitAdminFromUnit?()`.
5. [lib/db/firestore-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-vmv-store.ts) — Rewritten to touch **only** `vmv_units` (one document per unit). Uses Firestore transactions for atomic unit creation, slug uniqueness, updates, UnitAdmin upsert/claim/remove, and idempotency lookup without separate collections or `recordType`. `saveSessionRevocation` is a no-op with a one-time warning and `getSessionRevocation` returns `null` (no `vmv_revoked_sessions` collection created).
6. [lib/db/in-memory-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-vmv-store.ts) — Mirrors single-collection embedded `unitAdmins[]` semantics for unit tests/dev; folds legacy snapshot `unitAdmins` into owning unit docs on import.
7. [lib/db/local-file-db.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/local-file-db.ts) — Forwarded `unitId` on `claimUnitAdminAssignment` and exposed `removeUnitAdminFromUnit`.
8. [lib/test-data/environment.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/test-data/environment.ts) — Added `VMV_FIREBASE_*` checks to production-safety guards.
9. [lib/auth/rbac.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/rbac.ts) — Passed `resolved.unitId` to `claimUnitAdminAssignment`; blocked `REJECTED` units in `assertUnitAdminAccess`.
10. [lib/vmv/unit-resolver.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-resolver.ts) — Initialized `unitAdmins`, `unitAdminYvUserIds`, `activeUnitAdminYvUserIds`, and `createdByYvUserId` on legacy default descriptor; added `REJECTED` message in `assertUnitActiveForSeeker`.
11. [services/vmv-platform.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/vmv-platform.service.ts) — Added lifecycle transition validation (`ALLOWED_UNIT_STATUS_TRANSITIONS`), `transitionUnitStatus()`, `listUnitAdminsForUnit()`, `addOrAssignUnitAdmin()`, `updateUnitAdminAssignment()`, and `removeUnitAdmin()`; guarded global session revocation so removing an admin from one unit never disrupts active sessions for other units; expanded `PROTECTED_UNIT_ADMIN_UPDATE_FIELDS` allowlist; preserved `SUSPENDED`/`REJECTED`/`ARCHIVED` status during technical provisioning; populated `description`, `contact`, `branding`, `createdByYvUserId`, `updatedByYvUserId`.
12. [app/api/vmv-admin/units/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/route.ts) — Added optional `?q=` search and `?status=` filtering to `GET`.
13. [app/vmv-admin/editunit/[unitId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/%5BunitId%5D/page.tsx) — Rendered `<UnitLifecycleAndAdminsPanel initialUnit={unit} />`.
14. [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx) — Added search box, status filter dropdown, and `PENDING`/`REJECTED` badge styles.
15. [firestore.rules](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.rules) — Added explicit `match /vmv_units/{unitId} { allow read, write: if false; }`.
16. [.env.example](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/.env.example) — Documented `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, `VMV_FIREBASE_PRIVATE_KEY`, and optional `VMV_FIREBASE_DATABASE_ID`.
17. [tests/login-without-firebase.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/login-without-firebase.test.ts) — Deleted `VMV_FIREBASE_*` in test setup; created `unit_demo_1` before saving its embedded UnitAdmin assignment.
18. [tests/unit-creation-lifecycle.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/unit-creation-lifecycle.test.tsx) — Deleted `VMV_FIREBASE_*` in production fail-closed test; passed `NextRequest` to `unitsGet`.
19. [tests/vmv-platform.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-platform.test.ts) — Passed `NextRequest` to `unitsGet` calls to match Next.js App Router signature.

### Security & Architectural Verification
- Confirmed via repository-wide search across `app/`, `components/`, `lib/`, `services/`, and `types/` that **zero runtime references** remain to `vmv_unit_slug_index`, `vmv_unit_admins`, `vmv_unit_idempotency`, `vmv_revoked_sessions`, or `recordType` (only two JSDoc comments explaining they are not created).
- Direct browser access to `vmv_units` is denied in `firestore.rules`; Admin SDK is never imported in client components.
- Yet Vast Auth login/session flow remains completely independent of VMV Firebase configuration.

---

## Part D — Verification

All checks ran after the final edit (`2026-12-22`):

1. **TypeScript Typecheck (`npm.cmd run typecheck` → `tsc --noEmit`):** **PASSED** (`TYPECHECK_EXIT=0`, 0 errors).
2. **Automated Test Suite (`npm.cmd test` → `vitest run`):** **PASSED** (`TEST_EXIT=0`) — **23 passed (23) test files, 157 passed (157) tests, 0 failed, Duration 17.00s**.
   - Includes `tests/vmv-firebase-single-collection.test.ts` (5/5 passed) verifying strictly `vmv_units` access, `VMV_FIREBASE_*` env isolation, many-to-many UnitAdmins, concurrent updates, lifecycle transitions vs `provisioningState`, and RBAC.
   - Includes `tests/login-without-firebase.test.ts` (3/3 passed) verifying zero Firebase calls during Yet Vast Auth login/logout/session resolution in production mode with all `VMV_FIREBASE_*` and `FIREBASE_*` vars absent.
3. **ESLint (`npm.cmd run lint` → `next lint`):** **PASSED** (`LINT_EXIT=0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings).
4. **Production Build (`npm.cmd run build` → `next build`):** **PASSED** (`BUILD_EXIT=0`, Next.js 15.1.11, including `/api/vmv-admin/units/[unitId]/admins` and `/api/vmv-admin/units/[unitId]/status`).
5. **Not Yet Verified Live:** Real Cloud Firestore connectivity, rule/index deployment, and production login/unit CRUD against the YetVastSolutions Firebase project were **not** executed in this local environment.

---

## Part E — Remaining Work

1. **Manual Firebase Console & Deployment Configuration:**
   - Create/confirm a service account in the YetVastSolutions VMV Firebase project with Firestore Admin permissions.
   - Configure server-only environment variables in Vercel / deployment environment:
     - `VMV_FIREBASE_PROJECT_ID`
     - `VMV_FIREBASE_CLIENT_EMAIL`
     - `VMV_FIREBASE_PRIVATE_KEY`
     - Optional: `VMV_FIREBASE_DATABASE_ID` (if not using `(default)`).
   - Deploy `firestore.rules` and `firestore.indexes.json` to the VMV Firebase project (`firebase deploy --only firestore:rules,firestore:indexes`).
2. **Legacy Firestore Data Migration (If Existing Units Exist):**
   - Inspect whether any production documents currently exist in legacy `vmv_unit_admins`, `vmv_unit_slug_index`, or `vmv_unit_idempotency` collections. If so, run a one-time idempotent migration script to fold legacy `vmv_unit_admins` entries into each unit's `vmv_units/{unitId}.unitAdmins[]` array and recompute `unitAdminEmails`, `unitAdminYvUserIds`, and `activeUnitAdminYvUserIds`. (Read-side hydration from `unitAdminEmails` is already built into `normalizeUnitDocument`.)
3. **Known Platform Gaps / Limitations:**
   - `@yetvast/auth` does not expose a consumer-app HTTP user lookup/search endpoint; UnitAdmins are currently assigned by email (binding to verified `yvUserId` on first Yet Vast Auth sign-in) or explicit verified `yvUserId`.
   - Because VMV Firestore strictly forbids a separate `vmv_revoked_sessions` collection, persistent cross-instance session-ID revocation on sign-out is not stored in Firestore; UnitAdmin suspension/removal takes effect live against `vmv_units/{unitId}.unitAdmins` on every request.
4. **Recommended Next Steps:**
   - Verify live unit creation, status transitions, embedded UnitAdmin management, and Firebase-independent login after deploying to staging/production.
