# VastAlly — Deterministic Biodata Parser Accuracy Report

**Date:** 2026-11-27  
**Scope:** Deterministic biodata parsing, normalization, schema mapping, validation, review UI, and admin review integration  
**Status:** Implemented and Verified (`84/84` tests, `typecheck`, `lint`, and production `next build` passing)

---

## 1. Executive Summary & Root Causes of Parsing Failures

Tracing the sample matrimonial biodata document through the pre-existing deterministic pipeline (`biodataParser.ts`, `nameParser.ts`, `nameValidator.ts`, `educationParser.ts`, `employmentParser.ts`, `dateNormalizer.ts`, `phoneNormalizer.ts`, `schemaMapper.ts`) revealed the exact root cause of every reported mapping error:

| # | Symptom Observed | Exact Root Cause in Existing Code |
|---|---|---|
| 1 | `"Bio-Data"` detected as primary candidate name instead of `"John Smith"` | `DISALLOWED_HEADER_WORDS` in `lib/document-processing/validation/nameValidator.ts` contained `"biodata"` and `"bio data"` (space-separated), **not** hyphenated `"bio-data"`. Because `validNameRegex` permits hyphens (`-`), `parseCandidateNames()` evaluated line 1 (`"Bio-Data"`) before `"John Smith"` and selected `"Bio-Data"` as `primaryName` (`candidates[0]`). |
| 2 | Family background truncated after `"Father's Name: Jack Daniels"` | `biodataParser.ts` matched `/(?:family\s*background\|family\s*details\|family)\s*[:\-]\s*([^\n\r]+)/i`. Because `\s*` consumed the newline after `"Family Background:"`, `([^\n\r]+)` captured only the single line `"Father's Name: Jack Daniels"` and discarded the remaining 5 lines. |
| 3 | Employment designation truncated (`"Software Engineer"` instead of `"Software Engineer - Team Lead"`) | `employmentParser.ts` iterated over `DESIGNATION_KEYWORDS`, matched `"software engineer"`, and replaced the full designation string with the title-cased keyword (`"Software Engineer"`), discarding `" - Team Lead"`. |
| 4 | Employer and work location missing (`MayTech India Private Limited`, `Hyderabad`) | `employmentParser.ts` operated line-by-line without multi-line continuation handling, so line 2 (`"MayTech India Private limited, Hyderabad"`) had no `Occupation:` label and was skipped. Additionally, `EMPLOYER_REGEX` lacked `"Private limited"` and `EmploymentEntry` had no `location` field. |
| 5 | Birth date and birth time not extracted (`"27th July 1997, 10:43pm"`) | `biodataParser.ts` looked only for `date of birth \| dob \| birth date \| born on` followed immediately by `:`/`-`, failing to match `"Birth Date and Time:"`. Furthermore, `dateNormalizer.ts` did not handle ordinal day suffixes (`27th`) and had no birth-time separation logic. |
| 6 | Birthplace (`"Kuala Lumpur, Malaysia"`) not extracted | `biodataParser.ts` matched `place of birth` (into `nativePlace`), omitting `birthplace` / `birth place`, and `PersonalInfo` lacked a dedicated `birthPlace` property. |
| 7 | Salary, complexion, Star, Gothram lost; `Religion/Caste: Hindu/Kapu` mis-mapped to `"community": "Hindu/Kapu"` | `customAttributes` only checked `Height`, `Diet`, `Blood Group`, `Gotra` (not `Gothram`), `Rashi`, and `Interests`. `Salary`, `Complexion`, and `Star` had no matchers, and `Religion/Caste` matched the `caste` regex directly without splitting religion vs caste. |
| 8 | Two contact numbers reduced to one (`"+10911922933"` only) | `biodataParser.ts` matched phone with `[+]?[\d\s\-().]{8,20}`, stopping at the comma before `+17611711811`. `phoneNormalizer.ts` only normalized a single number and `PersonalInfo` lacked a `phones` array. |
| 9 | `"personalDescription": "Data"` | `biodataParser.ts` matched `/(?:about\s*me\|...\|bio)\s*[:\-]\s*([^\n\r]+)/i` against the first line `"Bio-Data"`, interpreting `"Bio"` as the label, `"-"` as the separator, and `"Data"` as the value. |
| 10 | Unmapped label-value pairs silently discarded; `rawExtractedText` normalized; invented numeric confidences (`95`, `90`, `85`, `80`, `60`) | There was no section-aware parser or generic label-value preservation pass, `rawExtractedText` stored `normalizeText(rawText)` rather than `rawText`, and provenance used arbitrary uncalibrated percentage integers. |

