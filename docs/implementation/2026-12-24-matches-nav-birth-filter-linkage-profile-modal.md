# Implementation Record: VMV Matches Navigation, Dynamic Birth Filter, Account Linkage & Profile View Redesign

- **Date:** 2026-12-24
- **Status:** Implemented & Verified (`typecheck`, `lint`, `30/30` test suites / `192/192` tests, production `next build`, and read-only live `vmverse-prod` audit).

---

## Part A — Original Implementation Prompt

```text
# VMV — MATCHES NAVIGATION, DYNAMIC BIRTH FILTER, ACCOUNT LINKAGE AND PROFILE VIEW REDESIGN

Implement the following changes to the VMV Seeker experience. Use the supplied screenshot as the current UI reference.

Inspect the existing MatchesClient, navbar, Alliance service, Seeker registration, profile ownership, interest, contact, saved and hidden-profile implementations before making changes.

Preserve existing functionality wherever possible. Extend existing services rather than creating duplicate implementations.

## 1. Remove Contacted and Saved from Matches page tabs

Currently, the Matches page displays:

- Open Profiles
- Received Interests
- Sent Interest
- Contacted
- Saved Profiles

Change the Matches page tabs to show only:

1. Open Profiles
2. Received Interests
3. Sent Interest

Remove Contacted and Saved Profiles from the Matches page tab row completely.

Contacted and Saved must be accessed directly through their permanent navbar options.

## 2. Navbar restructuring

The Seeker navbar should display:

- Matches (heart icon)
- Contacted (phone/contact icon)
- Saved (bookmark icon)
- Hidden Profiles dropdown (placed immediately to the right of Saved)

The Hidden Profiles option must be a dropdown button.

When clicked, display:

- Hidden Profiles

Clicking Hidden Profiles must navigate to a dedicated Hidden Profiles page/tab.

Do not put Contacted or Saved inside this dropdown.

Maintain the existing account dropdown on the right side of the navbar.

Ensure the navbar remains responsive and does not become cluttered on mobile.

## 3. Hidden Profiles functionality

Implement a dedicated Hidden Profiles section.

When a Seeker clicks Hide on an Open Profile:

1. Hide the profile from their Open Profiles list.
2. Persist the hidden relationship for the authenticated Seeker.
3. Make the profile appear in their Hidden Profiles section.

The Hidden Profiles page must behave similarly to Contacted and Saved:

- Display a clean list of hidden profiles.
- Show profile name and birth month/year.
- Display available photos.
- Allow opening the profile details.
- Provide an Unhide action.

When Unhide is clicked:

- Remove the hidden relationship.
- Restore the profile to Open Profiles if it still satisfies matching eligibility.
- Do not create a new candidate profile.
- Do not alter the other user's profile status.

Hidden profiles must remain hidden only for the user who hid them.

Other Seekers and UnitAdmins must not see another user's private hide actions.

## 4. Dynamic default birth year/month filter

Remove the current generic default birth-date filter.

Instead, derive the default filter dynamically from the authenticated Seeker's active primary profile type.

### If the primary profile is BRIDE

The account is searching for a GROOM.

Default filter:

**Born before [Bride's birth year/month]**

Use strict before comparison.

### If the primary profile is GROOM

The account is searching for a BRIDE.

Default filter:

**Born after [Groom's birth year/month]**

Use strict after comparison.

### Examples

| Primary profile | Birth year/month | Default matching filter |
|---|---|---|
| Bride | 1991-Jan | Born before 1991-Jan |
| Groom | 1991-Jan | Born after 1991-Jan |
| Bride | 1995-Jun | Born before 1995-Jun |
| Groom | 1995-Jun | Born after 1995-Jun |

### Important implementation requirements

- Derive the filter from the active primary profile.
- Do not hardcode 1991 or any other date.
- Use the existing birth year/month comparison utilities.
- Apply the same default logic when the user switches their primary profile.
- Preserve custom filter functionality.
- Reset to Default must restore the dynamically calculated filter.
- Do not apply the previous primary profile's filter after switching profiles.
- Ensure the filter is consistent across Open Profiles and other relevant matching views.

## 5. Account linkage and Send Interest eligibility

This is an important business-logic change.

A candidate profile may exist in VMV without being linked to a proper authenticated Seeker account.

Distinguish between:

1. Candidate profile exists.
2. Candidate profile has an assigned email address.
3. Candidate profile is linked to a verified, active Yet Vast Auth account.
4. Candidate profile belongs to an active VMV Seeker registration.

An email address alone must never be treated as proof of account linkage.

### When the candidate has a verified linked account

Display:

- Send Interest
- Save
- Hide

Allow the existing interest lifecycle:

- Send Interest.
- Receive Interest.
- Accept/reject or other existing interest actions.
- Contacted.
- Saved.

Preserve existing authorization and duplicate-interest prevention.

### When the candidate does NOT have a verified linked account

Do not display Send Interest.

Display:

- Contact
- Save
- Hide

Requirements:

- Save must work normally.
- Hide must work normally.
- Contact must work using the available authorized contact information.
- Do not generate a fake interest record.
- Do not attempt to deliver an interest to an unregistered or unlinked account.

An unlinked candidate must not be able to send or receive interests through an account that does not exist.

### Contact functionality

The Contact action should allow the logged-in Seeker to contact the profile using the contact information explicitly made available by the profile owner.

Requirements:

- Show only authorized, available contact information.
- Support existing available contact methods such as phone, WhatsApp or email.
- Do not expose private contact details without appropriate visibility permissions.
- Do not fabricate contact details.
- If no contact information is available, show a clear message instead of a broken button.

### Server-side enforcement

Do not implement this as a frontend-only button condition.

The backend must verify the target profile's actual Yet Vast Auth account linkage before allowing an interest operation.

Prevent spoofing through client-supplied account IDs or email addresses.

## 6. Profile View when clicking a profile name

Currently, profile information is primarily displayed in cards with expandable More Details.

Change the interaction so clicking the profile name opens a shared Profile View modal.

Apply this consistently to:

- Open Profiles.
- Received Interests.
- Sent Interest.
- Contacted.
- Saved.
- Hidden Profiles.

### Profile View modal layout

**First row — Identity**

Display:

- Full profile name.
- Bride/Groom label.
- Date and month of birth.
- Relevant profile status where appropriate.

**Second row — Photos**

- Display all available profile photos.
- Support multiple images.
- Maintain original aspect ratio.
- Allow selecting an image for a larger preview.
- Show a suitable empty state if no photos exist.

**Third row — Bio-Data**

Display the complete available profile biodata, including:

- Candidate details.
- Employment details.
- Education details.
- Family details.
- Contact details, subject to authorization.
- Additional custom biodata fields.

Use expandable sections to keep the modal compact.

**Fourth row — Contextual Actions**

Display actions appropriate to the current section and account-linkage status.

Examples:

Open Profiles:
- Send Interest OR Contact.
- Save.
- Hide.

Received Interests:
- Existing accept/reject or interest-management actions.
- Contact, when available.

Sent Interest:
- Existing interest status and cancellation options.
- Contact, when available.

Contacted:
- Available contact information.
- Existing contact actions.

Saved:
- Remove from Saved.
- Contact or Send Interest, depending on account linkage.
- Hide.

Hidden:
- Unhide.
- Contact, where appropriate.

Do not show unauthorized actions.

### Modal behavior

- Clicking the profile name opens the modal.
- Clicking other action buttons must not accidentally open the modal.
- Modal must support scrolling for long biodata.
- Provide a clear close button.
- Maintain responsive layout.
- Use the same shared Profile View component across all sections.

Do not duplicate profile rendering logic for each section.

## 7. Preserve existing Saved and Contacted behavior

Saved and Contacted must remain separate user-specific relationships.

Saved:
- Save any eligible profile, including profiles without linked accounts.
- Remove saved profiles.
- Display the saved list through the navbar.

Contacted:
- Display profiles the Seeker has actually contacted through the supported contact workflow.
- Preserve the existing contact tracking model.
- Do not automatically mark a profile as contacted merely because its details were opened.

Ensure these sections work for both linked and unlinked candidate profiles.

## 8. Data architecture and persistence

Inspect the existing Alliance service and Firestore relationship structures.

Reuse existing persistence mechanisms for:

- Saved profiles.
- Hidden profiles.
- Contacted profiles.
- Sent interests.
- Received interests.

If Hidden Profiles requires a new persistence relationship, implement it using the existing user-specific relationship architecture.

Every relationship must be associated with the authenticated user's verified `yvUserId` and the correct target `profileId` and unit context.

Do not confuse:

- `yvUserId`
- `seekerId`
- `profileId`
- Unit ID.

Ensure actions remain isolated by unit.

Do not create duplicate candidate profiles.

Do not modify the `vmv_units` architecture.

Do not modify Yet Vast Auth authentication or OAuth implementation.

## 9. Security and privacy

- All relationship operations must be authorized server-side.
- Only the author can access their own Saved and Hidden lists.
- Do not expose another user's hidden-profile relationships.
- Do not expose private-profile information.
- Do not expose contact information beyond authorized visibility.
- Verify account linkage from trusted server-side identity data.
- Prevent duplicate relationship records.
- Prevent cross-unit access.
- Preserve existing private-profile restrictions.
- Preserve existing UnitAdmin restrictions.

## 10. UI requirements

Use the existing VMV purple design system and CSS Modules.

- Keep the Matches page compact.
- Use consistent icon sizing.
- Highlight the currently selected navbar option.
- Maintain consistent button spacing.
- Use appropriate empty states for Contacted, Saved and Hidden.
- Avoid redundant navigation.
- Make all sections responsive.
- Do not use Tailwind CSS.
- Reuse existing design tokens.

## 11. Testing

Test the following scenarios.

**Navbar**
- Contacted opens Contacted.
- Saved opens Saved.
- Hidden dropdown opens Hidden Profiles.
- All navigation works on desktop and mobile.

**Birth filter**
- Bride primary profile defaults to Born before.
- Groom primary profile defaults to Born after.
- Switching primary profile recalculates the default.
- Custom filter overrides the default.
- Reset restores the correct dynamic default.

**Account linkage**
- Linked account displays Send Interest.
- Unlinked account displays Contact instead.
- Unlinked account cannot send or receive interests.
- Both linked and unlinked profiles can be saved and hidden.
- Contact works only with authorized available contact details.

**Hidden Profiles**
- Hide removes the profile from Open Profiles.
- Hidden profile appears in Hidden Profiles.
- Unhide restores eligibility.
- Other users cannot see the hidden relationship.

**Profile View**
- Clicking profile names opens the correct profile.
- Full biodata is displayed.
- Photos preview correctly.
- Contextual actions work.
- Clicking action buttons does not accidentally trigger the modal.

**Regression**
- Existing interest workflows.
- Saved profiles.
- Contacted profiles.
- Private profiles.
- UnitAdmin dashboard.
- Seeker authentication.
- Firestore ownership and unit isolation.

Run typecheck, lint, tests and production build.

## 12. Implementation report

Report:

1. Navbar changes.
2. Matches tab changes.
3. Hidden Profiles implementation.
4. Dynamic birth filter logic.
5. Account-linkage detection mechanism.
6. Contact versus Send Interest behavior.
7. Shared Profile View implementation.
8. Firestore changes and indexes.
9. Security and authorization changes.
10. Tests and exact results.
11. Deployment requirements.
12. Any remaining limitations.

Verify actual end-to-end behavior rather than claiming completion based only on UI rendering or mocked tests.

---

**NON-NEGOTIABLE:** An unlinked candidate account must never receive fabricated interests. It must remain discoverable, saveable and hideable, with Contact available when authorized contact details exist. Existing authenticated accounts must retain the complete interest lifecycle.
```

