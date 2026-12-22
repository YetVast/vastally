# Implementation Record: Fix VMV Auth Failure (`5 NOT_FOUND`) & Strictly Separate Yet Vast Auth and VMV Firebase

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Status:** Implemented & Verified Locally (`typecheck`, `26/26` test files / `175/175` tests, `lint`, `build`). Live production deployment and Firebase Console database verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# URGENT: FIX VMV AUTHENTICATION FAILURE CAUSED BY FIREBASE DATABASE INTEGRATION — STRICTLY SEPARATE YET VAST AUTH AND VMV FIREBASE

The VMV application is experiencing authentication failures after implementation of the Firebase-backed VMV Units database.

Current error:

`Token exchange failed: [Error: 5 NOT_FOUND: ] { code: 5, details: '', metadata: [Metadata] }`

Yet Vast Auth itself is working correctly. Do not modify, troubleshoot, redeploy, or redesign Yet Vast Auth.

The issue is within the VMV application, where the new Firebase integration has introduced an unintended dependency or configuration collision in the existing Yet Vast Auth authentication flow.

## 1. Required architecture — two independent integrations

VMV must maintain two completely separate integrations.

### A. Yet Vast Auth — Authentication only

All VMV users authenticate through the existing Yet Vast Auth integration.

This applies to:
- VMV Admin
- UnitAdmin
- Seeker

Yet Vast Auth is responsible for:
- OAuth authorization.
- Authorization-code exchange.
- Token validation.
- User identity.
- User profile information.
- Authentication session establishment.
- VMV session cookie issuance.
- Authentication session expiration and logout.

Preserve the existing working Yet Vast Auth integration and its configuration.

### B. VMV Firebase — Application database only

VMV connects directly to its own Firebase project through Firebase Admin SDK and Firebase APIs.

Firebase is responsible for:
- VMV unit records.
- UnitAdmin assignments.
- Unit configuration.
- VMV-specific administrative data.
- Existing application data and persistence operations.

Use the existing VMV Firebase environment variables and Firebase project configuration.

Firebase must not become an authentication provider or an authentication prerequisite.

## 2. Investigate the actual regression

Inspect the Git history and diffs introduced by the Firebase Units database implementation and subsequent single-session changes.

Inspect particularly:

- `lib/db/index.ts`
- `lib/db/firebase-registry.ts`
- `lib/db/firestore-vmv-store.ts`
- `lib/auth/session.ts`
- `lib/auth/oauth.ts`
- `lib/auth/context.ts`
- `lib/auth/revocation.ts`
- `lib/auth/rbac.ts`
- `lib/auth/vmv-admin-session.ts`
- `app/api/auth/signin/route.ts`
- `app/api/auth/callback/route.ts`
- `app/api/auth/signout/route.ts`
- Firebase configuration and environment-variable handling.
- Any shared Google Cloud credential initialization.
- All imports and initialization side effects involving Firebase Admin SDK.

Trace the complete failing request:

1. User initiates Yet Vast Auth login.
2. VMV redirects to Yet Vast Auth.
3. Yet Vast Auth authenticates the user.
4. VMV receives the OAuth callback.
5. VMV exchanges the authorization code.
6. VMV validates the returned identity.
7. VMV establishes its application session.
8. VMV issues the session cookie.
9. VMV resolves the user's role.
10. VMV redirects the user to the appropriate landing page.

Identify exactly where the `5 NOT_FOUND` error originates.

Determine whether Firebase initialization, a shared credential/client instance, a database ID, a project ID, an SDK configuration, or an unintended database call is interfering with the authentication request.

Do not assume the error is caused by Yet Vast Auth itself.

## 3. Strictly isolate Firebase initialization

Firebase initialization must be completely independent of authentication initialization.

Requirements:

