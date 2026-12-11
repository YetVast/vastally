# Implementation Record — Module `/test` Test-Data Workflow & Isolated Test Database

**Date:** 2026-12-11  
**Product:** VastAlliance (`vastally`)  
**Scope:** Removal of `/testasadmin` & `/testasseeker`, Admin-Protected Module `/test` Test-Data Workflow, CSRF-Protected Seeding/Cleanup API, Shared Module-Aware Fixture Seeder, Isolated Local/CI Test Database & CLI (`db:test:setup`), and Environment/Production Safety Guards  
**Status:** Implemented & Verified (Vitest 16/16 files & 122/122 tests, `tsc --noEmit`, `next lint`, `next build`, and `npm.cmd run db:test:setup` / `cleanup` passing; live Cloud Firestore emulator / browser interactive session QA not executed locally)

---

## Part A — Original Implementation Prompt

### Verbatim Original Prompt

````markdown
Work in the existing YVSol Vast Alliance codebase open in Antigravity. **Inspect the real application, then implement the change. Do not stop after giving a plan, and do not invent modules, fields, routes, or database conventions.**

## Requested change

Remove the old `/testasadmin` and `/testasseeker` routes. Give developers a repeatable way to populate each module with realistic test data, with an admin-accessible `/test` workflow from that module’s admin screen.

## First inspect

Trace the existing route definitions, admin screens, role checks, database models and relationships, and any current seed scripts or test fixtures. Find all references to the two old routes, including navigation and tests. Use the actual module names and valid model states you find in the codebase.

Briefly state what you found, then continue directly into the implementation.

## Implement

1. **Remove the two old routes** and their test-only navigation or handlers. Do not leave aliases that still expose them. Keep the normal admin and seeker login and access flows intact.

2. **Add a module-level `/test` workflow for admins.** For each existing admin module screen, follow its current URL structure so an admin can reach that module’s test-data action by adding `/test` (for example, `/admin/<module>/test`, adapted to the real routes). The page should identify the module and offer an explicit “Add test data” action. Enforce the existing admin role check on the server; hiding a link in the UI is not authorization.

3. **Seed through shared, module-aware code.** Put fixture creation in the project’s existing seed/service layer, not in route handlers. Generate synthetically named, realistic records that satisfy the real schema and relationships. Cover the module’s actual statuses and useful screen scenarios, including sparse and populated records where supported. Do not create invalid enum values or guess at fields.

4. **Make seeding repeatable and scoped.** Running the action twice must not create duplicate fixture sets. Use the project’s existing unique keys or a clear fixture marker. Show the admin a useful summary of what was created or already present. Any cleanup must target only these fixtures.

5. **Use an isolated test database.** Follow the repository’s existing configuration patterns to add or improve a dedicated local/CI test database setup and a documented command to initialize and seed it. Test routes and fixture actions must be unavailable outside approved development/test environments. Fail safely if the configured database appears to be production; never seed, reset, or clean production data.

6. **Keep page loads safe.** A GET to a `/test` page must not write to the database. The explicit action must submit a POST (or the framework’s equivalent protected mutation) and include the project’s normal CSRF protections.

## Acceptance checks

- `/testasadmin` and `/testasseeker` are no longer registered or linked.
- An admin can open the `/test` action from every existing admin module screen and seed that module’s fixtures.
- A non-admin cannot seed by opening the page or calling its mutation endpoint directly.
- Repeating a seed is safe; unrelated records are untouched.
- Production configuration cannot expose or run the test-data action.
- The documented test-database setup and seed command work with the project’s existing stack.

Update or add focused tests for the removed routes, authorization, environment guard, and repeatable seeding. Run the relevant checks. Finish with a concise summary of the routes removed, the `/test` workflow, the database/seed command, and the checks run. If a requirement conflicts with the app’s existing architecture, explain the conflict and implement the closest safe fit rather than silently skipping it.
````

### Supplementary Context Confirmed During Inspection
- On Windows PowerShell, `npm.ps1` execution policy is restricted; all `npm` scripts ran cleanly via `npm.cmd` and Node `v26.7.0`.
- `java` / Firebase Local Emulator CLI is not installed in the local environment, so the default zero-dependency local/CI test database uses a persistent JSON file store (`data/test-db/vastally-test.json`) alongside first-class support for `FIRESTORE_EMULATOR_HOST`.

---

## Part B — Initial Repository Findings

