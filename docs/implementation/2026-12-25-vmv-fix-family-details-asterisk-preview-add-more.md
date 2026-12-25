# VMV — Fix Family Details in Share Preview and Reposition Add More Control (2026-12-25)

**Status Legend:** Implemented | Tested | Documented | Unverified Live

---

## Part A — Original Implementation Prompt

<USER_REQUEST>
# VMV â€” FIX FAMILY DETAILS IN SHARE PREVIEW AND REPOSITION ADD MORE CONTROL

Implement the following two changes in the existing Vivaha Maha Vedika (VMV) Share Profile functionality.

## 1. Fix Father and Mother details missing from Share Profile preview

The current generated Share Profile preview and message still omit Father and Mother details, even though these details exist in the original biodata.

Additionally, change the preview formatting so that **all additional selected details appear on the same line after DOB, separated by an asterisk (*)**.

### Required preview format

**Aditya Gupta (vmv1test)**

1991-Dec-20 * Complexion: Fair * Father: Rajesh Gupta â€” Senior Physician * Mother: Kavita Gupta â€” Dentist

The generated message must follow the same format:

Aditya Gupta (vmv1test)

1991-Dec-20 * Complexion: Fair * Father: Rajesh Gupta â€” Senior Physician * Mother: Kavita Gupta â€” Dentist

[Shareable Profile URL]

### Formatting rules

1. First line: Candidate full name and unit name, both bold.
2. Second line: DOB followed by all selected additional information.
3. DOB and additional fields must be regular-weight text.
4. Separate every additional field using ` * `.
5. Never put additional information on the first line.
6. Do not create separate lines for individual additional fields.
7. Preserve complete field labels and values.
8. Do not truncate or silently omit selected fields.

### Critical: Investigate the actual data-mapping defect

Do not simply hardcode Father and Mother into the preview.

Trace the entire pipeline:

- Original biodata JSON.
- Family Details schema.
- Father and Mother field identifiers.
- Add Info Items selection state.
- Selected-field serialization.
- Preview generation.
- Share Message generation.
- Shared-profile API payload.

Check for:
- Nested family-detail objects.
- Different field naming conventions.
- Case-sensitive key mismatches.
- Incorrect field-category mapping.
- Missing field identifiers in the selection model.
- Fields being filtered out during serialization.

Correct the underlying mapping so that all existing Family Details fields can be selected and shared correctly.

The fix must work for every profile, not just Aditya Gupta.

Apply the same formatting and field mapping consistently to:
- Share Profile preview.
- Generated Share Message.
- WhatsApp share content.
- Other supported device sharing mechanisms.

## 2. Reposition Add Info Items and rename it Add More

Currently, the Add Info Items button appears beside the Anyone Can Add Notes checkbox.

Remove it from that location.

### New required layout

In the Share Profile popup, arrange the controls as follows:

**First row:**

[ Anyone Can Add Notes ] [ Revoke Link/s ]

**Preview section:**

Candidate name and unit name.

DOB and selected additional details.

**Controls below preview:**

[ Add My Preferred Info ] [ Add More ] [ Clear ]

### Add More button

- Replace the existing Add Info Items button with a button labelled **Add More**.
- Position it immediately after Add My Preferred Info.
- Preserve the existing Add Info Items functionality completely.
- On click, open the existing Add Info Items popup.
- Allow selecting additional profile fields and photos.
- Preserve previously selected items when reopening.
- Show the correct selected-item count.
- Apply selections to the existing preview and generated share message.
- Do not duplicate already selected fields.
- Do not reset existing preferred information selections.

### Important behaviour

- Add More must only modify the content configuration.
- It must not regenerate or change the existing sharing URL.
- It must not change Anyone Can Add Notes permission.
- It must not modify saved account preferences unless Always Add These Items If Available is explicitly checked in the Add Info Items popup.
- Clear must retain its existing functionality.

## 3. Verification

Test with profiles containing:
- Father and Mother details.
- Only Father details.
- Only Mother details.
- Multiple family-detail fields.
- Empty family-detail values.
- Multiple selected candidate, employment, education and family fields.

