# VastAlly — Document Extraction & Biodata Processing Implementation Plan

**Standard ID:** YVA-PLAN-2026-DOC-001  
**Product:** VastAlliance (`vastally`)  
**Parent Umbrella:** Yet Vast Solutions (YVS)  
**Date:** 2026-11-26  
**Status:** Complete (All 4 Stages Implemented & Verified)  

---

## 1. Executive Summary

This document details the architectural audit, gap analysis, and implementation roadmap for introducing an end-to-end document-to-biodata processing pipeline into VastAlliance.

The workflow enables users (Match Seekers and Admins) to:
1. Upload candidate biodata documents (PDF, JPEG, PNG).
2. Extract text deterministically using client-side open-source libraries (`pdfjs-dist` for embedded digital text extraction with canvas rendering fallback, and `tesseract.js` for image OCR).
3. Deterministically parse and normalize extracted text into structured bio-data fields matching the existing VastAlliance profile model.
4. Review and edit the extracted data with real-time JSON synchronization and source text provenance.
5. Enforce mandatory name detection with unambiguous validation and manual entry fallback.
6. Persist private document submissions securely.
7. Notify administrators with review navigation links.
8. Support administrative review, remarks, approval, and rejection.
9. Project approved profiles into the public profiles feed while strictly keeping original documents and private fields confidential.

**Non-Negotiable Constraint:** No AI, LLMs, or external AI APIs are utilized in this phase. The architecture is modular so that deterministic parsers can be swapped for a schema-driven small language model (SLM) in future iterations without changing persistence, validation, or UI contracts.

---

## 2. Existing Repository Architecture Audit

### 2.1 Framework & Core Stack
- **Framework:** Next.js 15.1.11 (App Router, React 19, TypeScript 5).
- **Styling:** Pure CSS Modules with Yet Vast design tokens (`lib/tokens/tokens.css`).
- **Icons:** `lucide-react` (0.468.0).
- **Authentication:** Official `@yetvast/auth` (0.2.0) OAuth PKCE client with host-bound signed session cookies (`yv_alliance_session`) verified via HMAC-SHA256 (`lib/auth/session.ts`).
- **Authorization (RBAC):** Server-side role resolution (`lib/auth/rbac.ts`) using `YETVAST_APP_ADMIN_USER_IDS` to assign `ADMIN` or `MATCH_SEEKER`.
- **Database Abstraction:** `IProfileStore` (`lib/db/types.ts`) with dual implementations:
  - `FirestoreProfileStore` (`lib/db/firestore-store.ts`) using `firebase-admin` (14.5.1).
  - `InMemoryProfileStore` (`lib/db/in-memory-store.ts`) for local development and test isolation.
- **Client Access Policy:** `firestore.rules` closes all direct client-side read/write operations (`allow read, write: if false;`). All operations are performed exclusively via server-side API routes and Firebase Admin SDK.
- **Testing:** `vitest` (2.1.8) covering session tokens, profile ID generation, profile service invariants, and moderation workflows. All 22 tests currently pass.

### 2.2 Existing Biodata Schema
The existing authoritative schema is defined in `types/profile.ts`:
- **`ProfileRecord`**:
  - `profileId`: Server-generated immutable ID formatted as `FIRST5YYYYmmmDDHHmmxxx`.
  - `name`: Mandatory primary display name (trimmed, non-empty).
  - `details`: Array of `ProfileDetailItem` (`{ id: string, label: string, value: string }`).
  - `createdBy`, `createdByUserId`: Canonical creator metadata.
  - `creationSource`: `"MATCH_SEEKER"` | `"ADMIN"`.
  - `status`: `"PENDING"` | `"VERIFIED"` | `"IGNORED"`.
  - `tags`: e.g., `["Verified by Admin"]`, `["Added by Admin"]`.
  - `moderationHistory`: Array of `ModerationAuditEntry`.
  - `isDeleted`: Soft deletion flag.
- **Standard Detail Labels (from `ProfileForm.tsx`):**
  - Date of Birth, Gender, Occupation, Education, Qualification, College, Company, Location, Native Place, Languages, Interests, Family Background, Personal Description, and Custom Labels.

### 2.3 Relevant Existing Functionality
- `services/profile.service.ts`: Enforces one active profile per Match Seeker, creates/updates/deletes profiles, and generates collision-resistant IDs.
- `services/moderation.service.ts`: Admin status transitions (`VERIFY`, `IGNORE`, `STATUS_CHANGE`) with audit trails.
- `components/profile/ProfileForm.tsx`: Dynamic key-value detail rows with individual row locking and validation.
- `components/admin/AdminDashboard.tsx`: Moderation dashboard with metrics, search, filtering, and status management.

