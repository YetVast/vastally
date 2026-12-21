# Implementation Record: Deterministic VMV Unit IDs, Single VMV Admin Identity, and Single Active VMV Admin Session Analysis

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Status:**
- **Requirement 1 (Deterministic UTC Unit IDs):** Implemented & Verified Locally
- **Requirement 2 (Single VMV Admin Identity Enforcement):** Implemented & Verified Locally
- **Requirement 3 (Single Active VMV Admin Session Across Instances):** Implemented & Verified Locally using user-approved **Option A** (`vmv_runtime_state/admin_session`). Live Firestore rules deployment remains pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original prompt supplied for this task:

````markdown
# Implement Deterministic VMV Unit IDs and Single Active VMV Admin Session

Inspect the existing VMV implementation thoroughly before making changes. Implement the following requirements within the existing architecture. Preserve all currently working functionality.

## 1. Replace Random Unit Document IDs

Currently, newly created units receive random IDs such as:

`unit_testvmv1_b9cc3c25`

This must change.

### Required ID format

Generate every newly created unit ID using:

`<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`

Where:
- `normalized_unit_name` is derived from the unit's given name.
- `YYYY` = four-digit year.
- `mmm` = three-letter English month abbreviation with title case (Jan, Feb, Mar, etc.).
- `DD` = two-digit day.
- `HH` = two-digit hour in 24-hour format.
- `MM` = two-digit minute.
- `SS` = two-digit second.

Example:

Unit name: Hyderabad

Creation timestamp: 22 December 2026, 14:35:08 UTC

Generated ID:

`hyderabad_unit2026Dec22143508`

### ID-generation requirements

1. Generate the ID on the server, not in the browser.
2. Normalize the unit name consistently:
   - Trim leading and trailing whitespace.
   - Convert to lowercase.
   - Replace whitespace and unsupported characters with hyphens.
   - Remove unnecessary consecutive hyphens.
   - Preserve a readable representation of the unit name.
3. Use one server-generated creation timestamp as the source for both the ID and the unit's `createdAt` field.
4. Use UTC consistently to avoid timezone-dependent IDs.
5. Do not append random characters, UUIDs, or arbitrary suffixes.
6. Do not allow the client to supply or override the generated document ID.
7. Ensure document creation and uniqueness validation are atomic.
8. Handle a same-name, same-second ID collision safely. Do not overwrite an existing unit or append a random suffix. Retry using a newly generated timestamp only if necessary, ensuring the timestamp represents the actual creation attempt.
9. Keep existing slug uniqueness validation and all existing unit creation validations intact.

### Existing unit compatibility

- Do not rename or recreate existing unit documents merely to change their IDs.
- Existing units must continue to load, update, and operate normally.
- Apply the new ID format to newly created units.
- Check all code paths that create units, including admin UI, APIs, services, tests, and provisioning workflows.
- Ensure every newly created unit uses the same ID-generation implementation.

## 2. Enforce One VMV Admin Identity

There must be exactly one authorized VMV Admin identity for the VMV platform.

Inspect the existing Yet Vast Auth integration and current VMV RBAC implementation.

Requirements:

1. Preserve Yet Vast Auth as the sole identity provider.
2. Do not introduce Firebase Authentication.
3. Do not create a separate VMV Admin authentication mechanism.
4. Do not allow multiple users to acquire the VMV_ADMIN role.
5. Do not allow a UnitAdmin or Seeker to elevate themselves to VMV_ADMIN.
6. Only the existing authorized VMV Admin identity can perform platform-wide administrative operations.
7. Enforce this restriction on the server-side authorization layer, not merely through UI visibility.
8. Check every relevant API, server action, and administrative operation.
9. Preserve existing UnitAdmin and Seeker authorization behavior.

Do not assume that hiding the VMV Admin UI is sufficient authorization.

## 3. Enforce Only One Active VMV Admin Session

Only one VMV Admin session may be active across the entire VMV application at any given time.

Required behavior:

- When the authorized VMV Admin signs in, that session becomes the active VMV Admin session.
- If another VMV Admin session is established, the previous session must immediately become invalid.
- A previous browser tab, browser window, or device must not continue performing authorized VMV Admin operations using an older session.
- Every VMV Admin request must validate that its session is the currently active session.
- A stale or replaced session must receive an appropriate unauthorized response and be redirected to the existing authentication flow.
- Signing out must invalidate the active VMV Admin session.
- Expired sessions must not remain valid.
- Session replacement and validation must be safe under concurrent requests.

