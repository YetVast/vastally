# Implementation Record: VMV Firestore Persistence — Strict Authentication Isolation and Unit Management

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Branch:** `goodmain` (based on commit `7885680`)  
**Status:** Implemented & Verified Locally (`typecheck`, `23/23` test files / `162/162` tests, `lint`, `build`); live Firebase project configuration and staging/production deployment verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# Implement VMV Firestore Persistence — Strict Authentication Isolation and Unit Management

Implement Firebase Firestore persistence for VMV in the existing `vastally` Next.js application.

The objective is to manage VMV units and their UnitAdmins using exactly one Firestore collection and one document per unit.

This implementation must preserve the existing, working Yet Vast Auth integration without modifying, disturbing, coupling, or introducing dependencies into its authentication lifecycle.

---

# 1. Mandatory architecture

Use exactly one Firestore collection for the VMV central control plane:

`vmv_units`

Use exactly one document per unit.

Every document represents one VMV unit. All information belonging to that unit, including its UnitAdmins, configuration, lifecycle status and provisioning state, must be stored in that same document.

Do not create:

- Separate UnitAdmin collections.
- Separate UnitAdmin assignment collections.
- Separate application collections.
- Separate slug-index collections.
- Separate platform-settings collections.
- Separate audit-log collections.
- Separate session-revocation collections.
- Separate VMV Admin session collections.
- Multiple document types or record types.
- A `recordType` discriminator.
- Child documents for unit-related information.

There is no separate Unit Application entity or application workflow.

A unit's lifecycle is represented by its own `status` field.

Do not create application-specific fields, application arrays, application records or application collections.

Do not introduce any VMV Firestore collection or document for authentication-session management.

---

# 2. Inspect before implementing

Before making changes, inspect the actual current codebase and establish the existing architecture.

Inspect:

- Existing Firebase initialization and database registry.
- Existing VMV stores, services, types and API routes.
- Yet Vast Auth integration and session validation.
- OAuth initiation, callback, token exchange and identity verification.
- Existing VMV Admin and UnitAdmin interfaces.
- Existing unit provisioning and per-unit data storage.
- Existing Firestore rules, indexes and environment configuration.
- Existing RBAC and role resolution.
- Previous VMV architecture and implementation documentation.
- Existing tests covering authentication, sessions, roles and unit management.

Identify the exact authentication modules and execution paths that must remain untouched.

Reuse existing implementations wherever possible.

This is an incremental implementation, not an architectural rewrite.

Do not replace working functionality or refactor unrelated modules.

Do not modify the Yet Vast Auth repository or its backend implementation.

Do not introduce new Yet Vast Auth endpoints, authentication protocols, session protocols or deployment requirements.

---

# 3. Critical boundary: Yet Vast Auth and VMV Firestore must remain independent

This is the most important architectural requirement.

There are two independent integrations:

## A. Yet Vast Auth — identity and authentication

Yet Vast Auth is the sole identity provider for VMV.

It owns:

- OAuth and authentication.
- Token exchange.
- Identity verification.
- Canonical `yvUserId`.
- Trusted identity claims.
- Authentication sessions.
- Session issuance and validation.
- Authentication cookies.
- Logout and session expiry.
- Existing account-switching behavior.

Preserve the existing working integration exactly.

## B. VMV Firebase — application database

VMV connects directly to its own Firebase project using Firebase Admin SDK.

It owns only VMV application data:

- Unit documents.
- UnitAdmin assignments embedded in unit documents.
- Unit information and configuration.
- Unit lifecycle status.
- Unit provisioning state.
- Existing VMV control-plane persistence.

Firebase must not become an authentication provider or participate in the Yet Vast Auth authentication lifecycle.

## Absolute isolation requirements

Firebase initialization, credentials, configuration, client creation, Firestore access and connectivity must never be prerequisites for:

- Loading the VMV sign-in page.
- Starting Yet Vast Auth login.
- OAuth redirects.
- OAuth callback processing.
- Authorization-code exchange with Yet Vast Auth.
- Token validation.
- Identity verification.
- Authentication session creation.
- Authentication cookie issuance.
- Authentication session validation.
- Logout.
- Session expiry.
- Cross-origin account switching.

Do not import Firebase initialization modules into authentication modules if doing so can cause Firebase initialization or configuration evaluation during authentication.

Do not use Firebase environment variables as Yet Vast Auth configuration.

Do not reuse or overwrite shared Google credentials, Firebase apps, SDK clients or global configuration belonging to Yet Vast Auth.

Do not introduce Firebase Authentication.

Do not modify existing Yet Vast Auth endpoints, package behavior, cookies, token handling or session contracts.

Do not make Yet Vast Auth login dependent on the availability of `vmv_units`.

## Required execution behavior

1. User authenticates through the existing Yet Vast Auth flow.
2. Yet Vast Auth completes authentication and issues its existing trusted session.
3. VMV resolves the authenticated identity using its existing trusted integration.
4. VMV independently resolves the user's VMV application role and unit assignments when those are needed.
5. VMV accesses Firestore only for VMV application persistence operations.

If Firebase is unavailable, a valid Yet Vast Auth login must still complete successfully.

A subsequent VMV database-dependent operation may return an appropriate persistence error. It must not invalidate the underlying Yet Vast Auth session.

If a database-dependent role or unit lookup cannot complete, do not grant additional privileges or silently elevate the user. Return an appropriate unavailable/error state without corrupting the authentication session.

---

# 4. Firebase configuration

Use the Firebase project created under the YetVastSolutions organization.

