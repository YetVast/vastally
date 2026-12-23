# VMV — Seeker Matches, Private Profiles and UnitAdmin Dashboard Redesign

**Date:** 2026-12-23  
**Repository:** `vastally` (Branch: `goodmain`, Base Commit: `95c1891`)  
**Status:** Locally Implemented & Locally Tested (Live Production Verification Pending)

---

## Part A — Original Implementation Prompt

> **Note:** The prompt references "supplied screenshots"; no image attachments were included in the request payload, so UI alignment followed the existing VMV CSS Modules design tokens and the explicit layout requirements below.

# VMV — Seeker Matches, Private Profiles and UnitAdmin Dashboard Redesign

Implement the following changes across VMV. Inspect the existing codebase, Firestore stores, Seeker registration architecture, Alliance persistence, authorization services and UI before making changes.

Use the supplied screenshots as references for the existing UI.

Do not create duplicate functionality or unnecessarily change existing database structures.

# PART 1 — SEEKER NAVBAR REDESIGN

## 1. Remove My Profile from the main navbar

Currently, the navbar displays:
- My Profile
- Matches

Remove the standalone My Profile navbar option.

Move the following options into the account dropdown on the right side of the navbar:

1. My Profile
2. Add Profile
3. Account Settings

These must navigate to the existing corresponding pages and reuse existing functionality.

## 2. Add permanent Matches navigation options

Keep Matches as a primary navbar option.

Add two additional permanently visible navigation options beside Matches:

- Contacted — use an appropriate contact/phone icon.
- Saved — use an appropriate bookmark/heart icon.

Expected desktop navbar:

`Matches | Contacted | Saved`

Use consistent spacing, alignment, typography and icons.

Responsive behavior:
- Desktop: display icons and labels.
- Tablet: reduce spacing where necessary.
- Mobile: use a compact dropdown or accessible navigation layout.

Do not hide these options inside the Matches dropdown on desktop.

# PART 2 — MATCHES PAGE UI

## 3. Remove unnecessary Matches header component

On the Matches page, completely remove the top component containing:

- Matches heading.
- Explore candidate-profile matches description.
- Current candidate profile badge on the right.

This component occupies unnecessary vertical space.

Keep the actual Matches functionality and current profile matching context.

## 4. Remove unnecessary My Profile component

On the My Profile page, completely remove the introductory component containing:

- My Profile heading.
- Manage all Bride and Groom profiles description.
- Open Matches button.
- Add Profile button.

These options are already accessible through the navbar.

Do not remove the actual profile list, profile cards, primary-profile information or profile editing functionality.

## 5. Reorganize Matches tabs

Rename and reorder the Matches sections.

New sequence:

1. Open Profiles
2. Received Interests
3. Sent Interest
4. Contacted
5. Saved Profiles

Changes:
- Rename Open Matches to Open Profiles.
- Rename Saved Matches to Saved Profiles.
- Use consistent pluralization and labels.
- Preserve existing section counts.
- Ensure every section continues to load its correct underlying records.

The Contacted and Saved Profiles sections must also be accessible through their permanent navbar shortcuts.

All navigation options must point to the same underlying sections rather than creating duplicate pages or state.

## 6. Move filters into a dropdown

Currently, the Birth Year / Month Filter occupies a large permanent section.

Redesign it.

Requirements:

- Add a Filter button on the left side of the Open Profiles listing toolbar.
- Clicking Filter opens a dropdown containing the existing filter controls.
- Keep existing filter functionality:
  - Cutoff mode.
  - Custom range mode.
  - From year/month.
  - To year/month.
  - Apply Filter.
  - Reset to Default.

### Apply behavior

When Apply Filter is clicked:

1. Validate the selected filter.
2. Apply the filter to the displayed profiles.
3. Close the filter dropdown.
4. Change the Filter button to an active green appearance.
5. Indicate visually that a custom filter is active.

When Reset to Default is clicked:

1. Restore the default birth year/month filter derived from the primary profile.
2. Remove the active green state if the default is restored.
3. Close the dropdown after successful reset.

