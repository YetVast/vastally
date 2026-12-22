# Implementation Record: VMV — Fix Seeker Registration, Unified Profile Creation, Biodata Persistence and UnitAdmin Navigation

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Branch:** `goodmain` (based on commit `580db39` — "SEEKER REGISTRATION, UNITADMIN-CREATED SEEKERS AND STRICT UNIT-BOUND ACCESS")  
**Status:** Implemented & Verified Locally (`typecheck`, `25/25` test files / `173/173` tests, `lint`, `build`); live production deployment & Firestore smoke testing remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# VMV — FIX SEEKER REGISTRATION, UNIFIED PROFILE CREATION, BIODATA PERSISTENCE AND UNITADMIN NAVIGATION

## Objective

Fix the recently implemented Seeker registration and UnitAdmin-created profile workflows.

The current implementation has a broken transition between creating a profile and editing its biodata, duplicate profile creation interfaces, and incorrect UnitAdmin navigation.

Implement a unified profile creation experience for both authenticated Seekers and UnitAdmins, ensure correct Firestore persistence, and restrict UnitAdmin navigation to their assigned unit.

Use the supplied screenshots as visual and behavioral references.

The current implementation report is also available in the conversation. Inspect the actual repository rather than assuming everything described in that report works correctly.

## 1. First investigate the existing failure

The following production behavior has been observed:

**Scenario:**

1. UnitAdmin opens `https://vmv.yetvast.com/vmv1test`.
2. UnitAdmin sees the existing Create Bio-Data Profile component on Unit Home.
3. UnitAdmin navigates to Add Profile.
4. UnitAdmin selects Add Bride's Profile.
5. UnitAdmin enters:
   - First name
   - Surname
   - Date of birth
   - Time of birth
   - Email address
6. UnitAdmin clicks Create & Continue to Edit Bio-Data.
7. The application navigates to:

   `/vmv1test/editBioData/YVSIDEO1991Jan010747A`

8. The application displays:

   `404 — Seeker Profile Not Found`

   `No seeker profile matching ID YVSIDEO1991Jan010747A was found in vmv1test.`

### Required investigation

Trace this exact workflow through:

- Add Profile UI.
- Initial Candidate profile creation API.
- Seeker registration service.
- `vmv_seekers` persistence.
- Existing Candidate biodata persistence.
- Profile ID generation.
- Edit Bio-Data route.
- Profile retrieval service.
- Unit ownership validation.
- UnitAdmin authorization.

Identify the exact reason the generated profile ID cannot be retrieved.

Check whether:

- The creation API writes to the expected collection.
- The edit route reads from the same collection.
- The profile ID is being transformed or incorrectly generated.
- The unit ID or slug differs between creation and retrieval.
- Seeker registration is being incorrectly treated as Candidate biodata.
- The initial creation operation fails before persistence.
- The application redirects before the required database write completes.

Do not fix the 404 by weakening authorization or bypassing profile ownership validation.

**The creation and retrieval operations must use the same canonical Candidate profile ID and persistence contract.**

---

## 2. Firestore collections and data ownership

Preserve the distinction between these two collections.

### A. `vmv_seekers`

Purpose: Authenticated Seeker registration within a VMV unit.

One document represents one authenticated or pending Seeker registration per unit.

Preserve the recently implemented functionality:

- Self-registration through Yet Vast Auth.
- UnitAdmin-created pending registrations.
- Verified email identity linking.
- Canonical `yvUserId`.
- Unit-specific registration.
- `PENDING_IDENTITY`, `ACTIVE`, and `SUSPENDED` states.
- Strict unit-bound authorization.
- Registration source and creator metadata.

Do not replace or redesign this collection unnecessarily.

### B. Existing Candidate biodata collection: `seekers`

Purpose: Store Candidate biodata submitted or managed by a Seeker.

Preserve its existing schema, profile ID conventions, name index, document extraction, editing, and moderation functionality.

Do not confuse:

- Seeker registration ID.
- Candidate biodata profile ID.
- Yet Vast Auth `yvUserId`.

They represent three different identifiers.

### First-write collection creation

Firestore collections are created automatically when the first document is successfully written.

Therefore:

- Do not require manual creation of `vmv_seekers`.
- Do not require manual creation of `seekers`.
- Ensure the first registration/profile creation operation actually writes the required documents.
- Do not report successful creation until persistence succeeds.
- Ensure the configured VMV Firestore database is initialized through the existing lazy Firebase Admin registry.

When a user first enters a unit and registers, create the appropriate `vmv_seekers` registration.

When the user creates their first Candidate biodata profile, create the corresponding Candidate biodata document in the existing `seekers` collection.

Both collections must be populated through their respective application services.

Do not create a separate competing Candidate biodata collection.

---

## 3. One unified profile creation experience

There must be exactly one profile creation workflow.

The same profile creation component and form must be accessible to:

1. An authenticated Seeker.
2. An authenticated UnitAdmin.

Both must see the same profile creation UI, fields, validation, biodata editing workflow, and save behavior.

### Remove duplicate UI

Remove the old Create Bio-Data Profile component currently displayed directly on Unit Home.

The Unit Home page must not contain a second profile creation form.

Do not retain two competing profile creation entry points.

The existing Add Profile navigation option must open the single shared profile creation workflow.

### Shared form

Preserve the existing profile creation fields and functionality, including:

- Profile type selection: Bride or Groom.
- First name.
- Surname.
- Date of birth.
- Time of birth.
- Email address.
- Existing validation.
- Existing profile ID generation.
- Existing Candidate biodata detail editor.

Do not arbitrarily remove existing fields or modify the established Candidate biodata schema.

### Role-aware behavior

The shared form must identify the authenticated user and their VMV application role using trusted server-side context.

**When used by a Seeker:**

- The authenticated Seeker owns the Candidate biodata submission.
- Associate the submission with the active Seeker registration.
- Associate the submission with the active VMV unit.
- Preserve existing Seeker ownership rules.

**When used by a UnitAdmin:**

- The authenticated UnitAdmin creates the Candidate biodata profile.
- Associate the submission with the UnitAdmin's verified `yvUserId` as creator.
- Associate the Candidate with the UnitAdmin's assigned VMV unit.
- Preserve the Candidate's assigned email address.
- Keep the creator identity distinct from the Candidate identity.
- Do not accidentally register the UnitAdmin as the Candidate or Seeker.

A UnitAdmin-created Candidate profile must follow the same Candidate biodata schema and editing workflow as a Seeker-created Candidate profile.

Do not grant UnitAdmin additional permissions through Seeker registration.

---

## 4. Correct the Create & Continue to Edit Bio-Data workflow

This is the highest-priority functional fix.

When the user clicks:

**Create & Continue to Edit Bio-Data**

The backend must perform the following operations in the correct order.

### Step 1 — Authentication and authorization

- Verify the Yet Vast Auth session.
- Resolve the canonical `yvUserId`.
- Resolve the current VMV unit.
- Verify the unit is active.
- Resolve the actual application role.
- Verify Seeker or UnitAdmin authorization.
- Verify UnitAdmin assignment where applicable.

### Step 2 — Seeker registration

For a Seeker:

- Retrieve the existing active `vmv_seekers` registration.
- Create it first if registration is not yet present and the registration rules permit it.

For a UnitAdmin:

- Validate the UnitAdmin's assigned unit.
- Preserve the UnitAdmin as the creator.
- Do not create a Seeker registration for the UnitAdmin merely because they are creating a Candidate profile.

### Step 3 — Candidate biodata creation

- Validate all initial Candidate details.
- Generate the canonical Candidate profile ID.
- Persist the Candidate record in the existing `seekers` collection.
- Preserve existing name-index and duplicate-detection behavior.
- Associate the Candidate record with the correct unit.
- Associate the correct owner/creator identity.
- Preserve the assigned email.
- Ensure the write completes successfully before redirecting.

### Step 4 — Navigate to the editor

After successful persistence, redirect to the existing edit route using the exact saved Candidate profile ID.

Example:

`/vmv1test/editBioData/YVSIDEO1991Jan010747A`

The edit page must retrieve the exact document created in Step 3.

It must not search for the Candidate ID in `vmv_seekers`.

### Step 5 — Edit and save

The Candidate biodata editor must:

- Load the saved Candidate record.
- Display previously entered information.
- Allow adding, editing and deleting permitted biodata details.
- Preserve existing custom biodata fields.
- Save changes to the correct Candidate record.
- Enforce unit ownership and creator/owner authorization.
- Preserve existing extraction and document-upload functionality.

