# Implementation Record: Migrate VastAlliance to Dynamic Yet Vast Auth Identity Discovery

- **Date:** 2026-11-26
- **Product / Repository:** VastAlliance (`vastally`)
- **Organization:** Yet Vast Solutions (YVS)
- **Central Authority:** Yet Vast Auth (`https://auth.yetvast.com`, central repository `yetvast-auth`)

---

## Part A — Original Implementation Prompt

```markdown
# CONTINUATION: Fix VastAlliance Authentication — Migrate to Dynamic Yet Vast Auth Identity Discovery

The previous Yet Vast Auth implementation is complete at source-code level, but VastAlliance still experiences `APPLICATION_NOT_REGISTERED`.

The latest implementation report identified the remaining root cause:

- VastAlliance still uses `@yetvast/auth@0.2.0`.
- `lib/auth/oauth.ts` still sends `process.env.YETVAST_APP_ID || "vastalliance"`.
- The new `@yetvast/auth@0.3.0` provides dynamic origin-based application discovery through `createYetVastAuthClient`.
- The updated packages have not yet been published.
- The updated Yet Vast Auth server has not yet been deployed.

## Objective

Complete the migration of VastAlliance to the new dynamic identity-discovery architecture.

Do not introduce application-specific fixes into Yet Vast Auth.

## Phase 1 — Inspect the current integration

Inspect the entire VastAlliance repository, especially:

- `lib/auth/oauth.ts`
- Authentication configuration and callbacks.
- Login initiation and authorization URL generation.
- Callback handling and token exchange.
- Package.json and lockfile.
- Environment variable usage.
- Existing Yet Vast Auth integration documentation.

Trace the complete authentication lifecycle.

Identify every location where an application ID is supplied, constructed, cached or passed to Yet Vast Auth.

## Phase 2 — Verify package availability

Inspect the existing published GitHub Packages versions and local workspace artifacts.

Required integration version: the compatible `@yetvast/auth` release containing `createYetVastAuthClient` and origin-based discovery.

If the required package is not published:

- Do not silently use an older version.
- Determine the required release artifacts and dependency compatibility.
- Report whether package publication is possible with the existing credentials.
- Do not publish or modify unrelated packages without authorization.

## Phase 3 — Migrate VastAlliance to dynamic discovery

Use the documented `createYetVastAuthClient` integration.

Requirements:

1. Obtain application identity through the central discovery mechanism.
2. Derive the application origin from the actual trusted application runtime/configuration, following the existing SDK contract.
3. Discover the canonical registered identity dynamically.
4. Use the discovered identity throughout the authorization and token-exchange lifecycle.
5. Ensure the callback URL is derived or validated according to the central registry contract.
6. Remove `YETVAST_APP_ID` as an authentication identity override.
7. Remove the `"vastalliance"` fallback.
8. Remove duplicate application identity configuration.
9. Ensure discovery failures produce explicit diagnostics rather than silently falling back to a guessed identifier.
10. Preserve existing Google authentication, user identity, sessions and callback behaviour.

Do not hardcode:

- VastAlliance application ID.
- Registration ID.
- Logical application ID.
- Application-specific aliases.
- Application identity mappings.

The consumer must discover its identity, not know its centrally generated ID in advance.

## Phase 4 — Verify the complete authentication lifecycle

Test:

1. Application origin discovery.
2. Discovery response validation.
3. Login initiation.
4. Authorization request.
5. Google OAuth redirect.
6. OAuth callback.
7. Authorization code exchange.
8. Session creation.
9. Existing user identity persistence.
10. Logout and subsequent login.

Verify that the same discovered canonical identity is used consistently throughout the flow.

## Phase 5 — Production integration

Inspect whether the updated Yet Vast Auth server has been deployed.

If not, identify the required deployment and package-release steps.

Inspect Vercel environment variables and remove obsolete application-ID configuration only after confirming it is no longer referenced.

Do not introduce any new hardcoded identity environment variables.

Do not modify production user records or existing application registrations.

## Phase 6 — Regression testing

Verify that:

- VastAlliance no longer sends `"vastalliance"` as a manually configured application ID.
- No fallback application identifier exists.
- Discovery returns the registered canonical identity.
- Wrong origins are rejected.
- Unknown applications are rejected.
- Existing Google authentication still works.
- Existing users retain their identities.
- Typecheck, lint, tests and production build pass.

## Final report

Report:

1. Exact files changed.
2. Old versus new authentication flow.
3. Package versions before and after.
4. Whether the central server deployment is current.
5. Environment variables removed or retained.
6. Tests and actual results.
7. Remaining deployment steps.

Do not modify Yet Vast Auth central source code to accommodate a consumer-side legacy identifier.

**Acceptance criterion:** VastAlliance must authenticate successfully using dynamically discovered canonical application identity, without any hardcoded application ID or application-specific exception in either the consumer's authentication integration or Yet Vast Auth shared code.
```

