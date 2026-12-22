# 2026-12-22 — Remove VMV Firestore Dependency from Auth Callback While Preserving Single Active VMV Admin Session

- **Status:** Implemented & locally verified (both repositories built, typechecked, linted, and unit/integration tested; **live production deployment pending**).
- **Repositories affected:**
  - `YetVastSolutions/yetvast-auth` (central authentication authority)
  - `YetVastSolutions/vastally` (VMV consumer application)

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original prompt supplied for this task:

```markdown
# URGENT: REMOVE VMV FIRESTORE DEPENDENCY FROM AUTH CALLBACK WHILE PRESERVING SINGLE ACTIVE VMV ADMIN SESSION

The December 22 implementation introduced deterministic unit IDs, strict VMV Admin identity enforcement, and single active VMV Admin session enforcement.

However, the single-session implementation has reintroduced a critical authentication dependency.

## 1. Exact problem

The earlier first-login regression fix deliberately decoupled Yet Vast Auth authentication and VMV session establishment from VMV Firestore.

The subsequent implementation introduced:

- `lib/auth/vmv-admin-session.ts`
- `vmv_runtime_state/admin_session`
- Firestore-backed session replacement during `app/api/auth/callback/route.ts`
- Firestore-backed active-session validation through `lib/auth/revocation.ts`

This means the OAuth callback and VMV Admin session establishment now depend on VMV control-plane Firestore availability.

This is not acceptable.

## 2. Required architecture

Authentication belongs to the central Yet Vast Auth system.

VMV must not require its own Firebase or Firestore credentials to:
- Complete Yet Vast Auth OAuth.
- Validate the returned identity.
- Establish the VMV authentication session.
- Issue the VMV session cookie.
- Redirect the authenticated user.
- Validate the authenticated identity.

Move the exclusive VMV Admin session coordination to the central Yet Vast Auth backend.

The central Yet Vast Auth backend must provide the authoritative, persistent session coordination mechanism for the single VMV Admin session requirement.

## 3. Single active VMV Admin session

Preserve the existing requirement:

Only one VMV Admin session may be active across all devices, browser tabs, and application server instances.

Required behavior:

1. Successful VMV Admin authentication registers the new active session through the central Yet Vast Auth backend.
2. Registering a new session atomically replaces the previous active VMV Admin session.
3. Every VMV Admin request validates its session against the authoritative active-session state.
4. Previous sessions become invalid immediately after replacement.
5. Logout uses atomic compare-and-clear semantics so a stale session cannot invalidate a newer session.
6. Session expiration is enforced.
7. Concurrent session establishment must not leave multiple active sessions.

Do not implement this using VMV's Firestore database.

## 4. Inspect Yet Vast Auth before implementation

Inspect the actual Yet Vast Auth repository and existing APIs.

Identify:
- Existing session issuance and validation mechanisms.
- Existing session revocation infrastructure.
- Existing server-to-server authentication mechanisms.
- Existing session storage and atomic update capabilities.
- Existing service contracts exposed to consumer applications.

Reuse existing capabilities wherever possible.

If the required functionality does not exist, implement the smallest appropriate extension in the central Yet Vast Auth backend and expose a secure, authenticated server-to-server contract for VMV.

Do not invent API endpoints or assume capabilities without inspecting the actual implementation.

## 5. VMV implementation changes

Inspect and update:

- `lib/auth/vmv-admin-session.ts`
- `lib/auth/revocation.ts`
- `lib/auth/context.ts`
- `lib/auth/rbac.ts`
- `app/api/auth/callback/route.ts`
- `app/api/auth/signout/route.ts`
- `lib/api/vmv-auth.ts`
- Related layouts, middleware, and session handling.

Remove the dependency on `getVmvControlPlaneStore()` for VMV Admin session registration, replacement, and validation.

Remove the VMV Firestore dependency from the OAuth callback and authentication lifecycle.

Keep `vmv_runtime_state/admin_session` out of the VMV Firestore authentication path. Do not leave a hidden fallback that accesses it.

## 6. Preserve existing security

Do not weaken:
- OAuth state validation.
- Nonce validation.
- PKCE.
- Callback validation.
- Session cookie security.
- CSRF protections.
- Yet Vast Auth identity verification.
- Strict `YETVAST_VMV_ADMIN_USER_ID` verification.
- VMV RBAC.
- Session expiration.
- Session replacement enforcement.

Do not restore production in-memory persistence.

## 7. Preserve other VMV functionality

This task must not redesign VMV unit persistence.

Keep:
- Deterministic unit IDs.
- Existing `vmv_units` collection and one-document-per-unit architecture.
- Embedded UnitAdmin assignments.
- Existing unit lifecycle.
- Existing VMV control-plane Firestore persistence for unit and administrative data.

Firebase-dependent unit operations may fail independently when VMV Firestore is unavailable. They must not invalidate successful Yet Vast Auth authentication.

## 8. Required regression tests

Test with every VMV Firebase environment variable absent:

- First-time Yet Vast Auth login.
- Returning-user login.
- VMV Admin session establishment.
- UnitAdmin login and resolution.
- Seeker login and resolution.
- Logout and subsequent login.
- OAuth callback completion.
- Session cookie issuance.
- Authenticated landing-page rendering.

Verify that none of these authentication operations initializes or calls VMV Firestore.

Test exclusive VMV Admin sessions:
- First session becomes active.
- Second session replaces the first.
- Previous session is rejected.
- Concurrent registration remains atomic.
- Stale logout cannot clear a newer session.
- Expired sessions are rejected.
- Enforcement works across application instances.

## 9. Verification and reporting

Run:
- TypeScript checks.
- Complete test suite.
- Lint.
- Production build.

Document:
- Exact cause of the regression.
- Existing Yet Vast Auth capabilities reused.
- Any central Auth backend changes.
- Exact server-to-server contract.
- VMV files modified.
- Confirmation that OAuth callback no longer accesses VMV Firestore.
- Confirmation that exclusive session enforcement remains persistent and cross-instance.
- Test results.

Do not claim completion until the authentication flow works without any VMV Firebase credentials.

**Priority: Authentication independence and persistent single-session security must both be preserved.**
```

