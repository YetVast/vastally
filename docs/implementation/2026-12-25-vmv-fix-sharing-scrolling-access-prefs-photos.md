# VMV — Fix Profile Sharing, Scrolling, Access Control, Sharing Preferences and Photo Delivery (2026-12-25)

**Status Legend:** Implemented | Tested | Documented | Unverified Live | Deferred

---

## Part A — Original Implementation Prompt

<USER_REQUEST>
# VMV â€” FIX PROFILE SHARING, SCROLLING, ACCESS CONTROL, SHARING PREFERENCES AND PHOTO DELIVERY

Implement the following changes in the existing Vivaha Maha Vedika (VMV) application.

The current Share Profile and Add Info Items interfaces are already implemented. Do not redesign them unnecessarily. Fix the existing implementation while preserving its visual design, functionality and architecture.

## 1. Fix additional information preview formatting

Currently, selected additional profile details are displayed on the same line as the profile name or are not separated properly.

Correct the preview layout.

### Required preview format

**Varun Bhatt (vmv1test)**

1993-Aug-01

Designation: Staff Security Engineer

Employer: Shivalik Cyber Defense

Work Location: Bengaluru

Duration: 2020 - Present

Rules:
- First line: Candidate name and unit name, both bold.
- Second line: Date of birth in smaller, regular-weight text.
- Every additional selected key-value pair must start on a NEW LINE.
- Never append additional information to the name or DOB line.
- Maintain consistent line spacing.
- Apply the same formatting in:
  1. Share Profile preview.
  2. Generated Share Message.
  3. WhatsApp and other supported messaging previews.
  4. Shared profile page.

Do not include unnecessary labels such as Bride, Groom, Unit, or Shared via Vivaha Maha Vedika.

## 2. Fix scrolling in Add Info Items and Share Profile modals

Scrolling is currently not working correctly in the Add Info Items interface.

Inspect the complete modal hierarchy and identify the actual cause.

Requirements:
- All profile detail sections must be accessible through scrolling.
- Every selectable field must remain reachable.
- Photos must be reachable even when they appear at the bottom.
- The modal header and footer may remain fixed.
- Only the central content section should scroll.
- Prevent nested scroll containers from intercepting scrolling incorrectly.
- Support mouse wheel, touch scrolling, trackpad and mobile gestures.
- Do not disable scrolling on the body in a way that prevents modal content from scrolling.
- Preserve the existing modal dimensions and responsive layout.
- Hide scrollbars visually while keeping scrolling functional.

Test on desktop and mobile.

## 3. Correct shared-profile authentication and authorization

Implement the following access rules without exceptions.

### Normal sharing link

When Anyone Can Add Notes is unchecked:

- A visitor must authenticate through Yet Vast Auth before viewing the shared profile.
- Unauthenticated visitors must be redirected to the appropriate unit homepage authentication flow.
- After successful login, return the visitor to the original shared profile URL.
- Enforce profile visibility and sharing permissions server-side.

### Anonymous sharing link

When Anyone Can Add Notes is checked:

- Anyone with the valid sharing link can directly open the shared profile.
- Do not redirect visitors to login.
- Do not require account creation.
- Allow anonymous visitors to view only the information explicitly selected by the author.
- Allow anonymous visitors to submit private notes.
- Associate submitted notes with the original profile author's account.
- Store anonymous contributor information using the existing "someone" identity convention.
- Automatically save the profile in the original author's Saved Profiles.

### Security requirements

- The anonymous permission must be encoded in the server-controlled sharing record, not trusted from client-side parameters.
- Use secure, revocable sharing tokens.
- Validate token scope, profile ID, unit ID and expiration.
- Never expose unselected profile fields.
- Never expose the author's existing private notes.
- Anonymous access must not grant access to other VMV functionality.
- Revoking a link must immediately invalidate its permissions.

Changing the checkbox must correctly regenerate or update the corresponding sharing link.

## 4. Reorganize Share Profile controls

Currently, the Share Profile popup has unnecessary vertical spacing and the sharing controls are separated.

Reorganize the controls into a single horizontal action row.

### Required layout

<pre>
[ Add Info Items ] [ Anyone Can Add Notes ] [ Always Add These Items ] [ Revoke Link/s ]
</pre>

Use responsive wrapping on narrow screens while maintaining the same logical grouping.

### Add Info Items

