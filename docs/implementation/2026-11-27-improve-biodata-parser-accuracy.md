# VastAlly — Improve Deterministic Biodata Parser Accuracy Implementation Record

**Date:** 2026-11-27  
**Product:** VastAlliance (`vastally`)  
**Scope:** Deterministic Biodata Parser Accuracy, Schema Mapping, Review UI, and Regression Coverage  
**Status:** Implemented & Verified

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

````markdown
# VastAlly — Improve Deterministic Biodata Parser Accuracy

## Context

The document extraction pipeline is now working.

I uploaded a sample matrimonial biodata image and the application successfully extracted its raw text using Tesseract.js.

However, the generated JSON has several serious mapping errors:

1. "Bio-Data" was incorrectly identified as the candidate's name instead of "John Smith".
2. Most family background information was discarded.
3. Employment designation was incomplete.
4. Employer and work location were not extracted.
5. Birth date and time were not extracted.
6. Birthplace was not extracted.
7. Salary, complexion, horoscope and several other details were lost.
8. Two contact numbers were reduced to one.
9. "Personal Description" was incorrectly populated with "Data".
10. The parser did not preserve all recognizable label-value pairs.

The OCR output itself contains almost all the necessary information.

**This is a deterministic parsing and schema-mapping problem, not an OCR or AI problem.**

## Objective

Improve the existing biodata parser so that it accurately converts extracted document text into structured VastAlly biodata JSON.

Do not introduce AI, LLMs or external APIs.

Do not rewrite the entire document extraction architecture.

Inspect and improve the existing parser modules.

## 1. Fix candidate name detection

The document begins:

```text
Bio-Data
John Smith
Personal Details
```

The parser currently identifies both "Bio-Data" and "John Smith" as possible names.

Introduce document-title exclusion logic.

Examples of titles that must not be identified as candidate names:

- Bio-Data
- Biodata
- Marriage Biodata
- Resume
- CV
- Curriculum Vitae
- Personal Profile
- Profile

Identify actual candidate names using explicit labels and document structure.

For this sample, identify John Smith as the candidate name.

Do not generate false name candidates from section headings or document titles.

When multiple genuinely plausible candidate names exist, request user confirmation.

Never assign arbitrary confidence scores as if they were statistically calibrated.

## 2. Introduce section-aware parsing

Improve `biodataParser.ts` to identify document sections before extracting their individual fields.

Support sections such as:

- Personal Details
- Personal Information
- Education
- Employment
- Occupation
- Horoscope
- Family Background
- Contact Details
- About Candidate

Identify the start and end of sections using their headings.

Within each section, extract label-value pairs.

Do not depend exclusively on predefined field names.

Preserve unknown but recognizable label-value pairs as custom fields.

## 3. Improve personal information extraction

Support:

- Full name.
- Date of birth.
- Birth time.
- Birthplace.
- Height.
- Complexion.
- Gender.
- Nationality.
- Religion.
- Community/caste.
- Phone numbers.
- Email.
- Address.
- Salary.

Handle combined labels such as:

`Birth Date and Time: 27th July 1997, 10:43pm`

Extract:
- Date of birth: 1997-07-27
- Birth time: 10:43 PM

Only normalize dates when unambiguous.

Preserve the original source text.

## 4. Improve education extraction

Support:

- Qualification.
- Specialization.
- Institution.
- Graduation year.

For example:

`Education: BTech (Computer Science)`

Should generate:

- Qualification: BTech
- Specialization: Computer Science

Do not discard information simply because the institution or graduation year is missing.

## 5. Improve employment extraction

This is particularly important.

Consider:

```text
Occupation: Software Engineer - Team Lead,
MayTech India Private limited, Hyderabad
```

Expected result:

```json
{
  "designation": "Software Engineer - Team Lead",
  "company": "MayTech India Private Limited",
  "location": "Hyderabad"
}
```