### Clarifications & Scope Boundaries
- No supplementary prompt amendments were issued.
- Explicit invariants:
  - Do not weaken single active VMV Admin session enforcement or fail open when central Auth is unreachable or `YETVAST_AUTH_CLIENT_SECRET` is invalid/missing.
  - Do not leave any fallback to `vmv_runtime_state/admin_session` or VMV Firestore in the authentication or VMV Admin single-session path.
  - Do not restore production in-memory persistence.
  - Keep unit persistence (`vmv_units`, deterministic unit IDs, embedded `unitAdmins[]`) unchanged.
  - Transmit only SHA-256 hashes of session IDs over the wire (`session_id_hash`); never transmit or persist raw session IDs in central Auth.

---

## Part B — Initial Repository Findings

### Exact Cause of the Regression
- Commit `7885680` (`docs/implementation/2026-12-22-fix-first-login-firestore-regression.md`) had decoupled `resolvePlatformRoleAndUnits()` and `evaluateSessionValidity()` from VMV Firestore when `isVmvControlPlanePersistenceConfigured()` returned `false`.
- Commit `4e4ee16` ("VMV Unit IDs and Single Active VMV Admin Session") introduced:
  - `lib/auth/vmv-admin-session.ts` calling `getVmvControlPlaneStore()` to atomically register, validate, and compare-and-clear the active VMV Admin session in VMV Firestore document `vmv_runtime_state/admin_session`.
  - `app/api/auth/callback/route.ts` unconditionally calling `registerActiveVmvAdminSession(...)` for `platformRole === "VMV_ADMIN"` during OAuth callback.
  - `app/api/auth/signout/route.ts` calling `clearActiveVmvAdminSessionIfMatches(...)` on sign-out.
  - `lib/auth/revocation.ts` calling `validateActiveVmvAdminSession(...)` inside `evaluateSessionValidity()`, which threw `FIRESTORE_UNAVAILABLE` whenever VMV Firebase env vars were absent.