### Failure handling

If any required persistence operation fails:

- Do not redirect to the editor.
- Do not display a success message.
- Return a meaningful error.
- Preserve entered form values where possible.
- Prevent duplicate Candidate creation on retry.
- Provide an explicit retry path.

Use idempotency or an equivalent reliable mechanism to prevent duplicate Candidate records when users retry after network failures.

Do not silently create fake success using in-memory fallback in production.

---

## 5. UnitAdmin navigation redesign

The current UnitAdmin navbar contains unnecessary options and is visually inconsistent.

For users authenticated as `UNIT_ADMIN`, the navbar must contain exactly three navigation options:

<escape>1.</escape> **Unit Dashboard**

<escape>2.</escape> **Unit Settings**

<escape>3.</escape> **Add Profile**

### Navigation behavior

| Navbar option | Intended destination |
|---|---|
| Unit Dashboard | Assigned unit's dashboard/home |
| Unit Settings | Assigned unit's settings |
| Add Profile | Shared Candidate profile creation workflow |

Use the existing route structure where possible.

All destinations must remain within the assigned unit namespace.

Example:

`https://vmv.yetvast.com/vmv1test`

Unit-specific routes may follow the existing pattern:

- `/vmv1test`
- `/vmv1test/settings`
- `/vmv1test/addprofile`

Do not introduce duplicate routes if equivalent routes already exist.

### Remove from UnitAdmin navbar

Remove these options for UnitAdmin:

- Units
- Public Feed
- Any platform-wide navigation.
- Any unrelated Seeker-only navigation.
- Any navigation to another unit.
- Any unnecessary duplicate UnitAdmin dashboard link.

The three required options must be the only primary navigation items visible to UnitAdmin.

### Visual cleanup

Redesign the UnitAdmin navbar to have:

- Consistent vertical alignment.
- Consistent spacing between navigation items.
- Properly sized navigation labels.
- Clear active-page indication.
- Consistent logo and unit-name alignment.
- Properly aligned authenticated-user/role indicator.
- No overlapping elements.
- No unnecessary gaps.
- Responsive behavior on smaller screens.
- Consistent use of existing VMV design tokens.

Use CSS Modules.

Do not introduce Tailwind CSS or a new visual design system.

### Role-specific navigation

Implement role-aware navigation without breaking other roles.

**UNIT_ADMIN:**
- Unit Dashboard
- Unit Settings
- Add Profile

**SEEKER:**
Preserve the intended Seeker-facing navigation and unit-bound restrictions.

**VMV_ADMIN:**
Preserve existing VMV Admin navigation and administrative functionality.

Do not make all roles share the UnitAdmin navbar.

---

## 6. Strict UnitAdmin route restriction

A UnitAdmin must operate only within their assigned VMV unit.

Example:

`https://vmv.yetvast.com/vmv1test`

The UnitAdmin must not be able to navigate to another unit or access platform-wide VMV administrative surfaces through the UnitAdmin session.

Requirements:

- Validate UnitAdmin assignment server-side.
- Validate the requested unit on every protected page.
- Validate the requested unit on every protected API.
- Prevent access to another unit by changing the URL.
- Prevent access to `/vmv-admin` as UnitAdmin.
- Prevent access to another unit's settings.
- Prevent cross-unit Candidate profile editing.
- Prevent cross-unit Seeker registration management.
- Preserve existing UnitAdmin multi-unit assignment behavior where a UnitAdmin has multiple assigned units, but require an explicit authorized unit context when switching.

The restriction must be enforced server-side, not just through navbar visibility.

Do not modify Yet Vast Auth session behavior.

---

## 7. Preserve existing functionality

The implementation must not regress:

- Yet Vast Auth authentication.
- `vmv_seekers` self-registration.
- UnitAdmin-created Seeker registrations.
- Verified email identity linking.
- Unit-bound Seeker sessions.
- VMV Admin unit management.
- UnitAdmin assignments embedded in `vmv_units`.
- Candidate profile creation.
- Candidate biodata editing.
- Bride/Groom profile direction.
- PDF/image upload.
- OCR and biodata extraction.
- Candidate moderation.
- Public verified-profile feed.
- GitHub storage integration.
- Existing Firestore isolation.

Do not modify the `vmv_units` schema.

