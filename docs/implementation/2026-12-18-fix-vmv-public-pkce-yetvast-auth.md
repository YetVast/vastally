# Implementation Record: Fix VMV Public PKCE Identity Authentication with YetVastAuth

**Date:** 2026-12-18  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Sibling Reference Inspected:** `yetvast-auth` (`c:\Users\yviyv\yvscodes\YetVastSolutions\yetvast-auth`)  
**Status:** Implemented & Verified Locally (`typecheck`, `19/19` test files / `140/140` tests, `lint`, `build`); Production Redeployment & Live End-to-End Verification Required

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
Fix the VMV production authentication failure between VMV and YetVastAuth.

IMPORTANT: The YetVastAuth application registration has already been verified. Do not waste time investigating or changing domain verification, application approval, or redirect URI registration.

## 1. Confirmed YetVastAuth configuration

The following information has been verified directly from the YetVastAuth application administration page.

Application:
- Application ID: `vmv-yetvast-com`
- Application URL: `https://vmv.yetvast.com`
- Status: Approved
- Domain ownership: Verified
- Identity provider: Google
- Allowed Redirect URI: `https://vmv.yetvast.com/api/auth/callback`
- Client Type: Public Client (PKCE Only)
- Client Secret Status: Not configured
- GitHub Storage Authorization: Enabled (app_delegated)

Production sign-in endpoint:

`https://vmv.yetvast.com/api/auth/signin`

Authentication server:

`https://auth.yetvast.com`

## 2. Actual error

Clicking Sign in with YetVastAuth produces:

`INVALID_CLIENT_CREDENTIALS`

Response:

`Failed to initiate sign-in`

Safe message:

`Application is not registered or not approved.`

Diagnostics:

- requestOrigin: `https://vmv.yetvast.com`
- authServerOrigin: `https://auth.yetvast.com`
- callbackPath: `/api/auth/callback`

The application is approved, domain ownership is verified, and the redirect URI matches. Therefore, investigate the actual OAuth client authentication implementation.

## 3. Investigate the client-type mismatch

This is the primary investigation.

YetVastAuth explicitly identifies VMV as:

`Public Client (PKCE Only)`

However, VMV's existing authentication implementation may be treating it as a confidential client.

Inspect the entire authentication implementation in VMV, particularly:

- `lib/auth/oauth.ts`
- `/api/auth/signin` route
- `/api/auth/callback` route
- OAuth configuration and environment variable resolution
- Authorization request construction
- Token exchange implementation
- Any YetVastAuth SDK or shared authentication utilities.

Determine:

1. Which client ID is VMV actually sending?
2. Does it match `vmv-yetvast-com`?
3. Is VMV sending an incorrect client secret?
4. Is VMV attempting HTTP Basic authentication or client-secret-based token exchange?
5. Does YetVastAuth expect a public PKCE client for this application?
6. Is the PKCE code challenge generated and transmitted correctly?
7. Is the code verifier retained and supplied correctly during token exchange?
8. Is the OAuth authorization request using the correct client identifier and redirect URI?
9. Is the production deployment using the intended environment variables?

Compare the actual VMV implementation against the authentication contract implemented by YetVastAuth. Inspect both repositories if accessible.

Do not guess the authentication contract.

## 4. Implement the correct authentication flow

If YetVastAuth supports the registered Public Client (PKCE Only) configuration as expected, align VMV with that flow.

Requirements:

- Use the exact registered application ID/client ID.
- Implement the authorization-code flow with PKCE.
- Generate a cryptographically secure PKCE code verifier.
- Generate the corresponding S256 code challenge.
- Preserve the verifier securely across the authentication redirect.
- Supply the correct verifier during token exchange.
- Use the exact registered redirect URI.
- Do not require a client secret for public-client PKCE authentication.
- Do not send fabricated, empty or placeholder client secrets.
- Maintain state validation and CSRF protection.
- Maintain secure session handling.
- Preserve callback validation and token validation.

If YetVastAuth's implementation requires a different configuration, follow its actual supported contract rather than assuming standard OAuth behavior.

Do not generate a client secret simply to suppress the error. First establish whether the application should remain a public PKCE client or whether its intended architecture requires confidential-client authentication.

## 5. Preserve GitHub Storage authorization

GitHub Storage authorization is a separate integration.

VMV currently has GitHub Storage enabled in YetVastAuth with:

- Tenancy Mode: app_delegated
- Repository: YVSApps_Data_VastMatchesVerse
- Capabilities: repositoryRead, repositoryWrite, repositoryCreate

Do not modify or reuse GitHub Storage credentials when fixing VMV identity authentication.

Preserve the existing GitHub Storage functionality.

