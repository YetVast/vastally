# VMV — Global UI Consolidation, Profile Modal Standardization, and Status Migration (`NOT_VERIFIED`)

**Date:** 2026-12-25  
**Repository:** `YetVastSolutions/vastally` (`vmv`)  
**Status Summary:** Code Implementation Complete · Automated Checks Passed (with 1 pre-existing Navbar branding test failure outside scope) · **Production Firestore Migration Script Created & Verified Against Isolated Test Fixtures — NOT Executed Against Production Firestore (credentials absent in this environment)**

---

## Part A — Original Implementation Prompt

> Verbatim copy of the prompt supplied for this task (note: no screenshot image file was attached to the message payload; existing `AdminDashboard` and `SeekerProfileView` code was inspected directly as the baseline):

````markdown
# VMV — GLOBAL UI CONSOLIDATION, PROFILE MODAL STANDARDIZATION AND STATUS MIGRATION

Inspect the entire VMV codebase and implement the following changes consistently across UnitAdmin and Seeker experiences.

Use the supplied screenshot as a reference for the current UnitAdmin modal and identify existing shared components before making changes.

## 1. Hide scrollbars globally

- Hide visible scrollbars throughout the entire application.
- Scrolling must continue working normally using mouse wheel, touch gestures, trackpad and keyboard.
- Apply this consistently to page scrolling, modal scrolling, dropdowns, photo galleries and independently scrollable sections.
- Support Chrome, Firefox, Safari and mobile browsers.
- Do not disable scrolling or use `overflow: hidden` as a workaround.
- Avoid layout shifts when scrollbars are hidden.

## 2. Standardize profile view modal dimensions

Apply the same dimensions to all Profile View modals, including UnitAdmin and Seeker views.

Requirements:
- Modal height: 80% of the available viewport height (`80dvh`).
- Maintain approximately 10% vertical spacing above and below the modal.
- Use responsive width appropriate to the screen.
- Never exceed viewport boundaries.
- Respect mobile browser safe areas.
- Modal content must remain independently scrollable.
- Prevent background page scrolling while the modal is open.

Apply the same 80dvh sizing and 10% vertical spacing to the full-screen photo view popup.

Do not allow photo galleries or profile content to increase modal dimensions beyond the viewport.

## 3. Static modal header and notes footer

For Profile View modals containing Private Notes:

**Static header**
- Keep the profile title row permanently fixed at the top.
- Show profile name, DOB, profile type, status and Close (X) button.
- Keep the Close button at the extreme right of this row.
- Do not introduce another modal title row.

**Scrollable content**
- Photo gallery and profile details must scroll independently between the header and footer.

**Static footer**
- Keep the Add Private Note text box permanently visible at the bottom.
- The text box must remain accessible while scrolling through profile details and existing notes.
- Keep the Send button accessible beside or within the input area.
- Ensure the footer does not overlap the last comment or other content.
- Account for mobile keyboard appearance and safe areas.

Only implement the static notes footer in modals that actually contain the Private Notes component.

## 4. Change profile details priority

Standardize the order of expandable profile details everywhere.

Required order:

1. Candidate Details
2. Employment Details
3. Family Details
4. Education Details
5. Contact Details, when explicitly requested
6. Other available details

Education Details must never appear before Candidate, Employment or Family Details.

Apply this ordering to:
- Seeker Profile View.
- UnitAdmin Profile View.
- Saved Profiles.
- Hidden Profiles.
- Contacted Profiles.
- Matches.
- Any other profile detail view.

Maintain consistent key-value alignment, with keys occupying approximately 30% and values 70% of the available row width.

## 5. Remove mandatory Contact Details dropdown

Currently, Contact Details is displayed as a permanent expandable row.

Change this behavior:

- Remove the permanent Contact Details heading and dropdown.
- Show a Contact action in the profile options row.
- Only when the user clicks Contact should the contact details section become visible.
- Show the contact details directly without an additional Contact Details heading.
- If no contact information exists, display `No contact information available` inside the expanded content.
- Do not display this message in the normal profile options row.
- Preserve existing contact authorization and privacy restrictions.

## 6. Remove Notes option button

- Remove the separate Notes button from all profile options rows.
- Private Notes and Activity must remain accessible through the existing expandable section.
- Preserve the private comments functionality.
- Keep the Add Private Note input permanently visible in the modal footer, as described in section 3.
- Preserve ownership restrictions: private notes must only be visible to their author.

