# VastAlliance — Architecture Decision Records (ADR)

## ADR-001: Next.js App Router with React 19 & TypeScript
- **Context:** VastAlliance requires modern server-rendered pages, API route handlers, and server actions.
- **Decision:** Adopt Next.js 15 (App Router) with React 19 and TypeScript.
- **Consequence:** Full server-side authorization enforcement, robust streaming and layout composition, strict type safety.

## ADR-002: Pure CSS Modules & Canonical YVS Design Tokens (No Tailwind)
- **Context:** The prompt and Yet Vast standards mandate pure CSS Modules and design tokens, explicitly forbidding Tailwind CSS for VastAlliance V0.
- **Decision:** Implement all visual components with CSS Modules (`*.module.css`) referencing CSS Custom Properties for YVS Brand Colors (`#FFFF11` Yellow, `#4B0084` Indigo) and semantic color tokens.
- **Consequence:** Zero CSS framework bloat, precise visual alignment with YVS design guidelines, strict encapsulation of styles.

## ADR-003: Yet Vast Auth Central Identity Authority
- **Context:** Yet Vast Auth provides single identity across all Yet Vast Solutions.
- **Decision:** Consume official `@yetvast/auth` SDK with Google OAuth Authorization Code flow + PKCE S256. Map verified `yvUserId` to VastAlliance local host-bound session `yv_alliance_session`.
- **Consequence:** No duplicated user credentials; clear separation between central identity and VastAlliance-specific profile data.

## ADR-004: Flexible Bio-Data Property Model
- **Context:** Bio-data requires an arbitrary number of user-defined attributes without rigid database schema migrations.
- **Decision:** Store details as an array of `{ id: string, label: string, value: string }`, with mandatory primary `name` field.
- **Consequence:** Users can pick from standard labels (Date of Birth, Gender, Occupation, etc.) or add arbitrary custom labels.

## ADR-005: Deterministic Profile ID Format `FIRST5YYYYmmmDDHHmmxxx`
- **Context:** Stable, readable, and collision-resistant identifiers are required.
- **Decision:** Generate profile IDs on the server using the first 5 uppercase normalized letters of the name, creation timestamp in UTC `YYYYmmmDDHHmm`, and 3 random lowercase characters, with database collision verification and retry.
- **Consequence:** Human-readable IDs that are deterministic at creation time and globally unique.

## ADR-006: Server-Enforced Match Seeker One-Profile Invariant
- **Context:** Match Seekers must be limited to exactly one active profile.
- **Decision:** Enforce active profile uniqueness on the server keyed by `createdByUserId` (`yvUserId`). Admins are exempt and can create unlimited profiles.
- **Consequence:** Prevents spam or duplicate profile creation.

## ADR-007: Dual Persistence Layer (Firestore + In-Memory Fallback)
- **Context:** Production uses Google Cloud Firestore via Firebase Admin SDK. Local development and automated testing must run reliably without requiring immediate live Google Cloud credentials.
- **Decision:** Provide a unified repository interface (`ProfileRepository`) implemented by both `FirestoreProfileRepository` and `InMemoryProfileRepository`.
- **Consequence:** Tests and builds pass without live network dependencies while production seamlessly targets Firestore.

## ADR-008: Unified `vmv_seekers` Collection with Atomic ID Promotion and Unit-Bound Context
- **Context:** VMV requires both self-registered Seekers and UnitAdmin-created (email pre-registered) Seekers without creating separate collections, separate Seeker types, or lookup collections, while preserving strict unit isolation and Yet Vast Auth independence.
- **Decision:**
  1. Persist all VMV Seeker registrations in a single dedicated `vmv_seekers` collection sharing the `VmvSeekerRecord` schema (`role: "SEEKER"`).
  2. Enforce uniqueness atomically inside Firestore transactions using `(unitId, yvUserIdNormalized)` and `(unitId, emailNormalized)` queries (documented in `firestore.indexes.json`) rather than adding a lookup collection.
  3. Store unlinked UnitAdmin-created records under `pending_<emailHash12>_<unitId>_<YYYYmmmDDHHmmss>` with `yvUserId: null` and `status: "PENDING_IDENTITY"`. Atomically promote them to `<normalizedYvUserId>_<unitId>_<YYYYmmmDDHHmmss>` (and delete the pending document in the same transaction) only when Yet Vast Auth supplies `emailVerified === true` and exact normalized email equality.
  4. Forward `assertion.emailVerified` from `@yetvast/auth`'s JWKS-verified assertion into the signed `yv_alliance_session` cookie (fail-closed if missing or `false`) with zero Firestore calls during OAuth callback.
  5. Bind each active Seeker session to exactly one unit via the separate host-bound HMAC cookie `vmv_seeker_context` validated against `vmv_seekers` on every protected request; require CSRF-protected `POST /api/seeker/switch-unit` for unit changes.
- **Consequence:** Both registration methods converge into identical Seeker capabilities and authorization boundaries, zero cross-unit leakage is possible even for multi-unit users, and legacy `seekers` (Candidate biodata) and `vmv_units` remain untouched.

## ADR-009: Single Authoritative `primaryProfileId` on `vmv_seekers`
- **Context:** One authenticated VMV account (`yvUserId`) can own multiple candidate profiles of different types (`BRIDE` and `GROOM`), and exactly one must be designated primary for the default matching context, even under concurrent updates or primary deletion/deactivation.
- **Decision:** Persist `primaryProfileId: string | null` on the single `vmv_seekers/{seekerId}` registration document (never as independent `isPrimary` booleans across candidate documents), with CAS reconciliation on creation, deletion, and deactivation.
- **Consequence:** Concurrent updates cannot structurally create two primary profiles; changing primary never mutates existing Alliance records or their candidate profile IDs.

