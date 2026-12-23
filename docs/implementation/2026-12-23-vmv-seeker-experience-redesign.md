# Implementation Record: VMV Seeker Experience Redesign — Profiles, Matches and Alliance Management

**Date:** 2026-12-23  
**Repository:** `vastally` (VMV – Vast Matches Verse)  
**Branch:** `goodmain` (base commit `2662a86`)  
**Status:** Implemented & Tested Locally (production deployment / live Firestore verification not executed)

---

## Part A — Original Implementation Prompt

```markdown
# IMPLEMENT COMPLETE VMV SEEKER EXPERIENCE REDESIGN — PROFILES, MATCHES AND ALLIANCE MANAGEMENT

You are working on the existing **Vast Matches Verse (VMV)** application in the `vastally` repository.

Implement the complete Seeker Experience described below. This is a substantial product-level implementation, not merely a UI redesign.

Follow the existing architecture, preserve existing functionality, inspect the current implementation before changing anything, and do not introduce unnecessary infrastructure.

## 1. MANDATORY PRE-IMPLEMENTATION INSPECTION

Before modifying code:

1. Inspect Git status, current branch, latest commit and uncommitted changes.
2. Inspect the existing Seeker routes, components, CSS Modules, types, services, API routes, database adapters and tests.
3. Identify the actual persistence location and schema for Seeker accounts and candidate profiles.
4. Inspect the existing biodata creation/editing workflow and document upload pipeline.
5. Inspect existing profile ownership and authorization logic.
6. Inspect existing Firestore collections, indexes, security rules and storage integrations relevant to Seeker data.
7. Identify existing interest, contact, save, hide and interaction functionality, if any.
8. Identify existing UI components that can be reused.
9. Check existing test scripts and package versions.

Do not assume that the historical documentation perfectly represents the current source code.

Report existing behavior, implementation gaps and proposed data changes before making substantial changes.

Do not overwrite unrelated user changes.

## 2. ACCOUNT AND CANDIDATE PROFILE OWNERSHIP

This is a fundamental requirement.

One authenticated VMV account can manage multiple candidate profiles.

Example:

A father logs into VMV using his Yet Vast Auth account and creates:
- His daughter's Bride profile.
- His son's Groom profile.

Both candidate profiles belong to his authenticated VMV account.

The account owner and candidate are separate identities.

Requirements:

- Use verified Yet Vast Auth `yvUserId` as the canonical account identity.
- Every candidate profile must have its own unique immutable profile ID.
- Every candidate profile must have an authenticated account owner.
- One account can own multiple candidate profiles, including different profile types.
- Exactly one profile must be designated as the primary profile whenever the account has at least one profile.
- The account holder can change the primary designation at any time.
- Changing the primary profile must not modify existing Alliance records or their associated candidate profile IDs.
- Primary designation must be persisted server-side.
- Prevent concurrent updates from resulting in multiple primary profiles.
- If the primary profile is deleted or deactivated, implement a safe replacement rule so the account never retains an invalid primary reference.
- Do not derive the candidate's gender or profile type from the authenticated account holder.

The primary profile determines the default matching context.

## 3. SEEKER NAVIGATION

Redesign the Seeker navbar to have only two primary sections:

### MY PROFILE

Dropdown options:

1. Add Profile
2. Account Settings (reuse existing Seeker Settings functionality)

The My Profile page displays all candidate profiles owned by the authenticated account.

Every profile uses the shared Profile View component.

Each profile has:
- Edit Bio-Data button.
- Primary designation indicator.
- An option to designate it as Primary when it is not already primary.

Changing the primary profile must immediately update the account's matching context.

### MATCHES

Dropdown options:

1. Open Matches
2. Received Interest
3. Contacted
4. Sent Interest
5. Saved Matches

Responsive behavior:

- Desktop: full labels.
- Small screens: hide second words where required to save space.
- Very small screens: icons only, with accessible labels.
- Narrow mobile layouts: use a dropdown button to display all five options.

Avoid navbar overflow and unnecessary horizontal scrolling.

## 4. PROFILE CREATION AND EDITING

Simplify the existing profile editor.

Completely remove:

- Back to Bride/Groom Profile button.
- Bride Details / Groom Details heading.
- Move/reorder controls for fixed fields.
- Delete controls for fixed fields.
- Separate date and time fields.

The editor must begin with exactly three fixed fields, in this order:

### Field 1: Bride/Groom Name

Editable text field.

### Field 2: Profile Type

Editable dropdown with Bride and Groom options.

Show the selected value directly without an unnecessary component heading or descriptive label inside the component.

### Field 3: Date & Time of Birth

One combined fixed field.

- Date picker.
- Time picker.
- Cannot be moved.
- Cannot be deleted.
- Store date and time as structured values using the existing biodata schema.
- Display the combined value in this format:

`YYYY-mmm-DD HH:MM AM/PM`

Example: `1991-Jan-01 07:47 AM`.

Do not store only a formatted string.

### PHOTO / BIODATA UPLOAD

Place this immediately below the three fixed fields.

Create a large square upload component with fixed height and width.

Requirements:

- Multiple file uploads.
- Large preview area.
- Show uploaded file previews.
- Horizontal scrolling when multiple files exist.
- No automatic scrolling.
- Preserve existing file validation and storage functionality.
- Retain existing upload constraints: verify current source constants, historically up to 7 files, 15 MB per file and 50 MB total.
- Preserve file signature, MIME and extension validation.
- Keep original documents private.

### ADDITIONAL BIODATA

Below the upload component:

- Retain existing Add Details functionality.
- Retain expandable biodata sections.
- Preserve existing custom fields and structured biodata.
- Preserve extraction provenance where supported.

Place Preview and Save actions below the additional fields.

### SUCCESSFUL SAVE

After successful persistence:

1. Show a success modal.
2. Display an appropriate success message.
3. Closing the modal redirects to My Profile.
4. The newly created or updated profile appears in My Profile.

Do not show a success message before the backend confirms successful persistence.

## 5. COMMON PROFILE VIEW COMPONENT

Create or refactor a reusable Profile View component.

Reuse it across My Profile and all Matches sections.

The component contains four rows.

### ROW 1 — CANDIDATE IDENTITY

Two columns:

- Full name: 70% width.
- Birth year/month: 30% width.

Birth format: `YYYY-Mmm`.

On narrow screens:
- Both columns support horizontal scrolling.
- No visible scrollbar.
- No text wrapping that breaks the layout.

### ROW 2 — PHOTOS

- Show all available photos.
- Horizontal scrolling.
- No automatic scrolling.
- No unnecessary vertical space.

### ROW 3 — MORE DETAILS

- Expandable dropdown.
- Collapsed by default.
- Displays additional biodata fields.

### ROW 4 — ACTIONS

Display contextual actions according to the section.

On My Profile, display Edit Bio-Data.

## 6. MATCHES — FIVE SECTIONS

Matching must operate on candidate profiles, not authenticated account records.

Use the designated primary profile as the default matching context.

Never show the account's own candidate profiles as external matches.

### 6.1 OPEN MATCHES

Fetch eligible opposite-profile-type candidate profiles from the existing Seeker/profile collection.

Display complete Profile View components.

Actions:

- Send Interest
- Save
- Hide

### 6.2 RECEIVED INTEREST

Display candidate profiles whose owning accounts have sent interest to the current account's relevant candidate profile.

Display complete Profile View components.

Actions:

- Accept Interest
- Save
- Hide

Accept Interest must:
- Update the existing Alliance record.
- Change the interest state to accepted.
- Automatically enable Contact.
- Make the corresponding state visible to both participants.

Do not create a duplicate Alliance record.

### 6.3 SENT INTEREST

Initially display only Row 1 of each profile.

On clicking a profile, open the complete Profile View.

Actions:

- Cancel Interest
- Save
- Contact

### 6.4 SAVED MATCHES

Initially display only Row 1.

On clicking a profile, open the complete Profile View.

Actions:

- Send Interest
- Unsave
- Hide

Saved status must be private to the person who saved the profile.

### 6.5 CONTACTED

Initially display only Row 1.

On clicking a profile, open the complete Profile View.

Actions:

- Contacted — non-clickable status.
- Unsave
- Hide

Contacted must not trigger another contact mutation when clicked.

## 7. BIRTH YEAR/MONTH FILTERING

Add filters to all five Matches sections.

Support two filtering modes:

### Mode A: Cutoff

Select a birth year/month and filter candidates before or after that value.

### Mode B: Custom Range

Allow selecting a start and end year/month.

Default cutoff is determined by the designated primary candidate profile:

- Primary profile type Groom: candidates born before the primary profile's birth year/month.
- Primary profile type Bride: candidates born after the primary profile's birth year/month.

Compare only year and month.

Do not compare birth day or time.

Support resetting to the primary-profile default.

Apply filtering to:
- Open Matches
- Received Interest
- Sent Interest
- Saved Matches
- Contacted

Changing the primary profile must update the default cutoff without altering existing filters or Alliance relationships unexpectedly.

Validate custom ranges and define inclusive/exclusive boundary behavior consistently.

## 8. ALLIANCE DATA MODEL

Implement Alliance persistence using the existing VMV data architecture.

Do not put Alliance records inside `vmv_units`.

Do not introduce another database.

One persistent Alliance record must exist per candidate-profile pair.

Required identity fields:

- `senderId`
- `receiverId`
- `senderProfileId`
- `receiverProfileId`

Identity rules:

- senderId and receiverId represent authenticated account identities (`yvUserId`).
- senderProfileId and receiverProfileId represent candidate profiles.
- Verify profile ownership server-side.
- Preserve the original initiating sender/receiver orientation.
- Subsequent interactions update the same relationship.
- Do not create duplicate records when the other participant interacts.
- Prevent duplicate pair records during concurrent requests.

The record must support both participants' independent interaction states.

Design the schema so the following can be represented independently:

- Interest sent.
- Interest received.
- Interest accepted.
- Interest cancelled.
- Contact enabled/contacted.
- Saved by participant A.
- Saved by participant B.
- Hidden by participant A.
- Hidden by participant B.

Do not use one shared boolean for states that must be independent for each participant.

Use the existing project naming and storage conventions where appropriate.

## 9. ALLIANCE INTERACTION RULES

### SEND INTEREST

Create or update the persistent Alliance record.

Create a shared system event visible to both participants.

### RECEIVE INTEREST

This is the receiving participant's view of the same initiated interest.

Do not create a separate duplicate relationship.

### ACCEPT INTEREST

Update the existing record.

Enable Contact automatically.

Create a shared acceptance event.

### CANCEL INTEREST

Withdraw the initiating participant's pending interest.

Update the same record.

Create an appropriate shared system event.

### SAVE / UNSAVE

Private to the acting participant.

The other participant must not know that their profile was saved or unsaved.

### HIDE

Hide only from the acting participant's own match lists.

The other participant remains unaffected.

Do not notify the other participant.

### CONTACT

Enable contact when the applicable interest/acceptance rules permit it.

Record a shared system event.

### CONTACTED

Display as a non-clickable status.

Unsave and Hide remain available.

All transitions must be implemented through typed backend services.

Validate state transitions server-side.

Make mutations idempotent where practical and protect against duplicate submissions and concurrency issues.

## 10. COMMENTS AND EVENT VISIBILITY

This distinction is critical.

The Alliance record contains shared system events and private user-authored entries.

### A. SHARED SYSTEM EVENTS

Visible to both participants.

Examples:

- Interest sent.
- Interest received.
- Interest accepted.
- Interest cancelled.
- Contact initiated.
- Contacted.

Generate these events on the backend.

Each event must contain its actor and timestamp.

### B. PRIVATE USER ENTRIES

Visible only to the author.

Examples:

- Saved this profile.
- Hid this profile.
- Personal observations.
- Private comments.
- Internal notes.

Both participants can write private comments into the same Alliance record.

However:

- Sender sees only sender-authored private entries.
- Receiver sees only receiver-authored private entries.
- Neither participant can read the other's private entries.
- Save and Hide states remain private.
- Private events must not generate shared notifications.

Use a typed structure containing:

- authorId
- authorProfileId where applicable
- visibility (`SHARED` or `PRIVATE`)
- eventType
- message or structured payload
- createdAt

### COMMENTS UI

When a profile is opened from a Matches list, show the activity/comments component below the profile rows and action buttons.

Display:
- Shared system events visible to both.
- Current user's private comments.
- Current user's private Save/Hide activity where appropriate.

Below these entries, provide:
- Text input.
- Submit button.

When a participant submits a private comment, it must be stored under that authenticated participant's identity.

Do not retrieve the other participant's private comments and then hide them in the frontend.

The backend must enforce visibility before returning data.

Use separate typed APIs or DTO projections for shared events and author-private entries if necessary.

Do not treat this component as a conversation/chat system.

## 11. FUTURE CONVERSATION FUNCTIONALITY

A private conversation between the two participants will be added later.

Do not implement messaging, chat, real-time conversations, or conversation persistence in this task.

Do not introduce a new messaging infrastructure.

Keep the current comments/events component architecturally separate from future conversations.

## 12. SECURITY REQUIREMENTS

Preserve existing architecture:

- Yet Vast Auth remains the sole identity provider.
- Verified `yvUserId` is the canonical account identity.
- VMV owns application authorization and profile data.
- No Firebase Authentication.
- No browser-trusted roles or account IDs.
- No browser-trusted ownership or Alliance visibility.
- No exposure of private comments, private save/hide state, storage paths or source documents.

Every protected operation must verify:

1. Authenticated Yet Vast identity.
2. Candidate profile ownership.
3. Alliance participation.
4. Requested action eligibility.
5. Private-entry visibility.

Verify that senderProfileId belongs to senderId and receiverProfileId belongs to receiverId.

Never accept browser-supplied identity as authoritative.

Do not modify Yet Vast Auth OAuth, session, cookie or account-switching behavior.

Do not change the existing VMV Admin or UnitAdmin architecture.

Firebase initialization must remain independent of the authentication lifecycle.

## 13. UI AND ENGINEERING STANDARDS

- Next.js App Router.
- React.
- TypeScript.
- Existing persistence adapters.
- Existing design tokens.
- CSS Modules ONLY.
- No Tailwind CSS.
- Reuse existing components where appropriate.
- Responsive desktop and mobile layouts.
- Accessible dropdowns, buttons and controls.
- Strict TypeScript types.
- Meaningful loading, empty, success and error states.
- No silent failures.
- No fake success states.

Do not add new dependencies unless absolutely necessary and justified.

Do not add microservices, queues, databases or other infrastructure without a demonstrated requirement.

## 14. MIGRATION AND DATA PRESERVATION

Before modifying profile or interaction schemas:

- Inspect existing production-compatible data structures.
- Identify existing profiles and their owners.
- Determine how existing profile IDs are represented.
- Inspect existing interactions, if any.
- Identify whether historical data needs migration.

Do not delete existing records or change existing candidate profile IDs.

Any migration must be idempotent and preserve existing ownership.

Do not silently overwrite records.

If a destructive migration or production schema change is required, stop and request approval.

## 15. REQUIRED TESTS

Add automated tests for:

### Account and profiles
- One account owns multiple profiles.
- Multiple profile types under one account.
- Exactly one primary profile.
- Changing primary profile.
- Unauthorized primary-profile changes.
- Existing Alliance records unaffected by primary changes.

### Matching
- Candidate-profile-based matching.
- Exclusion of own profiles.
- Opposite profile type.
- Groom cutoff.
- Bride cutoff.
- Custom year/month range.
- All five lists filtered correctly.

### Alliance
- One record per profile pair.
- Both participants update the same record.
- No duplicate records under concurrent requests.
- Correct account/profile identity mapping.
- Accept automatically enables Contact.
- Cancel Interest updates the existing relationship.
- Save and Unsave are private.
- Hide is private and unilateral.
- Contacted is non-clickable.

### Privacy
- Shared events visible to both participants.
- Sender-private comments hidden from receiver.
- Receiver-private comments hidden from sender.
- Private Save/Hide state not exposed.
- Unauthorized API requests rejected.
- Forged senderId, receiverId or profile IDs rejected.

### UI
- Fixed fields cannot be moved/deleted.
- Date/time formatting correct.
- Horizontal photo scrolling.
- No automatic scrolling.
- Responsive navigation.
- Profile View consistency.
- Success modal and redirect.
- Loading and error states.

## 16. DOCUMENTATION

Create or update the following project documentation:

1. Seeker Experience product requirements.
2. Candidate profile ownership and primary-profile model.
3. Alliance data model and interaction lifecycle.
4. Shared events and private comments privacy model.
5. API/service contracts.
6. Implementation status and known limitations.
7. Architecture decisions where new material decisions are introduced.

Keep a dated implementation report under `docs/implementation/`.

The report must include:
- Files created.
- Files modified.
- Files removed.
- Data model changes.
- API changes.
- Authorization changes.
- Migration requirements.
- Tests executed and results.
- Build/lint/typecheck results.
- Production verification status.
- Known limitations.

## 17. EXECUTION ORDER

Implement in logical phases while completing the entire requested scope:

Phase 1: Existing architecture audit and profile ownership/primary-profile model.

Phase 2: My Profile navigation and profile editor redesign.

Phase 3: Shared Profile View component and responsive UI.

Phase 4: Matches navigation, lists and filtering.

Phase 5: Alliance persistence, identity and interaction lifecycle.

Phase 6: Shared system events and private comments.

Phase 7: Authorization, privacy enforcement and regression tests.

Phase 8: Documentation, quality gates and implementation report.

Do not stop after implementing only the UI or only the data model. Complete all phases unless a genuine blocker requires clarification.

## 18. FINAL VERIFICATION

Run the repository's actual scripts for:

- Typecheck.
- Tests.
- Lint.
- Production build.

Do not claim a test passed unless it was executed.

Inspect the final Git diff.

Report exact implementation results and any outstanding work.

Do not claim production deployment or live Firestore verification based only on local builds.

---

**FINAL PRODUCT PRINCIPLE**

One authenticated VMV account can manage multiple candidate profiles. One profile is designated primary and determines the default matching context. Each candidate profile participates independently in matching and Alliance relationships.

Alliance records connect candidate profiles while preserving the identities of their authenticated account owners. Shared interaction events are visible to both participants, while personal comments, saves and hides remain private to their respective authors.

Implement this model consistently across the UI, backend, persistence, authorization, tests and documentation.
```

