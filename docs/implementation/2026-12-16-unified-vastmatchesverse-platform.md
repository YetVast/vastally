# Implementation Record: Unified VastMatchesVerse (VMV) Platform

**Date:** 2026-12-16  
**Repository:** `YetVastSolutions/vastally`  
**Status:** Implemented, Verified (`lint`, `typecheck`, `test`, `build`), Documented

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim implementation prompt supplied for this task:

```markdown
# Implementation: Unified VastMatchesVerse Platform

We are evolving the existing VastAlly application into a unified **VastMatchesVerse (VMV)** platform.

The objective is to support:
1. VMVAdmin — platform-level administration.
2. UnitAdmin — administration of an individual matrimony unit.
3. Seeker — the end user accessing a particular matrimony unit.

All three experiences must operate through **one repository, one Next.js application, and one deployment**.

## 1. Critical instruction: Inspect before modifying

First inspect the existing codebase and understand its architecture.

In particular, identify the existing implementations of:
- Authentication and Yet Vast Auth integration.
- User sessions and role handling.
- Existing admin dashboard.
- Profile onboarding and biodata upload.
- Seeker management.
- Profile management.
- Submissions and matching workflows.
- Existing settings, notifications, moderation and other features.
- Existing layouts, navigation, components, design tokens and CSS Modules.
- Firestore collections, security rules and API routes.

**Do not rebuild existing VastAlly functionality.**

The existing VastAlly dashboard, profile onboarding, seeker workflows and associated UI have already been developed. Reuse and adapt these implementations for UnitAdmin wherever possible.

The majority of new development should be the VMVAdmin experience and the multi-unit architecture that connects the experiences.

Before making changes, provide a concise assessment of:
- What can be reused directly.
- What needs adaptation.
- What needs to be newly developed.
- Which existing components or workflows could be affected.

Then proceed with implementation in controlled phases. Avoid unnecessary rewrites.

## 2. Terminology standardisation

Replace the term **Broker** with **UnitAdmin** throughout the application.

This includes:
- UI labels and page titles.
- Role names and permission checks.
- TypeScript types and interfaces.
- Constants and enums.
- API request/response contracts.
- Database fields and document structures where appropriate.
- Route naming where appropriate.
- Notifications, validation messages and onboarding text.
- Internal documentation.

Use these terms consistently:

| Term | Meaning |
|---|---|
| VMVAdmin | Administrator of the entire VastMatchesVerse platform |
| UnitAdmin | Administrator of an individual matrimony unit |
| Seeker | User searching for a bride or groom |
| Unit | An individual matrimony application operated by a UnitAdmin |

Do not blindly rename database fields if doing so would break existing data or integrations. Inspect existing usage and implement backward-compatible migration or mapping where necessary.

There must be no user-facing use of the old Broker terminology after implementation.

## 3. Application architecture

Use a single Next.js application with context-aware experiences.

Example unit URLs:

- `vmv.yetvast.com/bhagaswami`
- `vmv.yetvast.com/ktbmatrimony`
- `vmv.yetvast.com/royalmatrimony`

The application must identify the active unit from the URL and resolve its configuration.

The same application serves:
- VMVAdmin dashboard.
- UnitAdmin dashboard.
- Seeker experience.

Do not create separate deployments or separate frontend applications for individual units.

Use the existing Next.js App Router conventions and existing project architecture.

## 4. Identity, sessions and access control

Continue using the existing Yet Vast Auth integration as the central identity provider.

A user's access must be determined using validated server-side identity and authorization data.

Conceptually, the platform needs these roles:

- `VMV_ADMIN`
- `UNIT_ADMIN`
- `SEEKER`

A UnitAdmin must also have an association with a specific unit.

The session or trusted server-side authorization context should identify:
- User ID.
- Platform role.
- Active unit ID, where applicable.
- Unit slug, where applicable.
- Unit-specific role.
- Session validity/revocation information, consistent with the existing Yet Vast Auth contract.

Do not invent a parallel authentication system if the existing Yet Vast Auth implementation already provides the required capabilities.

### Mandatory access restrictions

**VMVAdmin**
- Can access the platform administration area.
- Can review and approve unit applications.
- Can create, configure, activate, suspend and manage units.
- Can manage UnitAdmins and platform-level settings.
- Can access platform-wide operational information.

**UnitAdmin**
- Can access only the administration area of their assigned unit.
- Can manage seekers and profiles belonging to that unit.
- Can use existing VastAlly workflows.
- Cannot access VMVAdmin pages or platform-level administration.
- Cannot access another unit's data or administration.

**Seeker**
- Can access only the seeker-facing experience for the relevant unit.
- Cannot access UnitAdmin or VMVAdmin pages.
- Cannot access another unit's private data.

Authorization must be enforced on the server for pages, API routes, server actions and database operations.

Hiding navigation items or restricting client-side routes is not sufficient.

Never trust a unit ID supplied by the browser without validating it against the authenticated user's authorization.

## 5. Reuse existing VastAlly functionality for UnitAdmin

This is a major requirement.

The existing VastAlly experience should become the foundation of the UnitAdmin experience.

Reuse existing:
- Dashboard layout and widgets.
- Sidebar and navigation.
- Profile onboarding.
- Biodata upload and document extraction.
- Seeker management.
- Profile management.
- Candidate management.
- Submissions and matching workflows.
- Settings.
- Notifications.
- Existing validation and business logic.
- Existing responsive layouts and UI components.

The UnitAdmin experience should feel like the existing VastAlly application, not a newly designed replacement.

Adapt existing functionality to work with the active unit context.

For example:
- Every seeker created by a UnitAdmin belongs to that Unit.
- Every profile and biodata record belongs to that Unit.
- Every submission and matching record belongs to that Unit.
- Existing workflows should operate within the active Unit's data boundary.

Preserve the existing Seeker onboarding semantics:
- The logged-in person is the SEEKER.
- The uploaded biodata belongs to the opposite-gender CANDIDATE.
- The bride/groom terminology must adapt to the Seeker's gender.

Do not change established business rules without a clear technical necessity.

## 6. VMVAdmin — primary new development

Develop a dedicated VMVAdmin experience.

Reuse the existing application's design system, components and visual language. VMVAdmin may have its own navigation and information architecture, but it should look and feel like part of the same platform.

### VMVAdmin dashboard

Provide a platform-level overview with relevant metrics such as:
- Total units.
- Active units.
- Pending unit applications.
- Suspended units.
- Total UnitAdmins.
- Total seekers across units, where permitted.
- Recent unit activity.
- Pending administrative actions.

Do not fabricate metrics or introduce unnecessary complexity. Build the dashboard around actual available data.

### Unit application management

VMVAdmin should be able to:
- View submitted unit applications.
- Review application details.
- Approve or reject applications.
- Allocate a unique unit slug.
- Configure the unit name and basic information.
- Assign or provision the UnitAdmin.
- Activate or suspend a unit.
- View the unit's current status.

Use a clear application lifecycle, for example:

`SUBMITTED → UNDER_REVIEW → APPROVED / REJECTED → ACTIVE`

Adapt this to the existing application data model if relevant.

### Unit management

Provide a unit listing with:
- Unit name.
- Slug.
- UnitAdmin information.
- Status.
- Creation date.
- Relevant operational metrics.

Provide a unit detail page where VMVAdmin can inspect and manage the unit's configuration.

### Unit configuration

Support unit-level configuration such as:
- Name and display name.
- Slug.
- Logo and branding.
- Theme/design configuration, where supported by the existing design system.
- Contact information.
- Enabled features.
- Status.

Keep configuration extensible so additional unit-specific features can be introduced later.

### UnitAdmin management

VMVAdmin should be able to:
- View UnitAdmins.
- Assign a UnitAdmin to a unit.
- Review their account and assignment status.
- Change assignments where authorized.
- Suspend or revoke access.

Ensure role assignment and access changes are reflected in server-side authorization.

## 7. Multi-unit data architecture

Inspect the existing Firebase/Firestore architecture before deciding how to implement tenant isolation.

The platform must guarantee that one unit cannot access another unit's private data.

Evaluate these two approaches:

**Separate Firebase projects/databases per unit**
- Central VMV database stores platform-level information, unit registrations, slugs, UnitAdmin associations and configurations.
- Each unit has its own data store for seekers, profiles, submissions and unit-specific records.
- The unified Next.js application resolves the correct data store using validated unit context.


Do not silently choose an architecture that contradicts existing requirements or data structures.

Assess the current implementation and recommend the safest practical approach. Preserve existing data and workflows.

Do not implement complex automatic Firebase project provisioning unless it is necessary for the current milestone. Unit registration and configuration should be designed so automated provisioning can be introduced later.

## 8. Routing and experience resolution

Organise routing so that the platform can distinguish:

- VMVAdmin routes.
- UnitAdmin routes.
- Seeker-facing routes.
- Unit-specific public pages.

Use the existing routing conventions where possible.

The active unit must be resolved from the URL and validated against the database/configuration.

Examples are illustrative; choose the route structure that best fits the existing codebase.

Do not allow a user to gain access to another unit by manually changing the URL.

Unauthenticated users should be directed through the existing Yet Vast Auth flow.

## 9. UI and styling constraints

This project must retain the existing VastAlly visual identity and UI implementation.

Mandatory:
- Reuse existing styles, layouts, components and design tokens.
- Use CSS Modules.
- Do not introduce Tailwind CSS.
- Do not introduce a second design system.
- Avoid unnecessary UI redesigns.
- Maintain responsive behaviour.
- Reuse existing form components, dialogs, tables, cards and navigation wherever practical.

VMVAdmin is the primary new interface, but it must remain visually consistent with VastAlly.

## 10. Implementation discipline

- Use TypeScript and existing project conventions.
- Avoid unnecessary dependencies.
- Do not duplicate existing business logic.
- Keep platform-level and unit-level responsibilities clearly separated.
- Use reusable components and services.
- Keep authorization checks centralised and testable.
- Preserve existing integrations.
- Avoid breaking existing VastAlly functionality during migration.
- Do not introduce mock data into production workflows.

Implement in phases:

**Phase 1 — Architecture and terminology**
- Inspect existing implementation.
- Map existing roles, routes, components and data.
- Establish the UnitAdmin terminology.
- Define the unified application architecture.
- Implement the necessary role and unit context foundations.

**Phase 2 — VMVAdmin**
- VMVAdmin layout and navigation.
- Dashboard.
- Unit application review.
- Unit creation and management.
- UnitAdmin assignment and management.
- Unit configuration.

**Phase 3 — Existing VastAlly adaptation**
- Reuse existing dashboard for UnitAdmin.
- Connect existing profile onboarding and workflows to unit context.
- Enforce unit-level data isolation.
- Preserve existing UI and functionality.

**Phase 4 — Seeker experience**
- Adapt existing seeker-facing experience to the unit context.
- Ensure seeker access is restricted to the relevant unit.
- Preserve existing onboarding and candidate semantics.

**Phase 5 — Security and regression testing**
- Test all role-based access boundaries.
- Test cross-unit isolation.
- Test direct URL access.
- Test API and server-action authorization.
- Test existing onboarding and profile workflows.
- Run existing tests, lint, typecheck and production build.

## 11. Acceptance criteria

The implementation is complete only when:

1. There is one Next.js application and one deployment serving all units.
2. VMVAdmin can manage the platform and its units.
3. UnitAdmin can access only their assigned unit.
4. Seeker can access only the relevant seeker experience.
5. Existing VastAlly dashboard and onboarding functionality are reused rather than rebuilt.
6. Existing styles and CSS Modules are preserved.
7. All user-facing Broker terminology has been replaced with UnitAdmin.
8. Cross-unit data access is prevented server-side.
9. Existing functionality continues to work.
10. The application passes tests, lint, typecheck and production build.
```

