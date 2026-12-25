# VMV — Enhance Add Profile: Single Profile and Bulk Profile Ingestion

**Date:** 2026-12-25  
**Repository:** `vastally` (Vivaha Maha Vedika / Vast Matches Verse)  
**Branch:** `goodmain` (base commit `cf8f097`)  
**Status:** Implemented, Verified Locally (see Part D for exact results and pre-existing baseline note)

---

## Part A — Original Implementation Prompt

The following prompt is preserved verbatim as supplied:

````markdown
# VMV — ENHANCE ADD PROFILE: SINGLE PROFILE AND BULK PROFILE INGESTION

Implement a comprehensive enhancement to the existing **Add Profile** functionality in VMV (Vast Matches Verse).

This enhancement must support creating profiles through:
1. Pasting biodata text.
2. Uploading a single biodata file (Image/PDF/Document).
3. Manually entering biodata using the existing functionality.
4. Bulk importing multiple profiles through Excel, PDF, Word documents, or multiple biodata images.

The implementation must integrate with the existing profile creation, biodata extraction, parsing, database persistence, and `editBioData` workflows.

Do not create a separate profile management architecture.

---

## 1. FIRST: INSPECT THE EXISTING IMPLEMENTATION

Before modifying anything, inspect:

- Git status, current branch, latest commit and existing working-tree changes.
- Existing Add Profile UI and its entry points.
- Existing Bride/Groom selection workflow.
- `editBioData` component and its current props, data contracts and save behavior.
- Existing biodata TypeScript interfaces and validation schemas.
- Existing text extraction, OCR, PDF parsing and document parsing services.
- Existing file upload APIs and storage adapters.
- Existing profile database collections, repositories and persistence services.
- Existing profile ownership and unit association logic.
- Existing profile status flags and moderation transitions.
- Existing UnitAdmin dashboard table components and CSS Modules.
- Existing tests related to profile creation, editing and document extraction.

Reuse existing implementations wherever possible.

**Important:** The uploaded project documentation is an architectural reference, not a substitute for inspecting the current repository.

Preserve:
- Yet Vast Auth as the sole authentication provider.
- Existing VMV role authorization.
- Existing Seeker/Candidate identity distinction.
- Existing profile ownership and unit isolation.
- Existing Firestore/data-plane separation.
- Existing private document storage.
- CSS Modules and existing design tokens. No Tailwind CSS.
- Existing profile IDs and persisted records.

Do not modify VMV Admin, UnitAdmin unit management or Yet Vast Auth functionality unnecessarily.

---

# 2. REDESIGN THE ADD PROFILE ENTRY POINT

When the user clicks **Add Profile**, open a popup/modal displaying two primary options.

### Option A: Add Single Profile

Clicking this option should expand or navigate to three options:

1. Paste Text
2. Add by Image/PDF/Docs
3. Add Manually

### Option B: Add Multiple Profiles

Clicking this option should open the bulk profile upload interface.

Use a clean, consistent modal design that follows the existing VMV UI.

Do not unnecessarily navigate users through multiple pages when the workflow can be handled through modal states.

Maintain proper modal close, back navigation, loading and error states.

---

# 3. ADD SINGLE PROFILE

All three methods must eventually create a profile record using the existing profile persistence architecture and open the existing `editBioData` interface.

## 3.1 Paste Text

Workflow:

**Step 1:** Ask the user to select the biodata direction using the existing Bride/Groom selection workflow.

Preserve the existing direction conventions and labels.

**Step 2:** Display a large textarea where the user can paste biodata text.

Provide:
- Clear placeholder text.
- Paste-friendly layout.
- Textarea resizing.
- Cancel and Continue actions.

**Step 3:** Extract biodata details from the pasted text.

Use the existing biodata parsing and normalization pipeline.

Extract all supported fields from the existing biodata schema, including:

- Candidate name.
- Date of birth.
- Time of birth.
- Birthplace.
- Gender/profile type.
- Father details.
- Mother details.
- Family details.
- Education.
- Employment.
- Income.
- Religion/community details.
- Horoscope details.
- Contact details where supported.
- Other existing standard and custom biodata fields.

Do not create a new competing biodata schema.

Preserve additional information that cannot be mapped to predefined fields instead of silently discarding it.

**Step 4:** Create a database record.

Populate all successfully extracted fields using the existing profile creation service.

If the candidate name and date of birth cannot both be extracted, do not reject the entire profile.

Generate a temporary unique profile ID using the following pattern:

`<bride_or_groom>_YYYYMMMDDHHmmssP`

For example:

`bride_2026Dec25091645P`

For other cases where the existing naming convention requires a generic biodata identifier, use:

`biodata_2026Dec25091645P`

Use the actual current timestamp at creation, with seconds precision. Generate it server-side and ensure collisions cannot overwrite existing records.

The generated identifier is temporary and must not become the candidate's actual name.

**Step 5:** Open the existing `editBioData` interface.

Pass the newly created profile and all extracted information to the editor.

Populate every successfully extracted field.

Missing fields must remain editable and clearly identifiable.

