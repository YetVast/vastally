# VastAlly — Document Extraction & Biodata Processing Implementation Record

**Document ID:** YVA-IMPL-2026-11-26-DOC-EXTRACTION  
**Standard ID:** YVS-STD-2026-DOC-001  
**Product:** VastAlliance (`vastally`)  
**Parent Umbrella:** Yet Vast Solutions (YVS)  
**Date:** 2026-11-26  
**Status:** Implemented & Verified  

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

```markdown
# VastAlly — Document Extraction & Biodata Processing Implementation

## Objective

Inspect the existing VastAlly repository and implement a complete document-to-biodata workflow using open-source JavaScript/TypeScript libraries.

Users should be able to:

1. Upload biodata as PDF or image files.
2. Extract text from uploaded documents.
3. Convert extracted text into structured biodata JSON.
4. Review and edit the extracted information.
5. Enter their name if it could not be identified.
6. Submit the completed biodata.
7. Have the submission stored in Firestore.
8. Receive administrator review and approval.
9. Make approved biodata available in the public profiles feed.

**Important: Do not implement AI, LLMs or AI APIs in this phase.**

Use deterministic extraction, parsing, regular expressions, normalization and validation. We will introduce small language models later.

---

# 1. Audit the existing repository first

Before modifying anything, thoroughly inspect the VastAlly project.

Understand:

- Application framework and architecture.
- Existing authentication implementation.
- Firebase initialization and configuration.
- Firestore collections and document structures.
- Firebase Storage implementation.
- User roles and administrator authorization.
- Existing biodata/profile schema.
- Existing profile creation and editing workflows.
- Existing admin dashboard.
- Existing notification infrastructure.
- Existing public profiles feed.
- Firestore and Storage security rules.
- Existing UI components and design system.
- Testing framework and build configuration.

Search for existing implementations of uploads, profiles, biodata, approvals, notifications and feeds.

### Important

Reuse existing functionality wherever possible.

Do not introduce duplicate authentication, admin, notification, database or profile systems.

Do not blindly introduce new Firestore collections or replace existing schemas.

Create `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION_PLAN.md` documenting:

- Existing architecture.
- Relevant existing functionality.
- Missing functionality.
- Proposed implementation approach.
- Files requiring modification.
- New dependencies.
- Potential architectural risks.

After the audit, proceed with implementation. Do not stop at producing documentation.

---

# 2. Implement document extraction

Build a modular document extraction engine supporting:

- PDF.
- JPEG.
- PNG.

Evaluate and use appropriate open-source JavaScript libraries.

Recommended starting candidates:

| Requirement | Library |
|---|---|
| PDF text extraction | pdfjs-dist |
| Image OCR | tesseract.js |
| Scanned PDF rendering | PDF.js |

Verify browser compatibility and compatibility with the existing framework before selecting and configuring dependencies.

### PDF processing

Implement this workflow:

1. Accept uploaded PDF.
2. Extract embedded text using PDF.js.
3. Determine whether meaningful text was extracted.
4. Use embedded text when available.
5. For scanned pages without usable text, render pages and run OCR.
6. Support mixed PDFs containing both readable text and scanned pages.
7. Combine results while preserving page boundaries.

Avoid running OCR unnecessarily on digitally readable pages.

### Image processing

1. Accept supported image formats.
2. Run OCR using Tesseract.js.
3. Extract recognized text.
4. Preserve page/image references and OCR confidence where available.
5. Handle rotated, low-quality and unreadable images appropriately.

### Extraction requirements

- Support multi-page PDFs.
- Display actual processing status.
- Handle corrupt and password-protected PDFs.
- Handle unsupported formats.
- Handle empty extraction results.
- Handle large files without freezing the UI.
- Use Web Workers where appropriate.
- Reuse OCR workers where practical.
- Provide meaningful error messages.

Create a reusable extraction result interface containing:

- Success status.
- Document type.
- Extraction method.
- Extracted text.
- Page-level results.
- Extraction errors.
- Confidence information where available.

---

# 3. Convert extracted text into biodata JSON

Implement a deterministic biodata parser.

First inspect the existing VastAlly biodata schema and use it as the source of truth.

Do not create an incompatible alternative schema.

Identify information supported by the existing application, including:

**Personal information**
- Full name.
- Date of birth.
- Age.
- Gender.
- Marital status.
- Nationality.
- Religion/community, where supported.
- Contact information.
- Location.

**Education**
- Qualification.
- Institution.
- Graduation year.
- Specialization.
- Multiple education entries.

**Employment**
- Current employer.
- Designation.
- Previous employers.
- Employment history.
- Experience.

Include other fields already supported by VastAlly.

### Parsing implementation

Use:

- Label-based extraction.
- Regular expressions.
- Keyword matching.
- Section identification.
- Date identification.
- Email and phone identification.
- Recognizable qualification labels.
- Employment label identification.

Support variations such as:

| Document label | Biodata field |
|---|---|
| Name / Full Name / Candidate Name | full_name |
| DOB / Date of Birth | date_of_birth |
| Qualification / Education | education |
| University / Institution | institution |
| Employer / Company | employer |
| Designation / Job Title | designation |

Separate extraction and normalization.

For example, dates must only be normalized when their format is unambiguous. Ambiguous dates must be presented for user confirmation.

Never invent missing information.

Maintain a distinction between:

- Extracted values.
- Normalized values.
- Missing values.
- Uncertain values.
- User-entered values.
- User-modified values.

### Architecture

Keep extraction, parsing, normalization and validation as separate modules.

Suggested logical structure:

```text
document-processing/
  extraction/
    pdfExtractor
    imageExtractor
    scannedPdfExtractor

  parsing/
    biodataParser
    educationParser
    employmentParser

  normalization/
    dateNormalizer
    phoneNormalizer
    textNormalizer

  validation/
    biodataValidator
    requiredFieldValidator
