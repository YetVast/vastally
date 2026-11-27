# VastAlliance Seeker Onboarding & Biodata Submission – Implementation Audit

**Date:** 2026-11-27  
**Repository:** `YetVastSolutions/vastally`  
**Status:** Implemented & Verified (automated tests mocked for GitHub/Firestore; live Firebase & GitHub integration requires target environment credentials)

---

## 1. Implementation State Summary

### Already Implemented Prior to Continuation
- **Types & Interfaces:** `types/seeker.ts`, `lib/db/seeker-submission-types.ts`, `lib/db/config-types.ts`
- **Database Stores:** `InMemorySeekerSubmissionStore`, `InMemoryConfigStore`, `FirestoreSeekerSubmissionStore`, `FirestoreConfigStore`, and store registration in `lib/db/index.ts`
- **Services:** `lib/github/github-storage.ts`, `services/seeker-submission.service.ts`, `services/admin-config.service.ts`, and `createSeekerAdminNotification` in `services/notification.service.ts`
- **UI Components & Routes:** `components/seeker/SeekerOnboarding.tsx`, `components/seeker/SeekerOnboarding.module.css`, `app/vastalliance/page.tsx`, `app/admin/settings/page.tsx`, `app/admin/settings/AdminSettingsForm.tsx`, `app/admin/settings/AdminSettings.module.css`
- **API Routes:** `/api/seeker/submissions`, `/api/seeker/submissions/[submissionId]`, `/api/seeker/upload`, `/api/admin/seeker-submissions`, `/api/admin/settings`, `/api/config`, `/api/github-content`
- **Partial AdminDashboard Edits:** Added `Edit VastAlliance` link, `Seeker Biodata` tab button, and `fetchSeekerSubmissions` / `handleSeekerReviewAction` hooks.

### Completed & Fixed in This Continuation
1. **Completed `components/admin/AdminDashboard.tsx`:**
   - Completed the `Seeker Biodata` tab table (submission ID, date, candidate name, seeker account details, Looking for Bride/Groom & seeker gender, document count, status badge, Review button).
   - Built the `Review Seeker Biodata Submission` modal with seeker metadata, storage folder info, file list with authenticated `/api/github-content` links, inline image/PDF preview panel, administrative remarks, and Approve / Reject actions.
   - Added deep-link handling for `?tab=seeker-submissions&review=<submissionId>`.
   - Added `isTestMode` support for `/testasadmin` (`includeTest=true` queries + isolated test banner + `Clean Up Test Data` button).
2. **Fixed TypeScript & Client/Server Bugs:**
   - Fixed `adminConfigService.getPublicConfig()` return type (`PublicVastAllianceConfig`) resolving `tsc --noEmit` errors.
   - Replaced Node `Buffer.from` in client component `AdminSettingsForm.tsx` with browser-native `arrayBufferToBase64` and added explicit `<input disabled value="VastAlliance" />`.
   - Fixed `SeekerOnboarding.tsx` premature `URL.revokeObjectURL` effect bug (switched to unmount-only cleanup ref) and added PDF object URLs + inline image/PDF Document Inspector before submission.
   - Wired `app/page.tsx` so authenticated `MATCH_SEEKER` users without an existing profile enter `SeekerOnboarding` directly without invoking the paused extraction pipeline.
3. **Hardened Security & GitHub Storage:**
   - Fixed `GET /api/github-content` raw binary reading (`arrayBuffer()` via `Accept: application/vnd.github.raw+json`), added path traversal rejection, and allowed authenticated seekers to load `appData/config/*` selection images while restricting all biodata document paths (`appData/{docId}/*`) strictly to `ADMIN`.
   - Updated `uploadConfigImageToGitHub` to store replacement images under `appData/config/`.
   - Added partial GitHub upload rollback (`deleteFileFromGitHub` + `GitHubPartialUploadError`) and explicit 403/429 rate-limit handling.
   - Added server-side magic byte verification in `POST /api/seeker/upload`.
   - Rejected attempts to modify locked `displayName` in both `POST /api/admin/settings` and `AdminConfigService.updateConfig`.
   - Enforced `isTestSubmission` to be accepted only from `ADMIN` users (forced `false` for `MATCH_SEEKER`).
   - Added `isTestProfile` to `ProfileRecord` and excluded test profiles from `listPublicProfiles`, real `getStats`, `getActiveProfileByUserId`, and default `listProfiles`, with full cleanup in `cleanupTestSubmissions`.
   - Removed multi-field `!=` Firestore query in `FirestoreSeekerSubmissionStore.getActiveSubmissionByUserId` in favor of single-field `uid` query + JS filter to avoid missing composite index failures.