---

## 3. Gap Analysis & Missing Functionality

1. **Document Extraction Engine:**
   - No document upload or parsing capability exists in the repository.
   - Missing PDF parser (`pdfjs-dist`) for extracting embedded text.
   - Missing canvas rendering for scanned PDF pages.
   - Missing OCR library (`tesseract.js`) for images (JPEG, PNG) and scanned PDF fallback.
   - Missing multi-page extraction coordinator that handles mixed PDFs (digital + scanned).

2. **Deterministic Biodata Parser & Normalizer:**
   - No text-to-biodata parsing engine.
   - Missing regex and keyword pattern extractors for personal info (name, DOB, age, gender, marital status, nationality, religion, contact), education, and employment.
   - Missing date normalizer (YYYY-MM-DD vs. ambiguous confirmation).
   - Missing phone and text normalizers.
   - Missing extraction provenance tracker (`sourceText`, `pageNumber`, `confidence`).

3. **Mandatory Name Detection:**
   - Missing candidate name extractor.
   - Missing UI flow to handle "name missing" with mandatory manual entry and rejection of empty/invalid inputs.
   - Missing candidate disambiguation modal/prompt when multiple potential names exist.

4. **Upload & Review UI:**
   - Missing drag-and-drop document upload component with real progress stages (Uploaded -> Extracting -> Identifying -> Structuring -> Validating -> Ready).
   - Missing structured review form organized into logical sections (Personal, Education, Employment, Additional) with real-time JSON synchronization.
   - Missing optional raw JSON inspection view.

5. **Private Document Storage & Submission Lifecycle:**
   - No file upload persistence mechanism or storage abstraction.
   - Missing private storage for original uploaded documents (must remain private even after profile approval).
   - Missing `SubmissionRecord` or extended profile submission lifecycle (`draft` -> `pending_review` -> `approved` / `rejected`).

6. **Admin Notifications:**
   - No notification generation or notification repository.
   - Need secure, deduplicated administrator notifications on submission with subject name, submission ID, user reference, and direct review link.

7. **Public Profiles Feed:**
   - Currently, no public feed exists (`app/page.tsx` only offers sign-in or private profile editing).
   - Missing public profiles route (`/feed`), API endpoint (`/api/feed`), and database queries that project ONLY approved (`status == "VERIFIED"`) profiles with private fields (contact info, internal IDs, source documents) strictly stripped.

---

## 4. Proposed Implementation Approach

### Stage 1 — Foundation: Document Extraction Engine
- **Dependencies:** `pdfjs-dist` (PDF text extraction and canvas page rendering), `tesseract.js` (OCR for images and scanned pages).
- **Directory Layout:**
  ```text
  lib/document-processing/
    types.ts
    extraction/
      pdfExtractor.ts
      imageExtractor.ts
      scannedPdfExtractor.ts
      documentExtractor.ts
  ```
- **Workflow:**
  1. Detect MIME type and magic bytes (PDF vs. image).
  2. For PDFs: load via PDF.js; for each page, extract text content items.
  3. If text density >= threshold (e.g., 30 alphanumeric characters), record as `embedded_text`.
  4. If text density < threshold, render page viewport to HTML5 Canvas / OffscreenCanvas and pass image data to Tesseract OCR (`scannedPdfExtractor`).
  5. For images (PNG, JPEG): invoke Tesseract OCR directly with confidence reporting.
  6. Return structured `DocumentExtractionResult` with page-level text, method, and confidence.

### Stage 2 — Biodata Processing & Deterministic Parser
- **Directory Layout:**
  ```text
  lib/document-processing/
    parsing/
      biodataParser.ts
      educationParser.ts
      employmentParser.ts
    normalization/
      dateNormalizer.ts
      phoneNormalizer.ts
      textNormalizer.ts
    validation/
      biodataValidator.ts
      nameValidator.ts
  ```
- **Parsing Strategy:**
  - Standard label regex matching (case-insensitive, accommodating colons, hyphens, and whitespace).
  - Multi-line section boundaries (Education, Qualifications, Employment, Work Experience, Personal Details).
  - Date normalization: unambiguous formats (`DD-MM-YYYY`, `YYYY-MM-DD`, `DD Month YYYY`) normalized; ambiguous formats (`03/04/2000`) flagged with `isAmbiguous: true`.
  - Name detection: scan candidate patterns (e.g., `Name:`, top lines, title cases); validate against length (2-100), Unicode character set (`\p{L}`), reject placeholder strings ("Biodata", "Resume", "Curriculum Vitae").