### Session implementation constraints

1. Inspect the existing Yet Vast Auth session lifecycle and VMV session-validation implementation before deciding how to enforce exclusivity.
2. Reuse existing session infrastructure wherever possible.
3. Do not create a second authentication system.
4. Do not store session identifiers in client-accessible storage.
5. Do not rely exclusively on browser cookies or client-side checks to enforce exclusivity.
6. Ensure the enforcement works across multiple browser tabs, devices, and server instances.
7. Use atomic server-side state transitions to prevent concurrent logins from both remaining active.
8. Do not introduce a new Firestore collection, document hierarchy, or unrelated platform-settings structure solely for this feature. Preserve the established VMV data architecture.
9. If the existing Yet Vast Auth session infrastructure cannot support this requirement without a new persistence mechanism, explain the limitation and propose the smallest compatible solution before introducing additional storage.

## 4. Preserve Existing VMV Architecture

The existing Firestore data model must remain intact.

In particular:

- Continue using the existing `vmv_units` collection.
- Keep one document per unit.
- Keep UnitAdmin assignments embedded in the unit document.
- Do not introduce separate UnitAdmin collections.
- Do not introduce unit application records or collections.
- Do not introduce a slug-index collection.
- Do not introduce a platform-settings collection.
- Do not introduce unnecessary session or audit collections.
- Keep business lifecycle represented by the existing unit `status` field.
- Keep technical provisioning state separate where already required.

Do not modify unrelated GitHub storage, biodata, seeker, or Yet Vast Auth functionality.

## 5. UI and Error Handling

Update the existing VMV Admin UI only where necessary.

- Display the generated unit ID after successful creation.
- Ensure the UI does not generate or predict the ID independently.
- Display an understandable error if unit creation fails because of an ID collision or validation failure.
- If a previous VMV Admin session is replaced, display a clear session-expired/replaced message and direct the user through the existing login flow.
- Do not expose internal session identifiers, tokens, or security implementation details.

## 6. Tests and Verification

Add or update tests covering:

### Unit IDs
- Correct ID format.
- Correct month abbreviation.
- 24-hour timestamp formatting.
- Unit name normalization.
- Server-generated timestamps.
- Same-name units created at different times.
- Same-name, same-second collision handling.
- Prevention of accidental overwrites.
- Existing unit compatibility.

### VMV Admin authorization
- Authorized VMV Admin access.
- Non-admin cannot access VMV Admin operations.
- UnitAdmin cannot elevate privileges.
- Seeker cannot elevate privileges.
- No second VMV Admin identity can be provisioned.

### Session exclusivity
- First VMV Admin session is accepted.
- Second session replaces the first.
- First session cannot perform subsequent administrative requests.
- Concurrent session establishment cannot leave two active sessions.
- Logout invalidates the active session.
- Expired sessions are rejected.
- Behavior works across multiple server instances.

## 7. Implementation Discipline

Before editing:

1. Inspect the existing unit creation flow and all ID-generation locations.
2. Inspect Yet Vast Auth session issuance, validation, expiration, and logout behavior.
3. Inspect VMV_ADMIN role assignment and authorization enforcement.
4. Identify the existing persistence mechanism and determine the smallest compatible implementation.
5. Identify existing tests and preserve their conventions.

After editing:

1. Run TypeScript checks.
2. Run relevant unit and integration tests.
3. Run lint.
4. Run the production build.
5. Verify there are no unintended changes to existing unit documents or unrelated application functionality.

Provide an implementation report containing:
- Files inspected.
- Files created or modified.
- Exact unit ID-generation logic.
- How single VMV Admin identity is enforced.
- How single active session enforcement works across instances.
- How previous sessions are invalidated.
- Any architectural limitations or deployment requirements.
- Test and build results.

**Important:** Do not implement a superficial UI-only solution. Both predictable unit IDs and exclusive VMV Admin session enforcement must be guaranteed by server-side logic. Do not introduce additional collections or redesign the existing architecture to achieve these requirements.
````

### Defined Scope & Acceptance Criteria
- Replace random `unit_<slug>_<randomHex>` IDs on newly created units with `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>` in UTC, server-generated from the single creation timestamp shared with `createdAt`, with atomic uniqueness validation and safe same-second collision retry.
- Enforce strictly one authorized `VMV_ADMIN` identity (`YETVAST_VMV_ADMIN_USER_ID`) across all server-side authorization layers with no forged-role or elevation bypass.
- Display the server-generated unit ID after creation without predicting it client-side.
- Inspect session lifecycle and enforce single active VMV Admin session across instances **only** without introducing unapproved new storage (propose smallest compatible solution if existing infrastructure cannot support it).

