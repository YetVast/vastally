# VastAlliance — V0 Architecture & System Design

**Product:** VastAlliance  
**Development Shorthand:** `vastally`  
**Parent Umbrella:** Yet Vast Solutions (YVS)  
**Status:** V0 Foundation  
**Last Updated:** 2026-11-16  

---

## 1. System Overview

VastAlliance is an independent application under the Yet Vast Solutions umbrella designed to collect, manage, and administer structured, text-based personal bio-data profiles for a future alliance and matchmaking platform.

### Core Architectural Principles
1. **Central Identity, Local Authorization:** Yet Vast Auth (`https://auth.yetvast.com`) is the sole identity authority. VastAlliance consumes identity assertions and manages its own application-specific roles (`ADMIN` vs. `MATCH_SEEKER`) and data permissions.
2. **Flexible Bio-Data Structure:** Profiles consist of a mandatory Name and an arbitrary, extensible list of text-based custom details (`label` and `value` pairs), avoiding fixed column schemas.
3. **Deterministic & Collision-Safe Identifiers:** Every profile receives an immutable `profileId` generated on the server using the format `FIRST5YYYYmmmDDHHmmxxx`.
4. **Single Active Profile Per Seeker:** Each Match Seeker is strictly constrained to at most one active profile, atomically enforced on the server. Admins can create and moderate unlimited profiles.
5. **No AI / No Heavy Infrastructure in V0:** Adhering to the YVS Free-First and simplicity principles, V0 excludes automated matching, AI scoring, and complex media uploads.

---

## 2. Component Topology

```mermaid
flowchart TD
    User["User Browser / Client"]
    AuthServer["Yet Vast Auth (auth.yetvast.com)"]
    VastApp["VastAlliance Server (Next.js App Router)"]
    FirestoreDB[("Firestore Application Database")]

    User -->|"1. Initiates Google Sign-In"| VastApp
    VastApp -->|"2. Redirects OAuth + PKCE"| AuthServer
    AuthServer -->|"3. Returns Code to /api/auth/callback"| User
    User -->|"4. Submits Code"| VastApp
    VastApp -->|"5. Server-to-Server Code Exchange & JWKS Verification"| AuthServer
    VastApp -->|"6. Issues Host-Bound HTTP-Only Session Cookie"| User
    User -->|"7. Authenticated Profile & Admin Requests"| VastApp
    VastApp -->|"8. Server-Side Authorized Operations"| FirestoreDB
```

---

## 3. Technology Stack

- **Framework:** Next.js 15 (App Router, Server Actions & Route Handlers)
- **Language:** TypeScript 5 (Strict Mode enabled)
- **Runtime:** Node.js (>=20.9.0)
- **Styling:** Pure CSS Modules + Canonical YVS Design Tokens (No Tailwind CSS)
- **Iconography:** Lucide React (Official YVS icon standard)
- **Authentication:** Official `@yetvast/auth` (`^0.3.0`, origin-based discovery via `createYetVastAuthClient`) via GitHub Packages (`npm.pkg.github.com`)
- **Data Persistence:** Cloud Firestore (Firebase Admin SDK) with local transactional memory fallback for development/testing
- **Quality Gates:** Vitest, ESLint, TypeScript (`tsc --noEmit`), Next.js Production Build

---

## 4. Module Boundaries & Directory Layout

- `app/`: Next.js App Router endpoints
  - `(auth)/`: Sign-in, sign-out, OAuth callbacks
  - `(seeker)/`: Profile management for Match Seekers
  - `adminDahsboard/`: Protected Admin portal (exact route preservation)
  - `api/`: REST endpoints for OAuth, profiles, and moderation
- `components/`: UI components using CSS Modules
  - `auth/`: Sign-in buttons, auth state badges
  - `profile/`: Flexible bio-data form, dynamic detail rows, view cards
  - `admin/`: Metrics overview, profile table, filter bar, moderation action dialogs
  - `ui/`: Accessible modals, buttons, alerts, badges
- `lib/`: Core infrastructure
  - `auth/`: Yet Vast Auth SDK client, session management, CSRF & crypto helpers
  - `db/`: Firestore client & transactional repository interfaces
  - `profile-id/`: Server-side collision-safe ID generator
  - `tokens/`: YVS visual design tokens