---

## 2. Parser Changes

### 2.1 Section-Aware Document Segmentation (`lib/document-processing/parsing/sectionParser.ts` — Created)
- Implemented `parseSectionBlocks(text)` to segment documents into typed sections (`header`, `personal`, `education`, `employment`, `horoscope`, `family`, `contact`, `about`, `additional`, `custom`) using standalone section headings.
- Added `isDocumentTitle(line)` to skip document titles (`Bio-Data`, `Biodata`, `Marriage Biodata`, `Matrimonial Biodata`, `Resume`, `CV`, `Curriculum Vitae`, `Personal Profile`, `Profile`).
- Added `tryParseLabelValue(rawLine)` supporting `Label: Value`, spaced `KnownLabel - Value` / `=`, OCR `KnownLabel ; Value`, and pipe-separated multi-column lines (`Label1: Val1 | Label2: Val2`), while protecting hyphenated titles (`Bio-Data`, `Software Engineer - Team Lead`) from false splitting.
- Added multi-line continuation merging (for comma/punctuation-terminated values, `Occupation:`, `Address:`, `About`, `Education`, etc.) and page boundary tracking (`--- Page N ---`).

### 2.2 Candidate Name Detection & Exclusion (`nameValidator.ts`, `nameParser.ts`)
- Updated `nameValidator.ts` with `normalizeHeaderComparison` and `isDisallowedDocumentTitleOrHeading`, rejecting hyphenated/decorated titles (`Bio-Data`, `Bio - Data`, `Marriage Bio-Data`, `Resume`, `CV`, `Curriculum Vitae`, `Personal Profile`, `Profile`) and section headings (`Personal Details`, `Family Background`, etc.).
- Updated `nameParser.ts` (`parseCandidateNamesFromStructure`) to prioritize explicit candidate name labels outside family/contact/education/employment sections, fall back to header-section lines only when explicit candidate labels are absent, filter out family member names and metadata/role hints, and flag `requiresConfirmation: true` when multiple genuinely plausible candidate names exist.

### 2.3 Normalization Improvements (`dateNormalizer.ts`, `phoneNormalizer.ts`, `textNormalizer.ts`)
- `dateNormalizer.ts`: Added ordinal day suffix support (`1st`, `2nd`, `3rd`, `4th`–`31st`), strict calendar validation (`isValidCalendarDate`), `normalizeTime`, and `extractDateAndTime` to separate combined fields such as `"27th July 1997, 10:43pm"` into `1997-07-27` and `"10:43 PM"` while leaving ambiguous numeric dates (e.g. `03/04/1995`) un-normalized and flagged `isAmbiguous: true`.
- `phoneNormalizer.ts`: Added `extractAndNormalizePhones` supporting comma, slash, semicolon, pipe, `"and"`, and whitespace-separated multi-number strings while preserving `+` country codes and deduplicating entries.
- `textNormalizer.ts`: Added `normalizeLinePunctuation` to normalize smart quotes, non-breaking spaces, and en/em dashes for reliable matching without altering `rawExtractedText`.

### 2.4 Education & Employment Parsers (`educationParser.ts`, `employmentParser.ts`)
- `educationParser.ts`: Added parenthetical specialization extraction (`BTech (Computer Science)` -> `qualification: "BTech"`, `specialization: "Computer Science"`), `"in <Specialization>"` matching, semicolon/multi-line multiple education entries, grouped subfield attachment inside `Education` sections (`Specialization:`, `University:`, `Graduation Year:`), and fixed `INSTITUTION_FROM_AT_REGEX` so institutions starting with abbreviations (`IIT Madras`, `IIM Bangalore`) match cleanly without absorbing preceding text. Partial entries without institution or year are always preserved.
- `employmentParser.ts`: Added `parseSingleEmploymentSegment` and `parseEmploymentFromStructure` supporting multi-line continuations, full non-truncated job titles (`"Software Engineer - Team Lead"`), company entity suffix casing normalization (`Private limited` -> `Private Limited`), work location extraction (`"Hyderabad"`), comma-safe grouping for titles with department commas (`"Vice President, Engineering, Acme Technologies"`) and legal entity commas (`"Deloitte Consulting, Inc., Mumbai"`), grouped `Company:`/`Work Location:`/`Experience:` labels, and multiple employment records.