1. **Old Routes & Test-Mode Coupling:**
   - `app/testasadmin/page.tsx` rendered `AdminDashboard` with `isTestMode={true}` (passing `includeTest=true` to `/api/admin/stats`, `/api/admin/profiles`, `/api/admin/seeker-submissions`, and a `Clean Up Test Data` button calling `DELETE /api/admin/seeker-submissions`).
   - `app/testasseeker/page.tsx` and `app/testasseeker/TestSeekerWorkbench.tsx` rendered `SeekerOnboarding` with `isTestMode={true}` and linked to `/testasadmin` and `/adminDahsboard`.
   - `app/vastalliance/page.tsx` linked admins to `/testasseeker`, `components/admin/AdminDashboard.tsx` contained the `ADMIN TEST ROUTE (/testasadmin)` banner, `components/seeker/SeekerOnboarding.tsx` contained the `TEST SEEKER ROUTE (/testasseeker)` banner, and `tests/seeker-routes-and-ui.test.ts` asserted on `/testasadmin` and `/testasseeker`.
2. **Existing Admin Screens & URL Structure:**
   - `/admin` (`app/admin/route.ts`) redirects to `/adminDahsboard`.
   - `/adminDahsboard` (`app/adminDahsboard/page.tsx`, `components/admin/AdminDashboard.tsx`) hosts four module tabs on a single route (`?tab=profiles|seekers|submissions|seeker-submissions`):
     - `profiles` — Candidate Profiles (`IProfileStore` / `ProfileRecord`)
     - `seekers` — Seeker Profiles (`ISeekerStore` / `SeekerRecord`)
     - `submissions` — Document Submissions (`ISubmissionStore` / `DocumentSubmissionRecord`)
     - `seeker-submissions` — Seeker Biodata (`ISeekerSubmissionStore` / `SeekerSubmissionRecord`)
   - `/admin/settings` (`app/admin/settings/page.tsx`, `app/admin/settings/AdminSettingsForm.tsx`) manages `VastAllianceConfig` (`IConfigStore` -> `app_config/vastalliance_config`) and GitHub repository connection status.
   - Note on architecture fit: Because the four core modules share the single tabbed `/adminDahsboard` page rather than separate `/admin/<module>` pages, adding `/test` to the real routes yields `/adminDahsboard/test` (supporting `?module=profiles|seekers|submissions|seeker-submissions` and tab switching) and `/admin/settings/test`.
3. **Role Checks, Auth & CSRF:**
   - `lib/auth/session.ts` verifies the host-bound HMAC-SHA256 `yv_alliance_session` cookie (`getSessionUser()`).
   - `lib/auth/rbac.ts` computes `"ADMIN"` vs `"MATCH_SEEKER"` via `YETVAST_APP_ADMIN_USER_IDS` and enforces `assertAuthenticated` / `assertAdmin`.
   - `docs/security/AUTHORIZATION_AND_SECURITY.md` specifies SameSite=Lax cookies and `Origin`/`Referer` header verification for CSRF protection, though API routes did not yet have a shared `Origin`/`Referer`/token helper.
4. **Database Models, Relationships & Persistence:**
   - `lib/db/index.ts` used `Firestore*Store` only when `hasFirebase() && process.env.NODE_ENV === "production"`, falling back to non-persistent in-memory `Map` stores (`InMemory*Store`) in development and tests.
   - `lib/storage/index.ts` used `LocalPrivateDocumentStorage` under `data/private-documents/` in non-production.
   - No seed scripts or test database initialization commands existed in `package.json` (only `tests/fixtures/sampleBiodata.ts` existed as an OCR text fixture).

---

## Part C — Implementation Report

### Files Removed
- `app/testasadmin/page.tsx`
- `app/testasseeker/page.tsx`
- `app/testasseeker/TestSeekerWorkbench.tsx`