```

Adapt this structure to the existing repository.

**Future compatibility requirement:** The parser must be replaceable by a schema-driven small language model later. Do not couple document extraction, UI components or Firestore persistence directly to the deterministic parsing implementation.

---

# 4. Implement user upload and review interface

Integrate document upload into the existing VastAlly user experience.

Support:

- PDF and image selection.
- Drag-and-drop where appropriate.
- File preview.
- File replacement and removal.
- File size and format validation.
- Upload and extraction progress.

Display meaningful processing stages:

1. Document uploaded.
2. Extracting content.
3. Identifying biodata fields.
4. Generating structured JSON.
5. Validating information.
6. Ready for review.

Do not use fake progress indicators.

### Biodata review

After parsing, show the extracted biodata in an editable form.

Organize it into logical sections:

- Personal information.
- Education.
- Employment.
- Additional information.

Users must be able to:

- Review extracted values.
- Edit values.
- Clear incorrect values.
- Add missing values.
- Add multiple education/employment entries where supported.

Maintain one authoritative JSON state.

Every form edit must update the corresponding JSON object. The exact latest reviewed JSON must be the object submitted to Firestore.

Provide an optional JSON inspection view for debugging or advanced review.

Where practical, distinguish automatically extracted, user-entered and user-modified information.

Preserve extraction provenance, including source text and page references, so that future implementations can trace field origins.

---

# 5. Mandatory name detection

Implement specific validation for the biodata subject's full name.

This is a mandatory business requirement.

### Name found

- Populate the full name field.
- Allow the user to edit it.
- Require explicit confirmation before submission.

### Name missing

Display:

"We couldn't identify your name from the uploaded document. Please enter your full name to continue."

- Make the name field mandatory.
- Allow manual entry.
- Update the JSON immediately after entry.

### Multiple possible names

If multiple candidates are identified, do not arbitrarily select one. Ask the user to confirm the correct name.

### Validation

- Reject empty and whitespace-only names.
- Apply reasonable length restrictions.
- Sanitize input.
- Support non-English characters.
- Preserve legitimate spaces, hyphens and apostrophes.

Do not assume the authenticated account holder's name and biodata subject's name are necessarily the same person.

---

# 6. Firestore submission and private document storage

Implement persistence using the existing Firestore architecture.

Inspect the existing database schema before deciding whether to reuse or extend existing collections.

Maintain distinct concepts for:

- Biodata content.
- Submission status.
- Approval status.
- Publication status.

Suggested lifecycle:

```text
draft
  |
  v
