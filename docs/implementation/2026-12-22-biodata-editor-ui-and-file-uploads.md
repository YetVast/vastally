# VMV — Biodata Editor UI Improvements and Candidate Document Uploads

**Date:** 2026-12-22  
**Repository:** `vastally` (Yet Vast Solutions — VMV / VastMatchesVerse)  
**Status:** Implemented & Locally Verified (Production GitHub & Firestore verification pending)

---

## Part A — Original Implementation Prompt

The complete verbatim original prompt supplied for this task:

```markdown
# VMV — IMPROVE BIODATA EDITOR UI AND IMPLEMENT CANDIDATE DOCUMENT UPLOADS

Inspect the existing Edit Bio-Data page and implement the following changes without breaking existing biodata editing, Seeker registration, UnitAdmin authorization or GitHub storage integration.

Use the supplied screenshot as the visual reference.

## 1. Fix form alignment and layout

The current Edit Bio-Data form has inconsistent alignment, overlapping input widths and uneven spacing.

Correct the layout throughout the editor.

Requirements:

- Align all section headings, labels, inputs and action buttons consistently.
- Use consistent horizontal and vertical spacing.
- Ensure input fields fit within their parent containers.
- Prevent input fields from overflowing their cards.
- Align drag handles, labels and input controls.
- Keep related fields visually grouped.
- Maintain consistent section dividers.
- Make the form responsive on desktop, tablet and mobile.
- Preserve existing VMV typography, purple theme, borders and design tokens.
- Use CSS Modules only. No Tailwind CSS.

Do not redesign the entire editor. Improve its existing layout.

## 2. Replace Add Detail button with Upload Photos/Bio-Data

In the Candidate Details section heading, replace the existing `Add Detail` button with:

**Upload Photos / Bio-Data**

The button must open a file-selection interface.

Keep the existing Add Detail functionality at the bottom of the Candidate Details section so users can continue adding custom biodata fields.

## 3. Profile Type dropdown

The Profile Type field must be a dropdown with exactly two options:

- Bride
- Groom

Requirements:

- Default to the profile type selected during initial profile creation.
- Load the saved profile type when editing an existing profile.
- Allow authorized users to change the profile type.
- Persist changes correctly.
- Validate the selected value on the server.

Remove the existing free-text Profile Type input.

## 4. Remove Gender field

Remove the Gender field from the biodata editor UI.

Profile Type already determines whether the profile is for a Bride or Groom.

Do not introduce a second conflicting input.

Inspect the existing biodata schema before removing or changing persisted fields. Preserve backward compatibility with existing records and avoid destructive migrations.

## 5. Dynamic Bride/Groom terminology

Replace generic UI references to `Candidate` with the appropriate profile terminology based on the saved Profile Type.

When Profile Type is `Bride`:

- Candidate Details → Bride Details
- Candidate Name → Bride Name
- Candidate profile → Bride profile
- Candidate photos → Bride photos
- Candidate biodata → Bride bio-data
- Upload Photos / Bio-Data remains unchanged.

When Profile Type is `Groom`:

- Candidate Details → Groom Details
- Candidate Name → Groom Name
- Candidate profile → Groom profile
- Candidate photos → Groom photos
- Candidate biodata → Groom bio-data
- Upload Photos / Bio-Data remains unchanged.

Apply this consistently across:

- Edit Bio-Data page.
- Profile creation workflow.
- Preview interface.
- Validation messages.
- Upload section.
- Relevant profile headings and labels.

Use the actual persisted Profile Type as the source of truth.

Do not globally rename internal Candidate entities, database collections, APIs or TypeScript types. This is a presentation-level terminology change.

## 6. File upload functionality

Implement uploads for the Bride/Groom profile.

The upload button must accept:

- Images: JPG, JPEG, PNG, WEBP.
- Documents: PDF.

Maximum upload limit: **7 files per Seeker registration.**

Validate:

- File extension.
- MIME type.
- File signature/magic bytes.
- Individual file size.
- Total upload size.
- Maximum file count.

Reuse the existing VMV upload validation limits where applicable, including the established 15 MB per-file and 50 MB total limits.

Reject unsupported formats and oversized files with clear error messages.

Prevent duplicate uploads where appropriate.

## 7. GitHub central repository storage

All uploaded images and PDFs must be stored in the Seeker's assigned GitHub folder in the existing central repository.

Inspect the existing GitHub storage integration before implementation.

Reuse the existing central repository configuration, PAT-based authentication, repository authorization and storage services.

Do not introduce GitHub Apps or a new authentication mechanism.

### Storage ownership

Each uploaded file must be associated with:

- Seeker registration ID (`seekerId`).
- VMV unit ID.
- Candidate profile ID.
- Upload timestamp.
- File index.
- Original filename.
- MIME type.
- File size.
- GitHub repository path.
- GitHub file SHA or equivalent identifier.

Do not confuse:

- `seekerId`: VMV Seeker registration.
- Candidate profile ID: Candidate biodata record.
- `yvUserId`: Yet Vast Auth identity.

Use the correct Seeker registration ID to determine the storage folder.

For UnitAdmin-created profiles, resolve the associated Seeker registration using the existing assigned-email and registration-linking model. Do not use the UnitAdmin's identity as the Seeker ID.

If the associated Seeker registration is still pending, use its stable pending registration ID and preserve that association through subsequent identity linking. Do not silently change storage ownership.

### Suggested folder structure

Use the existing central repository's established folder conventions. If no suitable convention exists, implement a structure similar to:

`/<unitSlug>/seekers/<seekerId>/biodata/<timestamp>/`

Example filenames:

`01_2026Dec22153045_bride-photo.jpg`

`02_2026Dec22153110_bride-biodata.pdf`

Requirements:

- Include the Seeker ID in the folder path.
- Include the upload timestamp.
- Include a sequential file index.
- Preserve the original filename in metadata.
- Prevent filename collisions.
- Keep all files associated with the correct Seeker.
- Do not expose GitHub PATs or private repository credentials to the browser.

Maintain an appropriate file index or manifest so VMV can retrieve the uploaded files and their metadata reliably.

Use the existing GitHub storage service's upload, list, download and delete capabilities where available.

Do not create an unrelated storage implementation.

## 8. Uploaded Files dropdown

After uploading at least one file, display an **Uploaded Files** dropdown section.

The dropdown must be collapsed by default.

When collapsed:

- Display only the Uploaded Files heading and file count.
- Do not display individual files.
- Do not load or render large file previews.

When expanded:

- Display all uploaded files in a clean list.
- Show filename.
- Show file type.
- Show file size.
- Show upload timestamp.
- Show file index.
- Provide an appropriate file-type icon or thumbnail.

Example:

**Uploaded Files (3)**

- 01 — Bride Photo.jpg
- 02 — Biodata.pdf
- 03 — Additional Photo.png

The list must be populated from actual persisted GitHub storage metadata, not temporary browser state.

Preserve the collapsed/expanded behavior during ordinary UI updates.

## 9. File preview

When a user clicks an uploaded file, display its preview.

### Image preview

- Display the selected image in a larger preview area or modal.
- Maintain the image's aspect ratio.
- Allow closing the preview.
- Avoid distorting the image.

### PDF preview

- Display the selected PDF using an appropriate embedded PDF viewer or browser-supported PDF preview.
- Allow users to inspect multiple pages.
- Provide a clear close action.
- Do not force unnecessary downloads merely to preview a PDF.

Preview access must be authorized server-side.

Use secure, appropriately scoped file retrieval. Do not expose GitHub PATs or unrestricted private repository credentials.

## 10. Delete uploaded files

Every uploaded file must have a delete action.

When clicked:

1. Ask for confirmation.
2. Verify the authenticated user's permission to delete the file.
3. Verify the file belongs to the current Seeker registration and unit.
4. Delete the corresponding GitHub repository file using the existing storage service.
5. Update the persisted file index/manifest.
6. Refresh the Uploaded Files list.
7. Update the available upload count.

Deleting one file must not affect other uploaded files.

Handle GitHub API failures explicitly. Do not remove the file from the UI permanently if the repository deletion fails.

Support deleting files individually.

## 11. Upload count and file index management

Maximum: 7 files per Seeker registration.

The UI must display the current upload count.

Example:

`Uploaded Files: 3 / 7`

After deletion, the available upload capacity must increase.

File indexes must remain unique.

Avoid overwriting existing files or accidentally reusing an index that still belongs to another file.

Do not rely exclusively on client-side count validation. Enforce the seven-file limit server-side under concurrent upload conditions.

## 12. Backend and security requirements

Implement or extend the existing upload APIs.

Every operation must validate:

- Yet Vast Auth session.
- VMV application role.
- Active unit context.
- Seeker registration ownership or authorized UnitAdmin access.
- Candidate profile ownership.
- File association.
- Repository permissions.

Prevent:

- Cross-unit uploads.
- Cross-Seeker file access.
- Unauthorized file deletion.
- Arbitrary repository path injection.
- Client-supplied Seeker ID spoofing.
- Client-supplied GitHub repository ownership.
- Concurrent uploads exceeding the seven-file limit.

Keep GitHub credentials server-side.

Do not introduce a separate Firebase collection unnecessarily. Reuse the existing VMV storage metadata architecture where appropriate.

## 13. Preserve existing functionality

Do not break:

- Existing Candidate biodata fields.
- Custom biodata details.
- Employment details.
- Education details.
- Family details.
- Preview functionality.
- JSON inspection.
- Drag-and-drop ordering.
- Existing edit and save behavior.
- Profile ID generation.
- Seeker registration.
- UnitAdmin-created profiles.
- UnitAdmin permissions.
- GitHub central repository integration.
- Existing PDF/image processing and OCR workflows.

Do not create duplicate storage records or competing upload implementations.

## 14. Tests

Add tests covering:

- Correct field alignment and responsive layout.
- Bride/Groom dropdown behavior.
- Removal of Gender field.
- Dynamic Bride/Groom terminology.
- Image uploads.
- PDF uploads.
- Unsupported file rejection.
- Seven-file maximum.
- Per-file and aggregate size limits.
- Correct Seeker folder assignment.
- Correct timestamp and file index.
- Uploaded Files dropdown collapsed by default.
- File listing after reopening the editor.
- Image preview.
- PDF preview.
- Individual file deletion.
- Upload capacity after deletion.
- Unauthorized file access rejection.
- Cross-unit file access rejection.
- Concurrent upload protection.
- GitHub API failure handling.
- Existing biodata editor regression tests.

Run typecheck, tests, lint and production build.

## 15. Final implementation report

Provide:

1. Files modified and created.
2. Form layout changes.
3. Bride/Groom dropdown implementation.
4. Gender field removal.
5. Dynamic terminology implementation.
6. GitHub storage architecture reused.
7. Exact repository folder structure.
8. File metadata/index implementation.
9. Upload and delete APIs.
10. Preview implementation.
11. Security and authorization checks.
12. Tests and exact results.
13. Any GitHub permissions or deployment requirements.
14. Remaining limitations.

Clearly distinguish locally tested behavior from production-verified GitHub uploads.

---

**Non-negotiable:** All files must be stored in the existing central GitHub repository under the correct Seeker registration folder. The browser must never receive GitHub credentials. Maximum seven files per Seeker registration. Existing Candidate biodata and VMV authentication architecture must remain intact.
```