### Files Created
- `lib/test-data/environment.ts` — Environment and database safety guard (`inspectTestDataEnvironment`, `isTestDataEnvironmentAllowed`, `assertSafeTestDataEnvironment`, `TestDataEnvironmentError`, `resolveConfiguredTestDbPath`). Blocks `NODE_ENV=production`, `VERCEL_ENV=production`, `APP_ENV=production`, `VASTALLY_ENV=production`, production origins, production-looking Firebase identifiers, and unapproved non-emulator Cloud Firestore credentials.
- `lib/test-data/modules.ts` — Registry (`TEST_DATA_MODULES`, `TEST_DATA_MODULE_ORDER`, `DASHBOARD_TEST_DATA_MODULES`) mapping the five real admin modules (`profiles`, `seekers`, `submissions`, `seeker-submissions`, `settings`) to their real routes, `/test` URLs, collections, and scenarios.
- `lib/db/profile-query-helpers.ts` — Shared projection (`projectPublicProfile`), sensitive detail filtering (`isSensitiveProfileDetail`), admin listing pagination/search (`filterAndPaginateProfiles`), public feed filtering (`filterAndPaginatePublicProfiles`), and overview stats (`computeProfileStats`).
- `lib/db/local-file-db.ts` — Atomic, serialized JSON-file isolated test database (`LocalTestDatabaseFile`, schema header `databaseKind: "vastally-isolated-test-db"`) and seven store adapters (`LocalFileProfileStore`, `LocalFileSeekerStore`, `LocalFileSubmissionStore`, `LocalFileSeekerSubmissionStore`, `LocalFileNotificationStore`, `LocalFileConfigStore`, `LocalFileGitHubConnectionStore`) delegating query/transaction semantics to `InMemory*Store` snapshots.
- `lib/auth/csrf.ts` — Shared CSRF protection (`issueCsrfToken`, `verifyCsrfToken`, `assertSameOriginMutation`, `assertProtectedMutation`, `CsrfValidationError`) enforcing `Sec-Fetch-Site`, `Origin`/`Referer` verification against the approved origin, and HMAC-SHA256 user+scope-bound tokens.
- `services/test-seed.service.ts` — Shared, module-aware, idempotent fixture seeding and scoped cleanup service (`TestSeedService`: `getModuleStatus`, `seedModuleAsAdmin`, `cleanupModuleAsAdmin`, `seedAllModulesFromCli`, `seedModuleFromCli`, `cleanupAllModulesFromCli`).
- `app/api/admin/test-data/route.ts` — Protected `GET` (read-only status) and `POST` (`action: "seed" | "cleanup"`) handler enforcing production `404`, `getSessionUser()`, `assertAdmin()`, `assertSafeTestDataEnvironment()`, and `assertProtectedMutation()`.
- `components/admin/AdminUnauthorizedCard.tsx` — Shared 403 unauthorized view for admin `/test` routes.
- `components/admin/TestEnvironmentBlockedCard.tsx` — Safe-fail UI card shown when non-prod runtime detects production-looking database credentials.
- `components/admin/ModuleTestDataWorkbench.tsx` & `components/admin/ModuleTestDataWorkbench.module.css` — Interactive CSS-Module workbench identifying the active module, isolated target DB, fixture inventory, explicit `"Add test data"` (`POST`) and scoped `"Clean up module fixtures"` (`POST`) buttons, and summary of created/already-present/preserved/removed items.
- `app/adminDahsboard/test/page.tsx` — Server Component handling `/adminDahsboard/test?module=profiles|seekers|submissions|seeker-submissions` (`notFound()` in production, redirect if unauthenticated, `AdminUnauthorizedCard` for non-admins, zero DB writes on GET).
- `app/admin/settings/test/page.tsx` — Server Component handling `/admin/settings/test` with identical server-side guards and read-only status rendering.
- `scripts/test-db-cli.ts` & `scripts/test-db.mjs` — Cross-platform Node/esbuild CLI runner supporting `init`, `seed`, `setup`, and `cleanup` (plus `--module=<id>`), loading `.env.test`/`.env.local` without overriding explicit process environment variables.
- `.env.test.example` — Template for isolated local/CI test database configuration (`VASTALLY_DB_MODE="local-test-db"`, `VASTALLY_TEST_DB_PATH="data/test-db/vastally-test.json"`).
- `tests/test-data-workflow.test.ts` — 7 integration/unit tests covering removed routes, admin `/test` UI links, 401/403 authorization, GET write safety, CSRF/Origin/Sec-Fetch-Site validation, production environment & production-DB guards, repeatable seeding + scoped cleanup across all 5 modules, and CLI subprocess execution.

