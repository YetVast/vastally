# Implementation Record: Simplify and Standardize VMVAdmin and Unit Management

**Date:** 2026-12-16  
**Repository:** `YetVastSolutions/vastally`  
**Status:** Implemented, Verified against code/tests (`lint`, `typecheck`, `test`, `build` passed with exit code `0`), Documented (mocked GitHub/Firestore in automated tests; live production credentials unverified in local test run)

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim implementation prompt supplied for this task:

```markdown
# VastMatchesVerse — Simplify and Standardize VMVAdmin and Unit Management

Refactor the existing VastMatchesVerse implementation to follow the requirements below.

**This is a correction of the recently implemented VMVAdmin architecture, not a new application.** Inspect the existing implementation and modify it. Reuse existing authentication, Yet Vast Auth integration, GitHub integration, Firestore services, UI components, CSS Modules, design tokens, and working functionality wherever possible.

Do not rebuild unrelated parts of VastAlly or the Seeker experience.

## 1. Simplify VMVAdmin responsibilities

VMVAdmin should have exactly one responsibility:

**Create and manage matrimony units.**

Remove the following VMVAdmin responsibilities and associated UI, navigation, routes, APIs, and unnecessary data models:

- Unit application submissions and application review.
- UnitAdmin management as a separate module.
- Platform-wide seeker management.
- Candidate profile management.
- Platform activity and audit dashboards.
- Platform-wide analytics and statistics.
- Platform settings unrelated to the operation of unit management.
- Any other administrative functionality unrelated to creating and managing units.

VMVAdmin should not need to know about individual seekers, candidate profiles, or unit-level operational activities.

### VMVAdmin identity

- VMVAdmin identity must be derived from the Yet Vast ID configured through the existing environment-variable allowlist.
- Reuse the existing environment-variable configuration and authorization mechanism.
- Do not introduce a separate VMVAdmin registration or assignment workflow.
- Only the configured VMVAdmin identity can access VMVAdmin routes and operations.
- Preserve server-side authorization. Hiding navigation items is not sufficient.

### VMVAdmin navigation

The VMVAdmin interface should have only:

- Units list.
- Add Unit button.
- Sign Out.

Remove separate UnitAdmins, Applications, Overview, Platform Settings, and other navigation options.

The VMVAdmin landing page should be the units list, not an analytics dashboard.

## 2. Units and UnitAdmins must be managed together

A unit can have multiple UnitAdmins.

UnitAdmins are properties of a unit, not a separate administrative entity that VMVAdmin needs to manage through another module.

The unit-management interface must contain all information required to manage:

- Unit details.
- UnitAdmin email addresses.
- UnitAdmin phone number.
- Optional bride and groom selection images.

There must not be a separate UnitAdmins management page or workflow.

A VMVAdmin should be able to create, view, edit, and manage all these details directly within a unit.

## 3. Standardize routes

Use these routes:

### VMVAdmin

- `/vmv-admin` — list all units.
- `/vmv-admin/editunit` — create a new unit.
- `/vmv-admin/editunit/[unitId]` — edit an existing unit.

### UnitAdmin

- `/unitadmin` — UnitAdmin landing page, scoped to the authenticated user's assigned unit.
- `/editunit/[unitId]` — edit the assigned unit, subject to UnitAdmin permissions.

The UnitAdmin must not be able to edit another unit by manipulating the URL.

Remove or redirect obsolete administrative routes as appropriate.

**There must be no generic `/admin` route from now on.** Only `/vmvadmin` and `/unitadmin` administrative entry points should exist. Preserve the established `/vmv-admin` URL if it is already the canonical VMVAdmin route; do not create duplicate aliases unnecessarily.

Ensure old `/admin`, `/adminDahsboard`, and other obsolete administrative routes do not expose administrative functionality.

Do not accidentally break existing public seeker routes or API routes that are unrelated to administrative routing.

## 4. VMVAdmin units list

The VMVAdmin landing page should display a straightforward list of existing units.

Each unit entry should display useful identifying information, such as:

- Unit name.
- Unit slug.
- UnitAdmin email addresses.
- Unit status, if status remains necessary in the existing data model.

Clicking a unit must navigate to:

`/vmv-admin/editunit/[unitId]`

The Add Unit button must navigate to:

`/vmv-admin/editunit`

Do not show dashboard statistics, seeker counts, application counts, platform activity, or separate UnitAdmin management.

## 5. Unit creation and editing form

The `/vmv-admin/editunit` page is used to create a unit.

The `/vmv-admin/editunit/[unitId]` page is used to edit an existing unit.

Both must use the same reusable form component and data model.

### Fields to retain

1. **Unit Name** — required.
2. **Unit Slug** — required and automatically generated from the Unit Name.
3. **UnitAdmin Email Addresses** — required; support adding any number of email addresses.
4. **UnitAdmin Phone Number** — optional.
5. **Bride Selection Image** — optional image upload.
6. **Groom Selection Image** — optional image upload.

### Unit slug behavior

- Automatically generate the slug from the Unit Name.
- Remove spaces and convert the name into a URL-safe slug.
- Example: `Bhagaswami Matrimony` → `bhagaswami-matrimony`.
- Allow manual slug editing if appropriate.
- Validate uniqueness before saving.
- Prevent collisions with existing unit slugs.
- Preserve the existing slug on edit unless explicitly changed.

### Remove these fields completely

- Display Name. Unit Name itself is the display name.
- Location / Community.
- Contact Email.
- Initial UnitAdmin Yet Vast ID.
- Data Store Isolation Mode.
- Activate unit immediately.

Do not retain these as hidden or redundant form fields.

## 6. Multiple UnitAdmin email addresses

The UnitAdmin email field must support dynamically adding and removing email addresses.

Requirements:

- At least one valid email address is mandatory.
- Any number of additional email addresses can be added.
- Validate each email address.
- Prevent duplicate email addresses.
- Normalize email addresses consistently.
- Provide an intuitive Add Email action.
- Each email address must be independently editable and removable, subject to the last-email restriction below.

All listed email addresses represent authorized UnitAdmins of that unit.

Use the existing Yet Vast Auth identity-resolution and account-claiming mechanisms wherever possible. Do not create a separate password or authentication system for UnitAdmins.

A UnitAdmin should be associated with the correct unit after authenticating through Yet Vast Auth.

## 7. Optional bride and groom selection images

Provide two optional image upload fields:

- Bride Selection Image.
- Groom Selection Image.

These images should be stored in the unit's GitHub storage folder.

Requirements:

- Images must be previewable in the form.
- Existing images must be displayed when editing a unit.
- Users must be able to replace or remove optional images.
- Handle upload validation and failures.
- Do not make either image mandatory.
- Use the existing image/file handling conventions where possible.

## 8. Two-step creation and editing workflow

Use the same workflow for both creating and editing a unit.

### Step 1 — Editing

The form initially displays editable fields.

The user enters or modifies the unit information and uploads optional images.

The primary action should be:

**Preview**

### Step 2 — Preview

When Preview is clicked:

- Validate all required fields.
- Validate email addresses and slug uniqueness.
- Display the complete unit information.
- Disable all form fields.
- Disable adding and removing email addresses.
- Disable image replacement/removal controls.
- Display the selected or existing bride and groom images.
- Clearly indicate that the user is reviewing the information before saving.

Provide two actions:

- **Back to Edit** — returns the user to editable mode without losing entered data.
- **Proceed** — persists the changes.

Do not save any changes merely because the user clicked Preview.

### Step 3 — Proceed

When Proceed is clicked:

- Persist the unit record and its UnitAdmin email addresses.
- Persist the optional image files in the correct GitHub unit folder.
- Update the unit data record consistently.
- Ensure the operation handles partial failures safely.
- Prevent duplicate unit creation if the user clicks Proceed more than once.
- Show success or a meaningful error.
- Navigate appropriately after successful creation or editing.

For a newly created unit, navigate back to the units list or the newly created unit's edit page.

For an existing unit, remain on its edit page and show the updated information.

## 9. UnitAdmin editing permissions

A UnitAdmin must be able to access:

`/editunit/[unitId]`

However, access must be restricted to the unit to which that authenticated UnitAdmin belongs.

The UnitAdmin should be able to edit the same unit information using the same preview-and-proceed workflow.

Important restriction:

**A UnitAdmin must never be able to remove the last remaining UnitAdmin email address.**

Implementation requirements:

- At least one valid UnitAdmin email must always remain.
- The last email address cannot be deleted.
- The last email address cannot be replaced with an empty value.
- Validate this restriction on the server, not only in the UI.
- A UnitAdmin cannot add themselves to another unit by changing form data.
- A UnitAdmin cannot edit another unit by changing the URL or submitting a direct API request.
- A UnitAdmin must not be able to grant themselves VMVAdmin privileges.
- Preserve the existing Yet Vast Auth identity and session validation.

VMVAdmin retains full control over unit details and UnitAdmin email addresses.

## 10. GitHub integration through Yet Vast Auth

This is an important architectural requirement.

**The VMVAdmin's GitHub repository is the central storage repository for biodata files belonging to all units.**

UnitAdmins must be able to upload and manage biodata through VastMatchesVerse without knowing anything about GitHub.

VMVAdmin must integrate GitHub through the existing Yet Vast Auth integration.

Requirements:

- Reuse the existing Yet Vast Auth OAuth/delegated GitHub integration and credential-management mechanisms.
- Do not ask individual UnitAdmins to connect GitHub.
- Do not require UnitAdmins to know repository names, branches, paths, commits, or GitHub APIs.
- Do not expose GitHub tokens or credentials to browser-side code.
- GitHub operations must be performed securely through server-side services.
- All units must use the VMVAdmin-configured GitHub repository for their biodata files.
- Keep the existing GitHub integration architecture wherever possible; do not create a parallel GitHub authentication system.

### GitHub folder structure

Use a separate folder for every unit.

The unit's folder must contain:

`unitfolder/unitdata`

Use the unit's unique ID or another stable identifier to prevent folder collisions. Do not rely solely on the unit name.

The `unitdata` directory should contain the unit's persisted data and optional bride/groom selection images according to a clearly defined structure.

Biodata files uploaded by UnitAdmins must also be stored within their corresponding unit-specific folder.

For example, conceptually:

- `units/[unitId]/unitdata/`
- `units/[unitId]/biodata/`

Adapt the exact path to the existing GitHub storage conventions if necessary, but enforce unit-level separation.

### GitHub persistence

When creating a unit:

- Create the unit's GitHub folder structure.
- Store its unit data.
- Store optional images if supplied.
- Persist the corresponding unit record in the existing unitadmins database/collection structure.

When editing a unit:

- Update the existing unit data.
- Replace or remove images only when explicitly requested.
- Do not overwrite unrelated unit files.
- Preserve existing biodata files.

When a GitHub operation fails, do not report a successful save. Handle partial writes and retries safely.

Do not expose GitHub integration controls as a separate VMVAdmin responsibility unless a minimal connection-status indication is technically necessary.

## 11. Data model and persistence

Review the existing implementation before changing the schema.

The unit and its UnitAdmin information must be persisted together logically.

The resulting unit data must include:

- Stable unit ID.
- Unit name.
- Unit slug.
- UnitAdmin email addresses.
- UnitAdmin phone number.
- Optional bride image reference/path.
- Optional groom image reference/path.
- Required timestamps and existing lifecycle metadata, if applicable.

The user specifically expects a corresponding record in the existing `unitadmins` database/collection structure.

Inspect the current `unitadmins` implementation and determine the correct schema and migration approach. Do not create a second competing source of truth.

If the existing architecture separates unit records and UnitAdmin assignments internally, preserve that separation only where required for authorization and identity resolution. The UI and management workflow must still treat them as one unit-management entity.

Maintain consistency between Firestore records and GitHub files. Use stable identifiers and safe update operations.

Do not delete or corrupt existing unit records during migration.

## 12. Preserve existing Seeker functionality

This refactor concerns administrative responsibilities and unit management.

Do not remove or break existing:

- Seeker onboarding.
- Biodata upload and extraction.
- Candidate profile creation.
- Profile editing.
- Profile privacy.
- Seeker submissions.
- Matching workflows.
- Unit-specific feed.
- Existing Yet Vast Auth authentication.
- Existing GitHub biodata storage functionality.

Preserve the established distinction:

- The authenticated person is the SEEKER.
- The uploaded biodata belongs to the opposite-gender CANDIDATE.

Ensure these workflows continue to resolve the correct unit context and use the central GitHub repository with unit-specific storage paths.

## 13. Security requirements

Verify authorization at the server/API/service layer.

Test at least:

1. Unauthenticated user accessing `/vmv-admin`.
2. Non-VMVAdmin accessing VMVAdmin APIs directly.
3. VMVAdmin creating and editing units.
4. UnitAdmin accessing their own unit edit page.
5. UnitAdmin attempting to edit another unit.
6. UnitAdmin attempting to change the unit ID in the request payload.
7. UnitAdmin attempting to remove the last email address.
8. UnitAdmin attempting to add themselves to another unit.
9. Seeker attempting to access UnitAdmin routes.
10. UnitAdmin attempting to access VMVAdmin routes.
11. Unauthorized GitHub file reads and writes across units.
12. Duplicate slug creation.
13. Duplicate email addresses.
14. Failed GitHub uploads and partial persistence.
15. Repeated Proceed requests and duplicate record creation.

Do not treat client-side disabled controls as security enforcement.

## 14. UI and implementation constraints

- Reuse the existing VastMatchesVerse design language.
- Use existing design tokens.
- Use CSS Modules only.
- Do not introduce Tailwind CSS.
- Keep the interface minimal and operational.
- Avoid adding unnecessary dependencies.
- Use reusable components for unit creation and editing.
- Maintain responsive layouts.
- Remove obsolete navigation, components, and routes when they are no longer used.
- Avoid retaining dead code from the removed application-review and separate UnitAdmin-management workflows.

## 15. Implementation and verification process

Work in this order:

1. Inspect the current VMVAdmin routes, navigation, components, APIs, services, data models, authorization, and GitHub integration.
2. Identify exactly what needs to be removed, retained, and modified.
3. Implement the simplified VMVAdmin units list.
4. Implement the unified unit create/edit page and preview workflow.
5. Implement multiple UnitAdmin email handling and the last-email restriction.
6. Integrate GitHub persistence through Yet Vast Auth.
7. Update UnitAdmin routing and server-side authorization.
8. Remove obsolete administrative routes and functionality.
9. Verify that existing Seeker workflows remain functional.
10. Run tests, lint, typecheck, and production build.
```

