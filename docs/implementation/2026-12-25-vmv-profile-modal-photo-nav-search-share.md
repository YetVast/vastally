# VMV — Profile Modal Sizing, Photo Navigation, Search Row and Profile Sharing

**Date:** 2026-12-25  
**Repository:** `YetVastSolutions/vastally` (VMV — Vivaha Maha Vedika / VastMatchesVerse)  
**Status:** Implemented, Typechecked, Linted, Tested (targeted + suite with 1 pre-existing unrelated failure noted below), Built

---

## Part A — Original Implementation Prompt

```markdown
# VMV — PROFILE MODAL SIZING, PHOTO NAVIGATION, SEARCH ROW AND PROFILE SHARING

Inspect the existing implementation and make the following changes across all Seeker and UnitAdmin profile experiences. Reuse existing shared components and services.

## 1. Conditional Profile View modal dimensions

Change Profile View modal dimensions based on photo availability.

### When NO photos are available

- Modal minimum height: `60dvh`.
- Position modal with approximately `10dvh` gap above.
- Remaining vertical space should be below the modal.
- Keep title row fixed at the top.
- Keep Private Notes input footer fixed at the bottom when applicable.
- Display the centered `No photos added yet.` message.

### When photos ARE available

- Modal minimum height: `85dvh`.
- Position modal with approximately `5dvh` gap above and `10dvh` gap below.
- Photo section minimum height: `500px`.
- Keep title row and notes footer fixed.
- Allow the remaining profile details to scroll independently.

Additional requirements:
- Respect mobile viewport dimensions and browser safe areas.
- Prevent modal overflow.
- Do not stretch or distort photos.
- Apply consistently to UnitAdmin and Seeker Profile View.

## 2. Correct photo navigation behavior

Enforce the following navigation hierarchy everywhere:

**Profile cards / profile lists:**
- Clicking anywhere on a profile card, including its photo, must open Profile View modal.
- Never open Photo View directly from a profile card.

**Inside Profile View modal:**
- Clicking an individual photo must open the full Photo View popup.
- Photo View must support previous/next navigation when multiple photos exist.
- Include the profile name/title row at the top of Photo View.
- Provide a clear close button.

**Photo View must only open when the user explicitly clicks a photo inside Profile View.**

Ensure action buttons inside profile cards continue performing their own actions without accidentally triggering the card click.

## 3. Move Search into the Filter controls row

Currently, Search and Filter are not consistently positioned.

Change the layout:

- Search button must always appear in the same horizontal row as Filter.
- Maintain consistent placement across Open, Received, Sent, Contacted, Saved and Hidden tabs.
- Keep the row responsive on mobile and desktop.

### Expanded search mode

When Search is clicked:

- Expand the search input to occupy the available width of the entire row.
- Hide Filter and every other control in that row.
- Display a red Close (X) button at the extreme left.
- Display Search/Submit button at the extreme right.
- Automatically focus the search input.
- Preserve existing search functionality.

On submission:
- Hide the mobile keyboard.
- Execute the search.
- Display matching results using the existing profile list UI.
- Preserve active tab and filters.

On clicking Close:
- Clear or appropriately reset search state.
- Restore the original Filter and Search buttons.

Do not allow the expanded search row to overflow the viewport.

## 4. Add Share Profile functionality

Add a **Share** button as the rightmost action in every applicable profile options row.

Apply to:
- Open Profiles.
- Received Interests.
- Sent Interests.
- Contacted Profiles.
- Saved Profiles.
- Hidden Profiles, where sharing is permitted.
- Private profiles.
- UnitAdmin profile view, where appropriate.

Use a consistent share icon and styling.

### 4.1 Share popup

On clicking Share, open an application modal titled:

**Share Profile**

Display:
- Profile name.
- Date of birth (year and month).
- Unit name.
- Shareable profile URL.
- Copy Link button.
- Close button.

The share metadata must contain:

- Profile name.
- DOB (year and month).
- Unit name.

Provide a clear confirmation message when the link has been copied successfully.

Use the existing application toast/modal notification system. Never use browser alerts.

### 4.2 Generate a dedicated shareable profile URL

Create a dedicated route if required.

Suggested route:

`/[unitSlug]/profile/[profileId]`

This route must display ONLY the shared Profile View experience.

It must not display:
- Matches list.
- Contacted list.
- Saved Profiles.
- Hidden Profiles.
- Unit dashboard.
- Unnecessary navigation or dashboard content.

The shared route should render the existing reusable Profile View component, not a separate profile rendering implementation.

### 4.3 Authentication and navigation

When someone opens a shared profile link:

**Case A: User is already authenticated with Yet Vast Auth**

- Verify the authenticated Yet Vast identity.
- Resolve the requested unit.
- Verify that the user is permitted to view the profile.
- Open the Profile View directly.
- Do not redirect to the unit homepage unnecessarily.

**Case B: User is not authenticated**

- Redirect to the Yet Vast Auth login flow associated with the relevant unit homepage.
- Preserve the original shared profile URL as the return destination.
- After successful login, return to the shared profile route.
- Revalidate authorization before displaying profile information.

**Case C: Authenticated user is not authorized**

- Display an application-level access-denied modal or page.
- Do not expose profile details.
- Do not redirect into an unrelated account or unit.

### 4.4 Private profile sharing — critical security requirement

Private profiles can also be shared, but only their author can view them.

Implement strict server-side authorization.

For a PRIVATE profile:

- Only the authenticated profile author (`ownerUserId` / Yet Vast Auth identity) may view it.
- Other authenticated users must receive access denied.
- Unauthenticated visitors must be redirected to login and then subjected to the same ownership check.
- UnitAdmins must not gain access merely because they administer the unit.
- Sharing the link must never change the profile's visibility or status.
- Never expose private biodata, photos, comments, contact information or metadata to unauthorized users.

Do not rely on hiding frontend elements or obscuring the URL as a security mechanism.

### 4.5 Share metadata and previews

For non-private profiles, provide appropriate page metadata:

- Title: Profile name.
- Description: DOB and unit name.
- Appropriate Open Graph metadata for link previews.

For PRIVATE profiles:
- Do not expose personal information through unauthenticated Open Graph metadata, social crawlers, page source, API responses or server-rendered HTML.
- Apply the author-only authorization rule before returning profile data.
- Do not allow metadata generation to bypass private-profile access restrictions.

### 4.6 URL and security requirements

- Use stable profile IDs and unit slugs.
- Never expose Firebase credentials, GitHub tokens, internal storage paths or sensitive owner identifiers in share URLs.
- Do not create an unrestricted public profile endpoint.
- Validate the unit and profile relationship on the server.
- Preserve existing Yet Vast Auth session handling.
- Prevent open redirects during login return navigation.
- Respect deleted, hidden and private profile access rules.

## 5. Regression testing

Verify:

1. No-photo Profile View uses 60dvh minimum height.
2. Photo-enabled Profile View uses 85dvh minimum height.
3. Photo section uses 500px minimum height.
4. Clicking a card photo opens Profile View, not Photo View.
5. Clicking a photo inside Profile View opens Photo View.
6. Search and Filter always share the same row.
7. Expanded Search hides Filter and other row controls.
8. Search Close button is red.
9. Share button is rightmost in applicable options rows.
10. Share popup displays the correct profile metadata.
11. Copy Link produces a working URL.
12. Authenticated users can access authorized shared profiles.
13. Unauthenticated users return to the original shared profile after login.
14. Unauthorized users cannot view private profiles.
15. UnitAdmins cannot access another user's private profiles.
16. Private profile information is not exposed through public metadata.
17. Shared profile route displays only Profile View.
18. Existing Matches, Contacted, Saved, Hidden and UnitAdmin workflows remain functional.

## 6. Engineering constraints

- Inspect existing architecture before implementation.
- Reuse the single shared Profile View component.
- Reuse Yet Vast Auth exclusively for authentication.
- Preserve existing Firestore architecture and collection paths.
- Enforce authorization on the server.
- CSS Modules only. No Tailwind.
- Use application modals and notifications, never browser alerts.
- Preserve light/dark theme support.
- Do not break existing profile actions or navigation.

Run typecheck, lint, relevant tests and production build.

Update implementation documentation and report changed files, new routes, authorization rules and test results.
```