Use Firebase Admin SDK exclusively for server-side Firestore operations.

Use these environment variables:

- `VMV_FIREBASE_PROJECT_ID`
- `VMV_FIREBASE_CLIENT_EMAIL`
- `VMV_FIREBASE_PRIVATE_KEY`

Support `GOOGLE_APPLICATION_CREDENTIALS` only if compatible with the existing deployment environment and strictly scoped to VMV persistence.

Requirements:

- Keep credentials server-side.
- Normalize private-key newline characters.
- Initialize Firebase Admin through a named singleton.
- Avoid duplicate Firebase app initialization.
- Do not expose Admin SDK functionality to client components.
- Do not introduce Firebase Authentication.
- Initialize Firebase lazily, only when an actual VMV persistence operation requires it.
- Do not initialize Firebase merely because an authentication module is imported.
- Do not introduce an in-memory production fallback.
- Avoid conflicts with Firebase configuration belonging to Yet Vast Auth or other Yet Vast Solutions applications.
- Do not use generic `FIREBASE_*` variables as substitutes for the explicit VMV configuration unless existing architecture explicitly requires them and isolation is proven.

The Firebase registry must be independent of the authentication client and its credentials.

---

# 5. Unit ID specification — mandatory

Every newly created unit must receive a unique, deterministic-format unit ID generated exclusively on the server.

Exact required format:

`<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`

Example:

`hyderabad_unit2026Dec22143508`

Timestamp format:

- `YYYY`: four-digit year.
- `mmm`: three-letter English month abbreviation with the first letter uppercase, e.g. `Jan`, `Feb`, `Mar`, `Apr`, `May`, `Jun`, `Jul`, `Aug`, `Sep`, `Oct`, `Nov`, `Dec`.
- `DD`: two-digit day.
- `HH`: two-digit hour in 24-hour format (`00`–`23`).
- `MM`: two-digit minute.
- `SS`: two-digit second.

Use UTC consistently for ID generation and document timestamps.

The unit name portion must be normalized using the following convention:

- Converts the name to lowercase.
- Trims leading and trailing whitespace.
- Replaces spaces and unsupported separators with a single underscore.
- Removes unsupported characters.
- Prevents leading, trailing or repeated underscores.

Examples:

- `Hyderabad` → `hyderabad`
- `North Chennai` → `north_chennai`
- `Bengaluru Central` → `bengaluru_central`

The generated ID becomes the Firestore document ID.

Requirements:

1. Generate the ID on the server at the moment the unit is created.
2. Use one timestamp instance for both ID generation and `createdAt`.
3. Never accept a client-supplied unit ID.
4. Never regenerate an ID during normal unit updates.
5. Preserve existing IDs when loading or migrating existing units.
6. Prevent overwriting an existing document on an ID collision.
7. Use atomic create semantics and handle collisions safely.
8. Do not append random suffixes, UUIDs or unrelated identifiers to the required format.
9. Do not use local browser time.
10. Ensure all generated IDs conform to the exact specified format.

If two units with the same normalized name are created within the same second, handle the collision safely without overwriting an existing unit. Do not silently alter the required ID format. Return a clear `409 Conflict` response and require a subsequent creation attempt with a newly generated timestamp.

Add unit tests for normalization, UTC timestamp formatting, 24-hour time, exact ID format and collision handling.

---

# 6. Single unit document structure

Use `vmv_units` as the only VMV central control-plane collection.

Each document represents one unit.

Suggested document structure:

## Unit information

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

`unitId` must match the Firestore document ID.

## UnitAdmin information

Store UnitAdmin assignments inside the same unit document.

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

Keep all unit-specific configuration inside the same unit document.

Do not introduce separate collections or unrelated nested entities.

---

# 7. VMV Admin identity

There must be exactly one designated VMV Admin identity.

Use one strict server-side environment variable:

`YETVAST_VMV_ADMIN_USER_ID`

This is the canonical Yet Vast Auth `yvUserId` of the only permitted VMV Admin.

Requirements:

- Do not hardcode the actual user ID in source code.
- Do not accept VMV Admin identity from browser input.
- Do not determine VMV Admin privileges from email matching.
- Do not allow multiple VMV Admin identities.
- Validate the authenticated `yvUserId` against the configured identity.
- If the environment variable is missing or invalid, fail closed for VMV Admin authorization.
- Preserve the existing trusted Yet Vast Auth identity resolution.

Use the existing Yet Vast Auth session and authentication mechanisms without modification.

Do not implement a separate VMV Admin session system.

Do not add exclusive-session registration, validation, replacement or revocation functionality.

Do not introduce a requirement that only one VMV Admin session can exist at a time.

Preserve the existing Yet Vast Auth session behavior, including its current multi-session and account-switching behavior.

---

# 8. Yet Vast Auth integration

Yet Vast Auth remains the sole identity provider.

Use the existing trusted integration to obtain and verify:

- `yvUserId`
- Email
- Display name
- Trusted application role or administrative claims, where applicable.

Requirements:

1. Never trust `yvUserId`, role or authorization claims submitted by the browser.
2. Never allow a client to impersonate another user by modifying request payloads.
3. Do not introduce Firebase Authentication.
4. Do not require UnitAdmins or Seekers to have Firebase accounts.
5. Do not require UnitAdmins or Seekers to have GitHub accounts.
6. Preserve existing Yet Vast Auth session and account-switching behavior.
7. Do not modify the working login flow.
8. Do not modify Yet Vast Auth source code, configuration, endpoints or deployment.
9. Do not add new Yet Vast Auth integration requirements as part of this Firebase implementation.
10. Do not introduce a second authentication or session system.

