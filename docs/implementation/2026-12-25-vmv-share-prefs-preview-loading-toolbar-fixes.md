# VMV — Share Profile Preferences, Preview Data Integrity, Loading Overlay and Responsive Toolbar Fixes (2026-12-25)

**Status Legend:** Implemented | Tested | Documented | Unverified Live

---

## Part A — Original Implementation Prompt

<USER_REQUEST>
# VMV â€” SHARE PROFILE PREFERENCES, PREVIEW DATA INTEGRITY, LOADING OVERLAY AND RESPONSIVE TOOLBAR FIXES

Implement the following changes in the existing Vivaha Maha Vedika (VMV) application.

The current sharing implementation, Add Info Items popup, profile preview, account preferences, tab navigation and UnitAdmin dashboard are already implemented. Extend and fix the existing implementation. Do not unnecessarily redesign working components.

## 1. Move "Always Add These Items If Available" into Add Info Items popup

Currently, this checkbox is located in the main Share Profile popup.

Move it into the Add Info Items popup.

### Required layout

In the Add Info Items popup, modify the footer/header summary area to display:

Left side:
- X items selected

Right side:
- Always Add These Items If Available checkbox

Both must appear in the SAME horizontal row.

Requirements:
- Keep the checkbox visible without requiring additional scrolling.
- Maintain alignment on desktop and mobile.
- On narrow screens, allow controlled wrapping without overlap.
- Remove the checkbox from the main Share Profile popup.
- Do not create duplicate preference controls.

### Functionality

When checked and Apply is clicked:
1. Save the currently selected fields and photo identifiers into the authenticated user's existing account settings preferences object.
2. Future Add Info Items sessions should preselect these preferences.
3. Only select fields and photos available in the current profile.
4. Do not overwrite unrelated account preferences.
5. Persist changes through the existing Yet Vast Auth/account settings architecture.

When unchecked:
- Apply the current selection to the active sharing operation.
- Do not delete previously saved preferences.

## 2. Move Revoke Link/s beside Anyone Can Add Notes

In the main Share Profile popup, reorganize the sharing controls.

### Required layout

Keep the following controls in the same horizontal row:

[ Anyone Can Add Notes checkbox ] [ Revoke Link/s button ]

Requirements:
- Remove Revoke Link/s from its current separate row.
- Keep both controls visually grouped.
- Use appropriate spacing.
- Support mobile responsive wrapping.
- Show Revoke Link/s only when there are existing active sharing links.
- Keep existing confirmation modal before revoking.
- Refresh sharing state after successful revocation.

Do not change the existing revocation security implementation.

## 3. Fix sharing URL regeneration and access-mode behaviour

This is an important functional requirement.

Currently, the sharing URL may change when information items are modified.

That must stop.

### Normal behaviour

Adding, removing or editing selected information items must NEVER change the sharing URL.

The same sharing link must continue working while its sharing permission remains unchanged.

### Anyone Can Add Notes unchecked

- Authentication through Yet Vast Auth is mandatory.
- Unauthenticated visitors must be redirected through the appropriate unit authentication flow.
- After authentication, return to the original shared profile.
- Preserve the selected information-item permissions.

### Anyone Can Add Notes checked

- Generate or update the sharing link with anonymous-access permission.
- Anyone with the valid link can directly view the selected profile information.
- Do not require authentication.
- Allow anonymous visitors to submit private notes under the original author's account.

### Switching permission

Only changing the Anyone Can Add Notes checkbox should change the access mode and regenerate or update the corresponding sharing URL.

Requirements:
- Persist the permission on the server.
- Keep selected information items independent of the access permission.
- Do not regenerate URLs simply because fields or photos were selected.
- Do not invalidate existing links unnecessarily.
- Ensure revoked links cannot be reused.
- Maintain the existing secure token-based sharing architecture.

### Important distinction

There are two independent sharing configurations:

1. **Content configuration:** Which profile fields and photos are shared.
2. **Access configuration:** Whether authentication is required and whether anonymous notes are permitted.