---

## Part B — Initial Repository Findings

1. **Framework & Tooling (`package.json`):**
   - Next.js `15.1.11` (App Router), React `19.0.0`, TypeScript `5.6.3`, Vitest `2.1.9`.
   - Styling strictly uses CSS Modules and design tokens in `lib/tokens/tokens.css` with `lucide-react` icons; no Tailwind CSS or external UI component library was present.
   - No `format:check` script is configured in `package.json`; available quality scripts are `lint`, `typecheck`, `test`, and `build`.
2. **Authentication & Sessions (`lib/auth/*`, `@yetvast/auth` `^0.3.2`):**
   - Authentication relied solely on central Yet Vast Auth (OAuth2 PKCE + server discovery + HMAC-SHA256 HTTP-only host-bound session cookie via `lib/auth/session.ts` and `lib/auth/oauth.ts`).
   - Roles were binary (`ADMIN` vs `MATCH_SEEKER`), resolved statically from `YETVAST_APP_ADMIN_USER_IDS`.
   - Sessions lacked `sessionId`, per-session revocation (`session_revocations`), or per-unit assignment lookups (`UnitAdmin`).
3. **Broker Terminology Scan:**
   - Searching the repository confirmed zero matrimony domain references to "Broker"; legacy unit operators were labeled `"ADMIN"` / `"Admin"` / `"Administrator"`.
   - Internal `@yetvast/auth` / `@yetvast/github-storage` OAuth GitHub token brokerage functions (`brokerGitHubStorageToken`) refer to server-side credential brokerage rather than matrimony domain roles and were preserved untouched.