- `services/`: Business logic & authorization boundaries
  - `profile.service.ts`: Ownership checks, one-profile restriction, profile mutations
  - `moderation.service.ts`: Admin status transitions (`PENDING`, `VERIFIED`, `IGNORED`), audit logs
  - `user.service.ts`: Role resolution (`ADMIN` vs. `MATCH_SEEKER`)
- `types/`: Strict TypeScript domain definitions
- `docs/`: Comprehensive project documentation and YVS reference mappings

---

## 5. VMV Seeker Registration & Strict Unit-Bound Access (Added 2026-12-22)

- **Collection:** `vmv_seekers` (single collection, distinct from `vmv_units` and per-unit Candidate biodata `seekers`). Uses the existing lazy `vmv-control-plane` Firebase Admin app (`VMV_FIREBASE_*`).
- **Unified Schema:** Both `SELF_REGISTERED` and `UNIT_ADMIN_CREATED` registrations share the exact same `VmvSeekerRecord` model and converge into identical `ACTIVE` Seeker permissions (`role: "SEEKER"`).
- **Document ID Strategy:**
  - Active/linked registrations: `<normalizedYvUserId>_<unitId>_<YYYYmmmDDHHmmss>` (UTC 24-hour clock).
  - Pending UnitAdmin-created registrations: `pending_<emailHash12>_<unitId>_<YYYYmmmDDHHmmss>` with `yvUserId: null` and `status: "PENDING_IDENTITY"`.
  - On first sign-in with a JWKS-verified matching email (`emailVerified === true`), the registration is atomically promoted to its canonical document ID and the old pending document is deleted in the same Firestore transaction.
- **Uniqueness:** Guaranteed inside `vmv_seekers` via serializable Firestore transactions querying `(unitId, yvUserIdNormalized)` and `(unitId, emailNormalized)` — zero extra lookup collections required. Composite indexes are declared in `firestore.indexes.json`.
- **Unit-Bound Context:** Host-bound, domain-separated HMAC cookie `vmv_seeker_context` binds `(yvUserId, sessionId, seekerId, unitId, unitSlug, role: "SEEKER")` alongside Yet Vast Auth's unchanged `yv_alliance_session`. Validated against `vmv_seekers` and `vmv_units` on every protected Seeker request and page render. Changing units requires an explicit CSRF-protected `POST /api/seeker/switch-unit`.
- **Role Precedence:** `VMV_ADMIN` (`YETVAST_VMV_ADMIN_USER_ID`) > assigned `UNIT_ADMIN` (embedded in `vmv_units/{unitId}.unitAdmins`) > `SEEKER` (`vmv_seekers`). Administrators are never auto-registered as Seekers in units they administer.
- **Auth Isolation:** Yet Vast Auth login, callback, token exchange, and signout never touch Firestore or `vmv_seekers`; `app/api/auth/callback/route.ts` only forwards the JWKS-verified boolean `assertion.emailVerified` into VMV's session token (fail-closed when absent or `false`).

---

## 6. Unified Profile Creation, Production Persistence Binding & UnitAdmin Navigation (Updated 2026-12-22)

- **Root Cause Fix for Post-Create 404:** `lib/db/index.ts` previously checked only legacy `FIREBASE_*` credentials and silently fell back to `InMemorySeekerStore` in production when only `VMV_FIREBASE_*` was configured (or when Firestore initialization threw), and `lib/db/firebase-registry.ts` bound unit-scoped stores to `getDefaultFirestore()` instead of `getVmvFirestore()`. Both are fixed: `resolveUnitFirestoreBinding()` reuses the lazy `vmv-control-plane` app (`VMV_FIREBASE_*`) when configured, and production fails closed with `503 FIRESTORE_UNAVAILABLE` rather than returning an in-memory fallback.
- **Collection Separation:**
  - `vmv_seekers`: Seeker account registrations (one per verified `yvUserId` or pending normalized email per unit).
  - `seekers` & `seeker_name_index`: Candidate biodata records (`units/{unitId}/seekers` and `units/{unitId}/seeker_name_index` for non-legacy units; root `seekers` / `seeker_name_index` for legacy `vastalliance`). Each record carries `unitId`, `unitSlug`, optional `idempotencyKey`, and distinct `ownerUserId` / `ownerEmail` / `createdByUserId`.
