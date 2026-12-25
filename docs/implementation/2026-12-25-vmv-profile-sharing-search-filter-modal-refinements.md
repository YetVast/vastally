# VMV — Profile Sharing, Search/Filter UI and Profile View Refinements

**Date:** 2026-12-25  
**Repository:** `YetVastSolutions/vastally` (VMV — Vivaha Maha Vedika / VastMatchesVerse)  
**Status:** Implemented, Typechecked, Linted, Tested (25/25 targeted tests passing), Built

---

## Part A — Original Implementation Prompt

```markdown
# VMV — PROFILE SHARING, SEARCH/FILTER UI AND PROFILE VIEW REFINEMENTS

Implement the following changes in the existing Vivaha Maha Vedika (VMV) application.

Preserve existing authentication, authorization, Firestore architecture, profile visibility rules and functionality. Reuse existing components wherever possible.

## 1. Redesign shared profile links

The current WhatsApp sharing experience is incorrect. The shared link currently displays generic Yet Vast Auth branding and metadata.

I want a clean, profile-specific sharing experience.

Requirements:

- Shared profile links must identify the actual profile, not Yet Vast Auth.
- The shared message should contain:
  - Full profile name.
  - Date and month of birth.
  - Bride/Groom.
  - Unit name.
  - Direct profile URL.
- Use Vivaha Maha Vedika branding, not Yet Vast Auth branding.
- The link must open the specific profile directly in its profile-view interface.
- Do not redirect authenticated users to the unit homepage unnecessarily.
- Unauthenticated users must be redirected to the appropriate unit login page and returned to the shared profile after successful authentication.

**Important:** Do not simply change Open Graph metadata and consider sharing complete. Implement and verify the actual WhatsApp sharing experience.

The share action must:
1. Open the application's Share Profile popup.
2. Generate the correct profile-sharing message and URL.
3. Copy the generated share message/link to the device clipboard.
4. Invoke the device's native sharing interface using Web Share API where supported.
5. Allow users to select WhatsApp, Telegram, SMS or other installed sharing applications.
6. Provide a clipboard-copy fallback when native sharing is unavailable.

The Share Profile popup must clearly show the profile information and generated share link with a Copy option.

Do not automatically open WhatsApp. Let the device's native share sheet handle application selection.

Preserve private-profile security. Private profiles must only be accessible to their author, including through shared links. Never expose private biodata or photos through public metadata or image endpoints.

## 2. Search button positioning

Across all tabs, including Open, Received, Sent, Contacted, Saved and Hidden:

- The Search button must always be horizontally centered within its respective row.
- Maintain consistent alignment across desktop and mobile layouts.
- When search expands, the search input must occupy the available row width.
- Keep the close button at the left and search action at the right.
- Preserve existing search functionality and keyboard-dismissal behaviour.

## 3. Filter popup changes

- Remove every externally displayed "Show All" option from the filter row.
- Keep Show All exclusively inside the filter popup.
- Rename "Reset" or "Reset to Default" to "Show All".
- Clicking Show All must clear all active filters and restore the unfiltered profile list.
- Automatically close the filter popup after applying a filter or selecting Show All.
- Preserve the existing Born After My DOB / Born Before My DOB functionality.

## 4. Shared profile — Private Notes footer

Every accessible shared profile view must include a private-notes input footer fixed to the bottom of the profile-view popup.

Requirements:

- Show the text input: "Add a private note (only visible to you)..."
- Show a Send button.
- Keep the footer fixed while the profile details above it scroll.
- Notes must remain private to the authenticated user who created them.
- Never expose one user's notes to another user.

When a user enters a note and clicks Send:

1. Save the note against the profile and authenticated user's identity.
2. Automatically add the profile to that user's Saved Profiles if it is not already saved.
3. Preserve existing saved-profile records and avoid duplicate entries.
4. Refresh the saved state immediately.
5. Show a success message using the existing application notification modal.
6. Keep the user on the same profile view.

The profile owner must not automatically gain access to notes written by other users.

For unauthenticated visitors, require authentication before saving notes.

## 5. Profile-view popup — fixed dimensions

The profile-view modal must maintain consistent dimensions regardless of whether photos are available.

Requirements:

- Use one fixed, responsive modal layout for profiles with and without photos.
- Maintain the same overall modal dimensions in both cases.
- Do not allow the modal height to collapse when a profile has no photos.
- Keep the title row fixed at the top.
- Keep the private-notes input footer fixed at the bottom.
- Only the content between the header and footer should scroll.

### Photo area

When photos are available:
- Display the photo carousel normally.
- Preserve full-size photo viewing and navigation arrows.

When photos are unavailable:
- Display the image icon and "No photos added yet." message.
- Vertically and horizontally center the message.
- The empty photo section must occupy only approximately 10% of the overall popup height.
- Allocate the remaining available content space to profile details.

### Default expansion without photos

When a profile has no photos:
- Automatically expand All Details when opening the profile.
- Display Candidate Details first.
- Display Employment Details second.
- Display Family Details third.
- Display Education Details and remaining sections afterwards.

When photos exist, preserve the existing default expansion behaviour.

Ensure the modal remains usable on small mobile screens without horizontal overflow.

## 6. Verification and regression testing

Test all changes on desktop and mobile.

Specifically verify:

1. Shared WhatsApp messages identify the actual profile.
2. Native device sharing opens correctly.
3. Clipboard contains the intended sharing content.
4. Private profile links remain author-only.
5. Search button stays centered across every tab.
6. Show All exists only inside the filter popup.
7. Applying filters and Show All closes the popup.
8. Sending a private note automatically saves the profile.
9. Private notes remain isolated between users.
10. Profile popup dimensions remain consistent with and without photos.
11. Empty photo areas occupy only 10% of the popup.
12. All Details expands automatically when photos are absent.
13. Modal header and notes footer remain fixed while the content scrolls.

Run TypeScript typecheck, ESLint and relevant automated tests.

Do not introduce browser alerts or browser-native confirmation dialogs. Use the existing application modal and notification components.

Do not modify unrelated routes, authentication flows, Firestore collections or authorization policies.

Update the relevant VMV implementation documentation after completing the changes.
```