## ADR-010: Per-Unit `alliances` Collection with Deterministic Pair IDs & Server-Side Privacy Projections
- **Context:** Alliance interactions (Send/Accept/Cancel Interest, Contact, private Save/Hide, shared system events, author-private comments) must exist once per candidate-profile pair, stay strictly isolated from `vmv_units`, prevent concurrent duplicates, and guarantee author privacy.
- **Decision:**
  1. Persist Alliances in `units/{unitId}/alliances/{allianceId}` (root `alliances/{allianceId}` for legacy `vastalliance`).
  2. Derive `allianceId` deterministically from `sha256(unitId + "\0" + min(p1,p2) + "\0" + max(p1,p2))` so concurrent A→B / B→A mutations serialize on a single Firestore transaction.
  3. Keep `senderState` and `receiverState` independent; lock `sender`/`receiver` orientation permanently upon first interest event (`orientationInitialized: true`).
  4. Project `sharedEvents` and `myPrivateEntries` strictly server-side (`toAllianceViewerDto`, `/events`, `/comments`); hide private-only records from the opposite participant (`null`).
  5. Keep `AllianceActivityPanel` strictly for structured events and author-private notes, separate from future direct messaging/conversation persistence.
- **Consequence:** Zero duplicate pair records, zero composite Firestore index dependencies, strong author privacy enforced before data leaves the server, and clean future extensibility for messaging.

## ADR-011: Author-Only Private Profiles in `seekers` + `alliances` & Unified Deduplicated UnitAdmin Table
- **Context:** Seekers need private personal candidate records (`PRIVATE_PROFILE_BY_USER`) that reuse the existing profile editor, upload pipeline, and Alliance private-notes storage without polluting public matches or leaking to UnitAdmins, and UnitAdmins need one deduplicated profile-management table instead of five fragmented tabs.
- **Decision:**
  1. Persist private profiles in `seekers` with `creationSource: "PRIVATE_PROFILE_BY_USER"`, `visibility: "PRIVATE"`, and `skipGlobalNameIndex: true` so duplicate names never collide with public records.
  2. Persist private-profile notes in `alliances` under `recordKind: "PRIVATE_PROFILE"` with `receiverId: ""`, `receiverProfileId: ""`, `participantUserIds: [authorYvUserId]`, `participantProfileIds: [profileId]`, and `sharedEvents: []` rather than inventing a fake counterparty.
  3. Check private-profile ownership **before** admin precedence in `canUserAccessSeeker()` and `seeker-file.service.ts`, returning `404` to non-owners including UnitAdmins and VMVAdmins.
  4. Provide a server-side deduplicated `AdminProfilesService` uniting non-private `seekers` and non-duplicate legacy `profiles` (skipping submission-linked `profiles` that already exist as `seekers`) and exposing only the 4 actionable counts (`Total Profiles`, `Pending Review`, `Verified`, `Ignored`) plus `PENDING`/`VERIFIED`/`IGNORED` status transitions.
- **Consequence:** Zero duplicate editor architectures, zero fake Alliance pairs, strict server-enforced isolation from both Seekers and Admins, zero new composite Firestore indexes, and a unified UnitAdmin experience reusing `SeekerProfileView`.

## ADR-012: One Document Database Interface (2026-12-28, replaces ADR-007)
- **Context:** Every store existed three times: for Firestore, memory and a local file. Fixes reached some copies and not others.
- **Decision:** `lib/db/document-db.ts` defines one small interface with three engines. Each store is written once against it.
- **Consequence:** Tests exercise the same store code as production. Production still works with Firestore only.

## ADR-013: One Way to Build Routes and Decide Access (2026-12-28)
- **Context:** Each route did its own sign-in, role, bureau and CSRF checks.
- **Decision:** Routes are built with the functions of `lib/api/route.ts`. Pages and routes share the decision in `lib/api/access.ts`. All bureaus, including `vastalliance`, use the same routes.
- **Consequence:** A new route has to name who may use it. Old addresses are redirected.

## ADR-014: Random Profile IDs (2026-12-28, replaces ADR-005)
- **Context:** IDs contained part of the name and the time of creation, and IDs appear in shared addresses.
- **Decision:** New IDs are random. Existing IDs stay valid.
- **Consequence:** An address no longer says anything about the person.

## ADR-015: Members Need the Bureau's Approval (2026-12-28)
- **Context:** A bureau should know who sees its candidates.
- **Decision:** People who register themselves wait until a UnitAdmin approves them in Members.
- **Consequence:** Bureaus control who sees their candidates, and have to answer new members.

## ADR-016: One Look for Controls, and Menus That Depend Only on the Person (2026-12-30)
- **Context:** Every component had its own copy of the button styles, and the menu changed from page to page. The public feed was no longer wanted.
- **Decision:**
  1. Colours, shadows and movements are tokens in `lib/tokens/tokens.css`. Buttons take their look from `components/ui/controls.module.css` with `composes`. ADR-002 stays: CSS Modules, no Tailwind.
  2. The menu is chosen by role alone (`components/layout/menu.ts`).
  3. The public feed is removed. Its addresses are redirected to the bureau.
  4. The app serves its font itself, so the content security policy needs no other origin.
  5. The dark theme's main colour is lavender. The brand's yellow stays a token of its own.
- **Consequence:** A change of the look is made in one place. A new menu option has to be useful on every page.
