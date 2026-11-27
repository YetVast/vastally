# VastAlliance – Complete Seeker Onboarding, GitHub Storage & Admin Configuration Audit

**Date:** 2026-11-27  
**Repository:** `YetVastSolutions/vastally`  
**Canonical Data Repository:** `YVSApps_Data_VastAlliance`

---

## 1. Architecture & Implementation Status

### Implemented and Verified (Automated Unit/Integration Tests, Typecheck, Lint, Build)
1. **Established YVS GitHub OAuth & Dedicated Repository Provisioning (`YVSApps_Data_VastAlliance`)**:
   - Modeled after `YaiStudio`'s server-only GitHub storage OAuth & repository provisioning architecture (`lib/github/github-storage-auth.ts`, `lib/github/credential-vault.ts`).
   - Enforces exact canonical repository name `YVSApps_Data_VastAlliance`.
   - Encrypts administrator GitHub OAuth tokens at rest using AES-256-GCM (`CREDENTIAL_ENCRYPTION_KEY` / `SESSION_SECRET`) and stores them in server-only `IGitHubConnectionStore` (`FirestoreGitHubConnectionStore` / `InMemoryGitHubConnectionStore`).
   - Supports admin-only OAuth routes (`GET /api/auth/github/connect`, `GET /api/auth/github/callback`) and repository provisioning routes (`GET / DELETE /api/github/connection`, `POST /api/github/repository/create`) that verify ownership, privacy (`private === true`), and accessibility, and handle expired/revoked tokens (`401`) and rate limits (`403`/`429`).
   - Optional server-side `GITHUB_PAT` fallback resolves owner dynamically via `GET /user` (never hardcodes usernames or tokens) and always targets `YVSApps_Data_VastAlliance`.
2. **Paused Automated Document Extraction**:
   - `ProfileWorkflowContainer.tsx` sets `DOCUMENT_EXTRACTION_PAUSED = true`, hiding the automated PDF/OCR extraction workflow while preserving `lib/document-processing/*` and `DocumentUploader.tsx` intact for future release.
3. **Seeker Onboarding & Firebase Submission Creation**:
   - Authenticated `MATCH_SEEKER` users without an existing profile enter `SeekerOnboarding` directly at `/` or `/vastalliance`.
   - Displays Looking for Bride / Looking for Groom visual cards configured from `appData/config/bride-selection-image.*` and `appData/config/groom-selection-image.*`.
   - Automatically derives and locks `seekerGender` and `candidateGender`:
     - Looking for Bride → Candidate: `FEMALE`, Seeker: `MALE`
     - Looking for Groom → Candidate: `MALE`, Seeker: `FEMALE`
   - Prompts **Enter Bride Name** / **Enter Groom Name**, validates non-empty (2–120 chars), and creates a `DRAFT` submission in `seeker_submissions` using native Firestore document ID generation (`db.collection("seeker_submissions").doc().id` in production) while preventing duplicate active submissions.
4. **Local Biodata Upload, Preview & Atomic GitHub Submission**:
   - Accepts up to 7 files (PDF, JPG, JPEG, PNG, WebP, GIF), max 15 MB per file and 50 MB total.
   - Validates extensions, MIME types, binary magic bytes, non-empty size, and counts on both client and server.
   - Keeps files local in browser memory with image and PDF previews (and proper `URL.revokeObjectURL` cleanup) and allows removing files before clicking **Submit Biodata**.
   - On submission: locks submission to `UPLOADING` (preventing concurrent double-submissions), verifies `YVSApps_Data_VastAlliance` privacy, uploads to `appData/{firebase_unique_id}/{firebase_unique_id}-{1..7}.{ext}` (or `appData/test/{id}/...` in test mode), persists `uploadedAt` and `repoId`, updates status to `PENDING_REVIEW`, and triggers admin notification.
   - On partial upload failure: performs best-effort `DELETE` rollback of uploaded GitHub files and reverts status to `DRAFT` so the submission stays recoverable.
5. **Admin Moderation Dashboard, Notifications & Public Feed**:
   - Extended existing `AdminDashboard.tsx` with **Seeker Biodata** tab (displaying Submission ID, Candidate Name, Seeker Account, Preference, Candidate Gender, Seeker Gender, Documents, Submission Date, Status, Review action).
   - Review modal supports Previous/Next navigation across uploaded PDFs and images served via authenticated proxy `GET /api/github-content`, reviewer remarks, Approve, and Reject.
   - Enforces single-moderation guard (`409 Conflict` if `profileStatus !== "PENDING_REVIEW"`) to prevent duplicate profiles.
   - Approval creates/updates `ProfileRecord` (`VERIFIED`), projects non-sensitive candidate fields to `/api/feed`, and sends `UserNotification` to the seeker. Rejection updates status, stores remarks, notifies seeker, and keeps profile out of `/api/feed`.
   - `AdminNotification` includes `preference`, `subjectName`, `submissionId`, and review deep-link.
6. **Admin Configuration (`/admin/settings`)**:
   - **Edit VastAlliance** button in `AdminDashboard` navigates to `/admin/settings` (admin-only).
   - Displays **Repository Connection** (`githubLogin`, `YVSApps_Data_VastAlliance`, privacy status, connection status, Connect/Provision/Verify/Disconnect actions).
   - Allows replacing Bride/Groom selection images with live preview saved under `appData/config/bride-selection-image.*` and `appData/config/groom-selection-image.*`.
   - Renders disabled `VastAlliance Display Name` (`VastAlliance`, "Editing coming later") and rejects modification attempts on the backend (`400`).
7. **Admin-Only Testing Routes (`/testasadmin`, `/testasseeker`)**:
   - Strictly restricted to `ADMIN` (403 for non-admins, redirect for unauthenticated).
   - Client requests from `MATCH_SEEKER` cannot forge `isTestSubmission: true`.
   - Test records never appear in `/api/feed`, real `getStats()`, or trigger real notifications, and are cleaned up via `DELETE /api/admin/seeker-submissions`.

### Implemented but Not Externally Verified
- Live end-to-end GitHub OAuth code exchange, repository creation on `github.com`, and live Cloud Firestore read/write round-trips were verified via `InMemory*Store` adapters and mocked `fetch` responses rather than live external credentials in this workspace.

### Requires Administrator Configuration in Deployment
- Configure GitHub OAuth App (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, callback `https://<domain>/api/auth/github/callback`) or optional `GITHUB_PAT`, `CREDENTIAL_ENCRYPTION_KEY`, `SESSION_SECRET`, `YETVAST_APP_ADMIN_USER_IDS`, and `FIREBASE_*` credentials in deployment environment variables, then connect the admin GitHub account and provision `YVSApps_Data_VastAlliance` in `/admin/settings`.

### Deferred to a Future Release
- Re-enabling automated PDF/OCR biodata extraction (`DOCUMENT_EXTRACTION_PAUSED = true` in `ProfileWorkflowContainer.tsx`).
- Enabling editing of `VastAlliance Display Name` in `/admin/settings`.
- Automatic deletion of GitHub `appData/test/` files during `DELETE /api/admin/seeker-submissions`.

---

## 2. Quality Gate Verification Results

Executed after the final code edit:
- `npm test` (`vitest run`, `NODE_OPTIONS=--max-old-space-size=4096`): **12 test files passed, 103 tests passed** (`16.82s`).
- `npm run typecheck` (`tsc --noEmit`): **Passed** (`0` errors).
- `npm run lint` (`next lint`): **Passed** (`0` errors; dynamic `<img>` preview warnings only).
- `npm run build` (`next build`): **Passed** (all 33 App Router routes compiled and traced cleanly).