## 6. Preserve VMV architecture

- YetVastAuth remains the central identity provider.
- Do not introduce Firebase Auth or independent Google OAuth.
- Do not create a duplicate user identity database.
- Preserve existing VMV session and role resolution.
- Preserve VMV_ADMIN, UNIT_ADMIN and SEEKER authorization.
- Do not weaken server-side authorization.
- Do not bypass YetVastAuth application approval or client validation.
- Do not modify unrelated functionality.

## 7. Production environment

Inspect the production environment variables expected by the implementation.

Identify:
- Exact client ID variable.
- Whether a client secret is incorrectly required.
- Any incorrect authentication server URL.
- Any stale or conflicting environment variables.

If configuration changes are required, provide the exact variable names and required actions.

Never expose secrets in logs or implementation reports.

## 8. Verification

Run the following:

- TypeScript typecheck.
- ESLint.
- Automated tests.
- Production build.

Test the complete authentication lifecycle:

1. Initiate sign-in from VMV.
2. Redirect to YetVastAuth.
3. Authenticate using Google.
4. Return to VMV callback.
5. Exchange authorization code successfully.
6. Create the authenticated VMV session.
7. Refresh the page and verify session persistence.
8. Verify role-specific navigation.
9. Verify sign-out.

Add regression tests for public PKCE authentication and invalid client configurations.

## 9. Final report

Report:

1. Exact root cause.
2. Whether VMV was incorrectly implementing confidential-client authentication.
3. Exact files modified.
4. Environment variables requiring changes.
5. Whether Vercel redeployment is required.
6. Test results.
7. Whether production authentication was successfully verified.

Do not report the issue as fixed merely because the code builds or local tests pass. Verify the actual production sign-in flow.
````

---

## Part B — Initial Repository Findings

1. **Live Endpoint Probes Prior to Changes:**
   - `GET https://auth.yetvast.com/api/applications/discover?origin=https://vmv.yetvast.com` returned HTTP `200` with:
     - `applicationId`: `"vmv-yetvast-com"`
     - `primaryOrigin`: `"https://vmv.yetvast.com"`
     - `callbackUrl`: `"https://vmv.yetvast.com/api/auth/callback"`
     - `allowedRedirectUris`: `["https://vmv.yetvast.com/api/auth/callback"]`
     - `status`: `"APPROVED"`
     - `ownershipVerificationStatus`: `"VERIFIED"`
   - `GET https://vmv.yetvast.com/api/auth/signin` returned HTTP `401` with:
     ```json
     {
       "error": "Failed to initiate sign-in",
       "code": "INVALID_CLIENT_CREDENTIALS",
       "safeMessage": "Application is not registered or not approved.",
       "details": "Invalid application client credentials.",
       "diagnostics": {
         "requestOrigin": "https://vmv.yetvast.com",
         "authServerOrigin": "https://auth.yetvast.com",
         "callbackPath": "/api/auth/callback"
       }
     }
     ```

2. **YetVastAuth Contract Inspected (`yetvast-auth` + `@yetvast/auth@0.3.2`):**
   - `node_modules/@yetvast/auth/dist/server/app-client.js` (`discoverApplicationIdentity`, `createAppAuthorizeRedirect`, `exchangeCodeForAssertion`):
     - When `clientSecret` is provided (non-empty string), `discoverApplicationIdentity` sends `POST /api/applications/discover` with `{ client_secret, origin }` instead of `GET /api/applications/discover?origin=...`, and `exchangeCodeForAssertion` sends `client_secret` in `POST /api/token`.
     - If `POST /api/applications/discover` returns HTTP `401` without a `safeMessage` field (as `yetvast-auth/apps/auth-server/src/lib/http.ts` returns `{ error, message, retryable }`), `@yetvast/auth/server` preserves `error.code = "INVALID_CLIENT_CREDENTIALS"` and `error.message = payload.message` (`"Invalid application client credentials."`), and defaults `safeMessage` to `"Application is not registered or not approved."`.
   - `yetvast-auth/packages/auth/src/sessions/service.ts` (`resolveApplicationConfigurationWithDiagnostics`, `exchangeAuthorizationCode`):
     - Public Client (PKCE Only) applications without `clientSecretHash` are discovered via `GET /api/applications/discover?origin=<primaryOrigin>` (no `client_secret`), redirect to `/authorize` with `app_id`, `redirect_uri`, `state`, `code_challenge`, `code_challenge_method=S256`, `provider=google`, and exchange codes at `POST /api/token` with `{ grant_type: "authorization_code", app_id, code, redirect_uri, code_verifier }` (no `client_secret`).
     - When `client_secret` is supplied to `POST /api/applications/discover`, YetVastAuth hashes it and looks for a matching `clientSecretHash` across registered apps; because `vmv-yetvast-com` has `Client Secret Status: Not configured`, any stale or non-matching `client_secret` causes `401 INVALID_CLIENT_CREDENTIALS`.
   - `yetvast-auth/packages/auth/src/services/github-storage-service.ts` (`assertConsumerClientAuthenticated`):
     - GitHub Storage brokerage (`/api/services/github/status`, `/connect-intent`, `/token`, `/revoke`) is a separate server-to-server service integration that requires `clientSecret` when configured.