### 2.5 Full Field Preservation & Heuristic Provenance (`biodataParser.ts`)
- Rewrote `biodataParser.ts` around `parseSectionBlocks`:
  - Supports `Birth Date and Time`, `Birth Time`, `Birthplace`, `Height`, `Complexion`, `Salary`, combined `Religion/Caste` & `Religion/Community`, multi-number `Contact No`, `Address`, `Location`, `Native Place`, `Languages`, narrative `Family Background`, and `Personal Description` (only from genuine descriptive text, never titles/headings).
  - Extracts structured family attributes (`Father's Name`, `Father's Occupation`, `Mother's Name`, `Mother's Occupation`, `Brother's Name`, `Brother's Occupation`, etc.) individually into `familyDetails`.
  - Preserves Horoscope fields (`Rashi`, `Star`, `Nakshatra`, `Gothram`/`Gotra`) and **all unknown recognizable label-value pairs** in `personalInfo.customFields`.
  - Flags remaining unlabelled, unclassifiable lines in `unclassifiedFields` instead of silently discarding them.
  - Preserves `rawExtractedText` byte-for-byte unchanged (`rawText`).
  - Replaces arbitrary numeric percentages (`95`, `90`, `85`, `80`, `60`) with discrete heuristic levels (`"high" | "medium" | "low"`) and explicit `confidenceBasis` explanations.

---

## 3. Schema Changes (`types/biodata.ts`, `schemaMapper.ts`, `biodataValidator.ts`)

All schema extensions in `types/biodata.ts` are additive and backward-compatible with the existing `StructuredBiodata` model:
- `HeuristicConfidenceLevel = "high" | "medium" | "low"` and provenance metadata fields (`sourceLabel`, `section`, `confidenceBasis`) on `BiodataFieldProvenance`.
- `EmploymentEntry`: added `location?: string`.
- `FamilyDetailEntry`: added `{ id: string; label: string; value: string; relation?: string }` and `StructuredBiodata.familyDetails?: FamilyDetailEntry[]`.
- `UnclassifiedBiodataItem`: added `{ id: string; text: string; section?: string; pageNumber?: number; reason: string }` and `StructuredBiodata.unclassifiedFields?: UnclassifiedBiodataItem[]`.
- `PersonalInfo`: added optional `birthTime`, `birthPlace`, `height`, `complexion`, `salary`, `phones?: string[]`, and `address`.
- `schemaMapper.ts`: Maps all new properties (`Birth Time`, `Birthplace`, `Height`, `Complexion`, `Salary`, `Address`, `Phone` with all numbers, `Specialization`, `Graduation Year`, `Work Location`, `Experience`, individual `familyDetails`, `customFields`, and remaining `unclassifiedFields`) into `CreateProfileInput` while deduplicating identical label/value pairs. Note that `Phone`, `Email`, and `Address` continue to be automatically stripped from public feed projections by `SENSITIVE_LABELS` in `InMemoryProfileStore` and `FirestoreProfileStore`.
- `biodataValidator.ts`: Preserves mandatory candidate name validation and ambiguous date warnings, and adds warnings for unconfirmed multiple candidate names and remaining unclassified lines.

---

## 4. UI Changes

- **`components/document/BiodataReviewEditor.tsx` & `DocumentProcessing.module.css`:**
  - Added Section 1 inputs for `Birth Time`, `Birthplace`, `Height`, `Complexion`, `Salary / Annual Income`, `Address`, and an editable multi-phone list (`+ Add Phone`, per-number remove, synchronized with both `personalInfo.phones` and `personalInfo.phone`).
  - Added dynamic fallback `<option>` support on `Gender` and `Marital Status` selects so non-preset extracted values are never hidden.
  - Added `Work Location` input to Section 3 (`Employment & Work Experience`).
  - Added structured `Family Details` list (`+ Add Family Detail`, label/value/remove) in Section 4 alongside `Family Background (Summary)`, `Personal Description / About Candidate`, and `Horoscope & Custom Details`.
  - Added conditional Section 5 (`Unclassified Information (Review Required)`) with one-click promotion to Custom Details or dismissal when `unclassifiedFields.length > 0`.
  - Enforced confirmation when multiple plausible candidate names are detected (`needsNameConfirmation`) and added `.provenanceUncertain` badge styling.
  - All form edits update the single authoritative `StructuredBiodata` state and survive submission preparation (`buildSubmissionPayload`).
- **`components/admin/AdminDashboard.tsx`:**
  - Extended the Review Document Submission modal to display `Birth Time`, `Birthplace`, `Age`, `Height`, `Complexion`, `Nationality`, `Salary`, all `phones`, `Address`, employment `location`/`duration`, structured `familyDetails`, `familyBackground`, `personalDescription`, and `customFields`.