### Existing Yet Vast Auth Capabilities Reused
- **Application authentication:** Timing-safe SHA-256 `client_secret` verification + `isApplicationApproved` checks on `SessionAndApplicationService`.
- **Transactional persistence (`AuthPersistenceTx`):** Existing Firestore transaction layer (`firestore-store.ts`) and non-production in-memory store (`in-memory-store.ts`) supporting atomic read-modify-write across instances.
- **Audit logging:** Existing `"session.rotated"` and `"session.revoked"` audit event types in `SessionAndApplicationService`.
- **Discovery & config helpers in VMV:** Existing `resolveCentralAuthConfig` and `discoverApplicationForStorage` in `lib/github/yetvast-central-storage-client.ts`.
- **Security infrastructure:** Existing Zod strict validation, `rateLimiter.assertWithinLimit(...)`, `errorJsonResponse(...)`, `Cache-Control: no-store`, and `X-Content-Type-Options: nosniff`.

### Gaps Identified Before Implementation
- Yet Vast Auth had no consumer-callable server-to-server endpoint for atomic exclusive application session-slot coordination (`register` / `validate` / compare-and-clear `clear`).
- Eight VMV test files relied on `registerActiveVmvAdminSession(...)` hitting VMV Firestore or running before `globalThis.fetch` was mocked, and two discovery tests (`tests/oauth-discovery.test.ts` and `tests/admin-settings-dynamic-config.test.tsx`) tested Public Client PKCE identity OAuth using a `VMV_ADMIN` user ID with a stale/absent `YETVAST_AUTH_CLIENT_SECRET`.

---

## Part C — Implementation Report

### 1. Central Yet Vast Auth Backend Changes (`YetVastSolutions/yetvast-auth`)

**Files modified (5):**
- `packages/auth/src/sessions/contracts.ts` — Added `ExclusiveApplicationSessionRecord`.
- `packages/auth/src/persistence/contracts.ts` — Added `getExclusiveApplicationSession` and `saveExclusiveApplicationSession` to `AuthPersistenceTx`.
- `packages/auth/src/persistence/in-memory-store.ts` — Implemented both methods with an `exclusiveAppSessions` Map in `NonProductionInMemoryAuthStore`.
- `packages/auth/src/persistence/firestore-store.ts` — Implemented both methods transactionally under `{prefix}applicationExclusiveSessions/{encodeURIComponent(applicationId)}__{encodeURIComponent(slotKey)}`.
- `packages/auth/src/sessions/service.ts` (+251 lines) — Added:
  - `assertExclusiveSessionAppAuthorized` (verifies `app_id`, timing-safe SHA-256 `client_secret`, and `isApplicationApproved`)
  - `normalizeExclusiveSlotParams` (validates `slotKey` matching `^[a-z0-9][a-z0-9_-]{0,63}$` and 64-char hex `sessionIdHash`)
  - `registerExclusiveApplicationSession` (atomic replacement; emits `"session.rotated"` audit event with `details: { mode: "exclusive_slot", slotKey }`)
  - `validateExclusiveApplicationSession` (checks active hash match and expiry)
  - `clearExclusiveApplicationSessionIfMatches` (atomic compare-and-clear; emits `"session.revoked"` audit event when cleared)

**Files created (2):**
- `apps/auth-server/src/app/api/sessions/exclusive/route.ts` — New `POST /api/sessions/exclusive` endpoint.
- `packages/auth/tests/exclusive-application-session.test.ts` — Unit tests for register, replace, validate, expiry, compare-and-clear, and authorization.