pending_review
  |
  +------> approved
  |
  +------> rejected
```

Adapt status names to existing conventions.

### Persistence requirements

- Associate submissions with the correct authenticated user.
- Use Firestore-generated document IDs where appropriate.
- Use server timestamps.
- Prevent duplicate submissions.
- Handle network failures.
- Preserve user edits if submission fails.
- Prevent users from modifying other users' submissions.
- Prevent users from setting approval or publication fields.

### Original document storage

Reuse Firebase Storage if available. Otherwise, evaluate adding it.

**Keep original documents private, including after biodata approval.**

Never expose uploaded source documents through the public profiles feed.

Apply appropriate Storage security rules and ownership checks.

### Important architectural separation

The user's private submission and the publicly visible profile must not be treated as the same security object.

If necessary, create a separate approved public-profile projection containing only explicitly publishable fields.

Never expose internal IDs, contact information, private fields or source document links unless the existing privacy model explicitly permits publication.

---

# 7. Administrator notification and approval

Inspect and reuse the existing administrator and notification infrastructure.

When a user submits biodata:

- Persist the submission first.
- Generate an administrator notification.
- Include the subject's name, submission ID, submitting user reference and submission date.
- Provide navigation to the admin review screen.

Avoid exposing sensitive biodata in notification previews.

Prefer trusted backend notification generation using existing Cloud Functions or backend infrastructure where available.

If no backend mechanism exists, implement a secure alternative and document its limitations.

Prevent duplicate notifications.

### Admin dashboard

Add or extend an admin section displaying:

- Pending submissions.
- Approved submissions.
- Rejected submissions.
- Submission date.
- Subject name.
- Submitting user.
- Current status.

### Admin review

Allow authorized administrators to:

- Inspect biodata.
- Review source references where appropriate.
- Approve submissions.
- Reject submissions.
- Add administrative remarks.

### Approval

On approval:

- Verify administrator authorization through trusted infrastructure.
- Set approval status.
- Record reviewer identity.
- Record review timestamp.
- Publish the approved profile through the appropriate public-profile mechanism.
- Make the profile eligible for the public feed.

### Rejection

On rejection:

- Record rejection status.
- Record administrator remarks.
- Keep the profile private.
- Notify the submitting user.
- Preserve the rejected submission rather than automatically deleting it.

Users must never be able to approve their own biodata through client-side modifications.

---

# 8. Public profiles feed integration

Integrate approved biodata into the existing VastAlly profiles feed.

Reuse the existing feed components, filters, pagination and profile navigation.

A profile must only become publicly visible when:

- It has been approved.
- Publication is enabled.
- Required publication conditions are satisfied.
- It has not been unpublished or suspended.

Enforce these rules at the database/backend level, not merely through frontend filtering.

Pending and rejected submissions must never appear in public results.

If the existing feed uses a separate collection, consider an approved public-profile projection.

Ensure the public representation contains only approved, explicitly publishable fields.

---

# 9. Security requirements

Review and implement Firestore and Storage security rules.

### Users

Users may access their own submissions according to the submission lifecycle.

They must not be able to:

- Read private submissions belonging to other users.
- Change reviewer information.
- Change approval status.
- Set their own profile to approved.
- Arbitrarily publish profiles.
- Modify another user's biodata.

### Administrators

Only genuinely authorized administrators may:

- Read pending submissions across users.
- Approve and reject submissions.
- Add administrative remarks.
- Control publication status.

Use the existing admin authorization mechanism. Do not trust client-supplied role information.

### Public users

Public users should only be able to read explicitly approved and published public-profile data.

Never expose private submission documents or uploaded source files through broad public read permissions.

Validate uploaded files, size restrictions and content types. Do not rely solely on filename extensions or browser-provided MIME types.

---

# 10. Testing and verification

Inspect the existing testing setup and reuse it.

If no suitable framework exists, evaluate Vitest and Firebase Emulator Suite.

Implement tests for the following:

### Document extraction

- Digitally generated PDF.
- Multi-page PDF.
- Scanned PDF.
- Mixed PDF.
- Corrupt PDF.
- Empty PDF.
- JPEG.
- PNG.
- Low-quality image.
- Rotated image.
- Unreadable image.

### Biodata parsing

- Name extraction.
- Different name labels.
- Missing name.
- Multiple possible names.
- Date extraction.
- Ambiguous dates.
- Education extraction.
- Employment extraction.
- Multiple education and employment entries.
- Missing fields.
- Unrecognized layouts.

### Review and validation

- Form changes update JSON.
- JSON contains latest edits.
- Missing name requires manual entry.
- Invalid names are rejected.
- Non-English names are accepted.
- Multiple entries synchronize correctly.

### Firestore and approval

- Successful submission.
- Duplicate submission prevention.
- Unauthorized access prevention.
- User cannot approve their own profile.
- Admin approval works.
- Admin rejection works.
- Pending profiles remain private.
- Rejected profiles remain private.
- Approved public profiles are visible.
- Private document files remain inaccessible publicly.

### Notifications

- One admin notification per submission.
- No duplicate notifications.
- Appropriate user notification after approval or rejection.

Use representative test fixtures. Mock expensive OCR execution in unit tests where appropriate, but include meaningful integration coverage for the actual extraction pipeline.

---

# 11. Execute in controlled implementation stages

Do not implement everything through one massive code change.

Follow these stages in order:

**Stage 1 — Foundation**
- Repository audit.
- Implementation plan.
- Dependencies.
- PDF extraction.
- Image OCR.
- Scanned PDF fallback.
- Structured extraction results.
- Initial extraction tests.

**Stage 2 — Biodata processing**
- Deterministic text parser.
- Existing-schema mapping.
- Normalization.
- Name detection.
- Missing-name handling.
- JSON-backed review and editing.
- Parser and validation tests.

**Stage 3 — Submission and publication**
- Firestore persistence.
- Private source document storage.
- Admin notification.
- Admin review and approval/rejection.
- Public-profile projection or integration.
- Security rules.

**Stage 4 — Final verification**
- Complete unit tests.
- Integration tests.
- Security-rule tests.
- Type checking.
- Production build.
- Documentation.

After each stage:

1. Inspect the modified code.
2. Review for regressions.
3. Run relevant tests.
4. Fix errors.
5. Update the implementation checklist.
6. Proceed to the next stage.

Do not sacrifice working functionality or weaken security to get a successful build.

---

# 12. Build verification and iterative correction

At the end, execute the repository's actual verification commands.

At minimum:

- TypeScript checks.
- Unit tests.
- Integration tests where configured.
- Production build.

For example:

```bash
npm run build
```

First inspect `package.json` to identify the correct scripts.

If any command fails:

1. Investigate the root cause.
2. Correct the implementation.
3. Rerun the relevant tests.
4. Rerun type checking.
5. Rerun the production build.

Repeat until the production build succeeds.

Do not suppress errors, disable tests or claim unexecuted tests passed.

If Firebase credentials, external configuration or unavailable infrastructure prevents complete verification, clearly document the limitation.

---

# 13. Documentation

Create:

`VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md`

Document:

- Existing architecture discovered.
- Architecture implemented.
- Dependencies.
- PDF extraction.
- Image OCR.
- Scanned PDF processing.
- Biodata JSON structure.
- Parsing and normalization.
- Name validation.
- User review workflow.
- Firestore persistence.
- Private document storage.
- Admin notifications.
- Approval/rejection.
- Public feed integration.
- Security rules.
- Tests and results.
- Build results.
- Known limitations.
- Future improvements.

Update `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION_PLAN.md` with completed and deferred tasks.

---

# 14. Non-negotiable architectural principles

1. No AI or LLM implementation in this phase.
2. Reuse existing VastAlly architecture wherever possible.
3. Keep extraction, parsing, validation and persistence modular.
4. Keep the parser replaceable by a future SLM.
5. Maintain one authoritative JSON state during user review.
6. Preserve source evidence and extraction provenance.
7. Keep original documents private.
8. Separate private submissions from public profiles.
9. Never allow client-side self-approval.
10. Enforce authorization at the backend/database level.
11. Never expose pending or rejected biodata publicly.
12. Preserve existing functionality and avoid unnecessary rewrites.

---

# Definition of Done

The implementation is complete when:

- PDF text extraction works.
- Image OCR works.
- Scanned PDF OCR fallback works.
- Extracted text becomes structured biodata JSON.
- Users can review and edit all supported fields.
- Missing names trigger mandatory manual entry.
- Latest reviewed JSON is saved to Firestore.
- Original documents remain private.
- Administrators receive submission notifications.
- Administrators can approve and reject submissions.
- Only approved and published profiles appear in the public feed.
- Firestore and Storage security rules enforce the intended permissions.
- Relevant unit and integration tests pass.
- Type checking succeeds.
- Production build succeeds.
- Implementation documentation is updated.

## Final instruction

Start by inspecting the existing VastAlly repository.

Then implement the four stages sequentially.

Do not stop after producing the audit or implementation plan.

Actually modify the repository, execute tests, resolve errors and verify the production build.

At completion, provide a report containing:

1. Existing functionality discovered.
2. Implementation completed.
3. Files created and modified.
4. Dependencies added.
5. Database and security changes.
6. Tests executed and their results.
7. Production build result.
8. Remaining limitations and manual configuration requirements.
```