4. **Data Stores & Storage (`lib/db/*`, `lib/storage/*`, `lib/github/*`):**
   - Seven store families (`profiles`, `seekers`, `submissions`, `seeker_submissions`, `notifications`, `app_config`, `github_connections`) resolved via top-level global singletons pointing at single root collections in Firestore (`firestore-*.ts`), flat root keys in `local-file-db.ts`, or single in-memory instances.
   - `firestore.rules` already enforces deny-all client access (`allow read, write: if false;`), keeping all database reads/writes strictly behind the trusted Next.js server authority via `firebase-admin`.
   - Document storage (`FirebasePrivateDocumentStorage`, `LocalPrivateDocumentStorage`) and GitHub biodata uploads (`lib/github/github-storage.ts`) wrote globally under flat root prefixes (`documents/`, `appData/{submissionId}/`, `appData/config/`).
5. **Existing Dashboard & Seeker Workflows:**
   - Rich UI and services already existed for moderation/dashboard (`components/admin/AdminDashboard.tsx`), settings + GitHub provisioning (`app/admin/settings/AdminSettingsForm.tsx`), dual-mode seeker add/edit flows (`components/add-profile/AddProfileForm.tsx`, `components/biodata/EditSeekerBiodataClient.tsx`, `app/addprofile/page.tsx`, `app/editBioData/[seekerUniqueId]/page.tsx`), opposite-gender seeker onboarding (`components/seeker/SeekerOnboarding.tsx`, `lib/seeker/identity.ts`), profile creation (`components/profile/ProfileWorkflowContainer.tsx`), public feed (`app/feed/page.tsx`), and isolated `/test` fixture tooling (`services/test-seed.service.ts`).
   - All existing components hardcoded `/api/*` endpoints and `"ADMIN"` checks rather than unit-scoped context.