4. **Implemented Admin-Only Testing Routes:**
   - Created `app/testasadmin/page.tsx` (uses real `AdminDashboard` with `isTestMode={true}`).
   - Created `app/testasseeker/page.tsx` and `app/testasseeker/TestSeekerWorkbench.tsx` (controlled seeker simulation with `isTestMode={true}`, reset & test-data cleanup).
5. **Added Comprehensive Automated Tests:**
   - `tests/seeker-onboarding.test.ts` (9 tests)
   - `tests/seeker-routes-and-ui.test.ts` (5 tests)

---

## 2. Files Created and Modified

### Modified Files
- `.env.example` — Added `GITHUB_PAT`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_REPO_BRANCH`.
- `types/profile.ts` — Added `isTestProfile?: boolean` on `ProfileRecord` and `includeTest?: boolean` on `ProfileListQuery`.
- `lib/db/types.ts`, `lib/db/in-memory-store.ts`, `lib/db/firestore-store.ts` — Excluded `isTestProfile` from public feed, real stats, and default listings; added `deleteTestProfiles()`.
- `lib/db/index.ts` — Registered `getSeekerSubmissionStore` and `getConfigStore` (with test setters).
- `services/profile.service.ts` — Added optional `includeTest` parameter to `getAdminStats`.
- `services/notification.service.ts` — Added `createSeekerAdminNotification`.
- `app/api/admin/profiles/route.ts`, `app/api/admin/stats/route.ts` — Supported `includeTest=true` for admin testing routes.
- `app/page.tsx` — Routed authenticated `MATCH_SEEKER` users without an existing profile to `SeekerOnboarding`.
- `components/admin/AdminDashboard.tsx` — Completed `Seeker Biodata` tab, review modal, deep-linking, `Edit VastAlliance` link, and `isTestMode`.

### Created Files
- `types/seeker.ts`
- `lib/db/seeker-submission-types.ts`
- `lib/db/config-types.ts`
- `lib/db/in-memory-seeker-submission-store.ts`
- `lib/db/in-memory-config-store.ts`
- `lib/db/firestore-seeker-submission-store.ts`
- `lib/db/firestore-config-store.ts`
- `lib/github/github-storage.ts`
- `services/seeker-submission.service.ts`
- `services/admin-config.service.ts`
- `app/api/seeker/submissions/route.ts`
- `app/api/seeker/submissions/[submissionId]/route.ts`
- `app/api/seeker/upload/route.ts`
- `app/api/admin/seeker-submissions/route.ts`
- `app/api/admin/settings/route.ts`
- `app/api/config/route.ts`
- `app/api/github-content/route.ts`
- `app/vastalliance/page.tsx`
- `app/admin/settings/page.tsx`, `app/admin/settings/AdminSettingsForm.tsx`, `app/admin/settings/AdminSettings.module.css`
- `app/testasadmin/page.tsx`
- `app/testasseeker/page.tsx`, `app/testasseeker/TestSeekerWorkbench.tsx`
- `components/seeker/SeekerOnboarding.tsx`, `components/seeker/SeekerOnboarding.module.css`
- `tests/seeker-onboarding.test.ts`
- `tests/seeker-routes-and-ui.test.ts`

---

## 3. Firestore Schema

- **`seeker_submissions` collection** (keyed by `submissionId`, e.g., `SKR_<timestamp>_<hex>`):
  - `submissionId`, `uid`, `userDisplayName`, `userEmail`
  - `selection` (`"LOOKING_FOR_BRIDE" | "LOOKING_FOR_GROOM"`)
  - `seekerGender` (`"MALE" | "FEMALE"`), `lookingFor` (`"FEMALE" | "MALE"`)
  - `candidateName`, `isTestSubmission`
  - `profileStatus` (`"DRAFT" | "UPLOADING" | "PENDING_REVIEW" | "APPROVED" | "REJECTED"`)
  - `documentPaths` (`[{ originalFileName, storedFileName, githubPath, mimeType, fileSize, fileIndex }]`), `documentCount`
  - `githubRepository` (`{ owner, repo, branch, folderPath }`)
  - `createdAt`, `updatedAt`, `reviewedAt`, `reviewedBy`, `reviewRemarks`, `profileId`
- **`app_config` collection** (singleton document `vastalliance_config`):
  - `id: "vastalliance_config"`, `brideSelectionImagePath`, `groomSelectionImagePath`, `brideSelectionImageUrl`, `groomSelectionImageUrl`, `displayName: "VastAlliance"`, `updatedAt`, `updatedBy`
- **`profiles` collection**:
  - Extended with optional `isTestProfile?: boolean` to isolate approved test submissions from `listPublicProfiles` and real stats.

---

## 4. GitHub Storage Implementation

- Server-only module `lib/github/github-storage.ts` using `GITHUB_PAT`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_REPO_BRANCH`.
- Seeker uploads: `appData/{submissionId}/{submissionId}-{1..7}.{ext}` (or `appData/test/{submissionId}/...` for admin test runs).
- Admin config images: `appData/config/bride-selection.{ext}` and `appData/config/groom-selection.{ext}`.
- Partial upload failures trigger best-effort rollback via `DELETE` Contents API and raise `GitHubPartialUploadError`, keeping Firestore status in `DRAFT` so users can safely retry.
- Private document access is served exclusively via authenticated proxy `GET /api/github-content`.