### Clarifications / Supplementary Requirements
None beyond the original prompt. Note that requirement 5 (single fixed `85dvh` modal dimensions regardless of photo availability) intentionally supersedes the conditional `60dvh` / `85dvh` dimensions from the earlier task (`2026-12-25-vmv-profile-modal-photo-nav-search-share.md`), while preserving the card-vs-modal photo navigation hierarchy and dedicated `/[unitSlug]/profile/[profileId]` routes.

---

## Part B — Initial Repository Findings

- **Root Cause of Generic Yet Vast Auth WhatsApp Previews:**
  - `renderSharedProfilePage()` in `lib/vmv/unit-pages.tsx` previously called Next.js `redirect("/api/auth/signin?returnTo=...")` immediately when `!ctx`. Social link-preview crawlers (WhatsApp, Telegram, SMS) are unauthenticated, so they followed the HTTP 307 straight to `auth.yetvast.com` and scraped Yet Vast Auth's branding/title instead of `/[unitSlug]/profile/[profileId]`'s `generateMetadata` Open Graph tags.
  - `lib/seeker/share.ts` and `components/seeker/ShareProfileModal.tsx` only copied the raw URL and did not generate a Vivaha Maha Vedika share message containing Bride/Groom, or invoke the Web Share API.
- **Search Positioning & External `"Show All"`:**
  - `MatchesClient.tsx` and `AdminDashboard.tsx` previously right-aligned `TabSearchBar` (`margin-left: auto`) inside a flex toolbar instead of horizontally centering it.
  - `MatchesClient.tsx` previously displayed `<span data-testid="active-filter-summary">Show All</span>` externally in the filter row when no filters were active, and both `MatchesClient.tsx` and `AdminDashboard.tsx` labeled the popup reset button `"Reset"` instead of `"Show All"`.
- **Shared Profile Private Notes Gap:**
  - `SharedProfileClient.tsx` only mounted `notesFooter` when `alliance` was non-null (`showNotesSection={Boolean(alliance)}`), so viewers opening a shared profile without an existing Alliance record had no notes footer.
  - `allianceService.addPrivateComment()` did not auto-save the profile when a private note was added, and no endpoint existed to post a private note directly by `profileId` when no Alliance existed yet.
  - `services/shared-profile.service.ts` only checked `UNLINKED_TARGET_STATE` inside `if (own.primaryProfileId)` and did not load viewer-private notes for owners, UnitAdmins, or legacy `profiles` records.
