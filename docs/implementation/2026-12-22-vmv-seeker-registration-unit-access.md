# Implementation Record: VMV Seeker Registration, UnitAdmin-Created Seekers and Strict Unit-Bound Access

**Date:** 2026-12-22  
**Repository:** `YetVastSolutions/vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)  
**Branch:** `goodmain` (based on commit `6b86dad`)  
**Status:** Implemented & Verified Locally (`typecheck`, `24/24` test files / `169/169` tests, `lint`, `build`); live Firestore rules/index deployment and production runtime verification remain pending.

---

## Part A — Original Implementation Prompt

The following is the complete, verbatim original implementation prompt supplied for this task:

````markdown
# IMPLEMENT VMV SEEKER REGISTRATION, UNITADMIN-CREATED SEEKERS AND STRICT UNIT-BOUND ACCESS

## Objective

Implement a complete Firestore-backed Seeker registration and management system in VMV.

Every Seeker must have a registration associated with a specific VMV unit.

VMV must support two registration methods:

**Method 1 — Self-registration**
- User visits a VMV unit.
- User authenticates through Yet Vast Auth.
- VMV automatically creates or retrieves their Seeker registration.
- User is redirected to their unit homepage.

**Method 2 — UnitAdmin-created registration**
- UnitAdmin creates a Seeker registration from their assigned unit.
- UnitAdmin provides the Seeker's email address.
- VMV creates a Seeker document using the same schema as self-registration.
- When the intended person subsequently signs in through Yet Vast Auth using that assigned email, VMV securely links their verified `yvUserId` to the existing Seeker registration.
- The Seeker then receives exactly the same functionality and permissions as a self-registered Seeker.

Both registration methods must converge into the same Seeker data model, authorization system, session behavior and application experience.

**Do not create two different Seeker types or separate collections for the two registration methods.**

The implementation must not disturb Yet Vast Auth, the existing `vmv_units` Firestore implementation, VMV Admin functionality or UnitAdmin functionality.

---

## 1. Mandatory architecture boundaries

Before modifying anything:

1. Inspect Git branch, working-tree status and latest commit.
2. Inspect existing Yet Vast Auth integration and installed `@yetvast/auth` APIs.
3. Inspect authentication callback, session creation, validation and logout.
4. Inspect `vmv_units` schema, Firestore registry and persistence adapters.
5. Inspect existing Seeker routes, services, role resolution and unit resolution.
6. Inspect UnitAdmin authorization and assigned-unit resolution.
7. Inspect existing email verification claims and trusted identity information exposed by Yet Vast Auth.
8. Inspect existing Firestore rules, indexes and tests.
9. Identify existing Seeker-related collections and persistence before introducing the new collection.

Classify findings as OBSERVED, DOCUMENTED, TESTED, INFERRED or UNKNOWN.

### Strict boundaries

- Yet Vast Auth remains the sole identity and authentication provider.
- Do not modify the Yet Vast Auth repository.
- Do not change OAuth, PKCE, token exchange, identity assertion verification, cookies or authentication contracts.
- Do not introduce Firebase Authentication.
- Do not make Firebase or Firestore a prerequisite for authentication.
- Do not modify the existing `vmv_units` schema.
- Do not modify existing UnitAdmin assignment structures.
- Do not recreate removed control-plane collections.
- Do not introduce unnecessary infrastructure.
- Reuse the existing VMV Firebase Admin registry and dedicated configuration.
- Keep Firestore access server-side.
- Use CSS Modules only. No Tailwind CSS.

---

## 2. New Firestore collection: `vmv_seekers`

Create a separate Firestore collection:

`vmv_seekers`

One document represents one Seeker registration within one VMV unit.

Both self-registration and UnitAdmin-created registration must use this collection and the same document schema.

### Document ID format

Generate the document ID server-side:

`<useryetvastid>_<unitid>_<YYYYmmmDDhhmmss>`

Example:

`yvuser123_hyderabad_unit2026Dec22143000_2026Dec22153045`

For UnitAdmin-created registrations where the Yet Vast identity is not yet linked, use a clearly defined pending-registration identifier strategy that preserves the required final ID format.

Once the verified `yvUserId` becomes available, the registration must have the canonical document ID format.

Do not trust client-generated IDs or timestamps.

### Suggested document schema

Use strict TypeScript interfaces and existing repository conventions.

Fields:

- `seekerId`
- `yvUserId` — nullable until identity is securely linked.
- `unitId`
- `unitSlug`
- `email`
- `emailNormalized`
- `role: "SEEKER"`
- `status`
- `registrationSource`
- `createdAt`
- `updatedAt`
- `lastLoginAt`
- `createdByYvUserId`
- `linkedAt`

Suggested registration sources:

- `SELF_REGISTERED`
- `UNIT_ADMIN_CREATED`

Suggested lifecycle states:

- `PENDING_IDENTITY`
- `ACTIVE`
- `SUSPENDED`

Use existing project conventions where applicable.

Do not duplicate passwords, authentication credentials or unnecessary Yet Vast Auth information.

### Registration uniqueness

Enforce:

- One active Seeker registration per verified `yvUserId` per VMV unit.
- One pending email assignment per normalized email address per VMV unit.
- No duplicate registrations caused by concurrent requests.
- No cross-unit registration ownership.

Implement reliable atomic uniqueness enforcement.

If deterministic lookup documents or an additional lookup collection are needed, document and justify the architecture before implementation. Prefer the smallest design that provides reliable uniqueness.

Do not introduce unnecessary collections.

---

## 3. Registration method A: Self-registration

Implement this lifecycle:

1. User visits a VMV unit URL.
2. VMV resolves the unit using the existing unit resolver.
3. Verify that the unit exists and `status === "ACTIVE"`.
4. User authenticates through Yet Vast Auth.
5. VMV receives verified canonical `yvUserId`.
6. VMV resolves the unit context again server-side.
7. VMV checks whether the user already has a Seeker registration in that unit.
8. If an active registration exists, retrieve it.
9. Otherwise, check whether an eligible UnitAdmin-created pending registration exists for the user's verified email.
10. If a matching pending registration exists, securely link it to the verified `yvUserId`.
11. If no pending registration exists, create a new Seeker registration.
12. Establish the VMV unit-specific application context.
13. Redirect to the unit homepage.

Repeated logins must retrieve the existing registration.

Concurrent login attempts must not create duplicate records.

---

## 4. Registration method B: UnitAdmin-created Seeker

UnitAdmins must be able to create Seeker registrations within their assigned VMV units.

### UnitAdmin UI

Add a Seeker management section to the existing UnitAdmin portal.

Provide:

- Seeker registration list.
- Search by email.
- Search by Seeker name, where available.
- Registration status.
- Registration source.
- Creation date.
- Identity-linking status.
- Create Seeker action.
- View Seeker details.
- Suspend/reactivate registration, subject to the agreed authorization policy.

The UI must follow existing VMV design tokens and CSS Modules.

### Create Seeker workflow

UnitAdmin selects Create Seeker and provides the intended person's email address.

The backend must:

1. Authenticate the UnitAdmin through the existing Yet Vast Auth integration.
2. Resolve the UnitAdmin's verified `yvUserId`.
3. Verify their active UnitAdmin assignment in the target `vmv_units` document.
4. Verify that the target unit is active.
5. Normalize and validate the email.
6. Check for existing registrations using the same normalized email in that unit.
7. Check for an existing verified identity registration where applicable.
8. Create the pending Seeker registration.
9. Record the creating UnitAdmin's verified `yvUserId`.
10. Return the created registration details.

The backend must ignore any browser-submitted UnitAdmin identity or authorization claims.

### Pending registration behavior

When UnitAdmin creates a registration, the person may not yet have a Yet Vast Auth account.

Therefore:

- Do not invent a `yvUserId`.
- Do not create a fake authenticated identity.
- Do not grant the pending registration an active authenticated session.
- Store the assigned email as the intended identity-linking attribute.
- Set `yvUserId` to null until verified identity linking succeeds.
- Mark the record `PENDING_IDENTITY`.
- Preserve the assigned unit.
- Do not expose the pending registration as an authenticated Seeker.

The pending registration must not be usable by another person merely because they know its document ID or email address.

### Identity linking after login

When the intended person authenticates through Yet Vast Auth:

1. Obtain the verified canonical `yvUserId`.
2. Obtain the verified email identity and its verification status from the trusted Auth assertion/session contract.
3. Normalize the verified email.
4. Find the matching pending registration within the requested unit.
5. Require exact normalized email equality.
6. Require trusted evidence that the email is verified.
7. Atomically link the canonical `yvUserId` to the existing registration.
8. Set the registration status to `ACTIVE`.
9. Record `linkedAt` and update timestamps.
10. Establish the normal unit-bound Seeker context.

Do not trust a browser-submitted email or a query parameter for identity linking.

Do not link based on an unverified email.

Do not automatically transfer a registration between different email addresses or Yet Vast identities.

### Conflict handling

Handle these cases explicitly:

- Email already assigned to another active Seeker in the same unit.
- Email already assigned to a pending registration in the same unit.
- Verified `yvUserId` already linked to another registration in that unit.
- Same email registered in another unit.
- Attempt to link an already-linked registration to another identity.
- Two concurrent login attempts attempting to claim the same pending registration.
- UnitAdmin attempting to create a Seeker outside their assigned unit.

Reject conflicting operations safely and preserve existing records.

### Same functionality requirement

Once identity linking succeeds, a UnitAdmin-created Seeker must receive exactly the same capabilities as a self-registered Seeker.

There must be no functional distinction in:

- Seeker homepage.
- Profile and biodata workflows.
- Candidate document uploads.
- Candidate editing.
- Seeker-owned records.
- Unit-scoped access.
- Session persistence.
- API authorization.
- Other existing Seeker-facing capabilities.

The registration source may remain available as internal administrative metadata, but must not create different Seeker permissions.

---

## 5. Seeker identity and Candidate identity

Preserve the fundamental VMV distinction:

- Seeker = authenticated person using VMV.
- Candidate = person whose biodata is submitted or managed.

The authenticated Seeker owns the submission.

The Candidate is the subject of the biodata.

Do not accidentally attribute candidate biodata to the Seeker's personal identity.

Preserve existing bride-seeking and groom-seeking direction rules.

---

## 6. Strict unit-bound Seeker sessions

Each active Seeker registration must belong to exactly one VMV unit.

The authenticated VMV application context must identify:

- Verified `yvUserId`.
- Seeker registration ID.
- VMV unit ID.
- VMV unit slug.
- Application role `SEEKER`.

All values must be validated server-side.

### Navigation restrictions

Example:

`https://vmv.yetvast.com/hyderabad`

