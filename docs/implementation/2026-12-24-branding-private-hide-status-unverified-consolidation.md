# VMV — Branding, Private Profile Actions, Status Standardization & Responsive UI Consolidation

**Date:** 2026-12-24
**Repository:** `YetVastSolutions/vastally` (VMV)
**Status:** Implemented, Live-Firestore Migrated (8 `PENDING` seekers → `UNVERIFIED`), Typechecked, Linted, Tested, and Production-Built (Live mobile/desktop visual QA and deployment pending)

---

## Part A — Original Implementation Prompt

The complete, verbatim original prompt supplied for this task is preserved below:

```markdown
# VMV — BRANDING, PROFILE ACTIONS, STATUS AND RESPONSIVE UI CONSOLIDATION

Inspect the existing implementation and supplied screenshots. Fix the following issues across the entire VMV application.

Do not create duplicate components or implement isolated visual workarounds. Reuse existing shared components, services, and design tokens.

## 1. Rename the primary product branding

Change the primary user-facing product name everywhere from:

**VastMatchesVerse → Vivaha Maha Vedika**

Requirements:
- Primary product name: **Vivaha Maha Vedika**
- Secondary product name: **VastMatchesVerse**
- Use Vivaha Maha Vedika as the main application identity.
- Retain VastMatchesVerse as the secondary product/brand name wherever appropriate.
- Update page titles, metadata, footer, welcome screens, descriptions, navigation labels, and other user-facing branding.
- Update footer to reflect the new primary name.
- Do not unnecessarily rename internal identifiers, database collections, API contracts, environment variables, Firebase project IDs, repository names, or existing URLs.
- Do not break existing bookmarks or routes.

## 2. Add Hide action to private profiles

Currently, profiles in Saved Profiles marked Private only display an Edit button.

Add a **Hide** button to every private profile card.

Requirements:
- Display Edit and Hide actions.
- Hide must use the existing confirmation modal system.
- On confirmation, hide the profile from the user's Saved Profiles list and make it accessible through Hidden Profiles.
- Preserve the profile's PRIVATE visibility and ownership.
- Hiding must not change its status or visibility.
- Never expose private profiles to UnitAdmins or other seekers.
- Ensure hidden private profiles can be restored through the existing Hidden Profiles functionality, subject to ownership authorization.

Do not confuse hiding a profile with deleting it.

## 3. Profile modal spacing

- Maintain one complete row-height of vertical spacing below the Profile View modal.
- Apply consistent spacing on mobile and desktop.
- Preserve the modal's existing sticky title row and independently scrollable content.
- Respect viewport boundaries and mobile safe areas.

## 4. Fixed Matches navigation and filter controls

In the Matches page:

- Keep Open, Received and Sent tabs permanently visible.
- Keep the filter controls row permanently visible.
- Neither row should scroll away with the profile list.
- Implement appropriate sticky positioning below the application navbar.
- Ensure correct stacking order and background so profile cards never overlap these controls.
- Avoid excessive vertical spacing.
- Support mobile and desktop layouts.

Apply consistent behavior across the relevant Matches views.

## 5. Standardize photo section dimensions

Apply these dimensions consistently to both:
- Profile cards in biodata/matches lists.
- Profile View modal.

Requirements:
- Photo section minimum height: **500px**.
- Maintain image aspect ratios.
- Use appropriate image fitting without stretching or distorting photos.
- For multiple photos, retain previous/next arrow navigation.
- For no photos, display a centered `No photos added yet.` message.
- Loading photos must display a loading message and animated circular spinner.
- Keep the title row and action rows correctly positioned.
- Allow remaining profile sections to adjust naturally around the photo section.

Ensure this works at narrow mobile widths and desktop resolutions.

## 6. Standardize profile statuses

The only permitted profile statuses must be:

| Status | Meaning |
|---|---|
| VERIFIED | Approved profile |
| UNVERIFIED | Awaiting verification or not yet verified |
| IGNORED | Excluded by UnitAdmin |
| PRIVATE | Private profile created by a user |

Requirements:

- Replace every user-facing `Pending` label with `Unverified`.
- Replace internal `PENDING` status usage with `UNVERIFIED` where appropriate.
- Remove `PENDING_REVIEW` completely.
- Private profiles must have only PRIVATE status. They must never additionally display Pending, Unverified, Verified or Ignored.
- Ensure status badges, filters, counts, dashboard summaries, profile modals, APIs, services, validation and Firestore serialization use consistent status values.
- Preserve existing moderation and authorization rules.

### Existing Firestore data compatibility

Inspect existing production records before changing the status model.

- Identify records currently using `PENDING` or `PENDING_REVIEW`.
- Implement a safe migration or backward-compatible normalization strategy.
- Map existing pending records to UNVERIFIED.
- Do not accidentally convert VERIFIED, IGNORED or PRIVATE profiles.
- Do not delete or overwrite existing biodata.
- Ensure old records remain readable during migration.

## 7. Unit Home navigation redesign

On the `/[unitSlug]` Unit Home page, replace the current navigation buttons.

Current:
- Add Profile
- Browse Verified Directory
- Seeker Settings

Required:
- **Add Profile**
- **Matches**
- **Settings**

Requirements:
- Rename Browse Verified Directory to Matches.
- Matches must navigate to the existing Matches experience.
- Settings must navigate to the existing seeker settings page.
- Remove the visible Seeker label from the Settings button.
- Keep Add Profile as the primary purple action.
- Use consistent icons, button sizing, spacing and responsive alignment.
- Preserve the existing user authentication and role-based navigation.

## 8. Regression checks

Verify all of the following:

1. Private profiles show both Edit and Hide.
2. Hiding a private profile does not delete it.
3. Hidden private profiles remain accessible only to their owner.
4. UnitAdmin cannot access private profiles.
5. Profile statuses display only the four permitted values.
6. Existing pending records display as Unverified.
7. Private profiles never display another status.
8. Open, Received and Sent tabs remain visible while scrolling.
9. Filter controls remain visible while scrolling.
10. Photo sections maintain 500px minimum height.
11. Photo loading indicators work correctly.
12. Multiple-photo navigation continues working.
13. Profile View modal spacing works on mobile and desktop.
14. Unit Home displays Add Profile, Matches and Settings.
15. Footer and page metadata use Vivaha Maha Vedika as the primary name and VastMatchesVerse as the secondary name.

## 9. Engineering constraints

- Inspect existing architecture before editing.
- Reuse shared components and existing service methods.
- Do not introduce duplicate business logic.
- Do not change Yet Vast Auth integration.
- Do not change Firestore database architecture or collection paths.
- Do not weaken authorization or private-profile isolation.
- Do not use browser alerts, confirm dialogs or native popups.
- Use application modals for confirmations.
- Use CSS Modules exclusively. No Tailwind CSS.
- Preserve existing responsive design and theme support.

Run typecheck, lint, relevant tests and production build.

Update implementation documentation with the changes, affected files, migration requirements and verification results.

Report any remaining issues explicitly. Do not claim production completion merely because local tests pass.
```

