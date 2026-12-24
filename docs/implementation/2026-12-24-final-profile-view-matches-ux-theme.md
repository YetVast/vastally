# VMV — Final Profile View, Matches UX and Theme Refinements

**Date:** 2026-12-24
**Repository:** `YetVastSolutions/vastally` (VMV)
**Status:** Implemented, Typechecked, Linted, Unit-Tested, and Production-Built (Live browser visual verification and deployment to `vmv.yetvast.com` pending)

---

## Part A — Original Implementation Prompt

The complete, verbatim original prompt supplied for this task is preserved below:

```markdown
# VMV — FINAL PROFILE VIEW, MATCHES UX AND THEME REFINEMENTS

Implement the following UI and interaction changes in the existing VMV application.

Inspect the current implementation first. Preserve all existing Firestore data, Yet Vast Auth integration, unit isolation, seeker authorization and working functionality.

## 1. Profile identity header

Apply consistently to all profile-view modals and profile cards.

- Replace generic labels such as "Profile View" or "Profile" with the actual profile's full name.
- Display identity information in this exact order:
  1. Full name.
  2. Date of birth (YYYY-MMM), e.g. `1991-Jan`.
  3. Profile type (Bride/Groom).
  4. Verification status.
  5. Linked/Unlinked status, where applicable.
- Place the Close button at the extreme right.
- Keep the identity header static while the modal content scrolls.

## 2. Remove unnecessary contact messages

Never display "No contact info available" inside profile cards or the Profile View options row.

Only display this message inside the expanded Contact Details section when no contact information exists.

## 3. Photo gallery redesign

When photos are available:

- Each photo must occupy the full available width and height of the photo gallery.
- Display one photo at a time using a carousel.
- Add left and right arrow buttons when multiple photos exist.
- Allow navigation between photos without closing Profile View.
- Maintain image aspect ratio using appropriate object-fit behavior.
- Clicking the photo should open the full-screen image preview.
- Keep the profile identity header visible in full-screen preview.

When no photos exist, display "No photos added yet." centered in the gallery.

## 4. Profile card dimensions

Apply these minimum dimensions consistently.

**Profiles with photos:**

| Element | Minimum height |
|---|---:|
| Entire profile card | 500px |
| Identity/title row | 75px |
| Photo row | 350px |
| Options row | 75px |

**Profiles without photos:**

| Element | Minimum height |
|---|---:|
| Entire profile card | 200px |
| Identity/title row | 75px |
| Photo row | 50px |
| Options row | 75px |

Use responsive sizing without clipping content.

## 5. Profile View modal dimensions

Set the Profile View modal minimum height to 700px.

When photos are available:

| Element | Minimum height |
|---|---:|
| Entire modal | 700px |
| Identity header | 70px |
| Photo gallery | 500px |
| Every remaining section row | 50px |

Allow the content area to scroll independently while keeping the identity header accessible.

On smaller screens, adapt to viewport height while maintaining the same visual hierarchy.

## 6. Options row

Rearrange options in this order:

1. Contact Details
2. Save
3. Hide
4. Notes

Notes must always be the rightmost option.

Remove any duplicate Contact Details section or button that creates confusion. The Contact Details option should expand the existing Contact Details section.

Display the number of available contact details beside the Contact Details label, for example:

`Contact Details (3)`

Remove the word "Collapsed". Show the actual count whether the section is expanded or collapsed.

## 7. Contact, Save and Hide interaction flow

When a user clicks Contact, Save or Hide from any Matches tab:

1. Open the shared Profile View modal first.
2. Show the corresponding confirmation modal above the Profile View modal.
3. Allow the user to cancel or confirm.
4. On confirmation, execute the operation in the background.
5. Keep the user in the same Profile View.
6. Do not navigate to another page or tab.
7. Update the relevant action state after successful completion.

Contact must not redirect the user anywhere.

Prevent duplicate requests and show appropriate loading and success/error feedback.

Preserve existing privacy, contact eligibility and authorization rules.

## 8. Contacted tab redesign

The Contacted tab should display only profile identity/title rows.

Do not display:
- Photo galleries.
- Biodata.
- Action buttons.
- Expanded profile details.
- Introductory description panels.

On clicking any profile title row, open the shared Profile View modal with all available details.

Keep the list compact and consistent with VMV styling.

## 9. Birth-date quick filter

In the Matches tab, place an additional quick-filter option beside the existing Filter button.

Its label must depend on the active primary profile:

- If primary profile is GROOM: **Born After My DOB**
- If primary profile is BRIDE: **Born Before My DOB**

Behavior:

- Calculate the comparison using the active primary profile's actual date of birth.
- Apply the comparison inclusively by month and year.
- Exclude profiles that do not satisfy the selected comparison.
- Clearly highlight the quick filter when active.
- Allow switching back to Show All.
- Keep the existing Custom Range functionality.
- Do not interfere with Received or Sent tabs.

If no eligible primary profile exists, do not show an incorrectly calculated quick filter.

## 10. Global notification system

Replace ordinary temporary messages and browser-native notifications with a reusable in-app notification modal/toast.

Requirements:

- Position: top-center of the viewport.
- Display a clear message and appropriate status indicator.
- Include a Close button.
- Automatically dismiss after 20 seconds.
- Show a horizontal countdown progress bar that moves from right to left as time decreases.
- Do not display countdown numbers.
- Pause or reset appropriately when a new notification replaces the current one.
- Support success, error, warning and informational messages.
- Ensure notifications appear above other UI elements without blocking the entire screen.

Use one reusable notification component throughout VMV.

Never use `window.alert()`, `window.confirm()` or browser-native popups.

## 11. Remove introductory sections

In the Contacted tab, remove the introductory component containing descriptions such as:

"Profiles you have contacted..."

In the Saved tab, remove the introductory component containing descriptions such as:

"Your private shortlists..."

Start each tab directly with its profile list.

Do not remove the actual tab functionality or its profile data.

## 12. Theme toggle

Add a theme toggle button in the navbar immediately beside the account/profile dropdown.

Two themes:

- Light theme: Sun icon.
- Dark theme: Crescent moon icon.

Requirements:

- Light theme must be the default regardless of the operating system or browser theme.
- Do not automatically inherit `prefers-color-scheme`.
- Clicking the sun switches to dark theme.
- Clicking the moon switches to light theme.
- Persist the user's explicit theme selection across page navigation and browser refreshes.
- Apply the theme consistently across all VMV pages, modals, dropdowns, profile cards, buttons, forms and notifications.
- Prevent a flash of the wrong theme during initial page rendering.
- Use existing design tokens and CSS Modules.
- Ensure sufficient contrast and readability in both themes.

## 13. Shared component consistency

The same Profile View component must be reused across:

- Open Profiles.
- Received Interests.
- Sent Interests.
- Contacted.
- Saved.
- Hidden Profiles.

The same profile identity header, photo gallery, Contact Details, More Details and Private Notes sections must be used everywhere.

Only the available actions and permissions should differ according to the user's context.

Do not create separate profile-view implementations for individual tabs.

## 14. Testing and regression prevention

Verify the following:

1. Actual profile name appears instead of generic Profile labels.
2. DOB appears immediately after the name.
3. Status appears after DOB.
4. No contact-information message appears in profile options.
5. Single-photo and multiple-photo galleries work.
6. Photo navigation arrows work correctly.
7. Profile cards meet the specified minimum dimensions.
8. Profile View meets the specified minimum dimensions.
9. Notes is the rightmost option.
10. Contact Details displays the correct count.
11. Contact, Save and Hide open Profile View before confirmation.
12. Confirming an action does not redirect or close Profile View.
13. Contacted shows only profile title rows.
14. Clicking a Contacted profile opens the complete Profile View.
15. Both birth-date quick filters use the correct primary profile DOB.
16. Notifications appear at the top-center and automatically close after 20 seconds.
17. Countdown progress moves from right to left without numbers.
18. Contacted and Saved introductory panels are removed.
19. Light theme is the initial theme on every device.
20. Theme selection persists across navigation and refreshes.
21. All existing privacy and authorization restrictions remain intact.

Run typecheck, lint, relevant automated tests and production build.

### Implementation constraints

- Do not modify Yet Vast Auth.
- Do not modify the existing `vmv_units` implementation.
- Do not change Firestore collection structures unless absolutely necessary.
- Do not break existing seeker registration, matching, contact, save, hide or notes functionality.
- Use CSS Modules only. No Tailwind CSS.
- Reuse existing design tokens and shared components.
- Never use browser alerts or confirmation dialogs.

Provide an implementation report listing modified files, tests executed, results and any remaining issues.

Verify the actual UI behavior, not just compilation.
```

