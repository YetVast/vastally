# VastAlly — Document Extraction & Biodata Processing Implementation Report

**Standard ID:** YVA-IMPL-2026-DOC-001  
**Product:** VastAlliance (`vastally`)  
**Parent Umbrella:** Yet Vast Solutions (YVS)  
**Date:** 2026-11-26  
**Status:** Implemented & Verified  

---

## 1. Existing Architecture Discovered

During the initial repository audit, the following architectural foundations and invariants were established:
- **Framework & Runtime:** Next.js 15.1.11 (App Router), React 19, TypeScript 5, Node.js (>=20.9.0).
- **Design System:** Pure CSS Modules + Canonical Yet Vast design tokens (`lib/tokens/tokens.css`) without Tailwind CSS or heavy utility frameworks.
- **Iconography:** `lucide-react` (0.468.0).
- **Authentication:** Official `@yetvast/auth` (0.2.0) OAuth PKCE client with host-bound signed session cookies (`yv_alliance_session`) verified via HMAC-SHA256 (`lib/auth/session.ts`).
- **Authorization & RBAC:** Server-side role resolution (`lib/auth/rbac.ts`) comparing canonical `yvUserId` against server-only `YETVAST_APP_ADMIN_USER_IDS` to assign `ADMIN` or `MATCH_SEEKER`.
- **Database Architecture:** `IProfileStore` interface (`lib/db/types.ts`) with dual implementations:
  - `FirestoreProfileStore` (`lib/db/firestore-store.ts`) using `firebase-admin` (14.5.1).
  - `InMemoryProfileStore` (`lib/db/in-memory-store.ts`) for local development and test isolation.
- **Client Access Policy:** `firestore.rules` completely forbids direct client-side reads and writes (`allow read, write: if false;`). All mutations and queries are executed strictly via the Next.js server authority.
- **Biodata Schema:** Defined in `types/profile.ts` (`ProfileRecord`) with immutable ID `FIRST5YYYYmmmDDHHmmxxx`, mandatory `name`, and extensible text detail items `ProfileDetailItem[]` (`{ id, label, value }`). Standard labels include Date of Birth, Gender, Occupation, Education, College, Company, Location, Native Place, Languages, Interests, Family Background, Personal Description, and Custom Labels.

---

## 2. Implemented Architecture

A modular, four-stage document extraction, biodata parsing, private persistence, and public feed publication pipeline was implemented without introducing any AI, LLMs, or external AI APIs:

```
[Uploaded Document: PDF, JPEG, PNG]
               │
               ▼
┌──────────────────────────────────────────────┐
│       Modular Document Extraction            │
│  - pdfExtractor: PDF.js embedded text        │
│  - scannedPdfExtractor: Canvas render + OCR  │
│  - imageExtractor: Tesseract.js image OCR    │
│  - workerManager: OCR worker pooling         │
└──────────────────────┬───────────────────────┘
                       │ DocumentExtractionResult
                       ▼
┌──────────────────────────────────────────────┐
│        Deterministic Biodata Parser          │
│  - nameParser: Explicit labels & top lines   │
│  - educationParser: Degrees, insts, years    │
│  - employmentParser: Designations & cos      │
│  - normalizers: dateNormalizer, phone, text  │
│  - nameValidator: Mandatory name rules       │
└──────────────────────┬───────────────────────┘
                       │ StructuredBiodata (Authoritative JSON)
                       ▼
┌──────────────────────────────────────────────┐
│      User Review & Editing Interface         │
│  - Real-time JSON synchronization            │
│  - Name disambiguation / manual entry        │
│  - Provenance tagging (extracted/modified)   │
│  - Optional JSON inspector                   │
└──────────────────────┬───────────────────────┘
                       │ Confirmed Biodata + Document File
                       ▼
┌──────────────────────────────────────────────┐
│   Private Persistence & Admin Notification   │
│  - /api/upload: Private document storage     │
│  - /api/submissions: Firestore submission    │
│  - Deduplicated admin notification created   │
└──────────────────────┬───────────────────────┘
                       │ Admin Review
                       ▼
┌──────────────────────────────────────────────┐
│   Admin Moderation & Public Feed Projection  │
│  - AdminDashboard: Submissions review tab    │
│  - Approval publishes profile to /feed       │
│  - Contact info & source docs stripped       │
│  - Storage rules keep source docs private    │
└──────────────────────────────────────────────┘
```

---

## 3. Dependencies Added

The following open-source JavaScript/TypeScript libraries were added:
- `pdfjs-dist` (`^6.5.438`): Extensively used for PDF document parsing, page-by-page text item layout reconstruction, and viewport rendering for scanned documents.
- `tesseract.js` (`^7.0.0`): Employed for optical character recognition (OCR) of JPEG and PNG images, as well as scanned PDF pages that lack embedded digital text.

