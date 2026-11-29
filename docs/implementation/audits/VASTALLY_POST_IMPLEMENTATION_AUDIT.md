# VastAlly — Post-Implementation Technical Audit Report

**Date:** 2026-11-26  
**Auditor:** Antigravity AI Engineering Assistant (Google DeepMind)  
**System:** VastAlliance (VastAlly V0) — Document-to-Biodata Extraction & Administrative Moderation Workflow  
**Repository:** `YetVastSolutions/vastally`

---

## 1. Executive Summary

This rigorous second-pass technical audit was conducted on the document extraction, deterministic parsing, document storage, administrative review, notification delivery, and public feed projection systems implemented in VastAlly.

The audit examined actual code execution and invariants, identifying and fixing five confirmed defects without rewriting the system or introducing unrequested features. All 4 production quality gates (`npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`) were verified and passed completely.

---

## 2. Confirmed Defects and Implemented Fixes

| # | Component | Defect Discovered | Severity | Resolution Implemented |
|---|---|---|---|---|
| 1 | Document Storage | `LocalPrivateDocumentStorage` wrote files strictly to `data/private-documents/` on the local disk. In serverless hosting (e.g. Vercel) or container restarts, stored files would be lost. | High (Deployment & Persistence) | Implemented `FirebasePrivateDocumentStorage` (`lib/storage/firebase-storage.ts`) using Google Cloud / Firebase Storage bucket with private ACLs. Wired `getDocumentStorage()` in `lib/storage/index.ts` to automatically select Firebase Storage in production or when `FIREBASE_STORAGE_BUCKET` is configured. |
| 2 | Private Document Access | No secure endpoint existed for administrators or submitters to view/download original uploaded PDF/images once stored. Reviewers could not inspect source documents. | Medium (Functional & Security) | Implemented `GET /api/submissions/[submissionId]/document` with strict session authentication and RBAC checks (`user.role === 'ADMIN' \|\| submission.userId === user.yvUserId`), sending private no-cache headers (`Cache-Control: private, no-store`). |
| 3 | Notification Delivery Gap | Submissions created an `AdminNotification`, but no endpoint existed for admins to retrieve or acknowledge them (`GET/POST /api/admin/notifications`), and submitters received no notification upon approval or rejection. | High (Functional UX) | Created `UserNotification` model, added store methods (`saveUserNotification`, `listUserNotifications`, `markUserNotificationAsRead`) in both in-memory and Firestore stores. Added `/api/admin/notifications` and `/api/notifications` routes. Updated `submissionService.reviewSubmission` to automatically deliver status notifications with reviewer remarks. Integrated notifications into `AdminDashboard.tsx` and `ProfileWorkflowContainer.tsx`. |
| 4 | Schema Mapping Data Loss | `mapBiodataToProfileInput` in `lib/document-processing/mapping/schemaMapper.ts` extracted `phone`, `email`, and `age` during parsing, but omitted them when mapping to `ProfileRecord.details`, silently discarding them upon profile creation. | Medium (Data Integrity) | Added `Phone`, `Email`, and `Age` mapping into `details`. Verified that `projectPublicProfile` strips `Phone` and `Email` from public feed while preserving them in internal profile records. |
| 5 | PDF.js Worker Configuration | `pdfjs.GlobalWorkerOptions.workerSrc` relied on a hardcoded string without fallback handling or version synchronization. | Low (Browser Resilience) | Updated `pdfExtractor.ts` to dynamically resolve worker version from `pdfjs.version` and ensure robust initialization. |

---

## 3. Detailed Audit Findings by Dimension

### 3.1 Document Extraction Audit
- **PDF.js Text Extraction:** Verified in `lib/document-processing/extraction/pdfExtractor.ts`. The extractor parses PDF byte streams, evaluates page text content items, reconstructs layout using vertical displacement calculations, and preserves page boundaries (`--- Page X ---`).
- **Scanned PDF Fallback:** Pages with fewer than 25 characters of meaningful text automatically fall back to canvas rendering via `scannedPdfExtractor.ts` and OCR recognition.
- **Tesseract.js OCR:** OCR runs via `lib/document-processing/extraction/imageExtractor.ts` and `workerManager.ts`. Worker lifecycle is managed with a shared singleton worker, avoiding thread exhaustion and memory leaks.
- **Format & Corrupt File Handling:** Verified via unit tests that empty byte arrays, unknown headers (e.g. DOCX/ZIP), and corrupt PDF streams are intercepted with descriptive, non-fatal error messages.

### 3.2 Biodata Parsing Audit
- **Deterministic Extraction:** Implemented using label-based anchor detection, regex, and keyword matching. No LLMs or external AI APIs are invoked.
- **Candidate Name Detection:** `nameParser.ts` scores candidates using label proximity, structural positioning (lines 1-5), casing heuristics, honorific stripping, and exclusion of institution/company keywords.
- **Missing Name Handling:** When no candidate achieves confidence $\ge 0.60$, `fullName` is set to empty and provenance marks the field as `missing`, triggering mandatory manual name entry in `BiodataReviewEditor.tsx`.
- **Date Normalization:** `dateNormalizer.ts` normalizes ISO, DD/MM/YYYY, and text dates (`15 Aug 1995`). Ambiguous numeric dates (`05/06/1995`) flag `dobIsAmbiguous: true` for user verification.
- **User-Edit Provenance:** When a user modifies an extracted field in `BiodataReviewEditor.tsx`, the field's provenance is tagged as `user_modified` or `user_entered`.