## 7. Standardize main content padding

Change the primary application content container padding from:

`2rem 1.5rem`

to:

`0.1rem 1rem`

Apply this to the relevant shared main content container.

Check mobile and desktop layouts to ensure there are no horizontal overflows or unintended content collisions.

Do not indiscriminately override padding inside cards, modals, form controls or individual components.

## 8. Add search functionality to every tab

Implement a consistent search experience across all relevant tabs.

This includes:
- Open Profiles.
- Received Interests.
- Sent Interests.
- Contacted.
- Saved Profiles.
- Hidden Profiles.
- UnitAdmin profile listing and other applicable profile lists.

### Search button placement

- Add a search icon button centered in the first row of each tab.
- Add the relevant Filter option in the filter controls row of every tab.
- Preserve existing tab navigation and counts.

### Search interaction

When the user clicks Search:

1. Replace the normal search button area with an expanded search row.
2. Display a large search input occupying the available row width.
3. Display an X/Close button at the extreme left.
4. Display a Search/Submit button at the extreme right.
5. Automatically focus the input.
6. Highlight the search input with the existing purple accent.
7. Allow searching by profile name and other relevant supported profile fields.

When the user enters a search term and submits:

- Hide the mobile keyboard.
- Execute the search.
- Display matching results using the existing profile list UI.
- Preserve active filters and tab selection.
- Do not reload the entire page unnecessarily.

When the user clicks X, close search mode and restore the normal tab header.

### Filtering

- Add consistent filter functionality to all applicable tabs.
- Reuse existing filter logic wherever possible.
- Do not apply filters intended for Matches to unrelated tabs.
- Provide filters relevant to each tab's data.
- Apply and reset filters without losing the current tab.

## 9. Implement a reusable loading overlay

Whenever an action requires asynchronous processing, show a loading overlay.

Examples:
- Switching tabs.
- Loading profiles.
- Searching.
- Applying filters.
- Sending contact requests.
- Saving or hiding profiles.
- Editing or deleting profiles.
- Uploading or deleting documents.
- Updating moderation status.
- Loading photos.

### Loading overlay design

- Full available content width.
- Approximately 50% of the available screen height.
- Centered circular animated spinner.
- Clear loading text describing the current operation.
- Existing VMV visual styling and design tokens.
- Responsive on mobile and desktop.

### Critical loading lifecycle requirement

Loading must be controlled by the actual asynchronous operation.

1. Start loading immediately when the operation begins.
2. Keep the overlay visible while the required operation is in progress.
3. Close it only after the intended data has loaded or the operation has completed.
4. On failure, close loading and display an application-level error modal.
5. Never close loading using an arbitrary timeout.
6. Never leave the loading overlay permanently visible.
7. Prevent duplicate submissions while the same operation is running.

Use shared loading infrastructure rather than implementing independent, inconsistent spinners in every component.

## 10. One shared Profile View modal for UnitAdmin and Seeker

This is a critical architectural requirement.

Currently, UnitAdmin and Seeker experiences have different Profile View implementations.

Remove this duplication.

Implement ONE reusable Profile View modal component for the entire VMV application.

Both UnitAdmin and Seeker interfaces must use this component.

The component should accept the profile data and a clearly defined set of permitted actions or capabilities.

Examples:

**Seeker viewing another profile**
- Contact.
- Save.
- Hide.
- All Details.
- Private Notes and Activity.

**Seeker viewing their own private profile**
- Contact, where applicable.
- Edit.
- Delete through the existing confirmation workflow.
- Hide.
- All Details.
- Private Notes and Activity.

**UnitAdmin viewing a profile**
- Edit Profile, where authorized.
- Moderation status selector.
- All Details.
- Close View.

### Shared modal requirements

- Identical title row.
- Identical DOB and profile-type badges.
- Identical photo gallery.
- Identical photo-loading behavior.
- Identical All Details component.
- Identical section ordering.
- Identical modal dimensions.
- Identical scrolling behavior.
- Identical responsive design.
- Close (X) button only in the first title row, at the extreme right.

Only the available actions should differ according to the viewing context.

Do not duplicate the modal markup or profile detail rendering logic.

Preserve all existing authorization checks on the server. Hiding a UI button must never be treated as authorization.

## 11. UnitAdmin dashboard mobile redesign

The UnitAdmin dashboard must never exceed the available viewport width.

