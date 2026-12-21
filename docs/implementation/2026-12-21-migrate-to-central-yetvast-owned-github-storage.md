# Implementation Record: Migrate VMV to Centrally Assigned Yet Vast-Owned GitHub Storage

**Date:** 2026-12-21  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Sibling Authority Inspected:** `yetvast-auth` (`c:\Users\yviyv\yvscodes\YetVastSolutions\yetvast-auth`)  
**Live Authority Checked:** `https://auth.yetvast.com` (read-only health, discovery, and route-contract checks)  
**Status:** Implemented & Verified Locally (`typecheck`, `20/20` test files / `144/144` tests, `lint`, compliance grep, `build`); Production `YETVAST_AUTH_CLIENT_SECRET` rotation/configuration, Yet Vast Auth assignment check, deployment, and live end-to-end verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# VMV — Migrate to Centrally Assigned Yet Vast-Owned GitHub Storage

## Objective

Correct the VMV GitHub storage integration to use the centrally configured GitHub classic PAT and repository assignments managed by Yet Vast Auth.

The repository:

`YVSApps_Data_VastMatchesVerse`

is private and owned by a GitHub account controlled by Yet Vast Solutions.

VMV does not own this repository.

VMV Admins, Unit AppAdmins and Seekers must not need GitHub accounts, GitHub OAuth connections, PATs, GitHub tokens or knowledge of GitHub repositories.

Yet Vast Auth is the central storage authority.

**Keep the repository PRIVATE. Do not introduce public repository access.**

## 1. Correct the authentication architecture

The existing VMV implementation still attempts to establish a GitHub storage connection through:

- `getGitHubStorageStatus()`
- `createGitHubStorageConnectIntent()`
- `initiateCentralGitHubStorageConnect()`

This workflow must not be required for Yet Vast-Owned central PAT storage.

Replace the consumer integration with the centrally authorized application storage API.

The expected flow:

1. VMV backend authenticates to Yet Vast Auth using its registered application credentials.
2. Yet Vast Auth identifies `vmv-yetvast-com`.
3. Yet Vast Auth verifies that central GitHub storage is enabled.
4. Yet Vast Auth resolves the central repository assignment.
5. Yet Vast Auth validates the requested operation and application permissions.
6. Yet Vast Auth executes the GitHub API operation using the central PAT.
7. VMV receives the requested file or operation result.

The central PAT must never leave Yet Vast Auth.

The GitHub OAuth connection workflow must remain available for applications using User-Owned storage, but must not be invoked for Yet Vast-Owned storage.

## 2. Application authentication

Retain server-to-server application authentication.

Use the existing registered VMV application credentials.

Validate:
- Application ID.
- Client secret.
- Registered origin.
- Application approval.
- Central storage policy.
- Repository assignment.

Do not ask VMV Admin to authorize a GitHub account.

If application credentials are invalid, display a precise application configuration error, not a GitHub connection error.

## 3. Central repository configuration

Use the repository assignment already configured in Yet Vast Auth.

Expected:

Application:
`vmv-yetvast-com`

Repository:
`YVSApps_Data_VastMatchesVerse`

Repository visibility:
Private.

Repository owner:
Use the actual assigned repository owner returned by Yet Vast Auth.

Do not hardcode a GitHub account or organization name in VMV.

Do not allow VMV to select arbitrary repositories.

Yet Vast Auth remains responsible for repository authorization.

## 4. Implement server-side storage operations

VMV must access files through authenticated server-side Yet Vast Auth storage operations.

Support:

- Create folder.
- List folder contents.
- Read file.
- Upload file.
- Update file.
- Delete file.
- Create nested folders.
- Delete permitted folder contents.

Use the existing GitHub storage API contracts where possible.

If the required central PAT CRUD API is missing, implement the missing functionality in Yet Vast Auth.

Do not independently implement GitHub PAT access in VMV.

Do not expose GitHub tokens, repository URLs or GitHub API endpoints to browser clients.

## 5. VMV folder architecture

Use the existing VMV data model to establish repository folder boundaries.

Suggested structure:

`appData/units/{unitId}/`

Within each unit:

- Unit configuration.
- Assigned AppAdmin folders or metadata.
- Seeker-specific folders.

Example:

`appData/units/{unitId}/seekers/{seekerId}/`

Store seeker-uploaded files inside their own permitted directory.

Do not assume GitHub automatically creates empty directories. Use placeholder files or folder metadata where required.

## 6. Authorization

### VMV Admin

Can:
- Create unit folders.
- Assign Unit AppAdmins.
- Configure unit storage.
- Manage unit-level folder assignments.
- Perform authorized administrative file operations.

### Unit AppAdmin

Can:
- Access only their assigned unit.
- Manage permitted unit data.
- Access seeker files according to existing moderation and administration permissions.

### Seeker

Can:
- Upload files to their own assigned folder.
- Read permitted files belonging to their own profile.
- Delete their own permitted uploads.

Cannot:
- Access other seekers' folders.
- Assign repository permissions.
- Browse arbitrary repository contents.
- Access GitHub credentials.
- Create or delete arbitrary repository directories.

Enforce all permissions server-side using the authenticated Yet Vast identity and VMV application role.

Never trust a client-provided `unitId`, `seekerId` or file path without authorization checks.

## 7. Remove unnecessary GitHub-facing UI

For Yet Vast-Owned storage:

Remove:
- Connect Central GitHub button.
- GitHub account connection requirement.
- GitHub reauthorization prompts.
- GitHub login display.
- GitHub repository selection.
- Any requirement for VMV Admin to own a GitHub account.

Replace these with a neutral status:

`Central Storage: Connected`

or:

`Central Storage: Configuration Required`

Only show errors that require administrator action.

VMV users should see familiar application terminology such as Documents, Photos, Biodata and Uploads.

Never expose GitHub terminology to AppAdmins or Seekers.

## 8. Correct storage status resolution

The VMV storage status must be derived from:

- Application authentication.
- Application approval.
- Yet Vast-Owned storage policy.
- Central repository assignment.
- Central PAT health.
- Actual repository accessibility.

Do not require an individual GitHub OAuth grant when central PAT mode is selected.

A missing user-owned GitHub connection must not cause central PAT storage to show as disconnected.

## 9. Fix the current invalid application credentials error

Investigate:

`YETVAST_AUTH_CLIENT_SECRET`

Verify it against the current `vmv-yetvast-com` registration.

Ensure the application discovery and storage APIs use the same registered client credential.

Do not hardcode the secret.

Do not expose it to browser code.

Return actionable errors for:
- Missing client secret.
- Invalid client secret.
- Application not approved.
- Origin mismatch.
- Storage policy disabled.
- Repository not assigned.
- Central PAT unavailable.

Do not misclassify application authentication errors as GitHub errors.

## 10. Testing

Test the complete workflow:

1. VMV Admin accesses VMV without a GitHub account.
2. VMV backend authenticates to Yet Vast Auth.
3. Yet Vast Auth resolves the VMV central repository assignment.
4. VMV Admin creates a unit.
5. VMV Admin assigns an AppAdmin.
6. AppAdmin accesses only their unit.
7. Seeker uploads a document.
8. Seeker reads the uploaded document.
9. Seeker deletes their own document.
10. Another seeker cannot access that document.
11. Another unit's AppAdmin cannot access the folder.
12. Revoking the central storage assignment prevents further operations.
13. Invalid application credentials produce an application configuration error.
14. No GitHub credentials are exposed to browser clients.

Use mocked GitHub API tests and integration tests against the actual Yet Vast Auth service contracts.

## 11. Preserve existing VMV functionality

Do not rewrite unrelated:
- Yet Vast authentication.
- VMV role management.
- Unit management.
- Seeker onboarding.
- Biodata extraction.
- Moderation.
- Existing application data structures.

Preserve existing data and file paths where migration is unnecessary.

## 12. Completion

Run typecheck, tests, lint, compliance and production build.

Provide:
- Actual root cause of the current VMV error.
- Application credential migration requirements.
- Yet Vast Auth API changes, if required.
- VMV files modified.
- Test results.
- Deployment instructions.
- Live verification status.

Do not claim production success without actually testing it.

**Final invariant: VMV users interact with VMV, not GitHub. Yet Vast Auth manages the private central repository and executes authorized storage operations on VMV's behalf.**
````

---

## Part B — Initial Repository Findings