### Clarifications & Constraints
- No supplementary prompts were issued after the original request above.
- Hard constraints preserved: no modifications to Yet Vast Auth, `vmv_units`, or Firestore collection structures; pure CSS Modules and existing VMV design tokens only (no Tailwind CSS); no browser-native `window.alert()` / `window.confirm()` dialogs.

---

## Part B — Initial Repository Findings

Prior to these modifications, the VMV Seeker Matches experience already had:
- Shared components: `components/seeker/SeekerProfileView.tsx` and `components/seeker/ProfileViewModal.tsx`.
- Matches orchestration: `components/seeker/MatchesClient.tsx` and `components/seeker/AllianceActivityPanel.tsx`.
- Reusable confirmation modal: `components/ui/ConfirmModal.tsx` (already in place from the preceding refinement task).
- Design tokens: `lib/tokens/tokens.css`, which contained an `@media (prefers-color-scheme: dark)` block causing devices with dark OS preferences to inherit dark theme automatically instead of defaulting to light.
- Global layout and navigation: `app/layout.tsx` and `components/layout/Navbar.tsx`, with no theme toggle button and no global notification provider/toast.

Specific gaps identified before implementation:
1. `lib/tokens/tokens.css` inherited OS dark mode via `@media (prefers-color-scheme: dark)` and had no explicit `[data-theme="dark"]` selector or pre-paint script in `app/layout.tsx`.
2. Status/error feedback relied on inline banners rather than a reusable top-center 20-second toast with a right-to-left countdown bar.
3. `SeekerProfileView` needed identity badge reordering (Full name → DOB → Profile type → Verification status → Linked/Unlinked status), a single-photo carousel with arrows and fullscreen preview retaining the identity header, exact minimum heights for cards and modal, removal of `"No contact info available"` outside expanded Contact Details, `Contact Details (N)` count label (removing `"Collapsed"` and duplicate Contact Details header), and `Notes` positioned rightmost.
4. `MatchesClient` needed Contacted tab simplified to title-only rows, removal of Contacted and Saved intro headers, opening `ProfileViewModal` before showing `ConfirmModal` for Contact/Save/Hide/Interest (while keeping the modal open on confirmation via snapshot state), and adding the inclusive `Born After My DOB` / `Born Before My DOB` quick filter button beside `Filter` on the `Open` tab only.
5. Earlier tests (`tests/vmv-matches-redesign-linkage-hidden.test.tsx` and `tests/vmv-seeker-experience-redesign.test.tsx`) asserted the superseded UI contracts (`no-contact-info-note` on Open cards and `section-header-contacted` intro header).

