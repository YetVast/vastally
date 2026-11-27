# VastAlliance – Seeker Onboarding & Biodata Submission Implementation

**Date:** 2026-11-27  
**Task:** Seeker Onboarding, Multi-File Biodata Submission to Private GitHub Storage, Admin Moderation Integration, Admin Settings, and Admin-Only Testing Routes

---

## Part A — Original Implementation Prompt

### Original Prompt

```markdown
# VastAlliance – Seeker Onboarding & Biodata Submission Implementation

Implement the next phase of VastAlliance in the existing repository.

## 1. First: Audit Existing Architecture

Before making changes:

- Inspect the complete Next.js project structure.
- Understand existing Firebase Authentication and Firestore integration.
- Inspect the existing Admin Moderation Dashboard, profile models, submission services, notification services and GitHub integrations.
- Identify existing admin authorization and role-checking mechanisms.
- Inspect existing GitHub repository configuration and authentication.
- Identify reusable components and services.

**Important:** Document extraction is paused. Do not implement, invoke or modify the PDF/image extraction pipeline in this phase. Uploaded files will be stored as original documents without OCR or parsing.

Reuse existing architecture wherever possible. Do not introduce duplicate services, database collections or authentication mechanisms.

## 2. Seeker Onboarding – Bride/Groom Selection

When an authenticated seeker enters VastAlliance without an existing profile, show a selection screen with two large visual cards:

- Looking for Bride
- Looking for Groom

Each card should display an image.

The selection images must be configurable by administrators.

After selection, establish the seeker's gender automatically:

| Selection | Seeker gender |
|---|---|
| Looking for Bride | Male / Groom |
| Looking for Groom | Female / Bride |

The seeker must not be able to change this gender during onboarding.

Next, ask:

**Who are you looking for?**

- If Looking for Bride: ask for Bride's Name.
- If Looking for Groom: ask for Groom's Name.

Validate the name and proceed.

## 3. Create Seeker Profile in Firestore

After the seeker selects an option and enters the requested name:

1. Generate a unique Firebase document ID.
2. Create a seeker profile in Firestore.
3. Store the authenticated user's UID.
4. Store selection preference, seeker gender and requested candidate gender.
5. Store the requested Bride/Groom name.
6. Initialize profile status appropriately.
7. Associate all subsequent uploads with this document ID.

Avoid creating duplicate profiles for the same authenticated user.

Suggested initial structure:

- uid
- seekerGender
- lookingFor
- candidateName
- profileStatus
- documentPaths
- documentCount
- createdAt
- updatedAt
- reviewedAt
- reviewedBy

Adapt this structure to existing models rather than blindly creating a conflicting schema.

## 4. Biodata Upload

After profile creation, display the document upload interface.

Requirements:

- Maximum 7 files per profile.
- Accept PDF, JPG, JPEG, PNG and other currently supported image formats.
- Allow multiple file selection.
- Allow adding and removing files before submission.
- Display filename, file type and file size.
- Show image previews.
- Show PDF previews using an appropriate browser PDF viewer.
- Allow users to inspect every uploaded document before submitting.
- Validate file types, sizes and total file count on both client and server.

No OCR, extraction or AI processing.

The files must remain local to the browser until the user submits.

## 5. GitHub Document Storage

On submission:

1. Use the previously generated Firebase document ID.
2. Create a folder in the configured administrator GitHub repository under `/appData/{firebaseDocumentId}/`.
3. Upload all selected files into that folder.
4. Rename files using this convention:

   `{firebaseDocumentId}-1.ext`
   
   `{firebaseDocumentId}-2.ext`
   
   `{firebaseDocumentId}-3.ext`

   Continue sequentially up to 7.

5. Preserve the correct file extensions.
6. Record the original filenames and uploaded file paths in Firestore.
7. Store GitHub repository information and file metadata.
8. Update submission status to `PENDING_REVIEW`.
9. Notify administrators through the existing notification service.

**GitHub security requirements:**

- Use the existing GitHub integration if available.
- GitHub credentials must remain server-side.
- Never expose personal access tokens in browser code.
- Do not hardcode repository owner, repository name or credentials.
- Use environment configuration and existing project conventions.
- Handle GitHub API rate limits, upload failures and partial uploads.
- Do not mark a profile as submitted until all required files have been successfully uploaded and Firestore has been updated.
- Implement cleanup or retry handling for partially completed submissions.

Keep the GitHub repository private. Do not expose original biodata documents through public raw GitHub URLs.

## 6. Admin Moderation Integration

The existing Admin Moderation Dashboard is already implemented.

Extend it rather than building another dashboard.

New submissions must appear in the existing Document Submissions tab.

Administrators should be able to:

- View seeker information.
- View the requested Bride/Groom name.
- View seeker gender and preference.
- See the number of uploaded documents.
- Open and inspect original uploaded PDFs/images through authenticated access.
- Approve or reject submissions.
- See submission timestamps and status.
- Receive notifications about new pending submissions.

On approval:

- Update the Firestore profile status.
- Record administrator UID and review timestamp.
- Make the profile eligible for the existing Public Feed.
- Notify the seeker.

On rejection:

- Update the status.
- Record the rejection information.
- Notify the seeker.
- Do not expose the profile in the Public Feed.

Preserve existing moderation and public-profile privacy rules.

## 7. Admin Configuration – Edit VastAlliance

Add an **Edit VastAlliance** button to the Admin Moderation Dashboard.

On clicking it, navigate to:

`/admin/settings`

Create a dedicated configuration form.

Settings:

**A. VastAlliance Selection Images**

- Bride selection image.
- Groom selection image.
- Display current images.
- Upload replacement images.
- Preview replacements before saving.
- Save images to the administrator's configured GitHub repository under `/appData/`.
- Update the configuration so the seeker selection screen displays the latest images.

**B. VastAlliance Display Name**

Add an editable-looking form field:

`VastAlliance Display Name`

Initial value: `VastAlliance`

For now:
- Keep this field disabled.
- Display an indication that editing is coming later.
- Do not allow modification through the backend either.

Only administrators can access or update this configuration.

Use Firestore to store the active configuration and GitHub paths for the uploaded images.

## 8. Admin-Only Testing Routes

Create two routes:

### `/testasadmin`

Purpose: Test administrator workflows.

- Accessible only to authenticated administrators.
- Use the real Admin Moderation Dashboard.
- Allow testing profile creation, moderation, configuration and notifications.
- Clearly identify this as a testing route.

### `/testasseeker`

Purpose: Test the complete seeker onboarding workflow.

- Accessible only to authenticated administrators.
- Provide a controlled seeker simulation.
- Allow testing Looking for Bride and Looking for Groom.
- Test candidate name entry.
- Test document selection, previews, removal and submission.
- Test the complete submission flow.

Important:
- Normal users must receive an unauthorized response when accessing either route.
- Do not bypass server-side authorization.
- Clearly distinguish test data from real user submissions.
- Provide a test-data cleanup mechanism.
- Do not allow test profiles to appear in the real public feed or trigger real administrative notifications.

Use the existing authorization mechanisms.

## 9. UI/UX Requirements

Maintain the existing VastAlliance visual identity.

- Purple branding and existing design tokens.
- Responsive desktop and mobile layouts.
- Consistent form controls and buttons.
- Loading indicators during uploads.
- Clear validation and error messages.
- Submission progress.
- Confirmation screen after successful submission.
- Prevent duplicate submissions while an upload is in progress.

Do not redesign unrelated screens.

## 10. Security and Data Integrity

Pay particular attention to:

- Firebase authentication.
- Admin authorization.
- Firestore security rules.
- Server-side GitHub authentication.
- File upload validation.
- Maximum upload size.
- File access permissions.
- Duplicate submission prevention.
- Partial GitHub upload recovery.
- Public Feed visibility only after administrator approval.
- Isolation of test data from production data.

Never trust client-supplied user IDs, administrator roles or profile statuses.

## 11. Testing and Completion

Implement unit and integration tests for:

1. Bride/Groom selection.
2. Automatic opposite-gender assignment.
3. Candidate name validation.
4. Firestore profile creation.
5. Duplicate profile prevention.
6. Maximum 7-file validation.
7. File type and size validation.
8. Local image and PDF previews.
9. GitHub folder creation.
10. Sequential file naming.
11. GitHub upload failures and recovery.
12. Admin notification creation.
13. Admin approval and rejection.
14. Public Feed visibility.
15. Admin configuration and image replacement.
16. Disabled VastAlliance name field.
17. Unauthorized access to `/testasadmin` and `/testasseeker`.
18. Test-data isolation.

Use mocked GitHub and Firebase dependencies where appropriate. Do not upload test files to the production GitHub repository.

Run:

- `npm test`
- `npm run typecheck`
- `npm run lint`
- `npm run build`

Fix all errors and rerun the relevant checks until all quality gates pass.

## 12. Implementation Documentation

Create a dated implementation document under:

`docs/implementation/`

Document:

- Existing architecture discovered.
- Files created and modified.
- Firestore schema changes.
- GitHub integration changes.
- New routes and components.
- Security and authorization decisions.
- Test cases and results.
- Environment variables required.
- Deployment and configuration instructions.
- Known limitations and future improvements.

## Final Instructions

Work incrementally. Inspect before editing. Reuse existing services. Avoid unnecessary dependencies and architectural rewrites.

Do not silently remove existing functionality.

If an existing architectural limitation prevents a requirement from being implemented safely, document it and resolve it using the smallest compatible change.

The implementation is complete only when the complete seeker-to-admin-approval workflow is functional, all tests pass, and the production build succeeds.
```