Never couple content configuration changes to access configuration changes.

## 4. Add "Add My Preferred Info" checkbox in Share Profile preview

Add a checkbox labelled:

**Add My Preferred Info**

Position it in the Share Profile preview area, immediately before the existing Clear button.

Keep both controls in the same horizontal row.

### Functionality

When checked:
- Load the authenticated user's previously saved preferred sharing information from account settings.
- Add those fields to the current preview.
- Include available preferred photos where applicable.
- Preserve manually selected fields.
- Avoid duplicate fields.
- Ignore fields that do not exist in the current profile.
- Update the preview and generated share message immediately.

When unchecked:
- Remove the automatically added preferred fields from the current preview.
- Preserve independently selected information items.

### Clear behaviour

The existing Clear button must:
- Remove the current additional information selections.
- Remove automatically added preferred information from the current preview.
- Preserve saved account preferences.
- Not change the sharing URL.
- Not change Anyone Can Add Notes permission.

The checkbox must accurately reflect whether preferred information is currently applied.

## 5. CRITICAL: Fix missing Father and Mother details in Share Profile preview

In the current implementation, Father and Mother details are selected or available in the profile data, but they are missing from the generated Share Profile preview.

Investigate the complete data-mapping pipeline.

Inspect:
1. Original structured biodata JSON.
2. Family Details section schema.
3. Field identifiers and labels.
4. Add Info Items selection state.
5. Selected-field serialization.
6. Share preview field mapping.
7. Generated Share Message mapping.
8. Shared-profile API payload.
9. Final shared-profile rendering.

### Required behaviour

When Father and Mother details are selected, include them in the preview and generated message.

Example:

**Varun Bhatt (vmv1test)**

1993-Aug-01

Community: Brahmin

Father: Harish Bhatt â€” Retired Army Officer

Mother: Shobha Bhatt â€” Educator

Work Location: Bengaluru

Requirements:
- Correctly map Father and Mother from the existing Family Details schema.
- Preserve the actual stored field values.
- Do not hardcode Father/Mother fields for individual profiles.
- Do not silently omit fields because of different casing, naming conventions or nested object structures.
- Support all existing family-detail fields.
- Apply the same mapping to preview, share message and shared-profile rendering.

### Preview length constraint

If the existing preview textarea cannot accommodate additional information:

- Increase its height or make it vertically scrollable.
- Preserve the actual message content.
- Do not truncate selected fields.
- Do not silently discard fields.

If a compact message format is necessary, separate additional fields using an asterisk (*) between entries.

For example:

Community: Brahmin * Father: Harish Bhatt â€” Retired Army Officer * Mother: Shobha Bhatt â€” Educator

However, prefer separate lines wherever possible.

**Data completeness is more important than keeping the preview short.**

## 6. Show loading overlay immediately when opening any tab

Currently, the loading overlay does not consistently appear immediately when switching tabs.

Fix the complete tab navigation lifecycle.

Applicable tabs include:

- Matches
- Contacted
- Saved
- Hidden Profiles
- Open
- Received
- Sent
- UnitAdmin Dashboard sections and other data-driven tab interfaces where applicable.

### Required behaviour

When a user clicks a different tab:

1. Immediately activate the loading overlay.
2. Do this before waiting for the asynchronous data request to start or finish.
3. Prevent the previous tab's content from appearing as if it belongs to the newly selected tab.
4. Load the selected tab's data.
5. Update the UI with the new data.
6. Close the loading overlay only after the required data has successfully loaded and the new tab is ready to render.

### Loading overlay design

Preserve the existing VMV loading-overlay design:

- Full available width.
- Approximately 50% of screen height.
- Circular animated spinner.
- Loading text.
- Appropriate backdrop and stacking order.
- Responsive desktop and mobile presentation.

### Important implementation requirements

