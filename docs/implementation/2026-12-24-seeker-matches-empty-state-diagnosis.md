# Implementation Record: VMV Seeker Matches Empty-State Diagnosis & Fix (`vmv1test`)

- **Date:** 2026-12-24
- **Status:** Implemented & Verified (`typecheck`, `lint`, `3/3` test suites / `12/12` tests, live `vmverse-prod` Firestore read-only audit). Live real user record `YVSIDEO1991Jan010747A` was intentionally **not** modified.

---

## Part A — Original Implementation Prompt

```text
Fix the VMV Seeker Matches integration. The 20 synthetic profiles are successfully inserted into live Firestore and visible in the UnitAdmin Dashboard (21 total profiles including the existing real profile), but the logged-in Seeker's Matches page displays:

"Create a profile to start matching."

The Matches page shows zero Open Profiles.

Investigate and fix the actual integration issue.

1. Trace the complete matching-context resolution flow from the authenticated Yet Vast Auth session to the Seeker's registered profiles.
2. Verify that the logged-in Seeker's existing profile is correctly associated with their `yvUserId`, `seekerId`, unit ID and primary-profile selection.
3. Inspect how the primary Bride/Groom profile is resolved.
4. Trace the Matches API and identify the exact Firestore collection, document path and filters used to retrieve eligible profiles.
5. Compare those queries with the actual seeded records at:

   `units/vmv1test_unit2026Dec22083139/seekers/{profileId}`

6. Identify why UnitAdmin can retrieve 21 profiles while the authenticated Seeker retrieves zero.
7. Check whether the matching service incorrectly expects candidate profiles to have authenticated owners, or whether it is querying a different collection or data plane.
8. Ensure the logged-in Seeker's own profiles are excluded from their matches, while eligible opposite-profile-type profiles are returned.
9. Apply the existing birth year/month filter and moderation eligibility rules correctly.
10. Ensure IGNORED and PRIVATE profiles remain excluded.
11. Do not fabricate Yet Vast Auth identities or modify existing real user ownership.
12. Do not weaken authorization or expose private profiles.
13. Do not modify `vmv_units`, Yet Vast Auth or existing Seeker registration architecture.

### Expected result

Using the existing authenticated Seeker account:

- The Matches page must recognize the correct primary Bride/Groom profile.
- Open Profiles must display eligible synthetic opposite-type profiles.
- The default birth-date filter must work.
- Received Interests, Sent Interest, Contacted and Saved must continue working.
- UnitAdmin must continue seeing all 21 authorized profiles.

Do not simply remove the empty-state condition or hardcode the count.

Fix the underlying identity resolution, matching-context and Firestore query integration.

Test against live `vmverse-prod` data and report the actual API responses and number of profiles returned.
```

---

## Part B — Initial Repository & Live Firestore Findings

### Live Firestore State (`vmverse-prod`, `(default)`, `unitId = vmv1test_unit2026Dec22083139`)
- **`vmv_seekers`:** 1 active registration:
  - `docId` / `seekerId`: `yvsideo_vmv1test_unit2026Dec22083139_2026Dec22152930`
  - `yvUserId`: `yvsideo`
  - `email`: `yvsideo@gmail.com`
  - `status`: `ACTIVE`
  - `primaryProfileId`: `null`
- **`units/vmv1test_unit2026Dec22083139/seekers`:** **23** active (`isDeleted: false`) documents total:
  - `20` synthetic seed profiles (`10 BRIDE / 10 GROOM`; `10 VERIFIED / 7 PENDING / 3 IGNORED`)
  - `YVSIDEO1991Jan010747A` (`GROOM`, `dateOfBirth: "1991-01-01"`, `ownerUserId: "yvsideo"`, `ownerEmail: "yvsideo@gmail.com"`, **`status: "IGNORED"`**)
    - Moderation history shows UnitAdmin `yvnowyv` transitioned `PENDING -> VERIFIED` at `2026-12-23T17:38:27.741Z` and then `VERIFIED -> IGNORED` at `2026-12-23T17:38:41.825Z`.
  - `SUPRAJA1991Jan010747A` (`BRIDE`, `dateOfBirth: "1991-01-01"`, `status: "VERIFIED"`, `ownerUserId: null`, `ownerEmail: "suprajareddy31249@gmail.com"`)
  - `1` `PRIVATE` profile (excluded from UnitAdmin and Matches).
  - UnitAdmin visible count (`!isDeleted && visibility !== "PRIVATE"`): **22**.

### Root Causes Found
1. **Why Matches returns `primaryProfile: null` and `0` Open Profiles:**
   - The integration in `allianceService.getOwnProfilesWithPrimary()` and `allianceService.listMatches()` is querying the **exact right collection** (`units/vmv1test_unit2026Dec22083139/seekers`) and does **not** require candidate profiles to have authenticated `ownerUserId` values.
   - `yvsideo`'s **only** candidate profile (`YVSIDEO1991Jan010747A`) currently has **`status: "IGNORED"`**.
   - `isEligiblePrimaryProfile()` (`lib/seeker/primary-profile.ts`) correctly excludes `IGNORED` profiles (`profile.status !== "IGNORED"`).
   - Therefore `resolveEffectivePrimaryProfileId()` returns `{ primaryProfileId: null, needsPersistenceSync: false }` while `allOwnProfilesCount` is `1`.
   - `allianceService.listMatches()` correctly returns `{ primaryProfile: null, allOwnProfilesCount: 1, items: [], counts: { open: 0, received: 0, contacted: 0, sent: 0, saved: 0 } }`.