---

## Part B — Initial Repository, Package & Live Production Findings

1. **Consumer Auth Implementation Before Migration:**
   - `package.json` and `package-lock.json` pinned `"@yetvast/auth": "^0.2.0"` (`0.2.0` resolved) and `"@yetvast/auth-ui": "^0.2.0"` (`0.2.0` resolved).
   - A full source search across `app/`, `components/`, `lib/`, `services/`, `tests/`, and `types/` confirmed `@yetvast/auth-ui` was not imported anywhere in VastAlliance (VastAlliance uses pure CSS Modules and local tokens in `lib/tokens/tokens.css`).
   - `lib/auth/oauth.ts` defined `getApplicationId()` reading `process.env.YETVAST_APP_ID || "vastalliance"` and passed that legacy slug to synchronous `createAppAuthorizeRedirect(...)` and `exchangeCodeForAssertion(...)`.
   - `app/api/auth/signin/route.ts` invoked `initiateYetVastGoogleLogin(origin)` synchronously and stored `{ state, codeVerifier }` in `yv_alliance_oauth_flow`.
   - `app/api/auth/callback/route.ts` invoked `exchangeYetVastCode(...)`, validated `assertion.yvUserId`, resolved role via `YETVAST_APP_ADMIN_USER_IDS`, and issued host-bound `yv_alliance_session` cookies.
   - `app/api/auth/signout/route.ts` cleared `yv_alliance_session` (`SESSION_COOKIE_NAME`) but did not explicitly clear any stale `yv_alliance_oauth_flow` cookie.
   - `.env.example` included `YETVAST_APP_ID="vastalliance"`.
   - Baseline compliance check (`yetvast-auth/scripts/check-consumer-auth-compliance.mjs`) failed on `.env.example:9` and `lib/auth/oauth.ts:8` (2 Rule 1 violations).
2. **GitHub Packages Availability & Compatibility (Phase 2):**
   - `npm whoami --registry=https://npm.pkg.github.com` succeeded as `yvnow`.
   - `@yetvast/auth@0.3.0` is published (`2026-11-18T20:44:03Z`, `gitHead: 7c38b6ac8ec5d9a680b3d62a7845aeea648585a1`) and includes `createYetVastAuthClient`, `YetVastAuthConsumerClient`, `discoverApplicationIdentity`, `createAppAuthorizeRedirect`, `exchangeCodeForAssertion`, `verifyApplicationAssertionJwt`, `clearApplicationDiscoveryCache`, `normalizeApplicationOrigin`, and `deriveCanonicalCallbackUrl` with matching `firebase-admin@^14.5.1` and `zod@^3.24.4` dependencies.
   - `@yetvast/auth-ui` only has `0.1.0` and `0.2.0` published (`@yetvast/auth-ui@0.2.0` specifies `peerDependencies: { "@yetvast/auth": "^0.2.0" }`). Because VastAlliance has zero `@yetvast/auth-ui` imports, removing unused `@yetvast/auth-ui` from `vastally/package.json` eliminated the peer dependency conflict cleanly without publishing unrelated packages.
   - Extra origin/callback validation hardening added in local `yetvast-auth` commit `af999fa` (`app-client.ts`) is not yet published as `0.3.1`; equivalent validation was also enforced inside `lib/auth/oauth.ts` (`discoverVastAllianceIdentity`).
3. **Live Server & Consumer State (Phase 5):**
   - Live `GET https://auth.yetvast.com/api/health` returned `200 OK` (`service: "yetvast-auth-server"`, `persistence: "firestore"`, `isProductionPersistence: true`, `signing.mode: "asymmetric"`).
   - Live `GET https://auth.yetvast.com/api/applications/discover?origin=https://vastalliance.yetvast.com` returned `200 OK` with `Cache-Control: no-store`, `applicationId: "vastalliance-yetvast-com-g0in28i3"`, `primaryOrigin: "https://vastalliance.yetvast.com"`, `callbackUrl: "https://vastalliance.yetvast.com/api/auth/callback"`, `status: "APPROVED"`, `ownershipVerificationStatus: "VERIFIED"`, and `diagnostics` (confirming the updated `auth-server` discovery contract is deployed).
   - Live `GET https://auth.yetvast.com/api/applications/discover?origin=https://wrong-origin.example.com` returned `404 Not Found` (`{"error":"APPLICATION_NOT_REGISTERED","message":"Requesting application is not registered.","retryable":false}`).
   - Live `GET https://vastalliance.yetvast.com/api/auth/signin` currently returns `307 Temporary Redirect` to `https://auth.yetvast.com/authorize?app_id=vastalliance&...`, confirming production VastAlliance itself still runs the un-migrated `0.2.0` deployment and has not yet deployed this fix.
   - `vercel` CLI is not installed on this workstation (`no-vercel-cli`), and no `.vercel/` directory exists in `vastally`.