- **Modal Dimensions & Empty Photo Expansion:**
  - `ProfileViewModal.module.css` used conditional `60dvh` (no photos) vs `85dvh` (with photos) heights.
  - `SeekerProfileView.module.css` used `min-height: 140px` for `.photosRowModalEmpty` (roughly 20%+ of modal height).
  - `SeekerProfileView.tsx` always initialized `moreDetailsOpen` to `false`, even when a profile had no photos.

---

## Part C — Implementation Report

### Files Created
- [components/seeker/SharedProfileAuthRedirect.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SharedProfileAuthRedirect.tsx) — Crawler-safe Vivaha Maha Vedika auth redirect shell rendered for unauthenticated shared-profile requests so social crawlers read route Open Graph tags instead of following a 307 to Yet Vast Auth, while real browsers immediately call `window.location.replace(signInHref)` preserving the exact shared profile URL as `returnTo`.
- [app/api/units/[unitSlug]/profiles/[profileId]/notes/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/%5BunitSlug%5D/profiles/%5BprofileId%5D/notes/route.ts) — Unit-scoped `POST` endpoint delegating to `handleSharedProfileNotePost`.
- [app/api/profiles/[profileId]/notes/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/profiles/%5BprofileId%5D/notes/route.ts) — Legacy default unit `POST` endpoint delegating to `handleSharedProfileNotePost`.

### Files Modified
- [lib/seeker/share.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/share.ts) — Added `candidateIdentity` (`Bride`/`Groom`) to `ProfileShareMetadata`; added `buildProfileShareText`, `buildProfileShareMessage`, `copyShareTextToClipboard` (Clipboard API + textarea fallback), and `invokeNativeProfileShare` (Web Share API with `title`, `text` without duplicate URL, and `url` so WhatsApp/Telegram/SMS receive a clean preview and message without Yet Vast Auth branding).
- [components/seeker/ShareProfileModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.tsx) and [components/seeker/ShareProfileModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.module.css) — Displays Profile Name, Profile Type (`Bride`/`Groom`), DOB (`YYYY-MMM`), Unit Name, generated Vivaha Maha Vedika share message preview, Shareable Profile URL, `Close`, `Copy Link` (copies full share message + URL with `NotificationToast` confirmation), and native `Share` button (when Web Share API is available, with clipboard fallback).
- [components/seeker/SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx) and [components/seeker/SeekerProfileView.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.module.css):
  - `handleOpenShare` opens `ShareProfileModal`, generates the Vivaha Maha Vedika message + URL, starts clipboard copy immediately without blocking user activation, invokes `navigator.share(...)` synchronously when supported, and falls back to a clipboard toast notification when native sharing is unavailable/failed (silent on `AbortError` cancel; never auto-opens WhatsApp).
  - `.photosRowModalEmpty` set to `height: 8.5dvh; min-height: 56px; max-height: 92px;` (~10% of the fixed `85dvh` popup height) with horizontally and vertically centered Image icon + `"No photos added yet."` row.
  - `moreDetailsOpen` initializes and resets to `isModal && !hasPhotos` so `All Details` expands automatically (Candidate → Employment → Family → Education) when a modal profile has no photos, while staying collapsed when photos exist.
- [components/seeker/ProfileViewModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.module.css) — Single fixed responsive `85dvh` modal layout (`width: min(100%, 780px)`, `5dvh` top / `10dvh` bottom safe-area-aware padding) for both photo and no-photo profiles (preventing height collapse).
- [components/seeker/MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) & [components/seeker/MatchesClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.module.css):
  - Horizontally centered Search button via 3-column desktop grid (`minmax(0, 1fr) auto minmax(0, 1fr)`) and full-width centered row on mobile (`<= 767px`); expanded search hides Filter and other row controls and spans 100% width.
  - Removed external `"Show All"` display from the filter row (`activeFilterSummary` only renders when an active filter summary exists).
  - Renamed filter popup `"Reset"` button to `"Show All"`, automatically closing the popover on both `Apply Filter` and `Show All` while preserving `Born After My DOB` / `Born Before My DOB`.
  - Wired `AllianceNoteComposer` in `MatchesClient`'s modal footer with `targetProfileId` + `onAllianceUpdated` so note submission auto-saves and refreshes immediately.
