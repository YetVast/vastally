# VastAlliance — Authorization and Security Controls

**Standard ID:** YVA-SEC-001  
**Product:** VastAlliance (`vastally`)  
**Effective Date:** 2026-11-16  

---

## 1. Security Architecture & Threat Model

VastAlliance enforces security controls strictly at the server trust boundary. Client-side hiding of UI elements is treated purely as user experience, never as an authorization mechanism.

### 1.1 Authentication & Session Security
- **Strict HTTPS:** All communications require TLS. In local development, loopback HTTP is permitted.
- **Host-Bound Session Cookie:**
  - Cookie name: `yv_alliance_session`
  - Attributes: `HttpOnly`, `SameSite=Lax`, `Secure` (in production), `Path=/`
  - Never specifies a parent `.yetvast.com` domain to prevent cross-subdomain cookie leakage.
- **CSRF Protection:**
  - Mutation endpoints check `Origin` and `Referer` headers against the approved application origin.
- **Signed Assertion Verification:**
  - Assertion tokens received during OAuth code exchange are cryptographically verified using Yet Vast Auth public JWKS keys (`EdDSA` / `RS256`).

---

## 2. Role-Based Access Control (RBAC)

### 2.1 VastAlliance Application Roles
- `MATCH_SEEKER`:
  - Permitted: Create 1 profile, read own profile, update own profile, soft-delete own profile.
  - Forbidden: Reading all profiles, reading other users' private profiles, creating more than 1 active profile, updating moderation status, adding admin tags (`Verified by Admin`, `Added by Admin`), accessing `/adminDahsboard`.
- `ADMIN`:
  - Permitted: Access `/adminDahsboard`, read overview statistics, read all profiles with filters/search, create unlimited profiles, edit any profile, delete any profile, change moderation status (`PENDING`, `VERIFIED`, `IGNORED`), apply tags, audit trail recording.

### 2.2 Server-Side Authorization Enforcement
- All protected API routes (`/api/profiles/*`, `/api/admin/*`, `/api/moderation/*`, `/api/vmv-admin/*`, `/api/unitadmin/*`, `/api/units/[unitSlug]/*`) execute server-side session verification.
- VMVAdmin identity is computed server-side by comparing the verified canonical `yvUserId` against the single-value `YETVAST_VMV_ADMIN_USER_ID` environment variable (failing closed when unset or invalid). UnitAdmin roles are resolved independently from embedded `vmv_units/{unitId}.unitAdmins` assignments.
- A user cannot modify their own role via any API parameter.

### 2.3 VMV Seeker Unit-Bound Access & Identity Linking (`vmv_seekers`)
- Role precedence within a unit: `VMV_ADMIN` > assigned `UNIT_ADMIN` > `SEEKER`. Administrators are never auto-registered as Seekers in units they administer.
- Pending `UNIT_ADMIN_CREATED` Seeker registrations carry `yvUserId: null` and `status: "PENDING_IDENTITY"`, cannot mint a `vmv_seeker_context` cookie, and never authenticate or authorize access via email alone.
- Identity linking requires strict `emailVerified === true` forwarded from Yet Vast Auth's JWKS-verified assertion plus exact normalized email equality within the target unit inside an atomic transaction.
- Active Seekers carry a separate host-bound `HttpOnly`, `SameSite=Lax`, `Secure` (prod) HMAC cookie `vmv_seeker_context` bound to `(yvUserId, sessionId, seekerId, unitId, unitSlug, role: "SEEKER")`. Every protected Seeker API and unit route verifies signature, session binding, unit match, active unit status, and live `vmv_seekers` ownership/status (`ACTIVE`).
- Cross-unit navigation and API access are rejected server-side (`403 CROSS_UNIT_ACCESS_DENIED`). Switching units requires explicit CSRF-protected `POST /api/seeker/switch-unit`, preserving `yv_alliance_session`.
- UnitAdmin Seeker management (`/api/units/[unitSlug]/admin/seeker-registrations*`) restricts all reads, creations, and suspend/reactivate actions to the admin's assigned unit and ignores client-submitted identities, roles, units, or timestamps. Reactivating an unlinked registration restores `PENDING_IDENTITY` (never `ACTIVE`).