Do not modify Yet Vast Auth.

Do not merge the Seeker and Candidate data models.

---

## 8. Tests and regression protection

Add or update tests for the following scenarios.

### Registration and persistence

- First Seeker registration creates `vmv_seekers` document.
- First Candidate profile creation creates a document in `seekers`.
- Existing registration is retrieved on subsequent login.
- Both collections use their respective correct schemas.
- Firestore unavailability returns an explicit error.
- No production in-memory success fallback.

### Candidate profile creation

- Seeker can create a Candidate profile.
- UnitAdmin can create a Candidate profile.
- Both use the same shared form.
- Both follow the same Candidate persistence contract.
- UnitAdmin creator identity is preserved.
- Seeker ownership is preserved.
- Correct unit ID and slug are persisted.
- Correct Candidate profile ID is returned.
- The edit route retrieves the exact newly created profile.
- No false 404 after successful creation.
- Duplicate submission does not create duplicate profiles.
- Existing edit-biodata tests continue passing.

### UI

- Unit Home no longer displays the duplicate Create Bio-Data Profile component.
- Only one shared profile creation component exists.
- Both Seeker and UnitAdmin can access it.
- Form behavior is consistent across roles.

### UnitAdmin navigation

- Exactly three primary options are displayed.
- Unit Dashboard navigates to the assigned unit.
- Unit Settings navigates within the assigned unit.
- Add Profile opens the shared profile creation form.
- Units, Public Feed and unrelated options are absent.
- Active navigation state works correctly.
- Responsive navbar layout works.
- Direct URL navigation to unauthorized routes is rejected.

### Role regression

- VMV Admin navbar remains unchanged.
- Seeker navbar remains correct.
- UnitAdmin navbar is restricted to its three options.
- UnitAdmin cannot access VMV Admin APIs.
- Seeker cannot access UnitAdmin APIs.

---

## 9. Documentation

Update:

- VMV architecture documentation.
- Seeker/Candidate data model documentation.
- UnitAdmin authorization documentation.
- Relevant implementation status documentation.

Create a dated implementation record under `docs/implementation/`.

Record:

- Root cause of the 404.
- Corrected persistence flow.
- `vmv_seekers` versus `seekers` responsibilities.
- Unified profile creation behavior.
- UnitAdmin creator ownership.
- Navbar changes.
- Route restrictions.
- Firestore rules/index changes, if any.
- Tests and exact results.
- Deployment requirements.

---

## 10. Required final implementation report

Report:

1. Exact root cause of the Seeker Profile Not Found error.
2. Exact files responsible for the failure.
3. Changes to Seeker registration persistence.
4. Changes to Candidate biodata persistence.
5. Confirmation that both registration methods work.
6. Confirmation that one shared profile creation workflow is used.
7. Confirmation that duplicate Unit Home form is removed.
8. Confirmation that UnitAdmin sees exactly three navbar options.
9. Confirmation of UnitAdmin unit-level route enforcement.
10. Files created, modified and deleted.
11. Firestore collection/rules/index changes.
12. Automated test results.
13. Typecheck, lint and production build results.
14. Production deployment requirements.
15. Remaining issues.

Do not claim production verification based only on local tests.

---

## NON-NEGOTIABLE REQUIREMENTS

- Fix the actual 404 root cause, not just the error page.
- Create Firestore documents through successful first writes; do not require manual collection creation.
- Preserve `vmv_seekers` as the Seeker registration collection.
- Preserve `seekers` as the Candidate biodata collection.
- Do not confuse Seeker ID with Candidate profile ID.
- Have exactly one shared Candidate profile creation workflow.
- Remove the duplicate Create Bio-Data Profile component from Unit Home.
- Both Seekers and UnitAdmins must use the same profile creation and editing experience.
- UnitAdmin must see exactly three primary navbar options: Unit Dashboard, Unit Settings and Add Profile.
- Enforce unit isolation on the server.
- Do not modify Yet Vast Auth or the existing `vmv_units` implementation.
- Do not introduce Firebase Authentication.
- Do not regress VMV Admin, UnitAdmin or Seeker functionality.

Implement the smallest coherent fix. Inspect existing source and tests before changing code. Preserve all working functionality.
````

---

## Part B — Initial Repository Findings (Exact Root Cause of the 404)