**Exact Server-to-Server Contract (`POST /api/sessions/exclusive`):**
- Headers returned: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`.
- Rate limit: `300` requests / `60_000` ms (`sessions_exclusive`).
- Strict Zod discriminated union on `action`:
  - Shared fields: `app_id` (non-empty string), `client_secret` (non-empty string), `slot_key` (`1..64` chars), `session_id_hash` (64-char hex SHA-256).
  - `action: "register"` — adds `yv_user_id`, optional `issued_at`, `expires_at`. Atomically replaces any previous session hash in the slot and returns `{ ok: true, applicationId, slotKey, yvUserId, issuedAt, expiresAt, replacedPrevious }`.
  - `action: "validate"` — adds `yv_user_id`. Returns `{ valid: true, expiresAt }` or `{ valid: false, reason }`.
  - `action: "clear"` — adds optional `reason` (max 120 chars). Atomically clears only if `session_id_hash` matches current active hash and returns `{ ok: true, cleared }`.

### 2. VMV Consumer Changes (`YetVastSolutions/vastally`)

**Production files modified (4):**
- `lib/auth/vmv-admin-session.ts` — Completely removed `getVmvControlPlaneStore()` and `isVmvControlPlanePersistenceConfigured()`. Now coordinates exclusive `slot_key: "admin_session"` strictly through central Yet Vast Auth `POST /api/sessions/exclusive` using SHA-256 hashed session IDs (`hashVmvAdminSessionId`). Reuses `resolveCentralAuthConfig` + `discoverApplicationForStorage` with a 5-minute `appIdCache` keyed by `(authServerOrigin, sha256(clientSecret), origin)` and exports `clearVmvAdminSessionDiscoveryCache()`. Fails closed with explicit errors if `YETVAST_AUTH_CLIENT_SECRET` is missing/invalid or central Auth is unreachable; **zero fallback to VMV Firestore**.
- `lib/auth/revocation.ts` — Moved `if (isVmvAdminUserId(user.yvUserId)) { validateActiveVmvAdminSession(...) }` **above** `if (!isVmvControlPlanePersistenceConfigured())` so VMV Admin single-session validation executes against central Yet Vast Auth even when all VMV Firebase env vars are absent. Non-admin session checks continue to skip VMV Firestore when unconfigured.
- `app/api/auth/callback/route.ts` — Passes `requestOrigin: origin` to `registerActiveVmvAdminSession(...)`.
- `app/api/auth/signout/route.ts` — Passes `origin` to `clearActiveVmvAdminSessionIfMatches(parsed.sessionId, "user_sign_out", origin)`.

**Test & helper files modified (11):**
- `tests/helpers/mock-yetvast-central-storage.ts` — Added `POST /api/sessions/exclusive` (`register`, `validate`, `clear`) backed by an in-memory `exclusiveSessions` Map.
- `tests/vmv-admin-single-session.test.ts` — Runs in `NODE_ENV="production"` with zero `FIREBASE_*` / `VMV_FIREBASE_*` env vars, spies on `getDefaultFirestore` to assert zero calls, and verifies cross-instance replacement, stale logout protection, expiry, and concurrent atomic registration.
- `tests/login-without-firebase.test.ts` — Sets `YETVAST_AUTH_CLIENT_SECRET`, clears discovery cache, and handles `POST /api/applications/discover` + `POST /api/sessions/exclusive`.
- `tests/oauth-discovery.test.ts` — Added `POST /api/applications/discover` and `POST /api/sessions/exclusive` handling to the test harness; generates a client secret via `service.generateClientSecret(...)` for the VMV Admin callback test; keeps the Public Client (PKCE Only) stale-secret test exercising a non-VMV-admin user (`seeker_public_pkce_user`).
- `tests/admin-settings-dynamic-config.test.tsx` — Calls `clearVmvAdminSessionDiscoveryCache()` and exercises the Public Client (PKCE Only) stale-secret identity test with a non-VMV-admin user (`seeker_public_dyn`).
- `tests/seeker-routes-and-ui.test.ts` — Installs `mockAdmin` and clears discovery cache before calling `registerActiveVmvAdminSession(...)`.
- `tests/test-data-workflow.test.ts` — Sets `YETVAST_AUTH_ORIGIN` / `YETVAST_AUTH_CLIENT_SECRET`, clears discovery cache, and installs `createMockYetVastCentralStorage(...)` in `beforeEach` (restoring in `afterEach`).
- `tests/unit-creation-lifecycle.test.tsx` — Installs a shared `centralMock` in `beforeEach` before `registerActiveVmvAdminSession(...)` and reuses it across tests (including `setState({ failOnPathSubstring: "unit.json" })`).
- `tests/vmv-firebase-single-collection.test.ts` — Installs central mock and secret before `registerActiveVmvAdminSession(...)` in the RBAC test (restoring in `afterEach`).
- `tests/vmv-github-storage-authorization.test.ts` — Installs shared `centralMock` in `beforeEach` before `registerActiveVmvAdminSession(...)` and reuses it across tests.
- `tests/vmv-platform.test.ts` — Installs shared `activeCentralMock` in `beforeEach` before `registerActiveVmvAdminSession(...)` and updates it inside `installMockCentralGitHub` and the partial-failure test.

### 3. Auth-Path Firestore Audit
Verified via `Select-String` across `lib/auth/vmv-admin-session.ts`, `lib/auth/revocation.ts`, `lib/auth/context.ts`, `lib/auth/rbac.ts`, `lib/api/vmv-auth.ts`, `app/api/auth/callback/route.ts`, `app/api/auth/signout/route.ts`, and `app/api/auth/signin/route.ts`:
- **Zero** references to `getVmvControlPlaneStore`, `vmv_runtime_state`, Firebase, or Firestore in `vmv-admin-session.ts`, `context.ts`, `vmv-auth.ts`, `callback/route.ts`, `signout/route.ts`, or `signin/route.ts`.
- In `revocation.ts`, the VMV Admin branch calls central Yet Vast Auth `validateActiveVmvAdminSession(...)` **before** checking `isVmvControlPlanePersistenceConfigured()`.
- In `rbac.ts`, `isVmvAdminUserId` resolves before any VMV Firestore lookup, and non-admin lookups skip VMV Firestore when unconfigured.
- Note: Legacy `vmv_runtime_state/admin_session` methods inside `lib/db/firestore-vmv-store.ts` were left untouched (no unit persistence redesign) and are **completely unreachable** from authentication and session handling.

### 4. Security Implications & Boundaries
- **Confidential vs. Public PKCE split:**
  - Identity OAuth (`GET /api/applications/discover` + `POST /api/token` without `client_secret`) remains Public Client PKCE for Seekers, UnitAdmins, and the identity step of VMV Admin sign-in.
  - Exclusive VMV Admin session coordination (`POST /api/sessions/exclusive`) is strictly **confidential server-to-server** using `YETVAST_AUTH_CLIENT_SECRET` so no public client or browser can overwrite or clear the sole VMV Admin session slot.
- **No raw session IDs leave VMV:** Only `sha256Hex(sessionId)` is transmitted and stored under `{prefix}applicationExclusiveSessions/{applicationId}__{slotKey}`.
- **Fail-closed:** Missing/invalid `YETVAST_AUTH_CLIENT_SECRET` or unreachable central Auth fails VMV Admin sign-in/validation explicitly instead of falling back to VMV Firestore or bypassing single-session enforcement.
- **Preserved controls:** OAuth `state`, PKCE `S256`, callback origin/app validation, host-bound `httpOnly` `sameSite: "lax"` cookies, CSRF protections, strict `YETVAST_VMV_ADMIN_USER_ID`, RBAC, `vmv_units` single-collection persistence, and production fail-closed `getVmvControlPlaneStore()`.

---

## Part D — Verification

### `YetVastSolutions/yetvast-auth`
Command run:
```powershell
npm.cmd run build --workspace=@yetvast/auth
npm.cmd run typecheck --workspace=@yetvast/auth
npm.cmd run typecheck --workspace=@yetvast/auth-server
npm.cmd run test --workspace=@yetvast/auth
npm.cmd run test --workspace=@yetvast/auth-server
npm.cmd run lint --workspace=@yetvast/auth-server
npm.cmd run build --workspace=@yetvast/auth-server
```
Results (exit code `0` for all):
- `@yetvast/auth` build (`tsc -p tsconfig.build.json`): **PASSED**
- `@yetvast/auth` typecheck (`tsc -p tsconfig.json --noEmit`): **PASSED**
- `@yetvast/auth-server` typecheck (`tsc --noEmit`): **PASSED**
- `@yetvast/auth` tests (`vitest run`): **30 passed (30) test files, 302 passed (302) tests, Duration 9.97s** (includes `tests/exclusive-application-session.test.ts` — 2 tests, 58ms)
- `@yetvast/auth-server` tests (`vitest run`): **15 passed (15) test files, 180 passed (180) tests, Duration 11.43s**
- `@yetvast/auth-server` lint (`eslint .`): **PASSED** (0 errors)
- `@yetvast/auth-server` production build (`next build`, Next.js 16.4.6 Turbopack): **PASSED** — compiled in 15.7s, TypeScript finished in 19.6s, route `ƒ /api/sessions/exclusive` built.

### `YetVastSolutions/vastally` (VMV)
Command run:
```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run lint
npm.cmd run build
```
Results (exit code `0` for all):
- `npm.cmd run typecheck` (`tsc --noEmit`): **PASSED** (0 errors)
- `npm.cmd test` (`vitest run`): **25 passed (25) test files, 171 passed (171) tests, Duration 16.38s**
  - Includes `tests/vmv-admin-single-session.test.ts` (2 tests, 247ms)
  - Includes `tests/login-without-firebase.test.ts` (3 tests, 264ms)
  - Includes `tests/oauth-discovery.test.ts` (8 tests, 289ms)
  - Includes `tests/admin-settings-dynamic-config.test.tsx` (2 tests, 312ms)
  - Includes `tests/vmv-firebase-single-collection.test.ts` (5 tests, 1502ms)
  - Includes `tests/vmv-github-storage-authorization.test.ts` (4 tests)
  - Includes `tests/vmv-platform.test.ts` (6 tests)
  - Includes `tests/unit-creation-lifecycle.test.tsx` (5 tests)
  - Includes `tests/test-data-workflow.test.ts` (7 tests, 8282ms)
  - Includes `tests/seeker-routes-and-ui.test.ts` (8 tests)
- `npm.cmd run lint` (`next lint`): **PASSED** (0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, and `SeekerOnboarding.tsx`).
- `npm.cmd run build` (`next build`, Next.js 15.1.11): **PASSED** (compiled, linted, typechecked, and emitted all routes cleanly).

*(Observed expected test stderr warnings in `login-without-firebase.test.ts` and `vmv-admin-single-session.test.ts`: `Skipping persistent session revocation write because VMV control-plane Firestore is not configured.` — confirms non-admin revocation writes gracefully skip VMV Firestore when unconfigured.)*

---

## Part E — Remaining Work

### Classification
- **Implemented:** Central `POST /api/sessions/exclusive` endpoint + Firestore persistence in `yetvast-auth`; `vastally` auth callback, signout, revocation, and VMV Admin single-session client migrated off VMV Firestore.
- **Tested:** All unit/integration tests, typechecks, lints, and production builds in both repositories pass locally.
- **Documented:** This implementation record.
- **Planned / Pending Live Deployment:** Neither `yetvast-auth` nor `vastally` has been deployed to production (`https://auth.yetvast.com` / `https://vmv.yetvast.com`) or verified against live Vercel/Firestore instances in this task.