Handle multi-line employment entries.

Do not truncate job titles.

Support multiple employment records where the document contains multiple roles.

Do not assume every comma indicates a new employer.

## 6. Improve horoscope and custom fields

Recognize:

- Rashi.
- Star.
- Gothram.
- Nakshatra.
- Height.
- Complexion.
- Salary.
- Other custom biodata attributes.

If the existing VastAlly schema does not have dedicated fields, preserve these as custom label-value entries.

Do not silently discard unknown fields.

## 7. Improve family background extraction

The current implementation only extracts:

`Father's Name: Jack Daniels`

The complete source contains:

```text
Family Background:
Father's Name: Jack Daniels
Father's Occupation: Pilot
Mother's Name: Dayana Diesel
Mother's Occupation: Hollywood Actress
Brother's Name: Nethan Benzhmen
Brother's Occupation: FDI
```

All six fields must be preserved.

Prefer a structured family representation if compatible with the existing schema.

Otherwise, preserve each field as a separate custom detail.

Do not combine unrelated family fields into a single value.

Do not discard family information.

## 8. Improve contact information extraction

The source contains:

```text
Contact No: +10911922933, +17611711811
Address: Pentagon, Washington DC, USA
```

Preserve both phone numbers.

If the existing schema supports multiple numbers, use an array.

Otherwise, retain the complete original contact information in an appropriate custom field without truncation.

Normalize the address label separator, but do not invent or alter address information.

## 9. Fix incorrect Personal Description mapping

The current output contains:

```json
{
  "personalDescription": "Data"
}
```

This is incorrect.

Investigate the exact source of this value.

It may be caused by splitting or matching the document title "Bio-Data" incorrectly.

Do not populate personalDescription unless actual descriptive content exists.

A document title or section heading must never become a personal description.

## 10. Preserve all information

Introduce a field preservation strategy.

Every recognizable label-value pair must be accounted for in at least one of these destinations:

1. Standard biodata property.
2. Education entry.
3. Employment entry.
4. Family detail.
5. Custom field.
6. Explicitly flagged unclassified information.

Do not silently discard extracted information.

Preserve `rawExtractedText` unchanged.

Maintain source provenance for mapped fields.

Confidence should represent a documented heuristic, not an invented percentage.

## 11. Preserve existing VastAlly architecture

Inspect:

- biodataParser.ts
- nameParser.ts
- educationParser.ts
- employmentParser.ts
- schemaMapper.ts
- biodataValidator.ts
- BiodataReviewEditor.tsx
- existing biodata and profile types.

Reuse the existing schema and UI architecture.

Do not create competing biodata models.

Ensure that all newly extracted fields are actually displayed in the review interface and survive JSON synchronization.

Do not modify the authentication, submission, Firestore, notification or admin approval architecture unless a confirmed integration defect requires it.

## 12. Create comprehensive regression tests

Use the exact sample biodata document from this conversation as a regression fixture.

Test all its fields.

Expected results must include:

- Candidate name: John Smith.
- Date of birth: 1997-07-27.
- Birth time: 10:43 PM.
- Birthplace: Kuala Lumpur, Malaysia.
- Height: 5ft 7inch.
- Qualification: BTech.
- Specialization: Computer Science.
- Complexion: Fair.
- Designation: Software Engineer - Team Lead.
- Company: MayTech India Private Limited.
- Work location: Hyderabad.
- Salary: 27 Lakh/Annum.
- Rashi: Midhuna/Gemini.
- Star: Jaista.
- Gothram: Paidipalla.
- Religion/community: Hindu/Kapu.
- Father's name: Jack Daniels.
- Father's occupation: Pilot.
- Mother's name: Dayana Diesel.
- Mother's occupation: Hollywood Actress.
- Brother's name: Nethan Benzhmen.
- Brother's occupation: FDI.
- Both contact numbers.
- Address: Pentagon, Washington DC, USA.