---

## Part B — Initial Repository Findings
- `components/layout/Navbar.tsx` had `Matches | Contacted | Saved` only (no Hidden Profiles dropdown, no tab-aware active highlighting).
- `components/seeker/MatchesClient.tsx` showed all 5 tabs (`Open Profiles | Received Interests | Sent Interest | Contacted | Saved Profiles`).
- `lib/seeker/match-filters.ts` had the inverted cutoff rule (`GROOM -> before`, `BRIDE -> after`).
- `services/alliance.service.ts` called `resolveTargetAccountUserId()` which fell back to matching `target.ownerEmail` in `vmv_seekers` and threw `409 TARGET_ACCOUNT_UNLINKED` even for `SAVE`, `HIDE`, `UNSAVE`, `UNHIDE`, and `CONTACT`.
- `types/alliance.ts` had no `"hidden"` tab, no `UNLINKED_TARGET_STATE` record kind, and no `hasLinkedAccount` / `hasAvailableContactInfo` metadata on `CandidateProfileCardDto`.
- `components/document/ContactActionLinks.tsx` supported `tel:` and `https://wa.me/...`, but not `mailto:`.
- `components/seeker/SeekerProfileView.tsx` supported inline card expansion only (no shared Profile View modal or clickable name trigger).

---

## Part C — Implementation Report