The user must be able to complete the missing information, correct extraction errors and save the profile.

---

## 3.2 Add by Image/PDF/Docs

Workflow:

**Step 1:** Ask the user to select Bride/Groom using the existing selection workflow.

**Step 2:** Display a file upload area that accepts exactly ONE file.

Support:
- Biodata images.
- PDF.
- Supported Word document formats.

Use the existing supported file types and validation mechanisms. Inspect the current implementation before expanding supported formats.

Display the selected file name, type and preview where supported.

**Step 3:** Extract the document contents.

Reuse the existing extraction pipeline:

- Digital PDF text extraction.
- OCR for scanned PDFs.
- Image OCR.
- Document text extraction for supported Word files.
- Existing normalization and biodata parsing.

**Step 4:** Create the profile database record.

Populate all successfully extracted fields.

If candidate name and DOB cannot both be extracted, generate the temporary profile ID using the convention described in section 3.1.

Do not fail profile creation simply because the parser cannot identify those two mandatory candidate details.

**Step 5:** Open `editBioData` with all extracted details populated.

The user must review, correct and complete the information.

---

## 3.3 Add Manually

Retain the existing Add Manually functionality.

Do not unnecessarily redesign or remove existing manual profile creation behavior.

Ensure it remains accessible through the new Add Profile popup.

Existing validations, ownership handling, profile creation and editing behavior must continue working.

---

# 4. ADD MULTIPLE PROFILES — BULK IMPORT

This is a new major workflow.

When the user selects **Add Multiple Profiles**, open a dedicated bulk-import interface.

Unlike single-profile creation, do not require the user to select Bride/Groom before uploading. The extraction process should identify candidate profile types from the uploaded material wherever possible.

## 4.1 Supported upload formats

Provide a multiple-file upload area.

Support:

1. Excel files (`.xlsx`, `.xls`, where existing dependencies and parsing support permit).
2. PDF files.
3. Supported Word documents.
4. Multiple biodata images (JPEG, JPG, PNG and other currently supported image formats).

Allow multiple files in one upload session.

For bulk import, the system must support processing several biodata documents and images in one operation.

Do not treat an entire batch as one candidate profile.

Each independently identified candidate biodata must result in its own profile record.

### Excel handling

Excel files may contain multiple candidate records.

Inspect workbook sheets and rows and extract each independently identifiable biodata record.

Use headers and existing schema mapping where possible.

Do not create a profile from empty rows or header-only rows.

Preserve additional columns and unmapped information where possible.

If the workbook structure is ambiguous, retain the extracted information for review rather than silently assigning incorrect fields.

### PDF and Word handling

Process each document using the existing extraction pipeline.

A document may contain:
- One candidate biodata.
- Multiple candidate biodata records.

Identify independently separable candidate records wherever possible.

Create one profile per identified candidate.

Do not combine different candidates into one profile.

### Multiple images

Treat each independently uploaded biodata image as an individual source document.

Extract and parse each image separately.

Do not automatically combine unrelated images into a single candidate.

If multiple pages/images clearly belong to one biodata, preserve the relationship where the existing extraction pipeline supports it.

---

# 5. SEQUENTIAL EXTRACTION AND DATABASE CREATION

Bulk processing must happen sequentially.

For every uploaded file or independently identified candidate record:

1. Read/extract the source content.
2. Run OCR or document parsing when required.
3. Normalize extracted text.
4. Identify candidate biodata boundaries.
5. Parse the candidate details.
6. Identify Bride/Groom profile type where possible.
7. Validate extracted fields.
8. Generate a unique profile ID.
9. Create the profile database record.
10. Assign the new profile the `DRAFT` status.
11. Return the created profile and extraction outcome.
12. Move to the next candidate record.

Do not process the entire batch as a single database transaction if that would cause successfully processed profiles to be lost when one document fails.

**Partial success is mandatory.**

If one document fails:
- Preserve previously created records.
- Record the failed item.
- Continue processing subsequent items.
- Do not restart the entire batch unnecessarily.

Maintain an understandable processing state for each item.

Possible processing states:

- Queued
- Extracting
- Parsing
- Creating Profile
- Draft Created
- Failed

Do not confuse processing states with the persisted profile lifecycle status.

---

# 6. PROFILE ID GENERATION FOR BULK IMPORT

For each independently created profile:

If candidate name and DOB cannot both be extracted, generate a temporary unique ID:

`biodata_YYYYMMMDDHHmmssP`

Example:

`biodata_2026Dec25091645P`

Generate IDs server-side.

Use sufficient collision protection, including handling multiple records created within the same second.

Never overwrite an existing profile because of an ID collision.

Preserve the temporary ID until the user completes the candidate identity details.

When the candidate name and DOB are subsequently provided, follow the existing profile identity and ID update rules. Do not change an immutable existing ID unless the current profile architecture explicitly supports that operation.

---

# 7. BULK IMPORT RESULTS — PROFILE TABLE

After extraction and profile creation, display every successfully created profile as a row in a table.

