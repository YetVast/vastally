# VastAlly — Final Biodata Editor UX, Flexible Contact Management, Drag-and-Drop Ordering and Profile Preview Implementation Record

**Date:** 2026-11-27  
**Product:** VastAlliance (`vastally`)  
**Scope:** Exact 4-Section Editor, Flexible Contact Details, Phone & WhatsApp Action Links, `@dnd-kit` Drag-and-Drop Reordering + Click Context Menu, `sortOrder` Persistence, and Shared Preview/Public Profile Layout  
**Status:** Implemented & Verified

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

````markdown
VastAlly — Final Biodata Editor UX, Flexible Contact Management, Drag-and-Drop Ordering and Profile Preview
The biodata extraction and parsing pipeline is working. I now want to finalize the biodata review form and public profile presentation.
Inspect the existing implementation before making changes.
Do not rewrite working OCR, parsing, authentication, Firestore, submission, admin approval or public feed functionality.
1. Final form structure
The review form must contain exactly four primary sections in this order:
Candidate Details
Employment Details
Education Details
Contact Details
Section 1: Candidate Details
All personal and miscellaneous biodata information must be displayed here as dynamic label-value fields.
This includes:
Candidate name.
Birth date.
Birth time.
Birthplace.
Height.
Complexion.
Salary.
Religion.
Community/Caste.
Rashi.
Star.
Gothram.
Father's name and occupation.
Mother's name and occupation.
Siblings' details.
Any other extracted biodata information.
Do not create separate sections for:
Personal Information.
Family Details.
Family Background Summary.
Personal Description.
Horoscope.
Additional Details.
All these attributes belong in Candidate Details.
The candidate's name must remain editable and mandatory for submission.
Do not force extracted labels into a fixed vocabulary. Preserve original labels from the source document.
Date and time inputs
When a field represents a date, use a native calendar picker.
When a field represents time, use a native time picker.
For combined fields such as Birth Date and Time, preserve the original label while providing separate date and time controls.
Preserve original extracted values and provenance.
Do not silently normalize ambiguous dates.
Section 2: Employment Details
Keep employment as repeatable structured records.
Fields:
Designation / Job Title.
Company / Employer.
Work Location.
Experience Duration.
Allow adding and deleting employment records.
Section 3: Education Details
Keep education as repeatable structured records.
Fields:
Qualification / Degree.
Specialization / Major.
University / Institution.
Graduation Year.
Allow adding and deleting education records.
Section 4: Contact Details
This section must use flexible label-value entries, similar to Candidate Details.
Examples:
Label
Value
Contact No
+91 9876543210
WhatsApp
+91 9876543210
Office Contact
+91 9876543211
Email
[candidate@example.com](mailto:candidate@example.com)
Address
Hyderabad, India
Requirements:
Users can add any number of contact entries.
Users can use any label they want.
Users can edit both label and value.
Users can delete individual entries.
Empty contact entries are permitted.
Do not require a phone number.
Do not impose a fixed number of phone fields.
Preserve original labels and order.
Do not discard multiple phone numbers extracted from a document.
2. Phone and WhatsApp actions in profile and preview
Every valid phone-number contact entry must support two independent actions:
Phone icon
Clicking it should initiate a phone call using a tel: URL.
WhatsApp icon
Clicking it should open WhatsApp using the appropriate WhatsApp URL:
https://wa.me/<phone_number>
Phone normalization
Use India as the default country when a number has no international prefix.
Rules:
If a number begins with +, preserve its international country code.
If a number has no + prefix, prepend +91.
Do not prepend +91 twice.
Strip spaces, hyphens and formatting characters when constructing action URLs.
Do not modify the user's displayed contact value unnecessarily.
Validate that the remaining value contains a usable phone number.
Do not render phone or WhatsApp actions for empty or invalid values.
Examples:
Stored value
Action number
9876543210
919876543210
+919876543210
919876543210
+60123456789
60123456789
98765 43210
919876543210
Use the same contact-action logic in:
Biodata preview.
Approved public profile.
Individual profile detail view, wherever applicable.
Use appropriate accessible icons and tooltips.
Phone and WhatsApp actions must be actual working links, not decorative icons.
Do not expose contact information to public users unless the existing profile privacy and publication rules explicitly permit it.
3. Drag-and-drop ordering
Every editable label-value field must have a drag handle positioned on its left side.
Apply this to:
Candidate Details entries.
Contact Details entries.
Other dynamic label-value rows.
Also provide consistent ordering controls for repeatable Employment and Education records.
Interaction requirements
The drag handle must support:
Long press and drag
On desktop and mobile, users can long-press the handle and drag an item to another position.
Show a visual indication of the item being dragged.
Show the insertion position.
Update the list immediately after dropping.
Support touch interaction without accidental page scrolling where practical.
Click on drag handle
Clicking the handle without initiating a drag should open a small dropdown/context menu.
The menu must contain a Delete option.
Selecting Delete removes that field.
Clicking outside closes the menu.
Important: distinguish a normal click from a drag gesture. Do not make clicking the handle immediately delete the field.
Use a maintained drag-and-drop library if one already exists in the project. Otherwise, select an appropriate solution that supports both pointer and touch interactions.
Avoid implementing a fragile custom drag engine unless necessary.
4. Persist ordering
Ordering is part of the actual biodata data, not just temporary UI state.
Requirements:
Persist the order of Candidate Details entries.
Persist the order of Contact Details entries.
Persist the order of Employment records.
Persist the order of Education records.
Preserve the order after navigating away and returning.
Preserve the order after editing and submitting.
Preserve the order in Firestore.
Preserve the order in the approved public profile.
Ensure Preview reflects the latest ordering.
Use explicit ordering metadata such as sortOrder or an equivalent existing mechanism.
For extracted fields, retain sourceOrder as extraction provenance where appropriate.
Do not confuse original document order with the user's current customized display order. Keep them separately if both are needed.
5. Preview and public profile consistency
Maintain a functional Preview button.
Preview must use the latest authoritative form state.
Present the biodata in a clean, professional matrimonial profile layout.
The preview must contain exactly the four logical content groups:
Candidate Details.
Employment Details.
Education Details.
Contact Details.
Candidate Details and Contact Details must render their label-value entries in their saved order.
Employment and Education should render their respective structured records.
Phone contacts must display working Phone and WhatsApp icons.
Provide:
Back to Edit.
Submit Biodata.
No changes should be lost when returning to the editor.
The approved public profile must use the same ordering and contact-action logic as Preview.
Do not expose internal extraction provenance, private document paths or internal database IDs.
6. JSON and data architecture
Inspect the existing JSON model and Firestore schema before modifying them.
The authoritative model must support:
Candidate identity.
Candidate Details as dynamic label-value entries.
Employment as repeatable structured records.
Education as repeatable structured records.
Contact Details as repeatable label-value entries.
Original source labels.
Original source order.
User-customized display order.
Extraction provenance.
Avoid duplicating the same information across old and new properties.
Implement backward-compatible mapping for existing submissions.
Do not break:
ProfileRecord.
Firestore submission persistence.
Existing approved profiles.
Admin moderation.
Public feed filtering.
If migration or compatibility mapping is required, implement and test it.
7. Responsive UI
The drag handle and context menu must work on desktop and mobile.
Requirements:
Clear drag handle.
Adequate touch target.
Visible drag state.
No accidental deletion.
Context menu must not be clipped by cards or scroll containers.
Label and value inputs should remain usable on narrow screens.
Preview should be readable on mobile.
Phone and WhatsApp actions should be easy to tap.
Maintain the existing VastAlly visual identity and CSS Modules architecture.
8. Regression tests
Test:
Dynamic candidate field creation and deletion.
Dynamic contact field creation and deletion.
Empty contact entries.
Custom labels.
Multiple phone numbers.
International phone numbers.
Default +91 prefix handling.
No duplicate country-code prefix.
Phone action URL generation.
WhatsApp action URL generation.
Invalid phone suppression.
Drag reorder on candidate fields.
Drag reorder on contact fields.
Click-handle context menu.
Delete through context menu.
Ordering persistence.
Employment and education reordering.
Preview reflects current edits and ordering.
Public profile retains the saved order.
Backward compatibility with existing Firestore profiles.
Contact privacy.
9. Quality gates
Run:
npm test npm run typecheck npm run lint npm run build
Fix failures and rerun until all pass.
Do not remove existing tests or weaken existing validations.
10. Final report
Create:
VASTALLY_FINAL_BIODATA_EDITOR_IMPLEMENTATION.md
Include:
Final form architecture.
Candidate Details implementation.
Employment and Education implementation.
Contact management implementation.
Phone and WhatsApp URL handling.
Drag-and-drop implementation.
Context menu and delete behavior.
Ordering persistence.
Preview/public profile consistency.
JSON and Firestore compatibility.
Tests executed.
Build results.
Remaining limitations.
Start by inspecting the existing implementation. Make targeted changes and preserve working functionality.
````