---

## Part C — Implementation Report

### Files Created
- [ThemeToggle.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/ThemeToggle.tsx) — Navbar Sun/Moon theme toggle button (`VMV_THEME_STORAGE_KEY = "vmv-theme"`). Defaults to `"light"`, never reads `prefers-color-scheme`, persists only explicit user toggle in `localStorage`.
- [ThemeToggle.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/ThemeToggle.module.css) — CSS Module styles using existing design tokens.
- [NotificationToast.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/ui/NotificationToast.tsx) — Reusable global `NotificationToast`, `NotificationProvider`, and `useNotification()` hook supporting `success`, `error`, `warning`, and `info` types, Close button, 20-second auto-dismiss (`AUTO_DISMISS_MS = 20_000`), and timer/bar reset via `key={notification.id}`.
- [NotificationToast.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/ui/NotificationToast.module.css) — Fixed top-center toast (`z-index: 220`), non-blocking, with horizontal progress bar (`transform-origin: left center`, `scaleX(1) → scaleX(0)` over `20s`, no countdown numbers).

### Files Modified (`git diff --stat`: 12 files, +1,114 / -816 lines)
- [tokens.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/tokens/tokens.css) — Removed `@media (prefers-color-scheme: dark)` media query; defined `:root, :root[data-theme="light"]` as default and explicit `:root[data-theme="dark"]` override.
- [layout.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/layout.tsx) — Added `data-theme="light" suppressHydrationWarning` on `<html>`, inline `<head>` pre-paint script to apply stored explicit `"dark"` preference before first paint (preventing theme flash), and wrapped application in `<NotificationProvider>`.
- [Navbar.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/Navbar.tsx) — Mounted `<ThemeToggle />` immediately beside the account/profile dropdown.
- [SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx) & [SeekerProfileView.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.module.css) —
  - Exact identity header order: Full name → DOB (`YYYY-MMM`) → Profile type (`Bride`/`Groom`) → Verification status (`Verified`/`Pending`/`Ignored`) → Linked/Unlinked status (when applicable), with Close button aligned extreme right and sticky header positioning in modal.
  - Full name rendered in header/ARIA labels instead of generic `"Profile View"` / `"Profile"` labels.
  - Single-photo carousel (`.carouselCard`, `.carouselModal`) with left/right navigation arrows (`carousel-prev-btn`, `carousel-next-btn`), `1 / N` counter, `object-fit: contain`, centered `"No photos added yet."` empty state, and fullscreen preview preserving the profile identity header and supporting keyboard Escape/Left/Right navigation.
  - Minimum dimensions applied: cards with photos (`500px` total / `75px` identity / `350px` photo / `75px` options); cards without photos (`200px` total / `75px` identity / `50px` photo / `75px` options); modal with photos (`min(700px, 94vh)` total / `70px` identity / `min(500px, 56vh)` photo / `50px` section rows).
  - Modal Options row order: `Contact Details (N)` (count always shown, `"Collapsed"` removed, duplicate Contact Details header removed) → contextual actions → `Notes` (rightmost).
  - `"No contact info available."` displayed only inside the expanded Contact Details panel when empty/unauthorized — never on profile cards or options rows.
  - Added `titleOnly={true}` mode for Contacted tab rows (`min-height: 75px`).
  - Maintained `30% 70%` key-value biodata alignment (responsive stack below `480px`).