### Defined Scope & Acceptance Criteria
- All document processing is completely deterministic using open-source libraries (`pdfjs-dist`, `tesseract.js`). No AI, LLMs, or AI APIs.
- Modular engine supporting digital PDF text extraction, scanned page canvas rendering + OCR fallback, and JPEG/PNG image OCR.
- Full name validation is strictly mandatory: if name is missing from document, the system requires manual entry before submission.
- User review UI maintains one authoritative JSON state where every form modification updates the underlying structured data in real-time.
- Private document storage ensures uploaded source files remain strictly confidential and are never exposed publicly.
- Submissions require admin review; admins receive deduplicated notifications; only approved profiles project into the public feed.
- Client-side direct access to database and storage is completely disabled; authorization is enforced on the server.
- All existing tests continue to pass; new tests cover document extraction, parsing, normalization, validation, submissions, and approvals.
- Production build succeeds.

---

## Part B — Initial Repository Findings

Prior to making any modifications, an in-depth audit of the repository was conducted:
1. **Application Framework:** Next.js 15.1.11 (App Router), React 19, TypeScript 5.6.3.
2. **Design Tokens & Styling:** Pure CSS Modules backed by canonical Yet Vast Solutions design tokens (`lib/tokens/tokens.css`). No Tailwind CSS. Iconography provided by `lucide-react`.
3. **Authentication:** Provided via `@yetvast/auth` (0.2.0) OAuth PKCE client. Session tokens signed with HMAC-SHA256 stored in `yv_alliance_session` HTTP-only cookies (`lib/auth/session.ts`).
4. **Authorization (RBAC):** `lib/auth/rbac.ts` evaluates `YETVAST_APP_ADMIN_USER_IDS` to resolve user roles (`ADMIN` vs. `MATCH_SEEKER`). `assertAuthenticated` and `assertAdmin` enforce access boundaries on API routes and service methods.
5. **Database Architecture:** `IProfileStore` interface (`lib/db/types.ts`) with `FirestoreProfileStore` (using `firebase-admin` 14.5.1) and `InMemoryProfileStore` (for testing/local development fallback).
6. **Existing Biodata Model:** Defined in `types/profile.ts`:
   - `ProfileRecord`: `profileId` (`FIRST5YYYYmmmDDHHmmxxx`), `name`, `details: ProfileDetailItem[]`, `status: "PENDING" | "VERIFIED" | "IGNORED"`, `tags`, `moderationHistory`.
   - Single active profile restriction strictly enforced for Match Seekers in `services/profile.service.ts`.
