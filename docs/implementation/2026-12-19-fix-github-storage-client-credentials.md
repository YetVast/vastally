# Implementation Record: Fix `/vmv-admin` Yet Vast Auth Client Credentials Error

**Date:** 2026-12-19  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Sibling Reference Inspected:** `yetvast-auth` (`c:\Users\yviyv\yvscodes\YetVastSolutions\yetvast-auth`)  
**Status:** Implemented & Verified Locally (`typecheck`, `19/19` test files / `141/141` tests, `lint`, `build`); Manual Secret Generation for `vmv-yetvast-com` in Yet Vast Auth + Vercel Environment Variable Update & Redeployment Required

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
Fix the production Yet Vast Auth integration error in VastAlliance.

**Current error displayed in `/vmv-admin`:**

`Yet Vast Auth Error: Invalid application client credentials.`

The VastAlliance application was deleted and recreated in Yet Vast Auth.

New registration:
- Application ID: `vmv-yetvast-com`
- Domain: `https://vmv.yetvast.com`
- Designated administrator: `yetvast`
- Approved and domain verified.

The central GitHub Storage Service Authorization is already enabled in Yet Vast Auth:
- `app_delegated`
- Repository: `YVSApps_Data_VastMatchesVerse`
- Read, Write, Create enabled.

### Investigation and fix

1. Trace the failing VastAlliance request to Yet Vast Auth and identify exactly where application client credentials are validated.
2. Identify the actual environment variables and credential-resolution logic used by VastAlliance.
3. Determine whether Vercel is still using credentials belonging to the deleted application registration.
4. Compare the configured application ID and credential identity against the new `vmv-yetvast-com` registration.
5. Identify the exact credential(s) that must be regenerated or updated. Do not guess variable names or credential values.
6. Fix any stale application identity or credential mapping in the integration.

Do not modify the already-working central GitHub storage policy, GitHub OAuth configuration, or authorization rules.

Do not bypass client authentication or hardcode credentials.

### Verification

Test the deployed integration against Yet Vast Auth. Confirm that VastAlliance can successfully retrieve its central GitHub storage authorization status.

If Vercel environment variables need manual updating, report their exact names and where to obtain the corresponding credentials.

Keep changes minimal. Report the root cause and production verification result.
````

---

## Part B — Initial Repository Findings

1. **Live Production Sign-In Check:**
   - `GET https://vmv.yetvast.com/api/auth/signin` returned `302` redirecting to `https://auth.yetvast.com/authorize?app_id=vmv-yetvast-com&redirect_uri=https%3A%2F%2Fvmv.yetvast.com%2Fapi%2Fauth%2Fcallback&...&code_challenge_method=S256&provider=google`, confirming commit `928577c` is live and Public PKCE sign-in works.

2. **Exact Trace of `Yet Vast Auth Error: Invalid application client credentials.` in `/vmv-admin`:**
   - `app/vmv-admin/page.tsx` calls `checkGitHubConnectionStatus()` (`lib/github/github-storage-auth.ts`).
   - `checkGitHubConnectionStatus()` instantiates `createVmvAuthClient()` (`lib/auth/oauth.ts`), which reads:
     - `YETVAST_AUTH_ORIGIN` (default `"https://auth.yetvast.com"`)
     - `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN`
     - `YETVAST_AUTH_CLIENT_SECRET` (`process.env.YETVAST_AUTH_CLIENT_SECRET?.trim() || undefined`)
   - `fetchActiveOrLatestCentralStatus()` calls `authClient.getGitHubStorageStatus()` (`node_modules/@yetvast/auth/dist/server/app-client.js`), which first invokes `this.getCanonicalApplicationId()` -> `this.discoverIdentity()`.
   - When `YETVAST_AUTH_CLIENT_SECRET` is set in Vercel, `discoverApplicationIdentity()` sends `POST https://auth.yetvast.com/api/applications/discover` with `{ client_secret, origin }`.
   - In `yetvast-auth/packages/auth/src/sessions/service.ts` (`resolveApplicationConfigurationWithDiagnostics`, line 4184-4201), Yet Vast Auth hashes `client_secret` with SHA-256 and scans active applications for a matching `clientSecretHash`. When no active application matches, it throws `AuthError` (`code: "INVALID_CLIENT_CREDENTIALS"`, `safeMessage: "Invalid application client credentials."`, `httpStatus: 401`).
   - Separately, in `yetvast-auth/packages/auth/src/services/github-storage-service.ts` (`assertConsumerClientAuthenticated`, lines 180-198), `/api/services/github/status`, `/connect-intent`, `/token`, and `/revoke` require `app.clientSecretHash` on `vmv-yetvast-com` and validate `sha256Hex(client_secret) === app.clientSecretHash` (returning `"Application client credentials are not configured."` if `clientSecretHash` is absent, or `"Invalid application credentials."` if mismatched).
   - Because `/vmv-admin` displays `"Yet Vast Auth Error: Invalid application client credentials."` (the exact `safeMessage` from `POST /api/applications/discover`), Vercel's `YETVAST_AUTH_CLIENT_SECRET` is still set to the stale secret from the **deleted** application registration (`vastalliance-yetvast-com-g0in28i3`), which does not match any `clientSecretHash` on the newly recreated `vmv-yetvast-com` application.
   - Verified zero hardcoded stale application IDs (`vastalliance-yetvast-com-g0in28i3`) or stale admin IDs in `app/`, `lib/`, `components/`, `services/`, or `types/`.

