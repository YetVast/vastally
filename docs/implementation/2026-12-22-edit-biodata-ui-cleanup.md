# Implementation Record: VMV Edit Bio-Data Screen Cleanup

**Date:** 2026-12-22  
**Repository:** `vastally` (VMV – Vast Matches Verse)  
**Scope:** UI simplification for the Edit Bio-Data screen (CSS Modules + VMV design tokens; no backend or data-model changes).

---

## Part A — Original Implementation Prompt

```text
Clean up the VMV Edit Bio-Data screen as follows:

1. **Remove the entire Edit Bio-Data header row** containing the title, Profile ID description, Preview button and Inspect JSON button. It is redundant and takes unnecessary vertical space. Keep the profile identification banner above it.

2. **Simplify the Candidate Details section.** Keep the Bride/Groom name, Profile Type dropdown, Date of Birth and Birth Time fields unchanged.

3. Immediately below Birth Time, display five compact action buttons in one horizontal row:
   - + Add Detail
   - + Employment Details
   - + Education Details
   - + Family Details
   - + Contact Details

4. **Expandable sections:** Initially, Employment, Education, Family and Contact Details must be collapsed. When a user clicks the corresponding button, expand that section and display its existing fields and functionality exactly as currently implemented.

5. Clicking an already expanded section's button should collapse it again. Allow multiple sections to remain expanded simultaneously.

6. Keep the existing Add Detail functionality for custom biodata fields.

7. Preserve all existing data, validation, drag-and-drop ordering, upload functionality, Preview, Inspect JSON and Save Bio-Data functionality. Move Preview and Inspect JSON to an appropriate compact location rather than removing their functionality.

8. Maintain consistent button sizing, spacing and alignment. Make the action buttons responsive, wrapping neatly on smaller screens.

Use existing CSS Modules and VMV design tokens. No Tailwind CSS.

**Important:** This is a UI simplification, not a data-model or backend change. Do not modify Firestore schemas, GitHub storage, Seeker registration, authentication or existing persistence logic.
```

### Clarifications & Scope
- **In scope:** Presentation and local UI expand/collapse state for the Edit Bio-Data screen (`EditSeekerBiodataClient` and opt-in props on `BiodataReviewEditor`), CSS Modules styling, and automated test updates for the new Edit Bio-Data layout.
- **Out of scope:** Firestore schemas, GitHub storage, Seeker registration, authentication, API routes, validation rules, drag-and-drop ordering logic, and persistence behavior.
- **Backward compatibility:** Default `BiodataReviewEditor` behavior (used by `ProfileWorkflowContainer.tsx` and verified by `tests/biodata-review-ui.test.ts`) remains unchanged via opt-in boolean props (`hideEditorHeader` and `collapsibleSections`, both defaulting to `false`).

---

## Part B — Initial Repository Findings

### Relevant Files Identified
- `components/biodata/EditSeekerBiodataClient.tsx` — Wrapper for the Edit Bio-Data routes (`app/editBioData/[seekerUniqueId]/page.tsx` and `app/[unitSlug]/editBioData/[seekerUniqueId]/page.tsx`). Renders the top profile identification banner (`.contextBar`) and `BiodataReviewEditor`.
- `components/biodata/EditSeekerBiodata.module.css` — CSS Module styles for the Edit Bio-Data wrapper.
- `components/document/BiodataReviewEditor.tsx` — Shared review/edit form used by both `EditSeekerBiodataClient.tsx` and `ProfileWorkflowContainer.tsx`.
- `components/document/DocumentProcessing.module.css` — CSS Module styles for `BiodataReviewEditor` using VMV design tokens (`--primary`, `--secondary`, `--brand-border`, `--border`, `--radius-md`, etc.).
- `tests/biodata-editor-and-file-uploads.test.tsx` — Integration and SSR rendering tests for the Edit Bio-Data screen and GitHub file uploads.
- `tests/biodata-review-ui.test.ts` — Tests for the default `BiodataReviewEditor` workflow.

### Pre-Change State & Gaps
- `EditSeekerBiodataClient.tsx` rendered both `.contextBar` (profile badge, Profile ID code, owner info, Back link) and `BiodataReviewEditor`'s `.editorHeader` (title "Edit Bio-Data", subtitle with redundant Profile ID description, Preview button, and Inspect JSON button).
- All five sections (Candidate/Bride/Groom Details, Employment Details, Education Details, Family Details, and Contact Details) were unconditionally expanded in `BiodataReviewEditor`.
- `+ Add Detail` appeared both at the bottom of Candidate/Bride/Groom Details and in the footer actions row.
- `tests/biodata-review-ui.test.ts` asserts that the non-simplified `BiodataReviewEditor` keeps all 5 sections visible immediately and renders Preview in both top and bottom toolbars.

---

## Part C — Implementation Report

