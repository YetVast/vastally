# VastAlliance – Seeker Onboarding & Biodata Submission Implementation

**Date:** 2026-11-27  
**Task:** Seeker Onboarding, Private `YVSApps_Data_VastAlliance` GitHub Storage & OAuth Provisioning, Admin Moderation Integration, Admin Settings, and Admin-Only Testing Routes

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

### Supplementary Specifications Supplied During Execution
- Follow the established YVS GitHub repository provisioning convention (`YaiStudio` and `Cogmit`) with exact repository name `YVSApps_Data_VastAlliance`, GitHub OAuth `repo` scope connection, repository existence/privacy/ownership verification, private repo creation, AES-256-GCM server-side token storage, `appData/config/bride-selection-image.*` & `groom-selection-image.*`, and `appData/{firebase_unique_id}/` layout.
- Pause automated PDF/image extraction (`ProfileWorkflowContainer.tsx` and `/`).
- Add `Seeker Biodata` tab with Candidate Gender, Preference, Seeker Gender, document navigation, and duplicate moderation prevention.

---

## Part B — Initial Repository Findings

1. **Identity & RBAC:** Custom HMAC-SHA256 JWT cookie (`yv_alliance_session`) via `@yetvast/auth`, resolving `ADMIN` vs `MATCH_SEEKER` from `YETVAST_APP_ADMIN_USER_IDS`.
2. **Database Stores:** `lib/db/index.ts` provides DI accessors for `Firestore*Store` (production) and `InMemory*Store` (local dev / Vitest). `firestore.rules` denies all client-side Firestore reads/writes.
3. **YVS GitHub Convention Discovery (`YaiStudio` & `Cogmit`):**
   - `YaiStudio` uses a separate GitHub OAuth flow (`/api/auth/github/connect`, `/api/auth/github/callback`) with `scope=repo`, AES-256-GCM credential vaulting, and dedicated private repo `YVSApps_Data_YaiStudio` verified/provisioned via `/api/github/connection` and `/api/github/repository/create`.
   - Adapted this convention to VastAlliance with `YVSApps_Data_VastAlliance` and server-wide encrypted persistence in Firestore (`app_integrations/github_storage`) so seekers can upload to the administrator's connected repository without holding GitHub credentials in their own session.

---

## Part C — Implementation Report

### Files Created
- `types/seeker.ts`
- `lib/db/seeker-submission-types.ts`, `lib/db/config-types.ts`, `lib/db/github-connection-types.ts`
- `lib/db/in-memory-seeker-submission-store.ts`, `lib/db/in-memory-config-store.ts`, `lib/db/in-memory-github-connection-store.ts`
- `lib/db/firestore-seeker-submission-store.ts`, `lib/db/firestore-config-store.ts`, `lib/db/firestore-github-connection-store.ts`
- `lib/github/credential-vault.ts`, `lib/github/github-storage-auth.ts`, `lib/github/github-storage.ts`
- `services/seeker-submission.service.ts`, `services/admin-config.service.ts`
- `app/api/auth/github/connect/route.ts`, `app/api/auth/github/callback/route.ts`
- `app/api/github/connection/route.ts`, `app/api/github/repository/create/route.ts`, `app/api/github-content/route.ts`
- `app/api/seeker/submissions/route.ts`, `app/api/seeker/submissions/[submissionId]/route.ts`, `app/api/seeker/upload/route.ts`
- `app/api/admin/seeker-submissions/route.ts`, `app/api/admin/settings/route.ts`, `app/api/config/route.ts`
- `components/seeker/SeekerOnboarding.tsx`, `components/seeker/SeekerOnboarding.module.css`, `components/seeker/SelectionIllustration.tsx`
- `lib/seeker/identity.ts`
- `app/vastalliance/page.tsx`
- `app/admin/settings/page.tsx`, `app/admin/settings/AdminSettingsForm.tsx`, `app/admin/settings/AdminSettings.module.css`
- `app/testasadmin/page.tsx`
- `app/testasseeker/page.tsx`, `app/testasseeker/TestSeekerWorkbench.tsx`
- `tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts`
- `VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md`