---

## Part B — Initial Repository Findings

### Files Inspected
- Services & domain logic: `services/vmv-platform.service.ts`, `lib/vmv/slug.ts`, `lib/vmv/unit-resolver.ts`, `types/vmv.ts`, `types/user.ts`
- Auth & RBAC: `lib/auth/session.ts`, `lib/auth/revocation.ts`, `lib/auth/rbac.ts`, `lib/auth/role-utils.ts`, `lib/auth/context.ts`, `lib/auth/oauth.ts`, `lib/api/vmv-auth.ts`, `lib/api/unit-handlers.ts` (lines 985–1075), `node_modules/@yetvast/auth/dist/server/app-client.d.ts`, `node_modules/@yetvast/auth/dist/sessions/contracts.d.ts`, `node_modules/@yetvast/auth/dist/sessions/service.d.ts`
- Auth routes: `app/api/auth/signin/route.ts`, `app/api/auth/callback/route.ts`, `app/api/auth/signout/route.ts`, `app/api/auth/me/route.ts`, `app/api/yetvastauth/diagnostics/route.ts`
- VMV Admin & Unit routes: `app/api/vmv-admin/units/route.ts`, `app/api/vmv-admin/units/[unitId]/route.ts`, `app/api/vmv-admin/units/[unitId]/admins/route.ts`, `app/api/vmv-admin/units/[unitId]/provision/route.ts`, `app/api/vmv-admin/units/[unitId]/status/route.ts`, `app/api/vmv-admin/github/connect/route.ts`, `app/api/unitadmin/units/[unitId]/route.ts`, `app/api/units/route.ts`, `app/api/units/validate-slug/route.ts`, `app/api/github/connect/route.ts`, `app/api/github/repository/create/route.ts`, `app/api/github/connection/route.ts`
- Persistence & config: `lib/db/index.ts`, `lib/db/firebase-registry.ts`, `lib/db/firestore-vmv-store.ts`, `lib/db/in-memory-vmv-store.ts`, `lib/db/local-file-db.ts` (lines 655–741), `lib/db/vmv-types.ts`, `lib/db/vmv-unit-normalizer.ts`, `firestore.rules`, `firestore.indexes.json`, `.env.example`
- UI & layouts: `app/layout.tsx`, `app/page.tsx`, `app/vmv-admin/layout.tsx`, `app/vmv-admin/page.tsx`, `app/vmv-admin/editunit/page.tsx`, `app/vmv-admin/editunit/[unitId]/page.tsx`, `app/editunit/[unitId]/page.tsx`, `components/vmv/UnitEditorForm.tsx`, `components/vmv/VmvUnitsListClient.tsx`, `components/vmv/UnitLifecycleAndAdminsPanel.tsx`, `components/admin/AdminUnauthorizedCard.tsx`, `components/layout/Navbar.tsx`
- Prior docs & tests: `docs/implementation/2026-12-22-vmv-firebase-single-collection.md`, `tests/vmv-firebase-single-collection.test.ts`, `tests/unit-creation-lifecycle.test.tsx`, `tests/vmv-platform.test.ts`, `tests/auth-session.test.ts`