### Files Modified
1. `components/document/BiodataReviewEditor.tsx`
   - Added two optional opt-in props (both default to `false`):
     - `hideEditorHeader?: boolean` — Hides the `.editorHeader` row (title, subtitle, Preview, Inspect JSON) and relocates the `Inspect JSON` toggle button to the compact footer beside `Preview` and `Save Bio-Data`.
     - `collapsibleSections?: boolean` — Renders the compact five-button horizontal action row (`+ Add Detail`, `+ Employment Details`, `+ Education Details`, `+ Family Details`, `+ Contact Details`) immediately below the candidate detail rows (which contain Date of Birth and Birth Time), hides the redundant bottom/footer `+ Add Detail` duplicates, and controls visibility of Employment, Education, Family, and Contact Details via independent boolean toggles.
   - Added `expandedSections` state initialized to `{ employment: !collapsibleSections, education: !collapsibleSections, family: !collapsibleSections, contact: !collapsibleSections }`.
   - Added `toggleSection(section)` so clicking a button expands/collapses only that section while allowing multiple sections to stay open simultaneously.
   - Added `aria-expanded`, `aria-controls`, and section IDs (`section-employment-details`, `section-education-details`, `section-family-details`, `section-contact-details`) for accessibility.
   - Extracted `renderJsonInspector()` so the JSON inspector drawer renders cleanly above `.footerActions` when `hideEditorHeader` is `true`, and after `.editorHeader` when `false`.
   - Kept all existing fields, validation, drag-and-drop `DndContext`/`SortableContext`, upload slot, `BiodataPreview`, and submit handlers intact.

2. `components/document/DocumentProcessing.module.css`
   - Added `.quickSectionActionsRow` (`display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem; width: 100%; padding-top: 0.25rem;`).
   - Added `.quickSectionActionButton` using existing VMV design tokens (`--secondary`, `--primary`, `--brand-border`, `--radius-md`), uniform compact sizing (`min-height: 36px; padding: 0.42rem 0.72rem; font-size: 0.8rem; font-weight: 600; white-space: nowrap;`).
   - Added `.quickSectionActionButtonActive` (`background-color: var(--primary); color: var(--primary-foreground); border-color: var(--primary);`) to visually indicate expanded sections.
   - Added responsive mobile wrapping inside `@media (max-width: 640px)` (`flex: 1 1 calc(50% - 0.25rem); min-height: 38px;`).
   - Pure CSS Modules; zero Tailwind classes added.

3. `components/biodata/EditSeekerBiodataClient.tsx`
   - Removed the redundant `editorTitle` and `editorSubtitle` props from the `<BiodataReviewEditor />` call.
   - Passed `hideEditorHeader={true}` and `collapsibleSections={true}` to `<BiodataReviewEditor />`.
   - Kept `.contextBar` (profile identification banner), upload handling, save handling, and status banners completely unchanged.

4. `tests/biodata-editor-and-file-uploads.test.tsx`
   - Updated the Edit Bio-Data SSR assertions to verify:
     - Profile identification banner retains `seekerUniqueId`.
     - Redundant `>Edit Bio-Data<` header row and subtitle are removed.
     - Compact 5-button action bar (`data-testid="quick-section-actions"`) renders inside Bride Details below `Upload Photos / Bio-Data` and `Date of Birth`.
     - All 4 expandable sections (`Employment Details`, `Education Details`, `Family Details`, `Contact Details`) are initially collapsed (`aria-expanded="false"`, section containers absent from DOM).
     - `Preview`, `Inspect JSON`, and `Save Bio-Data` remain available in the compact footer.

### Data Model / Backend / Security Impact
- **None.** No changes were made to Firestore schemas, GitHub storage, Seeker registration, authentication, authorization boundaries, or API routes.

---

## Part D — Verification

### Automated Tests (`vitest`)
Command:
```powershell
npx.cmd vitest run tests/biodata-editor-and-file-uploads.test.tsx tests/biodata-review-ui.test.ts
```
Result: **PASS** (Exit code `0`)
```text
 Test Files  2 passed (2)
      Tests  12 passed (12)
   Start at  23:37:04
   Duration  6.44s (transform 2.71s, setup 0ms, collect 6.22s, tests 734ms, environment 2ms, prepare 1.56s)
```
- `tests/biodata-review-ui.test.ts`: 6 passed (305ms)
- `tests/biodata-editor-and-file-uploads.test.tsx`: 6 passed (429ms)

### Static Typecheck (`tsc --noEmit`)
Command:
```powershell
npm.cmd run typecheck
```
Result: **PASS** (Exit code `0`, zero errors, duration 12s)

### Linter (`next lint`)
Command:
```powershell
npm.cmd run lint
```
Result: **PASS** (Exit code `0`, zero errors). Only pre-existing `@next/next/no-img-element` warnings in untouched files (`AddProfileForm.tsx`, `AdminDashboard.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`).

### Production Build & Full Suite
- **Not run** in this session to keep verification fast and focused on the UI-only change.

---

## Part E — Remaining Work

- **Implemented & Tested:** Simplified Edit Bio-Data header removal, 5-button horizontal action bar, independent expand/collapse state for Employment, Education, Family, and Contact Details, compact footer relocation of `Inspect JSON` alongside `Preview` and `Save Bio-Data`, CSS Modules styling with VMV design tokens, and SSR unit tests.
- **Not Executed:** Full production build (`npm.cmd run build`) and interactive browser visual/click-through verification (toggle expansion, multi-open, drag-and-drop reorder after adding custom fields, and responsive wrapping at narrow viewport widths).
- **Recommended Next Steps:** Visually verify the Edit Bio-Data page in desktop and mobile viewports to confirm all five buttons sit comfortably on one horizontal line on desktop and wrap cleanly on mobile.
- **Note on Existing Custom Details:** In profiles that already have custom biodata rows after Birth Time, the 5-button bar sits directly below the full sortable Candidate/Bride/Groom Details list so that a single `SortableContext` continues to support drag-and-drop reordering across all rows without splitting the list.
