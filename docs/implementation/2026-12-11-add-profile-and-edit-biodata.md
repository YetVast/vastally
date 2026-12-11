# Implementation Record — Dedicated Add Profile Flow & Edit Bio-Data Handoff

**Date:** 2026-12-11  
**Product:** VastAlliance (`vastally`)  
**Scope:** Dedicated `/addprofile` Route, Shared Admin/Seeker Add Profile Flow, Admin-Managed Selection Images with Emoji Defaults, Dynamic Date/Time Bounds, Transactional `seekers` Creation & Duplicate Name Protection, Admin Contact Phone Setting, and Access-Controlled `/editBioData/{seekerUniqueId}` Handoff  
**Status:** Implemented & Verified (Vitest, `tsc --noEmit`, `next lint`, `next build` passing; live GCP/OAuth/browser session testing not executed locally)

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

````markdown
Implement a dedicated **Add Profile** flow in the VastAlliance application.

## Which instructions to follow

- Treat the feature requirements below as the product requirements.
- The attached screenshot is a visual reference to the existing Admin Dashboard and its current “Add Profile as Admin” modal. Use it to understand the current experience; its existing form fields and Close button are not requirements to retain.
- Follow the repository’s `AGENTS.md` instructions. Treat any synced files under `sources/` as read-only reference material; do not edit, rename, move, or delete them.
- Before changing code, inspect the application’s framework, routes, authentication and admin-role checks, Firebase setup and Firestore security rules, existing seeker/profile schema, image storage, and the established edit-bio-data format. Reuse the project’s conventions and existing design.

## 1. Dedicated route and shared flow

- Replace the Admin Dashboard’s add-profile modal with navigation to `/addprofile`.
- Build a standalone, responsive page. Do not show a Close button; the existing navbar is sufficient for navigation.
- Use one shared add-profile flow for admins and seekers through submission.
- Set the page title based on the signed-in user:
  - **Add Profile as Admin**
  - **Add Profile as Seeker**
- Determine the role from the application’s existing authenticated session and admin authorization. Do not trust a client-provided role.

## 2. Choose the profile type first

- Start with a required choice between **Add Bride’s profile** and **Add Groom’s profile**.
- Show both choices as prominent selectable cards or tiles, with a clear selected state.
- Show an image for each choice. Provide default woman and man emoji visuals when no custom image is configured.
- Let admins upload or replace the images used for these choices. Keep image management admin-only and persist the configuration using the project’s existing image-storage approach (Firebase Storage if that is already used). Seekers see the configured images but cannot change them.
- Do not silently infer Bride or Groom from the signed-in user. Require a valid selection before submission.

## 3. Required initial details

After a profile type is selected, show these required fields:

- First name
- Surname
- Date of birth
- Time of birth

Default the date and time to **January 1, 1991 at 7:47 AM**.

Allow a birth date from **August 15, 1947 through January 1 of the year that is 18 years before the current calendar year, inclusive**. On the minimum date, do not allow a time earlier than **10:43 PM**. On the maximum date, allow the full day. Calculate the maximum dynamically; do not hard-code a year. Use the app’s existing timezone and date/time conventions, and avoid shifting the entered birth time through UTC conversion.

When an admin creates a seeker profile, also require the seeker’s email address. Store the admin who created the record separately from the seeker identity and profile owner. When a seeker creates their own profile, derive ownership from the current authenticated session; do not let them claim another person’s identity through an editable email field.

Validate required fields and sensible name/email formats. Keep field-level errors clear and accessible.

## 4. Firestore creation and seeker ID

On submission:

- Create the seeker record in the project’s Firestore `seekers` collection, following the existing schema and Firebase conventions.
- Show a clear loading state until the write completes. Disable repeat submission while it is pending. Show a recoverable error if the write fails, and do not navigate as if it succeeded.
- Give each record a unique ID made from the first seven letters of the seeker’s full name with spaces removed, followed by the birth date and time formatted as `YYYYmmmDDHHMMA/P` (for example, `1991Jan010747A` for January 1, 1991 at 7:47 AM). Use the project’s existing casing convention for the name portion.
- Keep the Firestore document ID and the ID used in routes consistent. Never overwrite a different seeker record if an ID collision occurs; preserve the requested ID format as the base and add the smallest necessary disambiguating suffix only in that collision case.
- Store the selected Bride/Groom profile type, normalized name and surname, birth date/time, profile owner identity, and creation metadata using the existing schema. For admin-created profiles, store the admin creator and intended seeker owner separately. Use the authenticated UID or the project’s equivalent stable account ID as the primary ownership key; store the normalized email or YetVast identity as appropriate.