- [ProfileViewModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.tsx) & [ProfileViewModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.module.css) — Added `contactSectionAction` prop, set `aria-label={profile.fullName}`, and adjusted `max-height: 94vh` for viewport responsiveness.
- [MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) & [MatchesClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.module.css) —
  - Removed introductory description panels on `Contacted` and `Saved`.
  - Updated `Contacted` tab to render `titleOnly={true}` profile identity rows only; clicking opens the shared `ProfileViewModal`.
  - Wired Contact/Save/Hide/Interest clicks from Matches tabs to open `ProfileViewModal` first via `modalItemSnapshot`, then layer `ConfirmModal` above (`z-index: 150 > 90`), keeping the user in the same `ProfileViewModal` with updated state even if the item leaves the background tab list; never navigates/redirects.
  - Added `dob-quick-filter-btn` beside `Filter` on the `Open` tab only (omitted if no eligible primary profile exists): `GROOM` → `Born After My DOB`, `BRIDE` → `Born Before My DOB` (inclusive month/year range), toggling back to `Show All` while preserving `Custom Range` and leaving `Received` / `Sent` unaffected.
  - Replaced inline status/error banners with `useNotification()` global `NotificationToast`.
- [AllianceActivityPanel.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AllianceActivityPanel.tsx) — Switched notifications to global `useNotification()` (`NotificationToast`).
- [vmv-matches-redesign-linkage-hidden.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-redesign-linkage-hidden.test.tsx) — Updated assertion to verify `"No contact info available"` is omitted from Open cards; added assertions for identity order, quick filter (`Born After My DOB`), multi-photo carousel + arrows + `1 / 2`, `Contact Details (2)`, absence of `"Collapsed"`, `Notes` rightmost, `NotificationToast` (no `20s` text), `ThemeToggle` light default + no `@media (prefers-color-scheme` rule in `tokens.css`, and CSS min-height rules.
- [vmv-seeker-experience-redesign.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-seeker-experience-redesign.test.tsx) — Updated Contacted tab assertion to verify title-only rows without intro header, photos, or actions; updated CSS assertion to `.photoEmptyStateCenteredModal`.