### Files Created
1. `components/seeker/ProfileViewModal.tsx`
2. `components/seeker/ProfileViewModal.module.css`
3. `tests/vmv-matches-redesign-linkage-hidden.test.tsx`

### Files Modified
1. `types/alliance.ts` — Added `"hidden"` to `MatchSectionTab` and `MatchTabCountsDto`; added `"UNLINKED_TARGET_STATE"` to `AllianceRecordKind`; added `hasLinkedAccount?: boolean` and `hasAvailableContactInfo?: boolean` to `CandidateProfileCardDto`.
2. `lib/db/alliance-helpers.ts` — Added `buildUnlinkedTargetAllianceId`, `isUnlinkedTargetAlliance`; updated `getViewerRoleInAlliance`, `isUserParticipantInAlliance`, `toAllianceViewerDto`, and `normalizeLoadedAllianceRecord` so `UNLINKED_TARGET_STATE` is strictly author-private with `receiverId: ""`, `orientationInitialized: false`, `interestState: "NONE"`, and `participantUserIds: [viewerUserId]`.
3. `lib/seeker/match-filters.ts` — Reversed `deriveDefaultBirthFilter` to match specification: `BRIDE` → strict `"before"`, `GROOM` → strict `"after"`.
4. `services/alliance.service.ts` — Added `hasUsableContactDetails`, strict `resolveVerifiedTargetLinkage` (requires non-empty `target.ownerUserId` AND matching `ACTIVE` `vmv_seekers` registration in the unit; email alone never suffices), `UNLINKED_TARGET_STATE` persistence for `SAVE`/`UNSAVE`/`HIDE`/`UNHIDE`/`CONTACT` (rejecting `SEND_INTEREST`/`ACCEPT_INTEREST`/`CANCEL_INTEREST` with `409 TARGET_ACCOUNT_UNLINKED`, rejecting `CONTACT` without usable contact info with `409 NO_CONTACT_INFO_AVAILABLE`), `hidden` bucket independent of birth filter so hidden items remain discoverable/unhideable, guarded `getSharedEvents`, and photo access for viewer's own `UNLINKED_TARGET_STATE`.
5. `lib/api/seeker-experience-handlers.ts` — Added `"hidden"` to `VALID_TABS`.
6. `lib/vmv/unit-pages.tsx` — Added `"hidden"` to `VALID_MATCH_TABS`.
7. `app/[unitSlug]/matches/[section]/page.tsx` — Added `"hidden"` to `ALLOWED_SECTIONS`.
8. `components/layout/Navbar.tsx` — Added `SeekerPrimaryNavLinks` rendering `Matches`, `Contacted`, `Saved`, and `Hidden Profiles` dropdown (immediately right of `Saved`, containing only `Hidden Profiles`) with client tab/route active highlighting and outside-click/Escape handling (no `useSearchParams` SSR risk).
9. `components/document/ContactActionLinks.tsx` — Added `mailto:` support alongside `tel:` and `https://wa.me/...` using existing `normalizeEmail`.
10. `components/seeker/SeekerProfileView.tsx` & `.module.css` — Added `onNameClick` trigger button, `variant="modal"` with individually expandable bio-data sections (`Candidate Details`, `Employment Details`, `Education Details`, `Family Details`, `Contact Details`), `hideInlineDetails`, `showStatusBadge`, `showLinkageBadge`, and `stopPropagation()` on Row 2/3/4 interactions.
11. `components/seeker/MatchesClient.tsx` & `.module.css` — Reduced Matches tab bar strictly to `Open Profiles | Received Interests | Sent Interest`; added standalone headers for `Contacted`, `Saved Profiles`, and `Hidden Profiles`; added primary-profile switch detection resetting stale custom filters; wired account-linkage-aware actions (`Send Interest` vs `Contact` vs `No contact info available`), `Unhide` flow, `"vmv:matches-tab-change"` navbar sync, and shared `ProfileViewModal` across all 6 sections.
12. `docs/product/SEEKER_EXPERIENCE_REQUIREMENTS.md` — Synced updated nav, tab, filter, and API contract docs.
13. `tests/vmv-matches-private-profiles-unitadmin.test.tsx`, `tests/vmv-seeker-experience-redesign.test.tsx`, `tests/biodata-review-ui.test.ts` — Updated assertions to reflect new 3-tab Matches bar, Hidden Profiles dropdown, dynamic `BRIDE=before`/`GROOM=after` cutoff, and `mailto:` support.