### Critical Deployment Ordering & Environment Requirements
1. **Deploy `yetvast-auth` (`auth.yetvast.com`) FIRST** (or before switching traffic to the new `vastally` build) so `POST /api/sessions/exclusive` is live before VMV calls it.
2. **Verify `YETVAST_AUTH_CLIENT_SECRET`** is configured in the VMV production environment (`vmv.yetvast.com`) and matches the active confidential client secret registered for `vmv-yetvast-com` in Yet Vast Auth. Without it, VMV Admin login/validation intentionally fails closed.
3. **Deploy `vastally` (`vmv.yetvast.com`)** after `yetvast-auth` is live.
4. **Live smoke test:** Confirm VMV Admin login, second-device session replacement, stale logout rejection, Seeker login, and logout work in production with zero VMV Firebase dependency in the auth flow.

### Known Limitations / Follow-ups
- Legacy `vmv_runtime_state/admin_session` helper methods remain in `lib/db/firestore-vmv-store.ts` (unreachable from auth). They can be removed in a separate cleanup task once production migration is confirmed.
- Because VMV Admin login now coordinates exclusively via confidential server-to-server `POST /api/sessions/exclusive`, `vmv.yetvast.com` requires a valid `YETVAST_AUTH_CLIENT_SECRET` at runtime for VMV Admin authentication (Seekers and UnitAdmins remain Public Client PKCE only).
- Pre-existing `@next/next/no-img-element` warnings in 3 UI components are unrelated to this task and unchanged.