---

## Part B — Initial Repository Findings

Prior to this simplification refactor, the initial VMV implementation in `YetVastSolutions/vastally` contained:

1. **Over-expanded VMVAdmin console and obsolete workflows:**
   - Separate pages & navigation tabs under `/vmv-admin` for `Overview` (`/vmv-admin/overview`), `Unit Applications` (`/vmv-admin/applications` + public `/apply` + `/api/unit-applications`), `Units` (`/vmv-admin/units` and `/vmv-admin/units/[unitId]`), `UnitAdmins` (`/vmv-admin/unit-admins` + `/api/vmv-admin/unit-admins/*`), and `Platform Settings` (`/vmv-admin/settings` + `/api/vmv-admin/settings`).
   - Associated obsolete data models (`UnitApplicationRecord`, `VmvDashboardOverview`, `VmvAuditLogRecord`, `VmvPlatformSettingsRecord`, `UnitOperationalMetrics`) in `types/vmv.ts`, `lib/db/vmv-types.ts`, `lib/db/firestore-vmv-store.ts`, `lib/db/in-memory-vmv-store.ts`, and `lib/db/local-file-db.ts`.
2. **Legacy & duplicated administrative routes:**
   - Generic `/admin`, `/admin/settings`, `/admin/settings/test`, `/adminDahsboard`, `/adminDahsboard/test`, `/[unitSlug]/admin`, `/[unitSlug]/admin/settings`, `/[unitSlug]/admin/settings/test`, `/[unitSlug]/admin/test`, and `/[unitSlug]/adminDahsboard`.
   - Separate GitHub OAuth endpoints under `/api/units/[unitSlug]/github/*` letting individual units manage GitHub connections.