The dropdown must not close when the user is still editing filter values.

Preserve the existing birth-month comparison logic and backend filtering.

Apply filters consistently across all five Matches sections.

# PART 3 — PRIVATE PROFILE FUNCTIONALITY

## 7. Add Private Profile button

Inside Saved Profiles, add a button:

**+ Add Private Profile**

Any authenticated Seeker must be able to create any number of private profiles.

These profiles are manually entered by the user and are not public matching profiles.

The existing profile creation workflow should be reused wherever possible.

### Private profile creation

Allow the user to enter:

- Candidate name.
- Profile Type: Bride/Groom.
- Date of Birth.
- Time of Birth, where available.
- Additional biodata details.
- Photos and supported biodata documents.

Use the existing biodata editor and file-upload functionality.

Do not create a separate editor with a different data structure.

## 8. Private profile persistence

When a private profile is created:

1. Create its record in the existing Seeker profiles collection (`seekers`).
2. Associate it with the authenticated author's verified Yet Vast Auth `yvUserId`.
3. Generate a unique profile ID using the existing ID-generation conventions.
4. Mark its source/type as `PRIVATE_PROFILE_BY_USER`.
5. Set its visibility/status to private.
6. Create the corresponding private-profile entry or relationship in the existing Alliance persistence architecture.

Inspect the existing Alliance data model before implementing this.

Do not create a fake sender/receiver relationship between unrelated accounts just to accommodate private profiles.

Private profiles must be represented as private user-owned records in the appropriate Alliance structure without breaking the existing candidate-pair relationship model.

### Ownership and visibility

Only the authenticated author can:

- See their private profiles.
- Edit their private profiles.
- Delete their private profiles.
- View their photos and biodata.
- Add comments.
- View their comments.

Other Seekers must never see these profiles in Open Profiles, Received Interests, Sent Interest, Contacted or other users' Saved Profiles.

**Even VMV UnitAdmins must not be able to see private profiles through their dashboard or normal profile-management interfaces.**

Do not rely on hiding records in the UI. Enforce private-profile isolation in server-side queries, APIs and authorization.

## 9. Private profile comments

Allow the author to add any number of comments to their private profiles.

Requirements:

- Multiple comments per profile.
- Persist comments in the existing appropriate private activity/comment structure.
- Only the author can read, create, edit or delete their private comments.
- Comments must remain associated with the correct private profile.
- Preserve comments when the profile is edited.

Do not expose these comments as shared Alliance events.

# PART 4 — UNITADMIN DASHBOARD REDESIGN

This is an explicit addition to the implementation scope.

Redesign the existing UnitAdmin Dashboard to make profile management simpler and consistent with the Seeker Matches experience.

## 10. Remove existing dashboard tabs and labels

Remove the separate dashboard tabs:

- Candidate Profiles
- Seeker Profiles
- Document Submissions (including pending count)
- Seeker Biodata (including pending count)
- Registered Seekers

Replace them with one unified **Seekers / Profiles table**.

Inspect the existing data relationships before combining the views.

The unified table must show the appropriate profile records without duplicating the same profile because it appears in multiple existing collections.

Do not delete existing Firestore collections or their records.

Remove these dashboard metrics:

- Added by UnitAdmin.
- Seekers count.

Do not remove the other meaningful profile-status counts.

## 11. Redesign the dashboard counts

Retain these counts:

- Total Profiles.
- Pending Review.
- Verified.
- Ignored.

Display them as clickable filter cards/buttons.

Expected behavior:

| Count | Table behavior |
|---|---|
| Total Profiles | Show all profiles |
| Pending Review | Show only pending profiles |
| Verified | Show only verified profiles |
| Ignored | Show only ignored profiles |

Default selection: **Total Profiles**.

When a count is clicked:

1. Visually highlight the selected count.
2. Filter the unified table accordingly.
3. Update the displayed result count.
4. Preserve pagination and search functionality.
5. Allow switching between counts without reloading the entire page unnecessarily.

