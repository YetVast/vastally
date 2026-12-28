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
- **CSRF Protection:** Every request that changes something needs a token tied to the signed-in user (`lib/auth/csrf.ts`) and must come from the app's own address. `lib/api/route.ts` enforces both for all protected routes.
- **Session secret:** `SESSION_SECRET` must have at least 32 characters in production. The app refuses to sign sessions without it.
- **Signed Assertion Verification:**
  - Assertion tokens received during OAuth code exchange are cryptographically verified using Yet Vast Auth public JWKS keys (`EdDSA` / `RS256`).

---

## 2. Role-Based Access Control (RBAC)

### 2.1 Roles
- `VMV_ADMIN`: the one account in `YETVAST_VMV_ADMIN_USER_ID`. Manages all units.
- `UNIT_ADMIN`: listed in a unit's record. Manages that unit's profiles, members and contact requests.
- `SEEKER`: an active member of one unit at a time. People who register themselves wait until a UnitAdmin approves them in the Members section, and see no candidates before that.

### 2.2 Server-Side Authorization Enforcement
- Every API route is built with a function of `lib/api/route.ts` that names who may use it (`publicRoute`, `signedInRoute`, `vmvAdminRoute`, `unitAdminRoute`, `unitMemberRoute`, `unitFileRoute`). Access is decided in one place, `lib/api/access.ts`, for pages and routes alike.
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
- An authenticated `UNIT_ADMIN` is restricted strictly to their assigned unit(s) across all unit layouts (`app/[unitSlug]/layout.tsx`), page renderers (`lib/vmv/unit-pages.tsx`), public and protected unit APIs (`lib/api/access.ts`), and Seeker entry endpoints (`seeker/enter`, `seeker/register`).
- Navigating to an unassigned unit slug or calling its APIs returns `403 CROSS_UNIT_ACCESS_DENIED` rather than falling back to Seeker self-registration.
- Candidate biodata records carry `unitId` and `unitSlug`; `seekerService.getSeekerForEdit()` validates unit ownership before allowing read or update (`404` on cross-unit mismatch).
- Production persistence fails closed (`503 FIRESTORE_UNAVAILABLE`) when Firestore is unconfigured or fails to initialize; silent in-memory fallback is disabled in production.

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

---

## 4. Scoped Share Profile Capability Links & Anonymous Notes (Added 2026-12-25)

### 4.1 Simplified Two-Line Share Preview
- Open Graph / WhatsApp metadata, generated share messages, and the Share Profile modal preview expose strictly two lines (`<Full Name> (<Unit Name>)` and `<YYYY-Mmm-DD>` using full date of birth when available, omitting `Bride`/`Groom`, `DOB:`, `Unit:`, `og:site_name`, and marketing text).
- Private profiles without a valid share capability token continue to emit strictly generic metadata with `robots: noindex, nofollow, nocache`.
- All URLs containing a `?share=<token>` parameter emit `robots: noindex, nofollow, nocache` and `referrer: no-referrer` so capability links are neither search-indexed nor leaked via outbound `Referer` headers.

### 4.2 Public-Note Capability Token Model (`profileShareTokens`)
- Default Share Profile behavior is unchanged (unchecked `"Anyone can add notes"` generates the normal link requiring authentication).
- Checking `"Anyone can add notes"` issues a cryptographically random (`192-bit` CSPRNG entropy) HMAC-SHA256-signed token formatted `ps1.<nonce>.<sig>` where the signature binds `(version, nonce, unitId, profileId, authorUserId, scope: "VIEW_PROFILE_AND_ADD_NOTES")`.
- Raw tokens contain **zero** user IDs, profile IDs, unit IDs, emails, session tokens, or internal database identifiers.
- Only `tokenHash = SHA-256(rawToken)` is stored server-side in `units/{unitId}/profileShareTokens/{tokenHash}` (or `profileShareTokens/{tokenHash}` for legacy default unit `vastalliance`). Raw tokens are returned once at creation and never persisted.
- Every read, metadata preview, photo request, and note submission validates syntax, SHA-256 hash record lookup, exact `unitId` + `profileId` + `scope`, `ACTIVE` status, non-revoked/non-expired state, constant-time HMAC signature verification, and profile validity (for `PRIVATE` profiles, verifying `seeker.ownerUserId === tokenRecord.authorUserId`).
- Token creation/listing/revocation requires authenticated `resolveUnitSeekerApi` + CSRF (`"profile-share-link"`). For `PRIVATE` profiles, only the verified author may create, list, or revoke tokens (`404` for UnitAdmins, VMVAdmins, and other Seekers).
- Revoking a token (`DELETE .../share-links/[shareId]` or `DELETE .../share-links`) marks `status: "REVOKED"` immediately; subsequent previews, profile loads, photo reads, and note submissions fail closed.