### Clarifications & Scope Decisions
- No supplementary prompts were issued.
- **Defined Birth Year/Month Boundary Contract:**
  - Cutoff `before`: exclusive (`candidateKey < cutoffKey`)
  - Cutoff `after`: exclusive (`candidateKey > cutoffKey`)
  - Custom Range: inclusive on both bounds (`startKey <= candidateKey <= endKey`), rejecting `startKey > endKey`.
- **Contact Enablement Rule:** `CONTACT` requires `contactEnabled === true` (automatically set upon `ACCEPT_INTEREST`), returning `409 CONTACT_NOT_ENABLED` if called prior to acceptance; `Contact` button on Sent Interest is rendered disabled until accepted, and `Contacted` is rendered as a non-clickable status badge.
- **Backward Compatibility:** `BiodataReviewEditor` keeps its default non-simplified props unchanged for `ProfileWorkflowContainer.tsx` and `tests/biodata-review-ui.test.ts`; `simplifiedSeekerEditor={true}` is enabled on `EditSeekerBiodataClient`. `VMV_ADMIN` and `UNIT_ADMIN` navbars and auth/OAuth/session flows were preserved unchanged.

---

## Part B — Initial Repository Findings

- **Git state:** Branch `goodmain`, clean working tree, HEAD `2662a86` ("Clean up the VMV Edit Bio-Data screen as follows:").
- **Control-plane persistence:** `vmv_units` and `vmv_seekers` (single-collection Seeker account registration keyed by `<yvUserId>_<unitId>_<timestamp>` or `pending_<emailHash12>_<unitId>_<timestamp>`). No `primaryProfileId` field existed.
- **Data-plane persistence:** `units/{unitId}/{collection}` (root `{collection}` for legacy `vastalliance`) containing `seekers` (candidate biodata with immutable `seekerUniqueId`/`profileId`, `ownerUserId`, `ownerEmail`, `dateOfBirth`, `timeOfBirth`, `birthTime12h`, `biodata`, `uploadedFiles`, `isDeleted`), `seeker_name_index`, `profiles`, `document_submissions`, `seeker_submissions`, `admin_notifications`, `user_notifications`, `app_config`, `github_connections`.
- **Upload constraints verified in `lib/seeker/file-validation.ts`:** `MAX_SEEKER_UPLOAD_FILES = 7`, `MAX_SEEKER_FILE_BYTES = 15 MB`, `MAX_SEEKER_TOTAL_BYTES = 50 MB`, extensions `.jpg/.jpeg/.png/.webp/.pdf`, magic-byte verification, SHA-256 duplicate protection, atomic slot reservation, private central GitHub storage.
- **Firestore rules (`firestore.rules`):** Closed client rules (`allow read, write: if false;`) across all collections.
- **Gaps identified prior to implementation:**
  1. Zero existing Alliance, Interest, Save, Hide, Contact, or Comment persistence, services, APIs, or UI.
  2. No server-persisted `primaryProfileId` or replacement logic on deletion/deactivation.
  3. `seekerService.updateSeekerBiodata` overwrote `dateOfBirth`, `timeOfBirth`, and `birthTime12h` with `existing.*`, preventing updates to the combined fixed birth field.
  4. `EditSeekerBiodataClient` rendered `Back to Bride/Groom Profile`, `Bride Details`/`Groom Details` heading, Profile Type label, separate sortable/deletable Date of Birth and Birth Time rows, a header upload button instead of a large square multi-file preview uploader, and no save success modal redirecting to My Profile.
  5. `Navbar` showed `Units`/`Unit Home`/`Public Feed`/`Add Profile`/`Settings` for Seekers instead of two dropdown sections (`My Profile`, `Matches`).
  6. No reusable 4-row `SeekerProfileView`, no `/[unitSlug]/profile` My Profile page, no `/[unitSlug]/matches` 5-section workspace, and no birth year/month filtering.
  7. No image-only match photo proxy (existing `/seekers/[id]/files/[fileId]` allowed only owner/admin).

