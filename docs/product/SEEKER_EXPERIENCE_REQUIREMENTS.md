# VMV Seeker Experience — Product Requirements & API Contracts

**Last Updated:** 2026-12-30 (Profile cards, empty sections, members' home and settings)  
**Scope:** Profiles, Matching, Birth Year/Month Filtering, Alliances, Events, Private Profiles, Single/Bulk Ingestion & UnitAdmin Unified Dashboard

## 1. Account vs. Candidate Identity
- Authenticated VMV account identity: verified Yet Vast Auth `yvUserId` (registered per unit in `vmv_seekers`).
- Candidate profiles: immutable `seekerUniqueId` (`profileId`) stored in `units/{unitId}/seekers` (root `seekers` for legacy `vastalliance`).
- One account can own multiple candidate profiles of any profile type (`BRIDE` or `GROOM`).
- Exactly one eligible active profile is designated `primaryProfileId` on `vmv_seekers`. Primary determines the default matching context and default birth year/month cutoff.

## 2. Navigation & Routes
- **Seeker Navbar:**
  - Primary permanent desktop links (side by side with icons): `Matches` (`?tab=open`), `Contacted` (`?tab=contacted`), `Saved` (`?tab=saved`), `Hidden Profiles` dropdown (`?tab=hidden`).
  - Account dropdown (right side): `My Profile` (`/[unitSlug]/profile`, `/profile`), `Add Profile` (`/[unitSlug]/addprofile`, `/addprofile`), `Account Settings` (`/[unitSlug]/settings`, `/settings`).
  - Standalone `My Profile` top-level link is removed; responsive spacing/icon adjustments apply on tablet/mobile.
- **Page Headers Removed:**
  - Matches page removes the top intro card (heading, description, current profile badge).
  - My Profile page removes the top intro card (heading, description, Open Matches & Add Profile buttons).
- **Profile cards (since 2026-12-30):** photo with badges, name, birth month and age, profile type, up to four key facts, one main action, then `Save`, `Hide` and `Share`. All details are in the Profile View modal only. My Profile uses the same card with `Edit Bio-Data` and `Set as Primary`.
- **Empty sections:** each says what belongs there; after a filter or a search there is a `Show All` button.
- **Matches Page Tabs (strictly 3):**
  1. `Open Profiles` (`open`): Compact card with clickable name → shared Profile View modal; linked actions: `Send Interest`, `Save`/`Unsave`, `Hide`; unlinked actions: `Contact` (or `No contact info available`), `Save`/`Unsave`, `Hide`.
  2. `Received Interests` (`received`): Compact card with clickable name → shared Profile View modal; actions: `Accept Interest`, `Contact` (after accept), `Save`/`Unsave`, `Hide`.
  3. `Sent Interest` (`sent`): Compact card with clickable name → shared Profile View modal; actions: `Cancel Interest`, `Save`/`Unsave`, `Contact` (enabled after accept).
- **Navbar Standalone Sections:**
  - `Contacted` (`contacted`): Navigated via navbar `Contacted`; clickable name → shared Profile View modal; non-clickable `Contacted` status badge, `Save`/`Unsave`, `Hide`.
  - `Saved Profiles` (`saved`): Navigated via navbar `Saved`; includes `+ Add Private Profile`; displays saved linked/unlinked profiles and author's private profiles (`PRIVATE_PROFILE_BY_USER`).
  - `Hidden Profiles` (`hidden`): Navigated via navbar `Hidden Profiles` dropdown; clickable name → shared Profile View modal; `Unhide`, and `Contact`/`Contacted` when appropriate. Never filtered by birth date so hidden items stay discoverable.
- **Filter Dropdown:**
  - Anchored to a compact `Filter` button on the left of the listing toolbar (stays open while editing).
  - Apply validates, filters across matching sections, closes dropdown, and shows the button in the main colour.
  - Reset restores the dynamic primary-profile default cutoff, clears the active state, and closes the dropdown.

## 3. Birth Year/Month Filtering Boundary Contract
- Comparisons use `year * 12 + (month - 1)` ignoring day and time (no UTC conversion).
- **Default Cutoff:** Bride → strictly `before` (`<` Bride's birth year/month); Groom → strictly `after` (`>` Groom's birth year/month).
- **Custom Range:** Inclusive on both ends (`start <= candidate <= end`). Start > End rejected with validation error.
- Switching primary profile recalculates the dynamic default filter and clears any stale custom filter from the previous primary profile.

## 4. API Contracts (all mirrored under `/api/units/[unitSlug]/...` and `/api/...`)
| Method & Path | Purpose | Auth & Privacy |
|---|---|---|
| `GET /seeker/profiles` | List owned profiles with `isPrimary`, `primaryProfileId`, `defaultFilter` | Active Seeker context |
| `PATCH /seeker/primary-profile` | Atomically set `primaryProfileId` | Active Seeker + CSRF + ownership + rejects spoofed identity fields |
| `PUT /seekers/[seekerUniqueId]` | Save structured biodata, `profileType`, `dateOfBirth`, `timeOfBirth` | Owner or UnitAdmin |
| `PATCH /seekers/[seekerUniqueId]` | Deactivate (`IGNORED`) / reactivate profile & reconcile primary | Owner or UnitAdmin + CSRF (`VERIFIED` UnitAdmin-only) |
| `DELETE /seekers/[seekerUniqueId]` | Soft-delete profile & reconcile primary safely | Owner or UnitAdmin + CSRF |
| `GET /matches?tab=&filterMode=&cutoffDir=&cutoff=&start=&end=` | Filtered list for one of 6 sections (`open`, `received`, `sent`, `contacted`, `saved`, `hidden`) + counts + `hasLinkedAccount` + `hasAvailableContactInfo` | Active Seeker; excludes own & other users' hidden; omits unaccepted contactDetails & other party's private state |
| `GET /matches/photos/[candidateProfileId]/[fileId]` | Stream validated image photo only | Active Seeker; rejects PDFs (`403`) & ineligible profiles |
| `POST /alliances/action` | Typed state-machine mutation (`SEND_INTEREST`, `ACCEPT_INTEREST`, `CANCEL_INTEREST`, `SAVE`, `UNSAVE`, `HIDE`, `UNHIDE`, `CONTACT`) | Active Seeker + CSRF + ownership + transition validation + rejects spoofed IDs |
| `GET /alliances/[allianceId]/events` | Read `SHARED` system events only | Participant only (`403` non-participant, `404` private-only/cross-unit) |
| `GET /alliances/[allianceId]/comments` | Read caller's own `PRIVATE` entries/comments only | Participant only; filtered strictly by `authorId === ctx.userId` |
| `POST /alliances/[allianceId]/comments` | Append author-private note | Participant + CSRF + rejects spoofed `authorId` |
| `PATCH /alliances/[allianceId]/comments/[entryId]` | Edit author's own `PRIVATE_COMMENT` entry | Author only (`403` otherwise) + CSRF + rejects spoofed identity |
| `DELETE /alliances/[allianceId]/comments/[entryId]` | Delete author's own `PRIVATE_COMMENT` entry | Author only (`403` otherwise) + CSRF |
| `GET /admin/unified-profiles` | Deduplicated non-private `seekers` + legacy `profiles` table + 4 counts | UnitAdmin/VMVAdmin only; strictly excludes `PRIVATE_PROFILE_BY_USER` |
| `PATCH /admin/unified-profiles/[profileId]/status` | Transition moderation status (`PENDING`/`VERIFIED`/`IGNORED`) & return updated counts | UnitAdmin/VMVAdmin only; rejects private profiles with `404` |

## 5. Add Profile Entry Point, Single/Bulk Ingestion & `DRAFT` Lifecycle (2026-12-25)
- Clicking **Add Profile** opens a popup modal with two primary choices: **Add Single Profile** (`Paste Text`, `Add by Image/PDF/Docs`, `Add Manually`) and **Add Multiple Profiles** (bulk import). Direct route `/addprofile` (and `/[unitSlug]/addprofile`) renders the same hub inline (`?method=manual` opens the existing manual form; `?method=bulk` opens the bulk import panel).
- **Temporary IDs:** Imported profiles missing candidate name and/or date of birth are still persisted with a server-generated temporary ID (`<bride|groom>_YYYYMMMDDHHmmssP` for single-profile imports; `biodata_YYYYMMMDDHHmmssP` for bulk imports), protected against same-second collisions inside `createSeekerAtomic`. The temporary ID is never written as `fullName`.
- **Supported Upload Formats:** Single-file upload supports `.jpg`, `.jpeg`, `.png`, `.webp`, `.pdf` (digital + browser OCR fallback for scanned PDFs), and `.docx` (legacy binary `.doc` rejected cleanly with conversion guidance). Bulk import additionally supports `.xlsx` workbooks (skipping empty/header-only rows and preserving unmapped columns) and multi-profile `.pdf`/`.docx` splitting. Legacy binary `.xls` is rejected cleanly with conversion guidance.
- **`DRAFT` Status & Transitions:** Non-private imported profiles persist with `status = "DRAFT"`, strictly quarantined from public feeds, Matches, My Profile primary selection, and UnitAdmin moderation counts. Saving a reviewed `DRAFT` in `editBioData` updates the existing `seekerUniqueId` in place (no duplicate), requires explicit Bride/Groom selection and valid name/DOB/TOB, and transitions status to `NOT_VERIFIED` (or retains `PRIVATE` for private records). Verification cannot bypass review (`400 DRAFT_REVIEW_REQUIRED`).
- **New Mirrored API Endpoints (under `/api/...` and `/api/units/[unitSlug]/...`):**
  - `POST /profiles/paste` — Extract pasted biodata text and create a `DRAFT` (or `PRIVATE`) profile.
  - `POST /profiles/single-file` — Validate, privately store, extract one file, and create a `DRAFT` (or `PRIVATE`) profile.
  - `GET /profiles/bulk-import` — List persisted `DRAFT` profiles accessible to the caller within the unit.
  - `POST /profiles/bulk-import` — Sequentially process a multi-file batch with mandatory partial success.
  - `POST /profiles/bulk-import/item` — Sequentially process one file from the UI queue with live progress and retry idempotency.
- **Screens (since 2026-12-30):** every way to add a profile shows its steps and a way back. The edit page has one card per section and a bar with `Preview` and `Save Bio-Data` that stays in view. The Profile View modal opens with all details unfolded. See `docs/implementation/2026-12-30-ui-revamp.md`, stage 4.

## 6. Non-Goals (Deferred)
- Direct participant-to-participant chat, real-time messaging, and conversation persistence are intentionally deferred and excluded from `AllianceActivityPanel`.
- Legacy binary `.doc` / `.xls` OLE2 conversion is not bundled; users are advised to save as `.docx`, `.xlsx`, or `.pdf`.