1. Firebase Admin SDK must initialize lazily, only when an actual VMV database operation requires it.
2. Importing authentication modules must not initialize Firebase.
3. Starting OAuth must not initialize Firebase.
4. Authorization-code exchange must not initialize Firebase.
5. Token validation must not initialize Firebase.
6. Creating or validating an authentication session must not initialize Firebase.
7. Issuing or clearing authentication cookies must not initialize Firebase.
8. Firebase environment variables must not override or contaminate Yet Vast Auth configuration.
9. Firebase project IDs, credentials, database IDs and Google Cloud clients must remain scoped to the VMV database integration.
10. Do not reuse Firebase credentials or Firestore clients for OAuth token exchange.
11. Do not introduce shared global Google Cloud credential state between unrelated integrations.
12. Ensure Firebase Admin SDK initialization errors cannot propagate into the Yet Vast Auth authentication lifecycle.

Inspect whether the Firebase implementation changed any shared environment variables, credential initialization, SDK configuration, imports or global singleton behavior.

Correct the actual source of the conflict.

## 4. Authentication must work without VMV Firebase

The following operations must succeed even when all VMV Firebase environment variables are absent:

- First-time user login.
- Returning-user login.
- OAuth callback.
- Authorization-code exchange.
- Identity validation.
- Session creation.
- Cookie issuance.
- Logout.
- Subsequent login.

Authentication must also succeed when VMV Firebase is configured but temporarily unavailable.

An already authenticated user must not be treated as unauthenticated because VMV Firestore is unavailable.

## 5. Separate authentication from role and application-data resolution

After successful authentication:

- Obtain verified identity from Yet Vast Auth.
- Resolve VMV Admin identity using the existing strict `YETVAST_VMV_ADMIN_USER_ID` configuration.
- Resolve UnitAdmin assignments using VMV's application data where available.
- Resolve other authenticated users as Seekers according to existing RBAC rules.

Database-dependent role or unit-data lookups must be isolated from authentication establishment.

If VMV database access fails:
- Do not invalidate the verified Yet Vast Auth identity.
- Do not corrupt or discard the established authentication session.
- Do not convert an authenticated user into a signed-out user.
- Do not silently grant additional privileges.
- Return an appropriate application-data availability error when the user requests protected database-dependent functionality.

Preserve existing authorization and fail-closed security behavior.

## 6. Preserve single active VMV Admin session enforcement

The single active VMV Admin session requirement must remain intact.

Do not remove this security requirement to work around Firebase errors.

However, its implementation must not introduce VMV Firebase dependencies into OAuth token exchange, callback processing or general authentication.

Inspect the existing central session coordination implementation and preserve it independently from VMV Firebase.

Do not introduce new Firebase collections or change the VMV database architecture for this fix.

## 7. Preserve the existing VMV Firebase database architecture

Do not undo the Firebase Units implementation.

Preserve:
- The existing VMV Firebase project.
- `vmv_units` as the single collection for VMV unit records.
- One document per unit.
- Embedded `unitAdmins` arrays.
- Deterministic unit IDs.
- Existing unit lifecycle and provisioning state.
- Existing Firestore transactions and persistence logic.
- Existing Firestore security rules and indexes.

This task is about separating Firebase database connectivity from authentication, not removing Firebase database functionality.

## 8. Required regression tests

Create tests that explicitly verify the two integrations are independent.

### Authentication tests

With all VMV Firebase environment variables absent:
- First-time Yet Vast Auth login succeeds.
- Returning-user login succeeds.
- OAuth callback succeeds.
- Authorization-code exchange succeeds.
- Identity validation succeeds.
- Session cookie is issued.
- Logout succeeds.
- Subsequent login succeeds.

### Firebase isolation tests

- Importing authentication modules does not initialize Firebase.
- Starting OAuth does not initialize Firebase.
- Token exchange does not initialize Firebase.
- Callback identity validation does not initialize Firebase.
- Session creation does not initialize Firebase.
- Authentication session validation does not initialize Firebase.
- Firebase initialization occurs only when a database operation is invoked.
- Firebase database errors do not invalidate an established authentication session.

### Firebase database tests