---

## Part C — Implementation Report

### Files Created
- **Types:** `types/alliance.ts`
- **Pure Domain Helpers:** `lib/seeker/match-filters.ts`, `lib/seeker/primary-profile.ts`
- **Alliance Persistence:** `lib/db/alliance-types.ts`, `lib/db/alliance-helpers.ts`, `lib/db/in-memory-alliance-store.ts`, `lib/db/firestore-alliance-store.ts`
- **Services:** `services/alliance.service.ts`
- **API Handlers:** `lib/api/seeker-experience-handlers.ts`
- **API Routes (unit-scoped):**
  - `app/api/units/[unitSlug]/seeker/profiles/route.ts`
  - `app/api/units/[unitSlug]/seeker/primary-profile/route.ts`
  - `app/api/units/[unitSlug]/matches/route.ts`
  - `app/api/units/[unitSlug]/matches/photos/[candidateProfileId]/[fileId]/route.ts`
  - `app/api/units/[unitSlug]/alliances/action/route.ts`
  - `app/api/units/[unitSlug]/alliances/[allianceId]/events/route.ts`
  - `app/api/units/[unitSlug]/alliances/[allianceId]/comments/route.ts`
- **API Routes (legacy default unit):**
  - `app/api/seeker/profiles/route.ts`
  - `app/api/seeker/primary-profile/route.ts`
  - `app/api/matches/route.ts`
  - `app/api/matches/photos/[candidateProfileId]/[fileId]/route.ts`
  - `app/api/alliances/action/route.ts`
  - `app/api/alliances/[allianceId]/events/route.ts`
  - `app/api/alliances/[allianceId]/comments/route.ts`