After entering Hyderabad:

- Redirect to `/hyderabad`.
- Keep the Seeker inside `/hyderabad` routes.
- Reject navigation to another unit.
- Reject `/vmv-admin` access as a Seeker.
- Reject `/unitadmin` access as a Seeker.
- Reject access to another unit's Seeker routes.
- Preserve unit context on refresh and internal navigation.

Enforce these restrictions in middleware or server-side routing and authorization services.

Do not rely on hidden UI links.

### API restrictions

Every protected Seeker API must validate:

1. Valid Yet Vast Auth session.
2. Verified canonical `yvUserId`.
3. Active Seeker registration.
4. Registration ownership.
5. Registration unit.
6. Active unit status.
7. Requested resource ownership and unit association.

Prevent IDOR and cross-unit access.

### Multi-unit users

A person may have Seeker registrations in multiple VMV units.

However, one active VMV unit context must authorize only one unit.

Changing units must require an explicit, secure unit-switch operation.

Do not silently change the user's unit context.

Preserve the existing Yet Vast Auth identity session.

---

## 7. Session architecture

Preserve the existing Yet Vast Auth session implementation.

Do not replace or modify its authentication cookies.

Inspect whether the existing VMV session can safely carry the required unit context.

If separate VMV unit-context handling is necessary:

- Bind it to verified `yvUserId`.
- Bind it to Seeker registration ID.
- Bind it to unit ID.
- Validate it on every protected request.
- Protect against tampering and replay.
- Preserve CSRF protections.
- Use secure cookie settings consistent with existing deployment.

Do not introduce Firestore session coordination or a global single-active-session policy.

Pending Seeker registrations must never receive an authenticated Seeker context.

---

## 8. Existing roles and role precedence

Preserve:

- `VMV_ADMIN`
- `UNIT_ADMIN`
- `SEEKER`

The configured `YETVAST_VMV_ADMIN_USER_ID` remains authoritative for VMV Admin.

UnitAdmin assignments remain embedded in `vmv_units`.

Do not automatically convert existing VMV Admins or UnitAdmins into Seekers merely because they authenticate.

Define explicit role resolution and precedence.

A UnitAdmin may create and manage Seeker registrations only within their assigned units.

A UnitAdmin must not:

- Create Seekers in unassigned units.
- Change another unit's registrations.
- Link a registration to an arbitrary Yet Vast identity.
- Override verified identity information.
- Grant themselves additional roles.

A Seeker must not gain administrative privileges through registration data.

---

## 9. Firestore implementation

Reuse:

- `VMV_FIREBASE_APP_NAME = "vmv-control-plane"`.
- Existing lazy Firebase Admin initialization.
- Existing `VMV_FIREBASE_*` configuration.
- Existing Admin SDK instance.

Implement appropriately scoped modules following repository conventions, for example:

- `lib/db/seeker-types.ts`
- `lib/db/firestore-seeker-store.ts`
- `services/vmv-seeker.service.ts`
- `lib/auth/seeker-context.ts`

These filenames are suggestions. Follow existing architecture.

### Security rules

- Deny direct browser access to `vmv_seekers`.
- Use Firebase Admin SDK exclusively for protected persistence.
- Enforce authorization in application services.
- Never expose raw Seeker documents unnecessarily.
- Never expose service-account credentials.

Add indexes only when actual queries require them.

Do not change existing `vmv_units` rules or indexes unnecessarily.

---

## 10. UnitAdmin APIs and Seeker APIs

Create or extend server APIs for:

### UnitAdmin operations

- List Seekers within an assigned unit.
- Search Seekers by normalized email.
- Create a pending Seeker registration.
- View Seeker registration details.
- Suspend/reactivate a registration where authorized.

### Seeker operations

- Resolve current Seeker registration.
- Retrieve current unit context.
- Update permitted Seeker information.
- Access existing candidate/biodata workflows.
- Maintain ownership and unit isolation.

