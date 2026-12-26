# 2026-12-26 — VMV Global Bride & Groom Default Images and Profile Type Selection Redesign

**Status Summary**
- **Implemented:** Canonical Bride/Groom assets stored under `public/images/defaults/`; shared path/resolution helper (`lib/seeker/default-profile-images.ts`); shared `DefaultProfileImage` and `ProfileTypeSelector` components with CSS Modules; updated Add Profile modal/inline (`single-file` and `paste`), manual `AddProfileForm`, `SeekerOnboarding` (removed unused `SelectionIllustration.tsx`), `SeekerProfileView` (card, modal, and Contacted `titleOnly` row across My Profile, Matches/Open, Received, Sent, Saved, Contacted, Hidden, Shared Profile, Public Feed modal, and UnitAdmin modal), `PublicFeedClient` cards, `AdminDashboard` table/mobile cards, and `UnitEditorForm` previews.
- **Tested:** Typecheck (`tsc --noEmit`), lint (`next lint`), production build (`next build`), new unit/SSR test suite `tests/vmv-default-images-and-selector.test.tsx`, 8 affected regression suites, and isolated `tests/test-data-workflow.test.ts` all passed.
- **Documented:** This implementation record.
- **Unresolved / Pre-existing:** Pre-existing unrelated assertion failure in `tests/vmv-platform.test.ts` expecting `"VMV – Vast Matches Verse"` inside `Navbar` (which renders `"Vivaha Maha Vedika"` / `"VastMatchesVerse"`); untouched. Interactive browser-level visual verification against a live dev server was not executed in this session.

---

## Part A — Original Implementation Prompt

```markdown
# VMV — Implement Global Bride & Groom Default Images and Redesign Profile Type Selection

Implement the following UI enhancement across the entire VMV application (`vastally`).

## 1. Canonical Bride and Groom Images

I will provide two image assets:
- Bride image
- Groom image

Treat these as the official, application-wide default images for their respective profile types.

Requirements:

1. Store both images in an appropriate shared public assets location.
2. Create reusable constants/configuration for the default Bride and Groom image paths.
3. Use these images consistently everywhere in VMV whenever a candidate does not have an uploaded profile photograph.
4. Replace existing generic emoji, gender icons, placeholder illustrations, and inconsistent default profile images wherever they represent a Bride or Groom.
5. Ensure the correct image is selected based on the candidate's actual profile type:
   - `BRIDE` → Default Bride image.
   - `GROOM` → Default Groom image.
6. Apply this consistently across:
   - Add Profile workflows.
   - Bride/Groom selection screens.
   - My Profile.
   - Matches and Open Profiles.
   - Received Interests.
   - Sent Interests.
   - Saved Profiles.
   - Contacted.
   - Hidden Profiles.
   - Profile cards and profile previews.
   - Any other component displaying a candidate's default photograph.
7. An uploaded candidate photograph must always take precedence over the default image.
8. Never replace an existing uploaded photograph with a default image.
9. Handle image loading failures gracefully.

Avoid duplicating image paths or implementing separate default-image logic in individual components. Use one shared, reusable implementation.

## 2. Redesign Bride/Groom Selection UI

Apply this redesign to the Bride/Groom selection step shown in the supplied screenshot (`Add by Image / PDF / Docs`).

Currently, Bride and Groom are displayed as horizontal rectangular selection cards with small emoji icons.

Replace them with two large, square image-selection cards.

### Required layout

Display two equally sized square image cards side by side on desktop.

Each card must contain:

- Large square image occupying the main area.
- Text label positioned BELOW the image.
- Bride label: **Bride's Profile**
- Groom label: **Groom's Profile**

Visual requirements:

- Use the actual supplied Bride and Groom images.
- Images must be prominent and large, not small thumbnails.
- Both images must have identical dimensions and aspect ratios.
- Use square image containers (`1:1`).
- Use `object-fit: cover` while preserving the subject's important visual features.
- Place the label below the image, not beside it or overlaid on it.
- Use consistent spacing, typography, borders, and alignment.
- Make the entire image-and-label card clickable.
- Clearly indicate the selected card using the existing VMV design language.
- Provide appropriate hover, focus, selected, and disabled states.
- Do not use emoji or generic gender icons.

### Responsive behavior

- Desktop: Two large square cards side by side.
- Tablet: Two cards side by side when sufficient space is available.
- Mobile: Adapt card dimensions to available width while maintaining square images and readable labels. Stack vertically only when necessary.

Keep the existing Step 1 heading and subsequent Extract & Continue workflow intact.

## 3. Reuse the Same Images Everywhere

The selection cards and candidate profile displays must use the same canonical image assets.

Do not create separate versions of the default Bride/Groom images for different pages.

Where an image is displayed:
- Use the uploaded candidate photograph if available.
- Otherwise, use the canonical default image corresponding to the candidate's profile type.

Ensure existing image-preview, profile-sharing, and biodata workflows continue functioning.

## 4. Implementation Requirements

Before implementation:

1. Inspect the current Git status, branch and working-tree changes.
2. Identify all existing default profile image implementations.
3. Identify all components responsible for displaying candidate photographs.
4. Inspect the Add by Image/PDF/Docs selection component and its CSS Module.
5. Identify existing image assets and avoid unnecessary duplication.

Implementation:

- Use Next.js, React and TypeScript.
- Use CSS Modules only. No Tailwind.
- Reuse existing design tokens and shared components.
- Create a centralized default-profile-image utility/component where appropriate.
- Preserve all existing profile data, image upload behavior, and extraction logic.
- Do not change APIs, Firestore schemas, authentication, or candidate ownership logic for this visual enhancement.
- Maintain accessibility, including keyboard selection and meaningful image alt text.

## 5. Regression Verification

Verify:

1. Bride selection displays the supplied Bride image.
2. Groom selection displays the supplied Groom image.
3. Selected/unselected states work correctly.
4. Extract & Continue works exactly as before.
5. Newly created profiles without photographs use the correct default image.
6. Profiles with uploaded photographs continue displaying their actual photographs.
7. Existing profiles without photographs display the appropriate default image.
8. All profile-list, matching, sharing, and preview components use consistent defaults.
9. No unrelated UI or functionality is broken.

Run the repository's available typecheck, lint, test and production build commands.

Update relevant implementation documentation.

**Expected outcome:** VMV has two consistent, recognizable default profile images throughout the application, and Bride/Groom selection uses large square photographic cards with their respective labels underneath.
```