**The table must use the same UI design and interaction conventions as the existing UnitAdmin dashboard table.**

Reuse existing table components and CSS conventions where practical.

Do not create an entirely different table design.

### Suggested columns

| Column | Description |
|---|---|
| S.No | Sequential row number |
| Profile Name | Extracted candidate name or temporary profile ID |
| Profile Type | Bride / Groom / Unknown |
| Date of Birth | Extracted DOB or Not Available |
| Source | Original filename |
| Extraction | Success / Partial / Failed |
| Status | Draft |
| Action | Review / Edit |

Include:
- Search.
- Status filtering where useful.
- Refresh/retry behavior where appropriate.
- Clear loading and empty states.
- Responsive layout.
- Horizontal scrolling on narrow screens if necessary.

Every successfully created bulk-import profile must initially have:

`status = DRAFT`

Do not expose these profiles as verified public profiles.

---

# 8. DRAFT STATUS AND REVIEW WORKFLOW

Introduce a new profile status:

`DRAFT`

This status represents a newly imported profile that has been persisted but has not yet completed the required user review and save process.

Draft must be a genuine persisted lifecycle status, not merely a frontend label.

### Draft behavior

- Draft profiles must appear in the bulk-import results table.
- The creator must be able to review each profile independently.
- Clicking Review/Edit must open the existing `editBioData` interface.
- All successfully extracted information must already be populated.
- The user must be able to correct and complete all fields.
- The user must be able to save the reviewed biodata.
- Successful save must trigger the appropriate existing profile lifecycle transition.

### Status transition after review

When the user clicks Save in `editBioData`, evaluate the existing VMV role and moderation rules.

The resulting status must be determined by who created/reviewed the profile and the existing VMV visibility and approval policy.

Support the intended lifecycle outcomes:

- `PRIVATE`
- `PENDING`
- `VERIFIED`

Do not automatically assign `VERIFIED` merely because the user completed the biodata.

Verification must continue to follow the existing authorized moderation/approval process.

Inspect existing status enums, transitions, authorization rules, and admin moderation services before implementing the mapping.

Do not invent new role privileges or bypass existing moderation.

If a specific role-to-status mapping is not established in the current code, preserve the existing authorized save behavior and document the unresolved mapping rather than granting additional privileges.

### Important

Saving a Draft must not create a duplicate profile.

It must update the existing Draft record using its original profile ID.

The Draft record should remain intact if the user closes the editor without saving.

---

# 9. EDIT BIODATA INTEGRATION

The existing `editBioData` component must be reused for both:

1. Single-profile extraction.
2. Bulk-import Draft review.

Ensure that it supports:

- Existing candidate details.
- Extracted field values.
- Missing field identification.
- Temporary profile IDs.
- Editable profile type.
- Existing custom biodata fields.
- Existing provenance information where available.
- Existing file/photo information.
- Save and validation behavior.

Do not introduce separate editing interfaces for imported and manually created profiles.

The same editor must be the source of truth for final profile data.

Ensure existing save behavior is updated carefully to handle Draft-to-final-status transitions without affecting normal profile editing.

---

# 10. FAILURE HANDLING AND RECOVERY

Handle failures independently for every imported item.

Examples:

- Unsupported file.
- Corrupted PDF.
- Invalid Excel workbook.
- OCR failure.
- Empty extracted text.
- No identifiable candidate.
- Multiple ambiguous candidate boundaries.
- Database persistence failure.
- Missing required information.
- Duplicate or conflicting profile data.

For failed extraction:
- Show a meaningful failure reason.
- Retain enough source information to permit retry where safe.
- Do not create misleading empty profile records.

For partially successful extraction:
- Create a Draft record if a candidate record can reasonably be identified.
- Populate the fields that were successfully extracted.
- Allow manual correction through `editBioData`.

For persistence failure:
- Do not report successful creation.
- Do not mark the item as Draft Created.
- Preserve the processing result for retry where possible.
- Avoid duplicate records when retrying.

Do not let one failure interrupt the remaining batch.

---

# 11. SECURITY AND DATA INTEGRITY

Enforce all authorization server-side.

- Use the authenticated Yet Vast Auth identity.
- Never trust browser-supplied ownership or role information.
- Preserve the existing Seeker/Candidate distinction.
- Associate each created profile with the correct authenticated owner and applicable unit.
- Preserve UnitAdmin unit restrictions.
- Validate all uploaded files using extension, MIME type and actual file signatures.
- Enforce existing per-file and aggregate upload limits.
- Keep uploaded source documents private.
- Do not expose storage credentials or private paths.
- Prevent unauthorized access to Draft records.
- Ensure Draft records do not appear in public verified-profile feeds.
- Ensure private and pending profiles retain their existing visibility restrictions.

Do not introduce Firebase Authentication.

Do not change Yet Vast Auth.

Do not put candidate profile data into `vmv_units`.

Reuse the existing candidate/profile persistence layer.

---

# 12. UI AND UX REQUIREMENTS

The overall experience should be straightforward.

### Add Profile popup