- Retain existing functionality.
- Open the existing field and photo selection modal.
- Show the currently selected item count.
- Preserve selections when reopening the modal.

### Anyone Can Add Notes

- Display as a checkbox.
- Default: unchecked for new sharing links.
- Remove the explanatory text currently displayed below the checkbox.
- When enabled, generate/update the anonymous-access sharing link.
- When disabled, generate/update the authenticated-access sharing link.
- Update the sharing message and URL accordingly.
- Never leave an old anonymous link active unintentionally.

### Revoke Link/s

- Display this option beside the other sharing controls when existing links are available.
- Support revoking individual links and all active links.
- Show a confirmation modal before revocation.
- Display the sharing permission type and link status where appropriate.
- After revocation, refresh the sharing UI and invalidate the affected tokens server-side.
- Never use browser alert or confirm dialogs.

## 5. Add "Always Add These Items If Available" preference

Add a checkbox beside Edit Items in the Share Profile interface.

Label:

**Always Add These Items If Available**

Purpose: Allow the author to retain their preferred profile-sharing fields and photos for future shares.

### Behaviour

When checked:

1. Save the currently selected information items and photo selections to the authenticated user's account settings.
2. Store them inside the existing account settings preferences data object.
3. Use the saved preferences as the default selection whenever the user opens Share Profile for another profile.
4. Include only fields and photos that actually exist in the profile being shared.
5. Skip unavailable or empty fields.
6. Allow the author to modify selections for an individual sharing operation.

When unchecked:

- Do not update the saved default selection preferences.
- Continue using the current sharing selection for the active sharing operation.
- Do not delete previously saved preferences simply because the checkbox is unchecked.

### Data integrity

Use the existing Yet Vast Auth account settings architecture.

Before implementing:
- Inspect the existing account settings data structure.
- Identify the correct preferences object.
- Extend it without overwriting unrelated settings.
- Keep preferences scoped to the authenticated Yet Vast account.
- Do not create unnecessary collections or duplicate preference records.

Suggested logical preference structure:

- shareProfilePreferences
  - selectedFields
  - selectedPhotoIds
  - updatedAt

Use the actual existing schema and naming conventions where appropriate.

## 6. CRITICAL: Fix selected photos not appearing in shared profiles

This is a functional defect that must be investigated end-to-end.

Currently, photos can be selected in Add Info Items, but they are not appearing correctly in the shared profile.

Do not treat this as a simple rendering issue. Trace the entire photo-sharing pipeline.

### Investigate

1. Photo selection state in Add Info Items.
2. Photo identifiers and ordering.
3. Photo metadata serialization.
4. Shareable profile payload generation.
5. Sharing-token persistence.
6. API response for shared profiles.
7. Photo URL resolution.
8. Storage authorization and access permissions.
9. Shared profile photo rendering.
10. Open Graph image generation.

### Required behaviour

When the author selects one or more photos:

- Persist the exact selected photo identifiers.
- Preserve their original ordering.
- Resolve the corresponding photo storage references securely.
- Include only selected photos in the shared-profile response.
- Render all selected photos in the shared profile's photo carousel.
- Support next/previous navigation.
- Preserve existing photo loading indicators and error states.
- Ensure mobile and desktop rendering work correctly.

When no photos are selected:
- Do not expose any profile photos.
- Do not fall back to displaying all uploaded photos.
- Do not expose original photo URLs through metadata or API responses.

### Important implementation considerations

Inspect whether the current implementation stores:
- Photo document IDs.
- Storage object paths.
- Public URLs.
- Signed URLs.
- Original upload metadata.

Use the correct existing storage architecture.

Do not assume that storing a photo ID automatically makes the image accessible.

If signed URLs are used, generate them securely on the server with an appropriate expiry strategy. Do not expose storage credentials.

Ensure the shared page can load the selected images without requiring the visitor to authenticate to a private storage bucket.

### Open Graph preview

- If at least one photo is selected, use the first selected photo as the primary `og:image`.
- If multiple photos are selected, display all of them inside the shared profile page.
- If no photo is selected, use the existing default preview behaviour.
- Ensure metadata crawlers can retrieve only authorized images.

## 7. Verification and regression testing

Test all of the following scenarios.