- **`components/profile/ProfileForm.tsx`:**
  - Added new standard labels (`Birth Time`, `Birthplace`, `Age`, `Height`, `Complexion`, `Salary`, `Work Location`, `Specialization`, `Graduation Year`, `Marital Status`, `Religion`, `Community`, `Nationality`, `Phone`, `Email`, `Address`) to `STANDARD_LABELS`.

---

## 5. Before / After JSON Comparison (Sample Biodata Fixture)

### Before (HEAD `parseBiodata`)

```json
{
  "fullName": "Bio-Data",
  "candidateNames": [
    "Bio-Data",
    "John Smith"
  ],
  "personalInfo": {
    "fullName": "Bio-Data",
    "customFields": [
      {
        "label": "Height",
        "value": "5ft 7inch"
      },
      {
        "label": "Rashi",
        "value": "Midhuna/Gemini"
      }
    ],
    "community": "Hindu/Kapu",
    "phone": "+10911922933",
    "familyBackground": "Father's Name: Jack Daniels",
    "personalDescription": "Data"
  },
  "education": [
    {
      "id": "b10cf3bc-237e-4ff3-9596-91c1ecf34296",
      "qualification": "BTech",
      "specialization": "Computer Science"
    }
  ],
  "employment": [
    {
      "id": "3a92c11f-caf8-440f-aed1-2a4a6ed15de6",
      "designation": "Software Engineer"
    }
  ],
  "provenance": {
    "fullName": { "field": "fullName", "sourceText": "Bio-Data", "status": "extracted", "confidence": 95 },
    "community": { "field": "community", "sourceText": "Hindu/Kapu", "status": "extracted", "confidence": 90 },
    "phone": { "field": "phone", "sourceText": "+10911922933", "status": "extracted", "confidence": 95 },
    "familyBackground": { "field": "familyBackground", "sourceText": "Father's Name: Jack Daniels", "status": "extracted", "confidence": 80 },
    "personalDescription": { "field": "personalDescription", "sourceText": "Data", "status": "extracted", "confidence": 80 },
    "Height": { "field": "Height", "sourceText": "5ft 7inch", "status": "extracted", "confidence": 85 },
    "Rashi": { "field": "Rashi", "sourceText": "Midhuna/Gemini", "status": "extracted", "confidence": 85 }
  }
}
```

### After (Current `parseBiodata`)

```json
{
  "fullName": "John Smith",
  "candidateNames": [
    "John Smith"
  ],
  "personalInfo": {
    "fullName": "John Smith",
    "customFields": [
      { "label": "Rashi", "value": "Midhuna/Gemini" },
      { "label": "Star", "value": "Jaista" },
      { "label": "Gothram", "value": "Paidipalla" }
    ],
    "dateOfBirth": "1997-07-27",
    "dobIsAmbiguous": false,
    "age": "29",
    "birthTime": "10:43 PM",
    "birthPlace": "Kuala Lumpur, Malaysia",
    "height": "5ft 7inch",
    "complexion": "Fair",
    "salary": "27 Lakh/Annum",
    "religion": "Hindu",
    "community": "Kapu",
    "phones": [
      "+10911922933",
      "+17611711811"
    ],
    "phone": "+10911922933, +17611711811",
    "address": "Pentagon, Washington DC, USA"
  },
  "education": [
    {
      "id": "33fced5c-1c10-46c8-bcb6-da39daebff99",
      "qualification": "BTech",
      "specialization": "Computer Science"
    }
  ],
  "employment": [
    {
      "id": "ddfff850-404c-4f9b-b8c0-d15cc3a39ea4",
      "designation": "Software Engineer - Team Lead",
      "employer": "MayTech India Private Limited",
      "location": "Hyderabad"
    }
  ],
  "familyDetails": [
    { "id": "f33b30db-c2b1-432f-807e-541f7944466a", "label": "Father's Name", "value": "Jack Daniels", "relation": "Father" },
    { "id": "d7f66a11-3098-41f8-8ab3-22c05de78f37", "label": "Father's Occupation", "value": "Pilot", "relation": "Father" },
    { "id": "554b73af-5de8-435d-912d-6337d51ead48", "label": "Mother's Name", "value": "Dayana Diesel", "relation": "Mother" },
    { "id": "d53fbbbb-a3b3-42c7-8494-3e2ed579c6bc", "label": "Mother's Occupation", "value": "Hollywood Actress", "relation": "Mother" },
    { "id": "9180e256-969c-40a8-9644-d0bab3ff6325", "label": "Brother's Name", "value": "Nethan Benzhmen", "relation": "Brother" },
    { "id": "674bcb12-6e40-46ea-a314-fa7a4f478bb8", "label": "Brother's Occupation", "value": "FDI", "relation": "Brother" }
  ],
  "unclassifiedFields": [],
  "provenance": {
    "fullName": {
      "field": "fullName",
      "status": "extracted",
      "confidence": "medium",
      "confidenceBasis": "Header line before first section heading (document titles excluded)",
      "sourceText": "John Smith",
      "section": "Header",
      "pageNumber": 1
    },
    "dateOfBirth": {
      "field": "dateOfBirth",
      "status": "extracted",
      "confidence": "high",
      "confidenceBasis": "Explicit birth date label with unambiguous ISO-8601 normalization",
      "sourceText": "27th July 1997, 10:43pm",
      "sourceLabel": "Birth Date and Time",
      "section": "Personal Details",
      "pageNumber": 1,
      "isAmbiguous": false
    },
    "birthTime": {
      "field": "birthTime",
      "status": "extracted",
      "confidence": "high",
      "confidenceBasis": "Extracted and normalized birth time from combined Birth Date and Time field",
      "sourceText": "27th July 1997, 10:43pm",
      "sourceLabel": "Birth Date and Time",
      "section": "Personal Details",
      "pageNumber": 1
    },
    "phone": {
      "field": "phone",
      "status": "extracted",
      "confidence": "high",
      "confidenceBasis": "Explicit contact label match with multi-number normalization",
      "sourceText": "+10911922933, +17611711811",
      "sourceLabel": "Contact No",
      "section": "Contact Details",
      "pageNumber": 1
    }
  }
}
```
*(Full provenance entries for `education`, `employment`, `birthPlace`, `height`, `complexion`, `salary`, `Rashi`, `Star`, `Gothram`, `religion`, `community`, all 6 `family.*` entries, and `address`, plus untouched `rawExtractedText`, were also emitted and verified.)*