### Continuation Prompt Clarifications

- Interrupted session already created `types/seeker.ts`, `lib/db/*seeker-submission*`, `lib/db/*config*`, `lib/github/github-storage.ts`, `services/seeker-submission.service.ts`, `services/admin-config.service.ts`, `components/seeker/SeekerOnboarding.tsx`, `app/admin/settings/*`, `app/vastalliance/page.tsx`, and seeker/admin API routes, and started modifying `components/admin/AdminDashboard.tsx`.
- Continuation directed completing the `Seeker Biodata` tab in `AdminDashboard.tsx` (rather than adding a second dashboard), storing config images under `/appData/config/`, rejecting backend modifications to `displayName`, completing `/testasadmin` and `/testasseeker`, auditing and fixing bugs, adding tests, and creating `VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md`.

---

## Part B — Initial Repository Findings

1. **Authentication & RBAC:**
   - VastAlliance uses custom server-signed HMAC-SHA256 JWT cookies (`yv_alliance_session` in `lib/auth/session.ts`) backed by `@yetvast/auth` OAuth discovery (`lib/auth/oauth.ts`), not Firebase client-side auth.
   - Roles `ADMIN` and `MATCH_SEEKER` are resolved server-side from `YETVAST_APP_ADMIN_USER_IDS` in `lib/auth/rbac.ts` (`assertAuthenticated`, `assertAdmin`).