3. **Client-Type Mismatch in VMV (`lib/auth/oauth.ts`):**
   - `createVmvAuthClient()` unconditionally read `process.env.YETVAST_AUTH_CLIENT_SECRET` and passed `clientSecret` to `createYetVastAuthClient()`.
   - Because `discoverVmvIdentity()`, `initiateYetVastGoogleLogin()`, `exchangeYetVastCode()`, and `resolveTrustedAppOrigin()` all went through `createVmvAuthClient()`, VMV's identity OAuth flow switched into confidential-client mode whenever `YETVAST_AUTH_CLIENT_SECRET` was set in Vercel's environment (e.g., a stale secret carried over from the prior `vastalliance-yetvast-com-g0in28i3` deployment), causing `/api/auth/signin` to fail during discovery before reaching `/authorize`.
   - `app/api/auth/callback/route.ts` also did not validate `flowData.redirectUri` from the OAuth cookie against the discovered `matchedCallbackUrl`, and compared `state` with `!==` rather than `crypto.timingSafeEqual`.

---

## Part C — Implementation Report

### Files Modified
1. [lib/auth/oauth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/oauth.ts)
   - Extracted `resolveValidatedStaticOrigin()` and added `createVmvPublicAuthClient()` strictly for Public Client (PKCE Only) identity OAuth — never reads or passes `YETVAST_AUTH_CLIENT_SECRET`.
   - Updated `discoverVmvIdentity()`, `initiateYetVastGoogleLogin()`, `exchangeYetVastCode()`, and `resolveTrustedAppOrigin()` to use `createVmvPublicAuthClient()` / `resolveAppOrigin()` so identity OAuth always uses origin-based discovery (`GET /api/applications/discover?origin=...`), S256 PKCE, and `code_verifier` exchange without `client_secret`.
   - Added fail-fast validation in `exchangeYetVastCode()` requiring a non-empty `codeVerifier` and validating `redirectUri` (when passed from the callback flow cookie) against `matchedCallbackUrl`.
   - Preserved `createVmvAuthClient()` and added `resolveServiceAppOrigin()` for server-to-server service brokerage (`lib/github/github-storage-auth.ts`).
2. [app/api/auth/callback/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/callback/route.ts)
   - Added `timingSafeMatches()` using `crypto.timingSafeEqual` for OAuth `state` validation.
   - Passed `flowData.redirectUri` (when present in the `yv_alliance_oauth_flow` HttpOnly cookie) into `exchangeYetVastCode()` so callback redirect URI consistency is enforced end-to-end.
3. [lib/github/github-storage-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage-auth.ts)
   - Updated `initiateCentralGitHubStorageConnect()` to call `resolveServiceAppOrigin()`, preserving confidential service brokerage behavior without coupling it to identity OAuth.
   - Updated `checkGitHubConnectionStatus()` to wrap `createVmvAuthClient()` inside `try/catch` and fall back to public `discoverVmvIdentity()` for `applicationId` diagnostics when `YETVAST_AUTH_CLIENT_SECRET` is absent or invalid.
4. [app/api/vmv-admin/github/connect/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/github/connect/route.ts) & [lib/api/unit-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-handlers.ts)
   - Updated the GitHub connect error-diagnostic `catch` fallback to resolve `applicationId` via `discoverVmvIdentity({ requestOrigin })`.
5. [.env.example](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/.env.example)
   - Documented that VMV identity authentication uses Public Client (PKCE Only) without `YETVAST_AUTH_CLIENT_SECRET`, and clarified `NEXT_PUBLIC_APP_ORIGIN` (`https://vmv.yetvast.com` in production, `http://localhost:3000` locally).
6. [tests/oauth-discovery.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/oauth-discovery.test.ts) & [tests/admin-settings-dynamic-config.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/admin-settings-dynamic-config.test.tsx)
   - Added regression tests verifying Public Client (PKCE Only) sign-in and callback for `vmv-yetvast-com` even with a stale `YETVAST_AUTH_CLIENT_SECRET` present in `process.env`, verifying S256 challenge/verifier binding, verifying omission of `client_secret` on `/api/applications/discover` and `/api/token`, and testing missing/mismatched PKCE verifiers, tampered `redirectUri`, missing origin config, and suspended app rejection.