Also test:

- Different document titles.
- Different section heading variations.
- Missing sections.
- Unknown custom labels.
- Multi-line values.
- Multiple education entries.
- Multiple employment entries.
- Multiple phone numbers.
- Ambiguous dates.
- Unrecognized document layouts.

## 13. Verify UI and JSON

Upload the same sample document again.

Confirm:

- Correct candidate name is populated.
- No document title appears as a candidate.
- All extracted fields appear in the appropriate review sections.
- Family information is not discarded.
- Multiple phone numbers are preserved.
- Custom fields are displayed.
- Personal description remains empty when no description exists.
- Editing fields updates authoritative JSON.
- All information survives submission preparation.

Check for accidental duplicate form sections or duplicated field rendering.

## 14. Quality gates

Run:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

Fix failures and repeat until all pass.

Do not weaken tests or remove existing functionality.

## Final deliverable

Create:

`VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md`

Include:

- Root causes of each parsing failure.
- Parser changes.
- Schema changes, if any.
- UI changes.
- Before/after JSON comparison.
- Regression test results.
- Remaining limitations.

Start by tracing the existing parsing logic and identifying why the sample's information was lost.

Implement targeted corrections rather than replacing working modules.
````

### Defined Scope & Acceptance Criteria
- Deterministic parsing, normalization, validation, and schema mapping only — no AI, LLMs, or external APIs.
- Preserve existing VastAlly `StructuredBiodata` and `ProfileRecord` architecture as well as auth, submission, Firestore, notification, and admin approval workflows.
- Fix all 10 parsing defects identified on the sample biodata document while keeping all 70 existing tests passing and adding comprehensive regression and UI tests.
- Produce `VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md` and pass `npm test`, `npm run typecheck`, `npm run lint`, and `npm run build`.

---

## Part B — Initial Repository Findings

### Relevant Files & Baseline State
- `types/biodata.ts`: Defined `StructuredBiodata`, `PersonalInfo`, `EducationEntry`, `EmploymentEntry`, `BiodataFieldProvenance` (`confidence?: number`). Lacked `birthTime`, `birthPlace`, `height`, `complexion`, `salary`, `phones`, `address`, `EmploymentEntry.location`, `familyDetails`, and `unclassifiedFields`.
- `lib/document-processing/validation/nameValidator.ts`: `DISALLOWED_HEADER_WORDS` omitted `"bio-data"` (hyphenated) and several section headings (`"personal information"`, `"family background"`, `"horoscope"`, etc.).
- `lib/document-processing/parsing/nameParser.ts`: Checked explicit labels and top 10 lines; accepted `"Bio-Data"` as `candidates[0]` and did not isolate family member names/section context cleanly.
- `lib/document-processing/parsing/biodataParser.ts`: Used flat regexes over normalized text without section segmentation or generic label-value preservation. Notable bugs:
  - `/(?:about\s*me|...|bio)\s*[:\-]\s*([^\n\r]+)/i` matched `"Bio-Data"` as `bio` + `-` + `"Data"`, setting `personalDescription: "Data"`.
  - `/(?:family\s*background|...)\s*[:\-]\s*([^\n\r]+)/i` consumed the newline via `\s*`, matching only `"Father's Name: Jack Daniels"` and dropping the next 5 family lines.
  - Phone regex `[+]?[\d\s\-().]{8,20}` stopped at commas, dropping the second contact number.
  - `Birth Date and Time`, `Birthplace`, `Complexion`, `Salary`, `Star`, `Gothram`, `Address`, and combined `Religion/Caste` were missing or mis-mapped.
  - `rawExtractedText` stored `normalizeText(rawText)` instead of `rawText`.
  - Provenance set invented percentage numbers (`95`, `90`, `85`, `80`, `60`).