### Clarifications / Notes During Execution
- **Missing visual attachment:** The request references a supplied screenshot, but no image attachment was present in the conversation message. Layout and alignment corrections were derived directly by auditing `components/document/DocumentProcessing.module.css`, `components/document/BiodataReviewEditor.tsx`, and `components/biodata/EditSeekerBiodataClient.tsx` against the enumerated requirements.
- **Defined scope & acceptance criteria:**
  1. CSS Modules layout, alignment, container overflow prevention, responsiveness (desktop/tablet/mobile), and VMV purple theme preservation (no Tailwind CSS).
  2. Replace top Candidate Details `Add Detail` button with `Upload Photos / Bio-Data` on Edit Bio-Data while preserving bottom `Add Detail` (and preserving standalone document-extraction editor regression compatibility).
  3. Profile Type `<select>` with strictly `Bride` / `Groom` options, server-validated and persisted; free-text `Profile Type` input removed.
  4. `Gender` field hidden/removed from biodata editor UI and preview when Profile Type is known, without destructive schema migrations.
  5. Presentation-level dynamic `Bride` / `Groom` terminology across Edit Bio-Data, profile views, previews, validation messages, onboarding, and upload UI; internal entities, DB collections, APIs, and TS types unchanged.
  6. JPG, JPEG, PNG, WEBP, PDF uploads (max 7 files per Seeker registration, 15 MB per file, 50 MB total, magic bytes, extension/MIME matching, duplicate SHA-256 rejection).
  7. Central Yet Vast-Owned PAT GitHub storage reused (`POST /api/services/github/storage`), no GitHub Apps/new auth, no credentials exposed to browser, no new Firebase collection.
  8. Uploaded Files dropdown collapsed by default, populated from persisted GitHub manifest metadata, with aspect-ratio-preserving image preview, inline multi-page PDF preview, and confirmed individual delete with GitHub-first failure handling.
  9. Atomic concurrency enforcement of the 7-file limit and strictly monotonic unique file indexes.

