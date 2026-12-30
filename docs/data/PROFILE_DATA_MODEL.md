# VastAlliance — Profile Data Model & ID Generation

**Standard ID:** YVA-DATA-001  
**Product:** VastAlliance (`vastally`)  
**Storage Engine:** Google Cloud Firestore (Primary)  
**Effective Date:** 2026-11-16  

---

> Sections 1 to 3 describe the profiles of the first version (`profiles`), which the unit dashboard
> still lists. New profiles are candidates (`seekers`), described from section 4 on.

## 1. Bio-Data Profile Model

The VastAlliance profile is designed to store personal bio-data for matchmaking. Only **Name** is mandatory. All other fields are stored as flexible, user-defined text key-value details.

### Profile Document Schema (`profiles/{profileId}`)

```typescript
export interface ProfileDetailItem {
  id: string;      // Unique row identifier (UUID or nanoid)
  label: string;   // Label (e.g. "Occupation", "Date of Birth", or custom label)
  value: string;   // Text-only string value
}

export type ProfileStatus = "PENDING" | "VERIFIED" | "IGNORED";
export type CreationSource = "MATCH_SEEKER" | "ADMIN";

export interface ModerationAuditEntry {
  action: "VERIFY" | "IGNORE" | "STATUS_CHANGE";
  actorId: string;           // yvUserId of admin
  actorDisplayName?: string;
  timestamp: string;         // ISO 8601 UTC
  fromStatus: ProfileStatus;
  toStatus: ProfileStatus;
  reason?: string;
}

export interface ProfileRecord {
  profileId: string;         // Format: FIRST5YYYYmmmDDHHmmxxx
  name: string;              // Mandatory primary display name
  details: ProfileDetailItem[]; // Flexible text properties
  createdBy: string;         // Display name of creator
  createdByUserId: string;   // Canonical Yet Vast User ID (yvUserId)
  creationSource: CreationSource; // "MATCH_SEEKER" | "ADMIN"
  createdAt: string;         // ISO 8601 UTC
  updatedAt: string;         // ISO 8601 UTC
  status: ProfileStatus;     // "PENDING" | "VERIFIED" | "IGNORED"
  tags: string[];            // e.g. ["Verified by Admin"], ["Added by Admin"]
  moderationHistory: ModerationAuditEntry[];
  isDeleted: boolean;        // Soft delete flag
  deletedAt?: string;
  deletedBy?: string;
}
```

---

## 2. Profile ID Generation Standard

Every profile receives a unique, immutable `profileId` generated strictly on the server upon initial creation.

### 2.1 Format: `FIRST5YYYYmmmDDHHmmxxx`
Example: `YAGN2026nov162217abc`

1. **`FIRST5` (Name Prefix):**
   - The profile name is normalized: alphanumeric characters only (`/[^a-zA-Z0-9]/g`), transformed to uppercase.
   - The first 5 characters are taken. If fewer than 5 characters exist, all available characters are used.
   - Example: "Yagnik Patel" -> "YAGNI", "Ali" -> "ALI".
2. **`YYYYmmmDDHHmm` (Timestamp):**
   - Deterministic UTC timestamp at creation time.
   - `YYYY`: 4-digit year (e.g. `2026`)
   - `mmm`: 3-letter lowercase month abbreviation (e.g. `jan`, `feb`, `mar`, `apr`, `may`, `jun`, `jul`, `aug`, `sep`, `oct`, `nov`, `dec`)
   - `DD`: 2-digit day of month (`01`-`31`)
   - `HH`: 2-digit UTC hour (`00`-`23`)
   - `mm`: 2-digit UTC minute (`00`-`59`)
3. **`xxx` (Random Suffix):**
   - 3 cryptographically secure random lowercase characters from `a-z` (`crypto.randomInt(0, 26)`).
4. **Collision Handling & Atomic Uniqueness:**
   - The server performs an atomic transaction or document existence check on the database.
   - If `profileId` exists, another 3-character random suffix is generated, retrying up to 10 times.
   - If max retries are exceeded, a clear generation error is returned.

---

## 3. Ownership & Multi-Tenancy Rules

1. **Match Seeker Constraint:**
   - A Match Seeker can own **at most one active (`!isDeleted`) profile**.
   - Enforced server-side using a transaction on the `user_profiles/{yvUserId}` mapping collection or querying active profiles by `createdByUserId`.
2. **Admin Privileges:**
   - An Admin can create unlimited profiles.
   - Admin-created profiles automatically carry `creationSource: "ADMIN"` and the tag `"Added by Admin"`.
   - Admin-created profiles start with status `"PENDING"`.

---

## 4. VMV Multi-Unit Seeker Registration vs. Candidate Biodata Model (Added 2026-12-22)

Three distinct identifiers are preserved and never conflated:
1. **`yvUserId`**: Canonical Yet Vast Auth identity.
2. **`seekerId` (`vmv_seekers`)**: Unit-scoped Seeker account registration (`<normalizedYvUserId>_<unitId>_<YYYYmmmDDHHmmss>` when active/linked, or `pending_<emailHash12>_<unitId>_<YYYYmmmDDHHmmss>` while `PENDING_IDENTITY`).
3. **`seekerUniqueId` (`seekers`)**: Candidate biodata profile ID, persisted in `units/{unitId}/seekers` (or root `seekers` for legacy `vastalliance`). New IDs are random (`VM` and 12 characters), so they say nothing about the person. Older IDs that contain a name and birth time keep working.