- **Single Profile Creation Workflow:** The duplicate `ProfileWorkflowContainer` (`Create Bio-Data Profile` form) was removed from Unit Home (`lib/vmv/unit-pages.tsx`). Both Seekers and UnitAdmins use the shared `AddProfileForm` at `/<unitSlug>/addprofile` with retry-safe `idempotencyKey` protection.
- **Strict UnitAdmin Workspace & Navbar:** `UNIT_ADMIN` users see exactly three centered primary navbar options locked to their assigned unit (`Unit Dashboard` → `/<unitSlug>`, `Unit Settings` → `/<unitSlug>/settings`, `Add Profile` → `/<unitSlug>/addprofile`). Server-side guards (`app/[unitSlug]/layout.tsx`, `lib/vmv/unit-pages.tsx`, `lib/api/unit-auth.ts`, `seeker/enter`, `seeker/register`) reject unassigned units with `403`.

---

## 7. Seeker Experience Redesign — My Profile, Matches & Alliance Management (Added 2026-12-23)

- **Navigation (`components/layout/Navbar.tsx`):** Authenticated `SEEKER` accounts see strictly two primary sections: `My Profile` (link + dropdown with `Add Profile` and `Account Settings`) and `Matches` (dropdown with `Open Matches`, `Received Interest`, `Contacted`, `Sent Interest`, `Saved Matches`). Responsive breakpoints hide second words on small screens and fall back to accessible icons on very small screens (`<= 420px`). `VMV_ADMIN` and `UNIT_ADMIN` navbars are unchanged.
- **Simplified Profile Editor (`components/biodata/EditSeekerBiodataClient.tsx`, `BiodataReviewEditor.tsx`, `SquareFileUploader.tsx`):** Removes Seeker back button, `Bride Details`/`Groom Details` heading, move/delete controls on fixed fields, and separate date/time rows. Starts with three fixed fields (Name, unlabelled Profile Type dropdown, combined `Date & Time of Birth` formatted `YYYY-mmm-DD HH:MM AM/PM`), followed immediately by a fixed `300x300` square multi-file uploader with horizontal scrolling previews (no auto-scroll), collapsible additional biodata sections, Preview/Inspect JSON/Save footer, and a post-save success modal that redirects to My Profile on close.
- **Shared Profile View (`components/seeker/SeekerProfileView.tsx`):** Reusable 4-row card (Row 1: 70% name / 30% `YYYY-Mmm` with hidden-scrollbar horizontal scroll; Row 2: horizontal image-only photo rail with lightbox; Row 3: collapsed-by-default More Details; Row 4: contextual actions + optional `AllianceActivityPanel`). Supports `collapsedToIdentity` for Sent Interest, Saved Matches, and Contacted.
- **Matches & Birth Year/Month Filtering (`components/seeker/MatchesClient.tsx`, `lib/seeker/match-filters.ts`):** Five sections (desktop tabs + mobile dropdown), server-computed opposite-type matching excluding own profiles, cutoff/range/reset filters evaluated identically on server and client.
- **Alliance Lifecycle & Activity (`services/alliance.service.ts`, `components/seeker/AllianceActivityPanel.tsx`):** Typed state-machine persisted in per-unit `alliances` collection. `AllianceActivityPanel` displays backend-projected `SHARED` events alongside author-`PRIVATE` entries and a private-note composer; it is architecturally separate from future direct messaging/conversations (not implemented in this task).

---

## 8. Seeker Matches Redesign, Private Profiles & UnitAdmin Unified Dashboard (Updated 2026-12-23)