- Set loading state synchronously inside the tab click/navigation handler.
- Do not wait for useEffect or a delayed request callback to activate loading.
- Ensure loading state is correctly associated with the currently requested tab.
- Prevent stale asynchronous responses from overwriting the newly selected tab.
- Handle request failures and display an appropriate error modal.
- Always provide a way to dismiss or recover from failed loading.
- Avoid indefinite loading states.
- Handle rapid consecutive tab switching correctly.

If the tab is navigated through URL query parameters, ensure browser back/forward navigation also produces the correct loading behaviour.

Do not introduce unnecessary full-page reloads.

## 7. Fix toolbar layout â€” Search, Filter, Sort and Add Profile

There is an existing responsive layout defect.

Even when sufficient horizontal space is available, the Search button moves into a separate row instead of remaining beside Filter, Sort and Add Profile.

This happens in both:

1. Seeker tabs.
2. UnitAdmin Dashboard.

Fix the actual layout constraints.

### Seeker tabs

The toolbar must contain:

- Filter
- Sort
- Search
- Add Private Profile (where applicable)

All controls must remain in the SAME toolbar row whenever the available width permits.

### UnitAdmin Dashboard

The toolbar must contain:

- Filter
- Search
- Refresh button
- Results count

Search must remain in the same toolbar row as Filter, results count and Refresh whenever space permits.

### Layout requirements

- Use an appropriate flex or grid layout.
- Remove unnecessary width restrictions on Search.
- Inspect parent container width, child flex properties, min-width, max-width and wrapping rules.
- Prevent Search from being pushed into another row when sufficient space exists.
- Give Search flexible available width.
- Keep Filter and Sort buttons at their required intrinsic widths.
- Keep Add Private Profile aligned to the right when sufficient space exists.
- Ensure controls do not overlap or overflow horizontally.

On genuinely narrow screens, allow controlled wrapping while maintaining the logical order and alignment.

### UnitAdmin Dashboard specific change

Remove the outer border/background container currently surrounding the Filter/Search/results toolbar.

The toolbar should visually integrate with the dashboard content rather than appearing inside a separate bordered card.

Do not remove individual button borders.

### Responsive verification

Test at minimum:
- 360px mobile width.
- 390px mobile width.
- 428px mobile width.
- 663px responsive viewport.
- 768px tablet width.
- 1024px desktop width.
- 1440px desktop width.

Verify the actual rendered positions rather than relying only on CSS inspection.

## 8. Regression testing and implementation verification

After implementing the changes, verify the following:

| Test | Expected result |
|---|---|
| Open Add Info Items | Always Add checkbox appears beside selected count |
| Save preferred items | Preferences persist |
| Reopen Add Info Items | Previously saved preferences are selected |
| Revoke Link/s | Appears beside Anyone Can Add Notes |
| Edit selected fields | Existing URL remains unchanged |
| Edit selected photos | Existing URL remains unchanged |
| Enable anonymous sharing | Access mode changes and appropriate link is generated |
| Disable anonymous sharing | Authentication is required |
| Add My Preferred Info | Saved preferred fields appear in preview |
| Clear preview | Preview clears without deleting saved preferences |
| Select Father details | Father appears in preview and message |
| Select Mother details | Mother appears in preview and message |
| Select both | Both appear without truncation |
| Switch any tab | Loading overlay appears immediately |
| Switch tabs rapidly | No stale data or incorrect loading state |
| Seeker toolbar | Search remains correctly aligned |
| UnitAdmin toolbar | Search remains beside Filter and other controls |
| Narrow screen | No horizontal overflow |
| UnitAdmin toolbar | Outer toolbar border removed |

Run:
- TypeScript typecheck.
- ESLint.
- Relevant unit tests.
- Sharing preference persistence tests.
- Share URL stability tests.
- Father/Mother field-mapping tests.
- Tab loading lifecycle tests.
- Responsive layout verification.

## 9. Implementation discipline

- Inspect existing components before editing.
- Reuse the existing Share Profile and Add Info Items components.
- Reuse the existing account settings preference architecture.
- Do not duplicate profile-sharing logic.
- Do not change unrelated Yet Vast Auth functionality.
- Do not introduce new storage mechanisms.
- Do not weaken authorization or sharing-token security.
- Do not modify existing user profile data unnecessarily.
- Preserve all previously implemented VMV functionality.
- Update the relevant VMV implementation documentation.