| Scenario | Expected result |
|---|---|
| Additional fields selected | Each appears on a separate line |
| No additional fields selected | Only name and DOB appear |
| Add Info Items opened | All content is scrollable |
| Anonymous sharing disabled | Login required |
| Anonymous sharing enabled | Direct profile access |
| Anonymous visitor submits note | Note belongs to original author |
| Anonymous visitor submits note | Profile added to author's Saved Profiles |
| Add Info Items preferences saved | Future sharing uses saved defaults |
| Preferences checkbox unchecked | Existing defaults remain unchanged |
| One photo selected | Exactly one photo appears |
| Multiple photos selected | Only selected photos appear in order |
| No photos selected | No photos are exposed |
| Link revoked | Previously issued link no longer works |
| Unselected details requested through API | Access denied or fields omitted |

Run:
- TypeScript typecheck.
- ESLint.
- Relevant unit tests.
- Sharing integration tests.
- Anonymous-access authorization tests.
- Photo-selection and delivery tests.
- Mobile responsive and scrolling tests.

## 8. Implementation discipline

- Inspect the existing implementation before modifying files.
- Reuse existing components and services.
- Do not duplicate Share Profile or Profile View components.
- Do not change unrelated Yet Vast Auth authentication flows.
- Do not introduce another photo-storage mechanism.
- Do not weaken Firestore security or sharing authorization.
- Do not silently modify existing user data.
- Preserve existing functionality in Matches, Contacted, Saved and Hidden tabs.
- Update VMV implementation and architecture documentation.

**Completion requirement:** Do not report completion merely because the UI looks correct. Verify actual shared-link access, persisted preferences, anonymous note submission, token revocation and photo delivery using real integration tests.
</USER_REQUEST>
<ADDITIONAL_METADATA>
The current local time is: 2026-12-25T16:31:57+05:30.

The user's current state is as follows:
Active Document: c:\Users\yviyv\yvscodes\YetVastSolutions\vastally\scripts\seed-vmv-test-data-cli.ts (LANGUAGE_UNSPECIFIED)
Cursor is on line: 1
</ADDITIONAL_METADATA>

### Supplementary Clarifications During Execution
- None beyond the verbatim prompt above. Existing repository conventions (pure CSS Modules + VMV tokens, Vitest, Cloud Firestore via Firebase Admin SDK, Yet Vast Auth + central GitHub storage, zero browser `alert`/`confirm`, unit isolation, and strict private-profile author-only rules) were preserved.

### Defined Scope & Explicit Acceptance Criteria
1. Separate line formatting for every additional selected detail across Share Profile preview, generated Share Message, Open Graph preview metadata, and shared profile page (`Name (unit)` bold, `YYYY-Mmm-DD` smaller regular weight, no Bride/Groom/Unit/marketing text).
2. Fix scrolling across `Add Info Items` (`SelectShareItemsModal`), `Share Profile` (`ShareProfileModal`), `AnonymousNoteInfoModal`, and `SeekerProfileView` (fixed header/footer, central scroll body only, no flexbox compression clipping, touch/wheel/trackpad support, visually hidden scrollbars).
3. Enforce authentication on normal / read-only selective links (`Anyone Can Add Notes` unchecked, including `VIEW_SELECTED_PROFILE`), returning unauthenticated visitors via Yet Vast Auth to the exact `?share=<token>` URL; allow direct login-free access only when `Anyone Can Add Notes` is enabled; revoke replaced/unchecked anonymous links via `replaceShareId` / `DELETE`.
4. Reorganize Share Profile controls into one responsive horizontal row: `[ Add Info Items ] [ Anyone Can Add Notes ] [ Always Add These Items If Available ] [ Revoke Link/s ]`, removing the explanatory hint below `Anyone Can Add Notes`, and adding an in-app Manage/Revoke Links modal backed by `ConfirmModal`.
5. Persist **Always Add These Items If Available** defaults inside the existing `vmv_seekers` record (`shareProfilePreferences: { selectedFields, selectedPhotoIds, updatedAt }`) using portable semantic keys without creating new collections or overwriting/deleting defaults when unchecked.
6. Fix photo ordering, zero-photo isolation, absolute `og:image`, and token-gated photo delivery (`share-photo/[fileId]`).
7. Verify all 14 matrix scenarios with automated tests, `typecheck`, `lint`, `build`, and update architecture/security documentation.

---

## Part B — Initial Repository Findings