---

## Part B — Initial Repository & Live Firestore Findings

1. **Branding:** User-facing titles, metadata, footer, hero headings, and navbar used `Vast Matches Verse` / `VastMatchesVerse` as primary and `Vivaha Maha Vedhika` (with `dh`) as secondary.
2. **Private profiles Hide action:** Saved private profiles rendered only `Edit` — no `Hide` action existed, and `services/alliance.service.ts` did not handle owner-only `HIDE` / `UNHIDE` on `PRIVATE_PROFILE` alliance records.
3. **Modal bottom spacing:** `ProfileViewModal.module.css` enforced `4.5rem` gap *above* the modal, while the bottom margin was only `1rem` on desktop and `env(safe-area-inset-bottom)` on mobile.
4. **Matches sticky controls:** The `Open | Received | Sent` tabs row and filter toolbar scrolled away with the profile list.
5. **Photo dimensions:** `.photosRowCardWithPhotos` was `400px` and `.photosRowModalWithPhotos` was `600px` (not standardized to `500px` min-height).
6. **Status model & live Firestore scan (`vmverse-prod`, `(default)`):**
   - Codebase used `PENDING` (profiles/seekers) and `PENDING_REVIEW` (submissions/seeker_submissions).
   - Live read-only scan of `vmverse-prod` found:
     - `units/vmv1test_unit2026Dec22083139/seekers`: `26` docs — `VERIFIED: 12`, **`PENDING: 8`**, `IGNORED: 3`, `PRIVATE: 3`.
     - `units/vmv1test_unit2026Dec22083139/profiles`: `0`, `submissions`: `0`, `seeker_submissions`: `0`, root `seekers`: `0`, root `profiles`: `0`.
7. **Unit Home navigation (`lib/vmv/unit-pages.tsx`):** Displayed `Add Profile`, `Browse Verified Directory` (`/feed`), and `Seeker Settings`.
8. **Note:** No screenshot image attachments were included with this message.

---

## Part C — Implementation Report

### Files Created
- [lib/seeker/status.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/status.ts) — Single source of truth for canonical profile statuses (`VERIFIED | UNVERIFIED | IGNORED | PRIVATE`), `normalizeModerationStatus`, `normalizeProfileStatus` (maps legacy `PENDING` / `PENDING_REVIEW` → `UNVERIFIED`), `parseModerationStatusParam`, and `formatProfileStatusLabel`.