Use the same visual language as the Seeker Matches dashboard.

## 12. Unified Seekers table

Redesign the table with these columns:

| Column | Content |
|---|---|
| Profile Name | Bride/Groom full name |
| Profile Type | Bride/Groom |
| Date of Birth | Birth date/time in the existing display format |
| Owner | Seeker account owner or assigned email |
| Created By | Seeker or UnitAdmin |
| Status | Current review status |

Remove the Seeker ID column completely.

Change the existing Actions column to Status.

Remove unnecessary descriptions and redundant labels.

The table should be clean, compact and responsive.

### Row interaction

The entire row must be clickable.

Clicking anywhere on the row must open the shared Profile View modal.

Avoid triggering the modal twice when clicking interactive elements inside a row.

## 13. Shared Profile View modal

Implement one reusable Profile View component.

Use the same component across:

- UnitAdmin Dashboard.
- Seeker My Profile.
- Matches sections.

Its content must remain consistent, with contextual actions depending on the current user and page.

### Modal layout

**Row 1 — Profile Identity**

Display:

- Full profile name.
- Date and month of birth.

**Row 2 — Photos**

- Display available profile photos.
- Use a horizontal scrolling strip.
- Maintain aspect ratios.
- No automatic scrolling.

**Row 3 — More Details**

- Collapsed by default.
- Expandable.
- Display additional biodata fields.

**Row 4 — Options**

Display contextual options:

1. Edit Profile.
2. Mark as Verified.
3. Mark as Ignored.
4. Mark as Pending.
5. Close View.

### Status behavior

- Pending is the default status for newly created profiles.
- Verified changes the profile status to verified.
- Ignored changes the profile status to ignored.
- Mark as Pending restores the pending status.

Use a dropdown for the status-selection options rather than displaying three separate status buttons.

The current status must be clearly visible.

Persist status changes through the existing authorized backend service.

Do not create separate profile-view implementations for different dashboard tabs.

### Edit Profile

Edit Profile must navigate to the existing biodata editor.

After saving, the dashboard should display the updated information without requiring a full manual reload.

### Modal consistency

Use the same profile information layout for all users.

Only the available actions should differ according to authorization.

UnitAdmins must not see private profiles.

# PART 5 — DATA, SECURITY AND ARCHITECTURE

## 14. Preserve existing architecture

Before implementation, inspect:

- Seeker collection and schema.
- Candidate profile persistence.
- Alliance persistence and relationship model.
- Profile ownership and primary-profile logic.
- Yet Vast Auth identity resolution.
- UnitAdmin authorization.
- Existing profile status transitions.
- GitHub central repository storage.
- Existing indexes and queries.

Important distinctions:

- `yvUserId` identifies the authenticated account.
- `seekerId` identifies the VMV Seeker registration.
- `profileId` identifies an individual Bride/Groom profile.
- Alliance records represent relationships/interactions between candidate profiles.

Do not confuse these identifiers.

## 15. Security requirements

- Yet Vast Auth remains the sole authentication provider.
- Use verified server-side `yvUserId`.
- Never trust browser-submitted ownership IDs.
- Enforce private-profile ownership on every read/write.
- Prevent UnitAdmins from retrieving private profiles.
- Prevent private profiles from appearing in public matching queries.
- Prevent private comments from leaking through Alliance responses.
- Validate profile status transitions server-side.
- Preserve unit isolation.
- Preserve existing GitHub file ownership and upload permissions.
- Never expose GitHub PAT credentials.

## 16. Firestore and persistence requirements

- Reuse existing Firestore collections and adapters wherever possible.
- Do not modify `vmv_units` architecture.
- Do not introduce Firebase Authentication.
- Do not change Yet Vast Auth session or OAuth contracts.
- Do not create duplicate profile records.
- Add only genuinely required composite indexes.
- Preserve all existing indexes.
- If schema changes are necessary, document migration and backward compatibility.

## 17. UI standards

Use the supplied screenshots as visual references.

The redesigned Matches and UnitAdmin Dashboard should have a consistent visual language.

