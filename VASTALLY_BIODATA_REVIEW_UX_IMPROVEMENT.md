# VastAlly — Biodata Review UX Improvement, Source Label Preservation & Preview Report

**Date:** 2026-11-27  
**Scope:** Simplified 5-section review UI, original source label & source-order preservation, native date/time pickers, Preview mode, and backward-compatible JSON mapping  
**Status:** Implemented & Verified (`81/81` tests, `typecheck`, `lint`, and `next build` passing)

---

## 1. Existing Implementation Inspected

Before modifying the review interface and parser pipeline, the following files were inspected:
- **Schema & Ordering:** `types/biodata.ts`, `lib/document-processing/mapping/schemaMapper.ts`, `lib/document-processing/validation/biodataValidator.ts`
- **Parsing & Normalization:** `lib/document-processing/parsing/sectionParser.ts`, `nameParser.ts`, `educationParser.ts`, `employmentParser.ts`, `biodataParser.ts`, `lib/document-processing/normalization/dateNormalizer.ts`
- **Review & Admin UI:** `components/document/BiodataReviewEditor.tsx`, `components/document/DocumentProcessing.module.css`, `components/admin/AdminDashboard.tsx`
- **Persistence & Public Projection:** `lib/db/in-memory-store.ts`, `lib/db/firestore-store.ts`, `services/submission.service.ts`

Key gaps identified against the requested UX and data model:
1. `BiodataReviewEditor.tsx` exposed many fixed Personal Information inputs, separate Contact/Horoscope fields, a `Family Background (Summary)` textarea, and a `Personal Description / About Candidate` textarea.
2. `biodataParser.ts` normalized labels to fixed `PersonalInfo` property names (renaming `Birthplace`, `Contact No` -> `Phone`, and splitting `Religion/Caste` -> `Religion` + `Community`) and duplicated/reordered fields relative to the source document.
3. No `sourceOrder` metadata was tracked across Education, Employment, Family Details, and Additional Details, and no Preview mode existed to display a formatted matrimonial biodata document prior to submission.
4. Combined `Birth Date and Time` values were displayed only as text rather than native `<input type="date">` and `<input type="time">` controls.
5. `SENSITIVE_LABELS` in `in-memory-store.ts` and `firestore-store.ts` did not include `"contact no"` (since `Contact No` was previously renamed to `"Phone"`), which needed updating once `"Contact No"` was preserved verbatim.

---

## 2. UI Sections Changed

`components/document/BiodataReviewEditor.tsx` and `components/document/DocumentProcessing.module.css` were refactored to present **only five main sections** in Edit mode:
1. **Candidate Details (`1. Candidate Details`):** Single editable candidate identity field displaying the preserved source label (`biodata.candidateNameLabel`, e.g. `"Candidate Name"`, `"Full Name"`, `"Name"`) when explicitly labeled in the document, or `"Candidate Name"` when unlabeled (without forcing `"Full Name"`). Multiple-candidate confirmation and missing-name alerts remain intact.
2. **Education (`2. Education`):** Repeatable structured entries (`Qualification / Degree`, `Specialization / Major`, `University / Institution`, `Graduation Year`) with add/remove controls.
3. **Employment (`3. Employment`):** Repeatable structured entries (`Designation / Job Title`, `Company / Employer`, `Work Location`, `Experience Duration`) with add/remove controls.
4. **Family Details (`4. Family Details`):** Dynamic `[Label] [Value]` rows preserving original family labels (`Father's Name`, `Father's Occupation`, `Mother's Name`, `Mother's Occupation`, `Brother's Name`, `Brother's Occupation`, etc.) and original source order, with inline label/value editing and add/delete row controls.
5. **Additional Details (`5. Additional Details`):** Single dynamic `[Label] [Value]` section holding all other extracted information (date/time, birthplace, physical attributes, salary, horoscope, religion/caste, contact numbers, address, and unknown custom fields) in original document order, with label/value editing and add/delete row controls. Unclassified non-label lines (if any) are surfaced inline inside Section 5 for promotion or dismissal.