### Prior State Discovered
- **Preview & Structured DTO Formatting:** `services/shared-profile.service.ts` joined additional selected lines in `buildMinimalTwoLineMetadata` with `" · "` rather than `"\n"`. `lib/seeker/share-items.ts` flattened `EmploymentEntry` and `EducationEntry` fields into `designation`/`qualification` strings (`"${d.label}: ${d.value}"`), causing `SeekerProfileView` to render duplicate `"Designation: Designation: ..."`.
- **Modal Scrolling & Stacking Defect:** `SelectShareItemsModal.module.css` used a flex-column `.body` with `overflow-y: auto` whose `.sectionCard` children had `overflow: hidden` without `flex: 0 0 auto`, letting flexbox compress cards vertically and clip fields/photos. `ShareProfileModal.tsx` rendered `SelectShareItemsModal` and `ConfirmModal` nested inside `ShareProfileModal.backdrop`. `ConfirmModal.module.css` had `z-index: 150`, lower than `ShareProfileModal` (`160`), `AnonymousNoteInfoModal` (`170`), `SelectShareItemsModal` (`180`), and Manage Share Links (`185`), causing confirmation prompts to render behind parent modals.
- **Access Control Gap:** `lib/vmv/unit-pages.tsx` rendered `VIEW_SELECTED_PROFILE` (`Anyone Can Add Notes` unchecked) directly to unauthenticated visitors instead of redirecting through Yet Vast Auth login and returning to `?share=<token>`. Replacing/unchecking permissions in `ShareProfileModal.tsx` did not revoke the previous anonymous token server-side.
- **Missing Account-Level Preferences:** VMV's existing Seeker settings record (`vmv_seekers`, managed via `PATCH /api/units/[unitSlug]/seeker/me` and `SeekerSettingsClient.tsx`) had no `shareProfilePreferences` field.
- **Photo Ordering & Zero-Photo Leakage Defects:**
  - `buildSelectiveSharedProfileDto` filtered `scopedPhotos` instead of iterating `selectedItems.photoFileIds` via `Map`, losing author-selected ordering.
  - `getSharedProfileForAnonymousToken` and `getSharedPhotoContentByToken` fell back to exposing all uploaded photos and unselected fields when `tokenRecord.selectedItems` was `null`.
  - `lib/vmv/unit-pages.tsx` emitted relative `og:image` paths when `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` were unset.
  - `share-photo/[fileId]/route.ts` routes lacked `export const dynamic = "force-dynamic"`.
- **Test Fixture Finding:** `tests/vmv-share-permissions-and-anonymous-notes.test.tsx` initially used `units/vmv1test/seekers/...` rather than the actual unit-isolated storage prefix `appData/units/${unitId}/seekers/${storageSeekerId}/biodata/...`, and `tests/vmv-seeker-registration.test.ts` needed `shareProfilePreferences: null` on the `SeekerSettingsClient` fixture after extending `VmvSeekerSelfDto`.

### Architectural Invariants Preserved
- Pure CSS Modules + VMV design tokens (zero Tailwind/DaisyUI, zero browser `alert`/`confirm`).
- Single shared `SeekerProfileView` / `ProfileViewModal` / `ShareProfileModal` components (no duplicates).
- Existing `vmv_seekers`, `seekers`, `alliances`, and `profileShareTokens` unit-isolated stores (no new collections).
- Strict private-profile author-only authorization (`ownerUserId === ctx.userId`).

---

## Part C — Implementation Report