Verify that:
- Father and Mother appear whenever selected and available.
- Every additional field appears after DOB on the same line.
- Asterisk separators are consistent.
- Add More opens the existing selection popup.
- Previously selected fields remain selected.
- Sharing URL remains unchanged after adding information.
- No existing sharing permissions or preferences are affected.

Run TypeScript typecheck, ESLint and relevant sharing tests.

Inspect the actual rendered Share Profile popup on desktop and mobile before reporting completion.

Do not modify unrelated VMV functionality.
</USER_REQUEST>
<ADDITIONAL_METADATA>
The current local time is: 2026-12-25T21:00:52+05:30.

The user's current state is as follows:
Active Document: c:\Users\yviyv\yvscodes\YetVastSolutions\vastally\scripts\seed-vmv-test-data-cli.ts (LANGUAGE_UNSPECIFIED)
Cursor is on line: 1
</ADDITIONAL_METADATA>
<USER_SETTINGS_CHANGE>
The user changed setting `Model Selection` from Gemini Helium (XHigh) to Gemini Helium (High). No need to comment on this change if the user doesn't ask about it. If reporting what model you are, please use a human readable name instead of the exact string.
</USER_SETTINGS_CHANGE>

### Supplementary Clarifications During Execution
- None beyond the verbatim prompt above. Existing repository conventions (pure CSS Modules + VMV tokens, Vitest, Cloud Firestore via Firebase Admin SDK, zero browser `alert`/`confirm`, unit isolation, and strict private-profile author-only rules) were preserved.

### Defined Scope & Explicit Acceptance Criteria
1. Ensure Father and Mother (and all Family Details fields) are reliably extracted, selectable, serialized, and included in Share Profile preview, generated Share Message, Web Share API / WhatsApp content, and Open Graph metadata without hardcoding individual profiles.
2. Format preview and generated share message strictly as two lines before the URL:
   - Line 1 (bold): `<Full Name> (<Unit>)`
   - Line 2 (smaller, regular weight): `<YYYY-Mmm-DD> * <Field 1>: <Value 1> * <Field 2>: <Value 2> ...`
   - No separate lines for additional fields, no truncation, no stray ` * ` separators for empty values.
3. Reposition and rename `Add Info Items` to `Add More` inside `ShareProfileModal`:
   - First row: `[ Anyone Can Add Notes ] [ Revoke Link/s ]`
   - Preview section: bold Name (Unit) + regular DOB and asterisk-separated details
   - Controls below preview: `[ Add My Preferred Info ] [ Add More (N) ] [ Clear ]`
4. Keep `Add More` strictly content-only (no URL regeneration, no access-mode change, no saved-preference modification unless `Always Add These Items If Available` is explicitly checked inside the `Add Info Items` popup).
5. Test with Father+Mother, only Father, only Mother, multiple family fields, empty values, nested objects, misclassified `candidateDetails`, legacy saved preferences, and multiple candidate/employment/education/family fields; inspect rendered desktop & mobile popup; run typecheck, lint, and sharing tests.

---

## Part B — Initial Repository Findings

### Gaps & Defects Identified
1. **Separate Lines vs Asterisk-Separated Line 2:** `ShareProfileModal.tsx`, `lib/seeker/share.ts` (`buildProfileShareText`), and `services/shared-profile.service.ts` (`buildMinimalTwoLineMetadata`) rendered each selected field on its own newline rather than joining DOB + all selected fields on Line 2 with ` * `.
2. **Family Details Edge-Case Gaps (`biodataOrdering.ts`, `alliance.service.ts`, `share-items.ts`):**
   - `biodataOrdering.ts` previously skipped migrating `isFamilyDetailLabel` rows from `candidateDetails` into `familyDetails` whenever `familyDetails` was already non-empty (e.g. containing `Siblings`).
   - Non-string / nested object `value` shapes (e.g. `{ name, occupation }` or alternate top-level `name`/`occupation` properties) would stringify to `"[object Object]"` or drop to `""`.
   - `toPortableFieldKey` / `applySharePreferencesToProfile` did not match legacy saved preference keys such as `candidate:father`, `family:mother's name`, `family:father details`, `family:father info`, or bare labels (`father`, `mother`).
   - **Bonus real defect caught by our new Aditya Gupta test:** `FAMILY_LABEL_REGEX` matched `"Mother Tongue"`, misclassifying `"Mother Tongue"` (a Candidate Detail) into `familyDetails` when migrating rows from `candidateDetails`.