- Add Single Profile.
- Add Multiple Profiles.

### Single Profile options

- Paste Text.
- Add by Image/PDF/Docs.
- Add Manually.

### Bulk import page/modal

- Multiple file upload area.
- Selected-file previews/list.
- Upload and processing progress.
- Per-item extraction state.
- Per-item creation result.
- Final review table.
- Review/Edit action.

### Design

- Reuse existing VMV components.
- Follow existing design tokens.
- Use CSS Modules exclusively.
- Maintain desktop and mobile responsiveness.
- Avoid unnecessary navigation and redundant confirmation dialogs.
- Show clear success and failure messages.
- Prevent accidental duplicate submissions.
- Disable relevant controls during active operations.
- Do not lose already-created profiles when closing the bulk-import interface.

---

# 13. TESTING REQUIREMENTS

Add and update tests for all new workflows.

### Single profile tests

1. Paste text and extract candidate information.
2. Paste text with missing name.
3. Paste text with missing DOB.
4. Paste text with both name and DOB missing.
5. Upload a single image.
6. Upload a digital PDF.
7. Upload a scanned PDF.
8. Upload a supported Word document.
9. Open editBioData with extracted values.
10. Save manually corrected information.
11. Preserve existing manual Add Profile functionality.

### Bulk import tests

1. Upload multiple images.
2. Upload multiple PDFs.
3. Upload Excel containing multiple candidate records.
4. Upload Word documents.
5. Extract multiple profiles from a supported multi-profile document.
6. Process candidates sequentially.
7. Create individual database records.
8. Assign DRAFT status to every successfully created record.
9. Handle partial extraction.
10. Continue processing after an individual file fails.
11. Prevent duplicate profile creation during retries.
12. Generate unique temporary IDs.
13. Display each created profile in the results table.
14. Open the correct profile in editBioData.
15. Save one Draft without affecting other Draft records.
16. Preserve unsaved Drafts when the editor is closed.

### Status and security tests

1. Draft records are not publicly visible.
2. Unauthorized users cannot access another owner's Draft.
3. UnitAdmin authorization remains unit-scoped.
4. Seeker ownership remains correct.
5. Draft-to-final-status transitions follow existing policy.
6. Verification cannot be bypassed.
7. Saving a Draft updates the existing record rather than creating another.
8. Existing profile workflows remain unaffected.

---

# 14. DOCUMENTATION

Create a dated implementation record under:

`docs/implementation/`

Document:

- New Add Profile entry-point behavior.
- Single-profile ingestion workflows.
- Bulk-import workflow.
- Supported file formats.
- Extraction and parsing behavior.
- Sequential processing logic.
- Temporary profile ID generation.
- Draft status introduction.
- Draft-to-final-status transitions.
- Data model changes.
- API and service changes.
- Authorization and privacy behavior.
- Failure handling and retry behavior.
- Tests and actual results.

Update the relevant consolidated VMV project documentation, including the Seeker Experience Requirements and biodata pipeline documentation.

Do not overwrite historical implementation records.

---

# 15. FINAL VERIFICATION

Run all actual scripts available in `package.json`.

At minimum, where available:

- TypeScript typecheck.
- Automated tests.
- Lint.
- Production build.

Review the final Git diff.

Ensure existing Add Profile, editBioData, profile viewing, profile persistence, UnitAdmin, VMV Admin and authentication workflows have not regressed.

Do not claim successful production deployment or live Firestore verification based solely on local tests.

---

# FINAL IMPLEMENTATION EXPECTATION

Implement the entire enhancement, not just the UI.

The completed feature must provide:

1. A redesigned Add Profile popup.
2. Three single-profile creation methods.
3. Bulk import through multiple supported document formats.
4. Sequential extraction and independent database creation.
5. Unique temporary IDs for incomplete candidate identities.
6. Persisted Draft status for imported profiles.
7. A bulk-import results table matching the UnitAdmin dashboard design.
8. Individual review/edit using the existing editBioData component.
9. Correct Draft-to-final-status transitions using existing VMV authorization and moderation rules.
10. Complete failure handling, regression tests and documentation.

**Implementation approach:** Work incrementally but complete all feature areas in this task. Do not stop after implementing the popup or upload interface. Do not ask for confirmation for ordinary implementation decisions. Inspect the existing code, make reasonable decisions consistent with the architecture, and resolve implementation issues as they arise.

If an individual feature encounters a technical limitation, complete the remaining independent functionality and document the limitation precisely.

At the end, provide a detailed implementation report with exact files changed, data-model changes, APIs, test results, build results and unresolved issues.
````