---

## Part C — Implementation Report

### 1. Files Changed

- **Modified:**
  - `package.json` (`"@yetvast/auth": "^0.3.0"`; removed unused `"@yetvast/auth-ui": "^0.2.0"`)
  - `package-lock.json` (resolved `@yetvast/auth@0.3.0` from `https://npm.pkg.github.com`)
  - `.env.example` (removed `YETVAST_APP_ID`; documented `NEXT_PUBLIC_APP_ORIGIN` and optional `YETVAST_AUTH_CLIENT_SECRET`)
  - `lib/auth/oauth.ts` (migrated to `createYetVastAuthClient`, runtime/env origin resolution, discovery response validation, explicit diagnostic errors, and removal of `getApplicationId()` / `YETVAST_APP_ID` / `"vastalliance"`)
  - `app/api/auth/signin/route.ts` (async discovery + `createAuthorizeRedirect`, binds `{ state, codeVerifier, applicationId, redirectUri, appOrigin }` in `yv_alliance_oauth_flow`, returns structured JSON with accurate HTTP status and non-secret diagnostics on failure)
  - `app/api/auth/callback/route.ts` (validates request origin via `resolveAppOrigin`, verifies `state`, `codeVerifier`, `appOrigin`, and discovered `applicationId` consistency, enforces Google-only `assertion.provider === "google"`, issues host-bound `yv_alliance_session`, clears `yv_alliance_oauth_flow`)
  - `app/api/auth/signout/route.ts` (clears both `yv_alliance_session` and `yv_alliance_oauth_flow` using resolved origin on `GET` and `POST`)
  - `docs/auth/YETVAST_AUTH_INTEGRATION.md`, `README.md`, `docs/architecture/ARCHITECTURE.md`, `docs/implementation/IMPLEMENTATION_STATUS.md`
- **Created:**
  - `tests/oauth-discovery.test.ts` (6 end-to-end tests exercised against real `@yetvast/auth@0.3.0` `SessionAndApplicationService`, `NonProductionInMemoryAuthStore`, EdDSA JWKS signing, and Next.js Route Handlers)
  - `docs/implementation/2026-11-26-dynamic-yetvast-auth-identity-discovery.md` (this record)
- **Central `yetvast-auth` Repository:** Unmodified (`af999fa`).

Note: Part of the initial working-tree edits were included in local commit `28e9a0ac2` before the final TypeScript narrowing fix in `app/api/auth/callback/route.ts`, test assertion update in `tests/oauth-discovery.test.ts`, and this implementation record.

### 2. Old vs. New Authentication Flow

- **Old Flow:**
  1. `GET /api/auth/signin` synchronously read `process.env.YETVAST_APP_ID || "vastalliance"` and constructed `/authorize?app_id=vastalliance&redirect_uri=<origin>/api/auth/callback`.
  2. Central `/authorize` rejected `"vastalliance"` with `APPLICATION_NOT_REGISTERED` because central registration is `vastalliance-yetvast-com-g0in28i3`.
- **New Flow:**
  1. `resolveAppOrigin(request.nextUrl.origin)` validates HTTP(S) origin from `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` (requiring strict match when configured against `request.nextUrl.origin`, or using `request.nextUrl.origin` when unset).
  2. `createVastAllianceAuthClient` constructs `createYetVastAuthClient({ authServerOrigin, appOrigin, clientSecret, jwksUrl, fetchImpl })`.
  3. `discoverVastAllianceIdentity()` calls `authClient.discoverIdentity()` (`GET /api/applications/discover?origin=<appOrigin>`) and validates `applicationId`, `primaryOrigin === appOrigin`, canonical `/api/auth/callback` path/origin, and `status === "APPROVED"` — throwing explicit `AuthError` diagnostics on failure with zero fallback.
  4. `initiateYetVastGoogleLogin()` calls `authClient.createAuthorizeRedirect({ provider: "google", redirectUri: identity.callbackUrl })` and stores `{ state, codeVerifier, applicationId, redirectUri, appOrigin }` in `yv_alliance_oauth_flow`.
  5. `GET /api/auth/callback` validates `origin`, `state`, `codeVerifier`, `appOrigin`, exchanges code via `authClient.exchangeCallback(...)`, confirms `exchangeResult.applicationId` and `assertion.aud` match the discovered `applicationId`, verifies `assertion.provider === "google"` and `assertion.yvUserId`, assigns `ADMIN`/`MATCH_SEEKER` via `YETVAST_APP_ADMIN_USER_IDS`, sets host-bound `yv_alliance_session`, and clears `yv_alliance_oauth_flow`.
  6. `GET`/`POST /api/auth/signout` clears both cookies; subsequent sign-ins reuse the same canonical `yvUserId` and existing user profiles.