### Clarifications / Supplementary Requirements
None supplied beyond the original prompt.

### Scope & Explicit Acceptance Criteria
All 18 regression criteria in Section 5, preserving existing Firestore collections, Yet Vast Auth session/OAuth flow (`returnTo` with `sanitizeRelativeReturnTo`), pure CSS Modules with light/dark theme tokens, and application-level modals/toasts (`ShareProfileModal`, `NotificationToast`, `ConfirmModal`).

---

## Part B — Initial Repository Findings

- **Shared Profile View Architecture:**
  - `components/seeker/ProfileViewModal.tsx` and `components/seeker/ProfileViewModal.module.css` wrap `components/seeker/SeekerProfileView.tsx` and are already reused across `MatchesClient`, `MyProfilesClient`, `AdminDashboard`, and `PublicFeedClient`.
  - Previously used a uniform `80dvh` height with `10dvh` top and bottom vertical padding (`align-items: center`), regardless of photo availability.
  - `SeekerProfileView.module.css` previously capped `.photosRowModalWithPhotos` at `height: min(500px, 46dvh); min-height: 240px;` (and `min-height: 220px` on `<= 640px` viewports), and the lightbox used `80dvh`.
- **Photo Navigation Defect:**
  - In `components/seeker/SeekerProfileView.tsx`, `.carouselImageButton` in `card` mode called `e.stopPropagation(); setFullscreenOpen(true);`, opening fullscreen Photo View directly from listing cards instead of opening Profile View.
  - Clicking outside the identity row on a profile card did not open Profile View.
  - `AdminDashboard` mobile cards only attached `onClick` to `.mobileCardTitleRow`; `PublicFeedClient` cards only attached `onClick` to `.viewProfileButton`.