- **App Router Pages:**
  - `app/[unitSlug]/matches/page.tsx`
  - `app/[unitSlug]/matches/[section]/page.tsx`
  - `app/profile/page.tsx`
  - `app/matches/page.tsx`
  - `app/settings/page.tsx`
- **UI Components & CSS Modules (no Tailwind):**
  - `components/biodata/SquareFileUploader.tsx` & `SquareFileUploader.module.css`
  - `components/seeker/SeekerProfileView.tsx` & `SeekerProfileView.module.css`
  - `components/seeker/MyProfilesClient.tsx` & `MyProfilesClient.module.css`
  - `components/seeker/MatchesClient.tsx` & `MatchesClient.module.css`
  - `components/seeker/AllianceActivityPanel.tsx` & `AllianceActivityPanel.module.css`
- **Tests:** `tests/vmv-seeker-experience-redesign.test.tsx`
- **Documentation:** `docs/product/SEEKER_EXPERIENCE_REQUIREMENTS.md`, `docs/implementation/2026-12-23-vmv-seeker-experience-redesign.md`

### Files Modified (30 tracked files)
- `types/vmv-seeker.ts`, `lib/db/vmv-seeker-types.ts`, `lib/db/vmv-seeker-helpers.ts`, `lib/db/in-memory-vmv-seeker-store.ts`, `lib/db/firestore-vmv-seeker-store.ts`
- `lib/db/local-file-db.ts`, `lib/db/index.ts`, `firestore.rules`, `lib/vmv/slug.ts`
- `services/seeker.service.ts`, `lib/api/unit-handlers.ts`, `app/api/seekers/[seekerUniqueId]/route.ts`, `app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route.ts`
- `components/document/BiodataReviewEditor.tsx`, `components/document/DocumentProcessing.module.css`
- `components/biodata/EditSeekerBiodataClient.tsx`, `components/biodata/EditSeekerBiodata.module.css`
- `components/layout/Navbar.tsx`, `components/layout/Navbar.module.css`
- `lib/vmv/unit-pages.tsx`, `app/[unitSlug]/profile/page.tsx`
- `tests/add-profile-and-edit-biodata.test.ts`, `tests/biodata-editor-and-file-uploads.test.tsx`, `tests/vmv-platform.test.ts`, `tests/vmv-seeker-registration.test.ts`, `tests/vmv-unified-profile-and-unitadmin.test.tsx`
- `docs/architecture/ARCHITECTURE.md`, `docs/data/PROFILE_DATA_MODEL.md`, `docs/decisions/ARCHITECTURE_DECISIONS.md`, `docs/security/AUTHORIZATION_AND_SECURITY.md`, `docs/implementation/IMPLEMENTATION_STATUS.md`