- **UI Components:**
  - `components/document/DocumentUploader.tsx`: Drag-and-drop, real stage tracking, progress indicators.
  - `components/document/BiodataReviewEditor.tsx`: Section-organized form (Personal, Education, Employment, Additional), live JSON synchronization, provenance tooltips, name disambiguation modal, JSON inspection tab.

### Stage 3 — Submission, Admin Approval & Public Feed
- **Persistence & Storage:**
  - `lib/storage/`: Document storage interface (`IDocumentStore`) supporting private bucket storage via Firebase Admin Storage or local private encrypted disk store (`data/private-documents/`).
  - `types/submission.ts`: Document submission record with lifecycle (`DRAFT` -> `PENDING_REVIEW` -> `APPROVED` / `REJECTED`), source document reference, review remarks, and reviewer metadata.
  - `services/submission.service.ts`: Handles creation, deduplication, admin notification generation, and approval transitions.
- **Notifications:**
  - `services/notification.service.ts` & `lib/db/notification-store.ts`: In-memory and Firestore stores for admin notifications, preventing duplicates by `submissionId`.
- **Public Feed:**
  - `app/feed/page.tsx` + `app/api/feed/route.ts`: Publicly accessible feed listing approved profiles.
  - Projection: Strips out private phone numbers, emails, user IDs, moderation history, and document references.
  - Backend enforcement: Queries filter strictly by `status == "VERIFIED"` and `isDeleted == false`.

### Stage 4 — Verification & Quality Gates
- Vitest unit tests for:
  - Document extraction (text PDF, scanned fallback mock, image OCR mock, corrupt/empty files).
  - Biodata parsing (various layouts, dates, education, employment, missing names, ambiguous dates).
  - Review form state synchronization and validation.
  - Submission service, admin approval/rejection, notification uniqueness, and public feed projection.
- Verification commands:
  - `cmd /c npm test`
  - `cmd /c npm run typecheck`
  - `cmd /c npm run lint`
  - `cmd /c npm run build`

---

## 5. Files Requiring Modification & Creation

| File Path | Action | Purpose |
|---|---|---|
| `package.json` | Modify | Add `pdfjs-dist`, `tesseract.js` |
| `types/document.ts` | Create | Extraction interfaces, page results, confidence |
| `types/biodata.ts` | Create | Structured biodata JSON interfaces, provenance, fields |
| `types/submission.ts` | Create | Document submission record and status lifecycle |
| `types/notification.ts` | Create | Admin and user notification types |
| `lib/document-processing/*` | Create | Extraction, parsing, normalization, validation modules |
| `lib/storage/*` | Create | Private document storage abstraction and implementations |
| `lib/db/types.ts` | Modify | Add submission and notification store methods |
| `lib/db/firestore-store.ts` | Modify | Implement submission, notification, and public feed queries |
| `lib/db/in-memory-store.ts` | Modify | Add in-memory support for submissions and notifications |
| `services/submission.service.ts` | Create | Submission creation, ownership, approval, and projection |
| `services/notification.service.ts` | Create | Notification dispatch and deduplication |
| `app/api/upload/route.ts` | Create | Private document upload handler |
| `app/api/submissions/route.ts` | Create | Submit, list user submissions |
| `app/api/submissions/[id]/route.ts` | Create | Read, update submission |
| `app/api/admin/submissions/route.ts` | Create | Admin review, approve, reject submissions |
| `app/api/feed/route.ts` | Create | Public profiles feed endpoint |
| `app/feed/page.tsx` | Create | Public profiles feed page |
| `components/document/*` | Create | Upload, extraction progress, review editor, JSON inspector |
| `components/admin/AdminDashboard.tsx` | Modify | Add submissions review tab and approval actions |
| `components/layout/Navbar.tsx` | Modify | Add link to public feed and document upload |
| `app/page.tsx` | Modify | Integrate document extraction workflow alongside manual entry |
| `tests/document-extraction.test.ts` | Create | Extraction tests |
| `tests/biodata-parser.test.ts` | Create | Deterministic parsing and normalizer tests |
| `tests/submission-service.test.ts` | Create | Submission lifecycle, admin approval, and feed tests |
| `docs/implementation/*` | Create | Implementation records complying with YVS standards |

---

## 6. Architectural Risks & Mitigations

1. **PDF.js Web Worker Resolution in Next.js 15:**
   - *Risk:* Loading the default PDF.js worker in Next.js bundlers can cause path/CORS issues.
   - *Mitigation:* Configure `GlobalWorkerOptions.workerSrc` using a bundled worker or local public asset path, with a synchronous fallback / legacy build where applicable.
