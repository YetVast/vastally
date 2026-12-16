# Implementation Record: Fix GitHub Storage Authorization Through Yet Vast Auth

**Date:** 2026-12-16  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Sibling Reference Inspected:** `yetvast-auth` (`c:\Users\yviyv\yvscodes\YetVastSolutions\yetvast-auth`)  
**Status:** Implemented and Verified in `vastally`; Auth-Admin Policy Configuration in Yet Vast Auth (`auth.yetvast.com`) Required

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# Fix GitHub Storage Authorization Through Yet Vast Auth

We are encountering this error when accessing:

`/api/vmv-admin/github/connect`

Response:

`{"error":"This application is not authorized for GitHub storage access."}`

I want to correct the integration at the architectural level, not introduce another workaround.

## 1. Expected architecture

**Yet Vast Auth is the central identity and GitHub integration provider. Individual applications must consume the GitHub connection already linked to a Yet Vast account.**

The expected flow:

1. A user links their GitHub account through Yet Vast Auth.
2. Yet Vast Auth securely stores and manages the GitHub OAuth credentials.
3. The user signs into VastMatchesVerse using Yet Vast Auth.
4. VastMatchesVerse requests GitHub storage access through the Yet Vast Auth integration/library.
5. Yet Vast Auth identifies the authenticated Yet Vast user and retrieves their already-linked GitHub connection.
6. Yet Vast Auth verifies that VastMatchesVerse is an authorized application for GitHub storage access.
7. Yet Vast Auth provides the authorized server-side GitHub operations or delegated access.
8. VastMatchesVerse uses those operations without implementing its own GitHub OAuth flow.

There must be no second GitHub account-linking process inside VastMatchesVerse.

## 2. Investigate the actual failure

Before changing code, trace the complete request:

`/api/vmv-admin/github/connect`

Inspect:

- The API route handler.
- The GitHub connection service.
- All imports and usage of `@yetvast/auth`.
- The installed Yet Vast Auth library version and its actual exported APIs.
- Yet Vast Auth server-side integration.
- Application registration and authorization configuration.
- GitHub storage permission checks.
- Existing GitHub connection lookup.
- Environment variables used by the integration.

Determine exactly where the error originates.

Specifically establish:

1. Does Yet Vast Auth already have a GitHub connection for the authenticated VMVAdmin account?
2. Is VastMatchesVerse registered as an application authorized to use GitHub storage?
3. Is the application identifier being passed correctly?
4. Is the library using the correct Yet Vast Auth server endpoint?
5. Is the library rejecting the request because the application lacks a GitHub storage capability?
6. Is the current implementation incorrectly trying to initiate an individual application GitHub OAuth flow?

Do not assume the error originates in the library. Trace the actual implementation and response.

## 3. Correct application-level authorization

If Yet Vast Auth requires applications to be explicitly authorized for GitHub storage:

- Register or configure VastMatchesVerse correctly in Yet Vast Auth.
- Grant the required GitHub storage capability to VastMatchesVerse.
- Ensure the application's registered identity matches the identity used by the integration library.
- Use the existing Yet Vast Auth application authorization mechanism.
- Do not bypass the authorization check.
- Do not create a new GitHub OAuth client for VastMatchesVerse unless the existing Yet Vast Auth architecture explicitly requires one for application registration rather than user account linking.

A user having a linked GitHub account and an application being authorized to use GitHub storage are separate conditions. Both must be satisfied.

## 4. VMVAdmin owns the central repository connection

The GitHub repository is:

`YVSApps_Data_VastMatchesVerse`

The central GitHub connection should belong to the configured VMVAdmin Yet Vast account.

Requirements:

- Use the GitHub account already linked to that VMVAdmin account through Yet Vast Auth.
- Do not ask UnitAdmins to link GitHub.
- Do not use individual UnitAdmin GitHub accounts.
- Do not create a GitHub OAuth connection per unit.
- Do not expose GitHub access tokens to browser code.
- All GitHub operations must remain server-side.
- Preserve unit-specific folder isolation within the central repository.

UnitAdmins must be able to upload and manage their unit's biodata through VastMatchesVerse without knowing GitHub exists.

## 5. Fix the connection experience

The VMVAdmin GitHub connection page/action should behave as follows:

- If the VMVAdmin account already has GitHub linked through Yet Vast Auth and VastMatchesVerse is authorized, display the connected status.
- If GitHub is not linked to the VMVAdmin account, direct the user to the central Yet Vast Auth GitHub linking experience.
- If VastMatchesVerse lacks application-level authorization, return a clear application configuration error. Do not confuse it with an unlinked GitHub account.
- If the connection exists but has expired or needs renewal, use Yet Vast Auth's existing refresh or reauthorization mechanism.

