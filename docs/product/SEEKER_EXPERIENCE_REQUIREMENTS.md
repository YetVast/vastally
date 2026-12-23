# VMV Seeker Experience — Product Requirements & API Contracts

**Last Updated:** 2026-12-23  
**Scope:** Profiles, Matching, Birth Year/Month Filtering, Alliances, Events & Private Comments

## 1. Account vs. Candidate Identity
- Authenticated VMV account identity: verified Yet Vast Auth `yvUserId` (registered per unit in `vmv_seekers`).
- Candidate profiles: immutable `seekerUniqueId` (`profileId`) stored in `units/{unitId}/seekers` (root `seekers` for legacy `vastalliance`).
- One account can own multiple candidate profiles of any profile type (`BRIDE` or `GROOM`).
- Exactly one eligible active profile is designated `primaryProfileId` on `vmv_seekers`. Primary determines the default matching context and default birth year/month cutoff.

## 2. Navigation & Routes
- **Seeker Navbar** (two sections only):
  - `My Profile` (`/[unitSlug]/profile`, `/profile`) with dropdown: `Add Profile`, `Account Settings`.
  - `Matches` (`/[unitSlug]/matches`, `/matches`) with dropdown: `Open Matches`, `Received Interest`, `Contacted`, `Sent Interest`, `Saved Matches`.
- **Matches Section Behavior:**
  - `Open Matches`: Full 4-row `SeekerProfileView`; actions: `Send Interest`, `Save`/`Unsave`, `Hide`.
  - `Received Interest`: Full 4-row `SeekerProfileView`; actions: `Accept Interest`, `Save`/`Unsave`, `Hide`.
  - `Sent Interest`: Initially Row 1 only; click expands full view + `AllianceActivityPanel`; actions: `Cancel Interest`, `Save`/`Unsave`, `Contact` (enabled after accept).
  - `Saved Matches`: Initially Row 1 only; click expands full view + `AllianceActivityPanel`; actions: `Send Interest`, `Unsave`, `Hide`.
  - `Contacted`: Initially Row 1 only; click expands full view + `AllianceActivityPanel`; actions: non-clickable `Contacted` status badge, `Unsave`, `Hide`.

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

## 5. Non-Goals (Deferred)
- Direct participant-to-participant chat, real-time messaging, and conversation persistence are intentionally deferred and excluded from `AllianceActivityPanel`.