### 2.4 Strict UnitAdmin Unit-Level Isolation (Added 2026-12-22)
- An authenticated `UNIT_ADMIN` is restricted strictly to their assigned unit(s) across all unit layouts (`app/[unitSlug]/layout.tsx`), page renderers (`lib/vmv/unit-pages.tsx`), public and protected unit APIs (`lib/api/unit-auth.ts`), and Seeker entry endpoints (`seeker/enter`, `seeker/register`).
- Navigating to an unassigned unit slug or calling its APIs returns `403 CROSS_UNIT_ACCESS_DENIED` rather than falling back to Seeker self-registration.
- Candidate biodata records carry `unitId` and `unitSlug`; `seekerService.getSeekerForEdit()` validates unit ownership before allowing read or update (`404` on cross-unit mismatch).
- Production persistence fails closed (`503 FIRESTORE_UNAVAILABLE`) when Firestore is unconfigured or fails to initialize; silent in-memory fallback is disabled in production.
- `firestore.rules` explicitly denies direct client reads/writes on `vmv_units`, `vmv_seekers`, `seekers`, `seeker_name_index`, `units/{unitId}/{document=**}`, and `{document=**}`.

### 2.5 Alliance, Primary-Profile, Match Photo & Private-Entry Controls (Added 2026-12-23)
- Every protected Seeker Experience mutation (`PATCH .../seeker/primary-profile`, `POST .../alliances/action`, `POST .../alliances/[allianceId]/comments`, `PATCH/DELETE .../seekers/[seekerUniqueId]`) enforces:
  1. Verified Yet Vast Auth session (`yvUserId`).
  2. Active unit-bound `vmv_seeker_context` cookie matching `vmv_seekers` status `ACTIVE`.
  3. Same-origin header validation (`Sec-Fetch-Site`, `Origin`, `Referer`) and scoped HMAC CSRF token (`assertProtectedMutation`).
  4. Explicit rejection (`400 FORBIDDEN_IDENTITY_OVERRIDE`) of client-supplied `senderId`, `receiverId`, `authorId`, `ownerUserId`, `unitId`, or `yvUserId`.
  5. Candidate profile ownership verification (`ownerUserId === ctx.userId`) and unit boundary verification.
- **Match Contact Privacy:** Candidate `contactDetails` are omitted from external match DTOs until `contactEnabled === true` (set automatically on `ACCEPT_INTEREST`) or `contacted === true`.
- **Match Photo Proxy Isolation:** `GET .../matches/photos/[candidateProfileId]/[fileId]` streams strictly validated image files (`image/jpeg`, `image/png`, `image/webp`) for eligible opposite-type active candidates or active Alliance participants in the same unit. Original PDFs and source documents return `403` and are never exposed; GitHub paths and credentials are never returned.
- **Private-Entry Isolation:** Backend DTO projection (`toAllianceViewerDto`) and separate routes (`/events` vs `/comments`) filter private entries strictly by `authorId === ctx.userId` before serialization. Non-participants receive `403`; cross-unit lookups return `404`.
- **Firestore Rules:** Explicit `allow read, write: if false;` rules added for `/alliances/{allianceId}` in addition to `/units/{unitId}/{document=**}`.

---

## 3. Firestore Security Rules (`firestore.rules`)

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Client-side direct database access is closed.
    // All reads and writes go through the trusted Next.js server authority.
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```
All database queries are executed via the Firebase Admin SDK on the Next.js server, ensuring complete server-side authorization enforcement and preventing any direct client-side tamper attempts.

## Private Profile Isolation (`PRIVATE_PROFILE_BY_USER`, Added 2026-12-23)
- Private profiles (`visibility === "PRIVATE"`) are strictly author-owned (`ownerUserId === verified yvUserId`).
- `canUserAccessSeeker()` and `seeker-file.service.ts`'s `assertAuthorizedCandidateAccess()` enforce the private-owner check **before** admin precedence checks.
- Every unauthorized access — including from other Seekers, **UnitAdmins**, and **VMVAdmins** — fails closed with HTTP `404` to avoid confirming profile existence.
- `seekerService.listSeekers()`, `adminProfilesService.listUnifiedProfiles()`, and `allianceService` matching queries unconditionally exclude private records server-side (never client-side hiding).
- `PATCH /admin/unified-profiles/[profileId]/status` and `seekerService.updateSeekerModerationStatus()` reject private profiles with `404`.
- `POST /alliances/action` rejects targeting private profiles (`404`), and `GET /alliances/[allianceId]/events` rejects `PRIVATE_PROFILE` records (`404`).
- `PATCH` and `DELETE` on `/alliances/[allianceId]/comments/[entryId]` require verified participant access plus exact `authorId === ctx.userId` ownership on a `PRIVATE_COMMENT` entry (`403` otherwise) and CSRF validation.