Currently, the desktop profile table does not adapt properly to small screens.

Implement responsive layouts:

**Desktop**
- Retain a structured table.
- Maintain readable columns and appropriate spacing.
- Preserve profile search, filters, counts and moderation actions.

**Mobile**
- Display profiles as vertically stacked cards.
- Use a layout similar to the existing Contacted Profiles list.
- Display profile name, DOB, profile type and status in the title row.
- Make the entire title row clickable to open the shared Profile View modal.
- Do not force horizontal scrolling for the main profile listing.
- Keep status and moderation controls accessible.
- Preserve search and filters.

Ensure all buttons, dropdowns, cards and modals fit within the viewport.

## 12. Global status migration: PENDING → NOT_VERIFIED

Change the canonical profile status from `PENDING` to `NOT_VERIFIED` throughout the entire VMV codebase and databases.

The only permitted statuses are:

- `VERIFIED`
- `NOT_VERIFIED`
- `IGNORED`
- `PRIVATE`

Requirements:

- Replace every Pending/PENDING label and value with Not Verified/NOT_VERIFIED.
- Remove `PENDING_REVIEW` entirely.
- Update TypeScript types, enums, schemas, validation, API DTOs, services, Firestore serialization, filters, queries, counts, dashboard cards, badges, tests and documentation.
- Ensure UnitAdmin can change NOT_VERIFIED profiles to VERIFIED or IGNORED and restore them to NOT_VERIFIED.
- Ensure seeker-owned private profiles always retain PRIVATE status.
- Never allow a PRIVATE profile to acquire another moderation status.
- Ensure counts and filters calculate correctly using the new values.

### Production database migration

Inspect all existing Firestore collections and relevant documents before migration.

Perform a controlled migration:

- `PENDING` → `NOT_VERIFIED`
- `PENDING_REVIEW` → `NOT_VERIFIED`
- Preserve `VERIFIED`, `IGNORED` and `PRIVATE` unchanged.

Migration requirements:
- Do not delete or recreate profiles.
- Preserve profile IDs, ownership, timestamps, biodata, photos, comments, activity and moderation history.
- Do not modify Yet Vast Auth identities.
- Do not change collection paths or database architecture.
- Make migration idempotent.
- Log the number of records examined, changed, skipped and failed.
- Verify migrated records independently through Firestore read-back.
- Ensure old records remain readable during rollout.

Do not claim database migration is complete unless the production Firestore records have actually been updated and independently verified.

## 13. Regression testing

Test the following scenarios:

1. Scrollbars are hidden but scrolling works.
2. Profile modal maintains 80dvh height.
3. Photo modal maintains 80dvh height.
4. Profile title row stays fixed while scrolling.
5. Notes input stays fixed at the bottom.
6. Last note remains accessible above the footer.
7. Details sections appear in the required order.
8. Contact details only appear after clicking Contact.
9. Notes button is removed.
10. Search works independently in every relevant tab.
11. Search submission hides the mobile keyboard.
12. Filters work independently in every tab.
13. Loading overlay closes only after data loading completes.
14. Both UnitAdmin and Seeker use the same Profile View component.
15. UnitAdmin mobile dashboard has no horizontal overflow.
16. Desktop dashboard remains functional.
17. All four permitted profile statuses work.
18. Existing PRIVATE profiles remain private.
19. Existing profile moderation functionality continues working.
20. Existing saved, hidden, contacted and interest workflows continue working.

## 14. Engineering constraints

- Inspect existing components and architecture before implementation.
- Reuse shared components, hooks, services and design tokens.
- CSS Modules only. Absolutely no Tailwind CSS.
- Do not introduce duplicate profile modal implementations.
- Do not weaken authorization or privacy rules.
- Do not introduce browser alerts, browser confirms or native popups.
- All confirmations and errors must use application modal components.
- Do not make unrelated changes to Yet Vast Auth or VMV database architecture.
- Preserve existing light and dark themes.
- Maintain mobile-first responsive behavior.

Run:
- TypeScript typecheck.
- ESLint.
- Relevant unit and integration tests.
- Production build.

Update implementation documentation with:
- Components consolidated.
- Files changed.
- Database migration details.
- Test results.
- Remaining issues.

Finally, provide a concise implementation report separating completed code changes from production database changes and deployment requirements.
````