Do not build a separate GitHub OAuth callback, token store, or credential management system inside VastMatchesVerse.

## 6. Library integration requirements

Verify that the current `@yetvast/auth` library actually supports this architecture.

If the required capability is missing:

- Identify the exact missing API or contract.
- Check the Yet Vast Auth implementation and existing integration patterns.
- Determine whether the issue belongs in the Yet Vast Auth library, Yet Vast Auth server configuration, or VastMatchesVerse.
- Fix the correct layer instead of adding application-specific workarounds.

Do not invent library methods or assume an API exists. Inspect actual exports, types, and implementation.

If the library itself needs modification, identify the required change separately and preserve compatibility with other Yet Vast applications.

## 7. Security requirements

- Validate the authenticated Yet Vast user server-side.
- Validate that the user is the configured VMVAdmin.
- Validate that VastMatchesVerse is authorized for GitHub storage.
- Use the VMVAdmin account's linked GitHub connection.
- Keep credentials and tokens server-side.
- Restrict repository operations to `YVSApps_Data_VastMatchesVerse`.
- Preserve unit-level path isolation.
- Never allow a UnitAdmin to select another GitHub account or repository.
- Do not bypass Yet Vast Auth authorization to make the endpoint work.

## 8. Verification

Test these scenarios:

1. VMVAdmin has GitHub linked and VastMatchesVerse is authorized: connection succeeds.
2. VMVAdmin has GitHub linked but VastMatchesVerse is not authorized: clear application authorization error.
3. VMVAdmin has no GitHub connection: central Yet Vast Auth linking flow is used.
4. UnitAdmin accesses the GitHub connection endpoint: denied.
5. UnitAdmin uploads biodata: uses the VMVAdmin's central repository connection.
6. Files are written to the correct unit-specific folder.
7. No GitHub token is exposed in API responses or browser code.
8. Expired credentials are handled through Yet Vast Auth.

Do not claim successful integration based only on mocked tests. Verify the real Yet Vast Auth integration where the development environment permits it.

## 9. Final report

Explain:

- The exact cause of the current error.
- Whether the Yet Vast Auth library supports the required integration.
- Whether application registration or GitHub storage permissions were missing.
- Which layer required changes.
- Whether any Yet Vast Auth changes are required.
- Whether VastMatchesVerse now reuses the VMVAdmin account's existing GitHub connection.
- Any required environment-variable or Yet Vast Auth configuration changes.
- Test results.

**Core principle: GitHub account linking happens centrally in Yet Vast Auth. Individual applications request authorized access to an existing connection; they do not independently connect GitHub accounts.**
````

---

## Part B — Initial Repository Findings

1. **Exact Request Trace & Origin of the `403` Error (`"This application is not authorized for GitHub storage access."`):**
   - `GET /api/vmv-admin/github/connect` ([app/api/vmv-admin/github/connect/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/github/connect/route.ts)) calls `requireVmvAdminApi()` (`lib/api/vmv-auth.ts`) and then `initiateCentralGitHubStorageConnect()` (`lib/github/github-storage-auth.ts`).
   - `initiateCentralGitHubStorageConnect()` instantiates `YetVastAuthConsumerClient` from `@yetvast/auth/server` (`0.3.2`) via `createVastAllianceAuthClient()` (`lib/auth/oauth.ts`) and invokes `authClient.createGitHubStorageConnectIntent(...)`.
   - `@yetvast/auth@0.3.2` (`node_modules/@yetvast/auth/dist/server/app-client.js`) discovers the canonical `applicationId` via `POST https://auth.yetvast.com/api/applications/discover` using `YETVAST_AUTH_CLIENT_SECRET` (or `appOrigin`) and sends `POST https://auth.yetvast.com/api/services/github/connect-intent` with `app_id`, `client_secret`, `initiator_yv_user_id`, `return_to`, and `target_repo_name: "YVSApps_Data_VastMatchesVerse"`.
   - On Yet Vast Auth (`yetvast-auth/packages/auth/src/services/github-storage-service.ts`), `GitHubStorageService.createConnectIntent()` authenticates `client_secret` and invokes `assertPolicyEnabled(app)`:
     ```ts
     const policy = app.githubStoragePolicy;
     if (!policy || !policy.enabled) {
       throw new AuthError({
         code: "SERVICE_NOT_ENABLED",
         message: `GitHub storage service is not enabled for application "${app.applicationId}".`,
         safeMessage: "This application is not authorized for GitHub storage access.",
       });
     }
     ```
   - Live query against `https://auth.yetvast.com/api/applications/discover?origin=https://vastalliance.yetvast.com` confirmed the registered application is `vastalliance-yetvast-com-g0in28i3` (`status: "APPROVED"`, `ownershipVerificationStatus: "VERIFIED"`, `enabledProviders: ["google"]`). `vastmatchesverse.yetvast.com` and `vastally.yetvast.com` are not registered (`404`).
   - Because `client_secret` authentication succeeded and `assertPolicyEnabled(app)` threw `403 SERVICE_NOT_ENABLED`, `vastalliance-yetvast-com-g0in28i3` in Yet Vast Auth's production Cloud Firestore lacks an enabled `githubStoragePolicy`.