1. **Live Production Authority (`https://auth.yetvast.com`) Inspection:**
   - `GET https://auth.yetvast.com/api/health` returned `200` showing:
     - `services.githubStorage.configured: true`, `status: "available"`
     - `services.githubStorage.centralOwned.enabled: true`, `available: true`, `patValidationStatus: "VALID"`, `healthStatus: "HEALTHY"`
     - `repositoryOwner: "yetvasts"`, `expectedCredentialOwner: "yetvastsolutions"`, `authenticatedLogin: "yetvastsolutions"` (confirming the repository owner differs from the PAT account login and must always be resolved dynamically from Yet Vast Auth).
   - `GET https://auth.yetvast.com/api/applications/discover?origin=https://vmv.yetvast.com` returned `200` confirming `vmv-yetvast-com` is `APPROVED` and `ownershipVerificationStatus: "VERIFIED"` with `primaryOrigin: "https://vmv.yetvast.com"` and `callbackUrl: "https://vmv.yetvast.com/api/auth/callback"`.
   - Route-contract probe (empty JSON body, read-only):
     - `POST /api/services/github/capabilities` → `400 INVALID_REQUEST` (live)
     - `POST /api/services/github/status` → `400 INVALID_REQUEST` (live)
     - `POST /api/services/github/storage` → `400 INVALID_REQUEST` (live)
     - `POST /api/services/github/token` → `403 FORBIDDEN` (`"GitHub credentials are never exposed to applications. Use POST /api/services/github/storage instead."`)

2. **Root Cause of the Current VMV Error:**
   - VMV (`vastally`) was still calling the legacy user-grant flow via `@yetvast/auth@0.4.0`:
     - `authClient.getGitHubStorageStatus()` without `storage_mode: "yetvast_owned"` (defaulted to `user_owned` OAuth grants)
     - `authClient.createGitHubStorageConnectIntent()` / `initiateCentralGitHubStorageConnect()` (required interactive GitHub OAuth)
     - `createYetVastCredentialProvider()` (called `POST /api/services/github/token`, which is now permanently disabled with `403 FORBIDDEN`)
   - In addition, `YETVAST_AUTH_CLIENT_SECRET` mismatch/staleness against the recreated `vmv-yetvast-com` registration caused `POST /api/applications/discover` to fail with `INVALID_CLIENT_CREDENTIALS` (`401`), which `/vmv-admin` previously surfaced inside the GitHub storage card.
   - Installed `@yetvast/auth@0.4.0` in `vastally/node_modules` predates the dual-mode `invokeGitHubStorageOperation` and `getGitHubStorageCapabilities` SDK helpers present in `yetvast-auth/packages/auth/src/server/app-client.ts`.

3. **Existing Authorization Gaps Discovered in VMV:**
   - `handleGitHubContentGet` (`lib/api/unit-handlers.ts`) denied `SEEKER` users from reading their own uploaded submission documents.
   - There was no `DELETE` handler on `/api/seeker/submissions/[submissionId]` or `/api/units/[unitSlug]/seeker/submissions/[submissionId]` for seekers to delete their own permitted uploads.
   - `services/admin-config.service.ts` checked a legacy local `GitHubConnectionRecord` (`ghConn?.status === "CONNECTED"`) instead of central storage configuration.
   - `app/vmv-admin/page.tsx` and `components/vmv/VmvUnitsListClient.tsx` exposed GitHub login display, `Connect Central GitHub`, `Reauthorize via Yet Vast Auth`, and `GitBranch` iconography.

4. **Yet Vast Auth API Changes Required:**
   - **None.** `yetvast-auth` already implements and deploys the full dual-mode central PAT storage API (`POST /api/services/github/capabilities`, `POST /api/services/github/status` with `storage_mode: "yetvast_owned"`, and `POST /api/services/github/storage` supporting `inspect_repository`, `ensure_private_repository`, `list_tree`, `read_file`, `put_file`, `create_file`, `update_file`, `delete_file`, `upload_batch`, `get_file_sha`, etc.). The User-Owned OAuth flow remains untouched in `yetvast-auth`.

---

## Part C — Implementation Report

