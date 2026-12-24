# VMV — Fix Profile View Layout, Scrolling, Photo Gallery and Private Profile Status

**Date:** 2026-12-24
**Repository:** `YetVastSolutions/vastally` (VMV)
**Status:** Implemented, Live-Firestore Migrated (3 private records normalized to `PRIVATE`), Typechecked, Linted, Unit-Tested, and Production-Built (Live mobile/desktop browser visual QA and deployment pending)

---

## Part A — Original Implementation Prompt

The complete, verbatim original prompt supplied for this task is preserved below:

```markdown
# VMV — FIX PROFILE VIEW LAYOUT, SCROLLING, PHOTO GALLERY AND PRIVATE PROFILE STATUS

The current Profile View implementation has serious layout and scrolling issues, particularly on mobile devices. Inspect the supplied screenshots and fix the underlying layout architecture rather than applying superficial CSS adjustments.

## 1. Fix Profile View layout and scrolling

The current implementation has overlapping sections, incorrectly wrapping buttons, disappearing headers and inconsistent scrolling.

Rebuild the Profile View layout using a predictable vertical flex layout.

### Required structure

1. Fixed profile identity/title row.
2. Photo gallery.
3. Options/action row.
4. Contact Details.
5. More Details.
6. Private Notes and Activity.

These sections must never overlap.

### Sticky identity header

- Keep the profile identity row permanently fixed at the top of the Profile View modal.
- It must remain visible while scrolling through photos and other sections.
- Include profile name, DOB, Bride/Groom, status and close button.
- Give it an appropriate stacking order and opaque background.
- The close button must remain accessible.

### Scroll behavior

- The modal must have one clearly defined vertical scrolling container for everything below the identity header.
- The identity header must not scroll.
- The photo gallery and all subsequent sections must scroll together within the content area.
- Prevent nested scroll containers unless explicitly required for the full-screen photo viewer.
- Do not use absolute positioning for normal content sections.
- Do not use negative margins or transforms to force sections into position.
- Ensure dynamic content expansion does not overlap adjacent sections.

## 2. Increase Profile View dimensions

Set the Profile View modal minimum height to **800px** on desktop-sized viewports.

For mobile:
- Use the available viewport height appropriately.
- Prefer a near-full-screen modal.
- Maintain a fixed identity header.
- Allow the remaining content to scroll independently.

### Photo gallery inside Profile View

Set photo gallery minimum height to **600px** when photos are available.

- Each photo must use the full available gallery area.
- Maintain aspect ratio without distortion.
- Multiple photos must use working left/right navigation.
- Keep gallery controls visible and accessible.
- The gallery must not overlap the options row.

When no photos exist, display a centered "No photos added yet." message without reserving unnecessary gallery space.

## 3. Increase profile card dimensions in Matches lists

Set the minimum profile card height to **600px** when photos are available.

Set the photo gallery minimum height to **400px**.

Requirements:
- Identity row: 75px minimum.
- Photo gallery: 400px minimum.
- Options row: 75px minimum.
- Remaining space should accommodate the content naturally.

When photos are absent, retain the compact no-photo presentation.

### Photo loading indicator

While photos are being fetched or loaded:

- Display the text `Loading photos...`
- Display a circular spinning loader beside or above the text.
- Center both horizontally and vertically in the gallery.
- Do not display "No photos added yet" while loading.
- Display the empty-state message only after loading completes successfully and the profile has no photos.
- Handle failed image loading with appropriate error feedback.

Prevent layout shifts while images load.

## 4. Fix Options row layout

The Options row must remain a distinct section between the photo gallery and expandable details.

- Keep all available action buttons aligned consistently.
- Prevent buttons from overlapping section headings.
- Do not allow the Notes button to accidentally overlap More Details.
- Use a responsive flex or grid layout.
- On narrow screens, allow controlled wrapping with consistent spacing.
- Give the row sufficient height and padding.
- Ensure every button remains independently clickable.

The options row must never be positioned over another section.

## 5. Fix More Details expansion

The More Details heading and its expanded content must occupy normal document flow.

- Expanding More Details must push subsequent sections downward.
- Collapsing it must restore the previous layout.
- Each biodata subsection must expand independently.
- Employment, Education, Family and Candidate Details must remain properly aligned.
- No section header or content should overlap the Options row or another section.

Apply the same behavior to Private Notes and Activity.

## 6. Private Profile status — strict rule

A private profile has exactly one status:

`PRIVATE`

It must never have any of these statuses:

- PENDING
- VERIFIED
- IGNORED
- PENDING_REVIEW

Private is a distinct visibility/status category, not a moderation status.

### Required behavior

- When a user creates a private profile, persist its status as `PRIVATE`.
- Do not initialize it with `PENDING` or any other moderation status.
- Do not show moderation controls for private profiles.
- Do not allow UnitAdmin to verify, ignore or change the moderation status of private profiles.
- Do not include private profiles in public matching results.
- Do not expose private profiles to UnitAdmin.
- Only the profile's authorized owner should be able to access and manage it.
- Preserve existing private-profile notes and activity ownership restrictions.

### Existing private records

Inspect existing Firestore private-profile records.

If any private profile currently has a moderation status such as PENDING or VERIFIED, implement a safe, scoped migration or normalization to `PRIVATE`.

Do not modify ordinary public profiles.

Do not delete or recreate existing records.

Preserve profile IDs, biodata, ownership, notes, photos and activity history.

Ensure all reads, filters, writes and status transitions respect this rule.

## 7. Responsive testing

Test the following on mobile and desktop:

1. Identity header remains fixed while scrolling.
2. Photo gallery maintains its 600px minimum height in Profile View when applicable.
3. Profile cards maintain their 600px minimum height when photos exist.
4. Photo loading indicator appears correctly.
5. Gallery navigation works.
6. Options buttons never overlap.
7. More Details expands without overlapping other sections.
8. Private Notes and Activity expands without layout defects.
9. Modal content remains accessible at different viewport heights.
10. Private profiles always have `PRIVATE` status.
11. UnitAdmin cannot access private profiles.
12. Private profiles never appear in Open, Received or Sent matching results.

## 8. Engineering constraints

- Fix the actual layout and scroll-container architecture.
- Reuse the existing shared Profile View component.
- Use CSS Modules and existing design tokens.
- Do not introduce Tailwind CSS.
- Do not modify Yet Vast Auth.
- Do not disturb `vmv_units` or existing seeker registration.
- Preserve existing Firestore data and authorization boundaries.
- Do not introduce unnecessary Firestore collections.

Run typecheck, lint, relevant tests and production build.

Finally, verify the actual mobile UI against the supplied screenshots. Report modified files, test results, Firestore changes and any remaining issues.

**Completion criterion:** No overlapping elements, no disappearing identity header, no competing scroll containers, no incorrectly classified private profiles.
```