---

## 6. Regression Test & Build Verification Results

| Check | Command | Result |
|---|---|---|
| Full test suite | `npm test` (`vitest run`) | **10 test files, 84 tests passed (0 failed)** in 6.48s (`tests/biodata-parser.test.ts` 24 tests, `tests/document-extraction.test.ts` 14 tests, `tests/submission-service.test.ts` 9 tests, `tests/biodata-review-ui.test.ts` 2 tests, plus `uuid`, `profile-id`, `auth-session`, `profile-service`, `moderation-service`, `oauth-discovery`) |
| TypeScript check | `npm run typecheck` (`tsc --noEmit`) | **Exit code 0 (clean)** |
| ESLint check | `npm run lint` (`next lint`) | **Exit code 0 (`No ESLint warnings or errors`)** |
| Production build | `npm run build` (`next build`) | **Exit code 0 (19/19 routes built cleanly)** |

---

## 7. Remaining Limitations

1. **Live Authenticated Browser Upload:** The document upload and review UI (`/`) is gated behind external `Yet Vast Auth` OAuth (`auth.yetvast.com`); automated UI verification covered `renderToStaticMarkup` rendering of `BiodataReviewEditor` and full PDF-to-submission service integration in Node/Vitest, while an interactive logged-in browser upload against live `auth.yetvast.com` and live Tesseract.js image OCR on the user's original PNG file must be checked in a signed-in environment.
2. **OCR Noise & Multi-Column Tables:** Severe OCR distortion (e.g., dropped colons on unknown custom labels, or multi-column tables rendered as single lines without `|` delimiters or multi-space separation) may still produce unlabelled lines that are flagged under `unclassifiedFields` for manual review rather than guessed.
3. **Comma-Only Employment Ambiguities:** While multi-line roles, department commas, and `, Inc.` suffixes are handled deterministically, an unusual role containing both an unknown multi-word company without legal indicators and an unknown multi-comma title on a single line may still require user review in the editor.
4. **Custom Sensitive Contact Labels:** `SENSITIVE_LABELS` in `lib/db/in-memory-store.ts` and `lib/db/firestore-store.ts` strips standard contact labels (`phone`, `mobile`, `contact`, `contact number`, `email`, `e-mail`, `address`, `full address`, `tel`, `document url`, `storage path`). Primary contact fields extracted by the parser are mapped to canonical `Phone`, `Email`, and `Address`; however, if a user manually creates a custom field with an arbitrary sensitive label such as `"WhatsApp"` or `"Father's Phone"`, it would not be filtered by exact string match in `SENSITIVE_LABELS` unless added there.