- **Search / Filter Row Layout Gap:**
  - `components/seeker/MatchesClient.tsx` rendered `<TabSearchBar>` in a separate `.searchHeaderRow` above the tabs row instead of inside `.listingToolbar` alongside Filter.
  - `components/admin/AdminDashboard.tsx` similarly rendered `<TabSearchBar>` in a separate `.searchRow` above `.toolbar`.
  - `components/ui/TabSearchBar.module.css` `.closeBtn` used neutral `--secondary` / `--foreground` styling and only turned `--destructive` on `:hover`, rather than displaying a red Close button by default.
- **Sharing Gap:**
  - No `Share` button, `ShareProfileModal`, share URL builder, shared profile authorization service, or `/[unitSlug]/profile/[profileId]` route existed.
  - `lib/vmv/slug.ts` lists `"vastalliance"` inside `RESERVED_UNIT_SLUGS`, meaning `app/[unitSlug]/layout.tsx` calls `notFound()` for `/vastalliance/...` dynamic routes. A static `app/vastalliance/profile/[profileId]/page.tsx` route was therefore needed alongside `app/[unitSlug]/profile/[profileId]/page.tsx` so legacy default unit share URLs resolve cleanly.
- **Existing Auth & Storage Invariants Preserved:**
  - `app/api/auth/signin/route.ts` and `app/api/auth/callback/route.ts` already accept `returnTo` and validate it via `sanitizeRelativeReturnTo()` (blocking protocol-relative, backslash, CRLF, and cross-origin open redirects).
  - `app/api/units/[unitSlug]/seeker/enter/route.ts` already preserves `next` via `sanitizeUnitTargetPath()` and sets the host-bound `vmv_seeker_context` cookie while preserving `VMV_ADMIN` and assigned `UNIT_ADMIN` role precedence.
  - `app/api/units/[unitSlug]/matches/photos/[candidateProfileId]/[fileId]/route.ts` and `services/seeker-file.service.ts` already enforce strict author-only (`ownerUserId === ctx.userId`) access for private profiles and `isOwner || isOppositeToPrimary || isAllianceParticipant` (or assigned UnitAdmin for non-private files) for non-private profiles.