### Supplementary Constraints & Decisions Applied
- Pure CSS Modules and YVS design tokens (`lib/tokens/tokens.css`); no Tailwind CSS.
- Zero new third-party npm packages installed (OOXML `.docx` and `.xlsx` parsing uses Node's built-in `zlib` with zip-bomb caps).
- Canonical status alignment: in the current repository, legacy `PENDING` / `PENDING_REVIEW` / `UNVERIFIED` statuses were consolidated into `NOT_VERIFIED` (`lib/seeker/status.ts`). Accordingly, reviewing and saving a non-private `DRAFT` transitions it to `NOT_VERIFIED` (awaiting explicit authorized moderation), never auto-assigning `VERIFIED`.
- Private profiles (`visibility === "PRIVATE"`) strictly retain `PRIVATE`.

---

## Part B — Initial Repository Findings

- **Git state:** Branch `goodmain`, HEAD commit `cf8f097` (`FIX FAMILY DETAILS IN SHARE PREVIEW AND REPOSITION ADD MORE CONTROL`), clean working tree.
- **Dependencies:** Next.js `15.1.11`, React `19.0.0`, TypeScript `5.6.3`, `pdfjs-dist` `^6.5.438`, `tesseract.js` `^7.0.0`, `firebase-admin` `^14.5.1`, `lucide-react` `^0.468.0`, `zod` `^3.24.4`, `vitest` `^2.1.8`, `@yetvast/auth` `^0.4.0`. No `xlsx`, `mammoth`, or `jszip` package present.
- **Existing Add Profile architecture:**
  - Entry points: `components/admin/AdminDashboard.tsx`, `components/layout/Navbar.tsx` (UnitAdmin nav & Seeker account menu), `components/seeker/MyProfilesClient.tsx`, `components/seeker/MatchesClient.tsx`, `lib/vmv/unit-pages.tsx` (Unit Home), `app/addprofile/page.tsx`, `app/[unitSlug]/addprofile/page.tsx`.
  - Form: `components/add-profile/AddProfileForm.tsx` (pure CSS Modules, Bride/Groom selection, first/surname, DOB/TOB with AM/PM, admin email).
  - Editor: `components/biodata/EditSeekerBiodataClient.tsx` wrapping `components/document/BiodataReviewEditor.tsx`.
- **Existing extraction & parsing pipeline:**
  - `lib/document-processing/extraction/documentExtractor.ts` supported PDF, JPEG, PNG only (and `tests/document-extraction.test.ts` explicitly asserts `.docx` returns `documentType: "unknown"` in `extractDocument`).
  - `pdfExtractor.ts` extracts embedded digital PDF text and falls back to `scannedPdfExtractor.ts` (browser `<canvas>` + Tesseract.js). In Node.js without `<canvas>`, scanned pages report `"Canvas rendering is not supported in this environment."`.
  - `imageExtractor.ts` runs Tesseract.js OCR via `workerManager.ts`.
  - `parsing/biodataParser.ts` produces `StructuredBiodata` with `candidateDetails`, `employment`, `education`, `familyDetails`, `contactDetails`, `unclassifiedFields`, `provenance`, and `rawExtractedText`.
- **Existing persistence & status model:**
  - `types/seeker.ts`: `SeekerRecord` stored in per-unit `seekers` collection (`units/{unitId}/seekers`, or root `seekers` for legacy `vastalliance`).
  - `SeekerProfileStatus` supported `"NOT_VERIFIED" | "VERIFIED" | "IGNORED" | "PRIVATE"` (no `"DRAFT"` status on `SeekerRecord`). `lib/seeker/status.ts` already formatted `"DRAFT"` as `"Draft"` in `formatProfileStatusLabel`, though `normalizeProfileStatus` mapped `"DRAFT"` to `"NOT_VERIFIED"`.
  - `IDocumentStorage` (`lib/storage/types.ts`) exposes `saveDocument(buffer: Buffer, fileName: string, mimeType: string, userId: string): Promise<string>`.
- **Gaps identified prior to implementation:**
  1. No popup modal offering Single (Paste Text / Single File / Manual) vs. Multiple (Bulk Import).
  2. No server-side DOCX or XLSX extractor and no multi-biodata document splitter.
  3. No `DRAFT` persisted lifecycle status on `SeekerRecord` or quarantine checks across `alliance.service.ts`, `admin-profiles.service.ts`, `primary-profile.ts`, and `seeker.service.ts`.
  4. No temporary ID generator `<bride|groom|biodata>_YYYYMMMDDHHmmssP` for imports missing name and/or DOB.
  5. `BiodataReviewEditor` defaulted unselected Profile Type to `"BRIDE"` and empty DOB/TOB to `"1991-01-01"` / `"07:47"`, and kept collapsible sections collapsed even when extracted arrays were non-empty.

---

## Part C — Implementation Report

### 1. Files Created
- **UI Components:**
  - `components/add-profile/AddProfileModal.tsx` & `AddProfileModal.module.css` — Redesigned Add Profile popup modal with root choice (`Add Single Profile` / `Add Multiple Profiles`), single-profile sub-choices (`Paste Text` / `Add by Image/PDF/Docs` / `Add Manually`), Bride/Groom selection, resizable paste textarea, single-file drag-and-drop with preview, scanned PDF browser-OCR fallback, back/close/escape guards, and lazy router mounting (`AddProfileModalInner` mounts only when open/inline so SSR and existing closed-state tests never trigger `useRouter()`).
  - `components/add-profile/BulkImportPanel.tsx` & `BulkImportPanel.module.css` — Multi-file bulk upload queue with strictly sequential per-file processing (`Queued` → `Extracting` → `Parsing` → `Creating Profile` → `Draft Created` / `Failed`), per-item retry, persisted Draft reload, search/extraction filter, mobile card fallback, and desktop table styled after `AdminDashboard.module.css` (`S.No`, `Profile Name`, `Profile Type`, `Date of Birth`, `Source`, `Extraction`, `Status`, `Action`).
  - `components/add-profile/AddProfilePageClient.tsx` — Inline hub for `/addprofile` and `/[unitSlug]/addprofile`, supporting `?method=manual` (renders preserved `AddProfileForm`), `?method=bulk` (renders `BulkImportPanel`), `?method=paste`, `?method=single-file`, and default choice view.
  - `components/add-profile/AddProfileModalTrigger.tsx` — Client trigger wrapper for server-rendered Unit Home `Add Profile` link.
- **Extraction, Validation & Parsing (zero new dependencies):**
  - `lib/document-processing/extraction/bulkFileValidation.ts` — Shared extension, MIME, magic-byte (`%PDF-`, JPEG, PNG, WEBP, ZIP/OOXML, OLE2), per-file (15 MB), and batch (25 files / 50 MB) validation.
  - `lib/document-processing/extraction/zipReader.ts` — Server-only ZIP reader using Node `zlib` with entry-count (200), per-entry (10 MB), total uncompressed (25 MB), and path-traversal (`..`) guards.
  - `lib/document-processing/extraction/docxExtractor.ts` — Server-only OOXML `.docx` parser (headers, paragraphs, line breaks, tabs, and 2-column tables emitted as `Label: Value`). Detects legacy binary `.doc` (OLE2) and returns conversion guidance.
  - `lib/document-processing/extraction/excelExtractor.ts` — Server-only OOXML `.xlsx` parser across sheets (shared strings, inline strings, booleans, Excel 1900 date serials converted in UTC without timezone shift). Skips empty and header-only rows, preserves unmapped columns, flags ambiguous header layouts, and returns conversion guidance for legacy binary `.xls` (OLE2).
  - `lib/document-processing/parsing/multiBiodataSplitter.ts` — Splits multi-profile PDF/Word text on horizontal dividers (`====`, `----`, etc.), repeated biodata title headers, or repeated distinct candidate name labels while keeping single multi-page biodatas (`--- Page N ---`) intact.
  - `lib/document-processing/extraction/serverIngestionExtractor.ts` — Server-side extraction orchestrator returning `needsClientOcr: true` for verified scanned PDFs in Node runtimes without `<canvas>`.
- **Helpers & Services:**
  - `lib/seeker/import-helpers.ts` — Name splitting, bounds-checked DOB/TOB extraction, Bride/Groom inference (without guessing when ambiguous), `StructuredBiodata` preparation without losing custom/unclassified fields, and completeness assessment (`SUCCESS` / `PARTIAL`).
  - `services/profile-ingestion.service.ts` — Unified ingestion service reusing `getUnitDataPlane(unit).seekers`, `parseBiodata`, and `IDocumentStorage.saveDocument(buffer, fileName, mimeType, userId)`. Handles `createProfileFromPasteText`, `createProfileFromSingleFile`, `processBulkImportFile`, `processBulkImportBatch`, `listAccessibleDraftProfiles`, `sanitizeSeekerForClient`, and `toBulkImportDraftRowDto`.
- **API Handlers & Mirrored Routes:**
  - `lib/api/profile-ingestion-handlers.ts`
  - `app/api/profiles/paste/route.ts` & `app/api/units/[unitSlug]/profiles/paste/route.ts`
  - `app/api/profiles/single-file/route.ts` & `app/api/units/[unitSlug]/profiles/single-file/route.ts`
  - `app/api/profiles/bulk-import/route.ts` & `app/api/units/[unitSlug]/profiles/bulk-import/route.ts`
  - `app/api/profiles/bulk-import/item/route.ts` & `app/api/units/[unitSlug]/profiles/bulk-import/item/route.ts`
- **Tests:**
  - `tests/add-profile-ingestion-and-bulk-import.test.ts`

### 2. Files Modified
- `types/seeker.ts` — Added `"DRAFT"` to `SeekerProfileStatus`, added `ImportSourceKind`, `ImportExtractionStatus`, `BulkProcessingState`, `SeekerImportMetadata`, `BulkImportCandidateOutcome`, `BulkImportFileOutcome`, `BulkImportDraftRowDto`, and optional `profileTypeUnknown` / `importMetadata` fields on `SeekerRecord`.
- `lib/seeker/status.ts` — Added `"DRAFT"` to `CanonicalProfileStatus`; updated `normalizeProfileStatus` to preserve `"DRAFT"`.
- `lib/seeker/primary-profile.ts` — Excluded `status === "DRAFT"` from primary-profile eligibility.
- `lib/seeker/profile.ts` — Added `generateTemporaryProfileId("bride" | "groom" | "biodata", date)`, `isDraftSeekerProfile`, and Draft-scoped rules in `canUserAccessSeeker`.
- `lib/document-processing/extraction/documentExtractor.ts` — Added WEBP magic-byte detection while keeping existing `.docx` rejection contract in `extractDocument` untouched.
- `services/seeker.service.ts` — Enforced 404 existence-hiding on unauthorized Draft access; required explicit Bride/Groom selection on save when `profileTypeUnknown`; transitioned `DRAFT` → `NOT_VERIFIED` (or `PRIVATE` for private records) on save in `editBioData` while keeping immutable `seekerUniqueId` and populating newly entered name fields; blocked direct moderation/status changes on `DRAFT` (`400 DRAFT_REVIEW_REQUIRED`); excluded Drafts from `listSeekers` and default `listOwnSeekers`.
- `services/admin-profiles.service.ts` — Excluded `DRAFT` profiles from UnitAdmin unified table and counts.
- `services/alliance.service.ts` — Excluded `DRAFT` profiles from `getOwnProfilesWithPrimary`, `listMatches`, `performAction`, `addPrivateNoteForProfile`, and `getMatchPhotoContent`; ensured `toCandidateProfileCardDto` satisfies strict `CandidateProfileCardDto["status"]`.
- `lib/api/unit-handlers.ts` — Applied `sanitizeSeekerForClient` to `handleSeekerByIdGet` and `handleSeekerByIdPut`.
- `lib/vmv/unit-pages.tsx`, `app/addprofile/page.tsx`, `app/[unitSlug]/addprofile/page.tsx`, `app/editBioData/[seekerUniqueId]/page.tsx`, `app/[unitSlug]/editBioData/[seekerUniqueId]/page.tsx` — Routed `?method=` and `?from=` params, wired `AddProfilePageClient` and `AddProfileModalTrigger`, and sanitized `sourceStoragePath` before SSR render.
- `components/admin/AdminDashboard.tsx`, `components/layout/Navbar.tsx`, `components/seeker/MyProfilesClient.tsx`, `components/seeker/MatchesClient.tsx` — Intercepted `Add Profile` clicks to open `AddProfileModal` while keeping `href` intact for progressive enhancement.
- `components/biodata/EditSeekerBiodataClient.tsx` & `components/document/BiodataReviewEditor.tsx` — Reused existing editor for imported profiles & Draft review: added Draft/Temporary-ID banner listing missing fields and warnings, `allowUnselectedProfileType`, `allowEmptyInitialBirth`, automatic expansion of non-empty collapsible sections, and `?from=bulk-import` back-navigation and post-save redirect.
- `tests/vmv-unified-profile-and-unitadmin.test.tsx` — Updated `/vmv1test/addprofile` assertions to verify the new hub (`Add Single Profile` / `Add Multiple Profiles`) and `?method=manual` (`Choose Profile Type` / `Add Bride’s profile`).

### 3. Data Model, ID Generation & Security Summary
- **Persisted Status:** `SeekerRecord.status` now supports `"DRAFT"`. Drafts are stored in the existing per-unit `seekers` collection alongside regular records; no new collection or competing architecture was introduced.
- **Temporary IDs:** Generated server-side as `<bride|groom|biodata>_YYYYMMMDDHHmmssP` (UTC 24-hour timestamp via `formatUnitIdTimestampUtc` + literal `P`, e.g., `bride_2026Dec25091645P`, `biodata_2026Dec25091645P`). Collisions within the same second are resolved atomically inside `store.createSeekerAtomic` without overwriting existing records. Temporary IDs are never assigned to `fullName`.
- **Global Name Index:** `skipGlobalNameIndex: true` during unreviewed/incomplete `DRAFT` creation prevents empty/typo names from falsely colliding.
- **Retry Idempotency:** Bulk import derives deterministic keys `bulk_<sha256(unitId|userId|fileSha256|recordIndex).slice(0,32)>` so retrying a failed or partially completed file never duplicates persisted Draft records.
- **Authorization & Privacy:**
  - All ingestion endpoints enforce `resolveUnitSeekerApi`, `assertSameOriginMutation`, and `unit.features.addProfileEnabled` (for non-admins).
  - Browser-supplied `ownerUserId`, `role`, `unitId`, `status`, or `tags` are strictly ignored.
  - Seeker-created Drafts are accessible only to their verified owner (`404` to other Seekers and to UnitAdmins). UnitAdmin-created Drafts are unit-scoped (`404` cross-unit).
  - Private source files are stored via `IDocumentStorage.saveDocument` and `importMetadata.sourceStoragePath` is stripped from all API responses and SSR props via `sanitizeSeekerForClient`.
  - Direct verification/moderation of `DRAFT` records is blocked (`400 DRAFT_REVIEW_REQUIRED`).
  - Drafts never appear in public feeds, Matches, My Profile primary selection, or UnitAdmin dashboard counts.

---

## Part D — Verification

Commands were executed using `npm.cmd` / `npx.cmd` on Windows PowerShell 5.1 (execution policy blocks `npm.ps1`).

### 1. TypeScript Typecheck (`npm.cmd run typecheck`)
- **Result:** Passed (`TYPECHECK_EXIT=0`, 0 errors) after fixing production types (`lib/api/profile-ingestion-handlers.ts`, `services/alliance.service.ts`, `services/profile-ingestion.service.ts`) and test mock fields (`tests/add-profile-ingestion-and-bulk-import.test.ts`).

### 2. Automated Tests (`npm.cmd test` & targeted re-runs)
- **Full suite run (`task-228`):**
  - `Test Files  3 failed | 31 passed (34)`
  - `Tests  3 failed | 223 passed (226)` (`Duration 26.58s`)
  - Breakdown of the 3 failures in that run:
    1. `tests/vmv-unified-profile-and-unitadmin.test.tsx:475` — Seeker `/vmv1test/addprofile` assertion expected old direct form; updated to verify hub + `method: "manual"`.
    2. `tests/test-data-workflow.test.ts` — 5000ms default timeout under heavy parallel vitest CPU load.
    3. `tests/vmv-platform.test.ts:342` — **Pre-existing baseline failure** (`Navbar` renders `"Vivaha Maha Vedika"` / `"VastMatchesVerse"`, whereas the older test asserts `"VMV – Vast Matches Verse"`). Not modified because unrelated branding was explicitly out of scope.
- **Targeted re-run (`task-239`):** `npx.cmd vitest run tests/add-profile-ingestion-and-bulk-import.test.ts tests/vmv-unified-profile-and-unitadmin.test.tsx tests/test-data-workflow.test.ts`
  - `Test Files  3 passed (3)`
  - `Tests  21 passed (21)` (`Duration 11.61s`, `TARGETED_TEST_EXIT=0`).
- **Final new-suite re-run (`npx.cmd vitest run tests/add-profile-ingestion-and-bulk-import.test.ts`):** `Test Files  1 passed (1)`, `Tests  10 passed (10)` (`Duration 4.97s`, `tests 560ms`, `FINAL_NEW_TEST_EXIT=0`).

### 3. Linter (`npm.cmd run lint`)
- **Result:** Passed (`LINT_EXIT=0`, 0 errors). Pre-existing `@next/next/no-img-element` warnings remain on `<img>` tags in `AddProfileForm.tsx`, `AddProfileModal.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`.

### 4. Production Build (`npm.cmd run build`)
- **Result:** Passed (`BUILD_EXIT=0`). All 8 new API routes compiled cleanly:
  - `/api/profiles/bulk-import`, `/api/profiles/bulk-import/item`, `/api/profiles/paste`, `/api/profiles/single-file`
  - `/api/units/[unitSlug]/profiles/bulk-import`, `/api/units/[unitSlug]/profiles/bulk-import/item`, `/api/units/[unitSlug]/profiles/paste`, `/api/units/[unitSlug]/profiles/single-file`

### 5. Status Distinction
- **Implemented & Unit/Integration Tested Locally:** Add Profile modal, Paste Text, Single File (PNG/JPEG/WEBP mock OCR, real digital PDF, scanned PDF fallback protocol, real OOXML `.docx`, OLE2 `.doc` rejection), Bulk Import (real OOXML `.xlsx`, PDF, `.docx` multi-profile split, multiple images, sequential processing, partial success, idempotent retry, temp ID collision handling), `DRAFT` persistence & quarantine, `editBioData` review & transition to `NOT_VERIFIED`/`PRIVATE`, and UnitAdmin-styled results table.
- **Not Executed / Inferred:** Live production deployment, live Firestore transactions against a remote Firebase project, and live browser-canvas Tesseract OCR on scanned PDFs in a real Chromium browser were not run in this local Node/Vitest environment.

---

## Part E — Remaining Work

1. **Legacy binary Office formats (`.doc`, `.xls`):** Built-in zero-dependency XML parsers support modern OOXML `.docx` and `.xlsx`. Legacy OLE2 `.doc`/`.xls` files are detected by magic bytes and fail cleanly with instructions to re-save as `.docx`/`.xlsx`/`.pdf`. If legacy binary `.doc`/`.xls` ingestion becomes required, integrate a vetted converter or parser library.
2. **Pre-existing test baseline mismatch:** `tests/vmv-platform.test.ts:342` expects `"VMV – Vast Matches Verse"` in `Navbar.tsx`, which currently renders `"Vivaha Maha Vedika"` / `"VastMatchesVerse"`. Update either the test or branding in a dedicated task.
3. **Browser E2E & live OCR verification:** Manually test scanned PDF canvas OCR, multi-image Tesseract OCR, and drag-and-drop UX in a real browser against staging.
4. **Live Firestore / Staging Verification:** Verify Firestore rules, indexes, and transaction behavior under real `VMV_FIREBASE_*` credentials and private storage persistence in staging before production rollout.
5. **Environment Variables:** No new environment variables were introduced. Existing `VMV_FIREBASE_*`, `YETVAST_*`, and storage configuration apply unchanged.