- **Seeker Navbar (`components/layout/Navbar.tsx`):** Standalone `My Profile` link removed from primary nav; `My Profile`, `Add Profile`, and `Account Settings` moved into the right-side Account dropdown. Desktop primary nav renders permanent `Matches | Contacted | Saved` links with icons (`Heart`, `PhoneCall`, `Bookmark`) and vertical dividers.
- **Matches & My Profile Layout (`MatchesClient.tsx`, `MyProfilesClient.tsx`):** Removed top introductory header cards on both pages. Reordered/renamed Matches tabs to `Open Profiles`, `Received Interests`, `Sent Interest`, `Contacted`, `Saved Profiles`. Moved birth year/month filtering into a popover dropdown triggered by a compact `Filter` button (active green state when custom filter applied).
- **Private Profiles (`PRIVATE_PROFILE_BY_USER`):** Created via `+ Add Private Profile` on `Saved Profiles`, reusing `AddProfileForm?mode=private`, `EditSeekerBiodataClient`, `SquareFileUploader`, and existing GitHub storage. Stored in `seekers` (`visibility: "PRIVATE"`, `skipGlobalNameIndex: true`) paired with a `recordKind: "PRIVATE_PROFILE"` entry in `alliances` (empty `receiverId`/`receiverProfileId`/`sharedEvents`) with inline comment edit/delete in `AllianceActivityPanel`. Strictly isolated from other Seekers, UnitAdmins, and VMVAdmins.
- **UnitAdmin Unified Dashboard (`services/admin-profiles.service.ts`, `components/admin/AdminDashboard.tsx`):** Replaced 5 legacy tabs and `Added by UnitAdmin`/`Seekers` metrics with 4 clickable count cards (`Total Profiles` default, `Pending Review`, `Verified`, `Ignored`) and one deduplicated 6-column table (`Profile Name`, `Profile Type`, `Date of Birth`, `Owner`, `Created By`, `Status`; no `Seeker ID`). Entire row opens the shared `SeekerProfileView` modal with `Edit Profile`, status dropdown (`Pending`/`Verified`/`Ignored`), and `Close View`.

---

## 9. Scoped Sharing Permissions, Selective Info Sharing, Preferences, Auto-Save & Note Sorting (Updated 2026-12-25)

- **Capability Token Store (`profileShareTokens`):** Isolated per-unit persistence (`units/{unitId}/profileShareTokens/{tokenHash}` or root `profileShareTokens/{tokenHash}` for legacy default unit `vastalliance`). Raw tokens (`ps1.<nonce>.<hmac>`) are never persisted; only SHA-256 `tokenHash` is stored. Supports three explicit HMAC-bound scopes:
  - `VIEW_PROFILE_AND_ADD_NOTES` (Anyone Can Add Notes without login, core identity + anonymous notes)
  - `VIEW_SELECTED_PROFILE` (authentication required via Yet Vast Auth returning to `?share=<token>`; displays frozen allowlist of author-selected fields and photos read-only)
  - `VIEW_SELECTED_PROFILE_AND_ADD_NOTES` (frozen allowlist of selected fields/photos + anonymous notes without login)