### Files Modified (26 modified, 1 created documentation file)
- `types/vmv-seeker.ts` — Added `ShareProfilePreferences` and `shareProfilePreferences` on `VmvSeekerRecord` / `VmvSeekerSelfDto`.
- `lib/db/vmv-seeker-types.ts` — Added `updateSharePreferencesInUnitAtomic(...)` to `IVmvSeekerStore`.
- `lib/db/vmv-seeker-helpers.ts` — Added `normalizeSharePreferences` wired through load/write/DTO normalization.
- `lib/db/in-memory-vmv-seeker-store.ts` — Implemented `updateSharePreferencesInUnitAtomic`.
- `lib/db/firestore-vmv-seeker-store.ts` — Implemented transactional `updateSharePreferencesInUnitAtomic`.
- `lib/db/local-file-db.ts` — Forwarded `updateSharePreferencesInUnitAtomic` on `LocalFileVmvSeekerStore`.
- `app/api/units/[unitSlug]/seeker/me/route.ts` — Extended `PATCH` to update `displayName` and/or `shareProfilePreferences` independently without clobbering unrelated fields.
- `components/seeker/SeekerSettingsClient.tsx` — Added "Share Profile Preferences" card with counts and `Clear Default Share Items` button.
- `lib/seeker/share-items.ts` — Reconstructed structured `EmploymentEntry` / `EducationEntry` objects; enforced exact `selectedItems.photoFileIds` ordering via `Map`; added `toPortableSharePreferences` and `applySharePreferencesToProfile`.
- `services/profile-share.service.ts` — Added `getSavedSharePreferences`, `saveSharePreferencesForAuthor`, `replaceShareId` revocation, optional `savePreferences` persistence, and strict photo allowlist (`404 SHARE_PHOTO_NOT_SELECTED` when `photoFileIds` is empty or omits `fileId`).
- `lib/api/profile-share-handlers.ts` — Returned `shareProfilePreferences` on `GET .../share-links`; supported `mode: "save_preferences"`, `replaceShareId`, and `savePreferences` on `POST .../share-links`.
- `app/api/profiles/[profileId]/share-photo/[fileId]/route.ts` & `app/api/units/[unitSlug]/profiles/[profileId]/share-photo/[fileId]/route.ts` — Added `export const dynamic = "force-dynamic"`.
- `services/shared-profile.service.ts` — Changed OG `description` joiner from `" · "` to `"\n"` (max 600 chars); removed fallback exposing all photos/fields when `selectedItems` is null/empty.
- `lib/vmv/unit-pages.tsx` — Resolved absolute `og:image` origin via env vars or Next.js `headers()` fallback; redirected unauthenticated visitors on `VIEW_SELECTED_PROFILE` (`!allowAnonymousNotes && !ctx`) via `SharedProfileAuthRedirect` preserving exact `?share=<token>` return URL.
- `components/seeker/SelectShareItemsModal.tsx` & `components/seeker/SelectShareItemsModal.module.css` — Added `useBodyScrollLock(open)`, `flex: 0 0 auto` on `.body > *` and `.sectionCard`, touch scrolling (`touch-action: pan-y`), and visually hidden scrollbars.
- `components/seeker/AnonymousNoteInfoModal.module.css` — Added `flex: 0 0 auto`, touch scrolling, and visually hidden scrollbars.
- `components/seeker/SeekerProfileView.module.css` — Added `touch-action: pan-y` and visually hidden scrollbars on `.modalScrollBody`.
- `components/seeker/ShareProfileModal.tsx` & `components/seeker/ShareProfileModal.module.css` — Rebuilt with fixed header/footer, hidden-scrollbar `.scrollBody`, line-by-line selected item preview (`label: value` per line), single responsive horizontal action row (`Add Info Items (N)` | `Anyone Can Add Notes` | `Always Add These Items If Available` | `Revoke Link/s`), removal of explanatory text under `Anyone Can Add Notes`, automatic preference application on open, `replaceShareId` + silent revocation on uncheck/clear, automatic scoped token minting before Copy/Share when defaults are applied, and sibling Manage Share Links modal + `ConfirmModal` outside `ShareProfileModal.backdrop`.
- `components/ui/ConfirmModal.module.css` — Bumped `.backdrop` `z-index` from `150` to `200` so confirmation dialogs always render above Share (`160`), Info (`170`), Select Items (`180`), and Manage Share Links (`185`), while staying below LoadingOverlay/Toast (`220`) and ErrorModal (`240`).
- `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` — Updated checkbox label assertion to `"Anyone Can Add Notes"` and asserted `"Always Add These Items If Available"`.
- `tests/vmv-seeker-registration.test.ts` — Added `shareProfilePreferences: null` to `SeekerSettingsClient` fixture.
- `tests/vmv-share-permissions-and-anonymous-notes.test.tsx` — Updated `VIEW_SELECTED_PROFILE` redirect/auth assertions and added comprehensive Turn 3 integration test covering newline formatting, CSS scrolling/hidden-scrollbar/z-index invariants, zero-item/zero-photo isolation, `replaceShareId` revocation, custom photo ordering (`["photo_2", "photo_1"]`), `og:image`, structured Employment reconstruction, `handleAnonymousSharePhotoGet` delivery (with security headers, via mocked `fetchGitHubFileContent`), portable preference application across a different profile, unchecked preference preservation, and 1-photo carousel behavior.
- `docs/architecture/ARCHITECTURE.md` & `docs/security/AUTHORIZATION_AND_SECURITY.md` — Updated Section 9 / Section 4.3 for Turn 3 behavior.