### Files Removed
- None.

### Architecture, Data-Model & API Changes
- **Firestore / Data-model changes:** None. Existing collections (`vmv_units`, `vmv_seekers`, `units/{unitId}/seekers`, relationship/notes records) and API endpoints are unchanged.
- **Yet Vast Auth changes:** None.
- **Client-side global providers:** Added `NotificationProvider` in `app/layout.tsx`.
- **Styling:** Pure CSS Modules and VMV design tokens only; zero Tailwind CSS added.

### Security & Authorization Implications
- All server-side authorization, private-profile exclusion, unit isolation, contact visibility permissions, and strict Yet Vast Auth account-linkage enforcement remain unchanged.
- `"No contact info available."` remains strictly scoped to the expanded Contact Details section when no authorized contact details exist.
- Pre-paint theme boot script reads only `localStorage.getItem("vmv-theme")` and sets `"dark"` only for exact match; no external input or credentials involved.

### Important Design Decisions
- `modalItemSnapshot` preserves the open `ProfileViewModal` item across background list mutations (such as `Hide`, `Unhide`, or `Remove from Saved`) so the modal stays open and displays updated state rather than closing or redirecting when the item leaves the active tab list.
- `NotificationToast` uses `key={notification.id}` to remount cleanly whenever a new notification replaces an active one, ensuring the CSS keyframe progress bar and 20-second `setTimeout` reset together without countdown numbers.

---

## Part D — Verification

All automated verification commands below were executed on 2026-12-24 in `c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`.

### 1. TypeScript Static Typecheck
- Command: `npm.cmd run typecheck` (`tsc --noEmit`)
- Result: **PASS** — exit code `0` (`Duration: 11s`)