### Files Modified (`git diff --stat`: 43 files, +538 / -268 lines)
**1. Branding (`Vivaha Maha Vedika` primary / `VastMatchesVerse` secondary):**
- [app/layout.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/layout.tsx) — Updated `metadata.title`, `metadata.description`, and footer copyright line.
- [app/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/page.tsx) — Promoted `Vivaha Maha Vedika` to `<h1>`, `VastMatchesVerse` to `<h2>`, updated lead paragraph and `aria-label`.
- [components/layout/Navbar.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/Navbar.tsx) — Updated brand title/subtitle defaults (`Vivaha Maha Vedika` / `VastMatchesVerse`).
- [app/[unitSlug]/layout.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/[unitSlug]/layout.tsx) & [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx) — Updated return link and units subtitle.
- Internal identifiers, DB collections, env vars, GitHub repo names (`YVSApps_Data_VastMatchesVerse`), Firebase project IDs, and URLs were intentionally preserved untouched.

**2. Private Profile `Hide` / `Unhide` Workflow:**
- [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts) — Added owner-only `HIDE` and `UNHIDE` support (alongside `UNSAVE`) for `PRIVATE_PROFILE` alliance records; routed hidden private profiles strictly into the owner's `Hidden Profiles` bucket and count (`authorHiddenPrivateItems`), even with zero public primary profiles. Never mutates `seekers/{profileId}` status, visibility, ownership, biodata, photos, or documents.
- [components/seeker/MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) — Added **`Hide`** button next to **`Edit`** on private profiles in Saved Profiles (and **`Unhide`** + **`Edit`** on hidden private profiles in Hidden Profiles), routed through `ConfirmModal`; allowed private `HIDE` / `UNHIDE` without requiring a public primary profile.

**3. Modal Spacing, Sticky Matches Controls & Standardized `500px` Photos:**
- [ProfileViewModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.module.css) — Enforced one complete row-height (`4.5rem`) vertical gap **both above and below** the Profile View modal on desktop and mobile respecting safe-area insets.
- [MatchesClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.module.css) & [MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) — Wrapped `Open | Received | Sent` tabs and the filter toolbar in `.stickyControlsBar` (`position: sticky; top: 60px; z-index: 30; background-color: var(--background); border-bottom: 1px solid var(--border);`).
- [SeekerProfileView.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.module.css) — Standardized both `.photosRowCardWithPhotos` and `.photosRowModalWithPhotos` to `min-height: 500px; height: 500px;` across desktop and mobile (`.cardWithPhotos { min-height: 650px; }`), preserving `object-fit: contain` aspect ratios, arrow controls, centered empty state, and `Loading photos...` spinner.

**4. Profile Status Standardization (`VERIFIED | UNVERIFIED | IGNORED | PRIVATE`):**
- Types: [types/profile.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/profile.ts), [types/seeker.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/seeker.ts), [types/submission.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/submission.ts), [types/alliance.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/alliance.ts).
- Stores & helpers: [lib/db/profile-query-helpers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/profile-query-helpers.ts), [lib/db/firestore-seeker-submission-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-seeker-submission-store.ts), [lib/db/firestore-submission-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-submission-store.ts), [lib/db/in-memory-seeker-submission-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-seeker-submission-store.ts), [lib/db/in-memory-submission-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-submission-store.ts).
- API & services: [lib/api/unit-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-handlers.ts), [services/admin-profiles.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/admin-profiles.service.ts), [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts), [services/profile.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/profile.service.ts), [services/seeker.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/seeker.service.ts), [services/seeker-submission.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/seeker-submission.service.ts), [services/submission.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/submission.service.ts), [services/test-seed.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/test-seed.service.ts), [lib/test-data/modules.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/test-data/modules.ts), [lib/test-data/vmv1test-synthetic-profiles.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/test-data/vmv1test-synthetic-profiles.ts), [scripts/seed-vmv-test-data-cli.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/scripts/seed-vmv-test-data-cli.ts).
- UI: [components/seeker/SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx), [components/admin/AdminDashboard.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/AdminDashboard.tsx), [components/profile/ProfileWorkflowContainer.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/profile/ProfileWorkflowContainer.tsx).

**5. Unit Home Navigation Redesign:**
- [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx) — Replaced `Add Profile` / `Browse Verified Directory` / `Seeker Settings` with consistent-height **`Add Profile`** (primary purple + `Plus` icon), **`Matches`** (`Heart` icon → `${paths.matchesHref}?tab=open`), and **`Settings`** (`Settings` icon → `${paths.basePath}/settings`, no visible `Seeker` label). Also updated sign-in secondary link and branding strings.