With valid VMV Firebase credentials:
- VMV unit creation works.
- Unit listing works.
- Unit updates work.
- UnitAdmin assignments work.
- Existing transactional behavior is preserved.

### Regression test for the current error

Reproduce the current `5 NOT_FOUND` failure using the actual failing code path.

Identify the exact SDK call and resource that produces the error.

Verify that correcting the integration boundary eliminates the error without modifying Yet Vast Auth.

## 9. Implementation discipline

Do not:
- Modify Yet Vast Auth repository or backend.
- Change Yet Vast Auth OAuth endpoints or credentials unnecessarily.
- Replace Yet Vast Auth with Firebase Authentication.
- Remove Firebase-backed VMV persistence.
- Restore production in-memory database fallback.
- Weaken authentication, RBAC or session security.
- Introduce additional collections or unrelated architecture.
- Mask the error with generic catch blocks or redirects.
- Claim that authentication works merely because TypeScript or the production build succeeds.

First identify the exact regression from the Git diff and runtime execution path.

Then implement the smallest correction that restores strict separation between authentication and database persistence.

## 10. Final verification and report

Run:
- TypeScript checks.
- Complete test suite.
- Lint.
- Production build.

Provide:
1. Exact root cause of `5 NOT_FOUND`.
2. Exact file and function where the error originated.
3. Which Firebase configuration or initialization behavior caused the authentication failure.
4. Exact changes made to isolate the two integrations.
5. Confirmation that Yet Vast Auth configuration and backend were not modified.
6. Confirmation that VMV Firebase database operations still work.
7. Confirmation that login succeeds with VMV Firebase credentials absent.
8. Test, lint and build results.

**Acceptance criterion: VMV must authenticate every user through Yet Vast Auth independently of its Firebase database connection. Both integrations must operate independently without sharing credentials, clients or initialization dependencies.**
````

### Clarifications & Scope Boundaries
- No supplementary amendments were supplied.
- Explicit invariants:
  - Do not modify Yet Vast Auth repository, backend, endpoints, or credentials.
  - Preserve single active VMV Admin session enforcement via central Yet Vast Auth (`lib/auth/vmv-admin-session.ts`).
  - Preserve `vmv_units` single-collection architecture, deterministic unit IDs, embedded `unitAdmins[]`, transactions, security rules, and indexes.
  - Do not restore production in-memory persistence or introduce new Firebase collections.

---

## Part B — Initial Repository Findings

### Recent Git History Inspected
- `7885680` — `FIX VMV FIRST-LOGIN REGRESSION INTRODUCED IN DECEMBER 21 IMPLEMENTATION` (added `isVmvControlPlanePersistenceConfigured()` and caught only `code === "FIRESTORE_UNAVAILABLE"` synchronously on `getVmvControlPlaneStore()`).
- `01a4193` — `Implement VMV Firebase — One Collection, One Document Per Unit` (introduced `VMV_FIREBASE_*`, named singleton `vmv-control-plane`, `getVmvControlPlaneApp()`, `getVmvFirestore()`, optional `VMV_FIREBASE_DATABASE_ID`, and single-collection `vmv_units` queries in `FirestoreVmvControlPlaneStore`).
- `4e4ee16` — `VMV Unit IDs and Single Active VMV Admin Session` (initially placed VMV Admin single-session state in VMV Firestore `vmv_runtime_state/admin_session`).
- `211c292` — `REMOVE VMV FIRESTORE DEPENDENCY FROM AUTH CALLBACK WHILE PRESERVING SINGLE ACTIVE VMV ADMIN SESSION` (moved VMV Admin exclusive session coordination to central Yet Vast Auth `POST /api/sessions/exclusive`).