### Clarifications & Notes
- No image attachments/screenshots were included with the user message; layout fixes were derived directly from root-cause inspection of the live React/CSS architecture.
- Constraints honored: pure CSS Modules and existing VMV design tokens (no Tailwind CSS), no modifications to Yet Vast Auth, `vmv_units`, or seeker registration, and no new Firestore collections.

---

## Part B — Initial Repository & Live Firestore Findings

### Layout & Scrolling Root Causes Found
1. **Flex shrinking / overlapping bug in `SeekerProfileView.module.css`:** `.modalScrollBody` was a vertical flex container with `overflow-y: auto`, yet its direct children (`.photosRow`, `.optionsRowModal`, `.sectionBlock`) lacked `flex: 0 0 auto;` / `flex-shrink: 0;`. When the modal height was bounded on mobile or when expanding `More Details` / `Private Notes and Activity`, flexbox shrank and clipped sections, causing overlaps between the photo gallery, options row, and expandable headers.
2. **Competing / unbounded flex height in `.cardModal`:** `.cardModal` used `max-height: 94vh` without `flex: 1 1 auto; min-height: 0; height: 100%; overflow: hidden;`, and `.modalScrollBody` lacked `flex: 1 1 0%; min-height: 0; overscroll-behavior: contain;`.
3. **Header positioning:** `.identityRowSticky` used `position: sticky; top: 0;` rather than sitting cleanly as a `flex: 0 0 auto` fixed sibling header above the single scroll container (more reliable across mobile Safari).
4. **Dimensions & empty gallery space:**
   - `ProfileViewModal.module.css` did not enforce `min-height: 800px` on desktop or full-screen `100dvh` on mobile (`<= 640px`).
   - `.photosRowModalWithPhotos` was capped at `min(500px, 56vh)` instead of `600px`.
   - `.photosRowModalEmpty` reserved `min-height: 180px` instead of a compact centered empty state.
   - `.cardWithPhotos` was `500px` and `.photosRowCardWithPhotos` was `350px` instead of `600px` and `400px`.
