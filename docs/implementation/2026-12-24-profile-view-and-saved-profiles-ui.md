# VMV — Profile View and Saved Profiles UI Improvements

**Date:** 2026-12-24
**Repository:** `YetVastSolutions/vastally` (VMV)
**Status:** Implemented, Typechecked, Linted, Unit-Tested, and Production-Built (Live mobile/desktop browser visual QA and deployment pending)

---

## Part A — Original Implementation Prompt

The complete, verbatim original prompt supplied for this task is preserved below:

```markdown
# VMV — PROFILE VIEW AND SAVED PROFILES UI IMPROVEMENTS

Implement the following changes in the existing shared Profile View component and Saved Profiles section. Refer to the supplied screenshots.

### 1. Options row — Contact button

- Replace **Contact Details (count)** with **Contact**.
- Use the existing phone/contact icon.
- Clicking Contact must retain the existing contact confirmation and processing behavior.
- Contact information itself must remain accessible through the Contact Details expandable section, wherever that section is currently available.
- Do not display contact counts in the action button.

### 2. Rename More Details to All Details

- Rename the expandable section from **More Details** to **All Details**.
- When expanded, automatically expand all available detail categories:
  - Candidate Details
  - Employment Details
  - Education Details
  - Family Details
  - Any other existing biodata categories.
- Display all available key-value information without requiring users to expand each individual category.
- Preserve the existing category grouping and styling.
- The section must collapse completely when clicked again.

### 3. Notes button positioning

- Always position the **Notes** button at the extreme right of the options row.
- This positioning must remain consistent across mobile and desktop.
- If the available width is insufficient, use a responsive layout that keeps Notes as the rightmost action.
- Never allow Notes to wrap below the other buttons or overlap another section.

### 4. Saved Profiles — Replace Edit Bio-Data with Edit

In the Saved Profiles section:

- Replace the **Edit Bio-Data** button with **Edit**.
- Remove the separate Delete button from the profile options row.
- Clicking Edit must open a modal popup containing two options:
  1. **Edit Profile**
  2. **Delete Profile**

**Edit Profile:**
- Open the existing Bio-Data editing interface.
- Preserve all existing editing functionality.

**Delete Profile:**
- Open a separate confirmation modal.
- Clearly identify the profile being deleted.
- Explain that deletion removes the profile from the user's Saved Profiles list.
- Provide Delete and Cancel buttons.
- Execute deletion only after explicit confirmation.
- Do not use browser alerts or native confirmation dialogs.

Important: Deleting a saved profile must only remove the user's saved relationship/record. It must never delete the original candidate profile or its biodata, photos or documents.

### 5. Profile View modal spacing

- Maintain a consistent vertical gap between the underlying page content and the Profile View modal.
- Add one row-height of spacing above the modal.
- Apply this consistently across mobile and desktop.
- Ensure the modal remains within the available viewport and does not overlap browser/device safe areas.
- Preserve the existing sticky profile identity header and internal scrolling behavior.

### 6. Implementation and verification

- Reuse existing shared components and action handlers.
- Do not duplicate Profile View implementations.
- Maintain existing authorization and private-profile visibility restrictions.
- Use CSS Modules and existing design tokens.
- Do not introduce Tailwind CSS.
- All confirmation and informational messages must use the existing application modal/toast system, never browser alerts.

Test:
1. Contact action from Open, Received, Sent and Saved profiles.
2. All Details expansion and collapse.
3. Notes alignment on narrow mobile screens.
4. Saved Profile Edit modal.
5. Saved Profile deletion confirmation.
6. Verify deletion does not affect the original seeker record.
7. Verify modal spacing and scrolling on mobile and desktop.

Run typecheck, lint, relevant tests and production build. Report changed files and test results.
```

### Notes & Constraints
- No screenshot images were attached directly to this message; changes were implemented directly against the existing components and CSS Modules.
- Constraints honored: reused shared `SeekerProfileView`, `ProfileViewModal`, `ConfirmModal`, and `NotificationToast`; pure CSS Modules and existing design tokens (no Tailwind CSS); no browser-native alerts/confirms; authorization and private-profile restrictions preserved.

---

## Part B — Initial Repository Findings

