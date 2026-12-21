# Implementation Record: Fix Add Unit Creation, Persistence, Listing and Redirect Workflow

**Date:** 2026-12-21  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Status:** Implemented & Verified Locally (`typecheck`, `21/21` test files / `149/149` tests, `lint`, compliance scan, `build`); Production Firestore env verification, deployment, and live end-to-end verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# VMV — Fix Add Unit Creation, Persistence, Listing and Redirect Workflow

Investigate and fix the Add Unit workflow, which currently produces a 404 after clicking Proceed, while the created unit does not appear in the Units listing.

## 1. Investigate the complete workflow

Trace the actual implementation across:

- Add Unit form and preview.
- Proceed button handler.
- Unit creation API/server action.
- Unit metadata persistence.
- Firestore repository and collection structure.
- Unit slug uniqueness validation.
- GitHub folder initialization.
- Units listing API.
- Units listing frontend.
- Unit details/edit page and routing.

Identify the actual root cause before modifying code.

Do not assume this is exclusively a routing issue.

Determine whether:
- Unit metadata is persisted successfully.
- GitHub folder initialization succeeds.
- The unit record is stored in the collection queried by the listing page.
- Slug uniqueness validation and Units listing use the same authoritative data source.
- The redirect points to an existing route.
- The route expects the correct identifier.
- Frontend navigation happens before creation finishes.

## 2. Establish one authoritative unit data source

Use the existing VMV Firestore architecture as the authoritative source for unit metadata.

GitHub stores unit files and documents, not the sole source of unit existence.

Ensure unit creation, slug validation, unit retrieval, editing and listing all use consistent persistence contracts.

Do not introduce a second competing unit registry.

Preserve existing data structures and migrate them only when technically necessary.

## 3. Fix unit creation lifecycle

Implement a reliable creation workflow:

1. Validate submitted details.
2. Reserve the unit slug safely.
3. Generate a stable unit ID.
4. Persist the unit creation record.
5. Initialize the GitHub directory structure through Yet Vast Auth.
6. Persist the resulting storage metadata.
7. Mark the unit active after required operations succeed.
8. Return the persisted unit ID and canonical details URL.
9. Navigate to the actual unit details/edit page.

Use an explicit provisioning state if required.

Firestore and GitHub operations are not one atomic transaction. Implement recoverable, idempotent provisioning.

Repeated submissions must not create duplicate unit records, directories or metadata files.

Partial failures must be recoverable without restarting the entire operation.

## 4. Fix Units listing

Investigate the discrepancy between slug uniqueness validation and the Units listing.

Ensure both use the same authoritative unit registry and compatible query criteria.

The listing must:
- Retrieve all valid units belonging to the current application.
- Display every successfully created unit.
- Refresh after successful creation.
- Remain correct after page reload.
- Support existing unit records.
- Handle pagination if required.

Do not display an empty-state message when the actual cause is an API, authorization or Firestore error.

Implement distinct loading, empty, success and failure states.

## 5. Fix unit details/edit routing

Inspect the actual Next.js App Router structure.

Ensure the creation response returns the canonical route for the persisted unit.

The redirect must:
- Use the actual unit ID returned by the backend.
- Point to an implemented route.
- Load the correct persisted unit.
- Verify VMV Admin authorization.
- Support editing and refreshing.
- Handle genuinely missing records with an appropriate not-found response.

Do not hardcode routes around individual unit IDs.

## 6. Implement generic partial-failure recovery

Handle failures between:

- Unit record creation.
- GitHub directory initialization.
- Storage metadata persistence.
- Unit activation.
- Redirect/navigation.

Provide a resumable provisioning process.

If one operation succeeds and another fails, preserve successful work and resume safely.

Do not delete successfully created GitHub resources during automatic recovery unless a deliberate, safe compensation operation is necessary.

Provide actionable error messages.

## 7. Data consistency and authorization

Ensure:
- Unit IDs are generated dynamically.
- Slugs are unique within the correct application scope.
- Concurrent submissions cannot reserve the same slug.
- UnitAdmin assignments persist correctly.
- Unit storage paths are generated dynamically.
- Users cannot access units outside their authorization.
- All operations are scoped to the authenticated Yet Vast application and user roles.

Never trust client-provided unit IDs, slugs or storage paths without authorization checks.

## 8. Regression tests