**Removed UI Elements:**
- Separate Personal Information section
- Separate Contact Details section
- Separate Horoscope section
- `Family Background (Summary)` textarea
- `Personal Description / About Candidate` textarea

---

## 3. JSON Model & Compatibility Changes

### `types/biodata.ts`
- Added `candidateNameLabel?: string` on `StructuredBiodata`.
- Added `sourceOrder?: number` on `EducationEntry`, `EmploymentEntry`, `FamilyDetailEntry`, `AdditionalDetailEntry`, and `UnclassifiedBiodataItem`.
- Added `AdditionalDetailEntry` (`id`, `label`, `value`, `sourceOrder`, `fieldKind?: "text" | "date" | "time" | "date_time"`, `dateValue?`, `timeValue?`, `isAmbiguous?`, `originalValue?`) and `StructuredBiodata.additionalDetails?: AdditionalDetailEntry[]`.
- Removed field duplication in `parseBiodata()`: newly parsed outputs keep `personalInfo: { fullName }` minimal and store all dynamic attributes in `additionalDetails` without duplicating data across `personalInfo.*` properties.

### Backward Compatibility (`biodataOrdering.ts`, `schemaMapper.ts`, `AdminDashboard.tsx`, Stores)
- `lib/document-processing/mapping/biodataOrdering.ts`: Added `deriveAdditionalDetailsFromLegacyPersonalInfo()` so pre-existing persisted Firestore submissions (which lack `additionalDetails`) continue to render in `BiodataReviewEditor`, `BiodataPreview`, `AdminDashboard`, and `mapBiodataToProfileInput` without database migration.
- `lib/document-processing/mapping/schemaMapper.ts`: Preserves original labels and `sourceOrder` for new records while retaining the legacy `personalInfo` fallback for older submissions.
- `lib/db/in-memory-store.ts` & `lib/db/firestore-store.ts`: Expanded `SENSITIVE_LABELS` with `"contact no"`, `"contact no."`, `"contact numbers"`, `"phone no"`, `"phone number"`, `"mobile no"`, `"mobile number"`, `"telephone"`, and address variants so preserved labels such as `"Contact No"` and `"Address"` remain strictly excluded from public feed projections.

---

## 4. Source-Order Preservation & OCR Fix

- `lib/document-processing/parsing/sectionParser.ts`: Assigns monotonically increasing `sourceOrder` to every parsed item in document sequence and adds a targeted OCR separator fix for `/^(Address)\s+[H|!]\s+([A-Z0-9].+)$/i` so `"Address H Pentagon, Washington DC, USA"` is extracted as `label: "Address"`, `value: "Pentagon, Washington DC, USA"` without altering the address content.
- `educationParser.ts`, `employmentParser.ts`, and `biodataParser.ts`: Propagate `sourceOrder` onto all extracted entries and normalize body `sourceOrder` to contiguous `1..N` across all extracted items. On the John Smith fixture, items preserve exact source order `1..19` (`Birth Date and Time` through `Address`).
- `buildOrderedPreviewItems(biodata)` merges Education, Employment, Family Details, and Additional Details and sorts stably by `sourceOrder` so Preview reproduces the exact document sequence.

---

## 5. Date & Time Input Implementation