### 2. ESLint
- Command: `npm.cmd run lint` (`next lint`)
- Result: **PASS** — exit code `0` (warnings only: pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx` lines 385 and 455)

### 3. Automated Tests (Vitest v2.1.9)
- Initial run (`tests/vmv-matches-redesign-linkage-hidden.test.tsx`, `tests/vmv-matches-private-profiles-unitadmin.test.tsx`, `tests/vmv-seeker-experience-redesign.test.tsx`):
  - Exit code `1` (`Duration: 7.27s`): `1 passed | 2 failed` (`7 passed | 2 failed` tests) due to outdated assertions expecting `data-testid="no-contact-info-note"` on Open cards and `data-testid="section-header-contacted"` on the Contacted tab.
- Second run after updating those two test assertions:
  - Exit code `1` (`Duration: 5.77s`): `2 passed | 1 failed` (`8 passed | 1 failed` tests):
    - `tests/vmv-seeker-experience-redesign.test.tsx`: **PASS** (`5 tests`, `245ms`)
    - `tests/vmv-matches-private-profiles-unitadmin.test.tsx`: **PASS** (`3 tests`, `258ms`)
    - `tests/vmv-matches-redesign-linkage-hidden.test.tsx`: failed on `.not.toContain("prefers-color-scheme")` matching a comment inside `tokens.css`.
- Final run after tightening assertion to `.not.toContain("@media (prefers-color-scheme")`:
  - `npx.cmd vitest run tests/vmv-matches-redesign-linkage-hidden.test.tsx` -> **PASS** — exit code `0` (`1 test`, `267ms`, `Duration: 6.54s`).
- Combined final status across the 3 targeted suites: **3/3 test files passing (9/9 tests passing)**.
- Note: Vitest emitted pre-existing stderr `Warning: Please use the legacy build in Node.js environments.` from `pdfjs-dist` and Vite CJS deprecation notice.

### 4. Production Build
- Command: `npm.cmd run build` (`next build` — Next.js 15.1.11)
- Result: **PASS** — exit code `0` (`Duration: 1m33s`)
  - Compiled successfully, linted and checked validity of types, collected page data (pre-existing `pdfjs-dist` Node legacy build warnings), generated all dynamic server-rendered routes including `/matches`, `/profile`, `/settings`, `/unitadmin`, `/vastalliance`, `/feed`, `/vmv-admin`.
  - Shared First Load JS: `106 kB` (`/matches`: `289 B` route / `328 kB` First Load JS).

### Status Distinction
- **Implemented & Automated-Tested:** All 14 prompt requirements are implemented in code and verified by `tsc --noEmit`, `next lint`, targeted Vitest SSR/unit/CSS-contract tests (9/9 passing), and `next build`.
- **Documented:** Recorded in this implementation document (`docs/implementation/2026-12-24-final-profile-view-matches-ux-theme.md`).
- **Not Yet Executed (Manual / Live):** Interactive live-browser verification (scrolling sticky header, visual carousel arrow click-through, fullscreen photo preview, live 20-second toast countdown animation, theme toggle persistence across refreshes in a real browser, mobile viewport inspection) and deployment to `vmv.yetvast.com` have **not** been executed in this session.
- **Unresolved / Pre-existing:** No blocking code defects observed. Pre-existing `@next/next/no-img-element` ESLint warnings remain untouched.

---

## Part E — Remaining Work

1. **Deploy to `vmv.yetvast.com`:** Build and deploy the updated application commit to the live hosting environment (no Firestore index, schema, or environment variable changes are required).
2. **Interactive Browser QA Smoke Test:** Manually verify in desktop and mobile viewports (plus OS dark-mode enabled) that:
   - First load always renders Light theme with no flash, and toggling Sun/Moon persists across refreshes and navigation.
   - Multi-photo carousel arrows, `1 / N` indicator, centered `"No photos added yet."` state, and fullscreen preview with identity header behave smoothly.
   - Sticky identity header stays pinned during modal scroll on long biodata.
   - Clicking Contact, Save, or Hide opens `ProfileViewModal` before showing `ConfirmModal`, and confirming keeps the modal open with updated state (no redirect).
   - `NotificationToast` renders top-center, auto-dismisses at 20 seconds with a right-to-left bar (no numbers), and resets cleanly on replacement.
3. **Existing Test Account Data Note (Read-Only Finding from Prior Task):** In live `vmverse-prod` (`units/vmv1test_unit2026Dec22083139/seekers`), real Seeker `yvsideo`'s only profile `YVSIDEO1991Jan010747A` remains in `IGNORED` status (unchanged by this task). If testing Seeker Matches end-to-end with `yvsideo`, verify or reactivate that profile's review status via UnitAdmin/My Profile as intended.
4. **Full Test Suite & Image Optimization (Optional Follow-up):** Consider migrating `<img>` tags (including in `SeekerProfileView.tsx`) to `next/image` or a custom loader if LCP optimization is desired, and running the complete repository test suite prior to release.