### Supplementary Observations & Scope Clarifications
- No screenshot image was included in the prompt payload; inspection relied directly on the repository source (`components/admin/AdminDashboard.tsx`, `components/seeker/ProfileViewModal.tsx`, `components/seeker/SeekerProfileView.tsx`, and `components/feed/PublicFeedClient.tsx`).
- Commit `3181a53` (HEAD prior to this task) had migrated `PENDING` to `UNVERIFIED` rather than `NOT_VERIFIED`. Per Section 12, this task migrated `UNVERIFIED`, `PENDING`, and `PENDING_REVIEW` to canonical `NOT_VERIFIED` ("Not Verified"), preserving backward-compatible read/parse normalization during rollout.
- Unrelated authentication/registration states (`vmv_seekers.status = "PENDING_IDENTITY"`, Yet Vast Auth email verification `"UNVERIFIED"` in `lib/auth/yetvast-auth-browser-shim.js`, and OAuth application approval `"PENDING"` in test mocks) were explicitly left untouched.
- No production Firestore credentials (`VMV_FIREBASE_PROJECT_ID`, `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS`, `FIRESTORE_EMULATOR_HOST`, `VASTALLY_DB_MODE`) or `.env.local` exist in this workspace, so production Firestore migration was intentionally NOT executed.

---

## Part B — Initial Repository Findings

1. **Duplicate Profile View modal implementations:**
   - `MatchesClient.tsx` used `<ProfileViewModal>` wrapping `<SeekerProfileView variant="modal">`.
   - `AdminDashboard.tsx` implemented its own modal wrapper (`.modalOverlay` / `.sharedModalContent`) rendering `<SeekerProfileView>` in default `card` mode with a separate `Close View` button and different dimensions (`max-height: 90vh; width: min(94vw, 680px);`).
   - `PublicFeedClient.tsx` rendered its own modal wrapping `<BiodataProfileView>`.
2. **Global styling / scrollbars / main padding:**
   - No `app/globals.css` existed; `app/layout.tsx` imported only `@/lib/tokens/tokens.css` and set `<main style={{ flex: 1, padding: "2rem 1.5rem" }}>`.
   - No scrollbar-hiding rules existed anywhere in CSS.
3. **Modal & lightbox sizing:**
   - `ProfileViewModal.module.css` used `4.5rem` padding and `min-height: min(800px, ...)`, switching to full-height mobile modal.
   - Full-screen photo preview (`.lightboxBackdrop` / `.lightboxFullscreen` in `SeekerProfileView.module.css`) occupied 100% viewport with `padding: 0`.
4. **Contact Details, Notes button, and static notes footer:**
   - `SeekerProfileView.tsx` rendered a permanent expandable `Contact Details` heading/toggle row (`profile-contact-details-toggle`) in modal mode, a separate `Notes` button (`profile-option-notes-btn`) in the options row, and the `AllianceActivityPanel` note composer inside the scrollable expandable section (not pinned to a static footer).
5. **Section ordering:**
   - `SeekerProfileView.tsx`, `BiodataProfileView.tsx`, `BiodataReviewEditor.tsx`, and `lib/document-processing/mapping/schemaMapper.ts` all ordered sections as `Candidate → Employment → Education → Family → Contact`.
6. **Search & filters:**
   - `MatchesClient.tsx` hid the entire toolbar on `contacted` and `hidden` tabs and had no text search across any tab.
   - `AdminDashboard.tsx` had a basic inline search box and status cards, with no expandable purple search row or `profileType`/`createdBy` filter popover.
7. **Loading infrastructure:**
   - No shared loading overlay or application-level error modal existed; components rendered inconsistent local spinners or inline error strings.
8. **UnitAdmin mobile layout:**
   - `AdminDashboard.tsx` relied solely on `overflow-x: auto` table scrolling on mobile screens rather than stacked cards.
9. **Profile status enum:**
   - `lib/seeker/status.ts`, `types/*.ts`, services, DB stores, test data modules, and tests used `UNVERIFIED` / `"Unverified"` (introduced in commit `3181a53`) with residual `PENDING_REVIEW` checks in submission stores and `PENDING` references in `seed-vmv-test-data-cli.ts` comments/summary.
10. **Firestore collections discovered:**
    - Control plane: `vmv_units`, `vmv_seekers` (read-only / auth-identity-linked; untouched by profile status migration).
    - Unit-scoped (`units/{unitId}/*`) and legacy default root collections: `profiles` (`status`), `seekers` (`status`), `document_submissions` (`status`), `seeker_submissions` (`profileStatus`), `alliances`, `seeker_name_index`, `app_config`, `app_integrations`, `admin_notifications`, `user_notifications`.