2. **Persistence Architecture:**
   - `lib/db/index.ts` switches between `Firestore*Store` (when `FIREBASE_PROJECT_ID` is set in production) and `InMemory*Store` (local dev / Vitest).
   - Existing collections: `profiles`, `document_submissions`, `admin_notifications`, `user_notifications`. Client-side Firestore access is completely denied in `firestore.rules`.
3. **Existing Gaps Identified During Continuation Audit:**
   - `services/admin-config.service.ts` returned `null` for `string | undefined` fields (`tsc --noEmit` failed).
   - `GET /api/github-content` blocked non-admin users from `appData/config/*` selection images and used `response.json()` with `Accept: application/vnd.github.raw+json`.
   - `AdminDashboard.tsx` had the `Seeker Biodata` tab button wired, but lacked the tab table JSX, review modal, authenticated document previewer, and `isTestMode` cleanup controls.
   - `SeekerOnboarding.tsx` revoked object URLs prematurely on `[localFiles]` state updates and lacked an interactive local PDF/image preview inspector.
   - `AdminSettingsForm.tsx` referenced Node `Buffer` in a client component.
   - `POST /api/seeker/submissions` trusted client-supplied `isTestSubmission`, and approved test submissions did not exclude resulting `ProfileRecord` entries from `listPublicProfiles`.
   - `POST /api/admin/settings` did not explicitly reject attempts to mutate `displayName`.
   - `/testasadmin` and `/testasseeker` did not exist yet.

---

## Part C — Implementation Report

### Files Created
- `types/seeker.ts`
- `lib/db/seeker-submission-types.ts`, `lib/db/config-types.ts`
- `lib/db/in-memory-seeker-submission-store.ts`, `lib/db/in-memory-config-store.ts`
- `lib/db/firestore-seeker-submission-store.ts`, `lib/db/firestore-config-store.ts`
- `lib/github/github-storage.ts`
- `services/seeker-submission.service.ts`, `services/admin-config.service.ts`
- `app/api/seeker/submissions/route.ts`, `app/api/seeker/submissions/[submissionId]/route.ts`, `app/api/seeker/upload/route.ts`
- `app/api/admin/seeker-submissions/route.ts`, `app/api/admin/settings/route.ts`, `app/api/config/route.ts`, `app/api/github-content/route.ts`
- `components/seeker/SeekerOnboarding.tsx`, `components/seeker/SeekerOnboarding.module.css`
- `app/vastalliance/page.tsx`
- `app/admin/settings/page.tsx`, `app/admin/settings/AdminSettingsForm.tsx`, `app/admin/settings/AdminSettings.module.css`
- `app/testasadmin/page.tsx`
- `app/testasseeker/page.tsx`, `app/testasseeker/TestSeekerWorkbench.tsx`
- `tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts`
- `VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md`