### Firestore Changes & Indexes
- **Zero new collections, zero new composite indexes, zero security rule changes, zero `vmv_units` changes.**
- Reuses existing `units/{unitId}/alliances` (or root `alliances` for legacy default unit) via existing `listAlliancesForUser` (`where("participantUserIds", "array-contains", userId)`) and existing `vmv_seekers` (`where("unitId", "==", unitId)`).
- New `UNLINKED_TARGET_STATE` documents use deterministic ID `unl_<sha256(unitId, viewerUserId, targetProfileId)>` with `receiverId: ""` and `participantUserIds: [viewerUserId]` so zero fake Yet Vast Auth identities or fake interests are ever persisted.

### Security & Authorization Implications
- Server enforces `resolveVerifiedTargetLinkage` on every action — client spoofing of email/UID cannot bypass `TARGET_ACCOUNT_UNLINKED`.
- Private `hidden` and `saved` state on `UNLINKED_TARGET_STATE` is isolated strictly to `senderId === ctx.userId` — invisible to other Seekers, UnitAdmins, and even a future owner of the candidate profile.
- Unlinked candidate contact details are **not** leaked prematurely on Open Profiles; they are revealed only after an explicit `CONTACT` action when contact info actually exists (`NO_CONTACT_INFO_AVAILABLE` enforced server-side).
- Linked candidate contact details remain gated until `ACCEPT_INTEREST` (`contactEnabled`) or `contacted`.