- [components/admin/AdminDashboard.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/AdminDashboard.tsx) & [components/admin/AdminDashboard.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/AdminDashboard.module.css) — Centered Search button (3-column desktop grid / centered mobile row) and renamed filter popup `"Reset"` button to `"Show All"` (`admin-filter-show-all-btn`).
- [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts):
  - Updated `addPrivateComment()` to atomically auto-save the profile (`myState.saved = true` + single `PROFILE_SAVED` private entry when transitioning `false -> true`, preserving existing `savedAt` and avoiding duplicates) and return `alliance` + `autoSaved`.
  - Added `addPrivateNoteForProfile()` enforcing strict authorization (private profiles strictly `ownerUserId === ctx.userId`; non-private profiles owner / assigned UnitAdmin / VMVAdmin / opposite-type primary / existing alliance participant; `IGNORED` restricted to owner/UnitAdmin; legacy profiles `VERIFIED` / owner / UnitAdmin), saving notes privately via `PRIVATE_PROFILE`, pair alliance (preserving orientation/interest/contact and opposite participant isolation), or viewer-private `UNLINKED_TARGET_STATE`, and atomically auto-saving the profile for the caller only.
- [lib/api/seeker-experience-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/seeker-experience-handlers.ts) — Added `handleSharedProfileNotePost` enforcing `resolveUnitSeekerApi`, CSRF validation (`"seeker-alliance-comment"`), and spoofed identity field rejection.
- [components/seeker/AllianceActivityPanel.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AllianceActivityPanel.tsx) — Extended `AllianceNoteComposer` with optional `targetProfileId` and `onAllianceUpdated` props; posts to `/profiles/[profileId]/notes` when `allianceId` is absent; shows `"Private note saved and profile added to your Saved Profiles."` toast when `autoSaved` is true.
- [components/seeker/SharedProfileClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SharedProfileClient.tsx) — Always renders `showNotesSection={true}` and the fixed bottom `AllianceNoteComposer` footer on every accessible shared profile view, updating `alliance` state immediately upon save without leaving the page.
- [services/shared-profile.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/shared-profile.service.ts) — Added `candidateIdentity`, `birthYearMonth`, and `unitName` to non-private metadata (strictly keeping private profiles generic with zero leakage); loaded viewer-private `UNLINKED_TARGET_STATE` records even when `!own.primaryProfileId`, for owners, UnitAdmins, and legacy `profiles` so private notes persist across reloads.
- [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx), [app/[unitSlug]/profile/[profileId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/%5BunitSlug%5D/profile/%5BprofileId%5D/page.tsx), and [app/vastalliance/profile/[profileId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vastalliance/profile/%5BprofileId%5D/page.tsx) — Updated `buildSharedProfilePageMetadata` with Vivaha Maha Vedika `openGraph` (`siteName: "Vivaha Maha Vedika"`) and `twitter` summary cards (zero Yet Vast Auth branding, strict private isolation), and replaced the unauthenticated 307 server redirect with `SharedProfileAuthRedirect` (forwarding optional `auth_error` query param to prevent redirect loops).
- [tests/vmv-global-ui-consolidation-not-verified.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-global-ui-consolidation-not-verified.test.tsx), [tests/vmv-matches-redesign-linkage-hidden.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-redesign-linkage-hidden.test.tsx), and [tests/vmv-profile-modal-photo-nav-search-share.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-profile-modal-photo-nav-search-share.test.tsx) — Updated assertions for fixed `85dvh` sizing, `8.5dvh` empty photo area, auto-expanded `All Details`, centered Search, `Show All` inside filter popup, Vivaha Maha Vedika WhatsApp share message + Web Share API invocation, crawler-safe unauthenticated shell, private metadata isolation, and shared-profile Private Notes auto-save + multi-user isolation.

### Files Removed
None.

### Data Model / Firestore / Auth Policy Impact
- No Firestore collection path changes, schema changes, or auth policy weakenings.
- Private profiles remain strictly author-only (`ownerUserId === ctx.userId`) across viewing, metadata generation, photo endpoints, and private notes endpoints.
- Profile notes written by one user are stored with `visibility: "PRIVATE"` and strictly filtered by `authorId === viewerUserId`; profile owners never gain access to notes written by other users.

---

## Part D — Verification

### TypeScript Typecheck (`npm.cmd run typecheck`)
- Result: **PASS** (exit code `0`, zero errors) — note: an initial run caught `SessionValidityInfo` missing `issuedAt`/`expiresAt` in the test helper `makeCtx` inside `tests/vmv-profile-modal-photo-nav-search-share.test.tsx`, which was fixed and re-verified cleanly.

### ESLint (`npm.cmd run lint`)
- Result: **PASS** (exit code `0`, zero errors; pre-existing `@next/next/no-img-element` warnings only in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`).

### Automated Tests (`npx.cmd vitest run`)
- Targeted 5-suite run (before fixing the `PRIVATE_COMMENT` filter assertion in the new test): `tests/vmv-global-ui-consolidation-not-verified.test.tsx` (9/9, 269ms), `tests/vmv-matches-redesign-linkage-hidden.test.tsx` (1/1, 269ms), `tests/vmv-seeker-experience-redesign.test.tsx` (5/5, 311ms), and `tests/vmv-matches-private-profiles-unitadmin.test.tsx` (3/3, 384ms) passed immediately; the new test asserted `noteGroom2.comments` excluded the auto-generated `PROFILE_SAVED` audit entry.
- Updated assertion in `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` to check both `eventType === "PRIVATE_COMMENT"` and `eventType === "PROFILE_SAVED"` and re-ran:
  - `Test Files 1 passed (1)`
  - `Tests 7 passed (7)`
  - `Duration 5.30s` (tests `179ms`), exit code `0`.
- Combined across the 5 affected suites: **25 / 25 tests passing**.

### Production Build (`npm.cmd run build`)
- Result: **PASS** (exit code `0`, `✓ Compiled successfully`, `✓ Generating static pages (33/33)`).
- Confirmed dynamic routes generated:
  - `ƒ /[unitSlug]/profile/[profileId]` (308 B / 342 kB)
  - `ƒ /vastalliance/profile/[profileId]` (308 B / 342 kB)
  - `ƒ /api/units/[unitSlug]/profiles/[profileId]/notes` (387 B / 106 kB)
  - `ƒ /api/profiles/[profileId]/notes` (387 B / 106 kB)

### Status Classification
- **Implemented:** All items 1–5 across sharing, Search centering, Filter popup `"Show All"`, fixed `85dvh` modal dimensions with `8.5dvh` (~10%) empty photo area and auto-expanded `All Details`, and shared-profile fixed Private Notes footer with atomic auto-save.
- **Tested (automated):** Typecheck, ESLint, 25/25 targeted Vitest tests, and Next.js production build all pass.
- **Unverified interactively on real devices:** Live WhatsApp/Telegram/SMS native share sheet UX on Android/iOS, live crawler link-preview rendering on deployed HTTPS origin, clipboard behavior across mobile browsers, and interactive desktop/mobile scroll & virtual-keyboard layout testing.
- **Known pre-existing test issue (outside scope, untouched):** `tests/vmv-platform.test.ts:342` (recorded in the earlier task doc) expects legacy navbar string `"VMV – Vast Matches Verse"`.

---

## Part E — Remaining Work

- **Live Device & Crawler Verification:** Deploy to staging/HTTPS and paste a non-private `/[unitSlug]/profile/[profileId]` link into WhatsApp/Telegram to verify the live Vivaha Maha Vedika preview card (and verify a private profile link shows only generic Vivaha Maha Vedika metadata with zero personal leakage). Test the native share sheet (`navigator.share`) and clipboard fallback on real Android/iOS devices.
- **Manual UI Check:** Confirm desktop/mobile centered Search alignment across all 6 tabs + UnitAdmin, confirm `Show All` appears exclusively inside the filter popup, confirm `85dvh` fixed modal + `8.5dvh` empty photo area + auto-expanded `All Details`, and confirm sending a note from a shared profile immediately saves the profile into `Saved Profiles` while keeping notes isolated per user.
- **Note on DOB display in external share message:** External match DTOs intentionally omit the exact day/time of birth for privacy, so `buildProfileShareMetadata` shares `YYYY-MMM` (year and month). If exact day/month is ever required for external shares, it must be explicitly approved as a privacy policy change.