### Gaps & Findings Identified Prior to Implementation
1. **Random Unit ID Generation (single location):** `services/vmv-platform.service.ts` line 784 generated IDs as ``unit_${slugCheck.slug}_${crypto.randomBytes(4).toString("hex")}`` instead of `<normalized_unit_name>_unit<YYYYmmmDDHHMMSS>`. No other unit creation path generated unit IDs.
2. **UI Did Not Display Generated Unit ID on Create Success:** `components/vmv/UnitEditorForm.tsx` showed `"Unit created and saved."` without the server-generated `unitId` and did not display a read-only `Unit ID` field in edit mode.
3. **`assertVmvAdmin()` Bypass Risk (`lib/auth/rbac.ts` line 194):** In the `VastSessionUser` branch, the condition was `if (userOrContext.role !== "VMV_ADMIN" && !isVmvAdminUserId(userOrContext.yvUserId))`. A direct caller passing a forged `role: "VMV_ADMIN"` with a non-matching `yvUserId` would bypass the single-ID check. Similarly, the `ServerAuthorizationContext` branch checked `platformRole !== "VMV_ADMIN"` without re-verifying `isVmvAdminUserId(userOrContext.userId)`.
4. **No Cross-Instance Session State Persistence for Requirement 3:**
   - VMV uses Yet Vast Auth Public Client (PKCE Only), exchanging a one-time authorization code for a stateless signed `ApplicationIdentityAssertion` JWT.
   - `@yetvast/auth` (`0.4.0`) does **not** expose any consumer-side API to register, atomically replace, validate, or revoke a single active consumer session across tabs/devices/instances.
   - VMV's own session cookie (`yv_alliance_session`) is a host-bound HMAC-SHA256-signed token (`lib/auth/session.ts`).
   - `FirestoreVmvControlPlaneStore.saveSessionRevocation()` is explicitly a no-op and `getSessionRevocation()` always returns `null` because the established 2026-12-22 architecture mandates strictly one Firestore collection (`vmv_units`) with one document per unit and zero session-revocation collections.
   - There is no Redis, KV, or SQL store configured in this repository; GitHub storage is unsuitable for atomic per-request session validation.
   - Consequently, even server-side logout invalidation is currently a no-op in production Firestore, and atomic cross-instance single active VMV Admin session enforcement cannot be implemented honestly without adding a small persistent state slot.

---

## Part C — Implementation Report

### Files Created
- [`lib/vmv/unit-id.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-id.ts) — Pure server-safe deterministic UTC unit ID generator (`normalizeUnitNameForId`, `formatUtcUnitTimestamp`, `generateUnitId`, `msUntilNextUtcSecond`).
- [`lib/auth/vmv-admin-session.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/vmv-admin-session.ts) — SHA-256 hashing, timing-safe comparison, atomic registration, compare-and-clear logout, request validation, and user-safe error messages for the single active VMV Admin session.
- [`components/vmv/VmvSessionEndedCard.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvSessionEndedCard.tsx) — Clean UI card displaying replaced/expired session messages and directing the user to `/api/auth/signin?returnTo=...` without exposing internal session IDs or tokens.
- [`tests/deterministic-unit-id-and-vmv-admin.test.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/deterministic-unit-id-and-vmv-admin.test.ts) — 12 tests covering deterministic unit ID generation, collision retry, legacy unit compatibility, UI display/non-prediction, and strict single `VMV_ADMIN` identity enforcement.
- [`tests/vmv-admin-single-session.test.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-admin-single-session.test.ts) — 5 tests covering single active session replacement, SHA-256 hash-only storage, concurrent sign-ins, active vs. stale-tab logout, expired sessions, multi-instance simulation, and non-admin concurrency isolation.
- [`docs/implementation/2026-12-22-deterministic-unit-ids-and-single-vmv-admin-session.md`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/implementation/2026-12-22-deterministic-unit-ids-and-single-vmv-admin-session.md) — This implementation record.

### Files Modified
- [`services/vmv-platform.service.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/vmv-platform.service.ts) — Replaced random `unit_${slug}_${hex}` generation in `createUnit()` with `generateUnitId(name, attemptDate)`, validated non-empty normalized name (400), derived `unitId`, `createdAt`, `updatedAt`, and `provisioningState.updatedAt` from a single `attemptDate`, ignored any client-supplied `unitId`, preserved slug uniqueness (409), and added bounded same-second collision retry (`MAX_UNIT_ID_COLLISION_ATTEMPTS = 5`).
- [`lib/auth/rbac.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/rbac.ts) — Hardened `assertVmvAdmin()` to require `isVmvAdminUserId(...)` on both `ServerAuthorizationContext` and `VastSessionUser` branches.
- [`types/vmv.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/vmv.ts) — Added `VmvAdminActiveSessionRecord`.
- [`lib/db/vmv-types.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/vmv-types.ts) — Added `replaceActiveVmvAdminSession`, `getActiveVmvAdminSession`, and `clearActiveVmvAdminSessionIfMatches` to `IVmvControlPlaneStore`.
- [`lib/db/firestore-vmv-store.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-vmv-store.ts) — Implemented atomic transaction-backed single active VMV Admin session methods at `vmv_runtime_state/admin_session` (leaving `vmv_units` strictly one document per unit).
- [`lib/db/in-memory-vmv-store.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-vmv-store.ts) — Implemented serialized in-memory mirror with snapshot export/import for `activeVmvAdminSession`.
- [`lib/db/local-file-db.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/local-file-db.ts) — Delegated the three active session methods through the local file DB wrapper.
- [`firestore.rules`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.rules) — Added deny-all client rule for `vmv_runtime_state/{docId}`.
- [`lib/auth/revocation.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/revocation.ts) — Added explicit `exp` expiration rejection and live `validateActiveVmvAdminSession()` enforcement for `VMV_ADMIN`.
- [`lib/auth/context.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/auth/context.ts) — Propagated `revocationReason` on `ResolvedServerAuthResult`.
- [`app/api/auth/callback/route.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/callback/route.ts) — Registered the active VMV Admin session atomically on sign-in before issuing the session cookie.
- [`app/api/auth/signout/route.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/auth/signout/route.ts) — Added atomic compare-and-clear on VMV Admin sign-out (`clearActiveVmvAdminSessionIfMatches`).
- [`lib/api/vmv-auth.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/vmv-auth.ts) — Returned structured non-leaking `401` responses (`SESSION_REPLACED` / `SESSION_EXPIRED` / `SESSION_REVOKED`, `sessionRevoked: true`, `redirectTo`).
- [`app/vmv-admin/layout.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/layout.tsx), [`app/vmv-admin/page.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/page.tsx), [`app/vmv-admin/editunit/page.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/page.tsx), [`app/vmv-admin/editunit/[unitId]/page.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vmv-admin/editunit/[unitId]/page.tsx) — Rendered `VmvSessionEndedCard` when `resolved.sessionRevoked` is true.
- [`components/vmv/UnitEditorForm.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/UnitEditorForm.tsx) — Displayed generated `Unit ID` in create success banner and read-only edit field (never predicted in create mode), and surfaced `Sign in with YetVastAuth` button on `401 sessionRevoked`.
- [`components/vmv/VmvUnitsListClient.tsx`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/vmv/VmvUnitsListClient.tsx) — Surfaced `Sign in with YetVastAuth` button on `401 sessionRevoked`.
- Existing test fixtures updated to explicitly register their mocked `VMV_ADMIN` session via `registerActiveVmvAdminSession`:
  - `tests/admin-settings-dynamic-config.test.tsx`
  - `tests/central-github-storage.test.ts`
  - `tests/multi-unit-isolation.test.ts`
  - `tests/seeker-routes-and-ui.test.ts`
  - `tests/test-data-workflow.test.ts`
  - `tests/unit-creation-lifecycle.test.tsx`
  - `tests/vmv-firebase-single-collection.test.ts`
  - `tests/vmv-github-storage-authorization.test.ts`
  - `tests/vmv-platform.test.ts`