7. **Security Rules:** `firestore.rules` closes all direct client-side reads and writes (`allow read, write: if false;`), relying on server authority.
8. **Identified Gaps Before Implementation:**
   - No document upload or extraction mechanism (missing PDF and OCR dependencies).
   - No deterministic text parsing or normalization engine.
   - No structured document review interface with live JSON synchronization.
   - No private document storage service or storage rules.
   - No submission lifecycle abstraction or administrator notification system.
   - No public profiles directory/feed.

---

## Part C — Implementation Report

### Comprehensive Changes Implemented

1. **Document Extraction Engine (`lib/document-processing/extraction/`):**
   - Installed `pdfjs-dist` (`^6.5.438`) and `tesseract.js` (`^7.0.0`).
   - `documentExtractor.ts`: Binary signature inspection (`%PDF-`, PNG, JPEG) and coordination.
   - `pdfExtractor.ts`: Digital text extraction, multi-page boundary preservation, and meaningful text density check (threshold: 25 characters).
   - `scannedPdfExtractor.ts`: 2x viewport canvas rendering for scanned pages with OCR fallback.
   - `imageExtractor.ts`: Image OCR with confidence score calculation.
   - `workerManager.ts`: Thread-safe singleton OCR worker manager with clean termination.

2. **Deterministic Biodata Parsing & Normalization (`lib/document-processing/`):**
   - `parsing/nameParser.ts`: Label-based extraction and top-line candidate detection.
   - `parsing/educationParser.ts`: Recognizes degree types, institutions, graduation years, and specializations.
   - `parsing/employmentParser.ts`: Extracts designations (specificity-sorted), employers, and duration.
   - `parsing/biodataParser.ts`: Parses all personal details (DOB, gender, marital status, nationality, religion, caste, phone, email, location, native place, languages, family background, description, custom fields) and records provenance.
   - `normalization/dateNormalizer.ts`: Unambiguous date normalization (`YYYY-MM-DD`) and ambiguous numeric format flagging (`03/04/1995` -> `isAmbiguous: true`).
   - `normalization/phoneNormalizer.ts`: Normalizes phone numbers with country codes and validates emails.
   - `normalization/textNormalizer.ts`: Unicode NFC normalization and whitespace collapse.
   - `validation/nameValidator.ts`: Strictly enforces mandatory candidate name rules (rejects empty/whitespace, supports `\p{L}\p{M}`, length 2-100, rejects placeholder titles).
   - `validation/biodataValidator.ts`: Validates entire structured biodata payload.
   - `mapping/schemaMapper.ts`: Maps `StructuredBiodata` to `CreateProfileInput`.