### Exact Request Trace & Root Cause of `Token exchange failed: [Error: 5 NOT_FOUND: ]`
1. `GET /api/auth/signin` (`app/api/auth/signin/route.ts`) → `initiateYetVastGoogleLogin()` (`lib/auth/oauth.ts`): pure HTTP discovery against Yet Vast Auth; zero Firebase imports or calls.
2. `GET /api/auth/callback` (`app/api/auth/callback/route.ts`):
   - `exchangeYetVastCode()` (`lib/auth/oauth.ts`): pure HTTP `POST /api/token` + `GET /.well-known/jwks.json` + JWT verification via `@yetvast/auth/server`; zero Firebase or gRPC calls. (HTTP `fetch` cannot produce a gRPC error object with `{ code: 5, details: '', metadata: [Metadata] }`.)
   - **Line 117:** calls `resolvePlatformRoleAndUnits(assertion.yvUserId, assertion.email ?? null)` (`lib/auth/rbac.ts`).
   - Inside `lib/auth/rbac.ts`:
     - `isVmvControlPlanePersistenceConfigured()` returns `true` when `VMV_FIREBASE_PROJECT_ID` / `VMV_FIREBASE_CLIENT_EMAIL` / `VMV_FIREBASE_PRIVATE_KEY` (or `GOOGLE_APPLICATION_CREDENTIALS`) are set in production.
     - `getVmvControlPlaneStore()` creates `new FirestoreVmvControlPlaneStore()` → `getVmvFirestore()` → `getVmvControlPlaneApp()` → `initializeApp(..., "vmv-control-plane")` → `getFirestore(app[, databaseId])`. This returns a lazy `Firestore` client synchronously **without making any RPC**, so the existing `try { store = getVmvControlPlaneStore(); }` block succeeded silently.
     - **Line 104 (UNCAUGHT):** executes `await store.listAssignmentsForUser(yvUserId, email)`.
     - Inside `lib/db/firestore-vmv-store.ts` (`FirestoreVmvControlPlaneStore.listAssignmentsForUser()`, lines 269–276), the SDK runs the **first Cloud Firestore gRPC RPC**:
       - `this.db.collection("vmv_units").where("unitAdminYvUserIds", "array-contains", normalizedUid).get()`
       - `this.db.collection("vmv_units").where("unitAdminEmails", "array-contains", normalizedEmail).get()`
     - When the targeted Firestore database (`(default)` when `VMV_FIREBASE_DATABASE_ID` is unset, or the named `VMV_FIREBASE_DATABASE_ID`, or the project resolved from `GOOGLE_APPLICATION_CREDENTIALS` when `VMV_FIREBASE_*` is absent) does not exist / is not initialized in Cloud Firestore, `@google-cloud/firestore` / `@grpc/grpc-js` rejects with `[Error: 5 NOT_FOUND: ] { code: 5, details: '', metadata: [Metadata] }`.
     - That uncaught error propagated directly out of `resolvePlatformRoleAndUnits()` into `app/api/auth/callback/route.ts`'s single outer `try/catch` block (line 182), which mislabeled every failure inside it as:
       `console.error("Token exchange failed:", error);`
       and redirected to `/?auth_error=5%20NOT_FOUND%3A%20` with no session cookie issued.