---

## Part C — Implementation Report

### Files Created
- `app/globals.css` — Global scrollbar hiding (`scrollbar-width: none`, `-ms-overflow-style: none`, `::-webkit-scrollbar { display: none }`) without `overflow: hidden`, plus `.vmvMainContent` (`padding: 0.1rem 1rem; min-width: 0; width: 100%; box-sizing: border-box;`).
- `lib/ui/useBodyScrollLock.ts` — Ref-counted background scroll lock hook preventing nested modal/lightbox unlock races.
- `components/ui/LoadingOverlay.tsx` & `components/ui/LoadingOverlay.module.css` — Shared `<LoadingOverlay>` (full content width, `50dvh` height, centered spinner, operation label) and `<LoadingOverlayProvider>` / `useLoadingOverlay()` hook with token-based lifecycle and duplicate-key submission prevention.
- `components/ui/ErrorModal.tsx` & `components/ui/ErrorModal.module.css` — Reusable application-level error modal invoked by `LoadingOverlayProvider` on async failure (no browser alerts).
- `components/ui/TabSearchBar.tsx` & `components/ui/TabSearchBar.module.css` — Shared centered expandable search bar (`X` left, auto-focused purple-highlighted input, `Search` submit right, `blur()` on submit to dismiss mobile keyboard).
- `scripts/migrate-profile-status-not-verified-cli.ts` & `scripts/migrate-profile-status-not-verified.mjs` — Idempotent, dry-run-by-default migration tool (`PENDING` / `PENDING_REVIEW` / `UNVERIFIED` → `NOT_VERIFIED`) with per-collection logging, `PRIVATE` preservation guard, and independent read-back verification.
- `tests/vmv-global-ui-consolidation-not-verified.test.tsx` — 9 regression tests covering global scrollbar hiding, `0.1rem 1rem` padding, `80dvh` modal/lightbox sizing, `Candidate → Employment → Family → Education` ordering, removed Contact dropdown / Notes button, static notes footer placement, `TabSearchBar`, `LoadingOverlay`, `ErrorModal`, `AdminDashboard` mobile cards & shared `ProfileViewModal`, status normalization, and idempotent migration dry-run/apply/verify-only lifecycle.
- `docs/implementation/2026-12-25-global-ui-consolidation-profile-modal-status-migration.md` — This implementation record.

### Files Modified (58 files)
- **Layout & Global Shell:** `app/layout.tsx`, `package.json`
- **Unified Profile Modal & Profile Views:**
  - `components/seeker/ProfileViewModal.tsx`, `components/seeker/ProfileViewModal.module.css`
  - `components/seeker/SeekerProfileView.tsx`, `components/seeker/SeekerProfileView.module.css`
  - `components/seeker/AllianceActivityPanel.tsx`, `components/seeker/AllianceActivityPanel.module.css`
  - `components/document/BiodataProfileView.tsx`, `components/document/BiodataReviewEditor.tsx`, `components/document/DocumentProcessing.module.css`, `lib/document-processing/mapping/schemaMapper.ts`
  - `components/feed/PublicFeedClient.tsx`
- **Seeker & UnitAdmin Workspaces:**
  - `components/seeker/MatchesClient.tsx`, `components/seeker/MatchesClient.module.css`
  - `components/seeker/MyProfilesClient.tsx`
  - `components/biodata/EditSeekerBiodataClient.tsx`
  - `components/admin/AdminDashboard.tsx`, `components/admin/AdminDashboard.module.css`
  - `components/profile/ProfileWorkflowContainer.tsx`, `components/seeker/SeekerOnboarding.tsx`
- **Types, Status Helpers, DB Stores, Services, APIs & Seed Tooling:**
  - `lib/seeker/status.ts`
  - `types/profile.ts`, `types/seeker.ts`, `types/submission.ts`, `types/alliance.ts`
  - `lib/db/firestore-store.ts`, `lib/db/firestore-submission-store.ts`, `lib/db/firestore-seeker-submission-store.ts`, `lib/db/in-memory-submission-store.ts`, `lib/db/in-memory-seeker-submission-store.ts`, `lib/db/profile-query-helpers.ts`
  - `services/admin-profiles.service.ts`, `services/alliance.service.ts`, `services/profile.service.ts`, `services/seeker.service.ts`, `services/seeker-submission.service.ts`, `services/submission.service.ts`, `services/test-seed.service.ts`
  - `lib/api/seeker-experience-handlers.ts`, `lib/api/unit-handlers.ts`, `lib/vmv/unit-pages.tsx`
  - `lib/test-data/modules.ts`, `lib/test-data/vmv1test-synthetic-profiles.ts`, `scripts/seed-vmv-test-data-cli.ts`