Requirements:

- Clean horizontal layouts.
- Consistent spacing.
- Compact count cards.
- Clear selected states.
- Consistent purple primary actions.
- Green active-filter state.
- Responsive profile rows and modals.
- Appropriate icons.
- No excessive vertical whitespace.
- No redundant introductory cards.
- No duplicated navigation.
- CSS Modules only.
- Existing VMV design tokens.
- No Tailwind CSS.

# PART 6 — TESTING

## 18. Required tests

### Seeker navigation
- My Profile removed from standalone navbar.
- Account dropdown contains My Profile, Add Profile and Account Settings.
- Contacted and Saved are permanently visible beside Matches on desktop.
- All navigation routes work.

### Matches
- Header component removed.
- Correct tab sequence.
- Filter dropdown opens and closes correctly.
- Apply Filter activates green button state.
- Reset restores the primary-profile default.
- Contacted and Saved shortcuts open the correct sections.

### Private profiles
- One user can create multiple private profiles.
- Records are persisted correctly.
- Private profiles are visible only to their authors.
- Other Seekers cannot retrieve them through APIs.
- UnitAdmins cannot retrieve them.
- Private profiles never appear in Open Profiles.
- Private comments remain private.
- Existing public profiles and Alliance relationships remain unaffected.

### UnitAdmin Dashboard
- One unified table displays the correct records.
- Duplicate profiles are not displayed.
- Private profiles are excluded.
- Seeker ID column is removed.
- Counts filter the table correctly.
- Total Profiles is the default selection.
- Entire row opens the Profile View modal.
- Status changes persist correctly.
- Edit Profile works.
- Updated profiles appear immediately.

### Regression
- Seeker login.
- UnitAdmin login.
- Profile creation.
- Profile editing.
- Profile upload and preview.
- GitHub storage.
- Primary-profile selection.
- Matches.
- Interest lifecycle.
- Saved and Contacted functionality.
- Existing Firestore queries and indexes.

Run typecheck, lint, tests and production build.

# PART 7 — IMPLEMENTATION REPORT

At completion, provide:

1. Files created, modified and deleted.
2. Seeker navbar changes.
3. Matches UI changes.
4. Private-profile data model and persistence.
5. Private-profile authorization implementation.
6. Alliance integration.
7. UnitAdmin dashboard redesign.
8. Shared Profile View implementation.
9. Firestore indexes added or modified.
10. Tests executed and exact results.
11. Build results.
12. Migration requirements.
13. Deployment requirements.
14. Known limitations.

Clearly distinguish locally implemented, locally tested and production-verified functionality.

---

# NON-NEGOTIABLE CONSTRAINTS

1. Do not disturb Yet Vast Auth.
2. Do not disturb `vmv_units` or its control-plane implementation.
3. Do not introduce a second profile creation or editing architecture.
4. Do not allow UnitAdmins to access private profiles.
5. Do not expose one user's private comments or saved state to another user.
6. Do not break existing Alliance relationships.
7. Do not delete existing Firestore data or collections.
8. Do not implement chat or messaging.
9. Preserve all existing public Seeker and Candidate profile functionality.
10. Inspect before modifying; test before claiming completion.
</USER_REQUEST>
<ADDITIONAL_METADATA>
The current local time is: 2026-12-23T22:34:16+05:30.
</ADDITIONAL_METADATA>

### Supplementary Scope & Acceptance Criteria
- Preserve Yet Vast Auth (OAuth, session cookies, JWKS verification, account switching), `vmv_units`, existing Firestore collections, and existing composite indexes without adding dependencies or Tailwind CSS.
- Ensure private profiles (`PRIVATE_PROFILE_BY_USER`) are strictly isolated from other Seekers, UnitAdmins, and VMVAdmins (server-side `404`), never collide with public `seeker_name_index`, and never invent fake Alliance counterparties.
- Keep direct chat/messaging excluded from scope.

---

## Part B — Initial Repository Findings