### Additional Related Gaps Identified
1. **`lib/auth/rbac.ts`:** `getVmvControlPlaneStore()` only caught `code === "FIRESTORE_UNAVAILABLE"` (not other Firebase Admin init errors), and neither `store.listAssignmentsForUser(...)` nor `store.claimUnitAdminAssignment(...)` was wrapped in `try/catch`.
2. **`lib/auth/revocation.ts`:** `getVmvControlPlaneStore()` only caught `code === "FIRESTORE_UNAVAILABLE"`, and both `store.getSessionRevocation(...)` calls were uncaught — allowing a VMV Firestore failure to throw out of `evaluateSessionValidity()` and cause `app/layout.tsx`'s `.catch()` to convert an already authenticated user into a signed-out user. `revokeSessionById()` and `revokeAllUserSessionsBefore()` also lacked runtime `try/catch` guards.
3. **`lib/auth/context.ts`:** `resolveUnitBySlug(options.unitSlug)` and `resolveDefaultLegacyUnit()` executed before `getSessionUser()` without `try/catch`, so a Firestore outage threw before reading the verified session cookie.
4. **`lib/api/unit-auth.ts`:** Needed explicit `503 FIRESTORE_UNAVAILABLE` handling when unit lookup fails due to VMV database unavailability (distinct from `404` not found and `401` unauthenticated).
5. **Test Blind Spot:** `tests/login-without-firebase.test.ts` and `tests/vmv-admin-single-session.test.ts` only spied on `getDefaultFirestore`, not `getVmvControlPlaneApp` or `getVmvFirestore`, after commit `01a4193` moved the control plane to `getVmvFirestore()`.
6. **Verified Safe / Unchanged Modules:**
   - Verified via Node runtime check that importing `firebase-admin/app` and `firebase-admin/firestore` triggers zero app initialization (`getApps().length === 0`).
   - Verified `lib/auth/oauth.ts`, `lib/auth/session.ts`, `lib/auth/vmv-admin-session.ts`, `app/api/auth/signin/route.ts`, and `app/page.tsx` have zero Firebase imports or dependencies.
   - Verified `node_modules/@yetvast/auth/dist/persistence/firestore-store.js` is only used server-side in Yet Vast Auth and never invoked by `createYetVastAuthClient()` / `exchangeYetVastCode()`.

---

## Part C — Implementation Report

### Files Created
1. [tests/auth-firebase-isolation-regression.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/auth-firebase-isolation-regression.test.ts) — Regression suite covering:
   - Zero Firebase initialization when importing auth modules and running OAuth start, token exchange, identity validation, session creation, session validation, cookie issuance, logout, and re-login with all Firebase env vars absent.
   - Lazy Firebase invocation only when a database operation is called (`getVmvFirestore()` / `getVmvControlPlaneApp()`).
   - Exact reproduction of gRPC `5 NOT_FOUND` (`code: 5`, `details: ""`) from `FirestoreVmvControlPlaneStore.listAssignmentsForUser()` on `vmv_units` and verification that OAuth callback, single-session `VMV_ADMIN` replacement, `SEEKER` least-privilege login, `/api/auth/me?unitSlug=demo`, `resolveUnitSeekerApi` (`503 FIRESTORE_UNAVAILABLE`), `resolveUnitAdminApi` (`503`), and logout revocation all work without modifying Yet Vast Auth and without logging `"Token exchange failed:"`.
   - Isolation of Firebase Admin initialization errors (invalid PEM key) and `claimUnitAdminAssignment()` / `getSessionRevocation()` `5 NOT_FOUND` errors (never granting `UNIT_ADMIN` from unclaimed records; never invalidating established sessions).
   - Verification that `FirestoreVmvControlPlaneStore` unit creation, listing, updates, embedded `unitAdmins[]` assignments, and transactional duplicate-slug rejection remain intact on the single `vmv_units` collection.
2. [docs/implementation/2026-12-22-fix-auth-firebase-separation-not-found.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-22-fix-auth-firebase-separation-not-found.md) — This implementation record.

### Files Modified
1. [lib/auth/rbac.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/rbac.ts)
   - Added `formatControlPlaneErrorSummary()` (logs `[code=...] message` without credentials/tokens).
   - Updated `resolvePlatformRoleAndUnits()` to wrap `getVmvControlPlaneStore()` + `store.listAssignmentsForUser()` in `try/catch`, returning fail-closed least-privilege (`VMV_ADMIN` only for strict `YETVAST_VMV_ADMIN_USER_ID`, otherwise `SEEKER`, `assignedUnitIds: []`, `controlPlaneUnavailable: true`) on any VMV Firebase init or Firestore runtime error (including `5 NOT_FOUND`).
   - Wrapped `store.claimUnitAdminAssignment()` in `try/catch` so a failed claim skips that unclaimed entry (never granting `UNIT_ADMIN` from an unverified assignment) and sets `controlPlaneUnavailable: true`.