---

## Part B — Initial Repository Findings

### Existing Implementation Discovered
- **Edit Bio-Data Routes & UI:**
  - `app/editBioData/[seekerUniqueId]/page.tsx` and `app/[unitSlug]/editBioData/[seekerUniqueId]/page.tsx` delegate to `renderUnitEditBioDataPage` in `lib/vmv/unit-pages.tsx`.
  - `components/biodata/EditSeekerBiodataClient.tsx` used inline styles (`style={{ ... }}`) and rendered `BiodataReviewEditor` with `submitLabel="Save Bio-Data"`.
  - `components/document/BiodataReviewEditor.tsx` handled 5 unnumbered sections (`Candidate Details`, `Employment Details`, `Education Details`, `Family Details`, `Contact Details`), drag-and-drop sorting via `@dnd-kit`, `BiodataPreview`, and JSON inspection.
  - `components/document/BiodataProfileView.tsx` and `components/document/BiodataPreview.tsx` hardcoded `Candidate Bio-Data` / `Candidate Details`.
- **Schema & Services:**
  - `vmv_seekers` (`types/vmv-seeker.ts`, `lib/db/firestore-vmv-seeker-store.ts`, `lib/db/in-memory-vmv-seeker-store.ts`) stores VMV Seeker registrations (`pending_<emailHash12>_<unitId>_<YYYYmmmDDHHmmss>` promoted atomically to `<yvUserId>_<unitId>_<YYYYmmmDDHHmmss>` with `previousPendingSeekerId` preserved on verified-email identity linking).
  - `seekers` (`types/seeker.ts`, `lib/db/firestore-seeker-store.ts`, `lib/db/in-memory-seeker-store.ts`, `lib/db/local-file-db.ts`) stores Candidate biodata profiles (`seekerUniqueId`).
  - `buildInitialSeekerBiodata` in `lib/seeker/profile.ts` seeded free-text `Profile Type`, `Gender`, `Date of Birth`, and `Birth Time` rows inside `biodata.candidateDetails`, and hardcoded `candidateNameLabel: "Candidate Name"`.
  - `seekerService.updateSeekerBiodata` did not accept or persist `profileType` changes.