---

## Part C — Implementation Report

### 1. Multi-Unit Architecture Decision
- **Central VMV Control Plane (`vmv_units`, `vmv_unit_applications`, `vmv_unit_admins`, `vmv_audit_logs`, `vmv_platform_settings`, `vmv_session_revocations`):** Stores registered unit metadata, allocated slugs, feature flags, theme tokens, UnitAdmin assignments (supporting pre-login email claim via pending email invite or direct `yvUserId`), audit trails, and revocation watermarks (`revokeSessionById`, `revokeAllUserSessionsBefore`).
- **Pluggable Per-Unit Data Plane (`lib/db/firebase-registry.ts`, `lib/db/index.ts`):**
  - Supports **Dedicated Firebase App / Named Database** (`mode: "dedicated_firebase_app"` with `firebaseProjectId`, optional `firebaseDatabaseId`, `credentialsEnvKey`, optional dedicated `storageBucket`, and `provisioningStatus` designed so automated provisioning can plug in cleanly later without blocking current milestones).
  - Supports **Unit-Scoped Firestore & Isolated Partitions** (`mode: "unit_scoped_firestore"`, routing non-legacy units to `units/{unitId}/{collection}` subcollections in Firestore, `unitPartitions[unitId]` in `local-file-db.ts`, isolated per-unit `InMemory*` stores, storage paths `units/{unitId}/...`, and private GitHub folders `appData/units/{unitId}/...`).
  - Preserves 100% backward compatibility for the foundational default unit (`unitId: "vastalliance"` / `isLegacyDefaultUnit: true`) on legacy root paths so existing Firestore documents and fixtures continue functioning without destructive schema migration.