2. **Installed Library Capabilities & Yet Vast Auth Architecture (`@yetvast/auth@0.3.2`, `@yetvast/github-storage@0.1.0`):**
   - VastMatchesVerse does **not** implement its own GitHub OAuth client, callback route, or token storage. All GitHub credential custody and token brokerage reside in Yet Vast Auth (`GitHubStorageService`, `/api/services/github/*`).
   - **Important Yet Vast Auth Architectural Distinction:**
     - Identity linking on `https://auth.yetvast.com/account` (`AccountLinkingService` + `GitHubOAuthProvider` in `yetvast-auth/packages/auth/src/providers/github.ts`) uses `read:user user:email` scopes only and explicitly discards the OAuth access token after profile lookup (`// Access token is used transiently for identity lookup only and never persisted or returned.`). It cannot be used for repository operations.
     - Repository storage credentials are managed separately by `GitHubStorageService` (`yetvast-auth/packages/auth/src/services/github-storage-service.ts`), which issues and encrypts `GitHubStorageGrantRecord`s (`app_delegated` or `user` tenancy) scoped per `applicationId` via `/api/services/github/connect-intent` -> `/api/services/github/connect` -> `/api/services/github/callback`, and exposes `getStatusForApplication` (`POST /api/services/github/status`), `brokerStorageCredential` (`POST /api/services/github/token`), and `revokeGrant` (`POST /api/services/github/revoke`).
     - In `yetvast-auth` commit `409afcb` (`2026-11-29`, on `origin/main`), `POST /api/admin/applications/[appId]/github-storage-policy` and `<GitHubStoragePolicySection />` were added so an Auth Administrator can enable `githubStoragePolicy` on an existing application registration. Also note that `GitHubStorageService.createConnectIntent()` requires `initiatorYvUserId` to match `app.adminUserIds` when `tenancyMode === "app_delegated"` and `app.adminUserIds` is non-empty.
     - Production Firestore credentials are not present locally, so whether the VMVAdmin account currently has an identity-level GitHub link or any storage grants in production `auth.yetvast.com` Firestore could not be directly queried from this environment.

3. **Bugs and Gaps Identified in `vastally`:**
   - **Swallowed `AuthError.httpStatus` in `resolveActiveGitHubContext` (`lib/github/github-storage-auth.ts`):** Catch block checked `(err as { status?: number })?.status === 403` instead of `AuthError.httpStatus`, swallowing `403 SERVICE_NOT_ENABLED` into a generic `503 "Central GitHub storage is not connected"`.
   - **Conflation of Application Authorization Errors with Unlinked User Account in UI & DTO:** `checkGitHubConnectionStatus()` collapsed all `getGitHubStorageStatus()` failures into `connectionStatus: "ERROR"` and dropped `AuthError.code`. `VmvUnitsListClient` ignored `githubStatus.error` and rendered `"GitHub Connection Required"` + `<a href="/api/vmv-admin/github/connect">`, sending the VMVAdmin to a raw 403 JSON page.
   - **Stale Local `grantId` / `EXPIRED` Lockout:** When local `githubConnection` held an `EXPIRED`/`REVOKED` record, `resolveActiveGitHubContext()` threw immediately without consulting Yet Vast Auth for a renewed active grant, and `checkGitHubConnectionStatus()` pinned `getGitHubStorageStatus({ grantId: conn.grantId })` to the old superseded grant ID.
   - **Redundant Connect Initiation:** `GET /api/vmv-admin/github/connect` initiated a new `createGitHubStorageConnectIntent()` unconditionally instead of checking/reusing an already-active `app_delegated` grant on Yet Vast Auth when `?reconnect=1` is not requested.
   - **UnitAdmin UI Wording:** `UnitEditorForm.tsx` referenced `"central GitHub storage"` / `"central GitHub folder"` even when rendered for `UNIT_ADMIN` on `/editunit/[unitId]`.