---

## Part B — Initial Repository Findings

Prior to making changes for this final UX stage, inspection of the repository revealed:
1. `BiodataReviewEditor.tsx` had 5 sections (`1. Candidate Details`, `2. Education`, `3. Employment`, `4. Family Details`, `5. Additional Details`), whereas the finalized UX consolidates `Family Details` and personal/horoscope/miscellaneous attributes into `1. Candidate Details`, puts Employment second, Education third, and introduces a dedicated flexible `4. Contact Details` section.
2. `package.json` had no drag-and-drop library installed, and editor rows only supported fixed inline delete buttons without left-side drag handles, long-press touch reordering, or click context menus.
3. `StructuredBiodata` separated `familyDetails` and `additionalDetails` and tracked only `sourceOrder` without a separate user-customizable `sortOrder`, while `ProfileDetailItem` lacked explicit `section` and `sortOrder` metadata for consistent 4-section public/detail rendering.
4. `lib/document-processing/normalization/phoneNormalizer.ts` had no `tel:` / `https://wa.me/` action builder handling India `+91` default rules without double-prepending `91`.
5. `app/feed/page.tsx` and `components/admin/AdminDashboard.tsx` rendered public/admin detail views via ad-hoc flat lists rather than a unified 4-section component with `ContactActionLinks`.