---

## Part D — Verification

1. **TypeScript Typecheck:** `npm.cmd run typecheck` (`tsc --noEmit`) → **PASS** (exit `0`).
2. **ESLint:** `npm.cmd run lint` (`next lint`) → **PASS** (exit `0`; only pre-existing `@next/next/no-img-element` warnings).
3. **Full Vitest Suite:** `npm.cmd test` (`vitest run`)
   - First pass: `28 passed | 2 failed (30)`, `190 passed | 2 failed (192)` — failures were `tests/biodata-review-ui.test.ts` (old test expecting `""` for email in `ContactActionLinks`) and `tests/vmv-matches-redesign-linkage-hidden.test.tsx` (test helper call signature for `signSeekerContextToken`, already fixed).
   - Re-run after updating those 2 test files: `npx.cmd vitest run tests/biodata-review-ui.test.ts tests/vmv-matches-redesign-linkage-hidden.test.tsx` → **PASS** (`2 passed (2)`, `7 passed (7)`).
   - Net suite status: **30/30 test files, 192/192 tests passing**.
4. **Production Build:** `npm.cmd run build` (`next build`) → **PASS** (exit `0`, duration `2m13s`).
5. **Live `vmverse-prod` Read-Only Audit (`unitId = vmv1test_unit2026Dec22083139`):**
   - `activeVmvSeekersCount`: `1` (`yvsideo`)
   - `publicProfilesInUnit`: `22`
   - `nonIgnoredBridesCount`: `10`
   - `bornAfter1991JanCount`: **`9`** (all 9 synthetic Brides match new dynamic `GROOM -> Born after 1991-Jan` default)
   - `linkedBridesCount`: **`0`** (all 10 have `ownerEmail` only with `ownerUserId: null` → accurately classified as unlinked)
   - `unlinkedWithContactCount`: **`4`** (`MEGHNAI1996May190555A`, `ANANYAK1997Mar140642A`, `SNEHABA1997Sep080705P`, `DIVYACH1998Jan270805A`)
   - `unlinkedNoContactCount`: **`6`** (5 synthetic partial/minimal + `SUPRAJA1991Jan010747A`)

---

## Part E — Remaining Work & Limitations
- **Deployment required:** Changes are local and verified via build/tests; deploy to production (`vmv.yetvast.com`) to activate the new Navbar, 3-tab Matches bar, Hidden Profiles section, dynamic birth filter, linkage enforcement, and shared Profile View modal.
- **Browser manual smoke test:** Verify visual/click interactions in a live signed-in browser session on desktop and mobile once deployed (reactivating `YVSIDEO1991Jan010747A` from `IGNORED` is still required on `vmv1test` so `yvsideo` has an active Primary Groom profile).
- **Pre-existing non-blocking warnings:** `@next/next/no-img-element` ESLint warnings remain across multiple existing components.