### Files Modified
- `app/vastalliance/page.tsx` — Removed `/testasseeker` link and copy for admins; kept seeker onboarding intact.
- `app/page.tsx` — Removed `isTestMode={false}` prop passed to `SeekerOnboarding`.
- `components/seeker/SeekerOnboarding.tsx` — Removed `isTestMode` prop, `TEST SEEKER ROUTE (/testasseeker)` banner, and simulation reset buttons.
- `components/admin/AdminDashboard.tsx` — Removed `isTestMode`, `ADMIN TEST ROUTE (/testasadmin)` banner, and `handleCleanupTestData`; added `testDataEnabled` prop rendering `Test Data` links to `/adminDahsboard/test?module=<tab>` inside all four module toolbars (`profiles`, `seekers`, `submissions`, `seeker-submissions`).
- `app/adminDahsboard/page.tsx` — Passes `testDataEnabled={isTestDataEnvironmentAllowed()}` to `AdminDashboard`.
- `app/admin/settings/page.tsx` — Passes `testDataEnabled={isTestDataEnvironmentAllowed()}` to `AdminSettingsForm`.
- `app/admin/settings/AdminSettingsForm.tsx` — Added `testDataEnabled` prop rendering `<Link href="/admin/settings/test">Test Data</Link>` in the header when enabled.
- `app/api/admin/seeker-submissions/route.ts` — Added `assertSafeTestDataEnvironment()` guard to `DELETE`.
- `lib/auth/session.ts` — Exported `getSessionSecret()` for reuse by `lib/auth/csrf.ts`.
- `lib/db/index.ts` — Added `local-test-db`, `firestore-emulator`, `firestore-test-project`, and `memory` backend routing plus `resetAllStoresForTesting()`.
- `lib/db/types.ts`, `lib/db/in-memory-store.ts`, `lib/db/firestore-store.ts` — Added `deleteProfileById`, snapshot export/import, and shared `profile-query-helpers`.
- `lib/db/seeker-types.ts`, `lib/db/in-memory-seeker-store.ts`, `lib/db/firestore-seeker-store.ts` — Added transactional `deleteSeekerById` (cleaning `seekers` and `seeker_name_index`) and snapshot export/import.
- `lib/db/submission-types.ts`, `lib/db/in-memory-submission-store.ts`, `lib/db/firestore-submission-store.ts` — Added `deleteSubmissionById` and snapshot export/import.
- `lib/db/seeker-submission-types.ts`, `lib/db/in-memory-seeker-submission-store.ts`, `lib/db/firestore-seeker-submission-store.ts` — Added `deleteSubmissionById` and snapshot export/import.
- `lib/db/notification-types.ts`, `lib/db/in-memory-notification-store.ts`, `lib/db/firestore-notification-store.ts` — Added `deleteAdminNotificationById`, `deleteUserNotificationById`, and snapshot export/import.
- `lib/db/in-memory-config-store.ts`, `lib/db/in-memory-github-connection-store.ts` — Added snapshot export/import.
- `.gitignore` — Added `data/` so isolated test database JSON and local document storage files are ignored.
- `.env.example` — Documented `VASTALLY_DB_MODE`, `VASTALLY_TEST_DB_PATH`, and `FIRESTORE_EMULATOR_HOST`.
- `package.json` — Added `db:test:init`, `db:test:seed`, `db:test:setup`, and `db:test:cleanup` scripts.
- `README.md` — Documented the isolated test database setup, CLI commands, and admin `/test` routes.
- `tests/seeker-routes-and-ui.test.ts` — Replaced the old `/testasadmin` & `/testasseeker` test with verification that those route files are removed and `/vastalliance` no longer links to them.

### Architecture, Data Model & Security Rationale
- **Valid Schema & Referential Fixtures:**
  - `profiles`: Seeds 5 deterministic `FIRST5YYYYmmmDDHHmmxxx` records (`ANANY2026dec011000fxt`, `ROHAN2026dec011001fxt`, `MEERA2026dec011002fxt`, `AARAV2026dec011003fxt`, `PRIYA2026dec011004fxt`) covering `VERIFIED`, `PENDING`, `IGNORED`, `ADMIN`, `MATCH_SEEKER`, sparse (`details: []`) and populated 5-section details, and multi-entry `moderationHistory`.
  - `seekers`: Uses `createSeekerAtomic` + `buildNormalizedSeekerNameKey` + `generateSeekerBaseId` for 4 deterministic records (`KAVITAD1993Apr180830A`, `SIDDHAR1991Sep220715P`, `NANDINI1996Jun100747A`, `DEVANSH1990Feb140220P`) covering `BRIDE`, `GROOM`, `ADMIN`, `MATCH_SEEKER`, `PENDING`, `VERIFIED`, `IGNORED`, sparse initial biodata, and populated 5-section `StructuredBiodata`.
  - `submissions`: Seeds `PENDING_REVIEW`, `APPROVED`, `REJECTED`, and `DRAFT` `DocumentSubmissionRecord`s (`SUB_FIXTURE_DOC_*`), a private PDF stub saved via `getDocumentStorage()`, linked approved `ProfileRecord` (`ISHIT2026dec021100fxt`), `AdminNotification`, and `UserNotification` records.
  - `seeker-submissions`: Seeds `PENDING_REVIEW`, `APPROVED`, `REJECTED`, and `DRAFT` `SeekerSubmissionRecord`s (`skr_fixture_*`) for both `LOOKING_FOR_BRIDE` and `LOOKING_FOR_GROOM` using `resolveSeekerCandidateIdentity`, linked `ProfileRecord` (`RHEAK2026dec031200fxt`), and notifications.
  - `settings`: Seeds synthetic `adminContactPhone` (`+91 90000 12345`) and minimal valid PNG selection assets under `/api/config/image?slot=bride|groom&fixture=vastally-settings-v1` only when unset, preserving locked `displayName: "VastAlliance"` and any custom user settings.