- **Updated Tests (13 existing test files):**
  - `tests/add-profile-and-edit-biodata.test.ts`, `tests/biodata-editor-and-file-uploads.test.tsx`, `tests/biodata-review-ui.test.ts`, `tests/moderation-service.test.ts`, `tests/profile-service.test.ts`, `tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/submission-service.test.ts`, `tests/test-data-workflow.test.ts`, `tests/vmv-matches-private-profiles-unitadmin.test.tsx`, `tests/vmv-matches-redesign-linkage-hidden.test.tsx`, `tests/vmv-seeker-experience-redesign.test.tsx`, `tests/vmv1test-seed-script.test.ts`

### Files Removed
- None.

### Key Architectural & Security Changes
1. **Single Shared `ProfileViewModal`:** Replaced custom modal wrappers in `AdminDashboard.tsx` and `PublicFeedClient.tsx` with `ProfileViewModal` (`viewerRole`: `"SEEKER" | "UNIT_ADMIN" | "PUBLIC"`, capability props `showContactOption`, `showNotesSection`, `actions`, `expandedFooter`, `notesFooter`). My Profile cards also open the same `ProfileViewModal`. Server-side RBAC, ownership, and privacy guards remain unchanged.
2. **Static Header, Independent Scroll, and Static Notes Footer:**
   - Modal and photo lightbox share `80dvh` height with `max(10dvh, env(safe-area-inset-top/bottom))` spacing, `visualViewport` height tracking for mobile keyboards, and ref-counted `useBodyScrollLock`.
   - `AllianceNoteComposer` is rendered in `modalStaticFooter` outside `.modalScrollBody` strictly when an `alliance` Private Notes component is present. `AllianceActivityPanel` accepts `hideComposer={true}` to avoid duplicate inputs.
   - Permanent `Contact Details` heading/dropdown and `Notes` options button were removed; clicking `Contact` toggles contact details directly with `No contact information available` when empty.
3. **Standardized Detail Priority & Alignment:**
   - Order everywhere: `Candidate Details → Employment Details → Family Details → Education Details → Contact Details (on request)`.
   - Key-value rows use `grid-template-columns: minmax(0, 30%) minmax(0, 70%)` across desktop and mobile.
4. **Search & Tab-Specific Filters:**
   - `services/alliance.service.ts` supports `search`, `entryType` (`all` / `private` / `matches` for Saved/Hidden), and `linkage` (`all` / `linked` / `unlinked` for Contacted). Search strictly skips `contactDetails` when `contactDetailsVisible === false` to prevent probing unauthorized contact info.
   - `services/admin-profiles.service.ts` and `lib/api/unit-handlers.ts` support `search`, `status`, `profileType`, and `createdBy` filters.
5. **Status Canonicalization & Rollout Safety:**
   - Canonical profile status values are strictly `"VERIFIED" | "NOT_VERIFIED" | "IGNORED" | "PRIVATE"`.
   - `normalizeModerationStatus`, `parseModerationStatusParam`, Firestore `in` queries (`LEGACY_NOT_VERIFIED_STATUSES`), and in-memory stores transparently read legacy `PENDING`, `PENDING_REVIEW`, and `UNVERIFIED` documents as `NOT_VERIFIED` during rollout.
   - `PRIVATE` profiles remain strictly locked to `"PRIVATE"` and excluded from UnitAdmin listings and moderation endpoints.

---

## Part D — Verification

All checks were executed on Windows PowerShell using `npm.cmd` and `node` (`npm.ps1` is blocked by execution policy).

