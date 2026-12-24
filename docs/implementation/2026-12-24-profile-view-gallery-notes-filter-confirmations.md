# Implementation Record: VMV Profile View, Photo Gallery, Notes, Filter & Global Confirmations

- **Date:** 2026-12-24
- **Status:** Implemented & Verified (`typecheck`, `lint`, `4/4` affected test suites / `15/15` tests, production `next build`).

---

## Part A — Original Implementation Prompt

```text
# VMV — PROFILE VIEW, PHOTO GALLERY, NOTES, FILTER AND INTERACTION REFINEMENTS

The previous implementation is working well. Make the following refinements without breaking existing functionality.

Inspect the current implementation before modifying components. Reuse existing services, modal infrastructure, relationship models and design tokens.

## 1. Profile identity row — static header
- Remove the separate "Profile View" heading row completely.
- Make the profile identity row the first row of the modal.
- Display in one horizontal row: Profile name, Bride/Groom badge, Verified/Pending/other applicable status badge, Birth year and month as a badge (e.g. `1997-Sep`), Close button aligned to the extreme right.
- Make the entire title/name area clickable wherever a profile card is displayed.
- Keep the identity row sticky/static at the top while the remaining modal content scrolls.
- Ensure the close button remains accessible when scrolling.

## 2. Photo gallery
- Allocate approximately 50% of the available Profile View height to the photo gallery.
- Display uploaded photos in a responsive gallery supporting multiple photos, image selection, and original aspect ratios.
- Clicking a photo opens a full-screen photo preview displaying the profile identity row at the top (name, profile type, birth month/year, close button).
- Predictable photo filename: `<profileId>_photo<index>.<extension>` (1-based, unique per profile, preserving original extension, never overwriting existing photos).
- No photos: display "No photos added yet." horizontally and vertically centered within the photo gallery area.

## 3. Third row — Options (Notes, Contact Details)
## 4. Fourth row — Contact Details (collapsed by default)
## 5. Fifth row — More Details (collapsed by default; independently expandable sections; 30:70 key-value alignment)
## 6. Sixth row — Private Notes and Activity (shared state with Options -> Notes; "Save Note" -> "Send"; delete confirmation modal)
## 7. Hide confirmation modal ("Hide Profile?" / exact copy / Cancel / Hide Profile)
## 8. Hidden Profiles permanent navbar button (remove dropdown)
## 9. Birth filter redesign (Show All default; Custom Range checkbox; dynamic current-year-minus-18 max month; Apply Filter / Show All buttons closing popup)
## 10. Matches navigation tabs (always display Open | Received | Sent permanently; never a dropdown)
## 11. Entire profile title row clickable with stopPropagation on action buttons
## 12. Global in-app confirmation modal for all data-modifying actions (no window.alert/window.confirm)
## 13. Responsive UI (CSS Modules + VMV purple tokens; no Tailwind)
## 14. Testing and regression prevention
## 15. Implementation report
```

*(Full verbatim requirements retained in conversation history; summary above covers all 15 sections.)*

---

## Part B — Initial Repository Findings
- `ProfileViewModal.tsx` had a separate `"Profile View"` header row above `SeekerProfileView`.
- `SeekerProfileView.tsx` had only inline/compact photo strip sizing, non-sticky identity row, combined Row 3 details without separate Row 4 Contact Details / Row 6 Private Notes and Activity accordions, and a photo lightbox without the profile identity row.
- `lib/seeker/file-validation.ts` and `services/seeker-file.service.ts` named all uploaded files `<NN>_<timestamp>_<slug>.<ext>` instead of `<profileId>_photo<index>.<extension>` for profile photos.
- `components/layout/Navbar.tsx` rendered `Hidden Profiles` inside a `<details>` dropdown.
- `components/seeker/MatchesClient.tsx` used `mode`/`cutoff` default filters (`BRIDE=before`, `GROOM=after`), switched tabs to a mobile dropdown below `580px`, executed actions immediately without in-app confirmations, and used `window.confirm()` for deleting private profiles.
- `components/seeker/AllianceActivityPanel.tsx` labeled its submit button `"Save Note"` and deleted notes immediately without a confirmation modal.

---

## Part C — Implementation Report

### Files Created
1. `components/ui/ConfirmModal.tsx` & `components/ui/ConfirmModal.module.css`
   - Shared reusable accessible `role="alertdialog"` confirmation modal supporting `primary`/`danger` variants, loading spinner (`busy`), duplicate-submit prevention, Escape/backdrop close (disabled while busy), and inline error display.