### 2. Authorization & Isolation Model
- **Canonical Roles (`types/user.ts`, `lib/auth/role-utils.ts`, `lib/auth/rbac.ts`):**
  - Standardized roles to `VMV_ADMIN`, `UNIT_ADMIN`, and `SEEKER` (while keeping read/write compatibility mapping for persisted `"ADMIN"` and `"MATCH_SEEKER"` tags/records).
  - Separated pure client-safe helpers (`lib/auth/role-utils.ts`) from server-only DB/env authorization helpers (`lib/auth/rbac.ts`) to prevent server modules (`firebase-admin`, `fs/promises`) from bundling into Client Components during `next build`.
- **Server Authorization Context (`lib/auth/context.ts`):**
  - Resolves authoritative session validity (`evaluateSessionValidity`), live VMVAdmin allowlist (`YETVAST_VMV_ADMIN_USER_IDS` + `YETVAST_APP_ADMIN_USER_IDS`), live UnitAdmin assignments from the central store (including atomic claim of pending email-invited UnitAdmin assignments), active `unitId`/`unitSlug` from server URL parameters, and computed `unitRole` (`"UNIT_ADMIN"` only if `VMV_ADMIN` or explicitly assigned to that exact unit; otherwise `"SEEKER"`).
  - Never trusts browser-supplied `unitId` or client role assertions.
- **Boundary Enforcement:**
  - `requireVmvAdminApi()` (`lib/api/vmv-auth.ts`) and `app/vmv-admin/layout.tsx` strictly reject unauthenticated (`401`) and non-`VMV_ADMIN` (`403`) requests before any data queries execute.
  - `resolveUnitAdminApi()` (`lib/api/unit-auth.ts`) and `assertUnitAdminAccess()` strictly enforce active unit status (`403` when suspended/archived for non-`VMV_ADMIN`) and explicit `assignedUnitIds.includes(unit.unitId)`. Cross-unit URL manipulation returns `403`.
  - `resolveUnitSeekerApi()` enforces valid un-revoked sessions (`401`) and active unit status (`403` if suspended/archived).
  - `handleGitHubContentGet` validates strict path ownership (`filePath.startsWith(getUnitAppDataPrefix(unit) + "/")`), denying cross-unit `appData/units/...` reads with `403`.
  - Assigning, suspending, revoking, or reassigning a UnitAdmin invokes `revokeAllUserSessionsBefore()`, invalidating active session cookies immediately.

### 3. Files Created
- **Types & Slugs:**
  - `types/vmv.ts`
  - `lib/vmv/slug.ts`
  - `lib/vmv/unit-resolver.ts`
  - `lib/vmv/unit-pages.tsx`
- **Auth, RBAC, Revocation & API Middleware:**
  - `lib/auth/role-utils.ts`
  - `lib/auth/revocation.ts`
  - `lib/auth/context.ts`
  - `lib/api/vmv-auth.ts`
  - `lib/api/unit-auth.ts`
  - `lib/api/unit-handlers.ts`
- **Database Registry & Control Plane Stores:**
  - `lib/db/firebase-registry.ts`
  - `lib/db/vmv-types.ts`
  - `lib/db/in-memory-vmv-store.ts`
  - `lib/db/firestore-vmv-store.ts`
- **Platform Services:**
  - `services/vmv-platform.service.ts`