Use existing API conventions and validation patterns.

Every endpoint must independently enforce authorization.

Do not trust unit IDs, roles, email addresses or user IDs from untrusted browser payloads.

---

## 11. Unit routing

Preserve existing slug-based unit resolution.

The intended URL pattern:

`https://vmv.yetvast.com/<unitslug>`

Examples:

- `/hyderabad`
- `/hyderabad/profile`
- `/hyderabad/biodata`
- `/hyderabad/settings`

Adapt the existing routes rather than duplicating the application.

Ensure existing `/vmv-admin` and `/unitadmin` routes continue functioning.

Validate slugs against actual `vmv_units` documents.

Handle reserved route collisions.

---

## 12. Tests and regression protection

### Self-registration tests

- First login creates one Seeker document.
- Repeated login retrieves the existing document.
- Same user in another unit gets a separate registration.
- Concurrent logins do not create duplicate registrations.
- Browser cannot submit arbitrary `yvUserId`.
- Inactive units reject registration.
- Suspended Seekers cannot access protected routes.

### UnitAdmin-created registration tests

- Assigned UnitAdmin can create a pending Seeker.
- Unassigned UnitAdmin cannot create a Seeker in another unit.
- Pending registration has no authenticated `yvUserId`.
- Pending registration cannot access Seeker functionality.
- Verified matching email successfully links identity.
- Unverified email cannot claim a registration.
- Different email cannot claim a registration.
- Already-linked registration cannot be claimed by another identity.
- Concurrent identity-linking attempts cannot create duplicate ownership.
- Same email in different units is handled independently.
- UnitAdmin identity and creation metadata are preserved.

### Functionality equivalence tests

After successful linking:

- Self-registered Seeker and UnitAdmin-created Seeker receive identical permissions.
- Both can access the same Seeker workflows.
- Both are subject to identical unit restrictions.
- Both can access existing biodata and candidate workflows.
- Neither can access administrative routes without the appropriate role.

### Existing functionality tests

- VMV Admin login and unit management remain unchanged.
- UnitAdmin login remains unchanged.
- UnitAdmin assigned-unit restrictions remain unchanged.
- Yet Vast Auth account switching remains functional.
- Authentication works when Firestore is unavailable.
- No changes to `vmv_units` documents occur during Seeker registration.
- Existing Firestore persistence tests continue passing.

### Quality gates

Run actual available repository scripts:

- TypeScript typecheck.
- Test suite.
- Lint.
- Production build.

Report exact results.

---

## 13. Documentation

Update the VMV architecture documentation and create a dated implementation record.

Document:

- `vmv_seekers` collection.
- Document schema and ID strategy.
- Registration uniqueness mechanism.
- Self-registration lifecycle.
- UnitAdmin-created registration lifecycle.
- Pending identity-linking lifecycle.
- Verified email requirements.
- Role precedence.
- Unit-bound session architecture.
- UnitAdmin authorization boundaries.
- API changes.
- Firestore rules and indexes.
- Deployment requirements.
- Regression tests and actual results.

Preserve historical architecture decisions.

---

## 14. Final implementation report

Report:

1. Existing architecture inspected.
2. New collection and schema.
3. Document ID generation and uniqueness strategy.
4. Self-registration implementation.
5. UnitAdmin-created registration implementation.
6. Verified email identity-linking implementation.
7. Unit-bound session implementation.
8. Routing and API restrictions.
9. Role precedence and permissions.
10. Files created, modified and deleted.
11. Firestore rules/index changes.
12. Environment variable changes, if any.
13. Tests executed and exact results.
14. Production deployment requirements.
15. Remaining limitations and unresolved issues.

Distinguish local implementation verification from live production verification.

---

## FINAL NON-NEGOTIABLE REQUIREMENTS

1. Yet Vast Auth remains the sole identity provider.
2. Existing Yet Vast Auth authentication and session contracts must remain unchanged.
3. Existing `vmv_units` implementation must remain untouched.
4. Only one new Seeker collection: `vmv_seekers`.
5. Both registration methods must use the same Seeker document model.
6. UnitAdmin-created registrations must remain pending until verified identity linking.
7. Email alone must never authenticate or authorize a Seeker.
8. A verified Yet Vast Auth identity must own every active Seeker registration.
9. Each Seeker must be restricted to their registered VMV unit.
10. VMV Admin and UnitAdmin functionality must remain operational.
11. Firebase must never become a prerequisite for Yet Vast Auth authentication.
12. Existing Seeker/Candidate ownership distinctions must be preserved.

Implement this as an incremental, secure VMV feature. Prefer focused changes over broad refactoring. Do not claim production verification without actual deployment and live testing.
````

### Supplementary Clarifications & Scope Boundaries
- No supplementary prompts were issued after the original prompt.
- Strictly zero modifications to `@yetvast/auth`, Yet Vast Auth backend, `vmv_units` schema/store, or legacy `seekers` / `seeker_name_index` Candidate biodata stores.