- `lib/document-processing/normalization/dateNormalizer.ts`: Did not parse ordinal days (`27th`) and did not separate combined date/time strings.
- `lib/document-processing/parsing/employmentParser.ts`: Replaced job titles with matched `DESIGNATION_KEYWORDS` (truncating `"Software Engineer - Team Lead"` to `"Software Engineer"`), processed single lines only (missing multi-line `"MayTech India Private limited, Hyderabad"`), and lacked `"Private limited"` and `location` support.
- `lib/document-processing/parsing/educationParser.ts`: Extracted `BTech` and `Computer Science` via keyword list, but lacked parenthetical/general specialization support and had an overly broad `\bin\b` institution matcher.
- `lib/document-processing/mapping/schemaMapper.ts`, `components/document/BiodataReviewEditor.tsx`, `components/admin/AdminDashboard.tsx`, `components/profile/ProfileForm.tsx`: Reused single authoritative JSON flow, but lacked inputs/rendering for newly added personal, work-location, multi-phone, structured family, and unclassified review fields.
- `lib/db/in-memory-store.ts` & `lib/db/firestore-store.ts`: `SENSITIVE_LABELS` strips `"phone"`, `"mobile"`, `"contact"`, `"contact number"`, `"email"`, `"e-mail"`, `"address"`, `"full address"`, `"tel"`, `"document url"`, `"storage path"` from public feed projections.

---

## Part C — Implementation Report

### Files Created
- `lib/document-processing/parsing/sectionParser.ts`: Section-aware line/block segmenter, document-title exclusion, multi-line continuation merging, and generic label-value parser.
- `tests/fixtures/sampleBiodata.ts`: Shared fixture containing the exact sample matrimonial biodata text.
- `tests/biodata-review-ui.test.ts`: Server-rendered UI verification tests for `BiodataReviewEditor.tsx`.
- `VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md`: Requested root-cause, before/after JSON, and verification deliverable.
- `docs/implementation/2026-11-27-improve-biodata-parser-accuracy.md`: This implementation record.

### Files Modified
- `types/biodata.ts`: Added `HeuristicConfidenceLevel`, provenance metadata (`sourceLabel`, `section`, `confidenceBasis`), `FamilyDetailEntry`, `UnclassifiedBiodataItem`, `EmploymentEntry.location`, `PersonalInfo` extensions (`birthTime`, `birthPlace`, `height`, `complexion`, `salary`, `phones`, `address`), and `StructuredBiodata` optional `familyDetails` / `unclassifiedFields`.
- `lib/document-processing/normalization/textNormalizer.ts`: Added `normalizeLinePunctuation`.
- `lib/document-processing/normalization/dateNormalizer.ts`: Added ordinal day parsing, calendar validation, `normalizeTime`, and `extractDateAndTime`.
- `lib/document-processing/normalization/phoneNormalizer.ts`: Added `extractAndNormalizePhones`.
- `lib/document-processing/validation/nameValidator.ts`: Added `normalizeHeaderComparison`, `isDisallowedDocumentTitleOrHeading`, and expanded disallowed titles/headings including `"Bio-Data"`.
- `lib/document-processing/validation/biodataValidator.ts`: Added warnings for unconfirmed multiple candidate names and remaining unclassified lines.
- `lib/document-processing/parsing/nameParser.ts`: Added `parseCandidateNamesFromStructure` with document-title exclusion, section filtering, and confirmation flagging.
- `lib/document-processing/parsing/educationParser.ts`: Added `parseEducationFromStructure`, parenthetical specialization extraction, grouped subfield parsing, and fixed institution boundary regexes.
- `lib/document-processing/parsing/employmentParser.ts`: Added `parseSingleEmploymentSegment` and `parseEmploymentFromStructure` supporting multi-line roles, full titles, legal suffix normalization, work location, comma-safe grouping, and multiple roles.
- `lib/document-processing/parsing/biodataParser.ts`: Replaced flat regex pass with section-aware, table-driven routing, 6-destination field preservation, untouched `rawExtractedText`, and documented heuristic provenance (`"high" | "medium" | "low"` + `confidenceBasis`).
- `lib/document-processing/mapping/schemaMapper.ts`: Mapped all newly extracted fields, structured `familyDetails`, `customFields`, and `unclassifiedFields` with duplicate pair prevention.
- `components/document/BiodataReviewEditor.tsx` & `components/document/DocumentProcessing.module.css`: Added UI fields/controls for `birthTime`, `birthPlace`, `height`, `complexion`, `salary`, `address`, multi-phone list, `employment[].location`, structured `familyDetails`, conditional `unclassifiedFields` resolution, candidate confirmation enforcement, and `.provenanceUncertain` badge styling.
- `components/admin/AdminDashboard.tsx`: Extended Review Submission Modal to show all newly extracted personal, employment, family, and custom fields.
- `components/profile/ProfileForm.tsx`: Added new standard field labels to `STANDARD_LABELS`.
- `tests/biodata-parser.test.ts`: Added comprehensive regression tests for the John Smith fixture and edge cases.
- `tests/document-extraction.test.ts`: Added full PDF extraction + John Smith parsing + mapping integration test.
- `tests/submission-service.test.ts`: Added full John Smith submission -> approval -> private store vs public feed projection integration test.