Test generic scenarios, not specific hardcoded unit values.

Cover:

- Multiple units with different names and slugs.
- Successful creation and persistence.
- Units listing after creation.
- Listing after reload.
- Existing unit editing.
- Correct dynamic redirect.
- Invalid unit IDs.
- Duplicate slugs.
- Concurrent creation.
- GitHub initialization failure.
- Firestore persistence failure.
- Partial-success recovery.
- Idempotent retry.
- UnitAdmin assignment persistence.
- Application and unit isolation.

Use generated test data and parameterized tests.

Do not embed production unit names, IDs, slugs or repository paths into application logic.

## 9. Verification

Run:
- Typecheck.
- Full test suite.
- Lint.
- Compliance.
- Formatting.
- Production build.

Perform production verification where access is available.

Do not claim live Firestore or GitHub recovery without actually verifying it.

## 10. Completion report

Provide:
- Root cause.
- Affected components.
- Persistence changes.
- Routing changes.
- Recovery mechanism.
- Tests and results.
- Production verification status.

Do not modify unrelated VMV functionality or Yet Vast Auth storage architecture.

**Acceptance criterion:** Every valid VMV unit must be created, persisted, provisioned in central storage, displayed in the Units listing and accessible through its canonical details/edit route. The entire workflow must work dynamically for any unit without hardcoded names, IDs, slugs or paths.
````

---

## Part B — Initial Repository Findings

Complete end-to-end trace identified **five interacting root causes**:

1. **Silent in-memory fallback in production (`lib/db/index.ts`):**
   - `hasFirebase()` checked `FIREBASE_PROJECT_ID && (FIREBASE_CLIENT_EMAIL || GOOGLE_APPLICATION_CREDENTIALS)` without verifying `FIREBASE_PRIVATE_KEY` or standalone `GOOGLE_APPLICATION_CREDENTIALS`.
   - `getVmvControlPlaneStore()` silently fell back to `InMemoryVmvControlPlaneStore` when `hasFirebase()` returned `false` or `new FirestoreVmvControlPlaneStore()` threw — even when `NODE_ENV === "production"`.
   - On serverless deployments (Vercel), `POST /api/vmv-admin/units` could write to one instance's memory while `router.push('/vmv-admin/editunit/{unitId}')` and `/vmv-admin` hit another instance, producing **404 on the created unit** and an **empty Units listing**.

2. **Firestore query & orphaned slug-index discrepancy (`lib/db/firestore-vmv-store.ts`):**
   - `listUnits()` ran `.orderBy("createdAt", "desc")`, which in Firestore **silently excludes** any unit document missing `createdAt`.
   - `createUnitAtomic()` checked `vmv_unit_slug_index/{slug}` existence without verifying the referenced `unitId` still existed in `vmv_units`, allowing orphaned index entries to permanently block slugs with `SLUG_TAKEN`.
   - `createUnitAtomic()` did not query `vmv_units.where("slug", "==", normalized)` to catch legacy documents missing an index entry.

3. **Non-recoverable unit creation order & destructive cleanup (`services/vmv-platform.service.ts`):**
   - `createUnit()` uploaded GitHub folders **before** reserving the slug or creating the Firestore unit record.
   - If `syncUnitAdminsForUnit()` or `syncUnitDataPlaneConfig()` failed after `createUnitAtomic()`, the catch block destructively called `rollbackUnitGitHubPaths()` while leaving the unit record in Firestore marked `status: "ACTIVE"`.
   - There was no explicit `provisioningState` or resumable retry path for partially provisioned units.

4. **Missing canonical `detailsUrl` & unhandled listing errors (`app/api/vmv-admin/units/route.ts`, `app/vmv-admin/page.tsx`, `components/vmv/UnitEditorForm.tsx`, `components/vmv/VmvUnitsListClient.tsx`):**
   - `POST /api/vmv-admin/units` did not return a canonical `detailsUrl`; `UnitEditorForm.tsx` hardcoded the redirect path.
   - `app/vmv-admin/page.tsx` did not catch `listUnitsForVmvAdmin()` failures, and `VmvUnitsListClient.tsx` had no distinct loading/error/retry states (could mask errors or show empty states).
   - `getUnitForEditor()` did not safely decode/validate URL-encoded `unitId` parameters.
   - `UnitEditorForm.tsx` still contained three leftover `"central GitHub storage"` / `"central GitHub folder"` strings.