### Supplementary Inputs & Constraints
- Supplied Bride asset: `media_1798297254622_c21b5f0c.jpg` (`1840×1840` JPEG, 404,083 bytes, SHA-256 `E93DC3CC4387F77029423608BC95B703C161B38429D75F1E21F16EA575E7242E`).
- Supplied Groom asset: `media_1798297254064_20a94d56.jpg` (`2000×2000` JPEG, 1,190,143 bytes, SHA-256 `637D1F7D2584D3AD779F40BEE6A40BC2249FAA90CB65A0C222F2A76799796051`).

### Explicit Scope & Acceptance Criteria
- Visual/frontend enhancement only; no changes to API routes, Firestore schemas, authentication, RBAC, or candidate ownership logic.
- CSS Modules + existing YVS/VMV design tokens only (no Tailwind).
- One shared source of truth for canonical Bride/Groom image paths, fallback resolution, and square card selection.
- Uploaded candidate photographs always take precedence and are never replaced by a default image.
- Remove emojis and generic SVG placeholder illustrations representing Bride/Groom profiles.

---

## Part B — Initial Repository Findings

### Git State Prior to Changes
- Branch: `goodmain` tracking `vastally/goodmain` (`HEAD` at `bc47c3b ENHANCE ADD PROFILE: SINGLE PROFILE AND BULK PROFILE INGESTION`).
- Working tree was clean (`git status --short` returned no modified/untracked files).
- No `public/` directory existed in the repository prior to this task.

### Existing Default Images, Placeholders & Photo Displays Discovered
1. `components/add-profile/AddProfileModal.tsx` & `AddProfileModal.module.css`:
   - Rendered horizontal rectangular `.directionBtn` cards with small 48×48 thumbnails and hardcoded emoji fallbacks (`👩`, `👨`).
   - Used in `Navbar`, `MatchesClient`, `MyProfilesClient`, `AdminDashboard`, `AddProfileModalTrigger` (all without `initialBrideImageUrl`/`initialGroomImageUrl`, so they always fell back to emojis), as well as inline on `/addprofile`.
   - Clicking `Change` cleared `direction` to `null` rather than keeping the active selection visible in the picker.
