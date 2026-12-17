# Implementation Record: Fix Yet Vast Auth Delegated GitHub Storage Authorization

**Date:** 2026-12-17  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Sibling Reference Inspected:** `yetvast-auth` (`c:\Users\yviyv\yvscodes\YetVastSolutions\yetvast-auth`)  
**Status:** Implemented & Verified Locally (`typecheck`, `19/19` test files / `138/138` tests, `lint`, `build`); Production Admin Identity Reconciliation & Redeployment Required

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# VastAlliance — Fix Yet Vast Auth Delegated GitHub Storage Authorization

Work directly in the existing VastAlliance repository.

This is an integration correction, not a request to build another GitHub integration.

## 1. Current problem

VastAlliance has an application-level GitHub Storage Service Authorization configuration.

Current configuration shown in VastAlliance:

- GitHub Storage Access: Enabled
- Tenancy Mode: `app_delegated`
- Allowed Repository Pattern: `YVSApps_Data_VastMatchesVerse`
- Capabilities:
  - `repositoryRead`
  - `repositoryWrite`
  - `repositoryCreate`

However, opening:

`https://vastalliance.yetvast.com/api/vmv-admin/github/connect`

returns:

```json
{
  "error": "Only authorized application administrators may connect delegated storage.",
  "code": "FORBIDDEN",
  "category": "APPLICATION_NOT_AUTHORIZED",
  "details": "Yet Vast Auth must authorize this application for app_delegated GitHub storage access (githubStoragePolicy.enabled = true, allowedRepoPatterns = [\"YVSApps_Data_VastMatchesVerse\"]). This is an application-level configuration in Yet Vast Auth, not an unlinked user GitHub account."
}
```

The error indicates that the centralized authorization check is rejecting the request.

## 2. Architecture requirement

Yet Vast Auth is the central identity, application authorization, and delegated GitHub storage authority.

VastAlliance must consume the centralized GitHub storage service through the approved `@yetvast/github-storage` brokerage.

Do not create:
- A separate GitHub OAuth application.
- A direct GitHub PAT integration.
- A per-user GitHub account connection.
- A second GitHub storage implementation.
- An application-specific GitHub credential store.
- A bypass around Yet Vast Auth authorization.

The GitHub repository is application-level delegated storage, not the logged-in user's personal GitHub account.

## 3. Diagnose the authorization failure

Inspect the actual implementation and trace the complete request:

`VastAlliance UI → /api/vmv-admin/github/connect → Yet Vast Auth authorization → @yetvast/github-storage → GitHub`

Inspect:
- `/api/vmv-admin/github/connect` route.
- Other VMV admin GitHub routes.
- Yet Vast Auth client and application identity configuration.
- `@yetvast/github-storage` integration.
- Session verification.
- Application administrator authorization.
- Application registration identifiers.
- Delegated storage policy retrieval and validation.
- Relevant environment variables and deployment configuration.

Compare the actual application identity sent by VastAlliance with the canonical application identity registered in Yet Vast Auth.

The Yet Vast Auth central application list currently identifies VastAlliance as:

`vastalliance-yetvast-com-g0in28i3`

Do not assume that the application ID is interchangeable with the application domain, logical name, or repository name.

Determine whether the failure is caused by:
1. Incorrect application ID.
2. Incorrect authenticated administrator identity.
3. Application administrator role mismatch.
4. Missing or incorrectly retrieved central GitHub storage policy.
5. Incorrect policy capability or repository pattern.
6. Incorrect request contract between VastAlliance and Yet Vast Auth.
7. Stale or incorrect deployed environment configuration.

Identify the actual failing authorization condition before changing code.

## 4. Fix the integration

Make VastAlliance use the exact authorization and connection contract supported by the current Yet Vast Auth implementation.

Requirements:
- Use the verified Yet Vast Auth session.
- Resolve the canonical application identity from the existing application registration.
- Verify the caller's application administrator privileges.
- Verify the central application-level delegated storage authorization.
- Use the centrally managed repository policy.
- Respect allowed repository patterns and capabilities.
- Do not allow a client request to override application identity or authorization policy.
- Do not treat an ordinary unlinked GitHub user account as the issue.
- Do not duplicate central authorization rules locally.
- Do not weaken security to make the endpoint return success.

The logged-in user must be an authorized VastAlliance application administrator. Application-level storage authorization alone must not grant every signed-in user permission to connect or manage storage.