### Created Documentation File
- `docs/implementation/2026-12-25-vmv-fix-sharing-scrolling-access-prefs-photos.md` (this record).

### Removed Files
- None.

### Security & Authorization Implications
- `VIEW_SELECTED_PROFILE` (`Anyone Can Add Notes` unchecked) now fails closed for unauthenticated visitors and redirects through Yet Vast Auth with the exact `?share=<token>` return URL (double-encoded safely through `returnTo` -> `next`). Zero biodata appears in the unauthenticated redirect shell.
- Tokens without `selectedItems.photoFileIds` strictly reject every `share-photo` request (`404 SHARE_PHOTO_NOT_SELECTED`) and omit `og:image`.
- Toggling or replacing a link passes `replaceShareId` (and unchecking with no selected items calls `DELETE .../share-links/[shareId]`), immediately revoking stale anonymous links server-side.
- `shareProfilePreferences` is scoped transactionally to `(seekerId, unitId, yvUserId)` on the caller's existing `vmv_seekers` record and only stores portable semantic field keys and photo IDs (no values or secrets).

---

## Part D — Verification

All checks below were executed on **2026-12-25** after the final code edits (**Tested**):

### 1. TypeScript Typecheck (`npm.cmd run typecheck`)
- Result: **PASSED** (`tsc --noEmit`, `TYPECHECK_EXIT=0`).

### 2. ESLint (`npm.cmd run lint`)
- Result: **PASSED** (`next lint`, `LINT_EXIT=0`). Only pre-existing `@next/next/no-img-element` warnings remain in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`. Zero errors and zero warnings introduced in modified Turn 3 files.

### 3. Automated Vitest Suites
Command:
`npx.cmd vitest run tests/vmv-share-permissions-and-anonymous-notes.test.tsx tests/vmv-profile-modal-photo-nav-search-share.test.tsx tests/vmv-global-ui-consolidation-not-verified.test.tsx tests/vmv-matches-redesign-linkage-hidden.test.tsx tests/vmv-matches-private-profiles-unitadmin.test.tsx tests/vmv-seeker-experience-redesign.test.tsx tests/vmv-seeker-registration.test.ts`

Exact output:
```text
 ✓ tests/vmv-global-ui-consolidation-not-verified.test.tsx (9 tests) 253ms
 ✓ tests/vmv-matches-redesign-linkage-hidden.test.tsx (1 test) 345ms
 ✓ tests/vmv-profile-modal-photo-nav-search-share.test.tsx (7 tests) 376ms
 ✓ tests/vmv-share-permissions-and-anonymous-notes.test.tsx (6 tests) 561ms
 ✓ tests/vmv-matches-private-profiles-unitadmin.test.tsx (3 tests) 540ms
 ✓ tests/vmv-seeker-experience-redesign.test.tsx (5 tests) 464ms
 ✓ tests/vmv-seeker-registration.test.ts (7 tests) 473ms

 Test Files  7 passed (7)
      Tests  38 passed (38)
   Start at  16:40:51
   Duration  9.21s (transform 10.40s, setup 0ms, collect 41.86s, tests 3.01s, environment 5ms, prepare 5.19s)