### Files Removed
- None.

### Data Model & Migration Requirements
- **Additive, non-destructive schema changes (no existing IDs changed, no records deleted):**
  - `vmv_seekers`: optional `primaryProfileId?: string | null` and `primaryProfileUpdatedAt?: string | null`. Existing records load with `primaryProfileId: null` and automatically reconcile safely on first read/creation.
  - `alliances` / `units/{unitId}/alliances`: new per-unit collection with deterministic pair document ID `al_<sha256(unitId, sorted pair)[0..31]>`. Zero composite Firestore index additions needed (single-field `array-contains` queries + in-memory sorting).
  - `seekers`: saving from the redesigned editor normalizes `candidateDetails` to store structured `Date & Time of Birth` (`fieldKind: "date_time"`, `dateValue`, `timeValue`, formatted `value`) while preserving immutable `seekerUniqueId`/`profileId`, `ownerUserId`, `uploadedFiles`, and extraction provenance.
- **No destructive migration required.** Deploying updated `firestore.rules` adds explicit `allow read, write: if false;` match rules for `/alliances/{allianceId}`.

### Security & Authorization Summary
- Yet Vast Auth remains sole identity authority; zero Firebase Auth; zero OAuth/session/cookie changes; VMV Admin and UnitAdmin architecture untouched.
- Protected mutations (`primary-profile`, `alliances/action`, `alliances/[id]/comments`, `PATCH/DELETE seekers/[id]`) enforce active unit-bound Seeker context, same-origin checks, scoped CSRF tokens, and explicit `400 FORBIDDEN_IDENTITY_OVERRIDE` rejection on client-supplied `senderId`, `receiverId`, `authorId`, `ownerUserId`, `unitId`, or `yvUserId`.
- Server-side DTO projection (`toAllianceViewerDto`) strips opposite participant's private Save/Hide state and private entries before returning JSON. Private-only uninitialized records return `null` to the opposite participant.
- Match photo proxy serves strictly image MIME types (`image/jpeg`, `image/png`, `image/webp`); PDFs/source documents return `403`. Contact details withheld until accepted/contacted.
- No new dependencies added.