### Security & Authorization Boundaries
- Auth, RBAC, session handling, Firestore/Storage security rules, and admin moderation workflows were left untouched.
- Multi-phone numbers map to `"Phone"` and addresses map to `"Address"` in `schemaMapper.ts`, preserving automatic exclusion by `SENSITIVE_LABELS` in `InMemoryProfileStore` and `FirestoreProfileStore`.

---

## Part D — Verification

All automated checks were executed after final code edits:

### 1. Test Suite (`npm test`)
```text
 ✓ tests/profile-id.test.ts (7 tests) 31ms
 ✓ tests/uuid.test.ts (7 tests) 76ms
 ✓ tests/auth-session.test.ts (4 tests) 28ms
 ✓ tests/document-extraction.test.ts (14 tests) 630ms
 ✓ tests/biodata-parser.test.ts (24 tests) 177ms
 ✓ tests/biodata-review-ui.test.ts (2 tests) 196ms
 ✓ tests/profile-service.test.ts (8 tests) 41ms
 ✓ tests/moderation-service.test.ts (3 tests) 32ms
 ✓ tests/submission-service.test.ts (9 tests) 362ms
 ✓ tests/oauth-discovery.test.ts (6 tests) 218ms

 Test Files  10 passed (10)
      Tests  84 passed (84)
   Duration  6.48s
```

### 2. Static Typecheck (`npm run typecheck`)
- `tsc --noEmit`: Exit code `0` (no errors).

### 3. Linter (`npm run lint`)
- `next lint`: Exit code `0` (`✔ No ESLint warnings or errors`).

### 4. Production Build (`npm run build`)
- `next build`: Exit code `0` (`Compiled successfully`, `Generating static pages (19/19)`, all app and API routes built cleanly).

---

## Part E — Remaining Work

- **Implemented & Tested (Deterministic Pipeline, Schema, Services, SSR UI Rendering):** All parser improvements, schema mapping, validation, review editor rendering, admin submission modal rendering, and regression/integration test suites.
- **Not Executed Locally (Interactive Live-OAuth Browser Upload):** Because `/` requires an active `Yet Vast Auth` (`auth.yetvast.com`) OAuth session, interactive browser file-upload and Tesseract.js OCR against a live authenticated browser session should be verified in the deployed/staging environment with valid user credentials.
- **Future Considerations:** Evaluate extending `SENSITIVE_LABELS` in `lib/db/in-memory-store.ts` and `lib/db/firestore-store.ts` if custom user-authored labels such as `"WhatsApp"` or `"Father's Phone"` need to be stripped from the public feed.