---

## Part C — Implementation Report

### Files Created
1. [tests/vmv-github-storage-authorization.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-github-storage-authorization.test.ts) — Integration test suite executing against an in-process `@yetvast/auth/server` `createAuthServerAuthority` (`NonProductionInMemoryAuthStore` + real `GitHubStorageService`, `SessionAndApplicationService`, and `YetVastAuthConsumerClient`) covering all 8 verification scenarios.
2. [docs/implementation/2026-12-16-github-storage-authorization-yetvast-auth.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-16-github-storage-authorization-yetvast-auth.md) — This mandatory implementation record.

### Files Modified
1. [types/seeker.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/seeker.ts)
   - Extended `GitHubConnectionStatusDto["connectionStatus"]` with `"APP_NOT_AUTHORIZED"` and `"CONFIG_ERROR"`.
   - Added non-secret diagnostic fields `errorCode?: string`, `applicationId?: string`, and `reauthorizationRequired?: boolean`.
2. [lib/github/github-storage-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage-auth.ts)
   - Added `getAuthOrStorageErrorStatus()` and `classifyGitHubStorageError()` to map `SERVICE_NOT_ENABLED`, `SERVICE_PERMISSION_INSUFFICIENT`, and `FORBIDDEN` to `"APP_NOT_AUTHORIZED"` (`403`), config/registration/provider errors to `"CONFIG_ERROR"`, and expired/revoked grant states to `"EXPIRED"` (`401`) / `"REVOKED"` (`403`) with `reauthorizationRequired: true` (including unwrapped `GitHubStorageError.cause`).
   - Added `fetchActiveOrLatestCentralStatus()` so unpinned `getGitHubStorageStatus()` is consulted whenever the local binding is missing, non-CONNECTED, or superseded on Yet Vast Auth.
   - Added optional `reuseExistingIfActive` support to `initiateCentralGitHubStorageConnect()` so `/api/vmv-admin/github/connect` reuses an active central `app_delegated` grant when present (`?reconnect=1` forces reauthorization).
   - Fixed `resolveActiveGitHubContext()` to query Yet Vast Auth before failing on stale local `EXPIRED`/`REVOKED` state and to propagate `AuthError.httpStatus` (`401`/`403`) instead of masking `403 SERVICE_NOT_ENABLED` as `503`.
   - Updated `checkGitHubConnectionStatus()` to surface `APP_NOT_AUTHORIZED`, `CONFIG_ERROR`, `errorCode`, `applicationId`, and `reauthorizationRequired`, and updated `disconnectAdminGitHub()` revocation reason to `"disconnected_by_vmv_admin"`.
3. [app/api/vmv-admin/github/connect/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/github/connect/route.ts)
   - Updated `GET /api/vmv-admin/github/connect` to pass `reuseExistingIfActive: !forceReconnect` (`reconnect=1` triggers central reauthorization).
   - Returned structured error responses (`error`, `code`, `category`, and explicit `details` when `APPLICATION_NOT_AUTHORIZED`) so missing application authorization is never confused with an unlinked user GitHub account.
4. [lib/api/unit-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-handlers.ts)
   - Updated `handleGitHubConnectGet()` to use `classifyGitHubStorageError()` for consistent structured `403` / `5xx` diagnostics.
5. [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)
   - Separated UI states for `READY`, `REPO_MISSING`, `REPO_PUBLIC`, `APP_NOT_AUTHORIZED`, `CONFIG_ERROR`, `ERROR`, `EXPIRED`, `REVOKED`, and `NOT_CONNECTED`.
   - Rendered explicit `Application Configuration Error` details (including `applicationId` and `YVSApps_Data_VastMatchesVerse`) when `APP_NOT_AUTHORIZED`, without showing `"GitHub Connection Required"` or a broken `"Connect Central GitHub"` link.
   - Rendered `"Reauthorize via Yet Vast Auth"` (`/api/vmv-admin/github/connect?reconnect=1`) for `EXPIRED`/`REVOKED`.
6. [components/vmv/UnitEditorForm.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitEditorForm.tsx)
   - Conditionally omitted GitHub-specific wording from status/help text when `actorRole === "UNIT_ADMIN"`.