### Files Created
1. [lib/github/yetvast-central-storage-client.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/yetvast-central-storage-client.ts)
   - Server-only HTTP client for Yet Vast Auth's dual-mode central PAT storage contract (`storage_mode: "yetvast_owned"`).
   - Guards against browser execution, reads `YETVAST_AUTH_ORIGIN`, `YETVAST_AUTH_CLIENT_SECRET`, and `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` / `requestOrigin`.
   - Calls `POST /api/applications/discover`, `POST /api/services/github/capabilities`, `POST /api/services/github/status`, and `POST /api/services/github/storage`.
   - Sanitizes upstream error text to strip any GitHub URLs or token-like strings.
   - Defines `CentralStorageError` with precise categories and actionable messages for `MISSING_CLIENT_SECRET`, `INVALID_CLIENT_CREDENTIALS`, `APPLICATION_NOT_REGISTERED`, `APPLICATION_NOT_APPROVED`, `ORIGIN_MISMATCH`, `STORAGE_POLICY_DISABLED`, `REPOSITORY_NOT_ASSIGNED`, `CAPABILITY_DENIED`, `CENTRAL_PAT_UNAVAILABLE`, `REPOSITORY_NOT_ACCESSIBLE`, `REPOSITORY_PUBLIC`, `RATE_LIMITED`, and `SERVICE_UNAVAILABLE`.
2. [tests/helpers/mock-yetvast-central-storage.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/helpers/mock-yetvast-central-storage.ts)
   - Shared in-process test harness mirroring the exact live `https://auth.yetvast.com` dual-mode central PAT contract (and returning `403 FORBIDDEN` on `/api/services/github/token` and `/api/services/github/connect-intent`).
3. [docs/implementation/2026-12-21-migrate-to-central-yetvast-owned-github-storage.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-21-migrate-to-central-yetvast-owned-github-storage.md)
   - This implementation record.

### Files Modified
1. [types/seeker.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/seeker.ts)
   - Extended `GitHubStoragePolicySummaryDto` with `"yetvast_owned"` tenancy mode and optional `repositoryUpdate` / `repositoryDelete`.
   - Extended `GitHubConnectionStatusDto` with `storageMode`, `centralStatusLabel`, `errorCategory`, `remediation`, and `"yetvast_central_pat"` auth source.
2. [lib/github/github-storage-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage-auth.ts)
   - Replaced legacy OAuth grant status/broker logic with `resolveActiveCentralStorageContext()` and updated `checkGitHubConnectionStatus()` to derive status from application auth, approval, origin match, Yet Vast-Owned policy, central PAT availability, repository assignment, required capabilities (`Read`, `Create`, `Update`, `Delete`), and live private repository inspection via `inspect_repository`.
   - Never hardcodes any GitHub owner or org login; resolves owner dynamically from Yet Vast Auth's `assignedRepositories`.
   - Never populates `githubLogin`, `githubUserId`, `grantId`, or `repoFullName` in `yetvast_owned` status DTOs.
   - Updated `provisionVmvRepository()` to use `inspect_repository` / `ensure_private_repository` via Yet Vast Auth.
   - Guarded `initiateCentralGitHubStorageConnect()`, `syncConnectedGitHubGrant()`, and `disconnectAdminGitHub()` to fail fast with explicit `409` messages in central PAT mode.
3. [lib/github/github-storage.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage.ts)
   - Replaced `@yetvast/github-storage` raw-token client usage with central PAT operations via `invokeCentralStorageOperation`.
   - Added complete server-side storage CRUD operations: `createStorageFolder`, `createNestedStorageFolders`, `listStorageFolderContents`, `readStorageFile`, `uploadStorageFile`, `updateStorageFile`, `deleteStorageFile`, `deleteStorageFolderContents` (blocks root/`appData`/`appData/units`/`appData/config` deletion), and `deleteSeekerDocumentFromGitHub`.
   - Added strict path helpers: `assertSafeRelativeStoragePath`, `assertSafePathSegment`, `getSeekerFolderPath`, `isPathWithinUnitBoundary`, `isPathWithinSeekerFolder`.
   - Preserved existing `appData/units/{unitId}/unitdata/`, `appData/units/{unitId}/biodata/`, and legacy `appData/config/` + `appData/{submissionId}/` paths while also initializing `appData/units/{unitId}/seekers/.gitkeep` for new units.
   - Sanitized `uploadSeekerDocumentsToGitHub` return metadata (`owner: "yetvast-central"`).