## 5. Prevent duplicate names

Before creating a record, check for an existing seeker with the same normalized first-name and surname combination. Normalize by trimming whitespace and comparing without case sensitivity. Make the duplicate check safe against simultaneous submissions using the project’s Firestore capabilities; do not rely only on a client-side check.

If a match exists:

- **Admin:** show that the seeker profile already exists and provide a working link to edit that existing profile at `/editBioData/{seekerUniqueId}`.
- **Seeker:** show that the seeker profile already exists and display the configured admin contact phone number with a “Contact admin” message. Read the number from the app’s existing contact/settings source; do not invent or hard-code a number. If the app has no such setting, make it configurable in the appropriate admin-managed settings.

Do not create a second profile when a duplicate is detected.

## 6. Access control and handoff to bio-data editing

After a successful Firestore write, redirect to:

`/editBioData/{seekerUniqueId}`

Protect the route and its underlying data in both the UI and Firestore security rules or the app’s trusted backend:

- An authenticated admin may edit according to the project’s existing admin authorization.
- A seeker may edit only the profile linked to their current authenticated UID or the project’s existing verified Gmail/YetVast identity.
- Do not treat a hidden UI control or an email string supplied by the browser as sufficient authorization.

Use the previously established edit-bio-data format and existing profile fields. Inspect the app and its project materials for that format and reuse it; do not invent a new bio-data schema if one already exists. The new flow creates the minimum identity record first, then hands the user into that established bio-data editing experience.

## Completion criteria

The work is complete when the dashboard’s Add Profile action opens `/addprofile`; both roles use the same initial flow with role-appropriate title and identity handling; the profile type and required details are collected; custom images are admin-managed with emoji defaults; duplicate names are handled with the correct role-specific guidance; a successful save creates a uniquely identified Firestore seeker and opens its protected edit page.
````

### Supplementary Context Confirmed During Inspection
- Checked workspace root for `AGENTS.md` and `sources/`: neither file/directory exists in `vastally`.
- Observed pre-existing `npm.ps1` execution policy restriction on Windows PowerShell; executed Node npm scripts via `npm.cmd`.

### Supplementary Follow-Up Prompt (UI Refinement on `/addprofile`)
```text
Make these UI changes to the existing `/addprofile` page only. Keep the current submission flow and backend behavior.

- After Bride or Groom is selected, collapse the profile-type cards into a compact row showing the selected Bride/Groom label and its icon or image. Let the user reopen the choice and switch it.
- Remove the Bride/Groom image upload controls and upload functionality from this page. Keep the existing images or emoji as display-only visuals.
- Combine date and time of birth into one “Date & time of birth” component. Show an explicit AM/PM choice in the time control, with the existing default of **7:47 AM**. Preserve the current date and time limits.
- Change “Seeker’s email address” to **“Email address.”** In all visible `/addprofile` text, refer to the person as Bride or Groom; remove “seeker” and “candidate” wording.
- Keep the existing route, validation, role behavior, duplicate handling, Firestore submission, and edit-page handoff unchanged.

Use the screenshot as a reference to the current UI. Treat the pasted text as implementation history, not as additional feature requirements.
```

---

## Part B — Initial Repository Findings

1. **Framework, Styling & Layout:**
   - Next.js 15.1.11 App Router, React 19, TypeScript 5.6, pure CSS Modules (`*.module.css`) with YVS tokens in `lib/tokens/tokens.css` (no Tailwind).
   - Shared navigation lives in `components/layout/Navbar.tsx` rendered inside `app/layout.tsx`.
2. **Authentication & Admin Role Resolution:**
   - Central Google OAuth via `@yetvast/auth/server` creates a host-bound HMAC-SHA256 session cookie (`yv_alliance_session` in `lib/auth/session.ts`).
   - `getSessionUser()` returns `VastSessionUser` (`yvUserId`, `role: "ADMIN" | "MATCH_SEEKER"`, `displayName`, `email`, `provider: "google"`, `authenticatedAt`).
   - `lib/auth/rbac.ts` resolves `"ADMIN"` vs `"MATCH_SEEKER"` strictly server-side using `YETVAST_APP_ADMIN_USER_IDS` (`assertAuthenticated`, `assertAdmin`).