3. **Secondary Stale-Grant & Request-Origin Gaps Found:**
   - `app/vmv-admin/page.tsx` passed `undefined` as `requestOrigin` to `checkGitHubConnectionStatus()`, so if `NEXT_PUBLIC_APP_ORIGIN` was unset while `YETVAST_AUTH_CLIENT_SECRET` was stale, `githubStatus.applicationId` could be `undefined` in error output.
   - `fetchActiveOrLatestCentralStatus()` (`lib/github/github-storage-auth.ts`) did not check whether a cached `GitHubConnectionRecord.grantId` in VMV's database belonged to `expectedApplicationId` (`vmv-yetvast-com`) vs the deleted application registration.

---

## Part C — Implementation Report

### Files Modified
1. [types/seeker.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/seeker.ts)
   - Added optional `applicationId?: string` to `GitHubConnectionRecord`.
2. [lib/github/github-storage-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage-auth.ts)
   - Updated `fetchActiveOrLatestCentralStatus()` to accept `expectedApplicationId` and ignore any cached `conn.grantId` whose `grant.applicationId` does not match the current resolved `applicationId` (`vmv-yetvast-com`), falling back to `authClient.getGitHubStorageStatus()`.
   - Persisted `applicationId: grant.applicationId` in `syncConnectedGitHubGrant()` and `resolveActiveGitHubContext()`.
3. [app/vmv-admin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/page.tsx)
   - Derived `requestOrigin` safely from Next.js `headers()` (`x-forwarded-host` / `host` and `x-forwarded-proto`, catching outside request context for unit tests) and passed it to `checkGitHubConnectionStatus()`, `syncConnectedGitHubGrant()`, and `provisionVmvRepository()`.
4. [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)
   - Added remediation guidance on `CONFIG_ERROR` (`INVALID_CLIENT_CREDENTIALS` / `CONFIGURATION_INVALID`) naming `githubStatus.applicationId` and `YETVAST_AUTH_CLIENT_SECRET`.
5. [tests/vmv-github-storage-authorization.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-github-storage-authorization.test.ts)
   - Added regression test verifying `INVALID_CLIENT_CREDENTIALS` diagnostics when `YETVAST_AUTH_CLIENT_SECRET` is stale for `vmv-yetvast-com`, and verifying stale `grantId`s from the deleted application are ignored once `YETVAST_AUTH_CLIENT_SECRET` matches `vmv-yetvast-com`.
6. [docs/implementation/2026-12-19-fix-github-storage-client-credentials.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-19-fix-github-storage-client-credentials.md)
   - This implementation record.

---

## Part D — Verification

All automated verification commands passed after the final code edit:

1. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):** Passed (`exit code 0`).
2. **Automated Tests (`npm.cmd test` -> `vitest run`):** Passed (`exit code 0`) — **19 passed (19) test files, 141 passed (141) tests, 0 failed, 0 skipped, Duration 7.50s** (in-process `@yetvast/auth/server` authority with mocked `fetch`).
3. **ESLint (`npm.cmd run lint` -> `next lint`):** Passed (`exit code 0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`).
4. **Production Build (`npm.cmd run build` -> `next build`):** Passed (`exit code 0`, `29/29` pages/routes compiled).
5. **Live Production `/vmv-admin` Status:** Not yet re-verified end-to-end against `https://vmv.yetvast.com/vmv-admin` because `YETVAST_AUTH_CLIENT_SECRET` must be generated in Yet Vast Auth for `vmv-yetvast-com`, updated in Vercel, and redeployed (Vercel CLI and Yet Vast Auth admin session are not present locally).

---

## Part E — Remaining Work

1. **Generate Client Secret for `vmv-yetvast-com` in Yet Vast Auth:**
   - Sign in as `yetvast` at `https://auth.yetvast.com/appadmin/applications/vmv-yetvast-com` (or `/admin/applications/vmv-yetvast-com`), open **Client Credentials**, and click **Generate Client Secret** (note: identity sign-in/callback continues to use Public PKCE and is unaffected).
2. **Update Vercel Production Environment Variables (`vmv.yetvast.com`):**
   - `YETVAST_AUTH_CLIENT_SECRET`: Replace the stale secret from the deleted application with the one-time `yva_live_...` secret generated for `vmv-yetvast-com`.
   - `YETVAST_VMV_ADMIN_USER_ID`: Verify it is set to `yetvast` (matching the designated administrator on `vmv-yetvast-com`).
   - `NEXT_PUBLIC_APP_ORIGIN`: Verify it is set to `https://vmv.yetvast.com`.
   - `YETVAST_AUTH_ORIGIN`: Verify it is set to `https://auth.yetvast.com`.
3. **Push, Redeploy, and Verify `/vmv-admin` in Production:**
   - Push these changes to `origin/main` and trigger a Vercel production redeployment after updating env vars.
   - Sign in to `https://vmv.yetvast.com/vmv-admin` as `yetvast` and confirm the Central Delegated Storage bar retrieves `vmv-yetvast-com`'s `Policy Enabled (app_delegated)` status for `YVSApps_Data_VastMatchesVerse` without `Invalid application client credentials.` errors.