Tracing `https://vmv.yetvast.com/vmv1test` → Add Profile → `POST /api/units/vmv1test/seekers` → `/vmv1test/editBioData/YVSIDEO1991Jan010747A` exposed **four concrete bugs**:

1. **Silent in-memory fallback in production ([lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts)):**
   - `hasFirebase()` checked ONLY legacy `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` (or `GOOGLE_APPLICATION_CREDENTIALS`), ignoring `VMV_FIREBASE_*`.
   - When running in production with only `VMV_FIREBASE_*` configured, `resolveBackend()` returned `"memory"`.
   - Additionally, `createStore()` caught any Firestore initialization failure and silently fell back to `InMemorySeekerStore()` in production.
   - As a result, `POST /api/units/vmv1test/seekers` returned `201 Created` after writing `YVSIDEO1991Jan010747A` only to ephemeral Function Instance A memory; the subsequent `GET /vmv1test/editBioData/YVSIDEO1991Jan010747A` hit Function Instance B (or a cold start) with an empty in-memory store and returned `404 — Seeker Profile Not Found`, with zero documents written to Firestore.
2. **Wrong Firebase Admin app binding ([lib/db/firebase-registry.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firebase-registry.ts)):**
   - `resolveUnitFirestoreBinding()` unconditionally called `getDefaultFirestore()` (reading legacy `FIREBASE_*`) instead of reusing `getVmvFirestore()` (`vmv-control-plane` app configured via `VMV_FIREBASE_*`).
3. **Duplicate profile creation UI on Unit Home ([lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx)):**
   - `renderUnitHomePage()` rendered `<ProfileWorkflowContainer>` (the legacy `Create Bio-Data Profile` form) directly on Unit Home alongside the `/<unitSlug>/addprofile` shared `AddProfileForm`.
4. **Navbar & cross-unit `UNIT_ADMIN` gaps ([components/layout/Navbar.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/Navbar.tsx), [lib/api/unit-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-auth.ts), [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx)):**
   - `UNIT_ADMIN` saw 6 links on `/<unitSlug>` (`Units`, `Unit Home`, `Public Feed`, `Add Profile`, `Settings`, `UnitAdmin`) and 4 links on `/unitadmin`.
   - Navigating as an assigned `UNIT_ADMIN` of Unit A to unassigned Unit B was not rejected with `403` at the layout/API boundary and fell through toward Seeker registration checks.
5. **Additional resilience gaps:**
   - `SeekerRecord` lacked `unitId`, `unitSlug`, and `idempotencyKey`.
   - `FirestoreSeekerStore.listSeekers()` used `.where("isDeleted", "==", false).orderBy("createdAt", "desc")`, requiring an undeployed composite index on fresh projects.
   - `FirestoreSeekerStore` did not wrap gRPC/Firestore errors into `503 FIRESTORE_UNAVAILABLE`.

*Note on supplied screenshots:* No image files were attached to this message; layout cleanup was implemented cleanly using the existing VMV CSS Modules and canonical design tokens in `lib/tokens/tokens.css`.

---

## Part C — Implementation Report

### 1. Firestore Persistence & Fail-Closed Production Binding
- `lib/db/firebase-registry.ts`: updated `resolveUnitFirestoreBinding()` to use `getVmvFirestore()` (`vmv-control-plane` app configured via `VMV_FIREBASE_*`) whenever `hasVmvFirebaseConfig()` is true; preserves `units/{unitId}/` subcollection prefix for non-legacy units (preventing cross-unit ID collisions on identical Candidate names) and root `seekers` / `seeker_name_index` for legacy `vastalliance`.
- `lib/db/index.ts`: added `hasUnitDataPlaneFirebaseConfig()` (`hasVmvFirebaseConfig() || hasFirebase()`); updated `resolveBackend()` and `createStore()` to fail closed with `503 FIRESTORE_UNAVAILABLE` in production whenever Firestore is unconfigured or fails to initialize (zero silent in-memory fallback); included `hasVmvFirebaseConfig()` in the `getUnitDataPlane` cache fingerprint.
- `firestore.rules`: explicitly added `match /units/{unitId}/{document=**} { allow read, write: if false; }`.