---

## Part B — Initial Repository Findings

### Classified Findings
- **OBSERVED** — Git branch `goodmain`, clean working tree, HEAD `6b86dad` ("VMV Firestore Persistence — Strict Authentication Isolation and Unit Management").
- **OBSERVED** — Installed `@yetvast/auth@0.4.0` exposes `emailVerified: boolean` on `ApplicationIdentityAssertion` (`node_modules/@yetvast/auth/dist/sessions/contracts.d.ts`, `node_modules/@yetvast/auth/dist/sessions/service.js:3893`).
- **OBSERVED** — Gap before implementation: `app/api/auth/callback/route.ts` did not forward `assertion.emailVerified` into `signSessionToken(...)`, `lib/auth/session.ts` did not return `emailVerified`, and `lib/auth/context.ts` did not carry `emailVerified` onto `effectiveUser`.
- **OBSERVED** — Existing `lib/db/seeker-types.ts`, `lib/db/firestore-seeker-store.ts`, `services/seeker.service.ts`, and Firestore collections `seekers` + `seeker_name_index` store **Candidate biodata records** created via `/addprofile`, NOT VMV Seeker account registrations. Naming the new VMV registration modules `vmv-seeker-*` avoids disturbing Candidate biodata persistence.
- **OBSERVED** — `lib/db/firebase-registry.ts` lazily initializes `VMV_FIREBASE_APP_NAME = "vmv-control-plane"` exclusively from `VMV_FIREBASE_PROJECT_ID`, `VMV_FIREBASE_CLIENT_EMAIL`, `VMV_FIREBASE_PRIVATE_KEY` (or `VMV_FIREBASE_PROJECT_ID` + `GOOGLE_APPLICATION_CREDENTIALS`) and optional `VMV_FIREBASE_DATABASE_ID`.
- **OBSERVED** — `vmv_units` uses single-collection storage with embedded `unitAdmins` inside `vmv_units/{unitId}`; `YETVAST_VMV_ADMIN_USER_ID` is authoritative for `VMV_ADMIN`.
- **OBSERVED** — No `middleware.ts` and no `firestore.indexes.json` existed prior to this task. `firestore.rules` denied all client reads/writes for `vmv_units`, `seekers`, `seeker_name_index`, and `{document=**}`.
- **OBSERVED** — Existing slug-based routes (`app/[unitSlug]/{layout,page,feed,addprofile,onboarding,editBioData/[seekerUniqueId]}`) and reserved-slug validation (`lib/vmv/slug.ts`) already exist.
- **OBSERVED** — Prior to this task, `resolveUnitSeekerApi` and `renderUnitHomePage` did not require a `vmv_seekers` registration or a unit-bound Seeker context cookie; suspended or cross-unit Seekers were not blocked by Seeker registration state.
- **TESTED** — Baseline test run prior to edits: `23 passed (23)` test files, `162 passed (162)` tests, exit code `0`.
- **DOCUMENTED** — `docs/architecture/ARCHITECTURE.md`, `docs/decisions/ARCHITECTURE_DECISIONS.md`, `docs/security/AUTHORIZATION_AND_SECURITY.md`, `docs/implementation/2026-12-22-vmv-firestore-persistence-strict-isolation.md`.
- **UNKNOWN** — Live Firebase project provisioning state for `vmv_seekers` and whether live Yet Vast Auth Google login emits `emailVerified: true` in production (code fails closed when `emailVerified !== true`).

---

## Part C — Implementation Report

### 1. New Collection, Schema & Atomic Uniqueness (`vmv_seekers`)
- Single dedicated Firestore collection: `vmv_seekers` (`VMV_SEEKERS_COLLECTION = "vmv_seekers"`), reusing `getVmvFirestore()` (`vmv-control-plane` app) lazily.
- Both `SELF_REGISTERED` and `UNIT_ADMIN_CREATED` use the identical `VmvSeekerRecord` schema (`role: "SEEKER"`): `seekerId`, `yvUserId` (`null` while pending), `yvUserIdNormalized`, `unitId`, `unitSlug`, `displayName`, `email`, `emailNormalized`, `role`, `status` (`PENDING_IDENTITY` | `ACTIVE` | `SUSPENDED`), `registrationSource`, `createdAt`, `updatedAt`, `lastLoginAt`, `createdByYvUserId`, `linkedAt`, suspension/reactivation audit fields, and `previousPendingSeekerId` (audit traceability after ID promotion).
- **Zero extra lookup collections**: atomic uniqueness is enforced via serializable Firestore `runTransaction` queries on `(unitId, yvUserIdNormalized)` and `(unitId, emailNormalized)`. Composite indexes are declared in `firestore.indexes.json`.