- `lib/document-processing/normalization/dateNormalizer.ts`: Added `to24HourTime`, `format24HourTo12Hour`, `formatIsoDateToReadable`, and `formatDateAndTimeDisplay`.
- For `"Birth Date and Time: 27th July 1997, 10:43pm"`, `parseBiodata` creates an `AdditionalDetailEntry` with `label: "Birth Date and Time"`, `fieldKind: "date_time"`, `dateValue: "1997-07-27"`, `timeValue: "22:43"`, `isAmbiguous: false`, `originalValue: "27th July 1997, 10:43pm"`, and serialized `value: "27 July 1997, 10:43 PM"`.
- `BiodataReviewEditor.tsx` renders native `<input type="date">` and `<input type="time">` controls alongside the editable original label. Ambiguous dates (e.g. `03/04/1995`) are **not** silently normalized into `input type="date"`; they render a text confirmation input with an ambiguity warning until an unambiguous `YYYY-MM-DD` date is entered.
- Pure state helpers in `lib/document-processing/mapping/biodataEditorState.ts` (`updateAdditionalDateEntry`, `updateAdditionalTimeEntry`, `confirmAmbiguousDateEntry`, `prepareBiodataSubmissionPayload`) synchronize date/time edits directly onto the single authoritative `biodata` JSON state.

---

## 6. Preview Functionality

- Added `components/document/BiodataPreview.tsx` and **Preview** action buttons in both the top toolbar and bottom footer of `BiodataReviewEditor.tsx`.
- Preview reads directly from the single authoritative `biodata` React state (no duplicate copy of form state) and never auto-submits.
- Displays a clean matrimonial biodata layout (`Candidate Bio-Data` banner with candidate name, followed by all populated fields in original `sourceOrder`), hiding empty fields, internal IDs, provenance badges, and extraction diagnostics.
- Provides **Back to Edit** (preserving all edits without loss) and **Submit Biodata** (executing validation and submitting the exact same authoritative JSON payload).

---

## 7. Regression Tests & Build Results

### Test Suite Coverage
Updated and added tests across:
- `tests/biodata-parser.test.ts` (18 tests): source label preservation (`Full Name`, `Candidate Name`, unlabeled), `"Address H Pentagon"` OCR separator fix, exact `1..19` source ordering on the John Smith fixture, date/time normalization and ambiguity handling, multiple phone numbers, multi-education/employment, and unclassified lines.
- `tests/biodata-review-ui.test.ts` (5 tests): 5-section structure, absence of removed sections/fields, native `type="date"` (`1997-07-27`) and `type="time"` (`22:43`) inputs, Preview source ordering (`1..19`) with no internal diagnostics, and Edit -> Date/Time/Family/Additional edit -> Preview -> Back to Edit -> Submission payload state synchronization.
- `tests/document-extraction.test.ts` (14 tests): PDF extraction + John Smith parsing + mapping.
- `tests/submission-service.test.ts` (9 tests): Legacy `validBiodata` Firestore compatibility and John Smith submission -> approval -> private store preservation + public feed stripping (`Contact No`, `Address`, `Phone`, `Email`).

### Verification Results
| Command | Result |
|---|---|
| `npm test` (`vitest run`) | **10 test files, 81 tests passed (`0` failed)** in `3.34s` |
| `npm run typecheck` (`tsc --noEmit`) | **Exit code 0 (clean)** |
| `npm run lint` (`next lint`) | **Exit code 0 (`No ESLint warnings or errors`)** |
| `npm run build` (`next build`) | **Exit code 0 (`Compiled successfully`, 19/19 routes built)** |

---

## 8. Remaining Limitations

1. **Authenticated Browser E2E Upload:** Because `/` requires a live `Yet Vast Auth` (`auth.yetvast.com`) OAuth session, interactive browser clicks and mobile viewport date/time picker rendering against a live session were not executed locally without OAuth credentials; UI rendering and state synchronization were verified via React server rendering (`renderToStaticMarkup`) and pure state-transition tests in Vitest.
2. **Custom Sensitive Labels Added Manually:** Known sensitive contact/address labels (`Contact No`, `Phone`, `Mobile`, `Email`, `Address` and common variants) are stripped from public feed projections; manually entered novel labels such as `"WhatsApp"` or `"Father's Phone"` are not matched by exact `SENSITIVE_LABELS` entries unless added to the store filter.