2. **UI Defect Found (`components/seeker/MatchesClient.tsx`):**
   - `MatchesClient` checked `ownProfilesCount === 0 || !primaryProfile` and always displayed `"Create a profile to start matching"` even when `ownProfilesCount > 0`. It also ignored its existing `myProfileHref` prop.
3. **Birth-Date Cutoff Interaction (Working as Specified):**
   - Per `docs/product/SEEKER_EXPERIENCE_REQUIREMENTS.md` line 33, default cutoff is:
     - Primary `GROOM` → strictly `before` (`<` primary birth year/month)
     - Primary `BRIDE` → strictly `after` (`>` primary birth year/month)
   - `YVSIDEO1991Jan010747A` is a `GROOM` born `1991-01-01`, so the default cutoff is `Born before 1991-Jan`.
   - All 9 non-`IGNORED` synthetic Brides were born `1996-05` to `2002-02`, and `SUPRAJA1991Jan010747A` was born `1991-01` (same month, excluded by strict `<`).
   - Result once `YVSIDEO1991Jan010747A` is reactivated:
     - Under default cutoff (`Born before 1991-Jan`): **0** Brides match.
     - Under `Born after 1991-Jan`: **9** synthetic Brides match.
     - Under `All birth years/months` (`mode: "all"`): **10** Brides match (9 synthetic + `SUPRAJA1991Jan010747A`).

---

## Part C — Implementation Report

### Files Modified
1. `components/seeker/MatchesClient.tsx`
   - Destructured existing `myProfileHref` prop.
   - Split the misleading empty state into:
     - `ownProfilesCount === 0`: `"Create a profile to start matching"` with **Add Profile** link.
     - `ownProfilesCount > 0 && !primaryProfile`: `"No active primary profile"` accurately stating the user has registered profile(s) that are currently ineligible (e.g., deactivated/ignored), with **Go to My Profile** (`myProfileHref`) and **Add Profile** (`addProfileHref`) links.

### Files NOT Modified (Preserved by Design)
- `services/alliance.service.ts` — Query path, owner exclusion, moderation filter, and private-profile isolation are already correct.
- `lib/seeker/match-filters.ts` — Documented default cutoff rule (`GROOM` → `<`, `BRIDE` → `>`) preserved.
- `lib/seeker/primary-profile.ts` — `IGNORED` exclusion preserved.
- `vmv_units`, `vmv_seekers`, Firestore rules, Yet Vast Auth, and real profile `YVSIDEO1991Jan010747A` — untouched.

---

## Part D — Verification

1. **Live Firestore Read-Only Query Verification (`vmverse-prod`):**
   - `totalActiveDocsInUnit`: `23`
   - `unitAdminVisibleCount`: `22`
   - `yvsideoOwnedCount`: `1` (`YVSIDEO1991Jan010747A`, `status: "IGNORED"`, `GROOM`, `1991-01-01`)
   - `yvsideoEligiblePrimaryCount`: `0`
   - `totalNonIgnoredOppositeBrides`: `10` (9 synthetic + `SUPRAJA1991Jan010747A`)
   - `bridesMatchingDefaultBefore1991Jan`: `0`
   - `bridesMatchingAfter1991Jan`: `9`
2. **TypeScript:** `npm.cmd run typecheck` (`tsc --noEmit`) → **PASS** (exit `0`).
3. **ESLint:** `npm.cmd run lint` (`next lint`) → **PASS** (exit `0`; only pre-existing `<img>` warnings).
4. **Vitest:** `npx.cmd vitest run tests/vmv-seeker-experience-redesign.test.tsx tests/vmv-matches-private-profiles-unitadmin.test.tsx tests/vmv1test-seed-script.test.ts` → **PASS** (`3 passed (3)`, `12 passed (12)`).

---

## Part E — Remaining Work / User Action Required

- **Reactivate `YVSIDEO1991Jan010747A`** (currently `IGNORED` due to UnitAdmin moderation action on `2026-12-23T17:38:41.825Z`) from UnitAdmin Dashboard or My Profile so it becomes eligible as Primary again.
- **Adjust the birth year/month filter** on the Matches page from the default `Born before 1991-Jan` to `Born after 1991-Jan` (9 synthetic Brides) or `All birth years/months` (10 Brides: 9 synthetic + `SUPRAJA1991Jan010747A`).
- Deploy the updated `components/seeker/MatchesClient.tsx` so users with only deactivated/ignored profiles see the accurate `"No active primary profile"` guidance instead of `"Create a profile to start matching"`.