5. **Private key normalization (`lib/db/firebase-registry.ts`):**
   - `getDefaultApp()` did not trim env values or strip surrounding quotes around `FIREBASE_PRIVATE_KEY` copied into deployment dashboards.

---

## Part C — Implementation Report

### Files Created
1. [app/api/vmv-admin/units/[unitId]/provision/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/[unitId]/provision/route.ts)
   - `VMV_ADMIN`-only `POST` endpoint to resume central storage provisioning and activation for any persisted unit without deleting existing records or uploaded files.
2. [tests/unit-creation-lifecycle.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/unit-creation-lifecycle.test.tsx)
   - Generic regression suite covering multiple dynamically generated units, persistence, listing reload, editing, canonical redirects, invalid IDs (`notFound`), concurrent slug collisions, idempotent retries, orphaned slug index reclamation, partial-failure recovery, distinct listing error state, and production fail-closed persistence.
3. [docs/implementation/2026-12-21-fix-add-unit-creation-persistence-listing-redirect.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-21-fix-add-unit-creation-persistence-listing-redirect.md)
   - This implementation record.

### Files Modified
1. [types/vmv.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/vmv.ts)
   - Added `UnitProvisioningStage`, `UnitProvisioningState`, and optional `provisioningState?: UnitProvisioningState` on `UnitRecord`; updated comments to neutral central storage terminology.
2. [lib/db/firebase-registry.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firebase-registry.ts)
   - Added `normalizePrivateKey()` (trims whitespace, strips surrounding quotes, converts literal `\n`) and trimmed Firebase env vars in `getDefaultApp()`.
3. [lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts)
   - Tightened `hasFirebase()` to require `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` (or `GOOGLE_APPLICATION_CREDENTIALS`).
   - Updated `getVmvControlPlaneStore()` to **fail fast with `503 FIRESTORE_UNAVAILABLE`** in `NODE_ENV === "production"` instead of silently falling back to ephemeral in-memory storage.
4. [lib/db/firestore-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-vmv-store.ts)
   - Updated `createUnitAtomic()` to normalize slug, check `vmv_units.where("slug", "==", normalized)`, and safely reclaim orphaned `vmv_unit_slug_index` docs whose referenced unit doc no longer exists.
   - Updated `listUnits()` to read all documents from `vmv_units` without `.orderBy("createdAt")` (so docs lacking `createdAt` are never excluded) and sort deterministically in memory.
5. [lib/db/in-memory-vmv-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-vmv-store.ts)
   - Mirrored orphaned slug index reclamation and slug fallback lookup in `createUnitAtomic()` and `getUnitBySlug()`.
6. [services/vmv-platform.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/vmv-platform.service.ts)
   - Added `getUnitDetailsUrl(unitId)` and `safeDecodeUnitId(rawUnitId)`.
   - Re-architected `createUnit()` into a **recoverable, idempotent 5-stage lifecycle**:
     1. Validate details & check `idempotencyKey` (returning `ACTIVE` units immediately or resuming incomplete units).
     2. Atomically reserve slug and persist initial `PENDING_SETUP` record (`provisioningStatus: "PROVISIONING_PENDING"`, `stage: "RECORD_CREATED"`).
     3. Sync `UnitAdmin` assignments (`stage: "ADMINS_SYNCED"`).
     4. Initialize central storage folders through Yet Vast Auth; on failure, **preserve the Firestore record and any created resources**, persist `stage: "STORAGE_FAILED"` + actionable error, and throw recoverable error metadata (`unitId`, `detailsUrl`, `recoverable: true`).
     5. Persist storage metadata (`provisioningStatus: "READY"`, `stage: "STORAGE_INITIALIZED"`), sync unit data-plane config (`stage: "CONFIG_SYNC_FAILED"` on non-destructive error), and mark unit `ACTIVE` (`stage: "COMPLETED"`).
   - Added `retryUnitProvisioning(adminActor, unitId)` and returned canonical `detailsUrl` on create/retry responses.
   - Hardened `getUnitForEditor()` with safe URI decoding and slash/traversal rejection.
7. [app/api/vmv-admin/units/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/vmv-admin/units/route.ts)
   - Added `Cache-Control: no-store`, surfaced `code`, and returned recoverable provisioning metadata (`unitId`, `detailsUrl`, `recoverable`, `provisioningStatus`, `stage`) on partial failures.