**6. Tests Updated:**
- `tests/biodata-editor-and-file-uploads.test.tsx`, `tests/moderation-service.test.ts`, `tests/profile-service.test.ts`, `tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/submission-service.test.ts`, `tests/test-data-workflow.test.ts`, `tests/vmv1test-seed-script.test.ts`, `tests/vmv-matches-private-profiles-unitadmin.test.tsx`, `tests/vmv-matches-redesign-linkage-hidden.test.tsx`.
- Added API tests verifying private profile `HIDE` (Saved → Hidden, preserves `PRIVATE` status/visibility/`!isDeleted`) and `UNHIDE` (Hidden → Saved).

### Live Firestore Migration Executed (`vmverse-prod` / `(default)`)
- Scoped migration updated **only** `status: "UNVERIFIED"` + `updatedAt` on the **8 `PENDING` seeker docs** in `units/vmv1test_unit2026Dec22083139/seekers`. Zero `VERIFIED`, `IGNORED`, or `PRIVATE` profiles modified; zero biodata/photos/docs deleted or overwritten.
- Post-migration read-only re-scan confirmed:
  - `VERIFIED`: `12`
  - `UNVERIFIED`: `8`
  - `IGNORED`: `3`
  - `PRIVATE`: `3`
  - `migrateCount`: `0` (all remaining collections empty).

---

## Part D — Verification

All commands executed on 2026-12-24 in `c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`.

### 1. TypeScript Static Typecheck
- Earlier run caught `scripts/seed-vmv-test-data-cli.ts(393,9)` comparing `SyntheticModerationStatus` to `"PENDING"`.
- Final run (`npm.cmd run typecheck`): **PASS** — exit code `0` (`Duration: 10s`).

### 2. ESLint
- Command: `npm.cmd run lint` (`next lint`)
- Result: **PASS** — exit code `0` (pre-existing `@next/next/no-img-element` warnings only).

### 3. Automated Tests (Vitest v2.1.9)
- Run 1 (`task-787`, 8 suites): `Test Files 2 failed | 6 passed (8)`, `Tests 2 failed | 37 passed (39)` (`Duration: 7.72s`). Only failures were stale `"Pending Review"` and `"Pending"` label assertions.
- Run 2 (`task-800`, 5 suites after updating labels): `Test Files 1 failed | 4 passed (5)`, `Tests 1 failed | 29 passed (30)` (`Duration: 20.34s`).
  - `tests/seeker-onboarding.test.ts`: **11/11 passed** (`150ms`)
  - `tests/vmv-matches-redesign-linkage-hidden.test.tsx`: **1/1 passed** (`486ms`)
  - `tests/vmv-matches-private-profiles-unitadmin.test.tsx`: **3/3 passed** (`660ms`)
  - `tests/seeker-routes-and-ui.test.ts`: **8/8 passed** (`3267ms`)
  - `tests/test-data-workflow.test.ts`: 1 assertion failed on alphabetical sort order (`"REJECTED"` before `"UNVERIFIED"`).
- Run 3 (`task-806`, after fixing alphabetical sort expectation): `tests/test-data-workflow.test.ts`: **7/7 passed** (`Duration: 14.10s`).

### 4. Production Build
- Command: `npm.cmd run build` (`next build` — Next.js 15.1.11)
- Result: **PASS** — exit code `0` (`Duration: 1m51s`). Shared First Load JS: `106 kB` (`/matches`: `291 B` / `330 kB`).

### 5. Live Firestore Status Verification
- Read-only re-scan confirmed `VERIFIED: 12`, `UNVERIFIED: 8`, `IGNORED: 3`, `PRIVATE: 3`, `migrateCount: 0`.

---

## Part E — Remaining Work

1. **Deploy updated build to `vmv.yetvast.com`:** No Firestore schema/index/env changes required.
2. **Real-Device Visual QA (Desktop + Narrow Mobile):** Visually confirm sticky `Open | Received | Sent` tabs + filter row scroll offset below Navbar (note: on mobile if Navbar wraps taller than `60px`, fine-tune `.stickyControlsBar { top }` offset), `500px` photo container ergonomics on short viewports, `4.5rem` top & bottom modal gaps, Unit Home 3-button alignment, and `Vivaha Maha Vedika` / `VastMatchesVerse` branding hierarchy.
3. **Screenshots:** No screenshots were attached to this message, so visual comparison against them was not performed.
4. **Full Repository Test Run (Optional):** Run the entire Vitest suite before tagging a release. Note that `oauth-discovery.test.ts` and `vmv-github-storage-authorization.test.ts` intentionally keep their OAuth/GitHub application `"PENDING"` states (separate from profile statuses).