5. **Photo loading state:** `SeekerProfileView.tsx` had no `photosLoading` prop, no centered circular spinner + `Loading photos...` indicator, no per-photo `loadedPhotoIds` tracking (so images faded/snapped in with no loader), and failed photos rendered only a bare icon with no error text or retry button.

### Private Profile Status Root Causes Found
1. **`services/seeker.service.ts` line 294:** `createSeeker` unconditionally persisted `status: "PENDING"` even when `isPrivateProfile === true`.
2. **`types/seeker.ts` & `types/alliance.ts`:** `SeekerRecord.status` and `CandidateProfileCardDto.status` only allowed `"PENDING" | "VERIFIED" | "IGNORED"` (missing `"PRIVATE"`).
3. **`services/seeker.service.ts` `updateSeekerStatus`:** did not reject status transitions on private profiles.
4. **`services/alliance.service.ts` `toCandidateProfileCardDto`:** passed raw `record.status` straight through instead of forcing `"PRIVATE"` for private records.
5. **`components/seeker/SeekerProfileView.tsx`:** displayed a moderation status badge (`Pending`/`Verified`/`Ignored`) alongside a second redundant `Private` badge when rendering a private profile.
6. **Live Firestore inspection (`vmverse-prod`, `(default)` database, read-only scan):**
   - Units scanned: `1` (`vmv1test_unit2026Dec22083139`, `25` seeker docs). Root `seekers` collection: `0` docs.
   - Private profiles found: **3**, all with `status: "PENDING"` (incorrect moderation status):
     - `units/vmv1test_unit2026Dec22083139/seekers/SDFASDF1991Jan010747A`
     - `units/vmv1test_unit2026Dec22083139/seekers/SDFASDF1991Jan010747A2`
     - `units/vmv1test_unit2026Dec22083139/seekers/TESTARA1991Jan010747A`

---

## Part C — Implementation Report

### Files Modified (`git diff --stat`: 13 files, +417 / -80 lines)
- [ProfileViewModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.module.css) — Set desktop `.dialog` `min-height: 800px; max-height: min(94vh, 94dvh);` (with `@media (max-height: 832px) and (min-width: 641px)` safe clamp so shorter laptop viewports never clip header/close button); switched mobile (`<= 640px`) to full-screen `100vh`/`100dvh` flex modal with zero outer padding/border radius.
- [SeekerProfileView.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.module.css) —
  - Rebuilt `.cardModal` (`flex: 1 1 auto; min-height: 0; height: 100%; overflow: hidden;`) + fixed sibling header (`.identityRowModal`, `flex: 0 0 auto; min-height: 70px; z-index: 20; background-color: var(--card); padding-top: max(0.75rem, env(safe-area-inset-top));`) + single scroll container (`.modalScrollBody`, `flex: 1 1 0%; min-height: 0; overflow-y: auto; overflow-x: hidden; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;`).
  - Added `.modalScrollBody > * { flex: 0 0 auto; }` and explicit `flex: 0 0 auto;` on `.photosRow`, `.optionsRowModal`, `.actionsRowCard`, and `.sectionBlock` / `.detailsRow` so sections can NEVER shrink, clip, or overlap.
  - Updated card dimensions: `.cardWithPhotos { min-height: 600px; }`, `.identityRowCard { min-height: 75px; }`, `.photosRowCardWithPhotos { min-height: 400px; height: 400px; }`, `.actionsRowCard { min-height: 75px; }`. Compact no-photo card preserved (`200px` / `50px` photo row).
  - Updated modal photo gallery dimensions: `.photosRowModalWithPhotos { min-height: 600px; height: 600px; }` on desktop (`min(420px, 55dvh)` on mobile `<= 640px`); compact `.photosRowModalEmpty { min-height: 88px; height: auto; }`.
  - Added `.photoLoadingOverlay`, `.photoLoadingSpinner` (`@keyframes vmvPhotoSpin`), `.carouselImgLoading`, `.photoErrorState`, and `.photoRetryBtn`.
  - Added `.statusPrivate` badge styling and clean responsive wrapping rules for `.optionsRowModal` (`min-height: 60px`) and `.optionsLeftGroup`.