3. **Database & Security Rules:**
   - `firestore.rules` closes all direct client-side Firestore reads and writes (`allow read, write: if false;`). All reads/writes occur via Firebase Admin SDK (`lib/db/firestore-*.ts`) with `InMemory*Store` adapters (`lib/db/index.ts`) for local development and Vitest.
   - Existing collections: `profiles`, `document_submissions`, `seeker_submissions`, `notifications`, `admin_notifications`, `app_config/vastalliance_config`, `app_integrations/github_storage`. No `seekers` collection or `/addprofile` or `/editBioData/[seekerUniqueId]` routes existed prior to this change.
4. **Admin Dashboard Modal:**
   - `components/admin/AdminDashboard.tsx` previously opened an inline modal (`showAddModal`) titled `"Add Profile as Admin"` with a `"Close"` button and `ProfileForm`.
5. **Image Storage & Config Settings:**
   - `app_config/vastalliance_config` (`services/admin-config.service.ts`, `app/admin/settings/AdminSettingsForm.tsx`) stored `brideSelectionImageUrl` / `groomSelectionImageUrl` via `uploadConfigImageToGitHub` (`@yetvast/github-storage`), while `lib/storage/index.ts` (`FirebasePrivateDocumentStorage` / `LocalPrivateDocumentStorage`) handled general file persistence.
   - `VastAllianceConfig` did not yet store an admin contact phone number (`adminContactPhone`).
6. **Established Edit-Bio-Data Format & Date/Time Conventions:**
   - `types/biodata.ts`, `types/profile.ts`, `components/document/BiodataReviewEditor.tsx`, `components/document/BiodataPreview.tsx`, `lib/document-processing/mapping/schemaMapper.ts`, and `lib/document-processing/mapping/biodataOrdering.ts` establish the 5-section structured bio-data format (`Candidate Details`, `Employment Details`, `Education Details`, `Family Details`, `Contact Details`), native `<input type="date">` / `<input type="time">`, `@dnd-kit` ordering, and `ProfileDetailItem[]` projection.
   - `lib/document-processing/normalization/dateNormalizer.ts` and `lib/profile-id/generator.ts` parse dates/times without UTC shifting and uppercase normalized name prefixes.

---

## Part C — Implementation Report

### Files Created
- `lib/seeker/profile.ts` — Pure normalization (`normalizeNameSegment`, `buildNormalizedSeekerNameKey`), dynamic birth-date bounds (`getBirthDateBounds` from `1947-08-15` at `22:43` through `Jan 1` of `currentYear - 18`), 12-hour/24-hour conversion helpers (`parse24HourTo12HourParts`, `to24HourFrom12HourParts`), zero-UTC birth timestamp formatting (`formatSeekerBirthTimestamp`, `generateSeekerBaseId` as `{NAME7}{YYYYmmmDDHHMMA/P}`), validation (`validateAddProfileInput` with `"Email address is required."` / `"Please enter a valid email address."`), initial `StructuredBiodata` builder (`buildInitialSeekerBiodata`), `ProfileDetailItem[]` projection (`projectDetailsFromBiodata`), and access guard (`canUserAccessSeeker`).
- `lib/db/seeker-types.ts` — `ISeekerStore` repository interface and `CreateSeekerAtomicResult`.
- `lib/db/firestore-seeker-store.ts` — `FirestoreSeekerStore` targeting Firestore `seekers` and `seeker_name_index` inside `db.runTransaction` for concurrency-safe duplicate-name prevention and collision-safe ID allocation (appending `2`, `3`, ... only when a base ID collision occurs), plus `claimOwnerUserId`.
- `lib/db/in-memory-seeker-store.ts` — `InMemorySeekerStore` with promise-mutex serialization matching the exact transactional duplicate/collision semantics for local dev and tests.
- `services/seeker.service.ts` — `SeekerService` (`createSeeker`, `getSeekerForEdit`, `updateSeekerBiodata`, `listSeekers`, `listOwnSeekers`) and `SeekerDuplicateError` (conflict message `"A profile with this name already exists."`).
- `app/api/seekers/route.ts` — `GET` and `POST /api/seekers` enforcing `getSessionUser()`, server-side role resolution, ownership separation, and role-specific `409 DUPLICATE_SEEKER_NAME` responses.
- `app/api/seekers/[seekerUniqueId]/route.ts` — `GET` and `PUT /api/seekers/[seekerUniqueId]` enforcing admin/owner access control and `validateBiodata`.
- `app/api/admin/seekers/route.ts` — Admin-only `GET /api/admin/seekers` listing active `seekers` records.
- `app/api/config/image/route.ts` — Authenticated `GET /api/config/image?slot=bride|groom` serving selection images persisted via Firebase Storage / `IDocumentStorage` fallback.
- `components/add-profile/AddProfileForm.module.css` & `components/add-profile/AddProfileForm.tsx` — Standalone responsive Add Profile form (updated per follow-up UI specification):
  - Role-based title (`Add Profile as Admin` for admins; `Add Profile` with `Personal Account` pill for non-admin signed-in users), no Close button, and all visible `"seeker"` / `"candidate"` wording removed in favor of Bride/Groom terminology.
  - Selectable `Add Bride’s profile` / `Add Groom’s profile` cards with display-only configured images or woman/man emoji defaults; upon selection, the cards collapse into a compact `selected-profile-type-bar` row displaying the selected label and visual with a `Change` button to reopen selection; all image upload controls were removed from `/addprofile` (remaining managed only in `/admin/settings`).
  - Combined `Date & time of birth` `<fieldset>` combining `Date`, `birthHour` (`1..12`), `birthMinute` (`00..59`), and explicit `AM`/`PM` toggle buttons defaulted to `1991-01-01` and `7:47 AM`, preserving dynamic bounds (`1947-08-15` at `22:43` through `Jan 1` of `currentYear - 18`).
  - Admin-only `Email address` field, accessible field-level errors, pending state, recoverable errors, role-specific duplicate conflict panels (`Bride profile already exists` / `Groom profile already exists`), and redirect to `/editBioData/{seekerUniqueId}`.