## 5. UI and endpoint behavior

The GitHub Storage Service Authorization UI must clearly distinguish:

- Application storage policy enabled or disabled.
- Application administrator authorization.
- Central Yet Vast Auth authorization status.
- Repository access and capability availability.
- Actual storage connection status.

Do not display `Enabled (app_delegated)` as proof that the repository connection has succeeded.

The connect action must display a useful error when central authorization is rejected.

Avoid exposing internal credentials, tokens, or stack traces.

## 6. Verification

Test the following:

1. Authorized VastAlliance application administrator can initiate delegated storage connection.
2. Ordinary authenticated user cannot initiate the connection.
3. Disabled central policy blocks the connection.
4. Disallowed repository pattern is rejected.
5. Missing repository capabilities are rejected.
6. Correct repository can be accessed through the central brokerage.
7. Repository read, write, and create operations work according to the granted capabilities.
8. No personal GitHub OAuth or PAT is required.
9. No direct GitHub credentials are stored in VastAlliance.
10. Existing VMV functionality remains intact.

Test against the real Yet Vast Auth integration contract, not only mocked local authorization.

## 7. Deployment verification

Check the production environment configuration and identify any incorrect application identity or endpoint configuration.

Do not claim that the issue is fixed based only on successful local tests.

Test the deployed endpoint:

`https://vastalliance.yetvast.com/api/vmv-admin/github/connect`

The expected result is a successful, authorized connection flow for an authorized application administrator.

## 8. Scope restrictions

Do not modify Yet Vast Auth's application ID generation in this task.

Do not modify unrelated authentication, application registration, user management, GitHub storage brokerage, or repository structures.

Do not create new GitHub OAuth credentials.

## 9. Final report

Report:
- Exact root cause.
- Exact authorization condition that failed.
- Files changed.
- Actual Yet Vast Auth integration contract used.
- Production environment changes required.
- Tests performed and results.
- Live connection verification result.

Do not claim completion until the deployed VastAlliance application successfully connects through the centralized Yet Vast Auth delegated GitHub storage service.
````

---

## Part B — Initial Repository Findings