### Final completion requirement

Do not report these changes as completed merely because the UI appears correct.

Verify actual persisted preferences, stable sharing URLs, correct Father/Mother data delivery, tab loading behaviour and responsive toolbar positions.

Provide a concise implementation report listing:
1. Files changed.
2. Root causes identified.
3. Fixes implemented.
4. Tests executed and their results.
5. Any remaining limitations.
</USER_REQUEST>
<ADDITIONAL_METADATA>
The current local time is: 2026-12-25T20:32:14+05:30.

The user's current state is as follows:
Active Document: c:\Users\yviyv\yvscodes\YetVastSolutions\vastally\scripts\seed-vmv-test-data-cli.ts (LANGUAGE_UNSPECIFIED)
Cursor is on line: 1
</ADDITIONAL_METADATA>

### Supplementary Clarifications During Execution
- None beyond the verbatim prompt above. Existing repository conventions (pure CSS Modules + VMV tokens, Vitest, Cloud Firestore via Firebase Admin SDK, Yet Vast Auth + central GitHub storage, zero browser `alert`/`confirm`, unit isolation, and strict private-profile author-only rules) were preserved.

### Defined Scope & Explicit Acceptance Criteria
1. Move **Always Add These Items If Available** into the `Add Info Items` popup (`SelectShareItemsModal`) footer on the right side of the same horizontal row as `X items selected`, removing it from `ShareProfileModal`.
2. Group **Revoke Link/s** immediately beside **Anyone Can Add Notes** in `ShareProfileModal`, shown only when existing active links exist.
3. Decouple content configuration (selected fields/photos) from access configuration (`Anyone Can Add Notes`) so adding, removing, editing, clearing, or applying preferred items NEVER regenerates the sharing URL.
4. Add **Add My Preferred Info** checkbox in `ShareProfileModal` preview immediately before **Clear**, merging saved preferred items without duplicates, removing only auto-added preferred items on uncheck, and keeping `Clear` from deleting saved preferences or changing URL/access mode.
5. Fix missing Father and Mother details across the full biodata → DTO → selection → preview → message → OG → shared-profile rendering pipeline, ensuring zero truncation.
6. Activate the loading overlay synchronously inside tab click/navigation handlers across Seeker tabs (`Matches`, `Contacted`, `Saved`, `Hidden Profiles`, `Open`, `Received`, `Sent`) and UnitAdmin Dashboard, preventing stale responses via `AbortController` + request sequence tracking and supporting browser `popstate`.
7. Fix responsive toolbar alignment across Seeker tabs and UnitAdmin Dashboard (keeping Search inline whenever space permits, removing the outer card border/background on UnitAdmin's toolbar, verifying rendered positions at 360px, 390px, 428px, 663px, 768px, 1024px, and 1440px).
8. Run typecheck, lint, automated tests, production build, and update documentation.

---

## Part B — Initial Repository Findings

### Root Causes Identified
1. **Preference Checkbox & Revoke Placement:** `Always Add These Items If Available` lived in `ShareProfileModal.tsx` instead of `SelectShareItemsModal.tsx`'s footer summary row, and `Revoke Link/s` shared a flat wrapping row with `Add Info Items` and `Always Add` instead of being grouped directly beside `Anyone Can Add Notes`.
2. **Sharing URL Regenerating on Content Edits:** `ShareProfileModal.handleApplySelectedItems` called `mintScopedShareLink`, generating a brand-new `rawToken` and revoking the old link via `replaceShareId` on every edit. Additionally, `verifyShareTokenSignature` HMAC-signs `scope`, and `createPublicNoteShareLink` previously flipped `scope` between `VIEW_PROFILE_AND_ADD_NOTES` and `VIEW_SELECTED_PROFILE_AND_ADD_NOTES` depending on whether items were selected — coupling content to token signatures. No in-place `PATCH` endpoint existed for updating `selectedItems`.
3. **Missing / Dropped Father & Mother Details:**
   - `lib/document-processing/mapping/biodataOrdering.ts` used `generatePrefixedId("legacy-fam")` (random UUID on every call!) inside `deriveFromLegacyPersonalInfo`, so client-submitted `family:legacy-fam-<uuid-1>` keys never matched server-computed `family:legacy-fam-<uuid-2>` keys during `sanitizeAndFreezeSelectedItems`.
   - `biodataOrdering.ts` only partitioned `isFamilyDetailLabel` rows out of `candidateDetails` when `biodata.familyDetails === undefined`, skipping records where `familyDetails` was persisted as `[]`.
   - `biodataOrdering.ts`, `services/alliance.service.ts`, and `lib/seeker/share-items.ts` filtered strictly on `f.label.trim() && f.value.trim()`, silently dropping `FamilyDetailEntry` objects whose `relation` was `"Father"` or `"Mother"` while `label` was blank.
   - `toPortableFieldKey` did not alias `Father's Name` / `Father Name` → `family:father` or `Mother's Name` / `Mother Name` → `family:mother`.
   - `services/shared-profile.service.ts` applied `.slice(0, 600)` on OG `description`, which could truncate selected fields mid-line; `ShareProfileModal.module.css` hid the textarea scrollbar with `resize: none` and capped `rows` at `12`.
4. **Delayed Tab Loading Overlay & Race Conditions:**
   - `components/layout/Navbar.tsx` navigated between `Matches`, `Contacted`, `Saved`, and `Hidden Profiles` using plain `<Link>` clicks without activating `LoadingOverlayProvider` synchronously or signalling `MatchesClient` to hide previous tab content.
   - `components/admin/AdminDashboard.tsx` triggered fetches from `useEffect` after state updates rather than activating loading synchronously inside count-card, filter, search, and pagination handlers.
   - Neither `MatchesClient.fetchMatches` nor `AdminDashboard.fetchUnifiedProfiles` used `AbortController` or a monotonic request sequence counter, allowing rapid consecutive tab switches to overwrite newer tabs with stale responses.
5. **Toolbar Wrapping & Outer Border Defect:**
   - Both `MatchesClient.module.css` and `AdminDashboard.module.css` used `grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)` above `768px` (squeezing left controls inside 1fr while reserving an empty right 1fr) AND forced `.searchCenterSlot { order: -1; width: 100%; }` below `768px` — pushing Search onto a completely separate row even at `663px`.
   - `AdminDashboard.module.css` `.toolbar` rendered an outer card wrapper (`background-color: var(--card); border: 1px solid var(--border); border-radius: var(--radius-lg); padding: 0.65rem 0.85rem;`).

---

## Part C — Implementation Report

### Files Modified (22 code/test/doc files + 1 created implementation record)
- `lib/document-processing/mapping/biodataOrdering.ts` — Deterministic IDs (`legacy-cand-${n}`, `legacy-fam-${n}`, `legacy-contact-${n}`) in `deriveFromLegacyPersonalInfo`; fallback `label` to `relation`; partition `isFamilyDetailLabel` rows out of `candidateDetails` when `familyDetails` is `undefined` or empty.
- `services/alliance.service.ts` — Safe `relation` fallback and deterministic ID fallback when projecting `familyDetails` into `CandidateProfileCardDto`.
- `lib/seeker/share-items.ts` — `relation` & deterministic ID fallback in `extractSelectableShareItems`; case-insensitive key lookup fallback in `sanitizeAndFreezeSelectedItems`; portable aliasing for `Father`/`Father's Name`/`Father Name` and `Mother`/`Mother's Name`/`Mother Name`; added `mergeShareSelections` and `subtractShareSelectionKeys`.
- `services/shared-profile.service.ts` — Removed `.slice(0, 600)` mid-field truncation in `buildMinimalTwoLineMetadata`, falling back cleanly to `" * "` separation only when multiline output exceeds `1200` chars.
- `services/profile-share.service.ts` — Added `updateShareLinkContent` (atomic in-place `selectedItems` update preserving `tokenHash`, `shareId`, `scope`, `status`, and URL); unified new token scopes to content-capable `VIEW_SELECTED_PROFILE` (auth required) and `VIEW_SELECTED_PROFILE_AND_ADD_NOTES` (anonymous allowed); removed unused `PUBLIC_NOTES_SCOPE` import and `NO_SPECIAL_PERMISSION_SELECTED` restriction.
- `lib/api/profile-share-handlers.ts` — Added `scope` to `FORBIDDEN_SPOOF_FIELDS`; added CSRF-protected `handleShareLinkByIdPatch`.
- `app/api/units/[unitSlug]/profiles/[profileId]/share-links/[shareId]/route.ts` & `app/api/profiles/[profileId]/share-links/[shareId]/route.ts` — Exported `PATCH` wired to `handleShareLinkByIdPatch`.
- `components/seeker/SelectShareItemsModal.tsx` & `components/seeker/SelectShareItemsModal.module.css` — Moved `Always Add These Items If Available` into fixed `.footerSummaryRow` (right side, same row as `X items selected` on left); preselects `savedPreferences` when no active selection exists; passes `{ savePreferences }` to `onApply`.
- `components/seeker/ShareProfileModal.tsx` & `components/seeker/ShareProfileModal.module.css` — Removed `Always Add These Items If Available`; added inline preview row `[ ☐ Add My Preferred Info ] [ Clear ]`; grouped `[ ☐ Anyone Can Add Notes ] [ Revoke Link/s ]` in `.accessControlGroup`; switched content edits/clears/preferred toggles on existing links to in-place `PATCH` (zero URL change); restricted token regeneration strictly to toggling `Anyone Can Add Notes`; expanded Share Message textarea (`rows` up to `20`, `max-height: 260px`, `resize: vertical`, `overflow-y: auto`, `scrollbar-width: thin`).
- `components/ui/LoadingOverlay.tsx` — Added `beginNavigationLoading(message)` and `endNavigationLoading()` with replaceable navigation token and 15-second cancelled-navigation safety guard.
- `components/layout/Navbar.tsx` — Calls `beginNavigationLoading` and dispatches `vmv:matches-tab-starting` synchronously on Seeker tab clicks; calls `beginNavigationLoading` on UnitAdmin route clicks and `endNavigationLoading` when non-Matches routes commit.
- `components/seeker/MatchesClient.tsx` — Added `AbortController` + `requestSeqRef` stale-response protection; synchronous loading state in `handleTabSelect`, `vmv:matches-tab-starting`, and `popstate` back/forward; history `pushState` on tab switch; avoided rendering empty `.toolbarRightActions` outside `saved` tab.
- `components/admin/AdminDashboard.tsx` — Added `AbortController` + `requestSeqRef`; synchronous loading activation inside `handleSelectCountCard`, `handleApplyFilters`, `handleResetFilters`, `Search`, and pagination (`Previous`/`Next`) instead of waiting for `useEffect`.
- `components/ui/TabSearchBar.module.css`, `components/seeker/MatchesClient.module.css`, `components/admin/AdminDashboard.module.css` — Replaced 3-column grid and `order: -1` media rule with single-row responsive flex layouts; removed outer card background/border/padding on UnitAdmin `.toolbar` while keeping individual button borders; added `white-space: nowrap` on `.resultCountPill`.
- `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` & `tests/vmv-share-permissions-and-anonymous-notes.test.tsx` — Updated layout/label expectations and added full Turn 4 integration test.
- `docs/architecture/ARCHITECTURE.md` & `docs/security/AUTHORIZATION_AND_SECURITY.md` — Updated Section 9 / Section 4.3.

### Created Documentation File
- `docs/implementation/2026-12-25-vmv-share-prefs-preview-loading-toolbar-fixes.md` (this record).

### Security & Authorization Implications
- `PATCH .../share-links/[shareId]` enforces `resolveUnitSeekerApi`, CSRF (`"profile-share-link"`), active author ownership, non-revoked/non-expired check, and blocks spoofed `scope`, `status`, `authorUserId`, `tokenHash`, and identity fields — content edits can never escalate access permissions.
- `VIEW_SELECTED_PROFILE` (`Anyone Can Add Notes` unchecked) continues enforcing mandatory Yet Vast Auth redirection returning to `?share=<token>`.
- `VIEW_SELECTED_PROFILE_AND_ADD_NOTES` allows anonymous read of only selected items/photos plus anonymous note submission as `Someone`. Switching `Anyone Can Add Notes` revokes the previous token via `replaceShareId`.

---

## Part D — Verification

### 1. TypeScript Typecheck (`npm.cmd run typecheck`)
- Result: **PASSED** (`tsc --noEmit`, `TYPECHECK_EXIT=0`).

### 2. ESLint (`npm.cmd run lint`)
- Result: **PASSED** (`next lint`, `LINT_EXIT=0`; only pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`).

### 3. Automated Vitest Suites (7 suites)
Command:
`npx.cmd vitest run tests/vmv-share-permissions-and-anonymous-notes.test.tsx tests/vmv-profile-modal-photo-nav-search-share.test.tsx tests/vmv-global-ui-consolidation-not-verified.test.tsx tests/vmv-matches-redesign-linkage-hidden.test.tsx tests/vmv-matches-private-profiles-unitadmin.test.tsx tests/vmv-seeker-experience-redesign.test.tsx tests/vmv-seeker-registration.test.ts`

Exact output:
```text
 ✓ tests/vmv-global-ui-consolidation-not-verified.test.tsx (9 tests) 238ms
 ✓ tests/vmv-matches-redesign-linkage-hidden.test.tsx (1 test) 329ms
 ✓ tests/vmv-profile-modal-photo-nav-search-share.test.tsx (7 tests) 356ms
 ✓ tests/vmv-share-permissions-and-anonymous-notes.test.tsx (7 tests) 556ms
 ✓ tests/vmv-matches-private-profiles-unitadmin.test.tsx (3 tests) 504ms
 ✓ tests/vmv-seeker-experience-redesign.test.tsx (5 tests) 439ms
 ✓ tests/vmv-seeker-registration.test.ts (7 tests) 443ms

 Test Files  7 passed (7)
      Tests  39 passed (39)
   Start at  20:41:13
   Duration  8.51s (transform 10.76s, setup 0ms, collect 40.17s, tests 2.86s, environment 4ms, prepare 4.40s)

VITEST_EXIT=0
```

*(Earlier run in `task-547` caught 1 test assertion ordering mismatch: `mergeShareSelections` returned `"Work Location"` before `"Father"`/`"Mother"` because `applySharePreferencesToProfile` follows canonical `Candidate -> Employment -> Education -> Family` order; expectation updated and re-run above.)*

### 4. Production Build (`npm.cmd run build`)
- Result: **PASSED** (`BUILD_EXIT=0`, `✓ Compiled successfully`, `✓ Generating static pages (33/33)`). *(Run before the test-only assertion order edit; no application code changed afterward.)*

### 5. Headless Chrome Blink Toolbar Measurements (Actual Rendered Bounding Boxes)
Executed via `C:\Program Files\Google\Chrome\Application\chrome.exe --headless=new` loading the repository's actual `tokens.css`, `globals.css`, `TabSearchBar.module.css`, `MatchesClient.module.css`, and `AdminDashboard.module.css` rules (Shadow DOM isolation):

**Desktop / Tablet (`window-size` measurement):**
- `VW=663`: `matches-open` `rows=1`, `matches-saved` `rows=1`, `admin-test` `rows=1`, `admin-prod` `rows=1`, all `overflow=false`, `admin` `border=0px bg=rgba(0, 0, 0, 0)`.
- `VW=768`: all 4 toolbars `rows=1`, `overflow=false`, `admin` `border=0px bg=rgba(0, 0, 0, 0)`.
- `VW=1024`: all 4 toolbars `rows=1`, `overflow=false`, `admin` `border=0px bg=rgba(0, 0, 0, 0)`.
- `VW=1440`: all 4 toolbars `rows=1`, `overflow=false`, `admin` `border=0px bg=rgba(0, 0, 0, 0)`.

**Exact-Width Mobile Containers (`360px`, `390px`, `428px`, `663px`, `768px`, `16px` horizontal padding):**
- `W=360` (`tbW=328`): `overflow=false` on all 4; `admin-prod` `rows=1` (`filter`, `count`, `search`, `refresh`); `admin-test` keeps `filter`, `count`, `search` on row 1 and wraps `refresh`/`test` cleanly to row 2; `matches-saved` keeps `filter`, `sort`, `search` on row 1 and wraps `+ Add Private Profile` right-aligned to row 2; `matches-open` keeps `filter`, `sort`, `Born After My DOB` (`280px`) on row 1 and wraps `search` cleanly to row 2 (`48px` left is narrower than `71px` button).
- `W=390` (`tbW=358`): `overflow=false` on all 4; `admin-test` `rows=1`; `admin-prod` `rows=1`; `matches-saved` keeps `filter`, `sort`, `search` on row 1 and wraps `+ Add Private Profile` right-aligned to row 2; `matches-open` wraps `search` cleanly to row 2 (`280px + 10px + 71px = 361px > 358px`).
- `W=428` (`tbW=396`): `overflow=false` on all 4; `matches-open` `rows=1`; `admin-test` `rows=1`; `admin-prod` `rows=1`; `matches-saved` keeps `filter`, `sort`, `search` on row 1 and wraps `+ Add Private Profile` right-aligned to row 2.
- `W=663` (`tbW=631`): all 4 toolbars `rows=1`, `overflow=false`, `admin` `border=0px bg=rgba(0, 0, 0, 0)`.
- `W=768` (`tbW=736`): all 4 toolbars `rows=1`, `overflow=false`, `admin` `border=0px bg=rgba(0, 0, 0, 0)`.

---

## Part E — Remaining Work

### Known Limitations / Unverified Live
- **Live Interactive Browser Flow:** Full authenticated Next.js dev/staging clicks (verifying real Firestore latency overlay timing, `PATCH .../share-links/[shareId]` against live Firestore transactions, `Add My Preferred Info` round-trip reload, and `Manage Share Links` revocation with `ConfirmModal` above the modal stack) have **not** been executed against a live server in this session.
- **Very Narrow `360px` / `390px` Phones (`matches-open`):** When the wide `Born After My DOB` button (`147px`) is present alongside `Filter`, `Sort`, and `Search`, intrinsic button widths slightly exceed `328px` / `358px`, so `Search` wraps cleanly onto row 2 with zero horizontal overflow (`overflow=false`).
- **Existing Live Data Inspection:** The deterministic legacy ID, `relation` fallback, and `familyDetails` partitioning fixes cover all schema shapes observed in the repo (`types/biodata.ts`, `biodataOrdering.ts`, `vmv1test-synthetic-profiles.ts`, `alliance.service.ts`). If an arbitrary live Firestore document in `vmv1test` has an unexpected non-standard nested shape for Father/Mother (e.g. `father: { name, occupation }` outside `familyDetails[]`), inspect that live document directly in staging.

### Recommended Next Steps
1. Open staging/dev in desktop & mobile browsers to click through `Matches -> Contacted -> Saved -> Hidden Profiles -> Open -> Received -> Sent` and `UnitAdmin` count cards while throttling network speed in DevTools to verify the immediate overlay and rapid-switch cancellation visually.
2. Open a real `vmv1test` profile (e.g. `Varun Bhatt`) with `Father` and `Mother` populated, select both inside `Add Info Items`, toggle `Always Add These Items If Available`, click `Apply`, edit items again to verify the **exact same URL** persists, then test `Add My Preferred Info` and `Clear`.