- `app/addprofile/page.tsx` — Server Component loading session and public config (`brideSelectionImageUrl`, `groomSelectionImageUrl`, `adminContactPhone`).
- `components/biodata/EditSeekerBiodataClient.tsx` & `app/editBioData/[seekerUniqueId]/page.tsx` — Access-controlled Server Component (`403` / `404` / redirect) handing `seeker.biodata` directly into `BiodataReviewEditor`.
- `tests/add-profile-and-edit-biodata.test.ts` — 8 unit + SSR test suites covering ID formatting, dynamic DOB/TOB bounds, 12-hour/24-hour time conversion, collision disambiguation, concurrent duplicate protection, role/ownership separation, access control on `/editBioData/[seekerUniqueId]` & `/api/seekers/[id]`, admin image & phone config persistence, and SSR rendering of `/addprofile` (including collapsed bar, absent upload controls, `Date & time of birth` AM/PM UI, `"Email address"` label, and absence of `\b(seeker|candidate)\b` text).

### Files Modified
- `types/seeker.ts` — Extended `VastAllianceConfig`, `UpdateVastAllianceConfigInput`, `PublicVastAllianceConfig` with `adminContactPhone`, storage path fallbacks, and image reset flags; added `SeekerProfileType`, `SeekerRecord`, `CreateSeekerRecordInput`, `UpdateSeekerBiodataInput`, `SeekerDuplicateConflict`.
- `lib/db/index.ts` — Added `getSeekerStore()` and `setSeekerStoreForTesting()`.
- `services/admin-config.service.ts` — Added `adminContactPhone` validation/persistence, image removal support, and unified `persistSelectionImage` supporting connected GitHub storage or `getDocumentStorage()` (`FirebasePrivateDocumentStorage` / `LocalPrivateDocumentStorage`) fallback.
- `app/admin/settings/AdminSettingsForm.tsx` & `app/admin/settings/AdminSettings.module.css` — Added `C. Admin Contact Phone Number` field with live `ContactActionLinks` preview.
- `components/document/BiodataReviewEditor.tsx` & `components/document/BiodataPreview.tsx` — Added optional `editorTitle`, `editorSubtitle`, and `submitLabel` props preserving existing defaults.
- `components/admin/AdminDashboard.tsx` — Removed `showAddModal` modal, replaced `"Add Profile (Admin)"` button with `<Link href="/addprofile">`, and added the `"Seeker Profiles"` tab linking to `/editBioData/{seekerUniqueId}`.
- `components/layout/Navbar.tsx` — Added `"Add Profile"` (`/addprofile`) navigation link for authenticated users.
- `app/page.tsx` — Added `"Your Seeker Bio-Data Profile"` quick-link card for owned `seekers` records without altering existing `SeekerOnboarding` or `ProfileWorkflowContainer` flows.
- `firestore.rules` — Added explicit `seekers/{seekerId}` and `seeker_name_index/{nameKey}` `allow read, write: if false;` rules matching VastAlliance's server-only Admin SDK access policy.