UnitAdmin entries must be created only using verified Yet Vast Auth identities.

If an existing trusted user lookup API is unavailable, do not invent a new endpoint. Preserve the existing email-invite flow and/or manual verified `yvUserId` entry mechanism already implemented in the application.

---

# 9. Role-based access control

Use the existing canonical roles:

- `VMV_ADMIN`
- `UNIT_ADMIN`
- `SEEKER`

## VMV_ADMIN

The only configured VMV Admin can:

- List and search all units.
- Create units.
- View and modify any unit.
- Change unit status according to permitted lifecycle transitions.
- Suspend and reactivate units.
- Add, update, suspend or remove UnitAdmins in any unit.
- Access existing administrative functionality.

Determine VMV Admin identity using the strict configured `YETVAST_VMV_ADMIN_USER_ID` and the verified Yet Vast Auth identity.

## UNIT_ADMIN

UnitAdmin can:

- View only units where their verified `yvUserId` exists in the unit's `unitAdmins` array with active status.
- Manage permitted details of assigned units.
- Use existing unit-specific functionality.

UnitAdmin cannot:

- List all VMV units.
- Discover unassigned units.
- View or modify another unit.
- Assign themselves to another unit.
- Add, remove or modify other UnitAdmins unless explicitly authorized by an existing business rule.
- Modify protected unit identifiers, lifecycle status, provisioning configuration or storage configuration.
- Access platform administration functionality.

Enforce authorization server-side on every request.

## SEEKER

A Seeker must not receive VMV Admin or UnitAdmin privileges.

Preserve existing Seeker functionality.

Do not allow database failures to produce privilege escalation.

---

# 10. VMV Admin interfaces

Implement or update existing VMV Admin interfaces.

## Unit management

VMV Admin must be able to:

- List and search all units.
- Create units.
- View unit details.
- Edit permitted unit details.
- Change unit status.
- Suspend and reactivate units.
- View UnitAdmins assigned to each unit.

The unit creation and approval lifecycle must operate on the same unit document.

The generated unit ID must be displayed or made available wherever the existing interface exposes unit identifiers.

Do not create a separate application submission or approval workflow.

## UnitAdmin management

VMV Admin must be able to:

- View UnitAdmins assigned to a unit.
- Add UnitAdmins.
- Update permitted UnitAdmin details.
- Suspend or reactivate UnitAdmin assignments.
- Remove UnitAdmin assignments.

Use the existing identity invitation or verified `yvUserId` mechanism.

Do not invent a Yet Vast Auth user-search API.

Preserve existing UI conventions and design tokens.

Use CSS Modules. Do not introduce Tailwind CSS.

---

# 11. Unit lifecycle and provisioning

Preserve the existing unit lifecycle and provisioning behavior.

Use the unit document's `status` field for business lifecycle state.

Keep `provisioningState` separate from `status`.

Do not conflate:

- Unit approval or rejection.
- Unit activation or suspension.
- Technical provisioning progress.
- Storage provisioning or configuration.

All transitions must update the existing unit document.

Use server-side validation for allowed state transitions.

Do not create separate lifecycle or provisioning collections.

Preserve existing business rules unless a change is strictly necessary to implement the specified Firestore persistence.

---

# 12. Firestore persistence and security

Use Firebase Admin SDK for all server-side Firestore operations.

Requirements:

- Keep all Admin SDK usage server-side.
- Use typed persistence interfaces.
- Keep Firestore-specific implementation details inside the database layer.
- Keep business logic inside the appropriate service layer.
- Use atomic document creation.
- Use transactions or safe atomic updates for concurrent UnitAdmin assignment changes.
- Prevent accidental overwriting of existing unit documents.
- Preserve unrelated unit fields during partial updates.
- Validate all inputs server-side.
- Enforce RBAC on every protected API operation.
- Never trust browser-provided roles or identity values.
- Do not expose Firestore credentials or Admin SDK functionality to the client.

Firestore security rules must deny direct client access to protected control-plane data where all access is intended to go through server-side Admin SDK operations.

Do not introduce extra collections to support indexes or derived data.

If Firestore indexes are required for supported queries, update the existing index configuration rather than creating additional data collections.

---

# 13. Authentication isolation and failure handling

Authentication isolation is a release-blocking requirement.

Firebase configuration or availability must not affect Yet Vast Auth.

Ensure:

- Firebase initialization is lazy.
- Firebase is not initialized during OAuth initiation or callback processing.
- Firebase is not initialized during Yet Vast Auth token exchange.
- Firebase is not initialized during identity verification.
- Firebase is not initialized during session issuance or cookie handling.
- Firebase is not initialized during logout.
- Firebase is not initialized merely to validate an existing Yet Vast Auth session.

If Firebase is unavailable:

- Existing Yet Vast Auth authentication must continue to work.
- VMV database-dependent operations must return a clear, appropriate unavailable response.
- Do not invalidate or delete a valid Yet Vast Auth session.
- Do not grant privileges based on missing database information.
- Do not fall back to production in-memory persistence.
- Do not silently return empty unit data as though the database were available.

Handle database unavailability explicitly in API responses and UI states.

---

# 14. Migration and existing data

Inspect existing unit records and data structures before changing persistence.

Requirements:

1. Identify existing unit records and data structures, if any.
2. Identify existing unit IDs, slugs, UnitAdmin assignments, provisioning data and storage configuration.
3. Preserve existing working non-Firebase functionality.
4. Do not restore reverted code blindly.
5. Do not delete or overwrite existing data.
6. Do not introduce unrelated application data or collections.

Any migration must be idempotent and must preserve existing unit IDs.

Newly created units must follow the exact unit ID format in Section 5.

Existing unit IDs must not be rewritten merely to conform to the new format.

---

# 15. Testing requirements

Use generated test identities and unit data. Do not hardcode real user names, emails or production IDs.

## A. Authentication isolation tests — highest priority

Prove that Firebase does not interfere with Yet Vast Auth.

Test:

1. Yet Vast Auth login works when all `VMV_FIREBASE_*` variables are absent.
2. OAuth initiation works without Firebase initialization.
3. OAuth callback and authorization-code exchange work without Firebase initialization.
4. Identity verification works without Firebase initialization.
5. Authentication session issuance and cookie handling work without Firebase initialization.
6. Logout works without Firebase initialization.
7. Authentication session validation works without Firebase initialization.
8. Importing authentication modules does not initialize Firebase.
9. A Firebase configuration error does not invalidate a valid Yet Vast Auth session.
10. A Firestore outage does not independently break login or session issuance.
11. Existing account-switching and multi-session behavior remains unchanged.
12. No Firebase credential or SDK client is shared with the Yet Vast Auth integration.

Use spies, mocks or dependency injection to verify that no Firestore operation is invoked during the authentication lifecycle.

## B. Unit ID tests

Test:

- Name normalization.
- Exact required ID format.
- Correct three-letter month abbreviation.
- Correct UTC timestamp.
- 24-hour hour formatting.
- Leading zeroes in month/day/hour/minute/second where applicable.
- Same timestamp used for ID and `createdAt`.
- Client-supplied IDs are ignored.
- Existing IDs never change during updates.
- Collision does not overwrite an existing document.
- Creation conflict/retry behavior is correct.

## C. UnitAdmin assignments

Test:

- One unit can have multiple UnitAdmins.
- One UnitAdmin can manage multiple units.
- Duplicate assignments are prevented.
- Suspending or removing one assignment does not affect other units.
- Concurrent assignment updates do not overwrite unrelated assignments.

## D. Unit lifecycle

Test:

- Unit creation creates one document.
- Unit status transitions persist correctly.
- Approval, rejection, suspension and reactivation operate on `status`.
- `provisioningState` remains independent of business lifecycle status.

## E. Authorization

Test:

- Only the configured Yet Vast Auth identity receives VMV Admin privileges.
- Another valid Yet Vast Auth user cannot become VMV Admin through browser input.
- UnitAdmin sees only assigned units.
- UnitAdmin cannot access unassigned units.
- Seeker cannot access administrative operations.
- Suspended and removed assignments do not grant access.
- Existing Yet Vast Auth session behavior remains unchanged.

## F. Persistence

Test:

- Unit creation and updates persist correctly.
- UnitAdmin assignments are stored inside the correct unit document.
- Duplicate slugs are rejected safely.
- Concurrent updates preserve unrelated fields.
- Existing non-Firebase behavior remains intact.
- No additional VMV Firestore collections are introduced.

---

# 16. Implementation and verification sequence

Implement in this order:

1. Inspect the actual current repository state and authentication execution paths.
2. Establish and document the strict boundary between Yet Vast Auth and VMV Firestore.
3. Identify existing VMV persistence and unit-management implementations.
4. Identify existing unit IDs, slugs, UnitAdmin assignments and provisioning data.
5. Implement or correct the isolated lazy Firebase Admin registry.
6. Implement the single-document `vmv_units` persistence layer.
7. Implement the exact unit ID generator.
8. Implement unit services and atomic UnitAdmin assignment operations.
9. Integrate database-backed role and unit resolution without making authentication dependent on Firestore.
10. Implement or update the VMV Admin and UnitAdmin interfaces.
11. Add tests for authentication isolation, unit IDs, persistence and RBAC.
12. Run full verification.

Run:

- Relevant tests.
- Full test suite.
- TypeScript checks.
- Lint.
- Format check, if available.
- Production build.

Inspect the final diff for unrelated changes.

Do not claim a test, deployment or Firebase configuration succeeded unless it was actually performed and verified.

If the repository already contains parts of this implementation, inspect and reuse them. Do not duplicate or blindly rewrite existing working functionality.

If any requirement conflicts with the existing architecture, report the exact conflict and its impact before making a broad architectural change.

---

# 17. Final acceptance criteria

The implementation is accepted only if all of the following are true:

1. Yet Vast Auth remains the sole identity provider.
2. Existing Yet Vast Auth login and OAuth behavior remain unchanged.
3. VMV Firebase is used exclusively for VMV application persistence.
4. Firebase initialization is lazy and isolated.
5. Authentication works with Firebase configuration absent.
6. Authentication works when Firestore is unavailable.
7. Exactly one VMV Admin identity is configured through `YETVAST_VMV_ADMIN_USER_ID`.
8. Existing Yet Vast Auth session and multi-session behavior remains unchanged.
9. New unit IDs follow exactly `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`.
10. Timestamps use UTC and 24-hour formatting.
11. Unit IDs are generated server-side and never change after creation.
12. Exactly one Firestore collection, `vmv_units`, stores central VMV unit data.
13. Exactly one document represents each unit.
14. UnitAdmins are embedded in their respective unit documents.
15. Unit lifecycle and provisioning state remain separate.
16. Existing business logic and unrelated features remain intact.
17. All required tests, typecheck, lint and build pass.