- **GitHub Central Storage Architecture:**
  - `lib/github/yetvast-central-storage-client.ts` authenticates server-to-server using `YETVAST_AUTH_CLIENT_SECRET` against `POST /api/applications/discover`, `POST /api/services/github/status`, and `POST /api/services/github/storage` (`storage_mode: "yetvast_owned"`).
  - `lib/github/github-storage.ts` establishes folder conventions:
    - Registered VMV units: `appData/units/${unitId}/seekers/${seekerId}/`
    - Legacy default unit (`vastalliance`): `appData/seekers/${seekerId}/`
  - Existing `handleSeekerUploadPost` enforced `MAX_SEEKER_FILES = 7`, `15 MB` per-file, and `50 MB` total limits for the onboarding flow (`seekerSubmissions`).
- **Existing Layout & Theme Bugs Identified:**
  1. `.input` and `.textarea` in `components/document/DocumentProcessing.module.css` lacked `box-sizing: border-box`, causing inputs (`width: 100%` + padding + border) to overflow their parent cards and overlap neighboring columns.
  2. `.fieldPairGrid` (`minmax(150px, 1fr) minmax(200px, 2fr)`) and `.formGrid` (`minmax(280px, 1fr)`) lacked `min-width: 0` on children and overflowed on narrow containers/tablets/mobile.
  3. `.sectionTitle` and `.toolbarActions` lacked `flex-wrap: wrap`.
  4. Stale Google-blue tints (`rgba(66, 133, 244, ...)` and `#1a73e8`) remained inside `DocumentProcessing.module.css` instead of VMV purple design tokens (`--primary`, `--secondary`, `--brand-border`).
  5. `contactValueWithActions` had inline flex width styling risking overflow inside sortable rows.
  6. `lib/api/unit-handlers.ts` `handleGitHubContentGet` only checked `isPathWithinSeekerFolder(filePath, resolved.ctx.userId, unit)` rather than the Seeker registration ID (`seekerId` / `previousPendingSeekerId`).

### Recorded Architectural Decisions & Invariants
- Preserve `seekers` and `vmv_seekers` separation; never introduce a new Firestore collection.
- Keep `YETVAST_AUTH_CLIENT_SECRET` strictly server-side; never expose PATs, owner names, or GitHub URLs to the browser.
- Avoid Firestore multi-field composite indexes where single-field queries + in-memory filtering satisfy correctness (consistent with commit `3dde036`).
- Maintain backward compatibility with existing `BiodataReviewEditor` document-extraction regression tests (`tests/biodata-review-ui.test.ts`).

---

## Part C — Implementation Report