2. `components/add-profile/AddProfileForm.tsx` & `AddProfileForm.module.css`:
   - Duplicated Bride/Groom selection card markup with `"Add Bride’s profile"` / `"Add Groom’s profile"` labels and hardcoded emoji fallbacks (`👩`, `👨`).
   - Note: existing tests enforce that `AddProfileForm` rendered output does not contain the words `seeker` or `candidate`.
3. `components/seeker/SeekerOnboarding.tsx`, `SeekerOnboarding.module.css`, and `components/seeker/SelectionIllustration.tsx`:
   - Used inline vector SVG placeholder illustrations (`SelectionIllustration`) when unit-configured images were missing or failed to load.
   - `SelectionIllustration.tsx` was not referenced anywhere else in the repository.
4. `components/seeker/SeekerProfileView.tsx` & `SeekerProfileView.module.css`:
   - Shared component powering My Profile, Matches (Open, Received, Sent), Saved Profiles, Contacted (`titleOnly` mode), Hidden Profiles, Shared Profile modal, Public Feed modal, and UnitAdmin Dashboard modal.
   - When `profile.photos.length === 0`, displayed only `<ImageIcon />` + `"No photos added yet."` inside a 50px/56px strip with no Bride/Groom image.
   - In `titleOnly` mode (Contacted tab), rendered no avatar/thumbnail.
   - Uploaded photo carousel (`profile.photos.length > 0`) already handled loading spinners, retry error state (without masking failed uploaded photos), and full-screen lightbox.
5. `components/feed/PublicFeedClient.tsx` & `app/feed/feed.module.css`:
   - Public feed cards showed text only without any Bride/Groom thumbnail.
6. `components/admin/AdminDashboard.tsx` & `AdminDashboard.module.css`:
   - Unified desktop table and mobile cards showed text only without candidate photo/default thumbnails.
7. `components/vmv/UnitEditorForm.tsx` & `VmvAdmin.module.css`:
   - Optional unit selection image preview frames displayed plain text (`"No bride image uploaded"` / `"No groom image uploaded"`) when no override image was configured.
8. Components intentionally left unchanged:
   - `components/seeker/SelectShareItemsModal.tsx`: lists selectable real uploaded photos only; default images must not be selectable as candidate photographs for sharing.
   - `components/document/BiodataProfileView.tsx` / `BiodataPreview.tsx`: pure text document preview with no emoji/placeholder icons.
   - `components/biodata/SquareFileUploader.tsx` & `UploadedFilesSection.tsx`: manage uploaded files/documents only.
   - `services/shared-profile.service.ts`, `services/test-seed.service.ts`, `app/api/**`, `lib/db/**`: untouched per scope.

### Existing Test Constraints Noted
- `tests/vmv-global-ui-consolidation-not-verified.test.tsx` and `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` check specific CSS substrings in `SeekerProfileView.module.css` (including `height: 8.5dvh;`, `min-height: 85dvh;`, `.photosRowModalWithPhotos {\n  min-height: 500px;\n  height: 500px;\n}`, and `not.toContain("min-height: 220px;")`).
- `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` expects `data-has-photos="false"` and `"No photos added yet."` for profiles without uploaded photos.
- `tests/vmv-matches-redesign-linkage-hidden.test.tsx` expects `photosLoading: true` to show `"Loading photos..."` and not `"No photos added yet."`.
- `tests/vmv-seeker-experience-redesign.test.tsx` expects Contacted tab (`titleOnly`) not to render `data-testid="profile-view-row-photos"` or `data-testid="profile-view-row-actions"`.

---

## Part C — Implementation Report

