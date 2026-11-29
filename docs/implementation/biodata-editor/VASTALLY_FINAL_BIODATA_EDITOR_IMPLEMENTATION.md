# VastAlly — Final Biodata Editor UX, Flexible Contact Management, Drag-and-Drop Ordering and Profile Preview

**Date:** 2026-11-27  
**Product:** VastAlliance (`vastally`)  
**Status:** Implemented & Verified (`83/83` Vitest tests, `tsc --noEmit`, `next lint`, and `next build` passing)

---

## 1. Final Form Architecture

`components/document/BiodataReviewEditor.tsx` renders **four primary sections** in this exact order:

1. **Candidate Details (`1. Candidate Details`)**
2. **Employment Details (`2. Employment Details`)**
3. **Education Details (`3. Education Details`)**
4. **Contact Details (`4. Contact Details`)**

Removed legacy UI groups/sections from the editor:
- Personal Information
- Family Details
- Family Background Summary
- Personal Description
- Horoscope
- Additional Details

A single authoritative `StructuredBiodata` React state drives Edit mode, Drag-and-Drop reordering, native Date/Time controls, Biodata Preview, the collapsible JSON Inspector, and Submission preparation (`prepareBiodataSubmissionPayload`), preventing stale divergence when toggling between Edit and Preview.

---

## 2. Candidate Details Implementation

- **Mandatory Candidate Identity:** The candidate name field renders at the top of **Candidate Details** preserving `biodata.candidateNameLabel` when explicitly labeled in the extracted document (fallback `"Candidate Name"`), remains required before Preview/Submit, and preserves multiple-candidate confirmation prompts when ambiguous candidates exist.
- **Unified Dynamic Label-Value Rows (`candidateDetails`):** `lib/document-processing/parsing/biodataParser.ts` routes all personal attributes (birth date, birth time, birthplace, height, complexion, salary, religion/caste), horoscope attributes (`Rashi`, `Star`, `Gothram`), family attributes (`Father's Name`, `Father's Occupation`, `Mother's Name`, `Mother's Occupation`, sibling rows), personal descriptions, and custom extracted key-value pairs into `StructuredBiodata.candidateDetails: BiodataDetailEntry[]`, keeping original labels and initial `sourceOrder` / `sortOrder`.
- **Native Date & Time Inputs:** `fieldKind` (`"date"`, `"time"`, `"date_time"`, `"text"`) renders native `<input type="date">` and/or `<input type="time">` controls while preserving original labels and `originalValue`. Combined fields (e.g., `Birth Date and Time: 27th July 1997, 10:43pm`) display separate synced Date and Time controls alongside the formatted readable value. Ambiguous dates (`isAmbiguous: true`) retain raw extracted text without silent reformatting and prompt explicit user confirmation.
- **Editable & Extensible:** Users can edit labels and values inline, add custom rows (`+ Add Candidate Detail`), drag rows to reorder, or open the left-side handle menu to delete or shift rows. Unclassified text lines remain surfaced inline inside Candidate Details for promotion or dismissal.

---

## 3. Employment and Education Implementation

- **Employment Details (`employment: EmploymentEntry[]`):** Repeatable structured records supporting `Designation / Job Title`, `Company / Employer`, `Work Location`, and `Experience Duration`, with add/delete actions, left-side drag handle reordering (`SortableRowWithMenu`), and `Move Up` / `Move Down` / `Delete` handle menu actions.
- **Education Details (`education: EducationEntry[]`):** Repeatable structured records supporting `Qualification / Degree`, `Specialization / Major`, `University / Institution`, and `Graduation Year`, with matching add/delete and sortable ordering controls.

---

## 4. Contact Management Implementation

- **Flexible Label-Value Model (`contactDetails: BiodataDetailEntry[]`):** Replaced fixed/mixed phone fields with arbitrary `[Label] [Value]` rows in **4. Contact Details**.
- **Parser Behavior:** `biodataParser.ts` classifies contact-section rows and explicit phone/WhatsApp/email/address labels into `contactDetails`, splitting multi-number lines (e.g., `"Contact No: +10911922933, +17611711811"`) into independent rows preserving original label `"Contact No"`.
- **No Artificial Constraints:**
  - Users can add any number of contact entries (`+ Add Contact Entry`) with any custom label (e.g., `Contact No`, `WhatsApp`, `Office Contact`, `Email`, `Address`).
  - Users can edit both labels and values, reorder rows via drag-and-drop, and delete rows via the handle context menu.
  - Empty contact entries are permitted in state and in `prepareBiodataSubmissionPayload` / `validateBiodata`; phone numbers are not required.
  - Inline live `ContactActionLinks` render next to contact inputs when a valid phone number is entered.

---

## 5. Phone and WhatsApp URL Handling

Implemented in `lib/document-processing/normalization/phoneNormalizer.ts` (`buildPhoneActionLinks`, `extractPhoneActionLinks`) and rendered via `components/document/ContactActionLinks.tsx`:

- **Normalization Rules (`buildPhoneActionLinks`):**
  1. Rejects empty strings, emails (`@`), letters (`[a-zA-Z]` such as street addresses), invalid punctuation, or values whose digits are outside `7..15` length.
  2. Strips spaces, hyphens, parentheses, and dots when constructing action URLs, while leaving the user's displayed string untouched.
  3. **International prefix:** If input begins with `+`, preserves its country code (`+60123456789` -> `tel:+60123456789`, `https://wa.me/60123456789`).
  4. **Default India (`+91`):** If input has no `+` prefix:
     - 12 digits already starting with `91` -> `+{digits}` (never double-prepends `91`).
     - 11 digits starting with trunk `0` -> strips leading `0` and prepends `+91`.
     - Otherwise -> prepends `+91` (`98765 43210` -> `tel:+919876543210`, `https://wa.me/919876543210`).
- **Working Links:** Renders accessible `<a>` links (`Phone` with `tel:<e164Number>` and `MessageCircle` with `https://wa.me/<whatsappNumber>`, `target="_blank"`, `rel="noopener noreferrer"`), styled cleanly for desktop and mobile tap targets (`34px x 34px`).

---

## 6. Drag-and-Drop Implementation

Implemented with `@dnd-kit/core` (`^6.3.1`), `@dnd-kit/sortable` (`^10.0.0`), and `@dnd-kit/utilities` (`^3.2.2`):

- **Left-Side Handle Wrapper (`components/document/SortableRowWithMenu.tsx`):** Every row in `Candidate Details` and `Contact Details`, plus every card in `Employment Details` and `Education Details`, is wrapped in `SortableRowWithMenu`.
- **Desktop & Mobile Gesture Differentiation:**
  - `MouseSensor` with `activationConstraint: { distance: 6 }` prevents tiny clicks from starting drags.
  - `TouchSensor` with `activationConstraint: { delay: 250, tolerance: 6 }` enables long-press drag reordering on mobile.
  - `.dragHandleButton` in `components/document/DocumentProcessing.module.css` uses `touch-action: none`, `38px x 38px` touch target, and non-text-selectable grip handle (`GripVertical`).
  - Visual feedback includes `.sortableItemDragging` (dashed border, muted background, reduced opacity) at the slot position and `DragOverlay` (`.sortableOverlay`) following the dragged item.
- **State Helper:** `reorderEntries()` in `lib/document-processing/mapping/biodataEditorState.ts` updates the array order immediately on drop and re-indexes `sortOrder` (`1..N`).

---

## 7. Context Menu and Delete Behavior

- **Click vs. Drag Separation:** `BiodataReviewEditor` sets `wasDraggingRef.current = true` during active drags (`onDragStart` / `onDragEnd`). Clicking `.dragHandleButton` without dragging opens a positioned dropdown menu (`role="menu"`, `aria-haspopup="menu"`, `aria-expanded`) instead of deleting immediately.
- **Menu Actions:**
  - `Delete` (styled with `.handleMenuItemDanger`): closes the menu and deletes only that item, re-indexing remaining rows' `sortOrder`.
  - `Move Up` / `Move Down`: accessible keyboard/pointer fallback ordering actions (disabled at boundaries).
- **Dismissal & Non-Clipping:** Outside `pointerdown` and `Escape` key listeners close the open menu; `.handleContextMenu` sits at `position: absolute; z-index: 60` relative to `.dragHandleAnchor` outside clipping scroll bounds inside cards.

---

## 8. Ordering Persistence

- **Dual Provenance vs. Display Order:**
  - `sourceOrder` on `BiodataDetailEntry`, `EducationEntry`, and `EmploymentEntry` retains the original document extraction position and is never overwritten when rows are dragged or moved.
  - `sortOrder` stores the user's current customized display order (`1..N`), updated on drag-drop, menu move/delete, and `prepareBiodataSubmissionPayload()`.
- **End-to-End Persistence Path:**
  - Review Editor State <-> `BiodataPreview` (`buildBiodataPreviewViewModel` uses `sortByDisplayOrder` honoring `sortOrder` first, then `sourceOrder`).
  - `DocumentSubmissionRecord.biodata` stores full `StructuredBiodata` (preserving `sourceOrder` and `sortOrder`) via `POST /api/submissions`.
  - `mapBiodataToProfileInput` maps normalized 4 sections into `ProfileDetailItem` objects carrying `section?: ProfileDetailSection` (`"candidate" | "employment" | "education" | "contact"`) and sequential `sortOrder`.
  - `services/profile.service.ts`, `services/submission.service.ts`, `lib/db/in-memory-store.ts`, and `lib/db/firestore-store.ts` persist `section` and `sortOrder` into `ProfileRecord` and sort `PublicProfileItem.details` by `sortOrder`.

---

## 9. Preview and Public Profile Consistency

- **Shared Presentation Component (`components/document/BiodataProfileView.tsx`):** Used across:
  1. `components/document/BiodataPreview.tsx` (in-editor Preview mode with `Back to Edit` and `Submit Biodata`).
  2. `app/feed/page.tsx` (Approved Public Profile detail modal).
  3. `components/admin/AdminDashboard.tsx` (Admin `View Full Profile` and `Review Submission` modals).