### 2. Candidate Biodata Ownership, Idempotency & Error Handling
- `types/seeker.ts`: added optional `unitId`, `unitSlug`, and `idempotencyKey` fields to `SeekerRecord` and `idempotencyKey` to `CreateSeekerRecordInput`.
- `lib/db/seeker-types.ts`, `lib/db/firestore-seeker-store.ts`, `lib/db/in-memory-seeker-store.ts`, `lib/db/local-file-db.ts`: added transactional `idempotencyKey` deduplication inside `createSeekerAtomic()`, wrapped gRPC/Firestore errors into `503 FIRESTORE_UNAVAILABLE`, and removed `.orderBy("createdAt", "desc")` from `FirestoreSeekerStore.listSeekers()` (sorting in memory instead).
- `services/seeker.service.ts`: attaches server-resolved `unitId`, `unitSlug`, and validated `idempotencyKey` on creation (preserving `ownerUserId` vs `createdByUserId` separation) and rejects cross-unit access in `getSeekerForEdit()` (`404` if `existing.unitId !== unit.unitId`).
- `lib/api/unit-handlers.ts`: forwards optional `idempotencyKey`, returns `200 { seeker, deduplicated: true }` on retry or `201 { seeker }` on creation, and exposes `err.code` on errors (`503 FIRESTORE_UNAVAILABLE`).

### 3. Unified Profile Creation & Removal of Duplicate Unit Home Form
- `lib/vmv/unit-pages.tsx`:
  - Removed `<ProfileWorkflowContainer>` (`Create Bio-Data Profile`) from `renderUnitHomePage()`.
  - Assigned `UNIT_ADMIN` (and `VMV_ADMIN`) visiting `/<unitSlug>` now see `<AdminDashboard>` directly with `settingsHref="/<unitSlug>/settings"` and `addProfileHref="/<unitSlug>/addprofile"`.
  - Authenticated `SEEKER` visiting `/<unitSlug>` sees a clean unit home card with a single **Add Profile** link (`/<unitSlug>/addprofile`), their pending submission banner if any, directory profile summary if any, and their existing Candidate biodata profiles (`Edit Bio-Data →`).
  - `renderUnitSettingsPage()` now renders `<UnitEditorForm>` directly inside `/<unitSlug>/settings` for assigned `UNIT_ADMIN` (and `VMV_ADMIN`), reusing the existing unit editor without creating duplicate routes.
- `components/add-profile/AddProfileForm.tsx`: added retry-safe `idempotencyKeyRef` (reset when identity fields change), safe JSON error parsing, preserved form values on error, and strict redirect only after confirmed persistence returns `seeker.seekerUniqueId`.

### 4. Redesigned UnitAdmin Navbar & Strict UnitAdmin Route Isolation
- `components/layout/Navbar.tsx` & `components/layout/Navbar.module.css`:
  - When `effectivePlatformRole === "UNIT_ADMIN"` (not `VMV_ADMIN`), renders a 3-column CSS Grid (`.unitAdminContainer`), displaying the assigned unit brand left, **exactly three** centered primary options (`Unit Dashboard` → `/<unitSlug>`, `Unit Settings` → `/<unitSlug>/settings`, `Add Profile` → `/<unitSlug>/addprofile`), and the user/role badge right. Removes `Units`, `Public Feed`, `/unitadmin` duplicate, and any other-unit links. Responsive wrapping kicks in below `860px`.
  - `VMV_ADMIN` and `SEEKER` navbars remain intact.
- `app/unitadmin/page.tsx`: uses `/<unitSlug>/settings` as `settingsHref` for non-legacy units.
- `app/layout.tsx`: resolves `assignedUnits` via `resolveUnitById` fallback when not in `activeUnits`.
- Server-side `UNIT_ADMIN` isolation:
  - `app/[unitSlug]/layout.tsx` & `lib/vmv/unit-pages.tsx`: unassigned `UNIT_ADMIN` receives `403 AdminUnauthorizedCard` (never auto-converted into a Seeker on another unit).
  - `lib/api/unit-auth.ts`: `resolveUnitForPublicApi()` and `resolveUnitSeekerApi()` reject unassigned `UNIT_ADMIN` with `403 CROSS_UNIT_ACCESS_DENIED`.
  - `app/api/units/[unitSlug]/seeker/enter/route.ts` & `register/route.ts`: reject unassigned `UNIT_ADMIN` from entering or registering as a Seeker in another unit.