- **VMVAdmin, Application & Public Unit UI Components:**
  - `components/vmv/VmvAdmin.module.css`
  - `components/vmv/VmvAdminNav.tsx`
  - `components/vmv/VmvOverviewClient.tsx`
  - `components/vmv/VmvApplicationsClient.tsx`
  - `components/vmv/VmvUnitsClient.tsx`
  - `components/vmv/VmvUnitDetailClient.tsx`
  - `components/vmv/VmvUnitAdminsClient.tsx`
  - `components/vmv/VmvPlatformSettingsClient.tsx`
  - `components/vmv/UnitApplicationForm.tsx`
  - `components/feed/PublicFeedClient.tsx`
- **App Router Pages — VMVAdmin & Unit Application:**
  - `app/vmv-admin/layout.tsx`
  - `app/vmv-admin/page.tsx`
  - `app/vmv-admin/applications/page.tsx`
  - `app/vmv-admin/units/page.tsx`
  - `app/vmv-admin/units/[unitId]/page.tsx`
  - `app/vmv-admin/unit-admins/page.tsx`
  - `app/vmv-admin/settings/page.tsx`
  - `app/apply/page.tsx`
- **App Router Pages — Context-Aware Multi-Unit (`/[unitSlug]/...`):**
  - `app/[unitSlug]/layout.tsx`
  - `app/[unitSlug]/page.tsx`
  - `app/[unitSlug]/feed/page.tsx`
  - `app/[unitSlug]/addprofile/page.tsx`
  - `app/[unitSlug]/editBioData/[seekerUniqueId]/page.tsx`
  - `app/[unitSlug]/onboarding/page.tsx`
  - `app/[unitSlug]/admin/page.tsx`
  - `app/[unitSlug]/adminDahsboard/page.tsx`
  - `app/[unitSlug]/admin/settings/page.tsx`
  - `app/[unitSlug]/admin/test/page.tsx`
  - `app/[unitSlug]/admin/settings/test/page.tsx`
- **API Routes — VMVAdmin, Public Units & Unit-Scoped (`/api/units/[unitSlug]/...`):**
  - `app/api/units/route.ts`
  - `app/api/unit-applications/route.ts`
  - `app/api/vmv-admin/overview/route.ts`
  - `app/api/vmv-admin/applications/route.ts`
  - `app/api/vmv-admin/applications/[applicationId]/review/route.ts`
  - `app/api/vmv-admin/units/route.ts`
  - `app/api/vmv-admin/units/[unitId]/route.ts`
  - `app/api/vmv-admin/unit-admins/route.ts`
  - `app/api/vmv-admin/unit-admins/[assignmentId]/route.ts`
  - `app/api/vmv-admin/settings/route.ts`
  - `app/api/units/[unitSlug]/feed/route.ts`
  - `app/api/units/[unitSlug]/config/route.ts`
  - `app/api/units/[unitSlug]/config/image/route.ts`
  - `app/api/units/[unitSlug]/notifications/route.ts`
  - `app/api/units/[unitSlug]/profiles/route.ts`
  - `app/api/units/[unitSlug]/profiles/[profileId]/route.ts`
  - `app/api/units/[unitSlug]/seekers/route.ts`
  - `app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route.ts`
  - `app/api/units/[unitSlug]/seeker/submissions/route.ts`
  - `app/api/units/[unitSlug]/seeker/submissions/[submissionId]/route.ts`
  - `app/api/units/[unitSlug]/seeker/upload/route.ts`
  - `app/api/units/[unitSlug]/submissions/route.ts`
  - `app/api/units/[unitSlug]/submissions/[submissionId]/route.ts`
  - `app/api/units/[unitSlug]/submissions/[submissionId]/document/route.ts`
  - `app/api/units/[unitSlug]/upload/route.ts`
  - `app/api/units/[unitSlug]/github-content/route.ts`
  - `app/api/units/[unitSlug]/github/connect/route.ts`
  - `app/api/units/[unitSlug]/github/connection/route.ts`
  - `app/api/units/[unitSlug]/github/repository/create/route.ts`
  - `app/api/units/[unitSlug]/admin/stats/route.ts`
  - `app/api/units/[unitSlug]/admin/profiles/route.ts`
  - `app/api/units/[unitSlug]/admin/seekers/route.ts`
  - `app/api/units/[unitSlug]/admin/submissions/route.ts`
  - `app/api/units/[unitSlug]/admin/seeker-submissions/route.ts`
  - `app/api/units/[unitSlug]/admin/moderation/route.ts`
  - `app/api/units/[unitSlug]/admin/notifications/route.ts`
  - `app/api/units/[unitSlug]/admin/settings/route.ts`
  - `app/api/units/[unitSlug]/admin/test-data/route.ts`