### Architecture & Security Decisions
- **Concurrency-Safe Duplicate & Collision Handling:** `FirestoreSeekerStore.createSeekerAtomic` performs all reads before writes inside a single Firestore transaction against both `seeker_name_index/{sha256(firstName\0surname)}` and active `seekers` records. Simultaneous requests for the same normalized `(firstName, surname)` serialize on the `seeker_name_index` document so only one record can be created.
- **Role & Ownership Separation:** `POST /api/seekers` derives `user.role` strictly from `getSessionUser()`. Non-admins cannot supply `role` or `seekerEmail`; `ownerUserId` and `ownerEmail` are derived from the verified session. Admin-created profiles store `createdByUserId` / `createdByEmail` separately from `ownerEmail` (`ownerUserId: null` until linked by verified session email on first authenticated access via `claimOwnerUserId`).
- **Information Disclosure Boundary:** On a `409 DUPLICATE_SEEKER_NAME` conflict, only `ADMIN` responses include `existingSeekerId`; `MATCH_SEEKER` responses omit `existingSeekerId` and include only `adminContactPhone`.
- **Route & API Access Control:** Both `app/editBioData/[seekerUniqueId]/page.tsx` and `/api/seekers/[seekerUniqueId]` enforce `ADMIN` or `canUserAccessSeeker` (`ownerUserId === user.yvUserId`, or `!ownerUserId && ownerEmail === user.email.toLowerCase()`). Direct Firestore client access remains denied by `firestore.rules`.

---

## Part D — Verification

All four quality gates were executed after the final code edit on Windows via `npm.cmd`:

1. **Automated Test Suite (`npm.cmd test` -> `vitest run`):**
   - **Result:** **PASSED** — `Test Files 15 passed (15)`, `Tests 115 passed (115)`, `0 failed` (`Duration 3.50s`).
   - Covered `tests/add-profile-and-edit-biodata.test.ts` (8 tests) alongside all 14 pre-existing suites using `InMemory*Store` and `LocalPrivateDocumentStorage` test adapters.
2. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):**
   - **Result:** **PASSED** — Exit code `0` (zero errors).
3. **Linter (`npm.cmd run lint` -> `next lint`):**
   - **Result:** **PASSED** — Exit code `0` (zero ESLint errors; `@next/next/no-img-element` warnings in `AdminSettingsForm.tsx`, `AddProfileForm.tsx`, `AdminDashboard.tsx`, and `SeekerOnboarding.tsx` only).
4. **Production Build (`npm.cmd run build` -> `next build`):**
   - **Result:** **PASSED** — Exit code `0`, `✓ Compiled successfully`, `✓ Generating static pages (35/35)`, built `/addprofile` (`9.15 kB`, `254 kB` First Load JS), `/editBioData/[seekerUniqueId]` (`2.57 kB`, `274 kB` First Load JS), `/api/seekers`, `/api/seekers/[seekerUniqueId]`, `/api/admin/seekers`, and `/api/config/image`.

---

## Part E — Remaining Work

- **Staging/Production Firestore Indexes:** Deploy composite indexes in Cloud Firestore for `seekers`:
  1. `(normalizedFirstName ASC, normalizedSurname ASC, isDeleted ASC)`
  2. `(isDeleted ASC, createdAt DESC)`
  3. `(ownerUserId ASC, isDeleted ASC)`
  4. `(ownerEmail ASC, isDeleted ASC)`
- **Production Firebase Storage Bucket (`FIREBASE_STORAGE_BUCKET`):** If choosing Firebase Storage instead of GitHub `YVSApps_Data_VastAlliance` for admin selection images, ensure `FIREBASE_STORAGE_BUCKET` and Firebase Admin credentials are configured in Vercel/deployment environment variables.
- **Admin Contact Phone Configuration:** Configure the production admin contact phone number in `/admin/settings` (`C. Admin Contact Phone Number`) so seekers encountering duplicate profiles see the live contact number.
- **Live Browser & Production Integration Verification:** Interactive end-to-end browser QA against live `auth.yetvast.com` OAuth sessions and live Cloud Firestore / Firebase Storage instances was not executed locally (automated tests verified SSR rendering, API handlers, concurrency serialization, validation, and service-level integration against in-memory/local adapters).