### 5. Exact Files Created, Modified, and Removed

**Created (2 files):**
- `tests/vmv-unified-profile-and-unitadmin.test.tsx`
- `docs/implementation/2026-12-22-vmv-unified-profile-biodata-unitadmin-nav.md`

**Modified (25 files):**
- `app/[unitSlug]/layout.tsx`
- `app/api/units/[unitSlug]/seeker/enter/route.ts`
- `app/api/units/[unitSlug]/seeker/register/route.ts`
- `app/layout.tsx`
- `app/unitadmin/page.tsx`
- `components/add-profile/AddProfileForm.tsx`
- `components/layout/Navbar.module.css`
- `components/layout/Navbar.tsx`
- `firestore.rules`
- `lib/api/unit-auth.ts`
- `lib/api/unit-handlers.ts`
- `lib/db/firebase-registry.ts`
- `lib/db/firestore-seeker-store.ts`
- `lib/db/in-memory-seeker-store.ts`
- `lib/db/index.ts`
- `lib/db/local-file-db.ts`
- `lib/db/seeker-types.ts`
- `lib/vmv/unit-pages.tsx`
- `services/seeker.service.ts`
- `types/seeker.ts`
- `tests/multi-unit-isolation.test.ts`
- `docs/architecture/ARCHITECTURE.md`
- `docs/data/PROFILE_DATA_MODEL.md`
- `docs/security/AUTHORIZATION_AND_SECURITY.md`
- `docs/implementation/IMPLEMENTATION_STATUS.md`

**Removed:** None.

---

## Part D — Verification

All checks ran locally via `npm.cmd`:
- **TypeScript (`npm.cmd run typecheck`):** Passed with `0` errors.
- **Automated Tests (`npm.cmd test`):**
  ```text
  Test Files  25 passed (25)
       Tests  173 passed (173)
    Start at  19:31:35
    Duration  18.20s (transform 24.69s, setup 0ms, collect 119.74s, tests 28.85s, environment 17ms, prepare 18.13s)
  ```
- **Lint (`npm.cmd run lint`):** Passed with `0` errors (`7` pre-existing `@next/next/no-img-element` warnings).
- **Production Build (`npm.cmd run build`):** `✓ Compiled successfully` (exit code `0`).
- **Format check:** No `format:check` script exists in `package.json`.

**Local vs. Live Verification:** All tests above executed locally (including an RSA-key test proving `resolveUnitFirestoreBinding()` initializes the named `vmv-control-plane` app instead of `[DEFAULT]`, and production fail-closed checks without Firebase credentials). Live Cloud Firestore writes on `https://vmv.yetvast.com` have **not** yet been verified after deployment.

---

## Part E — Remaining Work

1. Deploy this commit to production (`https://vmv.yetvast.com`) and verify `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, and `VMV_FIREBASE_PRIVATE_KEY` (or `VMV_FIREBASE_PROJECT_ID` + `GOOGLE_APPLICATION_CREDENTIALS`) are configured in the production environment.
2. Deploy updated `firestore.rules` (now explicitly covering `/units/{unitId}/{document=**}`) and `firestore.indexes.json`.
3. Smoke-test in production:
   - Enter `/vmv1test` as UnitAdmin → verify navbar shows strictly **Unit Dashboard**, **Unit Settings**, **Add Profile**.
   - Verify Unit Home displays the UnitAdmin Dashboard with no duplicate `Create Bio-Data Profile` form.
   - Click **Add Profile** → create a Bride/Groom profile → verify Firestore writes `units/{unitId}/seekers/{seekerUniqueId}` and `units/{unitId}/seeker_name_index/{hash}` and `/vmv1test/editBioData/{seekerUniqueId}` loads cleanly without `404`.
   - Enter `/vmv1test` as a Seeker → verify `vmv_seekers` doc is created/linked and **Add Profile** creates a Seeker-owned Candidate record editable at `/vmv1test/editBioData/{seekerUniqueId}`.
   - Verify UnitAdmin cannot navigate to unassigned unit slugs or `/vmv-admin` (`403`).
4. Note: `units/{unitId}/seekers` subcollection layout is preserved for non-legacy units so identical Candidate names in different units never collide on `seekerUniqueId` or `seeker_name_index`. Legacy `vastalliance` continues using root `seekers` and `seeker_name_index`.