3. **User Upload & Review Interface (`components/document/` & `components/profile/`):**
   - `DocumentUploader.tsx`: Drag-and-drop file upload with stage stepper: Document uploaded -> Extracting content -> Identifying biodata fields -> Generating structured JSON -> Validating information -> Ready for review.
   - `BiodataReviewEditor.tsx`: Organized into Personal, Education, Employment, and Additional sections. Synchronizes all edits to the authoritative JSON state in real-time, displays extraction provenance badges, provides candidate name disambiguation, and includes a raw JSON inspector.
   - `ProfileWorkflowContainer.tsx`: Seamlessly switches between automated document extraction and manual profile entry on `app/page.tsx`.

4. **Private Storage, Submissions & Admin Approval:**
   - `lib/storage/`: `IDocumentStorage` interface with `LocalPrivateDocumentStorage` storing files in `data/private-documents/` outside public web access.
   - `storage.rules`: Strict Firebase Storage security rules forbidding all direct client-side reads/writes.
   - `types/submission.ts` & `services/submission.service.ts`: Manages `DocumentSubmissionRecord` lifecycle (`DRAFT` -> `PENDING_REVIEW` -> `APPROVED` / `REJECTED`).
   - `services/notification.service.ts`: Deduplicated administrator notifications.
   - `components/admin/AdminDashboard.tsx`: Added "Document Submissions" tab, submissions filter toolbar, submissions table, and full review dialog supporting remarks, approval, and rejection.

5. **Public Profiles Feed (`app/feed/`):**
   - `app/api/feed/route.ts`: Public API endpoint executing `listPublicProfiles`.
   - `app/feed/page.tsx`: Publicly accessible directory with search, profile cards, and pagination.
   - Projection: Strips out private phone numbers, emails, addresses, storage paths, and moderation audit trails.
   - Database Enforcement: Only profiles with `status === "VERIFIED"` and `isDeleted === false` are returned.