1. **Exact Failing Condition in Production (`FORBIDDEN`):**
   - On `https://vastalliance.yetvast.com/api/vmv-admin/github/connect`:
     - VastAlliance (`requireVmvAdminApi()`) verified the signed-in user's session and matched `YETVAST_VMV_ADMIN_USER_ID`, confirming local VMVAdmin authentication succeeded.
     - `YetVastAuthConsumerClient` (`@yetvast/auth@0.3.2`) resolved the canonical `applicationId` (`vastalliance-yetvast-com-g0in28i3`, verified live on `https://auth.yetvast.com/api/applications/discover?origin=https://vastalliance.yetvast.com`) and passed `POST https://auth.yetvast.com/api/services/github/status` (confirming `githubStoragePolicy.enabled === true` and `tenancyMode === "app_delegated"`).
     - Then `POST https://auth.yetvast.com/api/services/github/connect-intent` reached `GitHubStorageService.createConnectIntent()` (`yetvast-auth/packages/auth/src/services/github-storage-service.ts:260-271`) and failed at:
       ```ts
       if (
         policy.tenancyMode === "app_delegated" &&
         app.adminUserIds &&
         app.adminUserIds.length > 0 &&
         !isAppAdminIdentity(user, app.adminUserIds)
       ) {
         throw new AuthError({
           code: "FORBIDDEN",
           message: `User "${user.yvUserId}" is not in registered adminUserIds for app_delegated storage on "${app.applicationId}".`,
           safeMessage: "Only authorized application administrators may connect delegated storage.",
         });
       }
       ```
     - **Root cause of the live 403:** The authenticated VMVAdmin user ID (`YETVAST_VMV_ADMIN_USER_ID` in VastAlliance's Vercel environment) is **not** in `app.adminUserIds` on `vastalliance-yetvast-com-g0in28i3` in Yet Vast Auth's Firestore (`yetvast-auth/docs/implementation/2026-11-29-vastalliance-github-storage-authorization.md` recorded the registered administrator as `tsapalai`).
     - Application ID (`vastalliance-yetvast-com-g0in28i3`), `client_secret`, central `githubStoragePolicy.enabled`, `tenancyMode: "app_delegated"`, and `allowedRepoPatterns` all passed prior checks (otherwise Yet Vast Auth would have thrown `APPLICATION_NOT_REGISTERED`, `INVALID_CLIENT_CREDENTIALS`, `SERVICE_NOT_ENABLED`, or `SERVICE_PERMISSION_INSUFFICIENT`).

2. **Secondary Bugs Identified in `vastally`:**
   - **Misleading `FORBIDDEN` Error Classification (`lib/github/github-storage-auth.ts`, `app/api/vmv-admin/github/connect/route.ts`, `lib/api/unit-handlers.ts`):** `classifyGitHubStorageError()` grouped `"FORBIDDEN"` with `"SERVICE_NOT_ENABLED"`, producing `category: "APPLICATION_NOT_AUTHORIZED"` and `details: "Yet Vast Auth must authorize this application for app_delegated GitHub storage access..."` even when the policy was already enabled and the failure was an `adminUserIds` mismatch.
   - **Unvalidated / Unsurfaced Central Policy (`lib/github/github-storage-auth.ts`, `components/vmv/VmvUnitsListClient.tsx`):** `checkGitHubConnectionStatus()` discarded `centralStatus.policy` rather than validating `tenancyMode === "app_delegated"`, `allowedRepoPatterns` (`YVSApps_Data_VastMatchesVerse`), and `requiredCapabilities` (`repositoryRead`, `repositoryWrite`, `repositoryCreate`), and `VmvUnitsListClient` did not separately render policy state, capability/repo availability, admin authorization status, central Yet Vast Auth status, and repository connection status.
   - **Raw Browser Error on Direct Connect Navigation:** Clicking the Connect button navigated directly to `/api/vmv-admin/github/connect`, displaying raw JSON on a blank page if Yet Vast Auth returned `403 FORBIDDEN`.

---

## Part C — Implementation Report

### Files Modified
1. [types/seeker.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/seeker.ts)
   - Added `GitHubStoragePolicySummaryDto` and `"ADMIN_NOT_AUTHORIZED"` to `GitHubConnectionStatusDto["connectionStatus"]`, plus `policy`, `adminAuthorized`, and `authenticatedYvUserId` non-secret status fields.
2. [lib/github/github-storage-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage-auth.ts)
   - Separated `FORBIDDEN` into `connectionStatus: "ADMIN_NOT_AUTHORIZED"` / `category: "ADMIN_AUTHORIZATION_REQUIRED"`, `SERVICE_NOT_ENABLED` into `"APP_NOT_AUTHORIZED"` / `"APPLICATION_NOT_AUTHORIZED"`, and `SERVICE_PERMISSION_INSUFFICIENT` into `"APP_NOT_AUTHORIZED"` / `"POLICY_CAPABILITY_OR_REPO_DENIED"`.
   - Added `repoMatchesAllowedPatterns()`, `buildGitHubPolicySummary()`, `validateCentralPolicyForVmv()`, and `buildCentralGitHubConnectErrorPayload()`.
   - Enforced central policy checks (`enabled`, `tenancyMode === "app_delegated"`, `YVSApps_Data_VastMatchesVerse` allowed pattern match, `repositoryRead` / `repositoryWrite` / `repositoryCreate` capabilities) across `initiateCentralGitHubStorageConnect()`, `resolveActiveGitHubContext()`, `provisionVastAllianceRepository()`, and `checkGitHubConnectionStatus()`.
   - Updated `checkGitHubConnectionStatus()` to return `policy`, `applicationId`, `authenticatedYvUserId`, and `adminAuthorized`.
3. [app/api/vmv-admin/github/connect/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/github/connect/route.ts) & [lib/api/unit-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-handlers.ts)
   - Used `buildCentralGitHubConnectErrorPayload()` with discovered `applicationId` and `auth.ctx.userId` so `FORBIDDEN` produces `category: "ADMIN_AUTHORIZATION_REQUIRED"` with exact `adminUserIds` remediation guidance.
   - Added `?format=json` support on `GET /api/vmv-admin/github/connect` so the VMVAdmin UI handles central rejections inline without navigating to a raw JSON error page, while preserving `307` redirects for direct navigation.
4. [app/vmv-admin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/page.tsx)
   - Passed `resolved.context.userId` into `checkGitHubConnectionStatus()`.
5. [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)
   - Rendered distinct indicators for **Central Policy** (`Policy Enabled (app_delegated)` vs `Policy Disabled`), **Capabilities & Repo Pattern**, **Admin Auth** (`Authorized` / `Rejected (Not in Yet Vast Auth adminUserIds)` / `Verified on Connect`), **App ID**, and **Storage Connection** (`Connected & Verified` vs `Grant Active, Repo Missing` vs `Not Connected`), never displaying `Policy Enabled (app_delegated)` as proof that the repository connection succeeded.
   - Updated Connect / Reauthorize button to call `/api/vmv-admin/github/connect?format=json` and display central rejection errors cleanly inline.
6. [tests/vmv-github-storage-authorization.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-github-storage-authorization.test.ts)
   - Expanded tests against in-process `@yetvast/auth/server` `createAuthServerAuthority` (`NonProductionInMemoryAuthStore` + real `GitHubStorageService` and `YetVastAuthConsumerClient`) covering `FORBIDDEN` (`ADMIN_AUTHORIZATION_REQUIRED`), disallowed repository pattern, missing repository capabilities, ordinary `SEEKER` and `UNIT_ADMIN` denial, UI separation of policy vs connection status, and central read/write/create operations.
7. [docs/implementation/2026-12-17-fix-delegated-github-storage-authorization.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-17-fix-delegated-github-storage-authorization.md)
   - This implementation record.

---

## Part D — Verification

All automated checks ran after the final edits:

1. **TypeScript Typecheck (`npm.cmd run typecheck`):** Passed (`exit code 0`).
2. **Test Suite (`npm.cmd test` -> `vitest run`):** Passed (`exit code 0`) — **19 passed test files (19), 138 passed tests (138), 0 failed, 0 skipped, Duration 12.42s**. Tests execute against an in-process `@yetvast/auth/server` `createAuthServerAuthority` with mocked `api.github.com` and mocked `getSessionUser()`.
3. **Linter (`npm.cmd run lint` -> `next lint`):** Passed (`exit code 0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`).
4. **Production Build (`npm.cmd run build` -> `next build`):** Passed (`exit code 0`), 29/29 pages/routes compiled.
5. **Live Endpoint Probes:**
   - `GET https://auth.yetvast.com/api/applications/discover?origin=https://vastalliance.yetvast.com`: HTTP `200`, `applicationId: "vastalliance-yetvast-com-g0in28i3"`, `status: "APPROVED"`, `ownershipVerificationStatus: "VERIFIED"`.
   - `GET https://vastalliance.yetvast.com/api/vmv-admin/github/connect` (unauthenticated CLI probe): HTTP `401` `{"error":"Authentication required"}`. Authenticated live verification could not be executed from this local CLI because Vercel CLI, `.vercel` project config, Auth-Admin Firestore credentials, and an interactive Google session for `vastalliance.yetvast.com` are not present locally.

---

## Part E — Remaining Work

1. **Reconcile Application Administrator Identity (`adminUserIds` vs `YETVAST_VMV_ADMIN_USER_ID`):**
   - In Yet Vast Auth (`https://auth.yetvast.com/admin/applications/vastalliance-yetvast-com-g0in28i3`), ensure the `yvUserId` of the VMVAdmin initiating `/api/vmv-admin/github/connect` is included in `adminUserIds` on `vastalliance-yetvast-com-g0in28i3` (and/or align `YETVAST_VMV_ADMIN_USER_ID` in VastAlliance's Vercel environment to match that designated application administrator ID).
   - Note: `GitHubStorageService.createConnectIntent()` checks `app.adminUserIds` specifically (when non-empty). Verify `adminUserIds` (not only `adminUserId`) on `vastalliance-yetvast-com-g0in28i3` contains the exact canonical `yvUserId` configured in `YETVAST_VMV_ADMIN_USER_ID`.
2. **Deploy Updated `vastally` Build to Vercel (`https://vastalliance.yetvast.com`):**
   - Push and deploy these `vastally` changes so the corrected error classification, policy validation, and `/vmv-admin` UI are live.
3. **Live Verification After Deployment & Admin ID Reconciliation:**
   - Sign into `https://vastalliance.yetvast.com/vmv-admin` as the authorized VMVAdmin (`YETVAST_VMV_ADMIN_USER_ID`), verify `/vmv-admin` shows `Policy Enabled (app_delegated)` and `Not Connected`, click **Connect Central GitHub** (`https://vastalliance.yetvast.com/api/vmv-admin/github/connect`), complete the central Yet Vast Auth consent flow, and confirm `YVSApps_Data_VastMatchesVerse` reaches `Connected` (`READY`).