1. **Options row `Contact` label:** `SeekerProfileView.tsx` rendered `Contact Details ({visibleContactCount})` instead of `Contact`, and did not expose an `onContactOptionClick` callback to trigger existing contact confirmation directly from the Options row. The Contact Details expandable header had been removed in an earlier pass.
2. **Details section label & expansion:** `SeekerProfileView.tsx` rendered `More Details` with each `ExpandableBioSection` defaulting to `defaultOpen={false}`, requiring users to click each individual category after expanding.
3. **Notes button wrapping on mobile:** `SeekerProfileView.module.css` used `flex-wrap: wrap;` on `.optionsRowModal` and overrode `.optionBtnNotes { margin-left: 0; }` plus `.optionsLeftGroup { width: 100%; }` below `640px` / `480px`, pushing `Notes` onto a row underneath other buttons on narrow screens.
4. **Saved Profiles Edit/Delete behavior:** `MatchesClient.tsx` rendered separate `Edit Bio-Data` and `Delete` buttons on private saved profile cards and modal options. Confirming `Delete` called `DELETE /api/units/{slug}/seekers/{profileId}` (soft-deleting the underlying seeker record!) rather than only removing the saved relationship. Additionally, `services/alliance.service.ts` `listMatches` listed all non-deleted author-owned private profiles in `Saved` without checking `privAllianceRaw.senderState.saved`, and `performAction` rejected `UNSAVE` on self-owned private profiles.
5. **Modal spacing:** `ProfileViewModal.module.css` centered the dialog with `padding: 1rem` on desktop and `padding: 0` on mobile (`<= 640px`), without a one-row-height gap above the modal.

---

## Part C — Implementation Report

### Files Modified (`git diff --stat`: 9 files, +490 / -115 lines)
- [SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx) —
  - Replaced `Contact Details ({visibleContactCount})` with **`Contact`** (keeping `PhoneCall` icon, no contact count).
  - Added optional `onContactOptionClick?: () => void` prop so clicking `Contact` triggers existing contact confirmation when eligible while expanding Contact Details; otherwise toggles the `Contact Details` section cleanly.
  - Added expandable **`Contact Details`** section header (`data-testid="profile-contact-details-toggle"`) sharing `contactOpen` state with Options → `Contact`.
  - Renamed **`More Details`** → **`All Details`** (modal and card views) and set `defaultOpen={true}` on every category (`Candidate Details`, `Employment Details`, `Education Details`, `Family Details`) so expanding `All Details` displays all available information immediately while preserving category grouping/styling and full collapse.
- [SeekerProfileView.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.module.css) —
  - Pinned **`Notes`** permanently at the extreme right of `.optionsRowModal` across desktop and mobile: `.optionsRowModal` uses `flex-wrap: nowrap; align-items: flex-start;`, left-side actions wrap cleanly inside `.optionsLeftGroup { flex: 1 1 auto; min-width: 0; flex-wrap: wrap; }`, and `.optionBtnNotes` uses `flex: 0 0 auto; margin-left: auto; align-self: flex-start;`. Removed mobile overrides that reset `margin-left: 0` or forced `.optionsLeftGroup` to `width: 100%`.
- [ProfileViewModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.tsx) — Added and forwarded `onContactOptionClick` prop to `SeekerProfileView`.
- [ProfileViewModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.module.css) — Added consistent one row-height (`4.5rem` / `72px`) vertical gap above the modal on both desktop and mobile (`padding-top: max(4.5rem, calc(env(safe-area-inset-top) + 4.5rem))`), clamped dialog heights within `100dvh` respecting safe-area insets, and rounded top corners on mobile (`border-radius: var(--radius-lg) var(--radius-lg) 0 0`) while keeping the fixed identity header and single internal scroll container intact.
- [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts) —
  - In `listMatches`: skip author-owned private profiles whose `PRIVATE_PROFILE` alliance record has `senderState.saved === false` (`if (privAllianceRaw && !privAllianceRaw.senderState.saved) continue;`).
  - In `performAction`: added narrow, owner-only `UNSAVE` handling for a user's own `PRIVATE` profile inside Saved Profiles. Sets `senderState.saved = false` and appends a private `PROFILE_UNSAVED` timeline entry — **never** deletes or modifies the underlying `seekers/{profileId}` document, biodata, photos, or documents. Other actions on private profiles remain strictly rejected.
- [MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) & [MatchesClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.module.css) —
  - Replaced `Edit Bio-Data` + separate `Delete` on private saved profile cards and modal options with a single **`Edit`** button (`data-testid="saved-edit-btn"`).
  - Added in-app **Saved Profile Edit Options** modal (`z-index: 145`, above `ProfileViewModal`, below `ConfirmModal`) with two choices:
    1. **`Edit Profile`** — opens existing `/editBioData/{profileId}?from=saved` editor.
    2. **`Delete Profile`** — opens separate `ConfirmModal` naming the profile, explaining removal from Saved Profiles without deleting the original record/biodata/photos/documents, with **`Delete`** and **`Cancel`** buttons.
  - Wired `remove_saved_private` confirmation to `POST ${apiBasePath}/alliances/action` with `action: "UNSAVE"` (never calling `DELETE /seekers/...`).
  - Extracted `canTriggerContactConfirm` and wired `onContactOptionClick` onto `ProfileViewModal`.
