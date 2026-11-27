# VastAlly — Simplify Biodata Review Form, Preserve Source Labels & Add Preview Implementation Record

**Date:** 2026-11-27  
**Product:** VastAlliance (`vastally`)  
**Scope:** Simplified 5-section Biodata Review Form, Original Source Labels & Ordering, Date/Time Pickers, Biodata Preview, and Backward-Compatible Schema Mapping  
**Status:** Implemented & Verified

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

````markdown
# VastAlly — Simplify Biodata Review Form, Preserve Source Labels & Add Preview

The deterministic biodata parser has been improved. The latest test successfully extracts the candidate name, birth date, birth time, birthplace, education, employment, family details, contact numbers, horoscope and other information.

However, I want to simplify the review form and change how extracted information is presented.

Inspect the existing implementation and make the following changes without rewriting working extraction, authentication, Firestore or moderation functionality.

## 1. Simplify the biodata form structure

The review form should have only these main sections:

1. Candidate Details
2. Education
3. Employment
4. Family Details
5. Additional Details

### Candidate Details

Capture the candidate's identity separately so that it can be validated before submission.

Do not force every extracted field into a predefined personal-information schema.

Do not force the label to be `Full Name`.

Preserve the original source label whenever one exists. For an unlabeled candidate name, use a simple editable name field.

### Education

Keep education as repeatable structured entries.

Support:
- Qualification / Degree
- Specialization / Major
- University / Institution
- Graduation Year

Allow users to add and remove entries.

### Employment

Keep employment as repeatable structured entries.

Support:
- Designation / Job Title
- Company / Employer
- Work Location
- Experience Duration

Allow users to add and remove entries.

### Family Details

Keep family information in a simple dynamic label-value format.

Example:

| Label | Value |
|---|---|
| Father's Name | Jack Daniels |
| Father's Occupation | Pilot |
| Mother's Name | Dayana Diesel |
| Mother's Occupation | Hollywood Actress |
| Brother's Name | Nethan Benzhmen |
| Brother's Occupation | FDI |

Requirements:
- Preserve original labels.
- Preserve original ordering.
- Allow editing labels and values.
- Allow adding and deleting rows.
- Do not impose fixed family-member categories.
- Do not create separate family summary fields.

## 2. All other information must use dynamic label-value rows

This is the most important UI requirement.

Do not create separate categories or dedicated sections for:

- Horoscope
- Personal Information
- Contact Details
- Physical Attributes
- Salary
- Personal Description
- Family Background Summary

Instead, place all such information in a single **Additional Details** section.

Represent each item as:

`[Original Label] [Extracted Value]`

Examples:

| Original label | Value |
|---|---|
| Birth Date and Time | Date + time |
| Birthplace | Kuala Lumpur, Malaysia |
| Height | 5ft 7inch |
| Complexion | Fair |
| Salary | 27 Lakh/Annum |
| Rashi | Midhuna/Gemini |
| Star | Jaista |
| Gothram | Paidipalla |
| Religion/Caste | Hindu/Kapu |
| Contact No | Multiple phone numbers |
| Address | Pentagon, Washington DC, USA |

These are examples, not a fixed field catalogue.

The parser must preserve additional unknown label-value pairs as well.

Requirements:

- Preserve original field labels.
- Preserve original values.
- Preserve the relative order in which fields appear in the source document.
- Allow editing both labels and values.
- Allow adding and removing rows.
- Support multiple phone numbers without losing any.
- Do not silently discard information.
- Do not force fields into predefined categories.

Do not rename `Birthplace` to `Birth Place`, `Contact No` to `Phone`, or `Religion/Caste` to separate fields unless the user explicitly edits the label.

## 3. Date and time input components

Implement appropriate input controls without changing the original field label.

For a field labelled `Birth Date and Time`:

Display the original label and provide two controls:

- Native date picker (`input type="date"`).
- Native time picker (`input type="time"`).

For example:

Original extracted value:

`27th July 1997, 10:43pm`

The user should see:

- Date: 1997-07-27
- Time: 10:43 PM

Preserve the original source value and provenance.

If the original date is ambiguous, do not silently normalize it.

For other date-only fields, use a calendar picker when appropriate.

Do not turn every custom field into a date or time input. Use normal text inputs by default.

When saving, serialize the date and time consistently and retain the original source label.

## 4. Remove unwanted fields and sections

Completely remove these UI elements:

- Family Background (Summary)
- Personal Description / About Candidate
- Separate Horoscope section
- Separate Personal Information section
- Separate Contact Details section

Do not replace them with empty textareas.

Do not retain duplicate rendering of these fields elsewhere.

Their actual information must remain available as label-value entries in the appropriate section.

## 5. Preserve original biodata ordering

Ordering is important.

Introduce or reuse a `sourceOrder` property for extracted information.

For example, the sample document has this order:

1. Birth Date and Time
2. Birthplace
3. Height
4. Education
5. Complexion
6. Occupation
7. Salary
8. Rashi
9. Star
10. Gothram
11. Religion/Caste
12. Father's Name
13. Father's Occupation
14. Mother's Name
15. Mother's Occupation
16. Brother's Name
17. Brother's Occupation
18. Contact No
19. Address

Preserve the relative order of all extracted details.

Within Family Details and Additional Details, render entries in their original source order.

The Preview must also reproduce the information in its original document order, even though the review editor separates Education, Employment and Family Details into dedicated sections.

Do not alphabetically sort extracted fields.

## 6. Add Preview functionality

Add a clearly visible **Preview** button near the top of the review form and another convenient preview action near the submission controls.

Implement actual functionality, not just a decorative button.

When clicked:

1. Generate a preview using the current edited form state.
2. Display the completed biodata in a clean, readable profile-document layout.
3. Include candidate name.
4. Include education entries.
5. Include employment entries.
6. Include family details.
7. Include all additional label-value details.
8. Preserve the original source ordering of information.
9. Display only populated fields.
10. Avoid exposing internal IDs, provenance metadata or extraction diagnostics.

The preview should resemble a professionally formatted matrimonial biodata document.

### Preview interactions

Provide:

- Back to Edit.
- Return to the review form without losing changes.
- Submit Biodata.

The preview must reflect the latest edits immediately when opened again.

Do not create a separate copy of form state that can become inconsistent with the actual submission data.

Do not submit automatically when Preview is clicked.

The final submission must use the same authoritative JSON state displayed in the review form and preview.

## 7. JSON architecture

Inspect the current biodata JSON types and schema mapper before modifying them.

Maintain compatibility with existing:
- ProfileRecord
- Firestore submission model
- Public profile projection
- Submission service
- Admin approval workflow

Use the existing schema wherever possible.

The internal model should support:

- Candidate identity.
- Repeatable education entries.
- Repeatable employment entries.
- Family label-value entries.
- Additional label-value entries.
- Source ordering.
- Extraction provenance.
- Original extracted text.

Do not duplicate the same information across multiple properties.

Keep the JSON as the authoritative representation of the form.

Ensure that editing any field updates the JSON correctly.

Do not break existing persisted submissions or introduce an incompatible database migration without documenting and implementing it.

## 8. Use the existing sample as a regression fixture

Use the uploaded Sample Bio-Data for VastAlliance image and its latest extracted JSON.

Verify that the final review form presents:

**Candidate identity**
- John Smith

**Education**
- BTech
- Computer science

**Employment**
- Software Engineer - Team Lead
- MayTech India Private Limited
- Hyderabad

**Family Details**
- Father's Name: Jack Daniels
- Father's Occupation: Pilot
- Mother's Name: Dayana Diesel
- Mother's Occupation: Hollywood Actress
- Brother's Name: Nethan Benzhmen
- Brother's Occupation: FDI

**Additional Details, in source order**
- Birth Date and Time: 27 July 1997, 10:43 PM
- Birthplace: Kuala Lumpur, Malaysia
- Height: 5ft 7inch
- Complexion: Fair
- Salary: 27 Lakh/Annum
- Rashi: Midhuna/Gemini
- Star: Jaista
- Gothram: Paidipalla
- Religion/Caste: Hindu/Kapu
- Contact No: +10911922933, +17611711811
- Address: Pentagon, Washington DC, USA

The original OCR output has `Address H Pentagon` due to a recognition error around the separator. Correct this specific separator when the source context clearly identifies `Address`, without modifying the actual address value.

## 9. UI quality requirements

- Preserve the existing VastAlly visual identity.
- Maintain responsive desktop and mobile layouts.
- Avoid unnecessary nested cards.
- Use consistent spacing and alignment.
- Make dynamic rows easy to edit.
- Ensure date and time pickers work on mobile browsers.
- Avoid duplicate sections and duplicate field rendering.
- Make Preview visually distinct from Edit mode.

Do not introduce Tailwind CSS if the existing project uses CSS Modules.

## 10. Testing and completion

Add regression tests for:

- Source label preservation.
- Source ordering.
- Family label-value editing.
- Additional detail editing.
- Date picker synchronization.
- Time picker synchronization.
- Multiple phone numbers.
- Preview rendering.
- Preview reflecting edited values.
- Returning from Preview without losing changes.
- Submission using the same JSON as Preview.
- Existing Firestore submission compatibility.

Run:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

Fix failures and rerun until all quality gates pass.

## Final deliverable

Create:

`VASTALLY_BIODATA_REVIEW_UX_IMPROVEMENT.md`

Document:
- Existing implementation inspected.
- UI sections changed.
- JSON model changes.
- Source-order preservation implementation.
- Date/time input implementation.
- Preview functionality.
- Regression tests.
- Build results.
- Remaining limitations.

IMPORTANT:
Do not redesign the entire application.
Do not introduce AI or LLM integration.
Do not change the admin approval or public feed architecture.
Prioritize preserving extracted information, simplifying the form and providing a reliable preview.