- **Security & Multi-Unit Test Suites:**
  - `tests/vmv-platform.test.ts`
  - `tests/multi-unit-isolation.test.ts`

### 4. Files Modified
- **Types & Data Layer:**
  - `types/user.ts`, `types/profile.ts`, `types/seeker.ts`
  - `lib/db/index.ts`, `lib/db/local-file-db.ts`, `lib/db/profile-query-helpers.ts`
  - `lib/db/firestore-store.ts`, `lib/db/firestore-seeker-store.ts`, `lib/db/firestore-submission-store.ts`, `lib/db/firestore-seeker-submission-store.ts`, `lib/db/firestore-notification-store.ts`, `lib/db/firestore-config-store.ts`, `lib/db/firestore-github-connection-store.ts`
  - `lib/storage/firebase-storage.ts`, `lib/storage/index.ts`
  - `lib/github/github-storage-auth.ts`, `lib/github/github-storage.ts`
- **Auth & Services:**
  - `lib/auth/session.ts`, `lib/auth/oauth.ts`, `lib/auth/rbac.ts`, `lib/seeker/profile.ts`, `lib/test-data/modules.ts`
  - `services/profile.service.ts`, `services/moderation.service.ts`, `services/notification.service.ts`, `services/submission.service.ts`, `services/seeker.service.ts`, `services/seeker-submission.service.ts`, `services/admin-config.service.ts`, `services/test-seed.service.ts`
- **OAuth & Legacy API Routes (delegated to shared handlers & live session revocation):**
  - `app/api/auth/signin/route.ts`, `app/api/auth/callback/route.ts`, `app/api/auth/signout/route.ts`, `app/api/auth/me/route.ts`
  - All 28 legacy routes under `app/api/admin/*`, `app/api/config/*`, `app/api/feed/route.ts`, `app/api/github/*`, `app/api/github-content/route.ts`, `app/api/notifications/route.ts`, `app/api/profiles/*`, `app/api/seeker/*`, `app/api/seekers/*`, `app/api/submissions/*`, `app/api/upload/route.ts`
- **UI Layouts, Adapted VastAlly Components & Root Pages:**
  - `app/layout.tsx`, `app/page.tsx`, `app/feed/page.tsx`, `app/vastalliance/page.tsx`, `app/addprofile/page.tsx`, `app/editBioData/[seekerUniqueId]/page.tsx`, `app/adminDahsboard/page.tsx`, `app/adminDahsboard/test/page.tsx`, `app/admin/settings/page.tsx`, `app/admin/settings/test/page.tsx`
  - `components/layout/Navbar.tsx`, `components/admin/AdminDashboard.tsx`, `components/admin/AdminUnauthorizedCard.tsx`, `components/admin/ModuleTestDataWorkbench.tsx`, `app/admin/settings/AdminSettingsForm.tsx`, `components/add-profile/AddProfileForm.tsx`, `components/biodata/EditSeekerBiodataClient.tsx`, `components/profile/ProfileForm.tsx`, `components/profile/ProfileWorkflowContainer.tsx`, `components/seeker/SeekerOnboarding.tsx`
- **Aligned Existing Tests (role & UnitAdmin terminology updates only):**
  - `tests/auth-session.test.ts`, `tests/moderation-service.test.ts`, `tests/oauth-discovery.test.ts`, `tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/add-profile-and-edit-biodata.test.ts`, `tests/admin-settings-dynamic-config.test.tsx`, `tests/test-data-workflow.test.ts`

### 5. Files Removed
- None. All legacy root routes remain intact as backward-compatible wrappers over the shared default unit logic.

---

## Part D — Verification