- [tests/vmv-matches-redesign-linkage-hidden.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-redesign-linkage-hidden.test.tsx) — Verified `>Contact</span>` (no `Contact Details (` count), `data-testid="profile-contact-details-toggle"`, `>All Details</span>` (no `>More Details</span>`), `Notes` rightmost order, `flex-wrap: nowrap;` (and absence of `margin-left: 0;`), `4.5rem` modal top gap, and Saved private profile rendering `Edit` with no `Edit Bio-Data` or separate `Delete` button.
- [tests/vmv-matches-private-profiles-unitadmin.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-matches-private-profiles-unitadmin.test.tsx) — Added end-to-end API test verifying `UNSAVE` on a saved private profile returns `200`, sets `alliance.mySaved = false`, removes it from `tab=saved`, and preserves the underlying `seekers` document (`!isDeleted`, `status === "PRIVATE"`).

### Files Created / Removed
- None.

### Security & Authorization Implications
- Private `UNSAVE` in `services/alliance.service.ts` enforces unit scope, `isPrivateSeekerProfile(maybePrivateTarget)`, and strict owner check (`maybePrivateTarget.ownerUserId === ctx.userId`), returning `404` for non-owners so private profile existence never leaks.
- All other external matching actions on private profiles remain forbidden.
- No changes to Yet Vast Auth, `vmv_units`, Firestore rules/indexes, or Tailwind CSS.

---

## Part D — Verification

All automated commands below were executed on 2026-12-24 in `c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`.

### 1. TypeScript Static Typecheck
- First run (`npm.cmd run typecheck`): exit `1` (`17s`) — caught `AllianceViewerDto | null` return and `deduplicated` return typing in the new `services/alliance.service.ts` `UNSAVE` branch.
- Final run after fixing return typing and null guard (`npm.cmd run typecheck`): **PASS** — exit code `0`.

### 2. ESLint
- Command: `npm.cmd run lint` (`next lint`)
- Result: **PASS** — exit code `0` (pre-existing `@next/next/no-img-element` warnings only).

### 3. Automated Tests (Vitest v2.1.9)
- Initial run (`npx.cmd vitest run tests/vmv-matches-redesign-linkage-hidden.test.tsx tests/vmv-matches-private-profiles-unitadmin.test.tsx tests/vmv-seeker-experience-redesign.test.tsx`): **PASS** — `3/3` test files, `9/9` tests passed (`Duration: 6.99s`):
  - `tests/vmv-matches-redesign-linkage-hidden.test.tsx`: `1/1` (`183ms`)
  - `tests/vmv-seeker-experience-redesign.test.tsx`: `5/5` (`254ms`)
  - `tests/vmv-matches-private-profiles-unitadmin.test.tsx`: `3/3` (`291ms`)
- Targeted re-run after the TS typing edit in `services/alliance.service.ts` (`npx.cmd vitest run tests/vmv-matches-private-profiles-unitadmin.test.tsx`): **PASS** — `1/1` file, `3/3` tests passed (`177ms`, `Duration: 4.61s`).
- Note: pre-existing stderr `Warning: Please use the `legacy` build in Node.js environments.` from `pdfjs-dist` and Vite CJS deprecation notice.

### 4. Production Build
- Command: `npm.cmd run build` (`next build` — Next.js 15.1.11)
- Result: **PASS** — exit code `0` (`Duration: 1m32s`).
  - Shared First Load JS: `106 kB` (`/matches`: `291 B` route / `329 kB` First Load JS).

### Status Distinction
- **Implemented & Automated-Tested:** All 5 UI/behavior requirements and safe non-destructive Saved profile removal are implemented and verified by `tsc --noEmit`, `next lint`, Vitest (`9/9` + `3/3` re-run), and `next build`.
- **Documented:** Recorded in this document (`docs/implementation/2026-12-24-profile-view-and-saved-profiles-ui.md`).
- **Not Yet Executed:** Real-device mobile/desktop visual QA against the user's screenshots (no images were attached) and deployment to `vmv.yetvast.com`.

---

## Part E — Remaining Work

1. **Deploy updated build to `vmv.yetvast.com`:** No Firestore schema, index, or env var changes required.
2. **Real-Device Visual QA:** Verify in desktop and narrow mobile (`360px–430px`) viewports that:
   - `Contact` button shows no count and keeps Contact Details accessible and confirmation flow intact across Open, Received, Sent, and Saved.
   - `All Details` expands every category simultaneously and collapses cleanly.
   - `Notes` stays permanently pinned at the extreme right without wrapping or overlapping on narrow screens.
   - Saved private profile `Edit` opens the two-option popup (`Edit Profile` / `Delete Profile`), and `Delete Profile` opens the confirmation modal and removes only the saved relationship.
   - One row-height (`4.5rem`) spacing above `ProfileViewModal` respects safe areas on mobile and desktop with internal scrolling preserved.