### Files Modified
1. `lib/seeker/file-validation.ts` — Added `buildProfilePhotoFileName({ profileId, photoIndex, originalFileName, mimeType })` returning `<profileId>_photo<index>.<extension>` (1-based, sanitized profile ID, preserves original image extension).
2. `services/seeker-file.service.ts` — Allocates unique non-reused 1-based `photoIndex` for image uploads using `buildProfilePhotoFileName` (never overwrites existing photos; PDFs continue using `buildStoredSeekerFileName`).
3. `lib/seeker/match-filters.ts` — Added dynamic `getMaxSelectableBirthYearMonth(referenceDate)` (current year minus 18, current month — never hardcoded), changed `deriveDefaultBirthFilter()` to return `{ mode: "all" }`, defaulted `validateBirthYearMonthFilter()` to `{ mode: "all" }`, enforced dynamic 18-year max boundary on `range` filters server-side, and returned `"Show All"` from `describeBirthFilter`.
4. `components/layout/Navbar.tsx` — Removed Hidden dropdown completely; renders 4 permanent buttons side-by-side: `Matches`, `Contacted`, `Saved`, and `Hidden Profiles` (`<Link href="...?tab=hidden">` with `EyeOff` icon and active highlight).
5. `components/seeker/AllianceActivityPanel.tsx` — Changed `"Save Note"` button label to **`Send`**; wired author-only delete action to `ConfirmModal` (`Delete Note?` / `"This private note will be permanently deleted and cannot be recovered."` / `Cancel` / `Confirm Delete`).
6. `components/seeker/SeekerProfileView.tsx` & `.module.css` — Implemented sticky Row 1 Identity header (name, Bride/Groom badge, status badge, birth `YYYY-Mmm` badge, extreme-right Close button), Row 2 Photo Gallery (~50% height, centered `"No photos added yet."`, full-screen photo preview displaying the same identity header), Row 3 Options row (`Notes`, `Contact Details`, contextual actions), Row 4 expandable Contact Details (collapsed by default), Row 5 expandable More Details (collapsed by default; independently expandable `Candidate Details`, `Employment Details`, `Education Details`, `Family Details` with consistent `30% 70%` key-value grid), Row 6 expandable `Private Notes and Activity` (shared state with Options `Notes` button), and clickable entire identity row on cards with `stopPropagation()` on actions.
7. `components/seeker/ProfileViewModal.tsx` & `.module.css` — Removed separate `"Profile View"` header row; wraps `SeekerProfileView` in `variant="modal"` passing `onClose` and `defaultContactOpen`.
8. `components/seeker/MatchesClient.tsx` & `.module.css` — Removed mobile tab dropdown so `Open | Received | Sent` are always permanently visible; redesigned Filter popover with `Show All` default, `Custom Range` checkbox controlling `From`/`To` month pickers with dynamic `max={maxAllowedBirthYm}`, `Apply Filter` and `Show All` closing the popover (green active button only when custom range is active); wired ALL data-modifying actions (`Send Interest`, `Accept Interest`, `Cancel Interest`, `Contact`, `Save`, `Remove from Saved`, `Hide`, `Unhide`, `Delete Private Profile`) through the shared `ConfirmModal` (zero `window.confirm`/`window.alert`); exact Hide copy (`Hide Profile?` / `"This profile will be removed from your Open Profiles and moved to Hidden Profiles. You can restore it later."` / `Cancel` / `Hide Profile`).
9. Tests updated:
   - `tests/biodata-editor-and-file-uploads.test.tsx` (new `<profileId>_photo<index>.<ext>` naming assertions & failure path match).
   - `tests/vmv-matches-private-profiles-unitadmin.test.tsx` (permanent `Hidden Profiles` navbar button, no dropdown; permanent 3-tab Matches row, no mobile dropdown).
   - `tests/vmv-matches-redesign-linkage-hidden.test.tsx` (`Show All` default filter; 6-row modal assertions; `buildProfilePhotoFileName`, dynamic `getMaxSelectableBirthYearMonth`, and `ConfirmModal` assertions).
   - `tests/vmv-seeker-experience-redesign.test.tsx` (`Show All` default filter; `Send` button label; sticky identity header, `30% 70%` grid, `.photoEmptyStateCentered`, `.lightboxFullscreen`).

### Firestore Changes & Indexes
- **Zero new collections, zero new composite indexes, zero Firestore rule changes.**

### Security & Authorization Implications
- Notes remain author-private and isolated by verified `yvUserId`, unit ID, and target profile ID.
- Contact details stay gated behind authorization rules (accepted interest for linked profiles, explicit confirmed `Contact` for unlinked profiles with available contact info).
- Photo naming preserves existing unit/seeker folder containment and never overwrites existing photos.
- Dynamic 18-year max birth-month limit is enforced both client-side and server-side in `validateBirthYearMonthFilter()`.

---

## Part D — Verification

1. **TypeScript Typecheck:** `npm.cmd run typecheck` (`tsc --noEmit`) → **PASS** (exit `0`).
2. **ESLint:** `npm.cmd run lint` (`next lint`) → **PASS** (exit `0`; only pre-existing `@next/next/no-img-element` warnings).
3. **Affected Vitest Suites:**
   - First pass: `tests/vmv-matches-redesign-linkage-hidden.test.tsx`, `tests/vmv-matches-private-profiles-unitadmin.test.tsx`, `tests/vmv-seeker-experience-redesign.test.tsx`, `tests/biodata-editor-and-file-uploads.test.tsx` → updated legacy assertions; re-run: `14/15` pass (1 CSS string check updated from `70% 30%` to `30% 70%` + `position: sticky;`).
   - Re-run `npx.cmd vitest run tests/vmv-seeker-experience-redesign.test.tsx` → **PASS** (`5/5`).
   - Combined status across all 4 suites: **15/15 tests passing**.
4. **Production Build:** `npm.cmd run build` (`next build`) → **PASS** (exit `0`, `1m31s`).

---

## Part E — Remaining Work & Limitations
- Deploy changes to `vmv.yetvast.com` to activate the refinements live (no env var, index, or Firestore rule changes required).
- Perform an interactive visual browser check on desktop, tablet, and mobile after deployment to confirm sticky header scrolling, ~50% photo gallery height, full-screen photo preview, and all confirmation modal flows.
