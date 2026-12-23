# VMV Seeker Experience — Product Requirements & API Contracts

**Last Updated:** 2026-12-23 (Updated with Turn 2: Navbar, Matches UI, Private Profiles & UnitAdmin Redesign)  
**Scope:** Profiles, Matching, Birth Year/Month Filtering, Alliances, Events, Private Profiles & UnitAdmin Unified Dashboard

## 1. Account vs. Candidate Identity
- Authenticated VMV account identity: verified Yet Vast Auth `yvUserId` (registered per unit in `vmv_seekers`).
- Candidate profiles: immutable `seekerUniqueId` (`profileId`) stored in `units/{unitId}/seekers` (root `seekers` for legacy `vastalliance`).
- One account can own multiple candidate profiles of any profile type (`BRIDE` or `GROOM`).
- Exactly one eligible active profile is designated `primaryProfileId` on `vmv_seekers`. Primary determines the default matching context and default birth year/month cutoff.

## 2. Navigation & Routes
- **Seeker Navbar:**
  - Primary permanent desktop links (side by side with icons): `Matches` (`?tab=open`), `Contacted` (`?tab=contacted`), `Saved` (`?tab=saved`).
  - Account dropdown (right side): `My Profile` (`/[unitSlug]/profile`, `/profile`), `Add Profile` (`/[unitSlug]/addprofile`, `/addprofile`), `Account Settings` (`/[unitSlug]/settings`, `/settings`).
  - Standalone `My Profile` top-level link is removed; responsive spacing/icon adjustments apply on tablet/mobile.
- **Page Headers Removed:**
  - Matches page removes the top intro card (heading, description, current profile badge).
  - My Profile page removes the top intro card (heading, description, Open Matches & Add Profile buttons).
- **Matches Section Order & Behavior:**
  1. `Open Profiles` (`open`): Full 4-row `SeekerProfileView`; actions: `Send Interest`, `Save`/`Unsave`, `Hide`.
  2. `Received Interests` (`received`): Full 4-row `SeekerProfileView`; actions: `Accept Interest`, `Save`/`Unsave`, `Hide`.
  3. `Sent Interest` (`sent`): Initially Row 1 only; click expands full view + `AllianceActivityPanel`; actions: `Cancel Interest`, `Save`/`Unsave`, `Contact` (enabled after accept).
  4. `Contacted` (`contacted`): Initially Row 1 only; click expands full view + `AllianceActivityPanel`; actions: non-clickable `Contacted` status badge, `Unsave`, `Hide`.
  5. `Saved Profiles` (`saved`): Initially Row 1 only; includes `+ Add Private Profile` button; displays saved matches AND the author's own private profiles (`PRIVATE_PROFILE_BY_USER`). Public saved actions: `Send Interest`, `Unsave`, `Hide`. Private profile actions: `Edit Bio-Data`, `Delete`, and author-private comments CRUD.
- **Filter Dropdown:**
  - Anchored to a compact `Filter` button on the left of the listing toolbar (stays open while editing).
  - Apply validates, filters across all five sections, closes dropdown, and activates a green button state.
  - Reset restores the primary-profile default cutoff, clears the active green state, and closes the dropdown.

## 3. Birth Year/Month Filtering Boundary Contract
- Comparisons use `year * 12 + (month - 1)` ignoring day and time (no UTC conversion).
- **Default Cutoff:** Groom → strictly `before` (`<`); Bride → strictly `after` (`>`).
- **Custom Range:** Inclusive on both ends (`start <= candidate <= end`). Start > End rejected with validation error.
- Changing primary updates `defaultFilter` without unexpectedly clobbering an active manual custom filter.

## 4. API Contracts (all mirrored under `/api/units/[unitSlug]/...` and `/api/...`)
| Method & Path | Purpose | Auth & Privacy |
|---|---|---|
| `GET /seeker/profiles` | List owned profiles with `isPrimary`, `primaryProfileId`, `defaultFilter` | Active Seeker context |
| `PATCH /seeker/primary-profile` | Atomically set `primaryProfileId` | Active Seeker + CSRF + ownership + rejects spoofed identity fields |
| `PUT /seekers/[seekerUniqueId]` | Save structured biodata, `profileType`, `dateOfBirth`, `timeOfBirth` | Owner or UnitAdmin |
| `PATCH /seekers/[seekerUniqueId]` | Deactivate (`IGNORED`) / reactivate profile & reconcile primary | Owner or UnitAdmin + CSRF (`VERIFIED` UnitAdmin-only) |
| `DELETE /seekers/[seekerUniqueId]` | Soft-delete profile & reconcile primary safely | Owner or UnitAdmin + CSRF |
| `GET /matches?tab=&filterMode=&cutoffDir=&cutoff=&start=&end=` | Filtered list for one of 5 tabs + counts | Active Seeker; excludes own & hidden; omits unaccepted contactDetails & other party's private state |
| `GET /matches/photos/[candidateProfileId]/[fileId]` | Stream validated image photo only | Active Seeker; rejects PDFs (`403`) & ineligible profiles |
| `POST /alliances/action` | Typed state-machine mutation (`SEND_INTEREST`, `ACCEPT_INTEREST`, `CANCEL_INTEREST`, `SAVE`, `UNSAVE`, `HIDE`, `UNHIDE`, `CONTACT`) | Active Seeker + CSRF + ownership + transition validation + rejects spoofed IDs |
| `GET /alliances/[allianceId]/events` | Read `SHARED` system events only | Participant only (`403` non-participant, `404` private-only/cross-unit) |
| `GET /alliances/[allianceId]/comments` | Read caller's own `PRIVATE` entries/comments only | Participant only; filtered strictly by `authorId === ctx.userId` |
| `POST /alliances/[allianceId]/comments` | Append author-private note | Participant + CSRF + rejects spoofed `authorId` |
| `PATCH /alliances/[allianceId]/comments/[entryId]` | Edit author's own `PRIVATE_COMMENT` entry | Author only (`403` otherwise) + CSRF + rejects spoofed identity |
| `DELETE /alliances/[allianceId]/comments/[entryId]` | Delete author's own `PRIVATE_COMMENT` entry | Author only (`403` otherwise) + CSRF |
| `GET /admin/unified-profiles` | Deduplicated non-private `seekers` + legacy `profiles` table + 4 counts | UnitAdmin/VMVAdmin only; strictly excludes `PRIVATE_PROFILE_BY_USER` |
| `PATCH /admin/unified-profiles/[profileId]/status` | Transition moderation status (`PENDING`/`VERIFIED`/`IGNORED`) & return updated counts | UnitAdmin/VMVAdmin only; rejects private profiles with `404` |

## 5. Non-Goals (Deferred)
- Direct participant-to-participant chat, real-time messaging, and conversation persistence are intentionally deferred and excluded from `AllianceActivityPanel`.