Prior to Turn 2 modifications (at commit `95c1891`, after completing Turn 1 Seeker Experience Redesign):
- **Seeker Navbar (`components/layout/Navbar.tsx`):** Displayed two primary sections (`My Profile` dropdown + `Matches` dropdown), rather than permanent `Matches | Contacted | Saved` shortcuts with `My Profile`, `Add Profile`, and `Account Settings` inside the right-side Account dropdown.
- **Matches & My Profile Pages (`MatchesClient.tsx`, `MyProfilesClient.tsx`):** Rendered large introductory `.headerCard` sections on both pages; Matches tabs were ordered `Open Matches`, `Received Interest`, `Contacted`, `Sent Interest`, `Saved Matches`; Birth Year/Month filtering occupied a permanently visible block above listings.
- **Private Profiles:** No `PRIVATE_PROFILE_BY_USER` concept existed. All `seekers` records entered `seeker_name_index` globally, appeared in `My Profile`, participated in `primaryProfileId` reconciliation, and were visible to UnitAdmins in `listSeekers()`. `alliances` records assumed two distinct accounts/profiles (`senderId`/`receiverId`, `senderProfileId`/`receiverProfileId`). Comments supported only `GET` and `POST` (no `PATCH`/`DELETE` per entry).
- **UnitAdmin Dashboard (`components/admin/AdminDashboard.tsx`):** Used 5 separate tabs (`Candidate Profiles`, `Seeker Profiles`, `Document Submissions`, `Seeker Biodata`, `Registered Seekers`), displayed removed metrics (`Added by UnitAdmin`, `Seekers`), included a `Seeker ID` column, and did not reuse `SeekerProfileView` in a unified profile modal with a status dropdown.
- **Next.js `PageProps` Requirement:** `app/addprofile/page.tsx` and `app/[unitSlug]/addprofile/page.tsx` must retain Next.js App Router's required `PageProps` object (`{ searchParams }`), with `tests/add-profile-and-edit-biodata.test.ts` passing `{ searchParams: Promise.resolve({}) }`.
- **Legacy `ProfileForm` Props:** `components/profile/ProfileForm.tsx` does not accept an `onCancel` prop; the UnitAdmin legacy edit modal renders its own `Close` button header instead.

---

## Part C — Implementation Report

### Files Created
- `services/admin-profiles.service.ts`
- `app/api/admin/unified-profiles/route.ts`
- `app/api/admin/unified-profiles/[profileId]/status/route.ts`
- `app/api/units/[unitSlug]/admin/unified-profiles/route.ts`
- `app/api/units/[unitSlug]/admin/unified-profiles/[profileId]/status/route.ts`
- `app/api/alliances/[allianceId]/comments/[entryId]/route.ts`
- `app/api/units/[unitSlug]/alliances/[allianceId]/comments/[entryId]/route.ts`
- `tests/vmv-matches-private-profiles-unitadmin.test.tsx`
- `docs/implementation/2026-12-23-vmv-matches-private-profiles-unitadmin-redesign.md`

### Files Modified
- `types/seeker.ts`
- `types/alliance.ts`
- `lib/seeker/profile.ts`
- `lib/seeker/primary-profile.ts`
- `lib/db/seeker-types.ts`
- `lib/db/in-memory-seeker-store.ts`
- `lib/db/firestore-seeker-store.ts`
- `lib/db/alliance-helpers.ts`
- `services/seeker.service.ts`
- `services/seeker-file.service.ts`
- `services/alliance.service.ts`
- `lib/api/seeker-experience-handlers.ts`
- `lib/api/unit-handlers.ts`
- `lib/vmv/unit-pages.tsx`
- `app/addprofile/page.tsx`
- `app/[unitSlug]/addprofile/page.tsx`
- `components/layout/Navbar.tsx`
- `components/layout/Navbar.module.css`
- `components/seeker/MyProfilesClient.tsx`
- `components/seeker/SeekerProfileView.tsx`
- `components/seeker/SeekerProfileView.module.css`
- `components/seeker/AllianceActivityPanel.tsx`
- `components/seeker/AllianceActivityPanel.module.css`
- `components/seeker/MatchesClient.tsx`
- `components/seeker/MatchesClient.module.css`
- `components/add-profile/AddProfileForm.tsx`
- `components/biodata/EditSeekerBiodataClient.tsx`
- `components/admin/AdminDashboard.tsx`
- `components/admin/AdminDashboard.module.css`
- `tests/add-profile-and-edit-biodata.test.ts`
- `tests/seeker-routes-and-ui.test.ts`
- `tests/vmv-seeker-experience-redesign.test.tsx`
- `tests/vmv-unified-profile-and-unitadmin.test.tsx`
- `docs/product/SEEKER_EXPERIENCE_REQUIREMENTS.md`
- `docs/data/PROFILE_DATA_MODEL.md`
- `docs/security/AUTHORIZATION_AND_SECURITY.md`
- `docs/architecture/ARCHITECTURE.md`
- `docs/decisions/ARCHITECTURE_DECISIONS.md`
- `docs/implementation/IMPLEMENTATION_STATUS.md`