3. **Share Profile Control Placement & Tracking:** `Add Info Items` sat above the preview beside `Anyone Can Add Notes` rather than below the preview between `Add My Preferred Info` and `Clear` as `Add More`. Also, `handleApplySelectedItems` wiped `preferredAddedDetailsRef` on Apply, losing track of which preferred items had been auto-added if the user later unchecked `Add My Preferred Info`.

---

## Part C — Implementation Report

### Files Modified (8 code/test/doc files + 1 created implementation record)
- `lib/document-processing/mapping/biodataOrdering.ts` — Added & exported `extractFamilyDetailLabel` and `extractFamilyDetailValue` (safe `relation`, nested `{ name, occupation, details, description }`, and alternate property extraction; never emits `"[object Object]"`). Always migrates `isFamilyDetailLabel` rows from `candidateDetails` into `familyDetails` (deduped) even when `familyDetails` already contains entries. Explicitly excluded `Mother Tongue` (`/^mother\s*tongue$/i`) from `isFamilyDetailLabel` so it stays in Candidate Details.
- `services/alliance.service.ts` — Reused `extractFamilyDetailLabel` and `extractFamilyDetailValue` in `toCandidateProfileCardDto`.
- `lib/seeker/share-items.ts` — Reused `extractFamilyDetailLabel` and `extractFamilyDetailValue` in `extractSelectableShareItems`. Extended `toPortableFieldKey` and added `matchesPreferredField` to support `family:father` / `family:mother` aliases plus legacy `candidate:father`, `candidate:mother`, `family:father's name`, `family:mother's name`, and bare-label saved preferences.
- `lib/seeker/share.ts` — Added `formatShareSecondaryLine(meta, selectedDetails)` returning `[meta.birthDateDisplay, ...formatSelectedDetailsLines(selectedDetails)].filter(Boolean).join(" * ")`, and updated `buildProfileShareText` so Line 1 = `Full Name (unit)` and Line 2 = `DOB * Field 1: Value 1 * Field 2: Value 2` consistently across Share Message, WhatsApp, and native Web Share API.
- `services/shared-profile.service.ts` — Updated `buildMinimalTwoLineMetadata` so Open Graph `description` uses `[fullDob, ...extraLines].filter(Boolean).join(" * ")` with zero truncation.
- `components/seeker/ShareProfileModal.tsx` & `components/seeker/ShareProfileModal.module.css` — Moved `Anyone Can Add Notes` + `Revoke Link/s` into the first row above the preview card; rendered bold `formatSharePreviewTitle(meta)` on Line 1 and regular `formatShareSecondaryLine(meta, selectedDetailItems)` on Line 2 (zero separate lines per field, `overflow-wrap: anywhere`); moved and renamed `Add Info Items` to `Add More` (`Add More (N)` when items selected) inside `previewControlsRow` immediately between `Add My Preferred Info` and `Clear`; preserved remaining auto-added preferred keys in `preferredAddedDetailsRef`/`preferredAddedPhotosRef` after `Add More -> Apply`.
- `tests/vmv-share-permissions-and-anonymous-notes.test.tsx` — Updated assertions to exact two-line ` * ` formatting and `Add More` placement; added full Aditya Gupta (`p15` from `VMV1TEST_SYNTHETIC_PROFILES`) test covering Father+Mother, only Father, only Mother, multiple family fields, empty values, nested object values, misclassified `candidateDetails`, legacy saved preferences, and in-place `PATCH` adding Education + Employment + Siblings without changing the URL.
- `docs/architecture/ARCHITECTURE.md` — Updated Section 9 to reflect the two-line ` * ` format, `Add More` control order, and `extractFamilyDetailLabel`/`extractFamilyDetailValue`.

### Created Documentation File
- `docs/implementation/2026-12-25-vmv-fix-family-details-asterisk-preview-add-more.md` (this record).

---

## Part D — Verification