### Files Removed
- None.

### Exact Unit ID Generation Logic
Implemented in [`lib/vmv/unit-id.ts`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-id.ts):
- `normalizeUnitNameForId(unitName)` delegates to `normalizeUnitSlug(unitName)` (trim, lowercase, replace whitespace and non-`[a-z0-9-]` characters with `-`, collapse repeated `-`, strip leading/trailing `-`).
- `formatUtcUnitTimestamp(date)` uses UTC getters exclusively (`getUTCFullYear`, `getUTCMonth`, `getUTCDate`, `getUTCHours`, `getUTCMinutes`, `getUTCSeconds`) with title-case month array `["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]`.
- `generateUnitId(unitName, date)` returns ``${normalizedName}_unit${formatUtcUnitTimestamp(date)}`` (e.g., `"Hyderabad"` at `2026-12-22T14:35:08.000Z` -> `hyderabad_unit2026Dec22143508`).
- Existing unit documents (e.g., `unit_testvmv1_b9cc3c25`) are untouched and continue to load, list, and update normally.

### How Single VMV Admin Identity Is Enforced
- Yet Vast Auth remains the sole identity provider; no Firebase Auth or secondary auth system was introduced.
- `getConfiguredVmvAdminUserId()` reads strictly `YETVAST_VMV_ADMIN_USER_ID` and fails closed (`null`) if missing, blank, comma-separated, JSON-array, or containing whitespace.
- `resolvePlatformRoleAndUnits()` grants `VMV_ADMIN` strictly when `isVmvAdminUserId(yvUserId)` is true; UnitAdmin assignments in `vmv_units/{unitId}.unitAdmins` can only ever grant `UNIT_ADMIN` for that unit.
- `assertVmvAdmin()` now enforces `isVmvAdminUserId(...)` unconditionally on both `ServerAuthorizationContext` and `VastSessionUser` inputs, blocking even forged `role: "VMV_ADMIN"` objects.
- All `/api/vmv-admin/*` routes call `requireVmvAdminApi()` -> `assertVmvAdmin()`, and `/api/unitadmin/units/[unitId]` rejects protected fields (`role`, `platformRole`, `assignedUnitIds`, `targetUnitId`, etc.).