VITEST_EXIT=0
```

### 4. Production Build (`npm.cmd run build`)
- Result: **PASSED** (`BUILD_EXIT=0`).
- `✓ Compiled successfully`
- `Linting and checking validity of types ...`
- `✓ Generating static pages (33/33)`
- Includes dynamic routes `/api/units/[unitSlug]/profiles/[profileId]/share-links`, `/api/units/[unitSlug]/profiles/[profileId]/share-links/[shareId]`, `/api/units/[unitSlug]/profiles/[profileId]/share-notes`, and `/api/units/[unitSlug]/profiles/[profileId]/share-photo/[fileId]`.

### 5. Earlier Iteration Failure (Resolved)
- First verification run caught 3 items (now fixed and passing in the final run above):
  1. `tests/vmv-seeker-registration.test.ts(1299,9)`: missing required `shareProfilePreferences` property on test fixture (`TYPECHECK_EXIT=2`).
  2. `tests/vmv-share-permissions-and-anonymous-notes.test.tsx:1025`: test asserted single-encoded `share%3D...` instead of the actual double-encoded `returnTo`/`next` parameter (`share%253D...`).
  3. `tests/vmv-share-permissions-and-anonymous-notes.test.tsx:1504`: test fixture used `units/vmv1test/seekers/...` instead of `appData/units/${unitTest.unitId}/seekers/${storageSeekerId}/biodata/...`, triggering the real `isPathWithinUnitBoundary` guard (`Forbidden: Invalid photo association.`).

### 6. Requirement Coverage Matrix
| Scenario | Status |
|---|---|
| Additional fields selected → each on separate line (modal, share message, OG description, structured Employment/Education) | Implemented & Tested |
| No additional fields selected → only name & DOB exposed | Implemented & Tested |
| Add Info Items / Share Profile / Info scrolling & hidden scrollbars | Implemented & Tested (CSS/DOM invariants; interactive browser gesture check Unverified Live) |
| Anonymous sharing disabled (`VIEW_SELECTED_PROFILE`) → login required returning to `?share=<token>` | Implemented & Tested |
| Anonymous sharing enabled → direct profile access without login | Implemented & Tested |
| Anonymous visitor submits note → belongs to author as `Someone` + device/IP metadata | Implemented & Tested |
| Anonymous visitor submits note → auto-saves to author's Saved Profiles | Implemented & Tested |
| Always Add These Items If Available → saved defaults apply across profiles (skipping empty/unavailable) | Implemented & Tested |
| Preferences checkbox unchecked → existing defaults remain unchanged | Implemented & Tested |
| One photo selected → exactly 1 photo, no carousel arrows, absolute `og:image` | Implemented & Tested |
| Multiple photos selected → exact selected order preserved, first selected is `og:image` | Implemented & Tested |
| No photos selected → zero photos exposed, no `og:image`, `share-photo` returns `404` | Implemented & Tested |
| Link revoked / replaced via `replaceShareId` → page, metadata, notes, and photo proxy fail | Implemented & Tested |
| Unselected/post-share details requested through API → omitted/denied | Implemented & Tested |

---

## Part E — Remaining Work

### Unverified Live / Staging Checks
- **Interactive Browser Scrolling & Mobile Gestures:** CSS overflow, `flex: 0 0 auto`, `touch-action: pan-y`, hidden scrollbars, and sibling modal stacking were verified statically and via SSR markup; manual verification with real mouse wheel, trackpad, iOS Safari touch, and Android Chrome touch inside a running dev/staging deployment has **not** been executed in this session.
- **Live Central GitHub Storage Photo Stream & WhatsApp Crawler:** `handleAnonymousSharePhotoGet` and `getSharedPhotoContentByToken` were verified end-to-end with unit-boundary path checks and a mocked `fetchGitHubFileContent` spy returning JPEG bytes. Live HTTP retrieval through Yet Vast Auth's central storage endpoint (using real `CENTRAL_PAT` credentials) and live WhatsApp link-preview crawling against a public HTTPS origin remain **Unverified Live**.
- **Live Firestore Transaction Execution:** `updateSharePreferencesInUnitAtomic` is implemented in `FirestoreVmvSeekerStore`, `InMemoryVmvSeekerStore`, and `LocalFileVmvSeekerStore`, and tested against `InMemoryVmvSeekerStore`. Live Firestore staging verification remains pending.

### Environment Configuration Requirements (Deployment)
- `NEXT_PUBLIC_APP_ORIGIN` (or `APP_ORIGIN`) recommended in staging/production so Open Graph `og:image` URLs always resolve to the canonical HTTPS origin (request `headers()` fallback is in place when unset).
- `TRUST_PROXY_HEADERS` and `TRUSTED_PROXY_HOPS` must be configured accurately for the hosting reverse proxy to record server-observed connection IPs; otherwise IP displays as `Not available` by design.

### Recommended Next Steps
1. Deploy to staging and test in real mobile + desktop browsers: `Add Info Items` scrolling to bottom photos, horizontal action row wrapping at `<= 480px`, `Manage Share Links` modal revocation (`ConfirmModal` visible above Manage Links), and preference persistence across reloads.
2. Verify live anonymous image loading from central GitHub storage (`GET /api/units/<slug>/profiles/<id>/share-photo/<fileId>?share=<token>`) and inspect WhatsApp link preview rendering with 0, 1, and multiple selected photos.
3. Run the full repository test suite (`npm test` / all files in `tests/`) if any other test suites are added to CI gates.