### 1. TypeScript Typecheck (`npm.cmd run typecheck`)
- Result: **PASSED** (`tsc --noEmit`, `TYPECHECK_EXIT=0`).

### 2. ESLint (`npm.cmd run lint`)
- Result: **PASSED** (`next lint`, `LINT_EXIT=0`; only pre-existing `@next/next/no-img-element` warnings).

### 3. Automated Vitest Suites (7 suites)
Command:
`npx.cmd vitest run tests/vmv-share-permissions-and-anonymous-notes.test.tsx tests/vmv-profile-modal-photo-nav-search-share.test.tsx tests/vmv-global-ui-consolidation-not-verified.test.tsx tests/vmv-matches-redesign-linkage-hidden.test.tsx tests/vmv-matches-private-profiles-unitadmin.test.tsx tests/vmv-seeker-experience-redesign.test.tsx tests/vmv-seeker-registration.test.ts`

Exact output:
```text
 ✓ tests/vmv-global-ui-consolidation-not-verified.test.tsx (9 tests) 281ms
 ✓ tests/vmv-matches-redesign-linkage-hidden.test.tsx (1 test) 371ms
 ✓ tests/vmv-profile-modal-photo-nav-search-share.test.tsx (7 tests) 386ms
 ✓ tests/vmv-share-permissions-and-anonymous-notes.test.tsx (8 tests) 705ms
 ✓ tests/vmv-matches-private-profiles-unitadmin.test.tsx (3 tests) 564ms
 ✓ tests/vmv-seeker-experience-redesign.test.tsx (5 tests) 530ms
 ✓ tests/vmv-seeker-registration.test.ts (7 tests) 559ms

 Test Files  7 passed (7)
      Tests  40 passed (40)
   Start at  21:04:34
   Duration  9.87s (transform 11.24s, setup 0ms, collect 44.72s, tests 3.40s, environment 8ms, prepare 5.29s)

VITEST_EXIT=0
```

*(Earlier run in `task-638` caught 2 items, both resolved above: old `"Add Info Items"` test expectation line 368, and real `FAMILY_LABEL_REGEX` bug misclassifying `"Mother Tongue"` into `familyDetails`.)*

### 4. Headless Chrome Blink Popup Inspection (`ShareProfileModal`)
Executed via `C:\Program Files\Google\Chrome\Application\chrome.exe --headless=new` using actual `tokens.css`, `globals.css`, and `ShareProfileModal.module.css` with Aditya Gupta's exact two-line asterisk preview:

| Width | Overflow | Row Order (`row1 <= preview <= row2`) | Line 1 Weight | Line 2 Weight | Line 2 Exact Match | `Anyone` + `Revoke` Same Row | Preview Controls (`Add My Preferred Info`, `Add More (3)`, `Clear`) |
|---|---|---|---|---|---|---|---|
| `360px` | `false` | `true` | `700` | `400` | `true` | `false` (wraps cleanly in 328px box) | `Add More (3)` + `Clear` side-by-side below `Add My Preferred Info` |
| `390px` | `false` | `true` | `700` | `400` | `true` | `true` | `Add More (3)` + `Clear` side-by-side below `Add My Preferred Info` |
| `428px` | `false` | `true` | `700` | `400` | `true` | `true` | All 3 on ONE single horizontal row (`y=1307`) |
| `1280px` | `false` | `true` | `700` | `400` | `true` | `true` | All 3 on ONE single horizontal row (`y=1766`) |

---

## Part E — Remaining Work

### Unverified Live / Staging Checks
- **Live Authenticated Dev/Staging Popup:** Verify in a running Next.js + Firestore server by opening `Aditya Gupta` in `vmv1test`, checking `Add My Preferred Info` / clicking `Add More`, selecting `Complexion`, `Father`, `Mother`, clicking `Apply`, and checking that the live Share Profile popup, WhatsApp share sheet, and existing URL match the verified output above.
- **Note on Existing Persisted Data:** All synthetic fixtures (`buildSyntheticBiodata`) and standard/nested/legacy schema variants are covered. If a live Firestore record has an arbitrary unexpected non-standard shape outside `familyDetails[]`/`candidateDetails[]`, inspect that live document directly in staging.