### Files Removed
- None.

### Key Architectural & Functional Changes
1. **Seeker Navbar (`components/layout/Navbar.tsx`, `Navbar.module.css`):**
   - Removed standalone `My Profile` from `<nav>`.
   - Moved `My Profile`, `Add Profile`, and `Account Settings` into the right-side Account dropdown (reusing existing routes).
   - Added permanent desktop links `Matches | Contacted | Saved` with `lucide-react` icons (`Heart`, `PhoneCall`, `Bookmark`) and vertical dividers, pointing directly to `?tab=open`, `?tab=contacted`, and `?tab=saved`.
2. **Matches & My Profile UI (`MatchesClient.tsx`, `MyProfilesClient.tsx`):**
   - Removed introductory `.headerCard` components from both pages.
   - Reordered and renamed tabs to: `1. Open Profiles`, `2. Received Interests`, `3. Sent Interest`, `4. Contacted`, `5. Saved Profiles` (preserving section counts).
   - Moved Birth Year/Month Filter into a popover dropdown anchored to a `Filter` button on the left of the toolbar; applying validates, filters across all five sections, closes the dropdown, and turns the button active green (`data-filter-active="true"`); Reset restores primary-profile defaults, clears the green state, and closes the dropdown.
3. **Private Profiles (`PRIVATE_PROFILE_BY_USER`) & Alliance Integration:**
   - Added `+ Add Private Profile` on `Saved Profiles`, routing to the reused `AddProfileForm?mode=private` and `EditSeekerBiodataClient` (existing upload/GitHub storage pipeline).
   - Persists in `seekers` with `creationSource: "PRIVATE_PROFILE_BY_USER"`, `visibility: "PRIVATE"`, `ownerUserId: <verified yvUserId>`, and `skipGlobalNameIndex: true` (prevents public name collisions and existence leakage).
   - Persists a paired `alliances` document with `recordKind: "PRIVATE_PROFILE"`, `senderId: authorYvUserId`, `senderProfileId: profileId`, `receiverId: ""`, `receiverProfileId: ""`, `participantUserIds: [authorYvUserId]`, `participantProfileIds: [profileId]`, and `sharedEvents: []` — no fake counterparty account/profile created.
   - Added full author-only private comment CRUD (`GET`/`POST`/`PATCH`/`DELETE`) preserved across profile edits; `AllianceActivityPanel` renders inline Edit/Delete controls for author `PRIVATE_COMMENT` entries and omits `Shared Event` UI on private records.
   - Enforced visibility across `MatchesClient` (visible strictly in author's `Saved Profiles`, even with 0 public profiles), `My Profile` (excluded), `primaryProfileId` (ineligible), matching tabs (excluded), and `SeekerProfileView` (`Private` lock badge + `object-fit: contain` photo rail preserving aspect ratios).
4. **Private Profile Authorization & Security Boundaries:**
   - `canUserAccessSeeker()` (`lib/seeker/profile.ts`) and `assertAuthorizedCandidateAccess()` (`services/seeker-file.service.ts`) check `isPrivateSeekerProfile()` **before** admin precedence, returning HTTP `404` to other Seekers, **UnitAdmins**, and **VMVAdmins** to avoid existence leakage.
   - `seekerService.listSeekers()`, `seekerService.updateSeekerModerationStatus()`, `adminProfilesService.listUnifiedProfiles()`, and `allianceService` matching queries unconditionally exclude private profiles server-side.
   - `POST /alliances/action` returns `404` when targeting a private profile; `GET /alliances/[allianceId]/events` returns `404` for `PRIVATE_PROFILE` records.
   - `PATCH`/`DELETE .../comments/[entryId]` require verified participant access, exact `authorId === ctx.userId` match on a `PRIVATE_COMMENT` entry (`403` otherwise), and CSRF validation.
   - Preserved Yet Vast Auth OAuth/session isolation, `vmv_units`, and existing GitHub PAT central storage boundaries.
5. **UnitAdmin Dashboard Redesign (`services/admin-profiles.service.ts`, `components/admin/AdminDashboard.tsx`):**
   - Removed all 5 legacy tabs (`Candidate Profiles`, `Seeker Profiles`, `Document Submissions`, `Seeker Biodata`, `Registered Seekers`) and removed metrics `Added by UnitAdmin` and `Seekers`.
   - Added 4 clickable filter count cards: `Total Profiles` (default selected), `Pending Review`, `Verified`, `Ignored`.
   - Replaced tab tables with one unified, server-deduplicated 6-column table (`Profile Name`, `Profile Type`, `Date of Birth`, `Owner`, `Created By`, `Status`; `Seeker ID` removed; `Actions` replaced by `Status`). Deduplicates submission-linked legacy `profiles` that already exist as `seekers` while retaining standalone legacy `profiles` and strictly excluding private profiles.
   - Entire row (plus Enter/Space) opens the shared `SeekerProfileView` modal with `Edit Profile`, a status dropdown (`Pending`, `Verified`, `Ignored`) persisted via `PATCH .../admin/unified-profiles/[profileId]/status`, and `Close View`. Legacy `profiles` edit modal reuses `ProfileForm` with a header `Close` button. Preserved `Test Data` link when `testDataEnabled` is true.
6. **API Endpoints Added:**
   - `GET /api/admin/unified-profiles` & `GET /api/units/[unitSlug]/admin/unified-profiles`
   - `PATCH /api/admin/unified-profiles/[profileId]/status` & `PATCH /api/units/[unitSlug]/admin/unified-profiles/[profileId]/status`
   - `PATCH`, `DELETE /api/alliances/[allianceId]/comments/[entryId]` & `/api/units/[unitSlug]/alliances/[allianceId]/comments/[entryId]`
7. **Firestore Indexes:**
   - **None added or modified.** `skipGlobalNameIndex` reuses existing `(normalizedFirstName, normalizedSurname, isDeleted)` query; `alliances` uses single-field `array-contains` queries.

### Notable Bugs Caught & Fixed During Verification
- `components/admin/AdminDashboard.tsx`: Removed invalid `onCancel` prop passed to `ProfileForm` and replaced it with a modal header `Close` button.
- `app/addprofile/page.tsx` & `app/[unitSlug]/addprofile/page.tsx`: Restored required Next.js `PageProps` parameter object (previous optional `props?` failed Next.js typed validator in `tsc` and `next build`).
- `tests/add-profile-and-edit-biodata.test.ts`: Passed `{ searchParams: Promise.resolve({}) }` when calling `AddProfilePage`.

---

## Part D — Verification

All checks were executed locally in Windows PowerShell 5.1 on 2026-12-23 after the final edits.

### 1. TypeScript Static Typecheck (`npm.cmd run typecheck`)
- **Command:** `tsc --noEmit`
- **Result:** `TYPECHECK_EXIT=0` (0 errors)

### 2. Automated Test Suite (`npm.cmd test`)
- **Command:** `vitest run`
- **Result:** `TEST_EXIT=0`
- **Exact Output Summary:**
  - `Test Files  28 passed (28)`
  - `Tests  187 passed (187)`
  - `Start at  22:43:14`
  - `Duration  18.86s (transform 26.98s, setup 0ms, collect 134.26s, tests 28.33s, environment 22ms, prepare 22.21s)`
- **Test Updates & New Coverage:**
  - Updated 4 existing UI test assertions to match Turn 2's intentional layout changes (`tests/add-profile-and-edit-biodata.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/vmv-seeker-experience-redesign.test.tsx`, `tests/vmv-unified-profile-and-unitadmin.test.tsx`).
  - Added `tests/vmv-matches-private-profiles-unitadmin.test.tsx` (3 end-to-end tests covering Seeker navbar/Matches/My Profile/Filter/Add Private Profile UI, private-profile persistence/collision freedom/comment CRUD/author-only access/404 isolation against Seekers+UnitAdmins+VMVAdmins/public-alliance stability, and UnitAdmin unified table deduplication/count cards/search/filter/status persistence/shared modal).

### 3. Linter (`npm.cmd run lint`)
- **Command:** `next lint`
- **Result:** `LINT_EXIT=0` (0 errors; 12 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`).

### 4. Production Build (`npm.cmd run build`)
- **Command:** `next build` (Next.js 15.1.11)
- **Result:** `BUILD_EXIT=0`
- **Exact Output Summary:**
  - `Generating static pages (33/33)`
  - All new unified-profile and comment-entry API routes compiled and registered as dynamic server-rendered routes (`ƒ`).

### Verification Status Breakdown
- **Locally Implemented & Tested:** All Turn 2 code, API routes, authorization rules, unified admin service, and 28/28 Vitest suites (187/187 tests).
- **Documented:** Living docs (`ARCHITECTURE.md`, `PROFILE_DATA_MODEL.md`, `AUTHORIZATION_AND_SECURITY.md`, `ARCHITECTURE_DECISIONS.md`, `SEEKER_EXPERIENCE_REQUIREMENTS.md`, `IMPLEMENTATION_STATUS.md`) and this dated implementation record.
- **Not Verified in This Session:** Live browser visual QA against supplied screenshots (none were attached), live Firestore deployment/queries, staging/production runtime smoke tests, and live GitHub storage uploads against a remote repository.

---

## Part E — Remaining Work

- **Live Browser & Visual QA:** Perform interactive browser checks on desktop, tablet, and mobile viewports for the permanent `Matches | Contacted | Saved` navbar, Account dropdown, Filter popover open/apply/reset/green-state transitions, row-click modal UX on UnitAdmin Dashboard, and private-profile create/edit/comment/delete flows (and compare against the user's screenshots if provided).
- **Production / Staging Deployment:**
  - Deploy updated Next.js build (no new environment variables required and no new Firestore composite indexes required).
  - Verify `firestore.rules` remains closed to direct client writes (existing rule baseline preserved).
  - Run live smoke tests covering Seeker login, UnitAdmin login, private-profile creation + isolation against a real UnitAdmin account, status dropdown persistence, and GitHub storage uploads/previews.
- **Known Limitations & Deferred Scope:**
  - `Navbar.tsx` uses `usePathname()` rather than `useSearchParams()` to avoid forcing a Suspense boundary around the global navbar; therefore `Matches` remains highlighted while viewing `/matches?tab=contacted` or `/matches?tab=saved`.
  - `AdminDashboard.tsx` fetches unified counts from `GET .../admin/unified-profiles` on mount, immediately replacing `initialStats` passed from legacy `profileService.getAdminStats()`.
  - No destructive migration is needed; existing `seekers`, `profiles`, and `alliances` records remain backward compatible (absent `visibility` defaults to `"PUBLIC"`; absent `recordKind` defaults to `"PAIR_ALLIANCE"`).
  - Direct participant-to-participant chat/messaging remains intentionally deferred per requirements.
  - Uncommitted changes await user review/commit on branch `goodmain`.