8. [app/vmv-admin/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/page.tsx)
   - Added `export const revalidate = 0;`, caught `listUnitsForVmvAdmin()` failures, and passed `initialUnitsError` so errors are never disguised as empty states.
9. [app/vmv-admin/editunit/[unitId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/[unitId]/page.tsx)
   - Only displays `createdSuccessBanner` when `sp.created === "1"`, `unit.status === "ACTIVE"`, and `unit.dataStoreConfig?.provisioningStatus === "READY"`.
10. [components/vmv/VmvUnitsListClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx)
    - Implemented distinct **loading**, **empty**, **failure** (with **Retry** button), and **success** states.
    - Added **Refresh** button and per-unit **Resume Provisioning** button for `PENDING_SETUP` / `PROVISIONING_PENDING` units.
11. [components/vmv/UnitEditorForm.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitEditorForm.tsx)
    - Navigates using backend-returned canonical `data.detailsUrl` (validated to start with `/vmv-admin/editunit/`) and calls `router.refresh()`.
    - Displays actionable **Resume Provisioning** / **Open Unit Record** controls when creation encounters a recoverable partial failure, and displays a **Provisioning Pending** banner in edit mode.
    - Replaced remaining `"central GitHub storage"` / `"central GitHub folder"` copy with neutral `"central storage"` wording.
12. [tests/vmv-platform.test.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-platform.test.ts)
    - Updated partial-failure test to verify non-destructive `PENDING_SETUP` preservation and successful resumption via `POST /api/vmv-admin/units/[unitId]/provision`.

### Files Removed
- None.

---

## Part D — Verification

1. **TypeScript Typecheck (`npm.cmd run typecheck` → `tsc --noEmit`):** **PASSED** (`exit code 0`, 0 errors).
2. **Automated Test Suite (`npm.cmd test` → `vitest run`):** **PASSED** (`exit code 0`) — **21 passed (21) test files, 149 passed (149) tests, 0 failed, 0 skipped, Duration 17.16s**.
3. **ESLint (`npm.cmd run lint` → `next lint`):** **PASSED** (`exit code 0`, 0 errors; 7 pre-existing `@next/next/no-img-element` warnings in `AddProfileForm.tsx`, `AdminDashboard.tsx`, `SeekerOnboarding.tsx`).
4. **Compliance Scan (PowerShell `Select-String` across `app/`, `components/`, `lib/`, `services/`, `types/`):** **PASSED** — 0 code occurrences of `central GitHub storage`, `central GitHub folder`, `api/services/github/token`, or `createGitHubStorageConnectIntent` (only doc comments documenting forbidden invariants).
5. **Formatting:** No `format` / `format:check` script is configured in `package.json`.
6. **Production Build (`npm.cmd run build` → `next build`):** **PASSED** (`exit code 0`, Next.js 15.1.11; `/api/vmv-admin/units/[unitId]/provision`, `/vmv-admin`, `/vmv-admin/editunit`, and `/vmv-admin/editunit/[unitId]` all compiled cleanly as dynamic routes).
7. **Live Production Verification Status:** **Not yet verified live** (no Vercel CLI or live Firestore/production session credentials are available locally).

---

## Part E — Remaining Work

1. **Verify Production Firestore Environment Variables (Vercel):**
   - Ensure `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` (or `GOOGLE_APPLICATION_CREDENTIALS`) are configured in Vercel Production. With the new fail-closed guard, missing/malformed credentials will surface immediately as a `503 FIRESTORE_UNAVAILABLE` error on `/vmv-admin` instead of silently writing to ephemeral instance memory.
2. **Check Any Existing Production `vmv_unit_slug_index` Orphans:**
   - With the updated `createUnitAtomic()`, any orphaned slug index entry pointing to a nonexistent unit document will be reclaimed automatically inside the Firestore transaction on next creation.
3. **Deploy & Verify Live:**
   - Push changes to `origin/main` and redeploy on Vercel.
   - Verify creating a unit via `/vmv-admin/editunit` → Preview → Proceed redirects cleanly to `/vmv-admin/editunit/{unitId}?created=1`, displays the unit in `/vmv-admin` across reloads, and persists UnitAdmin assignments and central storage folders.