### 2. Document ID Strategy & Atomic Promotion
- Active/linked canonical ID: `<normalizedYvUserId>_<unitId>_<YYYYmmmDDHHmmss>` (UTC 24-hour clock via `formatUnitIdTimestampUtc`). Example: `yvuser123_hyderabad_unit2026Dec22143000_2026Dec22153045`.
- Pending unlinked ID (`UNIT_ADMIN_CREATED`): `pending_<emailHash12>_<unitId>_<YYYYmmmDDHHmmss>` (SHA-256 prefix — no raw email PII in doc IDs, no invented `yvUserId`).
- Atomic promotion on verified identity link: inside a single Firestore transaction, creates the canonical `<normalizedYvUserId>_<unitId>_<createdAtTimestamp>` document (`status: "ACTIVE"`, `linkedAt`, `lastLoginAt`, preserved `registrationSource`, `createdByYvUserId`, and `createdAt`) and deletes the old `pending_...` document.

### 3. Auth Claim Forwarding & Strict Isolation
- `types/user.ts`, `app/api/auth/callback/route.ts`, `lib/auth/session.ts`, and `lib/auth/context.ts` forward the optional boolean `emailVerified` claim from Yet Vast Auth's JWKS-verified `ApplicationIdentityAssertion` into VMV's existing `yv_alliance_session` cookie (fail-closed if missing or `false`).
- Zero changes to `@yetvast/auth`, OAuth, PKCE, token exchange, assertion verification, cookie name/attributes, or Firebase independence during login.
- `app/api/auth/signout/route.ts` clears `vmv_seeker_context` alongside `yv_alliance_session` and `yv_alliance_oauth_flow`.

### 4. Unit-Bound Seeker Context (`vmv_seeker_context`)
- `lib/auth/seeker-context.ts`: separate host-bound `HttpOnly`, `SameSite=Lax`, `Secure` (prod), `Path=/` HMAC-SHA256 cookie (domain-separated with `"vmv-seeker-context-v1."`).
- Binds `(yvUserId, sessionId, seekerId, unitId, unitSlug, role: "SEEKER")` with expiry capped to the Yet Vast Auth session expiry.
- Refuses to mint tokens for `PENDING_IDENTITY`, `SUSPENDED`, or unlinked records.
- Validated on every protected Seeker API call and page render against both the active `yv_alliance_session` and live `vmv_seekers` / `vmv_units` state.

### 5. Role Precedence & Functional Equivalence
- Explicit unit role precedence (`hasAdminPrecedenceForUnit`): `VMV_ADMIN` (`YETVAST_VMV_ADMIN_USER_ID`) > assigned `UNIT_ADMIN` (embedded in `vmv_units/{unitId}.unitAdmins`) > `SEEKER` (`vmv_seekers`).
- Administrators are never auto-registered as Seekers in units they administer.
- Seeker-facing DTO (`VmvSeekerSelfDto`) intentionally omits `registrationSource` and `createdByYvUserId`. Once identity linking succeeds, `SELF_REGISTERED` and `UNIT_ADMIN_CREATED` Seekers have identical permissions, routes, workflows, API access, and unit isolation.
- Candidate/Seeker distinction (`lib/seeker/identity.ts`, `services/seeker.service.ts`) is completely untouched.

### 6. Server-Side Routing & API Restrictions
- **UnitAdmin APIs** (via `lib/api/unit-seeker-admin-handlers.ts`, protected by `resolveUnitAdminApi` + `assertSameOriginMutation` on mutations):
  - `GET/POST /api/units/[unitSlug]/admin/seeker-registrations`
  - `GET/PATCH /api/units/[unitSlug]/admin/seeker-registrations/[seekerId]`
  - `GET/POST /api/admin/seeker-registrations` (legacy default unit)
  - `GET/PATCH /api/admin/seeker-registrations/[seekerId]` (legacy default unit)
- **Seeker & Context APIs**:
  - `GET /api/units/[unitSlug]/seeker/enter` (post-login unit entry, self-registration, verified-email linking, repeat retrieval, sets `vmv_seeker_context`)
  - `POST /api/units/[unitSlug]/seeker/register` (programmatic equivalent, same-origin enforced)
  - `GET/PATCH /api/units/[unitSlug]/seeker/me` (CSRF-protected `displayName` update only)
  - `GET /api/seeker/context` (returns validated active unit context + CSRF token)
  - `POST /api/seeker/switch-unit` (explicit CSRF-protected unit switch preserving `yv_alliance_session` and leaving prior cookie untouched on failure)
- **Enforcement**:
  - `lib/api/unit-auth.ts`: `resolveUnitSeekerApi` requires valid `vmv_seeker_context` bound to the requested unit and verified active `vmv_seekers` doc; `resolveUnitForPublicApi` blocks cross-unit public feed access for unit-bound Seekers.
  - `app/[unitSlug]/layout.tsx`, `lib/vmv/unit-pages.tsx`, and `app/feed/page.tsx`: enforce unit-bound Seeker routing server-side, rendering `UnitSwitchNoticeCard` for cross-unit attempts and error cards for suspended/unverified/conflict states.
  - New unit sub-routes reusing existing renderers: `app/[unitSlug]/profile/page.tsx`, `app/[unitSlug]/biodata/page.tsx`, `app/[unitSlug]/settings/page.tsx`.