- [SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx) —
  - Added optional `photosLoading?: boolean` prop, per-photo `loadedPhotoIds` / `failedPhotoIds` / `retryCounters` state, and `carouselImgRef` mount check (`el.complete && el.naturalWidth > 0`) for instant cached photos.
  - Displays centered circular spinning `Loader2` + `Loading photos...` (`data-testid="photos-loading-indicator"`) while loading; never shows `"No photos added yet."` while loading; displays centered error state (`Unable to load photo.`) + `Retry` button on failed image load.
  - Enforced strict single `Private` status badge (`data-testid="private-profile-badge"`, `data-profile-status="PRIVATE"`) when `profile.isPrivateProfile || profile.status === "PRIVATE"` — never displays `Pending`, `Verified`, or `Ignored` on private profiles, and eliminates the duplicate second `Private` badge.
- [types/seeker.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/seeker.ts) — Added `SeekerProfileStatus = "PENDING" | "VERIFIED" | "IGNORED" | "PRIVATE"` and updated `SeekerRecord.status`.
- [types/alliance.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/alliance.ts) — Widened `CandidateProfileCardDto.status` to include `"PRIVATE"`.
- [lib/seeker/profile.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/profile.ts) — Extended `isPrivateSeekerProfile` to also check `seeker.status === "PRIVATE"`.
- [lib/seeker/primary-profile.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/primary-profile.ts) — Added `profile.status !== "PRIVATE"` check to `isEligiblePrimaryProfile`.
- [services/seeker.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/seeker.service.ts) —
  - `createSeeker`: sets `status: isPrivateProfile ? "PRIVATE" : "PENDING"`.
  - `updateSeekerBiodata`: enforces `status: isPrivateSeekerProfile(existing) ? "PRIVATE" : existing.status`.
  - `updateSeekerStatus`: rejects any status mutation attempt on a private profile (`400`, `code: "PRIVATE_PROFILE_STATUS_LOCKED"`).
  - `updateSeekerModerationStatus`: already rejects private profiles with `404`. Cast `fromStatus` safely after private rejection guard.
- [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts) — `toCandidateProfileCardDto` always projects `status: isPrivateSeekerProfile(record) ? "PRIVATE" : record.status`.
- [services/admin-profiles.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/admin-profiles.service.ts) — Added defensive guard in `mapSeekerToUnified` rejecting any private record (`isPrivateSeekerProfile(s) || s.status === "PRIVATE"`).
- [tests/vmv-matches-redesign-linkage-hidden.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-redesign-linkage-hidden.test.tsx) — Updated CSS assertions (`min-height: 800px`, `height: 100dvh`, `min-height: 600px`, `min-height: 400px`, `min-height: 60px`, `.modalScrollBody > * { flex: 0 0 auto; }`) and added SSR checks for `Loading photos...` (`photosLoading={true}` and carousel image pre-load state).
- [tests/vmv-matches-private-profiles-unitadmin.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-private-profiles-unitadmin.test.tsx) — Added assertions verifying `priv1.status === "PRIVATE"`, `updateSeekerStatus` rejection (`400 PRIVATE_PROFILE_STATUS_LOCKED`), and `SeekerProfileView` rendering strictly `PRIVATE` without `Pending`/`Verified`/`Ignored`.
- [tests/vmv-seeker-experience-redesign.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-seeker-experience-redesign.test.tsx) — Updated sticky-header CSS assertion to assert `overflow-y: auto;` and `.modalScrollBody > * { flex: 0 0 auto; }`.

### Files Created / Removed
- No repository source files created or removed (temporary read-only/migration script stored outside repo in artifact scratch directory).

### Live Firestore Changes Executed (Targeted, Scoped Normalization)
- **Project:** `vmverse-prod` / database: `(default)`
- **Scope:** Updated **only** `status: "PRIVATE"`, `visibility: "PRIVATE"`, and `updatedAt` via `doc.ref.update(...)` on the 3 private profiles previously carrying `status: "PENDING"`. Zero public profiles modified, zero records deleted or recreated, all profile IDs/biodata/ownership/notes/photos/activity preserved:
  1. `units/vmv1test_unit2026Dec22083139/seekers/SDFASDF1991Jan010747A`: `PENDING` → `PRIVATE`
  2. `units/vmv1test_unit2026Dec22083139/seekers/SDFASDF1991Jan010747A2`: `PENDING` → `PRIVATE`
  3. `units/vmv1test_unit2026Dec22083139/seekers/TESTARA1991Jan010747A`: `PENDING` → `PRIVATE`
- **Post-migration independent read-only verification:** Re-scanned `units/vmv1test_unit2026Dec22083139/seekers` (25 docs) and root `seekers` (0 docs); confirmed all **3/3** private profiles now have `status: "PRIVATE"` and `visibility: "PRIVATE"`.