### Files Created
- `lib/seeker/terminology.ts` — Centralized presentation-level Bride/Groom terminology resolver (`getProfileTerminology`, `normalizeProfileTypeValue`, `inferProfileTypeFromBiodata`, `inferProfileTypeFromDetails`, `isProfileTypeEntry`, `isGenderEntry`).
- `lib/seeker/file-validation.ts` — Shared client/server validation (`.jpg`, `.jpeg`, `.png`, `.webp`, `.pdf`; MIME + extension consistency; magic bytes including 8-byte PNG, JPEG `FF D8 FF`, WEBP `RIFF...WEBP`, PDF `%PDF`; 15 MB per file; 50 MB total; max 7 files; sanitized filenames; collision-safe `<NN>_<YYYYmmmDDHHmmss>_<slug>.<ext>` builder).
- `services/seeker-file.service.ts` — Server-side orchestration service for Seeker file storage resolution, listing (with GitHub manifest read + fallback), validated atomic uploads with rollback, authorized preview streaming, and GitHub-first individual deletion.
- `app/api/seekers/[seekerUniqueId]/files/route.ts` — Legacy/default-unit `GET` & `POST` file endpoints.
- `app/api/seekers/[seekerUniqueId]/files/[fileId]/route.ts` — Legacy/default-unit `GET` (preview) & `DELETE` file endpoints.
- `app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/route.ts` — Unit-scoped `GET` & `POST` file endpoints.
- `app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/[fileId]/route.ts` — Unit-scoped `GET` (preview) & `DELETE` file endpoints.
- `components/biodata/EditSeekerBiodata.module.css` — Pure CSS Module for Edit Bio-Data wrapper, context bar, status banners, and upload feedback.
- `components/biodata/UploadedFilesSection.module.css` — Pure CSS Module for collapsible Uploaded Files dropdown, file list rows, inline delete confirmation panel, and responsive Image/PDF preview modals.
- `components/biodata/UploadedFilesSection.tsx` — Collapsible-by-default dropdown (`Uploaded Files (N)` + `Uploaded Files: N / 7`), lazy thumbnails/file icons only when expanded, aspect-ratio-preserving Image modal (`object-fit: contain`), inline multi-page PDF `<iframe>` modal with Escape/Close actions, and confirmed individual delete preserving list state on failure.
- `tests/biodata-editor-and-file-uploads.test.tsx` — 6 comprehensive tests covering CSS layout rules, Profile Type dropdown, Gender removal, dynamic terminology, file upload/manifest/preview/delete/index monotonicity, validation/size/duplicate rejection, concurrency race protection, cross-unit/auth checks, and GitHub failure rollback/preservation.
- `docs/implementation/2026-12-22-biodata-editor-ui-and-file-uploads.md` — This implementation record.

