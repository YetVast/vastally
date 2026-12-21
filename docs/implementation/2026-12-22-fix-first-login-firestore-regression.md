# Implementation Record: Fix VMV First-Login Regression Without Firebase Credentials

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Related Implementation Record:** [2026-12-21-fix-add-unit-creation-persistence-listing-redirect.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-21-fix-add-unit-creation-persistence-listing-redirect.md)  
**Status:** Implemented & Verified Locally (`typecheck`, `22/22` test files / `152/152` tests, `lint`, `build`); Live production verification pending deployment.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# URGENT: FIX VMV FIRST-LOGIN REGRESSION INTRODUCED IN DECEMBER 21 IMPLEMENTATION

VMV login through Yet Vast Auth was working correctly before the latest Add Unit lifecycle implementation.

After the December 21 changes, first login redirects to:

`/?auth_error=Production Firestore persistence is not configured...`

VMV must authenticate exclusively through Yet Vast Auth. Login must never require VMV's own Firebase or Firestore connection.

## Investigation

Inspect the actual Git diff and implementation record for:

`docs/implementation/2026-12-21-fix-add-unit-creation-persistence-listing-redirect.md`

Pay particular attention to:

- `lib/db/index.ts`
- `lib/db/firebase-registry.ts`
- `lib/auth/revocation.ts`
- `lib/auth/context.ts`
- `lib/auth/session.ts`
- `lib/auth/oauth.ts`
- `app/api/auth/callback/route.ts`
- Root layout, middleware and post-login landing page.

Trace the complete first-login request lifecycle:

Yet Vast Auth → OAuth callback → identity/session validation → VMV session creation → cookie issuance → post-login redirect → role resolution → landing page.

Identify the exact function that first invokes `getVmvControlPlaneStore()` or initializes Firebase during this process.

## Required fix

1. Restore the previously working Yet Vast Auth login flow.
2. Decouple authentication and session establishment from VMV's own Firestore persistence.
3. Ensure successful Yet Vast Auth authentication can complete, establish the VMV session and redirect without Firebase credentials.
4. Session identity and authentication must come from Yet Vast Auth.
5. Any VMV-specific role, unit or administrative data lookup must use the appropriate central Yet Vast Auth API, not direct VMV Firestore.
6. Do not let optional VMV dashboard or unit-data initialization failures invalidate an already successful authentication.
7. Preserve existing OAuth security: state, nonce, PKCE, callback validation, session cookies and CSRF protections.

## Strict scope

This is a login regression fix, NOT a complete persistence migration.

Do not redesign the database architecture.
Do not introduce Firebase credentials into VMV.
Do not restore production in-memory persistence.
Do not weaken authorization or session-revocation enforcement.
Do not change Yet Vast Auth OAuth configuration unnecessarily.
Do not rewrite unrelated application functionality.

## Verification

- Test first-time login.
- Test returning-user login.
- Test logout and subsequent login.
- Test VMVAdmin, UnitAdmin and Seeker session resolution.
- Test login with all Firebase environment variables absent.
- Verify that OAuth callback and session issuance do not initialize Firebase.
- Run typecheck, tests, lint and production build.

Compare the login flow with the last known working implementation and document the exact regression and minimal correction.

Do not claim success until the login flow passes without Firebase credentials.

**Priority: Restore Yet Vast Auth login first. Address VMV control-plane persistence separately.**
````

---

## Part B — Initial Repository Findings

1. **Exact First-Login Failure Trace:**
   - `GET /api/auth/callback` (`app/api/auth/callback/route.ts`):
     - Validates OAuth `state`, PKCE `codeVerifier`, `appOrigin`, `applicationId`, `yvUserId`, and `provider === "google"` via Yet Vast Auth (`lib/auth/oauth.ts`) — zero Firebase usage here.
     - **Line 114** invokes `resolvePlatformRoleAndUnits(assertion.yvUserId, assertion.email ?? null)` (`lib/auth/rbac.ts`).
     - **`lib/auth/rbac.ts` line 69** unconditionally invokes `getVmvControlPlaneStore()`.
     - After the December 21 change made `getVmvControlPlaneStore()` throw `503 FIRESTORE_UNAVAILABLE` in `NODE_ENV === "production"` when Firebase credentials are absent, `app/api/auth/callback/route.ts` line 164 caught the error and redirected to:
       `/?auth_error=Production%20Firestore%20persistence%20is%20not%20configured...`
   - **Subsequent Session Resolution (`lib/auth/context.ts` → `resolveServerAuthContext()`):**
     - `evaluateSessionValidity(rawUser)` (`lib/auth/revocation.ts` line 48) unconditionally invoked `getVmvControlPlaneStore()`.
     - `resolvePlatformRoleAndUnits(rawUser.yvUserId, rawUser.email)` (`lib/auth/rbac.ts` line 69) unconditionally invoked `getVmvControlPlaneStore()`.
     - `app/layout.tsx` caught the error and degraded every authenticated user to `context: null` (signed out).
   - **Sign-Out (`app/api/auth/signout/route.ts`):**
     - Invoked `revokeSessionById()` (`lib/auth/revocation.ts` line 12), which also called `getVmvControlPlaneStore()`.

2. **Comparison with Pre-December-21 Behavior:**
   - Previously, `getVmvControlPlaneStore()` silently fell back to `InMemoryVmvControlPlaneStore` in production when Firebase env vars were absent, which inadvertently allowed login/callback/session checks to avoid throwing.
   - The December 21 change correctly stopped production unit persistence from silently writing to ephemeral instance memory, but did not decouple `lib/auth/rbac.ts` and `lib/auth/revocation.ts` from requiring VMV's Firestore store during login and session validation.