---

## Part C — Implementation Report

### Files Created
- `components/document/SortableRowWithMenu.tsx` — Sortable wrapper with left-side grip handle, `@dnd-kit/sortable` drag attributes/listeners, pointer-click vs. drag discrimination (`wasDraggingRef`), outside-click/Escape dismissal, and `role="menu"` context menu (`Delete`, `Move Up`, `Move Down`).
- `components/document/ContactActionLinks.tsx` — Working accessible `tel:` and `https://wa.me/<number>` icon links (`Phone` and `MessageCircle` from `lucide-react`) rendered only for valid phone values.
- `components/document/BiodataProfileView.tsx` — Shared 4-group profile renderer (`Candidate Details`, `Employment Details`, `Education Details`, `Contact Details`) used consistently by Preview, Approved Public Profile modal, and Admin profile/submission modals without exposing internal provenance or IDs.
- `VASTALLY_FINAL_BIODATA_EDITOR_IMPLEMENTATION.md` — Final implementation report requested by the prompt.
- `docs/implementation/2026-11-27-final-biodata-editor-dnd-contact-preview.md` — This mandatory engineering implementation record.

### Files Modified
- `package.json` & `package-lock.json` — Installed `@dnd-kit/core`, `@dnd-kit/sortable`, and `@dnd-kit/utilities`.
- `types/biodata.ts` — Introduced `BiodataDetailEntry` with independent `sourceOrder` and `sortOrder`; added `sortOrder?` on `EducationEntry`, `EmploymentEntry`, `FamilyDetailEntry`; added `candidateDetails?` and `contactDetails?` on `StructuredBiodata` while retaining legacy optional properties for backward compatibility.
- `types/profile.ts` — Added `ProfileDetailSection = "candidate" | "employment" | "education" | "contact"`, `section?`, and `sortOrder?` on `ProfileDetailItem`, `CreateProfileInput.details`, `UpdateProfileInput.details`, and `PublicProfileItem.details`.
- `lib/document-processing/normalization/phoneNormalizer.ts` — Added `PhoneActionLinks`, `buildPhoneActionLinks`, and `extractPhoneActionLinks` supporting `+91` default, international `+` preservation, anti-duplicate `91`, formatting stripping, and strict validation.
- `lib/document-processing/parsing/biodataParser.ts` — Routed personal/family/horoscope/custom fields into `candidateDetails` and phone/WhatsApp/email/address/contact-section entries into `contactDetails`, assigning contiguous extraction `sourceOrder` and initial per-section `sortOrder`.
- `lib/document-processing/mapping/biodataOrdering.ts` — Added `isContactDetailLabel`, `sortByDisplayOrder`, `reindexSortOrder`, `normalizeBiodataSections` (supporting current 4-section, v2, and v0 formats), `buildBiodataPreviewViewModel`, and `groupProfileDetailsIntoFourSections`.
- `lib/document-processing/mapping/biodataEditorState.ts` — Added `reorderEntries`, `removeEntryAndReindex`, synced date/time helpers, and `prepareBiodataSubmissionPayload` (re-indexing `sortOrder` across all 4 sections and allowing empty contact entries).
- `lib/document-processing/mapping/schemaMapper.ts` — Preserved `section` and `sortOrder` when projecting 4-section biodata into `CreateProfileInput.details`.
- `lib/document-processing/validation/biodataValidator.ts` — Validated mandatory name, ambiguous dates across `candidateDetails`/`additionalDetails`/`personalInfo`, and allowed empty contact entries.
- `services/profile.service.ts` & `services/submission.service.ts` — Preserved `section` and `sortOrder` when creating/updating/approving `ProfileRecord`.
- `lib/db/in-memory-store.ts` & `lib/db/firestore-store.ts` — Updated `isSensitiveDetail` to filter `d.section === "contact" || SENSITIVE_LABELS.has(d.label.toLowerCase())` (with expanded `SENSITIVE_LABELS`) and sorted `projectPublicProfile` details by `sortOrder`.
- `components/document/BiodataReviewEditor.tsx`, `components/document/BiodataPreview.tsx`, `components/document/DocumentProcessing.module.css` — Built the 4-section `@dnd-kit` editor (`MouseSensor` 6px + `TouchSensor` 250ms/6px), unclipped handle context menus, native Date/Time pickers, flexible Contact Details with live `ContactActionLinks`, Preview/Edit state preservation, and responsive CSS Modules styles.
- `components/admin/AdminDashboard.tsx`, `app/feed/page.tsx`, `app/feed/feed.module.css` — Unified Admin `View Full Profile`, Admin `Review Submission`, and Public Feed `View Profile` modals to render `BiodataProfileView` using `groupProfileDetailsIntoFourSections` / `buildBiodataPreviewViewModel` and `ContactActionLinks`.
- `tests/biodata-parser.test.ts`, `tests/document-extraction.test.ts`, `tests/submission-service.test.ts`, `tests/biodata-review-ui.test.ts` — Updated assertions to the 4-section model and added regression coverage for phone normalization, `tel:`/`wa.me` actions, DnD ordering, handle menus, `sortOrder` persistence, Preview/Public profile consistency, backward compatibility, and contact privacy.