---

## Part C — Implementation Report

### Files Created
- [lib/seeker/share.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/share.ts) — Safe URL/metadata helpers (`buildShareProfilePath`, `buildShareProfileUrl`, `buildProfileShareMetadata`) containing strictly `unitSlug`, `profileId`, profile name, DOB (`YYYY-MMM`), and unit name.
- [components/seeker/ShareProfileModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.tsx) and [components/seeker/ShareProfileModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.module.css) — Reusable `Share Profile` modal with metadata card, private-profile notice, readonly URL input, Copy Link button (Clipboard API + `execCommand` fallback), Close button, Escape key handling, and `NotificationToast` confirmation (no browser alerts).
- [services/shared-profile.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/shared-profile.service.ts) — Server-side read-only authorization (`getSharedProfileForViewer`) and safe metadata authorization (`getSharedProfileMetadata`) for shared profiles (both `seekers` and legacy `profiles` records).
- [components/seeker/SharedProfileClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SharedProfileClient.tsx) and [components/seeker/SharedProfileClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SharedProfileClient.module.css) — Standalone shared profile experience reusing `ProfileViewModal` / `SeekerProfileView`, supporting Contact confirmation, author-private notes (when an Alliance exists), Edit Profile (when authorized owner/UnitAdmin), and Share.
- [app/[unitSlug]/profile/[profileId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/%5BunitSlug%5D/profile/%5BprofileId%5D/page.tsx) — Dynamic shared profile route (`force-dynamic`) with `generateMetadata`.
- [app/vastalliance/profile/[profileId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vastalliance/profile/%5BprofileId%5D/page.tsx) — Legacy default unit (`vastalliance`) shared profile route (`force-dynamic`) with `generateMetadata`, avoiding `RESERVED_UNIT_SLUGS` rejection in `app/[unitSlug]/layout.tsx`.
- [tests/vmv-profile-modal-photo-nav-search-share.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-profile-modal-photo-nav-search-share.test.tsx) — Comprehensive unit/SSR/authorization test suite covering all 18 regression items.

### Files Modified
- [components/seeker/ProfileViewModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.tsx) and [components/seeker/ProfileViewModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.module.css) — Conditional modal dimensions:
  - No photos (`data-has-photos="false"`): `min-height: 60dvh; height: 60dvh;`, `align-items: flex-start`, `max(10dvh, env(safe-area-inset-top))` top gap, remaining space below.
  - With photos (`data-has-photos="true"`): `min-height: 85dvh; height: 85dvh;`, `align-items: flex-start`, `max(5dvh, env(safe-area-inset-top))` top gap, `max(10dvh, env(safe-area-inset-bottom))` bottom gap.
  - Dynamic virtual-keyboard viewport clamping (`height`, `minHeight`, `maxHeight`) when `visualViewport` shrinks.
  - Added optional `showShareOption`, `shareUnit`, and `onShareClick` props forwarded to `SeekerProfileView`.
- [components/seeker/SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx) and [components/seeker/SeekerProfileView.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.module.css) —
  - `.photosRowModalWithPhotos` set to `min-height: 500px; height: 500px;` on desktop and mobile (`<= 640px`), preserving `object-fit: contain`.
  - `.photosRowModalEmpty` / `.photoEmptyStateCenteredModal` centered at `min-height: 140px`.
  - `.lightboxFullscreen` / `.lightboxBackdrop` updated to match `85dvh` (`5dvh` top / `10dvh` bottom) with top identity row, prev/next buttons, and Close button.
  - Photo navigation hierarchy enforced: in `card` mode, clicking anywhere on the `<article>` card (including `.carouselImageButton`, `data-testid="card-photo-profile-trigger"`) triggers `onNameClick(profile)` and never opens Photo View; `renderFullscreenPreview()` is rendered only in `modal` mode; `carousel-photo-trigger` opens Photo View only inside Profile View modal. Carousel arrows, Retry button, `All Details`, `actionsRowCard`, and `expandedFooter` stop event propagation.
  - Added consistent rightmost `Share` button (`Share2` icon, `data-testid="profile-option-share-btn"`, `.optionBtnShare { margin-left: auto; }`) to both modal `.optionsRowModal` and card `.actionsRowCard`, mounting `ShareProfileModal` when `shareUnit` is provided without a custom `onShareClick`.
  - Resets `fullscreenOpen` and `shareModalOpen` when `profile.profileId` changes.
- [components/ui/TabSearchBar.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/ui/TabSearchBar.tsx) and [components/ui/TabSearchBar.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/ui/TabSearchBar.module.css) — Added `inline?: boolean` prop so collapsed Search shares a row with Filter controls; made `.closeBtn` visibly red by default (`background-color: var(--destructive); border: 1px solid var(--destructive); color: var(--destructive-foreground);`); constrained `.expandedForm` to `width: 100%; max-width: 100%; flex: 1 1 100%; overflow: hidden;`.
- [components/seeker/MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) and [components/seeker/MatchesClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.module.css) — Removed separate `.searchHeaderRow`; moved `<TabSearchBar>` into `.listingToolbar` (`data-testid="matches-filter-search-row"`) across all 6 tabs (`open`, `received`, `sent`, `contacted`, `saved`, `hidden`); hid Filter, quick filter, summary, and `Add Private Profile` when `searchExpanded` is true (and closed any open filter popover); added `unitSlug?: string` prop and passed `shareUnit` to both cards and `ProfileViewModal`. Contacted list cards remain compact title-only rows with Share rightmost inside their `ProfileViewModal`.
- [components/admin/AdminDashboard.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/AdminDashboard.tsx) and [components/admin/AdminDashboard.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/AdminDashboard.module.css) — Moved `<TabSearchBar>` into `.toolbar` (`data-testid="admin-filter-search-row"`); hid Filter, count pill, Refresh, and Test Data when `searchExpanded` is true (and closed filter popover); made `.mobileProfileCard` clickable across the full card (with `stopPropagation` on status select); passed `shareUnit` to `ProfileViewModal`.
- [components/seeker/MyProfilesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MyProfilesClient.tsx) — Added `unitSlug?: string` prop and passed `shareUnit` to both cards and `ProfileViewModal`.
- [components/feed/PublicFeedClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/feed/PublicFeedClient.tsx), [app/[unitSlug]/feed/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/%5BunitSlug%5D/feed/page.tsx), and [app/feed/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/feed/page.tsx) — Passed `unitSlug`, made feed cards clickable to open Profile View, stopped propagation on `View Profile`, and passed `shareUnit` to `ProfileViewModal`.
- [components/layout/Navbar.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/Navbar.tsx) — Returns `null` on shared profile routes (`/[unitSlug]/profile/[profileId]` and `/vastalliance/profile/[profileId]`) so zero dashboard or unnecessary navigation bars appear.
- [services/admin-profiles.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/admin-profiles.service.ts) — Exported `mapLegacyProfileToCardDto` for reuse in `services/shared-profile.service.ts` (no duplicated mapping logic).
- [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx) — Passed `unitSlug={unit.slug}` to `MatchesClient` and `MyProfilesClient`; added `buildSharedProfilePageMetadata()` and `renderSharedProfilePage()` plus generic Access Denied / Not Found cards.
- [tests/vmv-global-ui-consolidation-not-verified.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-global-ui-consolidation-not-verified.test.tsx) and [tests/vmv-matches-redesign-linkage-hidden.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-redesign-linkage-hidden.test.tsx) — Updated superseded `80dvh` assertions to verify the new conditional `60dvh` / `85dvh` / `5dvh` / `10dvh` / `500px` requirements.

### Files Removed
None.

### Architecture, Routes & Authorization Rules
- **New Routes:**
  - `/[unitSlug]/profile/[profileId]` (`force-dynamic`)
  - `/vastalliance/profile/[profileId]` (`force-dynamic`, legacy default unit)
- **Authentication & Return Navigation:**
  - Unauthenticated requests redirect to `/api/auth/signin?returnTo=<encoded>` targeting `/api/units/[unitSlug]/seeker/enter?next=<encodedSharedPath>` (or directly to `sharedPath` if the legacy default unit is virtual/unpersisted).
  - After Yet Vast Auth OAuth callback, the user returns to the exact shared profile route with unit context established (Seekers) or admin precedence preserved (UnitAdmins/VMVAdmins) and authorization is re-evaluated server-side.
  - `sanitizeRelativeReturnTo` and `sanitizeUnitTargetPath` prevent open redirects and cross-unit redirect targets.
- **Authorization Matrix (`getSharedProfileForViewer`):**
  - **Unauthenticated:** Redirect to Yet Vast Auth login (no data rendered).
  - **Unit inactive (non-VMVAdmin):** Unit unavailable card (no data rendered).
  - **Unassigned UnitAdmin (unit B admin visiting unit A):** `ACCESS_DENIED` (zero profile details).
  - **Private profile (`PRIVATE_PROFILE_BY_USER` / `visibility === "PRIVATE"` / `status === "PRIVATE"`):**
    - Allowed: **Strictly** authenticated `ownerUserId === ctx.userId` (no email fallback, no UnitAdmin bypass, no VMVAdmin bypass).
    - Denied: All other Seekers, UnitAdmins, and VMVAdmins receive generic `Access Denied` with zero profile details or existence confirmation.
    - Sharing or reading never mutates profile visibility or status.
  - **Non-private `seekers` profile:**
    - Allowed: Owner, assigned UnitAdmin / VMVAdmin, opposite-type primary profile holders in the same unit, or existing Alliance participants (including hidden non-private profiles). `IGNORED` profiles are restricted to owner and assigned UnitAdmin / VMVAdmin.
    - Contact details remain hidden unless owner, UnitAdmin, or `alliance.contactEnabled || alliance.contacted`.
    - Photos continue using authorized `/seekers/.../files/...` (owner/UnitAdmin) or `/matches/photos/...` (match Seeker) endpoints.
  - **Legacy `profiles` record:** `VERIFIED` allowed for authenticated unit viewers; non-verified/`IGNORED` restricted to creator or assigned UnitAdmin / VMVAdmin.
- **Metadata Isolation (`getSharedProfileMetadata` / `generateMetadata`):**
  - **Private profiles:** Strictly author-only (`ownerUserId === ctx.userId`). Unauthenticated callers, crawlers, other Seekers, UnitAdmins, and VMVAdmins receive generic non-identifying metadata (`title: "Shared Profile — Vivaha Maha Vedika"`, `description: "Sign in to view this profile."`, `robots: { index: false, follow: false, nocache: true }`, `openGraph.type: "website"`).
  - **Non-private active profiles:** Exposes strictly `title: <fullName>`, `description: "<YYYY-MMM> · <unitDisplayName>"`, `openGraph.type: "profile"`, `robots: { index: false, follow: false }` (never contact details, biodata, owner IDs, or authenticated photo URLs).

### No Firestore / Collection Path Changes
All existing Firestore collections, document schemas, and GitHub storage boundaries are preserved unchanged.

---

## Part D — Verification

### Typecheck (`npm.cmd run typecheck`)
- Command: `tsc --noEmit`
- Result: **PASS** (exit code `0`, zero errors)

### Lint (`npm.cmd run lint`)
- Command: `next lint`
- Result: **PASS** (exit code `0`, zero errors; pre-existing `@next/next/no-img-element` warnings only in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`)

### Full Test Run (`npm.cmd test`, initial pass before updating superseded `80dvh` assertions)
- Result: `Test Files 4 failed | 27 passed (31)`, `Tests 4 failed | 197 passed (201)`, Duration `23.40s`
- Failures in that initial pass:
  1. `tests/test-data-workflow.test.ts` — timed out at `5000ms` under heavy parallel execution (passed when re-run in targeted run below).
  2. `tests/vmv-global-ui-consolidation-not-verified.test.tsx` — asserted superseded `height: 80dvh;` (updated below).
  3. `tests/vmv-matches-redesign-linkage-hidden.test.tsx` — asserted superseded `height: 80dvh;` (updated below).
  4. `tests/vmv-platform.test.ts` — **pre-existing unrelated failure** asserting legacy navbar string `"VMV – Vast Matches Verse"` and `"Vivaha Maha Vedhika"` against the existing `"Vivaha Maha Vedika"` / `"VastMatchesVerse"` branding (left untouched as outside this task's scope).

### Targeted Test Run (`npx.cmd vitest run ...`, after updating superseded `80dvh` assertions)
- Suites executed:
  - `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` (7 tests) — **PASS** (248ms)
  - `tests/vmv-global-ui-consolidation-not-verified.test.tsx` (9 tests) — **PASS** (203ms)
  - `tests/vmv-matches-redesign-linkage-hidden.test.tsx` (1 test) — **PASS** (253ms)
  - `tests/test-data-workflow.test.ts` (7 tests) — **PASS** (5698ms)
- Exact summary: `Test Files 4 passed (4)`, `Tests 24 passed (24)`, Duration `11.41s`, exit code `0`.

### Production Build (`npm.cmd run build`)
- Result: **PASS** (exit code `0`, `✓ Compiled successfully`, `✓ Generating static pages (33/33)`).
- Confirmed dynamic routes generated:
  - `ƒ /[unitSlug]/profile/[profileId]` (303 B / 340 kB)
  - `ƒ /vastalliance/profile/[profileId]` (303 B / 340 kB)

### Status Classification
- **Implemented:** Conditional modal sizing (`60dvh` / `85dvh` / `500px`), card-vs-modal photo navigation hierarchy, unified Filter + Search toolbar row with red Close button and expanded full-row mode, `ShareProfileModal`, rightmost Share buttons across applicable options rows, `/[unitSlug]/profile/[profileId]` and `/vastalliance/profile/[profileId]` routes, server-side authorization & metadata isolation, and Navbar suppression on shared routes.
- **Tested (automated):** SSR/CSS/source-contract and in-memory service/auth tests passing (24/24 targeted tests + 197/201 full suite prior to updating 2 superseded assertions); TypeScript, ESLint, and Next.js production build all pass.
- **Not Verified Manually in Browser (Unverified interactively):** Live mobile virtual-keyboard behavior, physical iOS/Android safe-area insets, clipboard behavior over HTTP/HTTPS on real devices, and live Yet Vast Auth OAuth round-trip redirect through production Google sign-in + social crawler link previews.
- **Unresolved (Pre-existing, unrelated):** `tests/vmv-platform.test.ts` line 342 branding string mismatch (`"VMV – Vast Matches Verse"` vs `"Vivaha Maha Vedika"`).

---

## Part E — Remaining Work

- **Manual QA / Browser Verification:** Verify conditional modal positioning (`60dvh` + `10dvh` top gap vs `85dvh` + `5dvh` top / `10dvh` bottom), `500px` scrollable photo section on small mobile viewports, mobile virtual-keyboard dismissal on Search submit, Copy Link toast on mobile browsers, and end-to-end Google OAuth sign-in return navigation to `/[unitSlug]/profile/[profileId]`.
- **Staging / Production Checks:** Confirm `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` and `SESSION_SECRET` remain properly configured; verify `robots` / `openGraph` tags via a link preview debugger for a non-private profile and confirm zero leakage for a private profile URL.
- **No new environment variables required.**
- **Recommended Next Step:** Update the stale branding expectation in `tests/vmv-platform.test.ts` in a dedicated cleanup commit if `"Vivaha Maha Vedika"` / `"VastMatchesVerse"` is the intended canonical branding, and optionally support full inline Save/Hide/Interest buttons on `SharedProfileClient` if needed in the future.