---

## 5. Security & Authorization Decisions

- Custom YetVast JWT cookie session (`getSessionUser()`) and `assertAuthenticated` / `assertAdmin` enforced on all services and API routes.
- Client requests cannot set `isTestSubmission: true` unless `user.role === "ADMIN"`.
- Client requests cannot set `profileStatus`, `uid`, `reviewedBy`, or modify `displayName`.
- `POST /api/seeker/upload` verifies file count (1–7), MIME allowlist, max size (15 MB), and binary magic bytes.
- `GET /api/github-content` rejects `..` / `\` traversal, requires authentication for `appData/config/*`, and requires `ADMIN` for all biodata documents.
- Test submissions never emit real admin/user notifications and test profiles are filtered out of `/api/feed` (`listPublicProfiles`).

---

## 6. Verification Results

Executed after the final code edit:
- `npm test` (`vitest run`): **12 test files passed, 98 tests passed** (0 failures). Note: GitHub Contents API and Firestore persistence were verified via `InMemory*Store` adapters and mocked `fetch` in unit/integration tests; live external GitHub/Firebase calls were not executed in CI without production credentials.
- `npm run typecheck` (`tsc --noEmit`): **Passed** (0 errors).
- `npm run lint` (`next lint`): **Passed** (0 errors; pre-existing/non-blocking `@next/next/no-img-element` warnings on dynamic preview `<img>` tags).
- `npm run build` (`next build`): **Passed** (compiled and generated all 29 routes including `/vastalliance`, `/admin/settings`, `/testasadmin`, `/testasseeker`, and all `/api/*` routes).

---

## 7. Remaining Limitations

- Live Firestore and live private GitHub repository round-trips depend on configuring `FIREBASE_*` and `GITHUB_PAT` / `GITHUB_REPO_OWNER` / `GITHUB_REPO_NAME` environment variables in the target deployment environment.
- Cleanup of test submissions removes Firestore test records (`seeker_submissions` and `profiles`); deleting files inside `appData/test/` on GitHub is not automatically triggered during `DELETE /api/admin/seeker-submissions`.
- `ProfileWorkflowContainer` remains present on `/` for users who already have a `ProfileRecord` or for admins; document extraction was left untouched and paused for new seeker onboarding.