3. **Existing reusable infrastructure preserved:**
   - Yet Vast Auth (`@yetvast/auth` + `lib/auth/oauth.ts`, `lib/auth/session.ts`, `lib/auth/revocation.ts`, `lib/auth/context.ts`, `lib/auth/rbac.ts`).
   - VMVAdmin env allowlist (`YETVAST_VMV_ADMIN_USER_IDS` and backward-compatible `YETVAST_APP_ADMIN_USER_IDS`).
   - Multi-email claim mechanism (`vmv_unit_admins` collection + `resolvePlatformRoleAndUnits()` + `claimUnitAdminAssignment()`).
   - Central GitHub brokerage via `@yetvast/github-storage` and Yet Vast Auth `app_delegated` grants targeting `YVSApps_Data_VastAlliance`.
   - Existing Seeker onboarding, `/addprofile`, `/editBioData/[seekerUniqueId]`, `/feed`, `/[unitSlug]/*` flows, and `AdminDashboard` moderation/seeker/submission tabs.

---

## Part C — Implementation Report

### 1. Removed Routes, Components, APIs, and Data Models (Deleted)

- **Generic & unit-nested obsolete admin routes:**
  - [app/admin/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/admin/route.ts)
  - [app/admin/settings/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/admin/settings/page.tsx)
  - [app/admin/settings/test/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/admin/settings/test/page.tsx)
  - [app/admin/settings/AdminSettingsForm.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/admin/settings/AdminSettingsForm.tsx)
  - [app/admin/settings/AdminSettings.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/admin/settings/AdminSettings.module.css)
  - [app/adminDahsboard/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/adminDahsboard/page.tsx)
  - [app/adminDahsboard/test/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/adminDahsboard/test/page.tsx)
  - `app/[unitSlug]/admin/{page.tsx, settings/page.tsx, settings/test/page.tsx, test/page.tsx}` and `app/[unitSlug]/adminDahsboard/page.tsx`