### Files Created
- `public/images/defaults/bride-default.jpg` — exact copy of supplied Bride JPEG (1840×1840, 404,083 bytes, SHA-256 verified identical).
- `public/images/defaults/groom-default.jpg` — exact copy of supplied Groom JPEG (2000×2000, 1,190,143 bytes, SHA-256 verified identical).
- `lib/seeker/default-profile-images.ts` — canonical default image constants (`DEFAULT_BRIDE_IMAGE_PATH`, `DEFAULT_GROOM_IMAGE_PATH`, `DEFAULT_PROFILE_IMAGE_PATHS`), `PROFILE_TYPE_SELECTION_LABELS` (`"Bride's Profile"`, `"Groom's Profile"`), `getDefaultProfileImagePath`, `getDefaultProfileImageAlt`, and `resolveProfileImageSrc`.
- `components/seeker/DefaultProfileImage.tsx` & `components/seeker/DefaultProfileImage.module.css` — single reusable image component displaying an uploaded/override URL if valid, falling back to the canonical default for `BRIDE`/`GROOM`, and rendering a neutral text fallback (`"Image unavailable"` or `fallbackLabel`) only if both fail to load. Tracks failures per URL (`Record<string, boolean>`) so stale error flags never suppress a newly provided valid URL.
- `components/seeker/ProfileTypeSelector.tsx` & `components/seeker/ProfileTypeSelector.module.css` — shared side-by-side `1:1` square photographic card selector using `DefaultProfileImage`, `object-fit: cover; object-position: top center;`, labels strictly below images (`"Bride's Profile"`, `"Groom's Profile"`), full button clickability, keyboard focus ring, `aria-pressed` / `data-selected` states, `"Selected"` indicator in the label area below the image (nothing overlaid on the image), hover/focus/selected/disabled styles, and CSS responsive rules keeping two square cards side by side across desktop, tablet, and standard phones (stacking vertically only at `max-width: 340px`).
- `tests/vmv-default-images-and-selector.test.tsx` — 6 automated verification tests covering assets, helper logic, `DefaultProfileImage`, `ProfileTypeSelector`, `AddProfileModal`, `AddProfileForm`, `SeekerOnboarding`, `SeekerProfileView`, `ProfileViewModal`, `MyProfilesClient`, `MatchesClient` (all 6 tabs), `AdminDashboard`, and `UnitEditorForm`.

### Files Removed
- `components/seeker/SelectionIllustration.tsx` — unused inline SVG placeholder component superseded by `DefaultProfileImage`.

### Files Modified
- `components/add-profile/AddProfileModal.tsx` & `AddProfileModal.module.css` — replaced horizontal emoji `.directionGrid`/`.directionBtn` with `<ProfileTypeSelector>` in both `single-file` (`Add by Image / PDF / Docs`) and `paste` (`Paste Biodata Text`) flows; preserved `Step 1: Select Bride or Groom` heading and `Extract & Continue` workflow; replaced `.selectedDirectionBar` emoji thumb with `<DefaultProfileImage>`; added `isDirectionPickerOpen` so clicking `Change` preserves the active selection highlight; removed per-slot `brideImgFailed`/`groomImgFailed` state and `.directionGrid`/`.directionBtn` CSS rules.
- `components/add-profile/AddProfileForm.tsx` & `AddProfileForm.module.css` — replaced duplicated emoji selection cards with `<ProfileTypeSelector>`; replaced compact bar emoji thumb with `<DefaultProfileImage>` and `PROFILE_TYPE_SELECTION_LABELS`; removed unused emoji/card CSS rules and `brideImgFailed`/`groomImgFailed` state; kept Step 2 validation, duplicate conflict handling, and wording constraints untouched.
- `components/seeker/SeekerOnboarding.tsx` & `SeekerOnboarding.module.css` — replaced `<SelectionIllustration>` with `<DefaultProfileImage>` inside `aspect-ratio: 1 / 1` frames (`object-fit: cover; object-position: top center;`), honoring optional unit-configured override URLs with automatic fallback to canonical defaults; removed `brideImgFailed`/`groomImgFailed` state and preserved `"Looking for Bride"` / `"Looking for Groom"` onboarding copy.
- `components/seeker/SeekerProfileView.tsx` & `SeekerProfileView.module.css` — added 42×42 square `<DefaultProfileImage>` thumbnail inside `titleOnly` Contacted rows (without adding `profile-view-row-photos`); updated zero-photo state (`!hasPhotos && !photosLoading`) to display prominent square canonical default Bride/Groom portrait (220×220 card / 180×180 modal desktop / 140×140 modal mobile) above `"No photos added yet."` inside `data-testid="photos-empty-centered"` (using `.photosRowCardDefault` with `min-height: 260px;` and `.photosRowModalDefault`, keeping `.photosRowModalEmpty` for `photosLoading`); kept listing-card click opening Profile View via `data-testid="card-photo-profile-trigger"`; left uploaded photo carousel, loading spinner, retry error state, and full-screen lightbox unchanged so uploaded photos are never replaced by a default image.
- `components/feed/PublicFeedClient.tsx` & `app/feed/feed.module.css` — added 56×56 square `<DefaultProfileImage>` in `.cardHeader` using `inferProfileTypeFromDetails(p.details)` (renders Bride/Groom default only when profile type is recognized).
- `components/admin/AdminDashboard.tsx` & `AdminDashboard.module.css` — added 34×34 square thumbnail in desktop table rows and 38×38 square thumbnail in mobile cards using `<DefaultProfileImage>` with `p.cardDto.photos[0]?.previewUrl ?? null` and canonical default fallback.
- `components/vmv/UnitEditorForm.tsx` & `VmvAdmin.module.css` — replaced plain `"No bride/groom image uploaded"` text placeholders with canonical `<DefaultProfileImage>` preview thumbnails (112×112) and clear default-image notes while keeping custom upload/replace/remove/restore behavior intact.
- `tests/add-profile-and-edit-biodata.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/vmv-unified-profile-and-unitadmin.test.tsx` — updated outdated assertions that expected old emojis (`👩`/`👨`), `"Add Bride’s profile"` labels, or SVG `"Bride illustration"`/`"Groom illustration"` placeholders.