7. [docs/implementation/2026-12-18-fix-vmv-public-pkce-yetvast-auth.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-18-fix-vmv-public-pkce-yetvast-auth.md)
   - This implementation record.

### Security & Architecture Preservation
- YetVastAuth remains the central identity provider; no Firebase Auth, independent Google OAuth, or duplicate user identity database was introduced.
- Host-bound `HttpOnly` session cookies (`yv_alliance_session`), OAuth flow cookies (`yv_alliance_oauth_flow`), JWKS assertion signature & audience (`vmv-yetvast-com`) checks, and `VMV_ADMIN` / `UNIT_ADMIN` / `SEEKER` RBAC remain intact.
- GitHub Storage integration (`lib/github/github-storage-auth.ts`) was preserved without modifying or reusing GitHub Storage credentials for identity authentication.

---

## Part D — Verification

All automated verification commands were executed after the final code edit:

1. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):** Passed (`exit code 0`).
2. **Automated Tests (`npm.cmd test` -> `vitest run`):** Passed (`exit code 0`) — **19 passed (19) test files, 140 passed (140) tests, 0 failed, 0 skipped, Duration 11.84s**. Note: OAuth and YetVastAuth tests run in-process against `@yetvast/auth/server` (`SessionAndApplicationService` + `NonProductionInMemoryAuthStore`) with mocked `globalThis.fetch` / `fetchImpl`.
3. **ESLint (`npm.cmd run lint` -> `next lint`):** Passed (`exit code 0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`).
4. **Production Build (`npm.cmd run build` -> `next build`):** Passed (`exit code 0`, `29/29` pages/routes generated).
5. **Live Production Sign-In Endpoint Status:**
   - Before deployment of these local changes, `GET https://vmv.yetvast.com/api/auth/signin` still returns HTTP `401` `INVALID_CLIENT_CREDENTIALS` because the updated code has not yet been pushed/deployed to Vercel (`vercel` CLI is not present in this local environment) and the stale `YETVAST_AUTH_CLIENT_SECRET` in Vercel has not yet been removed. Live end-to-end Google authentication on `https://vmv.yetvast.com` could not be verified from this local workspace prior to deployment.

---

## Part E — Remaining Work

1. **Vercel Production Environment Variables (`vmv.yetvast.com`):**
   - **Remove / unset `YETVAST_AUTH_CLIENT_SECRET`** (stale secret from prior confidential registration; `vmv-yetvast-com` is `Public Client (PKCE Only)` with `Client Secret Status: Not configured`). Note: with this code fix, identity authentication ignores `YETVAST_AUTH_CLIENT_SECRET` even if present, so sign-in succeeds regardless, while removing the stale value prevents `checkGitHubConnectionStatus()` from sending an invalid secret to YetVastAuth's GitHub storage status endpoint. (If server-to-server GitHub Storage brokerage is later switched to confidential credentials for `vmv-yetvast-com`, configure the matching secret on both YetVastAuth and Vercel.)
   - **Ensure `NEXT_PUBLIC_APP_ORIGIN` = `https://vmv.yetvast.com`** (and remove any stale `APP_ORIGIN` or `YETVAST_APP_ID` / `YETVAST_APPLICATION_ID` pointing to `vastalliance.yetvast.com`).
   - **Verify `YETVAST_AUTH_ORIGIN` = `https://auth.yetvast.com`**.
   - **Verify `YETVAST_VMV_ADMIN_USER_ID`** and **`SESSION_SECRET`** (>= 32 chars) remain configured.
2. **Redeploy to Vercel (`https://vmv.yetvast.com`):**
   - Push the updated branch and trigger a Vercel production redeployment so the updated `lib/auth/oauth.ts` and `app/api/auth/callback/route.ts` are live.
3. **Live Production Verification Checklist After Redeployment:**
   - Click **Sign in with YetVastAuth** (`GET https://vmv.yetvast.com/api/auth/signin`), confirm `302` redirect to `https://auth.yetvast.com/authorize?app_id=vmv-yetvast-com&redirect_uri=https%3A%2F%2Fvmv.yetvast.com%2Fapi%2Fauth%2Fcallback&...&code_challenge_method=S256&provider=google`.
   - Complete Google sign-in on YetVastAuth, confirm callback to `https://vmv.yetvast.com/api/auth/callback`, code exchange, session creation, page refresh persistence, role-specific navigation (`VMV_ADMIN` / `UNIT_ADMIN` / `SEEKER`), and `/api/auth/signout`.