### 7. UI Changes (CSS Modules Only — No Tailwind)
- `components/admin/RegisteredSeekersPanel.{tsx,module.css}` mounted as the new **Registered Seekers** tab in `components/admin/AdminDashboard.tsx` (list, search by email/name/ID, status/source filters, Create Seeker modal, View Details modal, Suspend/Reactivate modal).
- `components/seeker/UnitSwitchNoticeCard.{tsx,module.css}` for cross-unit navigation blocks with explicit CSRF-protected switch button.
- `components/seeker/SeekerSettingsClient.{tsx,module.css}` for `/[unitSlug]/settings` (registration summary, displayName edit, explicit unit switcher).
- `components/layout/Navbar.tsx`: added unit-scoped `Settings` link.

### 8. Firestore Rules & Indexes
- `firestore.rules`: added explicit `match /vmv_seekers/{seekerId} { allow read, write: if false; }`. Existing `vmv_units`, `seekers`, `seeker_name_index`, and catch-all rules were not changed.
- `firestore.indexes.json`: created with the two required composite indexes on `vmv_seekers`: `(unitId ASC, yvUserIdNormalized ASC)` and `(unitId ASC, emailNormalized ASC)`.

### 9. Exact Files Created, Modified, and Removed

**Created (30 files):**
- `types/vmv-seeker.ts`
- `lib/vmv/seeker-id.ts`
- `lib/db/vmv-seeker-types.ts`
- `lib/db/vmv-seeker-helpers.ts`
- `lib/db/firestore-vmv-seeker-store.ts`
- `lib/db/in-memory-vmv-seeker-store.ts`
- `lib/auth/seeker-context.ts`
- `services/vmv-seeker.service.ts`
- `lib/api/unit-seeker-admin-handlers.ts`
- `app/api/admin/seeker-registrations/route.ts`
- `app/api/admin/seeker-registrations/[seekerId]/route.ts`
- `app/api/units/[unitSlug]/admin/seeker-registrations/route.ts`
- `app/api/units/[unitSlug]/admin/seeker-registrations/[seekerId]/route.ts`
- `app/api/units/[unitSlug]/seeker/enter/route.ts`
- `app/api/units/[unitSlug]/seeker/register/route.ts`
- `app/api/units/[unitSlug]/seeker/me/route.ts`
- `app/api/seeker/context/route.ts`
- `app/api/seeker/switch-unit/route.ts`
- `components/admin/RegisteredSeekersPanel.module.css`
- `components/admin/RegisteredSeekersPanel.tsx`
- `components/seeker/UnitSwitchNoticeCard.module.css`
- `components/seeker/UnitSwitchNoticeCard.tsx`
- `components/seeker/SeekerSettingsClient.module.css`
- `components/seeker/SeekerSettingsClient.tsx`
- `app/[unitSlug]/profile/page.tsx`
- `app/[unitSlug]/biodata/page.tsx`
- `app/[unitSlug]/settings/page.tsx`
- `firestore.indexes.json`
- `tests/vmv-seeker-registration.test.ts`
- `docs/implementation/2026-12-22-vmv-seeker-registration-unit-access.md`

**Modified (24 files):**
- `types/user.ts`
- `lib/auth/session.ts`
- `lib/auth/context.ts`
- `app/api/auth/callback/route.ts`
- `app/api/auth/signout/route.ts`
- `lib/db/index.ts`
- `lib/db/local-file-db.ts`
- `lib/api/unit-auth.ts`
- `lib/vmv/unit-pages.tsx`
- `app/[unitSlug]/layout.tsx`
- `app/[unitSlug]/page.tsx`
- `app/feed/page.tsx`
- `components/admin/AdminDashboard.tsx`
- `components/layout/Navbar.tsx`
- `firestore.rules`
- `docs/architecture/ARCHITECTURE.md`
- `docs/decisions/ARCHITECTURE_DECISIONS.md`
- `docs/security/AUTHORIZATION_AND_SECURITY.md`
- `tests/add-profile-and-edit-biodata.test.ts`
- `tests/central-github-storage.test.ts`
- `tests/multi-unit-isolation.test.ts`
- `tests/seeker-routes-and-ui.test.ts`
- `tests/vmv-github-storage-authorization.test.ts`
- `tests/vmv-platform.test.ts`

**Removed:** None.

---

## Part D — Verification

All checks were executed locally in PowerShell via `npm.cmd`.