- **Consistent 4-Group Layout:** Renders Candidate Details, Employment Details, Education Details, and Contact Details in their saved `sortOrder`, displaying working Phone & WhatsApp links via `ContactActionLinks` wherever contact items are rendered, without exposing internal extraction provenance (`sourceText`, `confidenceBasis`, `sourceOrder`) or internal IDs.
- **Contact Privacy Preserved:** `projectPublicProfile` in `lib/db/in-memory-store.ts` and `lib/db/firestore-store.ts` filters out any detail matching `isSensitiveDetail(d)` (`d.section === "contact" || SENSITIVE_LABELS.has(d.label.toLowerCase())`), expanding `SENSITIVE_LABELS` to include `"office contact"`, `"work contact"`, `"whatsapp"`, `"whatsapp no"`, `"whatsapp number"`, etc., so custom contact labels are never exposed on the public `/feed` API/UI unless permitted, while authorized Admin and Owner previews continue to display them with active Phone/WhatsApp icons.

---

## 10. JSON and Firestore Compatibility

- **`types/biodata.ts`:** Replaced fragmented runtime duplication with `StructuredBiodata.candidateDetails?: BiodataDetailEntry[]`, `employment`, `education`, and `contactDetails?: BiodataDetailEntry[]`, retaining optional legacy fields (`personalInfo`, `familyDetails`, `additionalDetails`) for read compatibility.
- **`types/profile.ts`:** Added `ProfileDetailSection = "candidate" | "employment" | "education" | "contact"` and optional `section?: ProfileDetailSection`, `sortOrder?: number` on `ProfileDetailItem`, `CreateProfileInput.details`, `UpdateProfileInput.details`, and `PublicProfileItem.details`.
- **Backward Compatibility (`lib/document-processing/mapping/biodataOrdering.ts`):**
  - `normalizeBiodataSections()` transparently upgrades 3 formats: current 4-section payloads, previous v2 (`additionalDetails` + `familyDetails`), and legacy v0 (`personalInfo`) submissions without database migration.
  - `groupProfileDetailsIntoFourSections()` groups both section-tagged `ProfileRecord`s and legacy untagged Firestore `ProfileDetailItem[]` arrays into the 4 sections using `isContactDetailLabel()` and employment/education label matching while preserving `sortOrder`.

---

## 11. Tests Executed

`npm.cmd test` (`vitest run`) executed after all edits and passed **10 test files, 83/83 tests** (`Duration: 4.31s`):

- `tests/profile-id.test.ts` — 7 passed
- `tests/uuid.test.ts` — 7 passed
- `tests/auth-session.test.ts` — 4 passed
- `tests/biodata-parser.test.ts` — 20 passed (including 4-section parsing, `candidateDetails` + `contactDetails` routing, custom labels, empty contacts, `+91` default & international phone normalization, duplicate `91` prevention, invalid/email suppression, `sortOrder` vs `sourceOrder`)
- `tests/document-extraction.test.ts` — 14 passed
- `tests/biodata-review-ui.test.ts` — 5 passed (4-section DOM rendering & prohibition of removed section headers, `SortableRowWithMenu` closed/open `role="menu"` & `Delete`/`Move Up`/`Move Down`, `ContactActionLinks` `tel:` & `wa.me` rendering, 4-group Preview, DnD reorder + delete + date/time sync + Preview/Public Profile order persistence)
- `tests/profile-service.test.ts` — 8 passed
- `tests/moderation-service.test.ts` — 3 passed
- `tests/submission-service.test.ts` — 9 passed (including 4-section payload submission, `section`/`sortOrder` preservation into `ProfileRecord`, and public feed contact privacy stripping custom `"WhatsApp"`/`"Office Contact"`/`"Contact No"` labels)
- `tests/oauth-discovery.test.ts` — 6 passed

---

## 12. Build Results

- `npm.cmd run typecheck` (`tsc --noEmit`): **Passed (exit code 0, zero TypeScript errors)**
- `npm.cmd run lint` (`next lint`): **Passed (`✔ No ESLint warnings or errors`, exit code 0)**
- `npm.cmd run build` (`next build`, Next.js 15.1.11): **Passed (`19/19` routes compiled and generated cleanly, exit code 0)**

---

## 13. Remaining Limitations

- **Interactive Pointer/Touch Browser Verification Not Run Locally:** Pointer drag gestures (`MouseSensor`), 250ms touch long-press (`TouchSensor`), and live modal click-outside interactions were not driven in a live headless/interactive browser session locally because the root page (`/`) is gated behind `auth.yetvast.com` OAuth session credentials; SSR output (`renderToStaticMarkup`), pure array reorder/state-transition logic, `@dnd-kit` prop wiring, and sensor configuration were verified through automated Vitest tests and TypeScript compilation.
- **Public Feed Contact Visibility:** Under VastAlly's existing privacy policy, all `contact`-section entries remain stripped from public `/api/feed` responses (`projectPublicProfile`); therefore, the Phone and WhatsApp icon buttons render on Approved Public Profiles only if contact items are explicitly permitted/present in the projected `details` array (and always render in owner Preview and Admin profile/submission modals).