### Security & Architecture Compliance
- No GitHub OAuth flow, callback, or token storage was added to VastMatchesVerse.
- All GitHub API calls remain server-side via `@yetvast/github-storage` + `@yetvast/auth/server` token brokerage.
- Repository target remains strictly `DATA_REPO_NAME = "YVSApps_Data_VastMatchesVerse"` with unit folder isolation (`appData/units/${unitId}/...`).
- `GET /api/vmv-admin/github/connect` enforces `requireVmvAdminApi()` (`YETVAST_VMV_ADMIN_USER_ID`), rejecting UnitAdmins and Seekers with `403`.

---

## Part D — Verification

All checks below were executed after the final source and test edits:

1. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):**
   - **Result:** Passed (`exit code 0`), 0 errors.
2. **Automated Test Suite (`npm.cmd test` -> `vitest run`):**
   - **Result:** Passed (`exit code 0`) — **19 passed test files (19), 136 passed tests (136), 0 failed, 0 skipped, Duration 4.91s**.
   - Includes all 5 tests in `tests/vmv-github-storage-authorization.test.ts` running against an in-process `@yetvast/auth/server` `createAuthServerAuthority` (`NonProductionInMemoryAuthStore` + real `GitHubStorageService` and `YetVastAuthConsumerClient`) with mocked GitHub REST API (`api.github.com`) and session helper (`getSessionUser`).
   - Note: Live production `auth.yetvast.com` Firestore/Auth-Admin state was not mutated because Auth-Admin credentials and Firestore secrets are not present in this local environment.
3. **Linter (`npm.cmd run lint` -> `next lint`):**
   - **Result:** Passed (`exit code 0`), 0 errors (7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`).
4. **Formatting Check (`npm run format:check`):**
   - Not configured as a script in `package.json`.
5. **Production Build (`npm.cmd run build` -> `next build`):**
   - **Result:** Passed (`exit code 0`), all dynamic/static routes compiled cleanly including `/api/vmv-admin/github/connect` and `/vmv-admin`.

---

## Part E — Remaining Work

1. **Deploy / Verify Yet Vast Auth (`yetvast-auth`) Production State (`auth.yetvast.com`):**
   - Ensure `yetvast-auth` (`apps/auth-server` at commit `409afcb` or newer) is deployed to `https://auth.yetvast.com` with `YETVAST_SERVICE_TOKEN_ENCRYPTION_KEY` and central GitHub storage provider credentials (`YETVAST_GITHUB_STORAGE_APP_*` or `YETVAST_GITHUB_STORAGE_OAUTH_*`) configured.
2. **Authorize VastMatchesVerse in Yet Vast Auth (Auth Administrator Action):**
   - An Auth Administrator must sign into `https://auth.yetvast.com/admin/applications/vastalliance-yetvast-com-g0in28i3` (or the canonical `applicationId` matching `YETVAST_AUTH_CLIENT_SECRET` in Vercel) and save **GitHub Storage Service Authorization**:
     - `enabled`: `true`
     - `tenancyMode`: `"app_delegated"`
     - `allowedRepoPatterns`: `["YVSApps_Data_VastMatchesVerse"]`
     - `requiredCapabilities`: `{ repositoryRead: true, repositoryWrite: true, repositoryCreate: true }`
   - Confirm the VMVAdmin's canonical `yvUserId` (`YETVAST_VMV_ADMIN_USER_ID`) is authorized in `adminUserIds` on that application registration (or `adminUserIds` is not restricting them), otherwise `GitHubStorageService.createConnectIntent()` rejects with `403 FORBIDDEN`.
3. **Vercel Environment Variables for VastMatchesVerse (`vastally`):**
   - Ensure `YETVAST_AUTH_ORIGIN="https://auth.yetvast.com"`, `YETVAST_AUTH_CLIENT_SECRET`, `YETVAST_VMV_ADMIN_USER_ID` (single canonical `yvUserId`), `SESSION_SECRET`, and `GITHUB_REPO_BRANCH="main"` are configured in Vercel.
4. **Live End-to-End Verification after Auth-Admin Authorization:**
   - Sign into `/vmv-admin` as the configured VMVAdmin, verify `/vmv-admin` displays `"GitHub Connection Required"` (no longer `"Application Not Authorized"`), click `"Connect Central GitHub"` (`/api/vmv-admin/github/connect`) to complete central Yet Vast Auth consent for `YVSApps_Data_VastMatchesVerse`, and verify a UnitAdmin can upload biodata to `appData/units/<unitId>/biodata/...` without any GitHub prompt.