### Files Modified
- `types/seeker.ts` — Added `SeekerUploadedFile`, `SeekerUploadedFileDto`, `PendingUploadReservation`; added optional `storageSeekerId`, `uploadedFiles`, `nextUploadedFileIndex`, `pendingUploadReservations` on `SeekerRecord`; added optional `profileType` on `UpdateSeekerBiodataInput`.
- `lib/db/seeker-types.ts` — Added optional atomic file reservation/finalization/release/removal, `pinStorageSeekerIdAtomic`, and `listSeekersByStorageSeekerId` methods on `ISeekerStore`.
- `lib/db/in-memory-seeker-store.ts` — Implemented all atomic reservation/finalization/release/removal methods under `runSerialized` mutex.
- `lib/db/firestore-seeker-store.ts` — Implemented all atomic reservation/finalization/release/removal methods inside `db.runTransaction` using single-field `where("storageSeekerId", "==", ...)` (zero composite index required).
- `lib/db/local-file-db.ts` — Delegated new `ISeekerStore` methods on `LocalFileSeekerStore` to `InMemorySeekerStore`.
- `lib/github/github-storage.ts` — Added `getSeekerBiodataFolderPath`, `getSeekerBiodataManifestPath`, `SeekerBiodataManifest`, `uploadSeekerProfileFilesToGitHub` (reusing `upload_batch` via `invokeCentralStorageOperation` with robust SHA extraction and `get_file_sha` fallback), `readSeekerBiodataManifestFromGitHub`, `writeSeekerBiodataManifestToGitHub`, and `rollbackUploadedSeekerFilesFromGitHub`.
- `lib/seeker/profile.ts` — Updated `buildInitialSeekerBiodata` to set `candidateNameLabel` / provenance `sourceLabel` dynamically (`Bride Name` / `Groom Name`) and omit redundant `Gender` row on newly created records while preserving `candidateGender` on `SeekerRecord`.
- `lib/document-processing/validation/biodataValidator.ts` — Added optional `profileType` option for dynamic Bride/Groom validation and warning messages.
- `services/seeker.service.ts` — Extended `updateSeekerBiodata` to validate optional `profileType` (`BRIDE` | `GROOM` only), sync `candidateIdentity`, `candidateGender`, `candidateNameLabel`, `Profile Type` row, and any legacy `Gender` row non-destructively, and preserve `unitId`, `unitSlug`, `storageSeekerId`, `uploadedFiles`, `nextUploadedFileIndex`, and `pendingUploadReservations`.
- `lib/api/unit-handlers.ts` — Passed `profileType` through `handleSeekerByIdPut`; added `handleSeekerFilesGet`, `handleSeekerFilesPost`, `handleSeekerFileByIdGet`, `handleSeekerFileByIdDelete`; updated `handleGitHubContentGet` to check `resolved.seeker.seekerId` and `resolved.seeker.previousPendingSeekerId`.
- `components/document/DocumentProcessing.module.css` — Fixed `box-sizing: border-box`, added `min-width: 0` across flex/grid cells, added `.identityFieldsGrid`, `.select`, `.uploadTriggerButton`, `.editorForm`, aligned `.dragHandleButton` (`40px × 40px`), replaced stale Google-blue tints with VMV purple design tokens, and added tablet (`900px`) and mobile (`640px`) responsive breakpoints.
- `components/document/BiodataReviewEditor.tsx` — Added `profileType`, `showProfileTypeDropdown`, `hideGenderField`, `onProfileTypeChange`, `onUploadClick`, `uploadDisabled`, `uploadDisabledReason`, and `headerUploadSlot` props; rendered Bride/Groom `<select>` dropdown with exactly 2 options; filtered free-text `Profile Type` and `Gender` rows from editable sortable list; replaced header button with `Upload Photos / Bio-Data` when `onUploadClick` is supplied while keeping bottom `Add Detail` intact; applied dynamic Bride/Groom terminology everywhere.
- `components/document/BiodataPreview.tsx` — Inferred/accepted `profileType` and propagated dynamic terminology to subtitle and `BiodataProfileView`.
- `components/document/BiodataProfileView.tsx` — Applied dynamic Bride/Groom section headings/subtitles/aria labels and hid redundant `Gender` row when `profileType` is known.
- `components/biodata/EditSeekerBiodataClient.tsx` — Replaced inline styles with `EditSeekerBiodata.module.css`, hydrated persisted file metadata from `GET /files`, wired multi-file picker & pre-validation, rendered `UploadedFilesSection` (collapsed by default), persisted Profile Type changes via `PUT`, and applied dynamic Bride/Groom copy.
- `components/feed/PublicFeedClient.tsx` — Inferred `profileType` from public profile details so the modal displays `Verified Bride Profile` / `Bride Details` or `Verified Groom Profile` / `Groom Details`.
- `components/seeker/SeekerOnboarding.tsx` — Updated presentation copy and validation messages to use dynamic Bride/Groom terminology instead of generic `Candidate` wording.
- `lib/vmv/unit-pages.tsx` — Updated Unit Home seeker-owned profile headings and empty hints to use dynamic Bride/Groom terminology.
- `tests/add-profile-and-edit-biodata.test.ts` — Updated `EditSeekerBiodataClient` test assertions for Groom terminology, `Upload Photos / Bio-Data`, `profile-type-select`, and hidden `Gender` row.
- `tests/seeker-routes-and-ui.test.ts` — Updated `SeekerOnboarding` assertions to match updated Bride/Groom presentation copy (`Bride Profile (Bio-Data Subject)` / `Groom Profile (Bio-Data Subject)`).

### Files Removed
- None.

### Architecture, Data Model & Storage Layout
- **No new Firestore collection created.** File metadata (`uploadedFiles`), immutable folder ownership (`storageSeekerId`), monotonic index counter (`nextUploadedFileIndex`), and temporary concurrency reservations (`pendingUploadReservations`, 5-minute TTL) live directly on the existing `seekers/{seekerUniqueId}` document.
- **Exact GitHub Central Repository Folder Structure** (reusing existing `lib/github/github-storage.ts` conventions):
  - Registered VMV units:
    - Files: `appData/units/<unitId>/seekers/<seekerId>/biodata/<YYYYmmmDDHHmmss>/<NN>_<YYYYmmmDDHHmmss>_<slug>.<ext>`
    - Manifest: `appData/units/<unitId>/seekers/<seekerId>/biodata/manifest.json`
  - Legacy default unit (`vastalliance`):
    - Files: `appData/seekers/<seekerId>/biodata/<YYYYmmmDDHHmmss>/<NN>_<YYYYmmmDDHHmmss>_<slug>.<ext>`
    - Manifest: `appData/seekers/<seekerId>/biodata/manifest.json`
  - Example filenames: `01_2026Dec22153045_bride-photo.jpg`, `02_2026Dec22153110_bride-biodata.pdf`.
- **Storage Ownership Resolution (`resolveStorageSeekerId`):**
  1. If `candidate.storageSeekerId` is already pinned on the Candidate record, reuse it immutably (never changes after pending → canonical identity linking).
  2. Otherwise look up `vmv_seekers` by `candidate.ownerUserId` or normalized `candidate.ownerEmail` in `unit.unitId`, preferring `previousPendingSeekerId` when already promoted.
  3. If a UnitAdmin created a Candidate profile via `/addprofile` before creating a `vmv_seekers` row for that assigned email, derive a deterministic pending ID via `generatePendingSeekerId(ownerEmail, unitId, createdAt)` and pin it on `storageSeekerId` — never using the UnitAdmin's `yvUserId`.