All checks were executed **after the final code edit** on `2026-12-16`:

| Check | Command | Outcome | Observed Details |
|---|---|---|---|
| **Lint** | `npm.cmd run lint` | **Passed (Exit 0)** | 0 ESLint errors; pre-existing `@next/next/no-img-element` warnings on dynamic `<img>` preview elements only |
| **Typecheck** | `npm.cmd run typecheck` | **Passed (Exit 0)** | `tsc --noEmit` completed with 0 TypeScript errors |
| **Test Suite** | `npm.cmd test` | **Passed (Exit 0)** | **18 passed (18)** test files, **130 passed (130)** tests (`Duration 12.50s`), using in-memory/local isolated stores and mocked Yet Vast Auth HTTP authorities where applicable |
| **Production Build** | `npm.cmd run build` | **Passed (Exit 0)** | `next build` (Next.js 15.1.11) compiled successfully; generated 29/29 routes across `/`, `/vmv-admin/*`, `/apply`, `/[unitSlug]/*`, legacy routes, and all API endpoints |
| **Formatting** | — | **Not Configured** | No `format` or `format:check` script is defined in `package.json` |

### Verification Scope Notes
- Existing suites updated solely for standardized roles (`VMV_ADMIN`, `SEEKER`), error strings (`UnitAdmin privileges required`), OAuth redirect destination (`/vmv-admin` for `VMV_ADMIN`), and `UnitAdmin` / `Unit Display Name` labels are listed in Part C (`tests/*`). No assertions covering data isolation, ownership checks, CSRF, or input validation were relaxed or skipped.
- Tests ran against in-memory and local temp test stores rather than a live Cloud Firestore instance or deployed Firebase Auth environment.

---

## Part E — Remaining Work

1. **Automated Firebase Project / Database Provisioning (Intentionally Deferred):**
   - `UnitDataStoreConfig` supports `mode: "dedicated_firebase_app"` with `firebaseProjectId`, `firebaseDatabaseId`, `credentialsEnvKey`, `storageBucket`, and `provisioningStatus: "MANUAL_CONFIG" | "PROVISIONING_PENDING" | "READY"`. Automated GCP/Firebase resource provisioning hooks can be added later without changing Control Plane or Data Plane contracts.
2. **Yet Vast Auth Consumer Origin & Callback Registration:**
   - Ensure the production/staging deployment origin (e.g., `https://vmv.yetvast.com`) is registered in Yet Vast Auth with callback URL `https://vmv.yetvast.com/api/auth/callback`. All multi-unit routes share this single callback and use signed `returnTo` state parameters to redirect authenticated users back to their unit (`/{unitSlug}/admin` or `/{unitSlug}`) or `/vmv-admin`.
3. **Environment Variable Configuration (Production / Staging):**
   - Configure `YETVAST_VMV_ADMIN_USER_IDS` (or legacy `YETVAST_APP_ADMIN_USER_IDS`) with comma-separated canonical Yet Vast user IDs authorized for `/vmv-admin`.
   - When assigning a unit `dataStoreConfig.mode = "dedicated_firebase_app"` with `credentialsEnvKey` (e.g., `UNIT_BHAGASWAMI_FIREBASE_SA_JSON`), define the matching server environment variable containing the service account JSON before activating that unit.
   - Ensure `SESSION_SECRET`, `YETVAST_AUTH_ORIGIN`, `YETVAST_AUTH_CLIENT_SECRET`, and central `FIREBASE_*` credentials are provisioned in production.
4. **Recommended Pre-Launch Staging Checks:**
   - Run manual browser QA with a live Google login through Yet Vast Auth across `VMV_ADMIN` (`/vmv-admin`), assigned `UNIT_ADMIN` (`/{unitSlug}/admin`), and `SEEKER` (`/{unitSlug}`, `/{unitSlug}/addprofile`, `/{unitSlug}/feed`).
   - Run an integration smoke test against the Firebase Local Emulator Suite (`FIRESTORE_EMULATOR_HOST`) to verify `FirestoreVmvControlPlaneStore` transactions and `units/{unitId}/...` Firestore subcollection rules/indexes in a GCP project.