### Security & Authorization Implications
- Private profiles remain author-only (`ownerUserId === user.yvUserId`), excluded from UnitAdmin lists/counts/moderation (`404`), excluded from Open/Received/Sent/Contacted/Hidden matches, and locked to `status: "PRIVATE"` on creation, edit, projection, and status-mutation endpoints.
- No service-account credentials were printed, logged, or committed.

---

## Part D — Verification

All automated commands below were executed on 2026-12-24 in `c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`.

### 1. TypeScript Static Typecheck
- First run (`npm.cmd run typecheck`): exit `1` (`15s`) — 0 errors in app source; caught missing `SeekerProfileView` import / `linkedCard` name in `tests/vmv-matches-redesign-linkage-hidden.test.tsx`.
- Final run after fixing test variable/import (`npm.cmd run typecheck`): **PASS** — exit code `0`.

### 2. ESLint
- Command: `npm.cmd run lint` (`next lint`)
- Result: **PASS** — exit code `0` (pre-existing `@next/next/no-img-element` warnings only, including `SeekerProfileView.tsx` lines 479 and 561).

### 3. Automated Tests (Vitest v2.1.9)
- Initial run (`npx.cmd vitest run tests/vmv-matches-redesign-linkage-hidden.test.tsx tests/vmv-matches-private-profiles-unitadmin.test.tsx tests/vmv-seeker-experience-redesign.test.tsx`): exit `1` (`Duration: 6.22s`, `1 passed | 2 failed`, `7 passed | 2 failed` tests) due to missing `SeekerProfileView` import in `vmv-matches-redesign-linkage-hidden.test.tsx` and legacy `position: sticky;` assertion in `vmv-seeker-experience-redesign.test.tsx`.
- Final run after fixing both test files: **PASS** — exit code `0`:
  - `tests/vmv-matches-redesign-linkage-hidden.test.tsx`: **1/1 passed** (`168ms`)
  - `tests/vmv-seeker-experience-redesign.test.tsx`: **5/5 passed** (`215ms`)
  - `tests/vmv-matches-private-profiles-unitadmin.test.tsx`: **3/3 passed** (`216ms`)
  - Summary: **`Test Files 3 passed (3)`, `Tests 9 passed (9)`, `Duration 5.15s`**.
  - Note: pre-existing stderr `Warning: Please use the legacy build in Node.js environments.` from `pdfjs-dist` and Vite CJS deprecation notice.

### 4. Production Build
- Command: `npm.cmd run build` (`next build` — Next.js 15.1.11)
- Result: **PASS** — exit code `0` (`Duration: 1m16s`).
  - Compiled successfully, linted and checked types, collected page data, built all dynamic server-rendered routes. Shared First Load JS: `106 kB` (`/matches`: `291 B` route / `329 kB` First Load JS).

### 5. Live Firestore Verification
- Read-only re-scan of `vmverse-prod` / `(default)` confirmed all 3 private records hold `status: "PRIVATE"` and `visibility: "PRIVATE"`.

### Status Distinction
- **Implemented & Automated-Tested:** All layout, scroll-container, dimension, photo-loader, and strict `PRIVATE` status rules are implemented and verified by `tsc --noEmit`, `next lint`, Vitest (`9/9`), `next build`, and live Firestore read-only verification.
- **Documented:** Recorded in `docs/implementation/2026-12-24-profile-view-layout-scrolling-private-status.md`.
- **Not Yet Executed:** Visual verification in an actual mobile/desktop browser against the user's screenshots (no screenshot images were attached to this message) and deployment to `vmv.yetvast.com`.

---

## Part E — Remaining Work

1. **Deploy updated build to `vmv.yetvast.com`:** No Firestore index, schema, or environment variable changes are required.
2. **Real-Device / Browser Visual QA:** Test the deployed modal on iOS Safari, Android Chrome, narrow mobile widths (`360px–430px`), short laptop viewports, and desktop (`>= 832px` tall) to visually confirm:
   - Identity header stays permanently pinned while scrolling photos and expanded biodata/notes.
   - Photo gallery (`600px` desktop modal / `400px` card), `Loading photos...` spinner, arrow navigation, and failed-image retry behave cleanly.
   - Options row wrapping on narrow mobile never overlaps `Contact Details`, `More Details`, or `Private Notes and Activity`.
   - Private profiles display solely the `Private` status badge.
3. **Optional Note:** If the user would like visual comparison against specific screenshots, attach them in a follow-up turn.