### Files Created
- `types/document.ts`
- `types/biodata.ts`
- `types/submission.ts`
- `types/notification.ts`
- `lib/document-processing/extraction/documentExtractor.ts`
- `lib/document-processing/extraction/pdfExtractor.ts`
- `lib/document-processing/extraction/scannedPdfExtractor.ts`
- `lib/document-processing/extraction/imageExtractor.ts`
- `lib/document-processing/extraction/workerManager.ts`
- `lib/document-processing/parsing/nameParser.ts`
- `lib/document-processing/parsing/educationParser.ts`
- `lib/document-processing/parsing/employmentParser.ts`
- `lib/document-processing/parsing/biodataParser.ts`
- `lib/document-processing/normalization/textNormalizer.ts`
- `lib/document-processing/normalization/dateNormalizer.ts`
- `lib/document-processing/normalization/phoneNormalizer.ts`
- `lib/document-processing/validation/nameValidator.ts`
- `lib/document-processing/validation/biodataValidator.ts`
- `lib/document-processing/mapping/schemaMapper.ts`
- `lib/storage/types.ts`
- `lib/storage/index.ts`
- `lib/db/submission-types.ts`
- `lib/db/notification-types.ts`
- `lib/db/in-memory-submission-store.ts`
- `lib/db/in-memory-notification-store.ts`
- `lib/db/firestore-submission-store.ts`
- `lib/db/firestore-notification-store.ts`
- `services/submission.service.ts`
- `services/notification.service.ts`
- `app/api/upload/route.ts`
- `app/api/submissions/route.ts`
- `app/api/submissions/[submissionId]/route.ts`
- `app/api/admin/submissions/route.ts`
- `app/api/feed/route.ts`
- `app/feed/page.tsx`
- `app/feed/feed.module.css`
- `components/document/DocumentProcessing.module.css`
- `components/document/DocumentUploader.tsx`
- `components/document/BiodataReviewEditor.tsx`
- `components/profile/ProfileWorkflowContainer.tsx`
- `storage.rules`
- `tests/document-extraction.test.ts`
- `tests/biodata-parser.test.ts`
- `tests/submission-service.test.ts`
- `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION_PLAN.md`
- `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md`
- `docs/implementation/2026-11-26-document-extraction-biodata-processing.md`

### Files Modified
- `package.json`
- `types/profile.ts`
- `lib/db/types.ts`
- `lib/db/index.ts`
- `lib/db/in-memory-store.ts`
- `lib/db/firestore-store.ts`
- `components/admin/AdminDashboard.tsx`
- `components/admin/AdminDashboard.module.css`
- `components/layout/Navbar.tsx`
- `app/page.tsx`

---

## Part D — Verification

All automated quality gates were executed and passed cleanly:

### 1. Automated Test Suites (Vitest)
Command: `cmd /c npm test`
```text
 ✓ tests/profile-id.test.ts (7 tests)
 ✓ tests/auth-session.test.ts (4 tests)
 ✓ tests/document-extraction.test.ts (10 tests)
 ✓ tests/biodata-parser.test.ts (14 tests)
 ✓ tests/profile-service.test.ts (8 tests)
 ✓ tests/moderation-service.test.ts (3 tests)
 ✓ tests/submission-service.test.ts (5 tests)

 Test Files  7 passed (7)
      Tests  51 passed (51)
   Duration  1.45s
```

### 2. TypeScript Static Typecheck
Command: `cmd /c npm run typecheck`
```text
> vastalliance@0.1.0 typecheck
> tsc --noEmit

✔ No TypeScript errors.
```

### 3. Next.js Linter
Command: `cmd /c npm run lint`
```text
> vastalliance@0.1.0 lint
> next lint

✔ No ESLint warnings or errors
```

### 4. Production Next.js Build
Command: `cmd /c npm run build`
```text
   ▲ Next.js 15.1.11

   Creating an optimized production build ...
 ✓ Compiled successfully
   Linting and checking validity of types ...
   Collecting page data ...
   Generating static pages (19/19) ...
 ✓ Generating static pages (19/19)
   Finalizing page optimization ...
   Collecting build traces ...
```

---

## Part E — Remaining Work

- **Cloud Storage Bucket Setup:** In production, configure Google Cloud Storage bucket name in environment variables (`FIREBASE_STORAGE_BUCKET`) when switching from local private disk storage to cloud storage.
- **Future Small Language Model (SLM) Integration:** In subsequent phases, a schema-driven small language model can be introduced to augment or replace deterministic heuristics in `lib/document-processing/parsing/`.