Start by inspecting the current implementation, then implement these changes.
````

---

## Part B — Initial Repository Findings

- `components/document/BiodataReviewEditor.tsx` used a fixed Personal Information form grid, separate `Family Background (Summary)` and `Personal Description / About Candidate` textareas, and a separate Custom Details section without a Preview mode or native date/time pickers.
- `lib/document-processing/parsing/biodataParser.ts` normalized labels into fixed `PersonalInfo` properties (e.g., splitting `Religion/Caste`, renaming `Contact No` to `Phone`, storing `dateOfBirth`/`birthTime`/`birthPlace`/`height`/`complexion`/`salary`/`address` separately) and lacked `sourceOrder` tracking.
- `lib/document-processing/parsing/sectionParser.ts` did not handle OCR separator corruption `"Address H Pentagon..."`.
- `lib/db/in-memory-store.ts` and `lib/db/firestore-store.ts` filtered `"contact"` and `"contact number"` in `SENSITIVE_LABELS`, which would not match preserved `"Contact No"` unless updated.

---

## Part C — Implementation Report

### Files Created
- `lib/document-processing/mapping/biodataOrdering.ts`: Shared source-order sorting (`sortBySourceOrder`, `buildOrderedPreviewItems`) and legacy `PersonalInfo` -> `AdditionalDetailEntry[]` adapter (`deriveAdditionalDetailsFromLegacyPersonalInfo`).
- `lib/document-processing/mapping/biodataEditorState.ts`: Pure state updaters for date picker, time picker, ambiguous date confirmation, and submission payload preparation.
- `components/document/BiodataPreview.tsx`: Formatted profile-document preview component driven by the single authoritative `biodata` state.
- `VASTALLY_BIODATA_REVIEW_UX_IMPROVEMENT.md`: Final deliverable report.
- `docs/implementation/2026-11-27-simplify-biodata-review-preserve-labels-preview.md`: This implementation record.

### Files Modified
- `types/biodata.ts`: Added `candidateNameLabel`, `AdditionalFieldKind`, `AdditionalDetailEntry`, `additionalDetails`, and `sourceOrder` across structured entry types.
- `lib/document-processing/normalization/dateNormalizer.ts`: Added `to24HourTime`, `format24HourTo12Hour`, `formatIsoDateToReadable`, and `formatDateAndTimeDisplay`.
- `lib/document-processing/parsing/sectionParser.ts`: Added `sourceOrder` tracking on parsed items and OCR `"Address H "` separator repair.
- `lib/document-processing/parsing/nameParser.ts`: Preserved `primaryLabel` when candidate name is explicitly labeled.
- `lib/document-processing/parsing/educationParser.ts` & `employmentParser.ts`: Propagated `sourceOrder`.
- `lib/document-processing/parsing/biodataParser.ts`: Routed all dynamic label-value pairs into `additionalDetails` and `familyDetails` preserving exact source labels and contiguous `1..N` `sourceOrder` without duplicating fields in `personalInfo`.
- `lib/document-processing/mapping/schemaMapper.ts` & `validation/biodataValidator.ts`: Updated to map/validate `additionalDetails` in source order while retaining backward-compatible support for legacy `personalInfo` submissions.
- `lib/db/in-memory-store.ts` & `lib/db/firestore-store.ts`: Expanded `SENSITIVE_LABELS` so preserved labels such as `"Contact No"` and `"Address"` continue to be stripped from public feed projections.
- `components/document/BiodataReviewEditor.tsx`, `DocumentProcessing.module.css`, and `components/admin/AdminDashboard.tsx`: Simplified edit UI to 5 sections, added native date/time pickers, added top/bottom Preview buttons and Preview view, and updated Admin review modal to render `additionalDetails` cleanly.
- `tests/biodata-parser.test.ts`, `tests/biodata-review-ui.test.ts`, `tests/document-extraction.test.ts`, `tests/submission-service.test.ts`: Updated and expanded regression, UI, and submission tests.

---

## Part D — Verification

- `npm test` (`vitest run`): **10 test files, 81 tests passed (`0` failed)** in `3.34s`.
- `npm run typecheck` (`tsc --noEmit`): **Exit code 0**.
- `npm run lint` (`next lint`): **Exit code 0 (`No ESLint warnings or errors`)**.
- `npm run build` (`next build`): **Exit code 0 (`19/19` static/dynamic routes compiled cleanly)**.

---

## Part E — Remaining Work

- **Not Executed Locally:** Interactive live-OAuth browser upload/date-picker interaction against `auth.yetvast.com` (UI structure, controls, source ordering, and state synchronization were verified via React server rendering and pure state-transition tests in Vitest).
- **Future Consideration:** Expand `SENSITIVE_LABELS` if custom user-authored contact labels beyond standard `Contact No`/`Phone`/`Mobile`/`Email`/`Address` variants should be hidden from the public feed.