### Candidate Record Unit Ownership & Idempotency Fields (`types/seeker.ts`)
- `unitId?: string`: Authoritative VMV unit ID assigned server-side on creation and verified on retrieval/edit (`404` on mismatch).
- `unitSlug?: string`: Unit slug snapshot recorded server-side on creation.
- `idempotencyKey?: string`: Optional client-generated retry key (`[a-zA-Z0-9_-]{8,128}`) preventing duplicate Candidate creation on retry after network/503 failures.
- `ownerUserId` / `ownerEmail`: Candidate record owner (authenticated Seeker for self-submissions; `null` + assigned email for UnitAdmin-created profiles until linked).
- `createdByUserId`: Always the verified `yvUserId` of the creator (UnitAdmin or Seeker). Creating a Candidate profile as UnitAdmin never creates a `vmv_seekers` registration for the UnitAdmin.

---

## 5. Multi-Profile Account Ownership & Primary-Profile Model (Added 2026-12-23)

- **Account vs. Candidate separation:** One authenticated Yet Vast Auth account (`yvUserId`) may own multiple candidate profiles (`seekers` / `units/{unitId}/seekers`), including both `BRIDE` and `GROOM` profile types. Candidate gender/profile type is never derived from the account holder.
- **Authoritative Primary Pointer:** Stored strictly on the single `vmv_seekers/{seekerId}` registration document as `primaryProfileId: string | null` and `primaryProfileUpdatedAt: string | null`.
  - Storing one pointer on the single registration document structurally prevents concurrent updates from producing multiple primary profiles.
  - Optimistic CAS (`onlyIfCurrentMatches`) protects auto-designation and deletion/deactivation replacement against overwriting a concurrent explicit selection.
  - When the primary profile is soft-deleted (`isDeleted: true`) or deactivated (`status: "IGNORED"`), it is replaced deterministically with the earliest created eligible active owned profile (tie-broken by `seekerUniqueId`), or `null` if none remain.
  - Changing `primaryProfileId` never mutates any Alliance record or its `senderProfileId` / `receiverProfileId`.

---

## 6. Alliance Data Model & Privacy Model (Added 2026-12-23)

- **Collection location:** Per-unit data plane — `units/{unitId}/alliances/{allianceId}` for registered units, root `alliances/{allianceId}` for legacy `vastalliance`. **Never** stored inside `vmv_units`.
- **Deterministic Pair ID:** `allianceId = "al_" + sha256(unitId + "\0" + min(p1, p2) + "\0" + max(p1, p2)).slice(0, 32)`. Concurrent A→B and B→A requests collide on the exact same document ID and serialize transactionally without creating duplicate pair records.
- **Identity fields:**
  - `senderId`, `receiverId`: Authenticated Yet Vast Auth `yvUserId` account owners.
  - `senderProfileId`, `receiverProfileId`: Immutable candidate profile IDs (`seekerUniqueId`).
  - `orientationInitialized`: Locks the initiating sender/receiver orientation permanently once interest is first sent. Prior private Save/Hide state moves cleanly with its owning participant when an uninitialized private-only record is promoted by the opposite party initiating interest.
- **Independent per-participant state:** `senderState` and `receiverState` independently store `{ userId, profileId, saved, savedAt, hidden, hiddenAt }`.
- **Visibility enforcement:**
  - `sharedEvents`: Backend-generated system events (`INTEREST_SENT`, `INTEREST_ACCEPTED`, `INTEREST_CANCELLED`, `CONTACT_INITIATED`, `CONTACTED`) with `visibility: "SHARED"`.
  - `privateEntries`: Author-private entries (`PROFILE_SAVED`, `PROFILE_UNSAVED`, `PROFILE_HIDDEN`, `PROFILE_UNHIDDEN`, `PRIVATE_COMMENT`) with `visibility: "PRIVATE"`. Filtered strictly server-side by `authorId === ctx.userId` before any DTO projection or API response.
  - A private-only record (`orientationInitialized === false`) returns `null` to the opposite participant so they cannot infer that their profile was privately saved or hidden.
- **Birth Year/Month Filtering:** Parses strictly calendar `YYYY-MM` (ignoring day/time and UTC). Groom default cutoff: exclusive `<` primary's birth year-month; Bride default cutoff: exclusive `>` primary's birth year-month; custom range: inclusive on both ends (`start <= candidate <= end`).

### Private User-Owned Profiles (`PRIVATE_PROFILE_BY_USER`, Added 2026-12-23)
- Stored in the existing `seekers` collection with `creationSource: "PRIVATE_PROFILE_BY_USER"`, `visibility: "PRIVATE"`, `ownerUserId: <verified yvUserId>`, reusing the existing ID generator and biodata editor/upload storage pipeline.
- Duplicate checks (same name and same date of birth) never compare private profiles with others, so they neither collide with nor reveal other candidates.
- Excluded from `My Profile`, `primaryProfileId` eligibility, public matching lists, other users' views, and UnitAdmin/VMVAdmin queries.
- Paired with a single `alliances` record carrying `recordKind: "PRIVATE_PROFILE"`, `senderId: authorYvUserId`, `senderProfileId: profileId`, `receiverId: ""`, `receiverProfileId: ""`, `participantUserIds: [authorYvUserId]`, `participantProfileIds: [profileId]`, and `sharedEvents: []` — no fake receiver account or relationship is created.
- Author-private comments live in that record's `privateEntries` with full create/read/edit/delete support strictly scoped to `authorId === ctx.userId` and preserved across profile edits.
- **No new composite Firestore indexes required** for private profiles or unified UnitAdmin listing.