---

## 4. Module Implementations

### 4.1 Document Extraction Engine (`lib/document-processing/extraction/`)
- `documentExtractor.ts`: Inspects file binary signatures (magic bytes `%PDF-`, PNG `\x89PNG`, JPEG `\xFF\xD8\xFF`) to detect true format, dispatches extraction, and coordinates progress reporting.
- `pdfExtractor.ts`: Extracts embedded digital text via PDF.js. For pages with fewer than 25 meaningful alphanumeric characters, triggers fallback rendering to canvas and OCR. Supports mixed PDFs with both digital and scanned pages, preserving page boundaries.
- `scannedPdfExtractor.ts`: Renders unreadable PDF pages at 2x viewport scale onto an HTML canvas and feeds image data to Tesseract.js.
- `imageExtractor.ts`: Performs OCR on JPEG and PNG images using Tesseract.js, calculating confidence scores.
- `workerManager.ts`: Manages lazy initialization and pooling of Tesseract workers to avoid thread exhaustion and memory leakage.

### 4.2 Deterministic Parsing & Normalization (`lib/document-processing/`)
- `parsing/nameParser.ts`: Scans explicit labels (`Name:`, `Full Name:`, `Candidate Name:`, `Biodata of:`) and examines top header lines. Extracts deduplicated candidate names.
- `parsing/educationParser.ts`: Recognizes degree abbreviations (B.Tech, M.Tech, MBA, MCA, MBBS, etc.), institutions (University, College, Institute, IIT, NIT), graduation years, and specializations.
- `parsing/employmentParser.ts`: Recognizes job titles/designations sorted by specificity (e.g., `Senior Software Engineer` before `Software Engineer`), employers (Pvt Ltd, Ltd, Corp, Technologies, etc.), and duration.
- `parsing/biodataParser.ts`: Coordinates personal info parsing (DOB, age, gender, marital status, nationality, religion, caste, phone, email, location, native place, languages, family background, description, custom fields) and attaches field provenance records.
- `normalization/dateNormalizer.ts`: Normalizes unambiguous formats (`YYYY-MM-DD`, `DD Month YYYY`, `DD-MM-YYYY` when day > 12) and flags ambiguous numeric formats (`03/04/1995`) with `isAmbiguous: true` for user confirmation.
- `normalization/phoneNormalizer.ts`: Normalizes phone numbers with country codes and validates email formatting.
- `normalization/textNormalizer.ts`: Cleans zero-width spaces, collapses horizontal whitespace, and standardizes Unicode normalization (NFC).
- `validation/nameValidator.ts`: Strictly enforces mandatory candidate name rules: rejects empty/whitespace strings, enforces length (2-100), supports Unicode letters/marks (`\p{L}\p{M}`), and rejects placeholder document titles ("Biodata", "Resume").
- `validation/biodataValidator.ts`: Validates entire structured biodata payload, producing error and warning lists.
- `mapping/schemaMapper.ts`: Converts `StructuredBiodata` into `CreateProfileInput` (`{ name, details: ProfileDetailItem[] }`), reusing VastAlliance's standard profile detail labels.

### 4.3 User Review & Editing UI (`components/document/`)
- `DocumentUploader.tsx`: Drag-and-drop document upload with format & size validation, file preview, removal, and real progress stages (Uploaded -> Extracting -> Identifying -> Structuring -> Validating -> Ready).
- `BiodataReviewEditor.tsx`: Organized into logical sections (Personal, Education, Employment, Family & Additional). Features:
  - Missing name mandatory notice and manual entry field.
  - Multiple candidate names selection banner.
  - Real-time JSON state synchronization with every form modification.
  - Extraction provenance badges (`[Extracted]`, `[Modified]`, `[Entered]`).
  - Optional raw JSON inspector with copy functionality.
- `ProfileWorkflowContainer.tsx`: Provides seamless tab switching between "Upload Document (PDF / Image)" and "Manual Form Entry", displaying pending review notices.

### 4.4 Private Storage, Submissions & Admin Moderation
- `lib/storage/`: `IDocumentStorage` interface with `LocalPrivateDocumentStorage` storing files outside the public directory (`data/private-documents/`) with random hashed keys and metadata.
- `types/submission.ts` & `services/submission.service.ts`: Manages `DocumentSubmissionRecord` lifecycle (`DRAFT` -> `PENDING_REVIEW` -> `APPROVED` / `REJECTED`). Enforces that Match Seekers cannot submit multiple active pending submissions.
- `services/notification.service.ts`: Deduplicated administrator notification generation with subject name, submission ID, user reference, and direct review link.
- `components/admin/AdminDashboard.tsx`: Extended with a "Document Submissions" tab, submissions filter toolbar, submissions table, and Review Submission Modal supporting remarks, approval, and rejection.
- `storage.rules`: Configured to deny all direct client-side read/write access to uploaded documents.