### Bug Caught During Verification
- On the first verification run, `tests/vmv-seeker-registration.test.ts` failed with `EMAIL_VERIFICATION_REQUIRED` during `GET /api/units/hyderabad/seeker/enter` even when `emailVerified: true` was set on the session token.
- Root cause: `lib/auth/context.ts` omitted `rawUser.emailVerified` when constructing `effectiveUser`.
- Fix: forwarded `...(typeof rawUser.emailVerified === "boolean" ? { emailVerified: rawUser.emailVerified } : {})` in `lib/auth/context.ts`.
- Five existing tests (`central-github-storage.test.ts`, `multi-unit-isolation.test.ts`, `vmv-github-storage-authorization.test.ts`, `vmv-platform.test.ts`) were updated to create real `vmv_seekers` registrations and signed `vmv_seeker_context` cookies rather than adding any test bypass in production authorization code.

### Final Quality Gate Results (Exit Code `0`)
- **TypeScript (`npm.cmd run typecheck`):** Passed with `0` errors.
- **Automated Tests (`npm.cmd test`):**
  ```text
  Test Files  24 passed (24)
       Tests  169 passed (169)
    Start at  18:29:46
    Duration  21.03s (transform 35.80s, setup 0ms, collect 119.37s, tests 37.65s, environment 16ms, prepare 19.23s)
  ```
- **Lint (`npm.cmd run lint`):** Passed with `0` errors (`7` pre-existing `@next/next/no-img-element` warnings in untouched components).
- **Production Build (`npm.cmd run build`):** `✓ Compiled successfully`, all App Router pages and API endpoints compiled cleanly including:
  - `/[unitSlug]/profile`, `/[unitSlug]/biodata`, `/[unitSlug]/settings`
  - `/api/admin/seeker-registrations`, `/api/admin/seeker-registrations/[seekerId]`
  - `/api/units/[unitSlug]/admin/seeker-registrations`, `/api/units/[unitSlug]/admin/seeker-registrations/[seekerId]`
  - `/api/units/[unitSlug]/seeker/enter`, `/api/units/[unitSlug]/seeker/register`, `/api/units/[unitSlug]/seeker/me`
  - `/api/seeker/context`, `/api/seeker/switch-unit`
- **Format check:** No `format:check` script is configured in `package.json`.

### Verification Scope Distinction
- **Verified locally (TESTED):** Unit, service, API, SSR layout/component rendering, OAuth callback `emailVerified` forwarding, fake transactional Firestore isolation (`vmv_seekers` only, zero `vmv_units` mutations), typecheck, lint, and production build.
- **Not yet verified (UNKNOWN / Pending deployment):** Live Cloud Firestore project deployment, `firestore.rules` + `firestore.indexes.json` deployment, real multi-instance Firestore Emulator / production concurrency test, and live Google sign-in via `https://auth.yetvast.com` against `https://vmv.yetvast.com`.

---

## Part E — Remaining Work

1. **Environment variables:** No new environment variables were added. Existing `VMV_FIREBASE_*` (or `VMV_FIREBASE_PROJECT_ID` + `GOOGLE_APPLICATION_CREDENTIALS`), `SESSION_SECRET`, `YETVAST_VMV_ADMIN_USER_ID`, `YETVAST_AUTH_ORIGIN`, and `NEXT_PUBLIC_APP_ORIGIN` remain unchanged.
2. **Firebase deployment:** Deploy updated `firestore.rules` and new `firestore.indexes.json` to the VMV control-plane Firebase project (`vmv-control-plane` / configured `VMV_FIREBASE_PROJECT_ID`).
3. **Production smoke testing:** After deploying, verify end-to-end:
   - Method 1 self-registration on an active unit URL (`/<unitSlug>` -> Yet Vast Auth -> `/api/units/<unitSlug>/seeker/enter` -> `/<unitSlug>`).
   - Method 2 UnitAdmin creation in `/unitadmin` → **Registered Seekers** tab → first login with verified matching email → canonical ID promotion in `vmv_seekers`.
   - Unverified email rejection, suspension enforcement, cross-unit block, and explicit unit switching.
   - Verify VMV Admin (`/vmv-admin`) and UnitAdmin (`/unitadmin`) login/workflows remain unaffected and login succeeds even when Firestore is temporarily unreachable.
4. **Known limitations / caveats:**
   - Existing `yv_alliance_session` cookies issued prior to this deployment do not carry `emailVerified`; those users must sign in again before linking a `PENDING_IDENTITY` registration (fail-closed by design).
   - In production, if `VMV_FIREBASE_*` is unavailable, Yet Vast Auth sign-in/logout continues working, while unit-scoped Seeker registration and protected Seeker APIs fail closed with `503 FIRESTORE_UNAVAILABLE`.
   - UnitAdmin portal Seeker list fetches all documents in the assigned unit (`where("unitId", "==", unitId)`) and filters/sorts in memory; if a single unit grows very large (thousands of Seekers), server-side cursor pagination can be added in a follow-up task.
   - `app/api/auth/callback/route.ts` uses `returnTo` from the unit sign-in button (`/api/units/<unitSlug>/seeker/enter`); direct sign-in initiated from `/` lands on `/` as before and initializes unit context when entering a unit.