### Diff Summary
- 18 tracked files changed (`520 insertions(+)`, `561 deletions(-)`).
- 7 untracked new files created (2 canonical JPEG assets, 1 helper, 2 components + 2 CSS Modules, 1 test file) plus this implementation record.

### Architecture, Data Model, API & Security Notes
- Zero changes to API endpoints, Firestore schemas, authentication, RBAC, ownership checks, upload validation, or extraction logic.
- `AddProfileModal`, `AddProfileForm`, and `SeekerOnboarding` still accept optional unit-configured override URLs (`initialBrideImageUrl` / `initialGroomImageUrl` / `brideImageUrl` / `groomImageUrl`); when absent or failing to load, they fall back directly to the canonical public defaults.
- Uploaded candidate photographs always take precedence in `SeekerProfileView`, `AdminDashboard`, and `DefaultProfileImage`. A failed uploaded photo in the `SeekerProfileView` carousel keeps the explicit error + Retry UI so real candidate photos are never silently replaced by a default portrait.
- Accessibility: full-card `<button type="button">` targets with `aria-pressed`, keyboard `:focus-visible` outlines using `--ring`, meaningful `alt` text on all images, and theme-aware `--primary` / `--secondary` / `--border` tokens supporting both light and dark modes.

---

## Part D — Verification

All commands were executed via `npm.cmd` / `npx.cmd` on Windows PowerShell 5.1 (script execution policy blocks `npm.ps1`).

### 1. TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`)
- **Result:** Exit code `0` (no errors). Verified after final source edits.

### 2. ESLint (`npm.cmd run lint` -> `next lint`)
- **Result:** Exit code `0` (0 errors, 9 pre-existing `@next/next/no-img-element` warnings in `AddProfileModal.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`; 0 warnings in new files). Verified after final source edits.

### 3. Production Build (`npm.cmd run build` -> `next build`)
- **Result:** Exit code `0`. Compiled and generated all dynamic routes cleanly. Verified after final source edits.

### 4. Automated Test Suites (`vitest run`)
- **Initial full-suite run (before updating outdated test expectations and `.photosRowCardDefault` `min-height`):**
  - `28 passed | 6 failed` test files (`220 passed | 6 failed` tests, duration `38.59s`).
  - 4 failures were outdated assertions replaced by this task: `tests/add-profile-and-edit-biodata.test.ts` (old `"Add Bride’s profile"` / emoji), `tests/seeker-routes-and-ui.test.ts` (old `"Bride illustration"` SVG), `tests/vmv-unified-profile-and-unitadmin.test.tsx` (old `"Add Bride’s profile"`), and `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` (`not.toContain("min-height: 220px;")`).
  - 1 failure was a parallel-run timeout in `tests/test-data-workflow.test.ts` (`Test timed out in 5000ms`).
  - 1 failure was pre-existing and unrelated: `tests/vmv-platform.test.ts:342` expected `"VMV – Vast Matches Verse"` in `Navbar`, which already renders `"Vivaha Maha Vedika"` / `"VastMatchesVerse"` (`Navbar.tsx` was not modified).