### 4.5 Public Profiles Feed (`app/feed/`)
- `app/api/feed/route.ts`: Public endpoint executing `listPublicProfiles`.
- Backend enforcement: Queries strictly return `status === "VERIFIED"` and `isDeleted === false` profiles.
- Privacy Projection: Strips out private phone numbers, emails, addresses, storage paths, and moderation audit trails.
- `app/feed/page.tsx`: Publicly accessible directory with search, profile cards with detail items, and pagination.

---

## 5. Verification & Test Results

All quality gates and test suites were executed:
- **Unit & Integration Tests (`vitest run`):**
  - `tests/profile-id.test.ts` (7 tests passed)
  - `tests/auth-session.test.ts` (4 tests passed)
  - `tests/profile-service.test.ts` (8 tests passed)
  - `tests/moderation-service.test.ts` (3 tests passed)
  - `tests/document-extraction.test.ts` (10 tests passed)
  - `tests/biodata-parser.test.ts` (14 tests passed)
  - `tests/submission-service.test.ts` (5 tests passed)
  - **Total: 51 tests passed (100% pass rate).**
- **TypeScript Typecheck (`tsc --noEmit`):** 0 errors.
- **Next.js Lint (`next lint`):** 0 warnings or errors.
- **Production Build (`next build`):** Success.

---

## 6. Known Limitations & Future Improvements

1. **OCR Worker Execution in Low-Memory Environments:** Client-side OCR requires significant CPU/memory during initial model download (~4MB). In low-bandwidth or memory-constrained mobile browsers, client-side extraction can be offloaded to a serverless worker pipeline.
2. **Small Language Model (SLM) Integration:** The parser architecture was intentionally decoupled so that `lib/document-processing/parsing/` can be swapped for an ONNX-runtime or local SLM without altering `BiodataReviewEditor`, `submissionService`, or `IProfileStore`.

---

## 7. Addendum (2026-12-25): Single-Profile & Bulk Biodata Ingestion Pipeline

The original document extraction implementation above remains preserved as historical record. On 2026-12-25, the pipeline was extended without adding new npm dependencies to power the redesigned **Add Profile** workflow (see [`../2026-12-25-add-profile-single-and-bulk-ingestion.md`](../2026-12-25-add-profile-single-and-bulk-ingestion.md)):

- **WEBP Magic-Byte Support:** `documentExtractor.ts` now detects `RIFF....WEBP` alongside PDF, PNG, and JPEG while keeping its `.docx` rejection contract for legacy callers unchanged.
- **Zero-Dependency OOXML Extractors (Server-Only):**
  - `lib/document-processing/extraction/zipReader.ts`: safe Node `zlib` ZIP reader with entry-count (200), per-entry (10 MB), total uncompressed (25 MB), and path-traversal guards.
  - `lib/document-processing/extraction/docxExtractor.ts`: extracts Word `.docx` headers, paragraphs, breaks, tabs, and 2-column tables (`Label: Value`); rejects legacy binary `.doc` (OLE2) cleanly.
  - `lib/document-processing/extraction/excelExtractor.ts`: extracts multi-sheet `.xlsx` rows (shared/inline strings, booleans, UTC Excel serial dates), skips empty/header-only rows, preserves unmapped columns, flags ambiguous header layouts, and rejects legacy binary `.xls` (OLE2) cleanly.
- **Multi-Profile Splitter:** `lib/document-processing/parsing/multiBiodataSplitter.ts` separates multi-candidate PDF/Word text using explicit horizontal rules, repeated biodata headings, or repeated distinct candidate-name labels while keeping single multi-page biodatas intact.
- **Server Orchestration & Draft Quarantine:** `lib/document-processing/extraction/serverIngestionExtractor.ts` and `services/profile-ingestion.service.ts` handle sequential extraction, temporary ID generation (`<bride|groom|biodata>_YYYYMMMDDHHmmssP`), private source storage via `IDocumentStorage.saveDocument`, deterministic idempotency keys, and `DRAFT` lifecycle persistence. Verified scanned PDFs in Node runtimes without `<canvas>` return `needsClientOcr: true` so the client reuses `pdfExtractor.ts` / `scannedPdfExtractor.ts` and resubmits OCR text.