---

## Part D — Verification

Executed all quality gates after final edits on Windows via `npm.cmd`:

1. **Automated Test Suite (`npm.cmd test` -> `vitest run`):**
   - Result: **PASSED — 10 test files passed (10), 83 tests passed (83), 0 failed** (`Duration: 4.31s`).
   - Breakdown: `profile-id.test.ts` (7), `uuid.test.ts` (7), `auth-session.test.ts` (4), `biodata-parser.test.ts` (20), `document-extraction.test.ts` (14), `biodata-review-ui.test.ts` (5), `profile-service.test.ts` (8), `moderation-service.test.ts` (3), `submission-service.test.ts` (9), `oauth-discovery.test.ts` (6).
2. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):**
   - Result: **PASSED — Exit code 0** (zero errors).
3. **Linter (`npm.cmd run lint` -> `next lint`):**
   - Result: **PASSED — `✔ No ESLint warnings or errors` (Exit code 0)**.
4. **Production Build (`npm.cmd run build` -> `next build`, Next.js 15.1.11):**
   - Result: **PASSED — Compiled cleanly, `Generating static pages (19/19)`, Exit code 0**.

---

## Part E — Remaining Work

- **Live Pointer/Touch Browser QA:** Interactive pointer dragging, mobile long-press touch dragging (`TouchSensor` 250ms), and outside-click dismissal inside live OAuth sessions against `auth.yetvast.com` were not executed locally (authenticated route gating); automated UI rendering, menu markup, sensor wiring, and state transitions are verified in Vitest.
- **Future Public Contact Opt-In (If Desired):** Currently `isSensitiveDetail` excludes all `contact`-section details from public `/feed` responses per VastAlly's privacy rules. If opt-in public contact sharing is introduced later, only the `projectPublicProfile` predicate in `in-memory-store.ts` and `firestore-store.ts` needs to allow opted-in items through—`BiodataProfileView` and `ContactActionLinks` are already wired in `/feed`.