2. [lib/auth/revocation.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/revocation.ts)
   - Kept central Yet Vast Auth `validateActiveVmvAdminSession()` strictly **first** and **outside** the VMV Firestore `try/catch` so single active VMV Admin session enforcement remains intact and fail-closed.
   - Wrapped `getVmvControlPlaneStore()` + both `store.getSessionRevocation()` calls in `evaluateSessionValidity()` inside `try/catch`, accepting the verified signed session cookie when VMV Firestore is unavailable instead of converting authenticated users into signed-out users.
   - Wrapped `getVmvControlPlaneStore()` + `saveSessionRevocation()` in `revokeSessionById()` and `revokeAllUserSessionsBefore()` inside `try/catch` with `console.warn` so VMV Firestore failures never break logout.
3. [lib/auth/context.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/context.ts)
   - Added optional `unitLookupUnavailable?: boolean` and `unitLookupErrorMessage?: string` to `ResolvedServerAuthResult`.
   - Wrapped `resolveUnitBySlug()` and `resolveDefaultLegacyUnit()` in `try/catch` so VMV Firestore errors never throw prior to `getSessionUser()` and never falsely set `unitNotFound = true`.
4. [lib/api/unit-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-auth.ts)
   - Updated `resolveUnitSeekerApi()` and `resolveUnitAdminApi()` to return HTTP `503` `{ error, code: "FIRESTORE_UNAVAILABLE" }` when `resolved.unitLookupUnavailable` is true (never `404` or `401`).
5. [app/api/auth/callback/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/callback/route.ts)
   - Split the single outer `try/catch` into explicit phase-specific handling:
     - Phase 1: `exchangeYetVastCode()` (logs `"Token exchange failed:"` **only** if token exchange actually fails).
     - Phase 2: `resolvePlatformRoleAndUnits()` (VMV Firestore errors isolated internally; least-privilege role returned).
     - Phase 3: `signSessionToken()` (logs `"Session token creation failed:"`) and `registerActiveVmvAdminSession()` for `VMV_ADMIN` only via central Yet Vast Auth (logs `"VMV Admin exclusive session registration failed:"` and fails closed).
     - Phase 4: Cookie issuance & redirect.
6. [tests/login-without-firebase.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/login-without-firebase.test.ts)
   - Expanded the `firebase-registry` mock spy to also assert `getVmvControlPlaneApp` and `getVmvFirestore` are never called during login, logout, session validation, or re-login.

### Files Explicitly Not Modified
- Yet Vast Auth repository, backend, endpoints, and configuration: **untouched**.
- `lib/auth/oauth.ts`, `lib/auth/session.ts`, `lib/auth/vmv-admin-session.ts`: **untouched**.
- `lib/db/firebase-registry.ts`, `lib/db/firestore-vmv-store.ts`, `lib/db/index.ts`, `firestore.rules`, `firestore.indexes.json`: **untouched** (single `vmv_units` collection, deterministic unit IDs, embedded `unitAdmins[]`, transactions, and fail-closed production persistence preserved intact).

### Security & Authorization Implications
- Authentication identity comes exclusively from verified Yet Vast Auth assertions and host-bound HMAC-signed cookies.
- Single active VMV Admin session enforcement remains strictly coordinated through central Yet Vast Auth (`POST /api/sessions/exclusive`) and still fails closed.
- When VMV Firestore is unavailable or returns `5 NOT_FOUND`, `UNIT_ADMIN` privileges are **never** granted (only exact single-ID `YETVAST_VMV_ADMIN_USER_ID` grants `VMV_ADMIN`; all other authenticated users resolve as `SEEKER`).
- Unclaimed UnitAdmin assignments are never treated as active if claiming fails.
- Production `getVmvControlPlaneStore()` still fails closed with `503 FIRESTORE_UNAVAILABLE` when VMV Firebase env vars are absent; no in-memory production fallback was added.

---

## Part D — Verification

All automated verification commands executed locally after the edits:

1. **TypeScript Typecheck (`npm.cmd run typecheck` → `tsc --noEmit`):** **PASSED** (`TYPECHECK_EXIT=0`, 0 errors) — re-verified after the final test edit.
2. **Complete Test Suite (`npm.cmd test` → `vitest run`):** **PASSED** (`TEST_EXIT=0`) — **26 passed (26) test files, 175 passed (175) tests, 0 failed, Duration 15.22s**.
   - *(Note: On the initial run before the test-file fix, 25/26 test files / 174/175 tests passed; 1 assertion in `tests/auth-firebase-isolation-regression.test.ts` expected the intra-module call `getVmvFirestore() -> getVmvControlPlaneApp()` to trigger the `vi.mock` export wrapper. Updated to call `getVmvControlPlaneApp()` directly and re-ran `typecheck` + full `vitest run`, passing 26/26 / 175/175.)*
   - Includes `tests/auth-firebase-isolation-regression.test.ts` (4/4 passed) and updated `tests/login-without-firebase.test.ts` (3/3 passed).
3. **ESLint (`npm.cmd run lint` → `next lint`):** **PASSED** (`LINT_EXIT=0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings).
4. **Production Build (`npm.cmd run build` → `next build`):** **PASSED** (`BUILD_EXIT=0`, compiled successfully, Next.js 15.1.11).
   - *(Note: `lint` and `build` ran cleanly in the combined run prior to the final single test-file edit; no production source file changed after `lint` and `build` passed.)*
5. **Status Distinction:**
   - **Implemented & Tested (locally):** Auth/Firebase error isolation, `5 NOT_FOUND` regression fix, phase-specific callback error handling, `503 FIRESTORE_UNAVAILABLE` unit-API error handling, and updated/new test suites.
   - **Not Yet Verified Live:** Real Vercel production login and live Cloud Firestore connectivity against the YetVastSolutions VMV Firebase project were not run in this local environment.

---

## Part E — Remaining Work

1. **Deploy Fix to Production:**
   - Commit, push, and redeploy `vastally` (`vmv.yetvast.com`) on Vercel, then verify live sign-in for VMV Admin and Seeker users.
2. **Investigate & Remediate the Underlying VMV Firebase `5 NOT_FOUND` Configuration (Database Integration Only):**
   - Because `Token exchange failed: [Error: 5 NOT_FOUND: ]` originated from Cloud Firestore returning gRPC `5 NOT_FOUND` on `vmv_units`, verify in the **VMV Firebase project** (separate from Yet Vast Auth):
     - Cloud Firestore database `(default)` exists and is created in Native mode (or if using a named database, confirm `VMV_FIREBASE_DATABASE_ID` matches its exact Database ID).
     - `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, and `VMV_FIREBASE_PRIVATE_KEY` belong to that exact VMV Firebase project and the service account has Firestore permissions.
     - Check whether `GOOGLE_APPLICATION_CREDENTIALS` is unintentionally set in the deployment environment pointing to another GCP project without Firestore (note: `lib/db/firebase-registry.ts` still supports `GOOGLE_APPLICATION_CREDENTIALS` when `VMV_FIREBASE_*` vars are all unset, so it was intentionally left untouched to avoid breaking ADC deployments; if another integration uses `GOOGLE_APPLICATION_CREDENTIALS`, configure the explicit `VMV_FIREBASE_*` trio so VMV never falls back to ADC).
   - Deploy `firestore.rules` and `firestore.indexes.json` to the VMV Firebase project if not already deployed.
3. **Optional Follow-Up:**
   - `lib/vmv/unit-pages.tsx` currently calls `notFound()` when `!resolved.unit`; updating unit SSR pages to render a dedicated `503` persistence-unavailable notice when `resolved.unitLookupUnavailable` is true can be done as a minor follow-up if desired (kept out of this minimal fix).
   - Expand `tests/vmv-admin-single-session.test.ts` mock spy to also include `getVmvControlPlaneApp` and `getVmvFirestore` for consistency with `tests/login-without-firebase.test.ts`.