### 4.3 Anonymous Note Isolation, Anti-Abuse & Privacy
- Anonymous submissions (`POST .../profiles/[profileId]/share-notes`) enforce `assertSameOriginMutation`, hidden honeypot trap, spoofed identity-field rejection, control-character sanitization, `1000`-character limit, in-memory limits by connection address (`5 / 10m` per address and link, `15 / 1h` per address; see `lib/utils/rate-limit.ts`), and atomic persisted per-token limits (`20 / 1h` via `recentSubmissionTimestamps`).
- Anonymous notes **never** create fake Yet Vast Auth identities. They are persisted inside the original link author's private `AllianceRecord` (`visibility: "PRIVATE"`, `authorId: tokenRecord.authorUserId`, `eventType: "ANONYMOUS_PRIVATE_COMMENT"`, `isAnonymous: true`, `contributorLabel: "Someone"`, `source: "PUBLIC_SHARE_LINK"`).
- Anonymous visitors never see existing notes, author info, `allianceId`, Save/Hide/Edit/Contact/Share controls, or contact details. Photo previews route exclusively through token-gated image-only `GET .../share-photo/[fileId]?share=<token>` (`Cache-Control: private, no-store`, PDFs rejected `403`).
- Author's `PATCH` endpoint restricts edits strictly to `PRIVATE_COMMENT` so anonymous `"Someone"` notes cannot be tampered with; `DELETE` permits the owning author to remove anonymous notes from their Private Notes collection.
- Device metadata captured on anonymous submission is strictly non-invasive and self-reported (`reportedByBrowser: true`) for device/browser fields, while submission timestamp and connection IP are server-observed. Connection IP extraction (`lib/utils/client-ip.ts`) strictly honors explicit trusted proxy configuration (`TRUST_PROXY_HEADERS` / `TRUSTED_PROXY_HOPS` / Vercel / Cloud Run rightmost hop) and validates with `net.isIP()`; arbitrary spoofed forwarded-IP headers are ignored when untrusted. The address is stored and shown without its last part, and the note form tells visitors what is recorded. Observed IP is displayed **only** inside the owning author's Note Information modal labeled as an observed connection IP (not verified device identity), never in the anonymous note body or public responses. MAC addresses, IMEI, serial numbers, hardware UUIDs, invasive fingerprinting, and permission prompts are never collected.
- Selective share tokens (`VIEW_SELECTED_PROFILE`, `VIEW_SELECTED_PROFILE_AND_ADD_NOTES`) persist a frozen allowlist snapshot (`selectedItems: { details, photoFileIds }`) validated strictly against the author's server-side permissions (non-owner/non-admin callers cannot freeze private contact details). `VIEW_SELECTED_PROFILE` (`Anyone Can Add Notes` unchecked) strictly requires Yet Vast Auth authentication before rendering any profile data, returning unauthenticated visitors via `SharedProfileAuthRedirect` to the exact `?share=<token>` URL. When no additional items or photos are selected on a capability link, zero photos and zero unselected biodata fields are returned (`getSharedPhotoContentByToken` rejects every photo request with `404 SHARE_PHOTO_NOT_SELECTED` when `photoFileIds` is empty). Replacing or unchecking permissions passes `replaceShareId` so previous anonymous links are revoked immediately server-side.
- Account-level `shareProfilePreferences` are persisted transactionally on the authenticated caller's own `vmv_seekers` record (unit-scoped, owner-bound) and never alter unrelated settings or bypass authorization when applied to another profile.
- In-place content updates (`PATCH .../share-links/[shareId]`) enforce authenticated CSRF validation (`"profile-share-link"`), reject spoofed `scope`/`status`/`authorUserId`/`tokenHash` fields, verify active ownership, freeze selected items strictly against the server-side authoritative profile DTO, and never mutate token hash, URL, or access permission scope.
- Auto-saving profiles on share generation or anonymous note submission operates atomically inside the sharing author's private `AllianceRecord` (`senderState`/`receiverState.saved`) without creating duplicate records or modifying the visitor's account or global profile visibility.
- Sorting by `latest_private_note` runs server-side strictly against the authenticated caller's own filtered `myPrivateEntries` timestamps, never leaking other users' private note activity.
- Global `PRIVATE` visibility on profiles is never modified by generating a share link; private profiles remain undiscoverable in Matches, Saved (for others), Hidden, Public Feed, and UnitAdmin Dashboard.
- Share links can stop working by themselves after 7, 30 or 90 days. Without a choice they work until they are revoked.

---

## 5. Protection of the whole app (Added 2026-12-28)

- **Content security policy (`proxy.ts`):** pages may only run scripts that carry the code made up for that one answer, and only load data from the app itself. Text that somebody smuggles into a profile cannot run as a program.
- **Other headers (`next.config.js`):** `nosniff`, no framing by other sites, no referrer to other sites, HTTPS only in production, and camera, microphone and location switched off.
- **Request limits (`lib/utils/rate-limit.ts`):** sign-ins, imports, uploads, share links, visitors' notes and connection checks are limited for each person or address. The count is kept in the memory of each server. A rate-limit rule in the hosting's firewall protects more broadly.
- **Errors:** `lib/api/responses.ts` sends only messages written for people. Technical details go to the server log.
- **Tests and sample data:** never run against anything that looks like the live database (`lib/test-data/environment.ts`).