- **Metadata Stored per File (in both GitHub `manifest.json` and `SeekerRecord.uploadedFiles`):**
  `fileId`, `seekerId`, `unitId`, `candidateProfileId`, `fileIndex`, `originalFileName`, `storedFileName`, `githubPath`, `githubSha`, `mimeType`, `fileSize`, `contentSha256`, `uploadedAt`, `uploadTimestamp`, `uploadedByYvUserId`.

### API Endpoint Changes
- `PUT /api/seekers/[seekerUniqueId]` & `PUT /api/units/[unitSlug]/seekers/[seekerUniqueId]`: Now accept optional `profileType` (`"BRIDE" | "GROOM"`), validate strictly server-side (400 on invalid), sync derived fields & legacy `Gender` entry, and preserve storage metadata.
- `GET /api/seekers/[seekerUniqueId]/files` & `GET /api/units/[unitSlug]/seekers/[seekerUniqueId]/files`: Returns persisted file DTOs (reading GitHub `manifest.json` when central storage is configured, with graceful fallback to persisted Firestore metadata), `uploadCount`, `maxFiles: 7`, `remainingSlots`, `totalBytes`, `maxTotalBytes`, `storageSeekerId`, and `source`.
- `POST /api/seekers/[seekerUniqueId]/files` & `POST /api/units/[unitSlug]/seekers/[seekerUniqueId]/files`: Validates auth, unit, ownership, extension, MIME, magic bytes, 0-byte, 15 MB per-file, 50 MB total, duplicate SHA-256, and atomic 7-file concurrency reservation; uploads via central Yet Vast-Owned GitHub storage; writes `manifest.json`; rolls back and releases reservation on failure. Ignores any client-supplied `seekerId`, `unitId`, `repo`, `owner`, or `githubPath`.
- `GET /api/seekers/[seekerUniqueId]/files/[fileId]` & `GET /api/units/[unitSlug]/seekers/[seekerUniqueId]/files/[fileId]`: Authorized inline preview proxy streaming bytes server-side from central GitHub storage with `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'`, and `Cache-Control: private, no-cache, no-store, must-revalidate`.
- `DELETE /api/seekers/[seekerUniqueId]/files/[fileId]` & `DELETE /api/units/[unitSlug]/seekers/[seekerUniqueId]/files/[fileId]`: Authorized individual file deletion. Deletes from GitHub **first** (preserving metadata and returning explicit error on GitHub failure), then atomically removes metadata without decrementing `nextUploadedFileIndex`, and updates `manifest.json`.

### Security & Authorization Boundaries
- Every route runs `resolveUnitSeekerApi(unitSlug)` verifying Yet Vast Auth session, active unit status, role precedence (`VMV_ADMIN` / assigned `UNIT_ADMIN`), and Seeker unit-context cookie bound to `vmv_seekers`.
- `seekerFileService` enforces defense-in-depth `assertAuthorizedCandidateAccess`: blocks unauthenticated (`401`), unrelated Seekers (`403`), unassigned `UNIT_ADMIN` (`403`), and cross-unit `candidateProfileId` (`404`).
- File read/delete verifies `unitId`, `candidateProfileId`, `seekerId`, `isPathWithinUnitBoundary`, and `isPathWithinSeekerFolder`.
- `FormData` fields like `seekerId`, `unitId`, `repo`, `owner`, `folderPath`, or `githubPath` are never read from the client.
- Client DTOs omit `githubPath`, `githubSha`, owner names, repository URLs, and credentials.

---

## Part D — Verification

All checks were executed locally on Windows using `npm.cmd` / `npx.cmd`.

### 1. Full Run (`typecheck`, `test`, `lint`, `build`)
- First run caught `vmvStore.createUnit` (should be `createUnitAtomic`) and missing `activeUnitId`/`unitSlug` in the new test file's mock `adminCtx`, plus `tests/seeker-routes-and-ui.test.ts:492` asserting old `Candidate Identity:` copy in `SeekerOnboarding`.
- Second full run (`typecheck`, `test`, `lint`, `build`):
  - **Vitest (`npm.cmd test`):** `Test Files  26 passed (26)`, `Tests  179 passed (179)`, `Duration  18.21s`, `TEST_EXIT=0`.
  - **ESLint (`npm.cmd run lint`):** `LINT_EXIT=0` (0 errors; pre-existing `@next/next/no-img-element` warnings on `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`, and 2 new warnings on `UploadedFilesSection.tsx` for authorized proxy `<img>` elements).
  - **Production Build (`npm.cmd run build`):** `BUILD_EXIT=0` (Next.js 15.1.11 compiled all routes including the 4 new `/files` and `/files/[fileId]` API route handlers).
  - **TypeScript (`npm.cmd run typecheck`):** Reported 1 remaining mock-type error in `tests/biodata-editor-and-file-uploads.test.tsx(854,9)` (`SessionValidityInfo` missing `issuedAt`, `expiresAt`, `revoked`).