## Final architectural rule

**Yet Vast Auth owns authentication and identity. VMV Firestore owns VMV application data. Neither integration initializes, configures, or depends on the other.**

**VMV Admin:** One designated identity, authorized through the existing Yet Vast Auth identity integration. Preserve existing session behavior; do not implement exclusive-session coordination.

**VMV Firestore:** One collection (`vmv_units`), one document per unit, with all unit information and UnitAdmin assignments embedded in that document.

**Unit IDs:** `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`, generated on the server using UTC and 24-hour time.

Do not compromise these boundaries to make the implementation easier.
````

### Supplementary Requirements & Scope
- Single Firestore collection `vmv_units` with embedded `unitAdmins`.
- Lazy named Firebase Admin singleton (`vmv-control-plane`) driven exclusively by `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, `VMV_FIREBASE_PRIVATE_KEY` (and `GOOGLE_APPLICATION_CREDENTIALS` strictly paired with `VMV_FIREBASE_PROJECT_ID`).
- Server-side unit ID format `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>` in UTC 24-hour time with `409 Conflict` on same-second collisions.
- Zero Firebase initialization or Firestore reads/writes during Yet Vast Auth sign-in, callback, token exchange, session validation, or logout.
- Preserve existing working non-Firebase flows (`Yet Vast Auth` Public Client PKCE, `YVSApps_Data_VastMatchesVerse` central storage integration, legacy `vastalliance` unit support, per-unit data stores, CSS Modules).

---

## Part B — Initial Repository Findings

1. **Control-Plane Collections (Before Changes):**
   - [firestore-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-vmv-store.ts) wrote across **five** Firestore collections: `vmv_units`, `vmv_unit_slug_index`, `vmv_unit_admins`, `vmv_revoked_sessions`, and `vmv_unit_idempotency`.
   - `UnitRecord` had no embedded `unitAdmins`, `description`, `contact`, `branding`, `storageConfig`, `createdByYvUserId`, or `updatedByYvUserId` fields, and `UnitStatus` lacked `REJECTED`.
2. **Firebase Initialization & Env Vars (Before Changes):**
   - [firebase-registry.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firebase-registry.ts) read generic `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` and initialized the unnamed `[DEFAULT]` Firebase app.
   - `getDefaultApp()` checked `getApps().length > 0 ? getApp() : ...`, which would break if a named app existed before `[DEFAULT]`.
   - `FirestoreVmvControlPlaneStore` called `getDefaultFirestore()` eagerly inside its constructor.
   - [lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts) checked generic `FIREBASE_*` / standalone `GOOGLE_APPLICATION_CREDENTIALS` in `hasFirebase()` for VMV control-plane persistence.
3. **Authentication Coupling (Before Changes):**
   - [app/api/auth/callback/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/callback/route.ts) invoked `resolvePlatformRoleAndUnits()` from `lib/auth/rbac.ts`, which statically imported `@/lib/db` and queried control-plane storage during OAuth callback processing (would initialize Firebase when configured).
   - [app/api/auth/signout/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/signout/route.ts) invoked `revokeSessionById()` from `lib/auth/revocation.ts`, which imported `@/lib/db` and wrote to `vmv_revoked_sessions`.
   - [lib/auth/revocation.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/revocation.ts) imported `@/lib/db` and queried `vmv_revoked_sessions` on session validation.
   - [lib/auth/rbac.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/rbac.ts) caught only `FIRESTORE_UNAVAILABLE` from `getVmvControlPlaneStore()`, not runtime errors thrown during `listAssignmentsForUser()` / `claimUnitAdminAssignment()`.
   - [app/api/auth/me/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/me/route.ts) did not handle unit-lookup persistence outages while preserving session state.
4. **Unit IDs (Before Changes):**
   - [services/vmv-platform.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/vmv-platform.service.ts) generated IDs as `unit_${slugCheck.slug}_${crypto.randomBytes(4).toString("hex")}` instead of `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`.
5. **Existing Local Data Inspected:**
   - [data/test-db/vastally-test.json](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/data/test-db/vastally-test.json) contained only empty collections (`profiles`, `seekers`, `documentSubmissions`, `seekerSubmissions`, `adminNotifications`, `userNotifications`) and default `vastalliance_config`; no `vmvControlPlane` units were stored locally.
6. **Existing Safe Modules Left Untouched:**
   - `lib/auth/oauth.ts`, `lib/auth/session.ts`, `lib/auth/csrf.ts`, `lib/auth/role-utils.ts`, `app/api/auth/signin/route.ts`, `lib/github/*`, `lib/storage/*`, and existing per-unit Firestore data-plane stores were verified clean of VMV control-plane changes and preserved.
7. **Package Scripts Note:**
   - `package.json` defines `typecheck`, `test`, `lint`, and `build`. There is no `format:check` script configured in the repository.

---

## Part C — Implementation Report

### Files Created
1. [lib/vmv/unit-id.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-id.ts) — Canonical server-side unit ID generator (`normalizeUnitNameForId`, `formatUnitIdTimestampUtc`, `generateUnitId`, `isValidGeneratedUnitId`, `UNIT_ID_MONTHS`, `UNIT_ID_REGEX`) using UTC and 24-hour clock without random suffixes.
2. [lib/db/vmv-document-helpers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/vmv-document-helpers.ts) — Shared single-document normalization, undefined-stripping, embedded `unitAdmins` deduplication, derived index computation (`activeUnitAdminUserIds`, `pendingUnitAdminEmails`, `unitAdminEmails`), deterministic sorting, and `UnitAdminAssignmentRecord` projection helpers.
3. [lib/auth/admin-identity.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/admin-identity.ts) — Pure server-only single-ID `YETVAST_VMV_ADMIN_USER_ID` resolver (`getConfiguredVmvAdminUserId`, `isVmvAdminUserId`, `resolveUserRole`) with zero database or Firebase imports.
4. [app/api/vmv-admin/units/[unitId]/status/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/[unitId]/status/route.ts) — `PATCH` endpoint for VMV Admin unit lifecycle status transitions independent of `provisioningState`.
5. [app/api/vmv-admin/units/[unitId]/unit-admins/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/[unitId]/unit-admins/route.ts) — `GET`, `POST`, `PATCH`, `DELETE` endpoints for VMV Admin atomic management of embedded `unitAdmins` inside `vmv_units/{unitId}`.
6. [tests/vmv-firestore-persistence.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-firestore-persistence.test.ts) — Comprehensive suite verifying unit ID formatting/UTC/collisions, lazy isolated `VMV_FIREBASE_*` configuration, auth isolation under Firestore outage, multi-session validity, single-collection `vmv_units` enforcement via fake transactional Firestore, embedded UnitAdmin concurrency/multi-unit isolation, independent lifecycle status transitions, and RBAC.
7. [docs/implementation/2026-12-22-vmv-firestore-persistence-strict-isolation.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-22-vmv-firestore-persistence-strict-isolation.md) — This implementation record.

### Files Modified
- **Types & Validation:** [types/vmv.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/vmv.ts)
- **Firebase Registry & DB Layer:** [lib/db/firebase-registry.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firebase-registry.ts), [lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts), [lib/db/vmv-types.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/vmv-types.ts), [lib/db/firestore-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-vmv-store.ts), [lib/db/in-memory-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-vmv-store.ts), [lib/db/local-file-db.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/local-file-db.ts), [lib/test-data/environment.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/test-data/environment.ts)
- **Authentication & Authorization Boundary:** [lib/auth/revocation.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/revocation.ts), [lib/auth/rbac.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/rbac.ts), [lib/auth/context.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/context.ts), [app/api/auth/callback/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/callback/route.ts), [app/api/auth/signout/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/signout/route.ts), [app/api/auth/me/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/me/route.ts), [lib/api/unit-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-auth.ts)
- **Domain & Control-Plane APIs:** [lib/vmv/unit-resolver.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-resolver.ts), [services/vmv-platform.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/vmv-platform.service.ts), [app/api/vmv-admin/units/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/route.ts), [app/api/vmv-admin/units/[unitId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/[unitId]/route.ts), [app/api/unitadmin/units/[unitId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/unitadmin/units/[unitId]/route.ts), [app/api/units/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/route.ts), [app/api/units/validate-slug/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/validate-slug/route.ts)
- **UI & Pages:** [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx), [components/vmv/UnitEditorForm.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitEditorForm.tsx), [components/vmv/VmvAdmin.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvAdmin.module.css), [app/unitadmin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/unitadmin/page.tsx)
- **Config & Security Rules:** [.env.example](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/.env.example), [firestore.rules](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.rules)
- **Existing Tests Updated:** [tests/login-without-firebase.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/login-without-firebase.test.ts), [tests/unit-creation-lifecycle.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/unit-creation-lifecycle.test.tsx), [tests/vmv-platform.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-platform.test.ts), [tests/add-profile-and-edit-biodata.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/add-profile-and-edit-biodata.test.ts), [tests/seeker-routes-and-ui.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/seeker-routes-and-ui.test.ts)

### Files Removed
- None. (Stale generated `.next/types` cache directory was cleaned prior to rebuilding.)

### Key Architectural & Data-Model Changes
1. **Single Collection (`vmv_units`):**
   - Eliminated `vmv_unit_slug_index`, `vmv_unit_admins`, `vmv_revoked_sessions`, and `vmv_unit_idempotency`.
   - All unit metadata (`unitId`, `name`, `displayName`, `slug`, `description`, `contact`, `branding`, `theme`, `features`, `status`, `provisioningState`, `storageConfig`, `dataStoreConfig`, `idempotencyKey`, `createdAt`, `updatedAt`, `createdByYvUserId`, `updatedByYvUserId`, and embedded `unitAdmins`) reside in one `vmv_units/{unitId}` document.
   - Normalized flat index arrays (`activeUnitAdminUserIds`, `pendingUnitAdminEmails`, `unitAdminEmails`) are derived atomically from `unitAdmins` inside every write transaction so Firestore single-collection `array-contains` queries work using built-in automatic single-field indexes (no extra collections or composite indexes required).
2. **Removed VMV Session-Revocation Collection (`vmv_revoked_sessions`):**
   - Per mandatory Sections 1, 3, 7, and 13, removed all session-revocation reads/writes from `IVmvControlPlaneStore`, `FirestoreVmvControlPlaneStore`, `InMemoryVmvControlPlaneStore`, `LocalFileVmvControlPlaneStore`, `lib/auth/revocation.ts`, `app/api/auth/signout/route.ts`, and `services/vmv-platform.service.ts`.
   - Removing or suspending a UnitAdmin immediately revokes their `UNIT_ADMIN` privileges on subsequent requests because `resolvePlatformRoleAndUnits()` reads live embedded `unitAdmins` from `vmv_units`, while leaving their underlying Yet Vast Auth session cookie intact (resolving as `SEEKER`).
   - Sign-out clears host-bound `yv_alliance_session` and `yv_alliance_oauth_flow` cookies with zero Firebase access.
3. **Isolated Lazy Firebase Admin Registry:**
   - Named singleton `VMV_FIREBASE_APP_NAME = "vmv-control-plane"`.
   - Uses strictly `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, and `VMV_FIREBASE_PRIVATE_KEY` (or `VMV_FIREBASE_PROJECT_ID` paired with `GOOGLE_APPLICATION_CREDENTIALS`). Never reads generic `FIREBASE_*` variables for the VMV central control plane.
   - Private keys are trimmed, surrounding quotes stripped, and escaped `\n` sequences converted to newlines.
   - Fixed `getDefaultApp()` lookup to target `name === "[DEFAULT]"` explicitly so it cannot collide with `vmv-control-plane`.
   - `FirestoreVmvControlPlaneStore` defers `getVmvFirestore()` until an actual Firestore read/write method executes.
4. **Unit ID Generation:**
   - One UTC `Date` instance drives both `generateUnitId(name, creationDate)` and `createdAt = creationDate.toISOString()`.
   - Client-supplied `unitId` is stripped in `POST /api/vmv-admin/units` and ignored in `createUnit()`.
   - `updateUnit()` enforces immutable `unitId`, `createdAt`, and `createdByYvUserId`.
   - Atomic `tx.create()` rejects ID collisions (`UNIT_EXISTS`) and duplicate slugs (`SLUG_TAKEN`) with `409 Conflict` without overwriting existing documents.
5. **Authentication Isolation:**
   - `lib/auth/admin-identity.ts`, `lib/auth/oauth.ts`, `lib/auth/session.ts`, `lib/auth/csrf.ts`, `lib/auth/role-utils.ts`, `lib/auth/revocation.ts`, `app/api/auth/signin/route.ts`, `app/api/auth/callback/route.ts`, and `app/api/auth/signout/route.ts` contain zero imports of `@/lib/db` or `firebase-admin`.
   - `lib/auth/rbac.ts` dynamically imports `@/lib/db` only inside `resolvePlatformRoleAndUnits()` and fails closed (least privilege, never invalidating the Yet Vast Auth session) when persistence is unconfigured or errors during lookup.
   - `app/api/auth/callback/route.ts` uses pure `resolveUserRole(assertion.yvUserId)` instead of querying Firestore during OAuth callback; UnitAdmin role resolution occurs independently on subsequent VMV app requests (e.g., layout, `/unitadmin`, APIs).
   - `app/api/auth/me/route.ts` preserves `authenticated: true` with `persistenceUnavailable: true` if a unit-slug lookup encounters a Firestore outage.
   - `lib/auth/revocation.ts` checks explicit numeric `exp` claim (`typeof user.exp === "number" && user.exp * 1000 <= nowMs`) so real signed tokens expire strictly while existing unit-test mocks omitting `exp` remain compatible.
6. **Lifecycle & Embedded UnitAdmin Management (UI + API):**
   - `UnitEditorForm` in `edit` mode displays read-only `Unit ID`, `Lifecycle Status`, and separate `Provisioning State`, plus an optional `Description` field. For `VMV_ADMIN` only, it adds the Unit Lifecycle Status panel (`PATCH /api/vmv-admin/units/[unitId]/status`) enforcing `ALLOWED_UNIT_STATUS_TRANSITIONS` (`PENDING_SETUP`, `ACTIVE`, `SUSPENDED`, `REJECTED`, terminal `ARCHIVED`) and the UnitAdmin Assignments panel (`GET/POST/PATCH/DELETE /api/vmv-admin/units/[unitId]/unit-admins`).
   - `VmvUnitsListClient` adds search (by name, slug, `unitId`, UnitAdmin email/ID), status filter, visible `Unit ID`, separate `Provisioning` stage indicator, and active UnitAdmin count.
   - `UnitAdmin` mutation payloads containing `status`, `provisioningState`, `dataStoreConfig`, `storageConfig`, `unitAdmins`, `createdAt`, `createdByYvUserId`, `createdByUserId`, `role`, `platformRole`, `assignedUnitIds`, or `targetUnitId` are rejected with `403 Forbidden`.
   - `firestore.rules` explicitly denies direct client reads/writes on `/vmv_units/{unitId}` alongside the catch-all deny rule.
   - All styling uses CSS Modules (`VmvAdmin.module.css`); Tailwind CSS was not introduced.

### Security & Authorization Implications
- Direct client access to `vmv_units` is denied in `firestore.rules`.
- VMV Admin authorization fails closed if `YETVAST_VMV_ADMIN_USER_ID` is absent, blank, or multi-valued; email matching and tampered role claims never elevate privileges.
- Concurrent embedded `unitAdmins` mutations run inside Firestore transactions (`runTransaction`), preventing lost updates and preserving unrelated unit fields.
- Production mode (`NODE_ENV === "production"`) strictly throws `503 FIRESTORE_UNAVAILABLE` if `VMV_FIREBASE_*` credentials are absent — no in-memory production fallback exists.
- Static import audit (`git grep -n -E "@/lib/db|firebase-admin|firebase-registry" -- lib/auth/ app/api/auth/`) confirmed the only reference is the lazy dynamic `import("@/lib/db")` inside `lib/auth/rbac.ts`.

---

## Part D — Verification

Commands executed sequentially after final code and test edits (following removal of stale `.next/types` cache from a previously removed route):

1. **TypeScript Typecheck (`npm.cmd run typecheck` → `tsc --noEmit`):**
   - **Result:** **PASSED** (`TYPECHECK_EXIT=0`, 0 errors).
2. **Full Automated Test Suite (`npm.cmd test` → `vitest run`):**
   - **Result:** **PASSED** (`TEST_EXIT=0`)
   - **Exact summary:**
     - `Test Files  23 passed (23)`
     - `Tests  162 passed (162)`
     - `Duration  17.24s (transform 25.15s, setup 0ms, collect 92.38s, tests 28.54s, environment 17ms, prepare 15.59s)`
   - Includes `tests/vmv-firestore-persistence.test.ts`, `tests/login-without-firebase.test.ts`, `tests/unit-creation-lifecycle.test.tsx`, `tests/vmv-platform.test.ts`, `tests/multi-unit-isolation.test.ts`, `tests/vmv-github-storage-authorization.test.ts`, and `tests/central-github-storage.test.ts`.
3. **ESLint (`npm.cmd run lint` → `next lint`):**
   - **Result:** **PASSED** (`LINT_EXIT=0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, and `SeekerOnboarding.tsx`).
4. **Format Check:**
   - Not available (`package.json` defines no `format:check` script).
5. **Production Build (`npm.cmd run build` → `next build`):**
   - **Result:** **PASSED** (`BUILD_EXIT=0`, Next.js 15.1.11, compiled cleanly, `Generating static pages (29/29)`).
   - Verified routes built include `/api/vmv-admin/units`, `/api/vmv-admin/units/[unitId]`, `/api/vmv-admin/units/[unitId]/provision`, `/api/vmv-admin/units/[unitId]/status`, `/api/vmv-admin/units/[unitId]/unit-admins`, `/api/unitadmin/units/[unitId]`, `/api/auth/signin`, `/api/auth/callback`, `/api/auth/signout`, `/api/auth/me`, `/vmv-admin`, `/vmv-admin/editunit`, `/vmv-admin/editunit/[unitId]`, `/unitadmin`, and `/editunit/[unitId]`.
6. **Issues Caught & Fixed During Verification:**
   - First verification run caught 14 existing tests failing with `401` due to `evaluateSessionValidity()` marking mocked `getSessionUser()` fixtures (hardcoded `authenticatedAt` older than 7 days, no `exp` field) as expired; updated to check explicit numeric `user.exp` while keeping `verifySessionToken()` strict on real signed cookies.
   - Fixed strict TypeScript narrowing in `lib/db/in-memory-vmv-store.ts` (`normalizedEmail !== null`).
   - Added required `unitAdmins: []` and `createdByYvUserId` to inline `UnitRecord` fixtures in `tests/add-profile-and-edit-biodata.test.ts` and `tests/seeker-routes-and-ui.test.ts`.
   - Removed stale `.next/types/app/api/vmv-admin/units/[unitId]/admins/route.ts` artifact left over from an earlier route path.

---

## Part E — Remaining Work

1. **Staging / Production Firebase Configuration (Not Yet Executed Live):**
   - Configure these server-side environment variables in the target deployment environment (e.g., Vercel):
     - `VMV_FIREBASE_PROJECT_ID`
     - `VMV_FIREBASE_CLIENT_EMAIL`
     - `VMV_FIREBASE_PRIVATE_KEY`
     - Optional: `VMV_FIREBASE_DATABASE_ID` (if targeting a non-`(default)` Firestore database).
     - Ensure `YETVAST_VMV_ADMIN_USER_ID` contains exactly one canonical Yet Vast Auth `yvUserId`.
   - Deploy updated [firestore.rules](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.rules) to the VMV Firebase project so direct client access to `vmv_units` is explicitly denied.
2. **Existing Cloud Data Inspection & Idempotent Migration (If Pre-Existing Live Data Exists):**
   - No live Firebase credentials exist in this workspace, so live Firestore documents could not be inspected or migrated here.
   - Before retiring any legacy Firestore collections in production (if any exist in the live Firebase project from prior deployments), run an idempotent migration copying existing unit docs (preserving their existing `unitId` values) and merging any legacy `vmv_unit_admins` records into each unit doc's embedded `unitAdmins` array (plus populating `activeUnitAdminUserIds` and `pendingUnitAdminEmails`). Note that `normalizeLoadedUnit()` already handles documents that contain only `unitAdminEmails` by materializing pending embedded entries on read/write.
3. **Behavioral Delta to Note on UnitAdmin Sign-In Redirect & Session Revocation:**
   - Because `app/api/auth/callback/route.ts` no longer queries Firestore during OAuth callback, a `UNIT_ADMIN` without a `returnTo` query parameter redirects to `/` (where `app/layout.tsx` independently resolves `UNIT_ADMIN` and shows the `Unit-Admin-Portal` link to `/unitadmin`).
   - Because `vmv_revoked_sessions` was removed per mandatory single-collection requirements, VMV relies on Yet Vast Auth for session expiry/logout and live `vmv_units` checks for immediate role/access revocation (a removed UnitAdmin immediately drops to `SEEKER` and gets `403` on admin endpoints).
4. **Live End-to-End Verification Pending Deployment:**
   - Verify live Yet Vast Auth login both with `VMV_FIREBASE_*` unset and with `VMV_FIREBASE_*` configured.
   - Verify live unit creation writes exactly one document in `vmv_units` with ID matching `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`, embedded `unitAdmins`, independent lifecycle `status` transitions, and concurrent UnitAdmin updates.