4. [services/admin-config.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/admin-config.service.ts)
   - Updated `useGitHub` resolution to check `isCentralStorageConfigured() || ghConn?.status === "CONNECTED"` so central PAT mode does not require a local OAuth grant record.
5. [lib/api/unit-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-handlers.ts)
   - Updated `handleGitHubContentGet` to permit a `SEEKER` to read strictly their own seeker folder or their own recorded submission documents (verified server-side against the unit's `seekerSubmissions` store), while still blocking cross-seeker and cross-unit access with `403`.
   - Added `handleSeekerSubmissionDelete` for authenticated owner/admin deletion of a single permitted document verified against `submission.documentPaths` and unit boundary.
   - Updated `handleGitHubConnectGet`, `handleGitHubConnectionGet`, and `handleGitHubRepoCreatePost` for central PAT mode (returning neutral status and sanitized repository metadata with no owner login/URL exposure).
6. [app/api/seeker/submissions/[submissionId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/seeker/submissions/[submissionId]/route.ts) & [app/api/units/[unitSlug]/seeker/submissions/[submissionId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/[unitSlug]/seeker/submissions/[submissionId]/route.ts)
   - Added `DELETE` route handlers delegating to `handleSeekerSubmissionDelete`.
7. [app/api/vmv-admin/github/connect/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/github/connect/route.ts), [app/api/github/connection/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/github/connection/route.ts), [app/api/github/repository/create/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/github/repository/create/route.ts)
   - Updated `/api/vmv-admin/github/connect` to return `409 CENTRAL_PAT_MODE_ACTIVE` instead of initiating GitHub OAuth.
   - Passed `NextRequest` origin to connection status and repository initialization handlers.
8. [app/vmv-admin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/page.tsx)
   - Removed legacy `?github=connected` OAuth callback handling; page now directly resolves central storage status.
9. [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)
   - Removed `Connect Central GitHub`, `Reauthorize via Yet Vast Auth`, `GitBranch` icon, GitHub login display, and GitHub policy jargon.
   - Replaced with neutral `Central Storage: Connected` / `Central Storage: Configuration Required` badge (`Database` icon), optional `Initialize Central Storage` button when missing and creation is enabled, and precise admin-only error headings (`Application Configuration Error`, `Central Storage Policy Error`, `Central Storage Credential Error`, `Central Storage Privacy Error`).
10. Test files updated to validate the central PAT contract and all 14 workflow scenarios:
    - [tests/admin-settings-dynamic-config.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/admin-settings-dynamic-config.test.tsx)
    - [tests/central-github-storage.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/central-github-storage.test.ts)
    - [tests/multi-unit-isolation.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/multi-unit-isolation.test.ts)
    - [tests/seeker-onboarding.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/seeker-onboarding.test.ts)
    - [tests/seeker-routes-and-ui.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/seeker-routes-and-ui.test.ts)
    - [tests/vmv-github-storage-authorization.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-github-storage-authorization.test.ts)
    - [tests/vmv-platform.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-platform.test.ts)

### Files Removed
- None.

---

## Part D — Verification

All automated checks passed after the final edits:

1. **TypeScript Typecheck (`npm.cmd run typecheck` → `tsc --noEmit`):**
   - Result: **PASSED** (`exit code 0`, 0 errors).
2. **Automated Test Suite (`npm.cmd test` → `vitest run`):**
   - Result: **PASSED** (`exit code 0`) — **20 passed (20) test files, 144 passed (144) tests, 0 failed, 0 skipped, Duration 17.79s**.
   - Verified scenarios include:
     - VMV Admin access without a GitHub account & neutral `Central Storage: Connected` UI
     - Server-to-server application auth (`MISSING_CLIENT_SECRET`, `INVALID_CLIENT_CREDENTIALS`, `APPLICATION_NOT_APPROVED`, `ORIGIN_MISMATCH`) classified strictly as Application Configuration Errors
     - Policy/assignment/PAT diagnostics (`STORAGE_POLICY_DISABLED`, `REPOSITORY_NOT_ASSIGNED`, `CAPABILITY_DENIED`, `CENTRAL_PAT_UNAVAILABLE`, `REPO_PUBLIC`, `REPO_MISSING`)
     - Dynamic repository owner resolution from Yet Vast Auth
     - Folder/file CRUD (`createStorageFolder`, `createNestedStorageFolders`, `listStorageFolderContents`, `readStorageFile`, `uploadStorageFile`, `updateStorageFile`, `deleteStorageFile`, `deleteStorageFolderContents`, root deletion guard)
     - Complete unit creation, UnitAdmin isolation, Seeker upload/read/delete, cross-seeker denial, cross-unit UnitAdmin denial, central assignment revocation blocking operations
     - Zero calls to `/api/services/github/token` or `/api/services/github/connect-intent`
     - Zero GitHub tokens, owner logins, or repository URLs exposed in API responses or rendered HTML
3. **ESLint (`npm.cmd run lint` → `next lint`):**
   - Result: **PASSED** (`exit code 0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`).
4. **Compliance Scan (PowerShell `Select-String` across `app/`, `components/`, `lib/`, `services/`, `types/`):**
   - Result: **PASSED** — 0 code occurrences of `api/services/github/token`, `createGitHubStorageConnectIntent`, `createYetVastCredentialProvider`, `yetvastsolutions`, `"yetvasts"`, `Connect Central GitHub`, or `Reauthorize via Yet Vast Auth` (only doc comments documenting forbidden invariants).
5. **Production Build (`npm.cmd run build` → `next build`):**
   - Result: **PASSED** (`exit code 0`, Next.js 15.1.11 compiled cleanly and generated all app/API routes).
6. **Live Production End-to-End Verification Status:**
   - **Verified Live (Read-Only):** `https://auth.yetvast.com/api/health` (`centralOwned` healthy/valid), `GET /api/applications/discover?origin=https://vmv.yetvast.com` (`vmv-yetvast-com` approved/verified), and live presence of `capabilities`, `status`, `storage` routes plus `403` block on `token`.
   - **Not Yet Verified Live:** `https://vmv.yetvast.com/vmv-admin` end-to-end central storage CRUD after deploying these changes and updating `YETVAST_AUTH_CLIENT_SECRET` in Vercel (no Vercel CLI or Yet Vast Auth admin session available locally).

---

## Part E — Remaining Work

1. **Application Credential Migration & Environment Variables (Manual — Production):**
   - In Yet Vast Auth Admin (`https://auth.yetvast.com/admin/applications/vmv-yetvast-com`), ensure a valid Client Secret is generated for `vmv-yetvast-com` (note: Public PKCE sign-in continues unaffected).
   - Verify `vmv-yetvast-com` has **Yet Vast-Owned GitHub Storage** enabled, `YVSApps_Data_VastMatchesVerse` (private) assigned, and **Read, Create, Update, Delete** capabilities enabled.
   - In Vercel Production environment variables for `vmv.yetvast.com`:
     - Set `YETVAST_AUTH_CLIENT_SECRET` to the current `vmv-yetvast-com` secret.
     - Confirm `YETVAST_AUTH_ORIGIN=https://auth.yetvast.com`.
     - Confirm `NEXT_PUBLIC_APP_ORIGIN=https://vmv.yetvast.com`.
     - Confirm `YETVAST_VMV_ADMIN_USER_ID` matches the designated VMVAdmin Yet Vast user ID.
2. **Deploy & Live Verification:**
   - Push changes to `origin/main` and redeploy `vmv.yetvast.com` on Vercel.
   - Sign in to `https://vmv.yetvast.com/vmv-admin` as VMVAdmin (no GitHub account required) and verify the banner displays `Central Storage: Connected`.
   - Verify unit creation, AppAdmin unit-scoped access, seeker upload/read/delete, and cross-seeker/cross-unit `403` behavior in production.
3. **Optional Follow-Up:**
   - When Yet Vast Auth publishes a new `@yetvast/auth` package release containing `getGitHubStorageCapabilities` and `invokeGitHubStorageOperation`, `lib/github/yetvast-central-storage-client.ts` can be replaced with the SDK wrapper if desired.
   - Optionally remove unused legacy `@yetvast/github-storage` dependency from `package.json` once confirmed no other tooling depends on it.