### 2. Final Re-run After Fixing Mock `adminCtx` in `tests/biodata-editor-and-file-uploads.test.tsx`
- **TypeScript (`npm.cmd run typecheck`):** `TYPECHECK_EXIT=0` (0 errors).
- **Targeted Vitest (`npx.cmd vitest run tests/biodata-editor-and-file-uploads.test.tsx`):** `Test Files  1 passed (1)`, `Tests  6 passed (6)`, `Duration  4.61s`, `TEST_EXIT=0`.

### Locally Tested vs. Production-Verified Distinction
- **Locally Tested (Mocked Central Storage & In-Memory Stores):** All unit, UI SSR, CSS Module, validation, magic bytes, duplicate rejection, 7-file concurrency race, pending-to-canonical ID preservation, cross-unit/unauthorized rejection, preview headers, GitHub failure rollback/preservation, typecheck, lint, and production build.
- **Not Yet Production-Verified:** Live upload, manifest read, inline preview, and delete against `https://auth.yetvast.com` (`storage_mode: "yetvast_owned"`) and the private `YVSApps_Data_VastMatchesVerse` GitHub repository; live Firestore transactional concurrency verification on `VMV_FIREBASE_*`.

---

## Part E — Remaining Work

### Deferred / Known Limitations
- **Visual screenshot verification:** Because no screenshot was attached to the prompt, confirm live visual rendering in a desktop, tablet, and mobile browser viewport (especially light and dark mode via `prefers-color-scheme`) and tune spacing/wrapping if needed.
- **Manifest write failure after delete:** During `deleteFile`, if GitHub deletes the binary blob and Firestore removes the entry successfully, a subsequent failure updating `manifest.json` is swallowed so the UI does not falsely report the deletion failed; the next upload/delete reconciles `manifest.json`.
- **UnitAdmin-created profile before `vmv_seekers` record exists:** If a UnitAdmin creates a Candidate profile in `/addprofile` for an email that does not yet have a `vmv_seekers` registration, `resolveStorageSeekerId` pins a deterministic `pending_<emailHash12>_<unitId>_<candidateCreatedAt>` folder ID. When a `vmv_seekers` registration is later created with a different timestamp and linked, `candidate.storageSeekerId` remains pinned to that original folder ID (preventing silent ownership drift), though the two IDs differ until unified at creation time.
- **Firestore transaction note for newly added `storageSeekerId`:** No new composite index is required because `listSeekersByStorageSeekerId` and `reserveUploadSlotsAtomic` use single-field `where("storageSeekerId", "==", ...)` and filter `isDeleted` in memory.
- **ESLint image warnings:** `UploadedFilesSection.tsx` uses plain `<img>` elements (consistent with `AddProfileForm.tsx`, `AdminDashboard.tsx`, and `SeekerOnboarding.tsx`) for authorized private proxy URLs, emitting `@next/next/no-img-element` warnings (not errors).

### Staging / Production Deployment Requirements
- No new environment variables are required. Ensure existing server-only variables are configured in staging/production:
  - `YETVAST_AUTH_ORIGIN`
  - `YETVAST_AUTH_CLIENT_SECRET` (with `yetvast_owned` storage enabled for VMV in Yet Vast Auth Admin)
  - `NEXT_PUBLIC_APP_ORIGIN` (matching registered `primaryOrigin`)
  - `GITHUB_REPO_BRANCH` (optional, defaults to repository default branch / `main`)
  - `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, `VMV_FIREBASE_PRIVATE_KEY`
- Verify the central GitHub repository assignment for `YVSApps_Data_VastMatchesVerse` in Yet Vast Auth Admin has **Read**, **Create**, **Update**, and **Delete** capabilities enabled and remains **private**.
- Deploy `vastally` and perform an end-to-end smoke test:
  1. Upload JPG/PNG/WEBP/PDF on a real unit profile as both UnitAdmin and Seeker.
  2. Confirm objects and `manifest.json` appear under `appData/units/<unitId>/seekers/<seekerId>/biodata/...` in `YVSApps_Data_VastMatchesVerse`.
  3. Reopen `/editBioData/<seekerUniqueId>`, verify `Uploaded Files (N)` starts collapsed, expand, preview both image and multi-page PDF, and delete one file while confirming remaining files stay intact and capacity updates.
  4. Verify changing Profile Type (`Bride` ↔ `Groom`) persists across reload and updates terminology everywhere.