- **Obsolete VMVAdmin & Application routes/APIs:**
  - `app/apply/page.tsx`, `app/api/unit-applications/route.ts`
  - `app/vmv-admin/applications/page.tsx`, `app/vmv-admin/unit-admins/page.tsx`, `app/vmv-admin/settings/page.tsx`, `app/vmv-admin/units/page.tsx`, `app/vmv-admin/units/[unitId]/page.tsx`
  - `app/api/vmv-admin/overview/route.ts`, `app/api/vmv-admin/applications/route.ts`, `app/api/vmv-admin/applications/[applicationId]/review/route.ts`, `app/api/vmv-admin/unit-admins/route.ts`, `app/api/vmv-admin/unit-admins/[assignmentId]/route.ts`, `app/api/vmv-admin/settings/route.ts`
  - `app/api/units/[unitSlug]/github/{connect, connection, repository/create}/route.ts`
  - `components/vmv/{UnitApplicationForm, VmvApplicationsClient, VmvOverviewClient, VmvPlatformSettingsClient, VmvUnitAdminsClient, VmvUnitDetailClient, VmvUnitsClient}.tsx`

### 2. Standardized Routes & Navigation

- **VMVAdmin (canonical `/vmv-admin`):**
  - `/vmv-admin` ([app/vmv-admin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/page.tsx), [VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)): Units list + Add Unit link + minimal central GitHub repository status/connect control (`YVSApps_Data_VastAlliance`). Zero analytics/metrics cards, applications, or separate UnitAdmin management.
  - `/vmv-admin/editunit` ([app/vmv-admin/editunit/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/page.tsx)): Create new unit with `UnitEditorForm`.
  - `/vmv-admin/editunit/[unitId]` ([app/vmv-admin/editunit/[unitId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/[unitId]/page.tsx)): Edit existing unit with `UnitEditorForm`.
  - Navigation ([VmvAdminNav.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvAdminNav.tsx) & [Navbar.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/layout/Navbar.tsx)): Only `Units`, `Add Unit`, and `Sign Out`.
- **UnitAdmin:**
  - `/unitadmin` ([app/unitadmin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/unitadmin/page.tsx)): Scoped exclusively to the authenticated user's assigned unit(s), reusing VastAlly `AdminDashboard`, with `"Edit <UnitName>"` pointing to `/editunit/[unitId]` and test data tooling at `/unitadmin/test` ([app/unitadmin/test/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/unitadmin/test/page.tsx)).
  - `/editunit/[unitId]` ([app/editunit/[unitId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/editunit/[unitId]/page.tsx)): Edit assigned unit via the shared `UnitEditorForm` + server-enforced unit boundary and last-email guard.
- **Home & OAuth callback:**
  - [app/api/auth/callback/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/callback/route.ts) routes signed-in `VMV_ADMIN` users to `/vmv-admin` and `UNIT_ADMIN` users to `/unitadmin` when no `returnTo` is present.
  - [app/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/page.tsx), [services/notification.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/notification.service.ts), [services/test-seed.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/test-seed.service.ts), [lib/test-data/modules.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/test-data/modules.ts), [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx), [EditSeekerBiodataClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/biodata/EditSeekerBiodataClient.tsx), [AdminDashboard.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/AdminDashboard.tsx), and [ModuleTestDataWorkbench.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/admin/ModuleTestDataWorkbench.tsx) updated accordingly.

### 3. Unified Unit Schema, Two-Step Form & Multi-Email Persistence

- **Data Model ([types/vmv.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/vmv.ts), [lib/db/vmv-types.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/vmv-types.ts), [lib/db/firestore-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-vmv-store.ts), [lib/db/in-memory-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-vmv-store.ts), [lib/db/local-file-db.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/local-file-db.ts)):**
  - `UnitRecord` stores: `unitId`, `name` (`displayName` kept internally synchronized to `name`), `slug`, `unitAdminEmails` (normalized string array), optional `unitAdminPhone`, optional `brideSelectionImagePath`/`brideSelectionImageUrl`, optional `groomSelectionImagePath`/`groomSelectionImageUrl`, `githubFolderPath`, `githubUnitDataPath`, `githubBiodataFolderPath`, `status`, `theme`, `features`, `dataStoreConfig`, `idempotencyKey`, `createdAt`, `updatedAt`, `createdByUserId`, `updatedByUserId`.
  - `IVmvControlPlaneStore` persists `vmv_units`, `vmv_unit_slug_index`, `vmv_unit_admins`, `vmv_revoked_sessions`, and `vmv_unit_idempotency` (added `getUnitByIdempotencyKey` and `saveIdempotencyKey`).
  - `vmvPlatformService.syncUnitAdminsForUnit()` synchronizes normalized `unitAdminEmails` into `vmv_unit_admins`, preserving existing claimed `yvUserId` bindings, creating pending invite records for new emails (auto-claimed upon Yet Vast Auth Google login by `resolvePlatformRoleAndUnits()`), and revoking removed email assignments plus calling `revokeAllUserSessionsBefore()`.
- **Reusable `UnitEditorForm` ([UnitEditorForm.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitEditorForm.tsx), [VmvAdmin.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvAdmin.module.css)):**
  - Contains strictly the 6 required fields: Unit Name, Unit Slug (auto-generated via `normalizeUnitSlug` on create until manually edited; preserved on edit), dynamic UnitAdmin Email Addresses list (`+ Add Email` / per-row `Remove` disabled when `length <= 1`), optional UnitAdmin Phone Number, optional Bride Selection Image, and optional Groom Selection Image.
  - Two-step workflow: **Preview** validates required inputs, email format/uniqueness, phone digit bounds, image MIME/size (`JPG`/`PNG`/`WebP` <= 5 MB), and calls `GET /api/units/validate-slug` ([app/api/units/validate-slug/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/validate-slug/route.ts)) without writing any database/GitHub state, locking all inputs in preview mode; **Back to Edit** preserves state; **Proceed** submits with an in-flight submit lock and per-change `idempotencyKey`.

### 4. Central GitHub Storage Architecture & Authorization

- **Central Repository & Unit Folder Structure ([lib/github/github-storage-auth.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage-auth.ts), [lib/github/github-storage.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/github/github-storage.ts), [lib/api/unit-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/unit-handlers.ts)):**
  - Only `VMV_ADMIN` can initiate or disconnect the central Yet Vast Auth GitHub grant (`/api/vmv-admin/github/connect` and `/api/github/{connect, connection, repository/create}` return `403` for non-VMVAdmin).
  - Central private repository `YVSApps_Data_VastAlliance` stores per-unit folders keyed by immutable `unitId`:
    - `appData/units/${unitId}/unitdata/unit.json`
    - `appData/units/${unitId}/unitdata/bride-selection-image.<ext>` (optional)
    - `appData/units/${unitId}/unitdata/groom-selection-image.<ext>` (optional)
    - `appData/units/${unitId}/biodata/.gitkeep` and seeker uploaded biodata documents `appData/units/${unitId}/biodata/${submissionId}/...`
    - Legacy default unit (`vastalliance`, `isLegacyDefaultUnit: true`) continues using `appData/config/` and `appData/${submissionId}/` transparently.
  - Safe failure handling ([services/vmv-platform.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/vmv-platform.service.ts)): GitHub folder/asset writes happen via `syncUnitFolderAndAssetsToGitHub()` before Firestore/DB commit; DB failures invoke `rollbackUnitGitHubPaths()` to remove newly uploaded GitHub artifacts; GitHub failures abort without writing partial unit records.
- **API & Server-Side Access Controls:**
  - `/api/vmv-admin/units` & `/api/vmv-admin/units/[unitId]` require `requireVmvAdminApi()`.
  - `/api/unitadmin/units/[unitId]` ([app/api/unitadmin/units/[unitId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/unitadmin/units/[unitId]/route.ts)) calls `vmvPlatformService.updateUnitByUnitAdmin()`, which verifies session validity (`401`), unit assignment (`403` before leaking `404`), payload `unitId` match (`403`), rejection of role/cross-unit injection fields (`403`), suspended/archived blocks (`403`), slug collisions (`409`), and non-empty valid unique `unitAdminEmails` (`400` if removing/blanking the last email).

### 5. Complete List of Created, Modified, and Deleted Files

- **Created (11 files):**
  - [2026-12-16-simplify-standardize-vmvadmin-and-units.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-16-simplify-standardize-vmvadmin-and-units.md)
  - [app/api/unitadmin/units/[unitId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/unitadmin/units/[unitId]/route.ts)
  - [app/api/units/validate-slug/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/validate-slug/route.ts)
  - [app/api/vmv-admin/github/connect/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/github/connect/route.ts)
  - [app/editunit/[unitId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/editunit/[unitId]/page.tsx)
  - [app/unitadmin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/unitadmin/page.tsx)
  - [app/unitadmin/test/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/unitadmin/test/page.tsx)
  - [app/vmv-admin/editunit/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/page.tsx)
  - [app/vmv-admin/editunit/[unitId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/[unitId]/page.tsx)
  - [components/vmv/UnitEditorForm.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitEditorForm.tsx)
  - [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)
- **Modified (34 files):**
  - `app/api/auth/callback/route.ts`, `app/api/vmv-admin/units/route.ts`, `app/api/vmv-admin/units/[unitId]/route.ts`, `app/page.tsx`, `app/vmv-admin/page.tsx`
  - `components/admin/AdminDashboard.tsx`, `components/admin/ModuleTestDataWorkbench.tsx`, `components/biodata/EditSeekerBiodataClient.tsx`, `components/layout/Navbar.tsx`, `components/vmv/VmvAdmin.module.css`, `components/vmv/VmvAdminNav.tsx`
  - `lib/api/unit-handlers.ts`, `lib/db/firestore-vmv-store.ts`, `lib/db/in-memory-vmv-store.ts`, `lib/db/local-file-db.ts`, `lib/db/vmv-types.ts`, `lib/github/github-storage-auth.ts`, `lib/github/github-storage.ts`, `lib/test-data/modules.ts`, `lib/vmv/slug.ts`, `lib/vmv/unit-pages.tsx`, `lib/vmv/unit-resolver.ts`
  - `services/notification.service.ts`, `services/test-seed.service.ts`, `services/vmv-platform.service.ts`
  - `types/vmv.ts`
  - `tests/add-profile-and-edit-biodata.test.ts`, `tests/admin-settings-dynamic-config.test.tsx`, `tests/central-github-storage.test.ts`, `tests/multi-unit-isolation.test.ts`, `tests/oauth-discovery.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/test-data-workflow.test.ts`, `tests/vmv-platform.test.ts`
- **Deleted (35 files):** Listed in Section 1 above.

---

## Part D — Verification

All checks below were executed consecutively after the final source and test edits (prior to authoring this Markdown documentation file):

1. **Linter (`npm.cmd run lint` -> `next lint`):**
   - **Result:** Passed (`exit code 0`), 0 errors, 7 pre-existing `@next/next/no-img-element` warnings in `components/add-profile/AddProfileForm.tsx`, `components/admin/AdminDashboard.tsx`, and `components/seeker/SeekerOnboarding.tsx`.
2. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):**
   - **Result:** Passed (`exit code 0`), 0 errors.
3. **Code Formatting (`npm.cmd run format:check`):**
   - **Result:** Not configured in [package.json](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/package.json) (no `format:check` script exists).
4. **Automated Test Suite (`npm.cmd test` -> `vitest run`):**
   - **Result:** **18 test files passed (18), 130 tests passed (130), 0 failed, 0 skipped, Duration 10.61s**.
   - Environment caveat: Tests execute with `InMemory*` DB stores, mocked `@/lib/auth/session`, mocked `fetch` for Yet Vast Auth discovery/GitHub token broker & GitHub REST endpoints, and local temp storage (`LocalPrivateDocumentStorage`). Live Firestore and live GitHub API persistence require deployed credentials and were not exercised against production services in this local run.
   - Coverage includes all 15 security & functional test cases in [tests/vmv-platform.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-platform.test.ts) and [tests/multi-unit-isolation.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/multi-unit-isolation.test.ts).
5. **Production Build (`npm.cmd run build` -> `next build`):**
   - **Result:** Passed (`exit code 0`), compiled cleanly and generated 28/28 build outputs.
   - Confirmed admin route inventory in build output: `/vmv-admin`, `/vmv-admin/editunit`, `/vmv-admin/editunit/[unitId]`, `/unitadmin`, `/unitadmin/test`, `/editunit/[unitId]`. Confirmed `/admin`, `/adminDahsboard`, `/apply`, `/vmv-admin/applications`, `/vmv-admin/unit-admins`, `/vmv-admin/settings`, `/vmv-admin/units`, and `/[unitSlug]/admin` are absent.

---

## Part E — Remaining Work

1. **Live Environment & Credential Configuration (Staging/Production):**
   - Set `YETVAST_VMV_ADMIN_USER_IDS` (or `YETVAST_APP_ADMIN_USER_IDS`), `YETVAST_AUTH_ORIGIN`, `YETVAST_AUTH_CLIENT_SECRET`, `SESSION_SECRET`, and Firebase Admin credentials.
   - Sign in as VMVAdmin on `/vmv-admin`, click **Connect Central GitHub** (`/api/vmv-admin/github/connect`), complete Yet Vast Auth `app_delegated` consent, and ensure the private `YVSApps_Data_VastAlliance` repository is initialized once at platform level.
2. **Firestore Security Rules / Indexes Verification:**
   - Ensure live Firestore allows server-side Firebase Admin access to `vmv_units`, `vmv_unit_slug_index`, `vmv_unit_admins`, `vmv_revoked_sessions`, `vmv_unit_idempotency`, and unit-scoped data collections.
3. **Interactive Browser Smoke Verification (Deferred — No live browser/OAuth run in this session):**
   - Verify full client-side preview-mode lock, back-to-edit state preservation, double-Proceed button locking, and live GitHub selection image rendering inside Chrome against a running Next.js server connected to staging Yet Vast Auth and Firestore.
