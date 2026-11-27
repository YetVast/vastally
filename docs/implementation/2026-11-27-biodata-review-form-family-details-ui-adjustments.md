# VastAlly — Biodata Review Form Headings, Separated Family Details & Add Detail UI Adjustments Record

**Date:** 2026-11-27  
**Product:** VastAlliance (`vastally`)  
**Scope:** Unnumbered Section Headings, Separate `Family Details` Section (Between Education and Contact Details), `+ Add Detail` Button Renaming & Placement, and Full Verification  
**Status:** Implemented & Verified (`84/84` tests, `tsc --noEmit`, `next lint`, and `next build` passing)

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

````markdown
Make the following small UI adjustments to the existing VastAlly biodata review form:

1. Remove all section numbering from headings. Display `Candidate Details`, `Employment Details`, `Education Details`, `Family Details`, and `Contact Details` without numbers.

2. Move `Family Details` into its own separate section, positioned immediately after `Education Details` and before `Contact Details`.

3. Rename every `+ Add Field` button to `+ Add Detail`.

4. In the final form action area, position the `+ Add Detail` button immediately to the left of the `Cancel` button.

5. Add one additional `+ Add Detail` button at the bottom of the relevant label-value details section for convenient access.

Preserve existing functionality, styling, field data, ordering, drag-and-drop behavior and JSON synchronization. Do not duplicate fields or introduce unintended additional sections.

Run tests, typecheck, lint and production build after implementation. Fix any regressions.
````

---

## Part B — Initial Repository Findings

1. `components/document/BiodataReviewEditor.tsx` displayed numbered section titles (`1. Candidate Details`, `2. Employment Details`, `3. Education Details`, `4. Contact Details`) and grouped family fields inside `Candidate Details`.
2. Candidate Details used `+ Add Field` at the top of the section only, without a bottom `+ Add Detail` convenience button inside Candidate Details or a `+ Add Detail` button immediately to the left of `Cancel` in `.footerActions`.
3. `lib/document-processing/parsing/biodataParser.ts` and `lib/document-processing/mapping/biodataOrdering.ts` previously folded `family`-section and explicit family labels into `candidateDetails`.
4. `types/profile.ts` (`ProfileDetailSection`) and `components/document/BiodataProfileView.tsx` grouped rows across `candidate`, `employment`, `education`, and `contact` without a separate `family` group between Education and Contact Details.

---

## Part C — Implementation Report

### Files Created
- `docs/implementation/2026-11-27-biodata-review-form-family-details-ui-adjustments.md`: This implementation record.

### Files Modified
- `types/profile.ts` — Added `"family"` to `ProfileDetailSection` (`"candidate" | "employment" | "education" | "family" | "contact"`).
- `types/biodata.ts` — Updated section comment to reflect `familyDetails?: FamilyDetailEntry[]` positioned alongside `employment`, `education`, and `contactDetails`.
- `lib/document-processing/mapping/biodataOrdering.ts` — Added `isFamilyDetailLabel`, updated `NormalizedBiodataSections` and `FourSectionProfileViewModel` with `familyDetails`, partitioned legacy 4-section / v2 / v0 payloads cleanly without duplication in `normalizeBiodataSections`, and added `"family"` grouping (and fallback family label detection) in `buildBiodataPreviewViewModel` and `groupProfileDetailsIntoFourSections` (aliased as `groupProfileDetailsIntoSections`).
- `lib/document-processing/parsing/biodataParser.ts` — Routed `item.section === "family"` rows, recognized family labels (`isFamilyDetailLabel`), and unlabelled family-section text lines into `familyDetails` (excluded from `candidateDetails`), preserving `sourceOrder` and assigning per-section `sortOrder`.
- `lib/document-processing/mapping/biodataEditorState.ts` — Included `familyDetails` in `prepareBiodataSubmissionPayload` with sequential `sortOrder` re-indexing.
- `lib/document-processing/mapping/schemaMapper.ts` — Emitted `"family"`-tagged items immediately after `"education"` and before `"contact"` in `sortOrder`.
- `components/document/BiodataReviewEditor.tsx` —
  - Removed numbering from all section headings (`Candidate Details`, `Employment Details`, `Education Details`, `Family Details`, `Contact Details`).
  - Added dedicated **Family Details** section immediately after `Education Details` and before `Contact Details` with `@dnd-kit` drag-and-drop sorting, `SortableRowWithMenu` handle context menus, inline label/value inputs, and `+ Add Detail`.
  - Renamed `+ Add Field` -> `+ Add Detail` and updated empty-state instructional text.
  - Added one additional `+ Add Detail` button at the bottom of `Candidate Details`.
  - Positioned `+ Add Detail` immediately to the left of `Cancel` inside `.footerActions` (with client-side focus/scroll to the newly appended row when triggered from the footer).
- `components/document/DocumentProcessing.module.css` — Added `flex-wrap: wrap` to `.footerActions`.
- `components/document/BiodataProfileView.tsx`, `components/document/BiodataPreview.tsx`, `components/admin/AdminDashboard.tsx`, `app/feed/page.tsx` — Rendered `Family Details` between `Education Details` and `Contact Details` across Preview, Admin modals, and Approved Public Profile detail modal.
- `tests/biodata-parser.test.ts`, `tests/document-extraction.test.ts`, `tests/biodata-review-ui.test.ts`, `tests/submission-service.test.ts` — Updated assertions and added coverage for unnumbered headings, separate `Family Details` section order, `+ Add Detail` button placements, `Family Details` reordering, and non-duplicating migration of legacy 4-section payloads.

---

## Part D — Verification

All quality gates were executed after the final code and test edits via `npm.cmd`:

1. **`npm.cmd test` (`vitest run`):** **10 test files passed (10), 84 tests passed (84), 0 failed** (`Duration: 3.72s`).
   - `tests/uuid.test.ts` (7), `tests/profile-id.test.ts` (7), `tests/auth-session.test.ts` (4), `tests/biodata-parser.test.ts` (20), `tests/document-extraction.test.ts` (14), `tests/biodata-review-ui.test.ts` (6), `tests/profile-service.test.ts` (8), `tests/moderation-service.test.ts` (3), `tests/submission-service.test.ts` (9), `tests/oauth-discovery.test.ts` (6).
2. **`npm.cmd run typecheck` (`tsc --noEmit`):** **Passed (Exit code 0)**.
3. **`npm.cmd run lint` (`next lint`):** **Passed (`✔ No ESLint warnings or errors`, Exit code 0)**.
4. **`npm.cmd run build` (`next build`, Next.js 15.1.11):** **Passed (`Generating static pages (19/19)`, Exit code 0)**.

---

## Part E — Remaining Work

- **Live Browser Verification Not Run Locally:** Interactive browser clicks on the footer `+ Add Detail` focus-scroll behavior and pointer/touch drag gestures across the 5 sections were not run against a live OAuth session on `/`; SSR structure, button order, `@dnd-kit` wiring, and pure reorder helpers were verified via Vitest.