3. **Unchanged Safe Paths Verified:**
   - `lib/auth/oauth.ts`, `lib/auth/session.ts`, `app/api/auth/signin/route.ts`, `app/api/auth/me/route.ts`, and `app/page.tsx` have zero Firebase/Firestore imports.
   - `app/layout.tsx` already wrapped `vmvPlatformService.listPublicActiveUnits().catch(() => [])`.
   - `app/vmv-admin/page.tsx` already wrapped `vmvPlatformService.listUnitsForVmvAdmin()` and displayed a distinct error card instead of crashing or redirecting.

---

## Part C — Implementation Report

Minimal, surgical correction keeping production fail-closed unit persistence (`getVmvControlPlaneStore()` still throws `503 FIRESTORE_UNAVAILABLE`) while completely decoupling Yet Vast Auth login, session issuance, and session validation from VMV's own Firestore.

### Files Created
1. [tests/login-without-firebase.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/login-without-firebase.test.ts)
   - Regression suite running in `NODE_ENV="production"` with all `FIREBASE_*` and `GOOGLE_APPLICATION_CREDENTIALS` env vars deleted and `getDefaultFirestore` spied to verify it is never called.
   - Covers: first-time & returning `VMV_ADMIN` login, `/vmv-admin` rendering with explicit persistence notice, logout & re-login, `SEEKER` login (never elevates to `UNIT_ADMIN`), `UNIT_ADMIN` resolution + strict session revocation when VMV control-plane store IS configured, and verification that `getVmvControlPlaneStore()` still fails closed without Firebase.
2. [docs/implementation/2026-12-22-fix-first-login-firestore-regression.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-22-fix-first-login-firestore-regression.md)
   - This implementation record.

### Files Modified
1. [lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts)
   - Exported `isVmvControlPlanePersistenceConfigured()` (pure env/state check; zero Firebase initialization; zero throwing; **does NOT restore production in-memory persistence**).
2. [lib/auth/rbac.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/rbac.ts)
   - Updated `resolvePlatformRoleAndUnits()` to skip `getVmvControlPlaneStore()` when `!isVmvControlPlanePersistenceConfigured()` (and fall back identically on `FIRESTORE_UNAVAILABLE` with a `console.warn`).
   - Fail-closed least-privilege resolution when VMV control-plane store is absent: grants `VMV_ADMIN` strictly for the exact single-ID `YETVAST_VMV_ADMIN_USER_ID` match; all other authenticated Yet Vast Auth users resolve as `SEEKER` (`assignedUnitIds: []`, never `UNIT_ADMIN`).
3. [lib/auth/revocation.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/revocation.ts)
   - Guarded `revokeSessionById()`, `revokeAllUserSessionsBefore()`, and `evaluateSessionValidity()` with `isVmvControlPlanePersistenceConfigured()` (and `FIRESTORE_UNAVAILABLE` catch in `evaluateSessionValidity()`).
   - Preserves full persistent `SESSION` and `USER_BEFORE` revocation enforcement whenever VMV's control-plane store IS configured.
   - Logs a clear `console.warn` when skipping persistent revocation writes without Firestore; never creates an in-memory store.

### Security & Scope Invariants Preserved
- OAuth `state`, PKCE `codeVerifier`, `appOrigin`, `applicationId`, `provider === "google"`, host-bound `HttpOnly`/`Secure`/`SameSite=Lax` cookies, and CSRF checks are completely untouched.
- Production unit persistence (`getVmvControlPlaneStore()`) still fails closed with `503 FIRESTORE_UNAVAILABLE` when Firebase credentials are absent.
- `UNIT_ADMIN` privileges are never granted without a verified persistent assignment store.
- When VMV control-plane persistence is configured, live assignment claiming and session revocation enforcement behave identically to before.

---

## Part D — Verification

All automated verification checks ran after the final edit:

1. **TypeScript Typecheck (`npm.cmd run typecheck` → `tsc --noEmit`):** **PASSED** (`exit code 0`, 0 errors).
2. **Automated Test Suite (`npm.cmd test` → `vitest run`):** **PASSED** (`exit code 0`) — **22 passed (22) test files, 152 passed (152) tests, 0 failed, 0 skipped, Duration 15.08s**.
   - Includes `tests/login-without-firebase.test.ts` (3/3 passed) confirming zero `getDefaultFirestore` calls across first-time login, returning login, logout, re-login, `VMV_ADMIN`, and `SEEKER` flows in `NODE_ENV="production"` with all Firebase env vars absent, plus `UNIT_ADMIN` resolution and strict session revocation when the control-plane store is configured.
3. **ESLint (`npm.cmd run lint` → `next lint`):** **PASSED** (`exit code 0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings).
4. **Production Build (`npm.cmd run build` → `next build`):** **PASSED** (`exit code 0`, Next.js 15.1.11).
5. **Live Production Verification Status:** **Not yet verified live** (requires pushing and redeploying to Vercel).

---

## Part E — Remaining Work

1. **Deploy & Verify Live Login:**
   - Push changes to `origin/main` and redeploy `vmv.yetvast.com` on Vercel.
   - Sign in with Yet Vast Auth and confirm the callback sets the session cookie and redirects to `/vmv-admin` (for `YETVAST_VMV_ADMIN_USER_ID`) or `/` (for Seekers) with zero `/?auth_error=Production Firestore persistence is not configured...` redirects.
2. **Separate Follow-Up — VMV Control-Plane Persistence:**
   - Configure VMV's persistent control-plane store (Firebase credentials or central Yet Vast Auth API) separately so Add Unit, Edit Unit, UnitAdmin assignments, and persistent session revocation records are backed by a durable store in production.
   - *(Note: Prompt item 5 requests moving VMV-specific role/unit/admin lookups to central Yet Vast Auth APIs; that is a separate architectural migration and was intentionally deferred per the Strict Scope instruction.)*