- **Authorization & CSRF Boundaries:**
  - GET `/adminDahsboard/test`, GET `/admin/settings/test`, and GET `/api/admin/test-data` perform zero writes, return `404` (`notFound()`) in production, redirect/401 when unauthenticated, and render/return `403` for `MATCH_SEEKER`.
  - POST `/api/admin/test-data` validates `NODE_ENV`/`VERCEL_ENV` (non-prod), `assertAdmin`, `assertSafeTestDataEnvironment`, Same-Origin (`Origin`, `Referer`, `Sec-Fetch-Site`), and HMAC-SHA256 `X-CSRF-Token` / `csrfToken`.

---

## Part D — Verification

All checks were executed on Windows via `npm.cmd` after the final code edits:

1. **Automated Test Suite (`npm.cmd test` -> `vitest run`):**
   - **Result:** **PASSED** — `Test Files 16 passed (16)`, `Tests 122 passed (122)`, `Duration 7.40s`.
   - Includes all 15 existing test suites (with `tests/seeker-routes-and-ui.test.ts` updated for removed routes) plus 7 new tests in `tests/test-data-workflow.test.ts`.
2. **TypeScript Typecheck (`npm.cmd run typecheck` -> `tsc --noEmit`):**
   - **Result:** **PASSED** — Exit code `0` (zero errors).
3. **Linter (`npm.cmd run lint` -> `next lint`):**
   - **Result:** **PASSED** — Exit code `0` (zero ESLint errors; only pre-existing `@next/next/no-img-element` warnings).
4. **Production Build (`npm.cmd run build` -> `next build`):**
   - **Result:** **PASSED** — Exit code `0`, `✓ Compiled successfully`, `✓ Generating static pages (33/33)`, generating dynamic routes `/adminDahsboard/test` (`142 B`), `/admin/settings/test` (`143 B`), and `/api/admin/test-data` (`230 B`), with `/testasadmin` and `/testasseeker` absent from route output.
5. **CLI Setup & Idempotency Verification (`npm.cmd run db:test:setup` twice + `npm.cmd run db:test:cleanup`):**
   - **Result:** **PASSED** — Exit code `0`.
   - 1st `db:test:setup`: `profiles` created=5, `seekers` created=4, `submissions` created=4, `seeker-submissions` created=5, `settings` created=3 (`alreadyPresent=0`).
   - 2nd `db:test:setup`: `created=0` across all 5 modules; `alreadyPresent` matched 5, 4, 4, 5, 3 respectively.
   - `db:test:cleanup`: `removed` matched 5, 4, 4, 5, 3 respectively.

---

## Part E — Remaining Work

- **Firestore Emulator / Live Non-Production Firestore Verification:** The `Firestore*Store` `delete*ById` additions and `FIRESTORE_EMULATOR_HOST` path were typechecked and environment-guard tested, but not executed against a live Firestore Emulator process locally because Java/Firebase Emulator CLI are not installed in this environment.
- **Interactive Browser QA:** End-to-end browser clicks on `"Add test data"` and `"Clean up module fixtures"` against a running `next dev` server with live Yet Vast Auth OAuth sign-in were not executed locally (SSR, API route handlers, CSRF validation, and local persistent DB round-trips were verified in Vitest).
- **Historical Docs Untouched:** Earlier implementation records under `docs/implementation/` (such as `2026-11-27-seeker-onboarding-biodata-submission.md`) retain their historical mentions of `/testasadmin` and `/testasseeker` as archival records.