### Files Modified
- `.env.example` (documented `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, optional `GITHUB_PAT`, `GITHUB_REPO_BRANCH`)
- `types/profile.ts`, `types/notification.ts`
- `lib/db/types.ts`, `lib/db/in-memory-store.ts`, `lib/db/firestore-store.ts`, `lib/db/index.ts`
- `services/profile.service.ts`, `services/notification.service.ts`
- `app/api/admin/profiles/route.ts`, `app/api/admin/stats/route.ts`
- `app/page.tsx`, `components/profile/ProfileWorkflowContainer.tsx` (paused automated extraction UI)
- `components/admin/AdminDashboard.tsx` (completed `Seeker Biodata` tab, document navigation preview, `Edit VastAlliance`, test mode)

### Firestore Collections & Data Model
- `seeker_submissions/{submissionId}`: `submissionId` (Firebase doc ID), `uid`, `userDisplayName`, `userEmail`, `selection`, `seekerGender`, `candidateGender`, `lookingFor`, `candidateName`, `isTestSubmission`, `profileStatus` (`DRAFT` | `UPLOADING` | `PENDING_REVIEW` | `APPROVED` | `REJECTED`), `documentPaths` (with `uploadedAt`), `documentCount`, `githubRepository` (with `repoId`), `createdAt`, `updatedAt`, `reviewedAt`, `reviewedBy`, `reviewRemarks`, `profileId`.
- `app_config/vastalliance_config`: `brideSelectionImagePath`, `groomSelectionImagePath`, `brideSelectionImageUrl`, `groomSelectionImageUrl`, `displayName` (`"VastAlliance"`), `updatedAt`, `updatedBy`.
- `app_integrations/github_storage`: `githubLogin`, `githubUserId`, `repoName: "YVSApps_Data_VastAlliance"`, `repoId`, `isPrivate`, `defaultBranch`, `encryptedToken` (AES-256-GCM), `connectedByYvUserId`, `status`.
- `profiles/{profileId}`: Extended with `isTestProfile?: boolean` to enforce test-data isolation from `/api/feed` and real stats.

### Security & Authorization Decisions
- All GitHub tokens are encrypted with AES-256-GCM server-side and never returned in API responses or client code.
- `YVSApps_Data_VastAlliance` is verified as private and owned by the connected GitHub account prior to uploads.
- `GET /api/github-content` restricts `appData/config/*` to authenticated users and restricts all biodata documents strictly to `ADMIN`, rejecting path traversal.
- `POST /api/seeker/upload` enforces file count (1–7), 15 MB per-file, 50 MB total, MIME allowlist, magic bytes, and concurrent `UPLOADING` lock with `DELETE` rollback on partial failure.
- `reviewSubmission` enforces `profileStatus === "PENDING_REVIEW"` to prevent duplicate approvals/rejections.
- `isTestSubmission` is accepted solely from `ADMIN` users; test submissions suppress real notifications and test profiles are excluded from `/api/feed`.

---

## Part D — Verification

Executed after the final code edit:
- `npm test` (`vitest run`, `NODE_OPTIONS=--max-old-space-size=4096`): **12 test files passed, 103 tests passed** (`16.82s`), using `InMemory*Store` adapters and mocked GitHub `fetch`.
- `npm run typecheck` (`tsc --noEmit`): **Passed** (`0` errors).
- `npm run lint` (`next lint`): **Passed** (`0` errors; dynamic `<img>` preview warnings only).
- `npm run build` (`next build`): **Passed** (`33` routes compiled cleanly).

---

## Part E — Remaining Work

- **Environment & Deployment Configuration:** Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, `SESSION_SECRET`, `YETVAST_APP_ADMIN_USER_IDS`, and `FIREBASE_*` in Vercel/deployment environment variables, then connect the admin GitHub account and provision `YVSApps_Data_VastAlliance` from `/admin/settings`.
- **Deferred Features:**
  - Automated deletion of `appData/test/` files inside GitHub during test cleanup (`DELETE /api/admin/seeker-submissions` currently cleans Firestore test records).
  - Re-enabling automated PDF/OCR extraction (`DOCUMENT_EXTRACTION_PAUSED = true` in `ProfileWorkflowContainer.tsx`).
  - Unlocking `VastAlliance Display Name` editing in `/admin/settings`.