### Files Modified
- `.env.example` (added `GITHUB_PAT`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_REPO_BRANCH`)
- `types/profile.ts`, `lib/db/types.ts`, `lib/db/in-memory-store.ts`, `lib/db/firestore-store.ts`, `services/profile.service.ts` (added `isTestProfile` isolation + `includeTest` admin filtering + `deleteTestProfiles`)
- `lib/db/index.ts` (registered seeker submission and config stores)
- `services/notification.service.ts` (added `createSeekerAdminNotification`)
- `app/api/admin/profiles/route.ts`, `app/api/admin/stats/route.ts` (added `includeTest` support)
- `app/page.tsx` (routes authenticated `MATCH_SEEKER` users without an existing profile directly to `SeekerOnboarding`)
- `components/admin/AdminDashboard.tsx` (completed `Seeker Biodata` tab, review modal with authenticated preview, `Edit VastAlliance` link, `?tab`/`?review` deep-linking, and `isTestMode`)

### Architecture, Data Model & Security Decisions
- **Seeker Onboarding Flow:** Enforces `LOOKING_FOR_BRIDE -> MALE/FEMALE` and `LOOKING_FOR_GROOM -> FEMALE/MALE` server-side in `SeekerSubmissionService`, validates `candidateName` (2–120 chars), prevents duplicate active real submissions, keeps files local until submission, validates up to 7 files (PDF/JPG/JPEG/PNG/WebP, max 15 MB, magic byte verification).
- **Private GitHub Storage:** Uploads sequential files (`{submissionId}-1.ext` .. `{submissionId}-7.ext`) under `appData/{submissionId}/` (or `appData/test/{submissionId}/` for test mode) and configuration images under `appData/config/`. Partial upload failures trigger `DELETE` rollback of already-uploaded files in the batch and leave the Firestore submission in `DRAFT` for safe retry.
- **Authorization & Isolation:** All credentials (`GITHUB_PAT`) remain server-side. `GET /api/github-content` rejects traversal, restricts `appData/config/*` to authenticated sessions, and restricts all biodata documents strictly to `ADMIN`. `isTestSubmission` is accepted only from `ADMIN` users, test submissions never emit real notifications, and approved test profiles carry `isTestProfile: true` so they never appear in `/api/feed`.

---

## Part D — Verification

All checks were run after the final code edit:

1. **`npm test` (`vitest run`)**:
   - **Result:** Passed — `Test Files  12 passed (12)`, `Tests  98 passed (98)`, Duration `3.02s`.
   - New test suites: `tests/seeker-onboarding.test.ts` (9 tests) and `tests/seeker-routes-and-ui.test.ts` (5 tests).
   - Note: Automated tests run against `InMemory*Store` adapters and mocked `fetch` for GitHub APIs; live Firestore and live GitHub repository calls were not invoked in automated CI.
2. **`npm run typecheck` (`tsc --noEmit`)**:
   - **Result:** Passed (exit code 0, 0 TypeScript errors).
3. **`npm run lint` (`next lint`)**:
   - **Result:** Passed (exit code 0, 0 errors; `@next/next/no-img-element` warnings on dynamic `<img>` previews only).
4. **`npm run build` (`next build`)**:
   - **Result:** Passed (exit code 0, compiled and generated all 29 routes cleanly).

---

## Part E — Remaining Work

- Configure production environment variables (`GITHUB_PAT`, `GITHUB_REPO_OWNER`, `GITHUB_REPO_NAME`, `GITHUB_REPO_BRANCH`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `SESSION_SECRET`, `YETVAST_APP_ADMIN_USER_IDS`) in deployment settings before end-to-end live verification against a private GitHub repository and Cloud Firestore.
- `DELETE /api/admin/seeker-submissions` deletes isolated test documents in Firestore (`seeker_submissions` and `profiles`); automated deletion of uploaded blobs under `appData/test/` in the private GitHub repository is deferred.
- Unlocking `VastAlliance Display Name` editing in `/admin/settings` and resuming structured biodata extraction remain intentionally deferred to a future phase.