### 3.3 Storage and Firestore Audit
- **Storage Strategy:** Dual-mode storage architecture:
  - *Local Development / Testing:* `LocalPrivateDocumentStorage` persists files outside the web root (`data/private-documents/`) with random hex keys and sidecar metadata JSON. Directory traversal attempts are sanitized using `path.basename`.
  - *Production:* `FirebasePrivateDocumentStorage` uploads to private Google Cloud Storage buckets (`private_documents/{userId}/{timestamp}_{hex}.ext`) with `private: true` ACL.
- **Firestore Collections:**
  - `document_submissions`: Complete submission records with raw biodata JSON and audit timestamps.
  - `admin_notifications`: Pending review alerts with deduplication by `submissionId`.
  - `user_notifications`: Approval/rejection outcomes delivered to submitters with admin remarks.
  - `profiles`: Authoritative candidate profile records.
- **Document Ownership & Idempotency:** Duplicate pending submissions for Match Seekers are blocked at the service layer (`hasActivePendingSubmission`).

### 3.4 API and Authorization Audit
- `/api/upload`: Requires authenticated session. Enforces 15 MB limit and MIME validation (`application/pdf`, `image/jpeg`, `image/png`).
- `/api/submissions`: Requires authenticated session. Validates biodata schema with Zod, blocks duplicate pending submissions for seekers, and persists document reference.
- `/api/submissions/[submissionId]`: Enforces ownership check: regular users can only fetch their own submissions (`user.yvUserId === submission.userId`); administrators can view any submission.
- `/api/submissions/[submissionId]/document`: Enforces ownership or admin role. Streams binary payload with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- `/api/admin/submissions`: Protected by `assertAdmin(user)`. Regular users receive HTTP 403. Review actions support `APPROVE` and `REJECT` with audit logging.
- `/api/admin/notifications`: Protected by `assertAdmin(user)`. Lists admin alerts and marks them read.
- `/api/notifications`: Requires authenticated session. Users can only view and acknowledge their own status notifications.
- `/api/feed`: Open public feed with pagination and search.

### 3.5 Admin & User Notifications Audit
- Submissions create an `AdminNotification` record and verify deduplication via `hasNotificationForSubmission`.
- Admins can query all pending notifications via `GET /api/admin/notifications` and mark them read via `POST /api/admin/notifications`.
- `AdminDashboard.tsx` displays an unread notification count badge and alerts for pending submissions.
- When an admin reviews a submission:
  - On `APPROVE`: Submitter receives a `UserNotification` indicating verification and publishing, including the generated `profileId` and admin remarks.
  - On `REJECT`: Submitter receives a `UserNotification` explaining the rejection reasons.
- `ProfileWorkflowContainer.tsx` queries `/api/notifications` and displays dismissible status cards.

### 3.6 Public Profile Privacy & Projection Audit
- Only approved profiles (`status: "VERIFIED"`, `isDeleted: false`) appear in `listPublicProfiles` / `/api/feed`.
- Sensitive contact information (`phone`, `mobile`, `contact`, `email`, `e-mail`, `address`, `document url`, `storage path`) is stripped by `projectPublicProfile`.
- Verified badge `"Verified by Admin"` is permanently attached to tags upon approval.
- Unpublishing, suspending, or deleting a profile (`isDeleted: true` or non-`VERIFIED` status) immediately excludes it from the public feed.

---

## 4. Test Suite and Verification Results

### 4.1 Automated Test Suites Executed (`npm test`)
```
> vastalliance@0.1.0 test
> vitest run

 RUN  v2.1.9 C:/Users/yviyv/yvscodes/YetVastSolutions/vastally

 ✓ tests/profile-id.test.ts (7 tests) 29ms
 ✓ tests/auth-session.test.ts (4 tests) 16ms
 ✓ tests/biodata-parser.test.ts (14 tests) 50ms
 ✓ tests/document-extraction.test.ts (12 tests) 284ms
 ✓ tests/profile-service.test.ts (8 tests) 23ms
 ✓ tests/moderation-service.test.ts (3 tests) 15ms
 ✓ tests/submission-service.test.ts (8 tests) 144ms

 Test Files  7 passed (7)
      Tests  56 passed (56)
   Duration  3.01s
```

### 4.2 Static Typecheck (`npm run typecheck`)
```
> vastalliance@0.1.0 typecheck
> tsc --noEmit
Exit code: 0 (No type errors)
```

### 4.3 Code Linter (`npm run lint`)
```
> vastalliance@0.1.0 lint
> next lint

✔ No ESLint warnings or errors
Exit code: 0
```

### 4.4 Production Build (`npm run build`)
```
> vastalliance@0.1.0 build
> next build

   ▲ Next.js 15.1.11
   Creating an optimized production build ...
 ✓ Compiled successfully
   Linting and checking validity of types ...
   Collecting page data ...
 ✓ Generating static pages (21/21)
   Finalizing page optimization ...
   Collecting build traces ...

All 21 routes compiled and optimized.
Exit code: 0
```

---

## 5. Remaining Risks and Recommendations

1. **OCR Processing Time in Browser:** Tesseract.js in Web Worker executes client-side. Large high-resolution scanned images (> 5 MB) may take 5–15 seconds depending on user CPU. The extraction progress bar in `DocumentUploader.tsx` mitigates UX frustration.
2. **Ambiguous OCR Layouts:** Deterministic regex parsing is inherently layout-sensitive. Complex multi-column tabular resumes may misalign text blocks. The mandatory review UI (`BiodataReviewEditor.tsx`) is critical and correctly allows users to inspect and correct all fields prior to submission.
3. **Firebase Storage CORS:** When configuring Firebase Storage for production deployment, ensure the GCS bucket has CORS configured for your frontend domain if direct client uploads are used in future revisions.