---

## Part D — Verification

### Automated Test Suite (`npm.cmd test`)
- Command: `npm.cmd test` (`vitest run`)
- Result: **PASS** (`TEST_EXIT=0`)
```text
 Test Files  27 passed (27)
      Tests  184 passed (184)
   Start at  21:36:59
   Duration  23.19s (transform 36.80s, setup 0ms, collect 167.84s, tests 34.20s, environment 35ms, prepare 26.75s)
```
- Note: An initial run had 5 legacy UI assertion failures (from old Seeker navbar/editor headings/buttons) and 1 missing `next/navigation` mock in `tests/biodata-editor-and-file-uploads.test.tsx`; all were resolved and verified on the final run above.

### Static Typecheck (`npm.cmd run typecheck`)
- Command: `npm.cmd run typecheck` (`tsc --noEmit`)
- Result: **PASS** (`TYPECHECK_EXIT=0`, 0 errors)
- Note: Initial run caught missing `primaryProfileId` on a `VmvSeekerSelfDto` test fixture in `tests/vmv-seeker-registration.test.ts` and `string | undefined` in `tests/vmv-seeker-experience-redesign.test.tsx`; both fixed and verified `0` errors.

### Linter (`npm.cmd run lint`)
- Command: `npm.cmd run lint` (`next lint`)
- Result: **PASS** (`LINT_EXIT=0`, 0 errors; `@next/next/no-img-element` warnings only on dynamic auth-proxied `<img>` thumbnails).