- **Affected regression suites run after fixes (9 files):**
  - Passed 8/8 existing affected suites (`54/54` tests):
    - `tests/add-profile-and-edit-biodata.test.ts`
    - `tests/seeker-routes-and-ui.test.ts`
    - `tests/vmv-profile-modal-photo-nav-search-share.test.tsx`
    - `tests/vmv-unified-profile-and-unitadmin.test.tsx`
    - `tests/vmv-matches-redesign-linkage-hidden.test.tsx`
    - `tests/vmv-global-ui-consolidation-not-verified.test.tsx`
    - `tests/vmv-seeker-experience-redesign.test.tsx`
    - `tests/add-profile-ingestion-and-bulk-import.test.ts`
  - `tests/vmv-default-images-and-selector.test.tsx` initially failed due to missing `vi.stubGlobal("React", React)` (matching the repo's Vitest Node JSX pattern) and `primaryProfile: null` in the `open` tab fixture. After fixing the test setup (and adding explicit `import React` in `DefaultProfileImage.tsx` and `ProfileTypeSelector.tsx`), re-running `npx.cmd vitest run tests/vmv-default-images-and-selector.test.tsx` passed: **1 passed (1) file, 6 passed (6) tests, duration `4.41s`, exit code `0`**.
- **Isolated run of `tests/test-data-workflow.test.ts`:**
  - `Test Files 1 passed (1)`, `Tests 7 passed (7)`, exit code `0`.

### 5. Asset Integrity Verification
- SHA-256 hashes confirmed exact byte-for-byte copies:
  - `public/images/defaults/bride-default.jpg`: `E93DC3CC4387F77029423608BC95B703C161B38429D75F1E21F16EA575E7242E` (`404,083` bytes)
  - `public/images/defaults/groom-default.jpg`: `637D1F7D2584D3AD779F40BEE6A40BC2249FAA90CB65A0C222F2A76799796051` (`1,190,143` bytes)

### 6. Pre-existing / Unresolved Observations
- `tests/vmv-platform.test.ts:342` fails because `Navbar` displays `"Vivaha Maha Vedika"` / `"VastMatchesVerse"` instead of `"VMV – Vast Matches Verse"`. Left untouched as out of scope.
- Vitest Node environment logs `Warning: Please use the 'legacy' build in Node.js environments.` from `pdfjs-dist` (pre-existing).
- Live interactive browser checks (desktop/tablet/mobile viewport screenshots, click-through of `Extract & Continue` with real file upload, dark-mode contrast inspection) were not run in this environment.

---

## Part E — Remaining Work

- **Manual / Browser Visual QA:** Visually verify desktop, tablet, and mobile layouts in both light and dark themes on:
  - `/addprofile` (inline) and Add Profile popup → `Add by Image / PDF / Docs` and `Paste Text` steps (confirming card dimensions, `1:1` cropping, hover/focus/selected states, `Change` button, and `Extract & Continue` upload flow).
  - Manual `Add Manually` form (`AddProfileForm`).
  - Seeker Onboarding Step 1.
  - My Profile, Matches (Open, Received, Sent), Saved Profiles, Contacted, Hidden Profiles, Public Feed, Shared Profile, and UnitAdmin Dashboard (both with and without uploaded candidate photographs).
- **Pre-existing Test Alignment (Optional Follow-up):** Reconcile `tests/vmv-platform.test.ts:342` with the current `Navbar` branding text (`"Vivaha Maha Vedika"` / `"VastMatchesVerse"`) in a separate task.
- **Asset Optimization (Optional Follow-up):** Both canonical JPEG files are preserved unmodified (`404 KB` Bride, `1.19 MB` Groom). If bandwidth optimization is desired later, consider exporting resized WebP/JPEG variants (`~800×800`) without creating duplicate logical paths.
- **Environment / Deployment Notes:** No new environment variables, database migrations, or deployment steps are required beyond deploying the new static assets under `public/images/defaults/`.