2. **Tesseract.js Memory & Threading in Browser:**
   - *Risk:* Repeated worker creation creates memory leaks and thread exhaustion.
   - *Mitigation:* Implement worker reuse and lazy initialization with a singleton worker manager, terminating workers on unmount.
3. **Information Disclosure in Public Feed:**
   - *Risk:* Leaking private contact numbers, full address, or original uploaded documents.
   - *Mitigation:* Strong server-side projection stripping all sensitive labels (`Phone`, `Mobile`, `Email`, `Contact`, `Address`, `Document URL`) before sending to public clients.
4. **Self-Approval Tampering:**
   - *Risk:* Client sending `status: "VERIFIED"` or modifying other users' submissions.
   - *Mitigation:* Enforce role-based checks strictly via `assertAdmin()` in `ModerationService` and `SubmissionService`.

---

## 7. Execution Status & Completed Deliverables

### Stage 1 — Foundation: Complete
- [x] Repository audit and architecture documentation.
- [x] Evaluated and installed `pdfjs-dist` and `tesseract.js`.
- [x] Modular PDF extractor preserving page boundaries and layout (`pdfExtractor.ts`).
- [x] Scanned PDF fallback with 2x canvas rendering (`scannedPdfExtractor.ts`).
- [x] Image OCR extractor with confidence scores (`imageExtractor.ts`).
- [x] Thread-safe singleton OCR worker manager (`workerManager.ts`).
- [x] Document type detection from binary magic bytes (`documentExtractor.ts`).
- [x] Initial extraction unit tests (`tests/document-extraction.test.ts` - 10 tests passing).

### Stage 2 — Biodata Processing: Complete
- [x] Deterministic biodata parser (`biodataParser.ts`).
- [x] Explicit and header line name parser (`nameParser.ts`).
- [x] Degree, institution, and year parser (`educationParser.ts`).
- [x] Designation and employer parser (`employmentParser.ts`).
- [x] Unambiguous date normalizer and ambiguous date flagger (`dateNormalizer.ts`).
- [x] Phone number and email normalizer (`phoneNormalizer.ts`).
- [x] Mandatory name validator with Unicode support (`nameValidator.ts`).
- [x] Schema mapper projecting structured biodata to `CreateProfileInput` (`schemaMapper.ts`).
- [x] Biodata review and editing UI with live JSON synchronization (`BiodataReviewEditor.tsx`).
- [x] Interactive document uploader with progress stage stepper (`DocumentUploader.tsx`).
- [x] Unified profile workflow container supporting document extraction (`ProfileWorkflowContainer.tsx`).
- [x] Parser and normalizer unit tests (`tests/biodata-parser.test.ts` - 14 tests passing).

### Stage 3 — Submission & Publication: Complete
- [x] Private document filesystem storage (`LocalPrivateDocumentStorage` in `data/private-documents/`).
- [x] Storage security rules (`storage.rules`) denying direct client access.
- [x] Document submission store abstraction (`ISubmissionStore`) for Firestore and memory.
- [x] Admin notification store abstraction (`INotificationStore`) for Firestore and memory.
- [x] Submission service (`submissionService.ts`) enforcing one pending submission per Seeker.
- [x] Deduplicated administrator notification service (`notificationService.ts`).
- [x] Private document upload API endpoint (`POST /api/upload`).
- [x] Submissions API endpoints (`/api/submissions`, `/api/submissions/[submissionId]`).
- [x] Admin submissions moderation API endpoint (`/api/admin/submissions`).
- [x] Admin Dashboard extended with Document Submissions tab and review modal (`AdminDashboard.tsx`).
- [x] Public profiles feed API endpoint (`GET /api/feed`) projecting verified profiles.
- [x] Public profiles feed directory page (`app/feed/page.tsx`).
- [x] Submission lifecycle and feed tests (`tests/submission-service.test.ts` - 5 tests passing).

### Stage 4 — Final Verification: Complete
- [x] All 51 unit and integration tests passing (`vitest run`).
- [x] TypeScript static typecheck passing (`tsc --noEmit`).
- [x] Next.js linting passing with 0 warnings or errors (`next lint`).
- [x] Next.js production build passing with all 19 routes generated (`next build`).
- [x] Comprehensive implementation report generated (`VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md`).
- [x] Implementation record generated complying with Yet Vast standards (`docs/implementation/2026-11-26-document-extraction-biodata-processing.md`).