### 3. Security & Compatibility Guarantees

- Session cookie remains strictly host-bound (`HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production, no `Domain=` attribute).
- Existing user identities (`yvUserId`), RBAC allowlist (`YETVAST_APP_ADMIN_USER_IDS`), Google-only policy (`assertion.provider === "google"`), and persisted profile ownership are preserved unchanged.
- No application IDs, aliases, or central server workarounds exist in either repository.

---

## Part D — Verification

Verification executed in `c:\Users\yviyv\yvscodes\YetVastSolutions\vastally` after the final code edit (`app/api/auth/callback/route.ts` and `tests/oauth-discovery.test.ts`; exit code `0`):

- **`npm test` (`vitest run`, Vitest v2.1.9):** **PASSED** — **8 test files passed, 62 tests passed, 0 failed, 0 skipped** (`3.24s`):
  - `tests/profile-id.test.ts` (7 tests, `22ms`)
  - `tests/auth-session.test.ts` (4 tests, `18ms`)
  - `tests/biodata-parser.test.ts` (14 tests, `57ms`)
  - `tests/document-extraction.test.ts` (12 tests, `289ms`)
  - `tests/profile-service.test.ts` (8 tests, `25ms`)
  - `tests/moderation-service.test.ts` (3 tests, `16ms`)
  - `tests/submission-service.test.ts` (8 tests, `123ms`)
  - `tests/oauth-discovery.test.ts` (6 tests, `108ms`)
- **`npm run typecheck` (`tsc --noEmit`):** **PASSED** (0 errors).
- **`npm run lint` (`next lint`):** **PASSED** (`✔ No ESLint warnings or errors`).
- **`npm run build` (`next build`, Next.js 15.1.11):** **PASSED** (`Compiled successfully`, `Generating static pages (19/19)`).
- **Consumer Auth Compliance Scan (`node ..\yetvast-auth\scripts\check-consumer-auth-compliance.mjs .`):** **PASSED** (`✔ PASSED: Scanned 73 files. Zero Yet Vast Auth integration compliance violations found.`).

---

## Part E — Remaining Work & Deployment Requirements

1. **Commit & Push Remaining Changes in `vastally`:**
   - Stage and commit the remaining unstaged modifications (`app/api/auth/callback/route.ts`, `tests/oauth-discovery.test.ts`, and `docs/implementation/2026-11-26-dynamic-yetvast-auth-identity-discovery.md`) after `28e9a0ac2`, then push to deploy.
2. **Vercel Environment Variable Verification (VastAlliance Project):**
   - Because `vercel` CLI is unavailable locally, inspect the VastAlliance Vercel project settings manually:
     - **Remove** obsolete `YETVAST_APP_ID` (confirmed unreferenced in codebase).
     - **Ensure `NEXT_PUBLIC_APP_ORIGIN`** is set to `https://vastalliance.yetvast.com` (not `http://localhost:3000`).
     - **Retain:** `YETVAST_AUTH_ORIGIN="https://auth.yetvast.com"`, `YETVAST_APP_ADMIN_USER_IDS`, `SESSION_SECRET`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, and `NODE_AUTH_TOKEN` (used by `.npmrc` to install `@yetvast/auth@0.3.0`).
3. **Production Verification After Deploying `vastally`:**
   - Verify `curl -i https://vastalliance.yetvast.com/api/auth/signin` returns `302` with `Location: https://auth.yetvast.com/authorize?app_id=vastalliance-yetvast-com-g0in28i3&redirect_uri=https%3A%2F%2Fvastalliance.yetvast.com%2Fapi%2Fauth%2Fcallback...`.
   - Complete an end-to-end Google sign-in, session check (`/api/auth/me`), signout (`/api/auth/signout`), and re-login on `https://vastalliance.yetvast.com` to confirm live production authentication and profile retention.
4. **Optional Central Package Maintenance (Outside This Task):**
   - When ready in `yetvast-auth`, publish `@yetvast/auth@0.3.1` (for built-in SDK discovery origin/callback validation already mirrored in `lib/auth/oauth.ts`) and `@yetvast/auth-ui@0.3.0`.