### Production Build (`npm.cmd run build`)
- Command: `npm.cmd run build` (`next build`)
- Result: **PASS** (`BUILD_EXIT=0`, `Generating static pages (32/32)`, all new unit-scoped and legacy routes compiled dynamically).
- Note: `lint` and `build` ran in the earlier full pass before only test-file-only fixes (`tests/vmv-seeker-experience-redesign.test.tsx` and `tests/biodata-editor-and-file-uploads.test.tsx`); no production source files changed after `lint` and `build` passed.

---

## Part E — Remaining Work

- **Implemented & Locally Tested:** All 8 phases — multi-profile ownership and atomic `primaryProfileId`, responsive 2-section Seeker navbar, simplified 3-fixed-field profile editor with `300x300` square multi-file uploader and save success modal, reusable 4-row `SeekerProfileView`, 5-section Matches workspace with birth year/month filtering, per-unit `alliances` store and state machine, backend-projected shared events & author-private notes, match photo proxy, unit tests/integration tests, and documentation.
- **Not Executed / Pending Deployment:**
  - Live deployment of updated `firestore.rules` to Firebase/GCP.
  - Interactive browser visual QA across desktop, tablet, small-screen, and narrow mobile viewports (dropdowns, horizontal scrolling without visible scrollbars, lightbox modals, save modal redirect).
  - Live production smoke test against real Firestore and central GitHub storage.
- **Intentionally Deferred:** Direct participant-to-participant chat/messaging/real-time conversation persistence (architecturally separate from `AllianceActivityPanel`).
- **Environment Variables:** No new environment variables introduced.
- **Known Limitations:** `Contact` action is intentionally gated behind `ACCEPT_INTEREST` (`contactEnabled === true`). In `EditSeekerBiodataClient`, `primaryProfileId` reconciliation and `SquareFileUploader` previews rely on the live server API endpoints; SSR/unit tests cover authorization, state transitions, DTO privacy, and markup invariants without live browser DOM interaction.