### Architectural & Data Model Changes
- `vmv_units` remains strictly one document per unit with embedded `unitAdmins[]`, unchanged.
- Added one minimal server-only Firestore document `vmv_runtime_state/admin_session` (user-approved Option A) containing `{ activeSessionIdHash, yvUserId, issuedAt, expiresAt, updatedAt, generation }` to enforce single active VMV Admin session across tabs, devices, and server instances.
- Client access to `vmv_runtime_state/{docId}` is explicitly denied in `firestore.rules`.

### How Single Active VMV Admin Session Enforcement Works
1. **Sign-in (`/api/auth/callback`):** When `platformRole === "VMV_ADMIN"`, `registerActiveVmvAdminSession()` computes `SHA-256(sessionId)` and atomically replaces `vmv_runtime_state/admin_session` inside a Firestore `runTransaction` (incrementing `generation`). Raw `sessionId` and cookie tokens are never persisted in Firestore. Concurrent logins serialize on the same document so strictly the last committing transaction wins.
2. **Every Request (`evaluateSessionValidity()`):** Rejects expired JWT `exp` values first, then calls `validateActiveVmvAdminSession()` for `YETVAST_VMV_ADMIN_USER_ID`. Any missing record, expired `expiresAt`, mismatched `yvUserId`, or non-matching SHA-256 hash (checked via `crypto.timingSafeEqual`) immediately fails closed with `session_revoked`, `session_expired`, or `session_replaced`.
3. **Sign-out (`/api/auth/signout`):** Calls `clearActiveVmvAdminSessionIfMatches()` inside a Firestore transaction, deleting `vmv_runtime_state/admin_session` **only if** the stored hash matches the signing-out session. Signing out from an already-replaced tab cannot invalidate the newer active session.
4. **First-login compatibility:** When VMV control-plane Firestore credentials are not configured yet (`isVmvControlPlanePersistenceConfigured() === false`), Yet Vast Auth login still succeeds per `tests/login-without-firebase.test.ts` (and unit persistence still fails closed with `503 FIRESTORE_UNAVAILABLE`). Once Firestore is configured, single-session enforcement is unconditionally active.
5. **UI Handling:** `/api/vmv-admin/*` returns `401` with user-safe error messages (`SESSION_REPLACED` / `SESSION_EXPIRED` / `SESSION_REVOKED`) and `redirectTo`, while `/vmv-admin` Server Components render `VmvSessionEndedCard` with a `Sign in with YetVastAuth` link and zero exposed session IDs or tokens.

---

## Part D — Verification

All checks executed via `npm.cmd` (PowerShell execution policy blocks `npm.ps1`):

| Check | Command | Exit Code | Result |
| --- | --- | --- | --- |
| TypeScript check | `npm.cmd run typecheck` (`tsc --noEmit`) | `0` | Passed with no errors |
| Unit & integration tests | `npm.cmd test` (`vitest run`) | `0` | `25 passed (25)` test files, `174 passed (174)` tests, duration `21.73s` |
| ESLint | `npm.cmd run lint` (`next lint`) | `0` | Passed with 0 errors (7 pre-existing `@next/next/no-img-element` warnings) |
| Production build | `npm.cmd run build` (`next build`) | `0` | `Compiled successfully` (all routes dynamic server-rendered on demand) |

Exact Vitest summary:
```text
 Test Files  25 passed (25)
      Tests  174 passed (174)
   Start at  01:47:03
   Duration  21.73s (transform 31.72s, setup 0ms, collect 152.70s, tests 34.32s, environment 25ms, prepare 23.37s)
```

---

## Part E — Remaining Work

1. **Deploy Updated Firestore Rules:** Deploy the updated [`firestore.rules`](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.rules) (which adds the deny-all client rule for `vmv_runtime_state/{docId}`) to the target Firebase project.
2. **Existing Data Compatibility:** No migration needed; existing unit documents retain their original IDs and continue operating normally.
3. **Environment Variables:** No new environment variables were added. Ensure single canonical `YETVAST_VMV_ADMIN_USER_ID` and `VMV_FIREBASE_*` credentials are configured in production.
4. **Live Production Smoke Check:** Verify on production after deploy that signing in on a second browser/device immediately returns `401 SESSION_REPLACED` / `Session Replaced` on the first browser/device and that signing out invalidates the active session.