- **Selective Profile Sharing (`lib/seeker/share-items.ts`, `components/seeker/SelectShareItemsModal.tsx`):** Launched via **Add Info Items** inside `ShareProfileModal`. Freezes selected key-value field snapshots and photo file IDs in exact selected order on the token record so unselected fields, unselected photos, and future profile edits never leak via HTML, RSC props, API, or `share-photo`. When zero photos are selected, **no** photos and **no** `og:image` are exposed; when 1+ photos are selected, the first selected photo is emitted as an absolute `og:image` URL pointing to the token-gated image-only proxy endpoint. Employment and Education entries are reconstructed as structured DTO objects for clean key-value rendering.
- **Preserved Two-Line Preview & Share Controls (`lib/seeker/share.ts`, `components/seeker/ShareProfileModal.tsx`, `components/seeker/SelectShareItemsModal.tsx`):** Normal and special shares strictly use a two-line preview across modal preview, share message, Web Share API / WhatsApp, and Open Graph `description`: bold `<Full Name> (<Unit>)` on Line 1, and regular `<YYYY-Mmm-DD>` followed by every selected key-value pair separated by ` * ` on Line 2 (no `Bride`/`Groom`, `DOB:`, `Unit:`, `og:site_name`, marketing text, or truncation). Top control row groups **`[ Anyone Can Add Notes ] [ Revoke Link/s ]`**; controls below the preview render **`[ Add My Preferred Info ] [ Add More (N) ] [ Clear ]`** (where `Add More` opens the `Add Info Items` picker without changing the sharing URL or access mode). **`Always Add These Items If Available`** lives exclusively in the `Add Info Items` footer row beside `X items selected`.
- **Decoupled Content vs Access Sharing (`PATCH .../share-links/[shareId]`):** Content configuration (`selectedItems` and photos) is strictly decoupled from access configuration (`Anyone Can Add Notes`). New tokens always use content-capable scopes (`VIEW_SELECTED_PROFILE` when unchecked, requiring Yet Vast Auth; `VIEW_SELECTED_PROFILE_AND_ADD_NOTES` when checked, allowing anonymous viewing & notes). Adding, removing, clearing, or toggling preferred items calls `PATCH` in-place — **never changing the sharing URL or invalidating existing links**. Only toggling `Anyone Can Add Notes` mints a new token and revokes the replaced one via `replaceShareId`.
- **Family Details & Legacy Biodata Integrity (`biodataOrdering.ts`, `alliance.service.ts`, `share-items.ts`):** Deterministic IDs replace random UUIDs for legacy `personalInfo` rows so client/server field keys always match. Shared `extractFamilyDetailLabel` / `extractFamilyDetailValue` helpers safely resolve `relation` fallbacks and nested family objects (`{ name, occupation, details }`), and `isFamilyDetailLabel` rows inside `candidateDetails` are always migrated into `familyDetails` (deduped) even when `familyDetails` already contains other rows. Portable keys alias `Father` / `Father's Name` / `Father Name` / `Father Details` / `Father Info` (`family:father`) and `Mother` equivalents (`family:mother`), and preference matching accepts legacy `candidate:father` / `candidate:mother` / bare-label keys.
- **Immediate Tab Loading Overlay & Responsive Toolbars (`LoadingOverlay.tsx`, `Navbar.tsx`, `MatchesClient.tsx`, `AdminDashboard.tsx`):** Clicking any Seeker tab (`Matches`, `Contacted`, `Saved`, `Hidden Profiles`, `Open`, `Received`, `Sent`) or UnitAdmin count card/filter/pagination/refresh activates the loading overlay **synchronously** before async fetch starts, hides stale previous-tab content, supports `popstate` back/forward navigation, and cancels/discards superseded requests via `AbortController` + `requestSeqRef`. Both Seeker and UnitAdmin toolbars use single-row responsive flex layouts (removing the `order: -1` Search media rule and removing the outer card border/background on UnitAdmin's toolbar).
- **Default Share Preferences (`vmv_seekers.shareProfilePreferences`):** Stored directly on the authenticated Seeker's existing `vmv_seekers` record (no new collection) using portable semantic keys (`<section>:<normalizedLabel>` / `employment:<field>` / `education:<field>`) plus `selectedPhotoIds`. Persisted via `PATCH /api/units/[unitSlug]/seeker/me` or `savePreferences: true` when **Always Add These Items If Available** is checked; leaving the checkbox unchecked never alters or deletes saved defaults. Automatically applied to matching non-empty fields on future shares and manageable in `SeekerSettingsClient`.
- **Modal Scrolling & Layering:** Fixed header/footer with central `overflow-y: auto` scroll body, `flex: 0 0 auto` children (preventing flexbox compression clipping), touch scrolling (`touch-action: pan-y`), and visually hidden scrollbars across `ShareProfileModal`, `SelectShareItemsModal`, `AnonymousNoteInfoModal`, and `SeekerProfileView`. Sibling modals render outside `ShareProfileModal.backdrop` with `ConfirmModal` at `z-index: 200` (above Manage Links `185`, Select Items `180`, Info `170`, Share `160`).
- **Expanded Anonymous Note Metadata & Network Info (`lib/seeker/device-metadata.ts`, `lib/seeker/network-ip.ts`, `components/seeker/AnonymousNoteInfoModal.tsx`):** Captures server-observed timestamp and trusted-proxy connection IP (`TRUST_PROXY_HEADERS` / `TRUSTED_PROXY_HOPS` / platform-overwritten headers; never blindly trusts spoofable leftmost `X-Forwarded-For`), alongside non-invasive browser-reported device and browser details. Displayed in 4 grouped sections distinguishing **Server-observed** from **Browser-reported** strictly inside the author's modal. Zero MAC, IMEI, serial number, hardware UUID, invasive fingerprinting, or device permissions.
- **Auto-Save to Author's Saved Profiles:** Both generating/sharing a profile link (normal or special) and receiving an anonymous note automatically add the profile to the sharing author's Saved Profiles atomically with duplicate prevention, updating `MatchesClient` immediately via `vmv:saved-profiles-changed`. Opening someone else's link never saves it to the visitor's account.
- **Matches Sorting (`services/alliance.service.ts`, `components/seeker/MatchesClient.tsx`):** Adds a **Sort** dropdown beside **Filter** across all 6 tabs (`open`, `received`, `contacted`, `sent`, `saved`, `hidden`) with **`Latest private note updated first`**, sorting strictly by the authenticated caller's own private note timestamps (edited or created, descending; profiles without notes last; zero cross-user timestamp exposure).