| Check | Command | Exit Code | Result |
| --- | --- | --- | --- |
| TypeScript typecheck | `npm.cmd run typecheck` | `0` | Passed (0 errors) |
| ESLint | `npm.cmd run lint` | `0` | Passed (0 errors; pre-existing `@next/next/no-img-element` warnings only) |
| Production Build | `npm.cmd run build` | `0` | Passed (all routes compiled cleanly) |
| Full Vitest run (first run after test updates) | `npm.cmd test` | `1` | 28 passed / 3 failed test files (`193 passed / 8 failed` tests of 201, duration `33.09s`) |
| Fixed test suites re-run | `npm.cmd exec vitest run tests/vmv-global-ui-consolidation-not-verified.test.tsx tests/test-data-workflow.test.ts` | `0` | 2 passed / 2 test files (`16 passed` of 16, duration `9.19s`) |
| Migration CLI dry-run guard | `node scripts/migrate-profile-status-not-verified.mjs --dry-run` | `2` | Cleanly exited with zero reads/writes because no Firestore credentials exist in environment |
| Stray status grep audit | `git grep -n -E "UNVERIFIED|PENDING_REVIEW|Unverified|Pending Review"` | `0` | Zero stray profile/submission usages (only intentional legacy compat mappings, auth-shim email state, `not.toContain("Pending Review")` assertion, and unrelated `"Unverified User"` fixture) |

### Observed Pre-Existing Failure (Out of Scope)
- `tests/vmv-platform.test.ts` (1 test at line 342) failed expecting `Navbar` to contain `"VMV – Vast Matches Verse"`. This mismatch predates this task (introduced in commit `3181a53`, which updated `Navbar` branding to `"Vivaha Maha Vedhika"` / `"VastMatchesVerse"`). `Navbar.tsx` branding was intentionally not modified as it was outside task scope.

### Classification of Work
- **Implemented & Unit/SSR Tested:** Sections 1–12 codebase changes, `TabSearchBar`, `LoadingOverlay` + `ErrorModal`, unified `ProfileViewModal`, `AdminDashboard` mobile cards, `NOT_VERIFIED` canonicalization, migration engine (`migrateLocalTestDbFile` tested for dry-run, apply, read-back verify, idempotency, and `PRIVATE` / metadata preservation).
- **Implemented (Production Execution Pending):** `scripts/migrate-profile-status-not-verified.mjs` Firestore runner.
- **Unresolved / Requires Live Browser & Staging Environment:** Manual interactive browser verification (touch/wheel/trackpad scroll without scrollbars, actual iOS/Android soft-keyboard dismissal & `visualViewport` behavior, photo loading transitions against live GitHub Storage, dark/light visual inspection).

---

## Part E — Remaining Work

### Production Firestore Migration (NOT Yet Executed)
Because `VMV_FIREBASE_PROJECT_ID`, `FIREBASE_PROJECT_ID`, `GOOGLE_APPLICATION_CREDENTIALS`, `FIRESTORE_EMULATOR_HOST`, and `VASTALLY_DB_MODE` are all unset in this workspace, **no production Firestore documents were read or modified**.

Run in an authorized environment with production credentials (and take a Firestore export backup first):

1. Inspect planned changes (no writes):
   ```bash
   npm run migrate:status:dry-run
   ```
2. Execute idempotent single-field update (`PENDING` / `PENDING_REVIEW` / `UNVERIFIED` → `NOT_VERIFIED`) with automatic read-back verification:
   ```bash
   npm run migrate:status:apply
   ```
3. Verify zero legacy status values remain:
   ```bash
   npm run migrate:status:verify
   ```
4. Re-run `npm run migrate:status:apply` once if desired to confirm `changed=0` idempotency.

(To scope to a single unit, append `--unit-slug=<slug>`.)

### Additional Recommended Next Steps
- **Live Browser E2E Verification:** Verify all 20 regression scenarios interactively on Chrome, Firefox, Safari, iOS Safari, and Android Chrome (especially mobile virtual keyboard dismissal on search submit, sticky notes footer above keyboard, and 80dvh modal/lightbox sizing with safe areas).
- **Pre-existing Test Alignment:** Update `tests/vmv-platform.test.ts:342` separately to match the branding introduced in commit `3181a53`.
- **Environment Variables:** No new environment variables were introduced. Existing `VMV_FIREBASE_*` / `FIREBASE_*` variables are used by the migration script.
- **Optional Future Cleanup:** Once production Firestore migration is confirmed complete (`remainingLegacy=0`), legacy read/query fallback values in `lib/seeker/status.ts` and `firestore-store.ts` can be retired in a follow-up cleanup release. Also consider renaming internal API count key `pendingProfiles` to `notVerifiedProfiles` in a versioned API change if desired (preserved as `pendingProfiles` here to avoid breaking existing consumers).
