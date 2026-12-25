# VMV — Share Profile UI Refinement and Optional Public Notes

**Date:** 2026-12-25  
**Repository:** `YetVastSolutions/vastally` (VMV — Vivaha Maha Vedika / VastMatchesVerse)  
**Status:** Implemented, Typechecked, Linted, Tested (29/29 targeted tests passing across 6 suites), Built

---

## Part A — Original Implementation Prompt

```markdown
# VMV — SHARE PROFILE UI REFINEMENT AND OPTIONAL PUBLIC NOTES

Implement the following changes in the existing Share Profile functionality.

## 1. Simplify shared profile preview

Remove the following text everywhere from the shared profile preview and generated share message:
- Bride / Groom labels.
- The word "DOB:".
- The word "Unit:".
- "Shared via Vivaha Maha Vedika".

The desired profile preview must contain exactly two lines:

**Line 1 (bold):**
Harshita Gowda (vmv1test)

**Line 2 (smaller, regular weight):**
1998-Jul-23

Requirements:
- Candidate's full name and unit name must both appear in bold.
- DOB must appear directly below in smaller, regular-weight text.
- Do not display Bride/Groom.
- Do not display additional descriptive text.
- Use the actual full date of birth, including day, wherever available.

Apply this exact format to:
1. WhatsApp/Open Graph link preview.
2. Generated share message.
3. Share Profile popup preview.

The generated share message should contain the two-line profile information followed by the actual profile URL on a separate line.

## 2. Simplify Share Profile popup

Remove the existing key-value profile information card containing:
- Profile Name
- Profile Type
- Date of Birth
- Unit Name

Do not replace it with another key-value card.

Instead, display a compact preview with exactly the two lines described above:
- First line: bold candidate name and unit name.
- Second line: smaller DOB.

Keep the Share Message and Shareable Profile URL functionality.

The popup should have a clean layout without redundant profile information.

## 3. Add optional "Anyone can add notes" permission

Add a checkbox immediately above the Shareable Profile URL field.

Label:

**Anyone can add notes**

Default state: UNCHECKED.

When unchecked:
- Generate the existing normal profile-sharing link.
- Preserve existing profile visibility and author-only private notes.
- Only the authenticated profile author can add private notes.
- Do not change existing sharing or authorization behaviour.

When checked:
- Generate a special shareable link with an explicit, securely signed permission token.
- The link must identify the profile and the author who enabled this permission.
- Anyone possessing this specific link can view the shared profile and submit private notes without creating a Yet Vast account.
- This permission applies only to the generated link, not to the profile globally.
- Do not expose the author's authentication credentials, session tokens, user IDs or internal database identifiers in the URL.
- Preserve the existing author-only access restrictions for all other private-profile routes.

When the checkbox is unchecked again, regenerate the normal link.

The checkbox must remain unchecked by default whenever a new Share Profile popup is opened.

## 4. Anonymous note submission

When someone opens a link generated with "Anyone can add notes" enabled:

- Display the normal profile-view interface.
- Show the existing private-notes footer.
- Allow the visitor to enter and submit a note without logging in.
- Associate the submitted note with the original profile author's private notes collection.
- Display the note author as **Someone**.
- Display the submission date and time.
- Do not expose the author's private notes or other users' notes to the anonymous visitor.

The note must appear in the profile author's Private Notes and Activity section.

Anonymous visitors must not be able to edit or delete existing notes, change profile data, save profiles, hide profiles or access any other account functionality.

## 5. Note information and device details

Add an **Info** button beside anonymous notes in the author's Private Notes and Activity section.

On clicking Info, open a small application modal displaying available submission information in key-value format.

Capture only reasonably available, non-invasive technical metadata:

- Submission date and time.
- Device category (mobile, tablet or desktop).
- Operating system and version, when available.
- Browser name and version, when available.
- Browser user-agent string.
- Screen dimensions.
- Browser viewport dimensions.
- Device language.
- Time zone.
- Whether the browser supports touch input.
- Referrer domain, when available.

Display unavailable fields as "Not available".

Privacy restrictions:
- Do not collect device hardware identifiers.
- Do not implement invasive browser fingerprinting.
- Do not request contacts, camera, microphone or location permissions.
- Do not expose exact IP addresses or sensitive network identifiers in the UI.
- Do not claim that client-reported device information is verified.
- Clearly label this information as device information reported by the submitting browser.

The Info modal must use the existing application modal system, never browser alerts.

## 6. Security and authorization

This feature introduces anonymous write access and must be implemented securely.

Requirements:

- Generate cryptographically secure, unguessable sharing tokens.
- Store token hashes server-side rather than storing raw tokens.
- Bind each token to one specific profile, author and permission scope.
- Validate token status and permissions on every request.
- Support token revocation.
- Add rate limiting and spam protection.
- Validate and sanitize all submitted notes.
- Enforce reasonable note-length limits.
- Prevent anonymous users from modifying profile biodata or existing notes.
- Do not allow token reuse across profiles or units.
- Keep anonymous notes distinguishable from authenticated-user notes.
- Do not create fake Yet Vast Auth identities for anonymous contributors.
- Do not expose private profile information through search indexing or public metadata.

For private profiles, the special link must act as a narrowly scoped sharing capability. It must not change the profile's global PRIVATE status or make it discoverable through Matches, Saved or Hidden lists.

For shared-link previews, expose only the minimum profile information necessary for the intended preview. Never expose private notes or device information.

## 7. Verification

Test both permission modes.

**Normal sharing — checkbox unchecked:**
- Existing sharing behaviour remains unchanged.
- Only the author can add private notes.
- Unauthenticated visitors follow the existing authentication flow.

**Public note sharing — checkbox checked:**
- Special link is generated.
- Anyone possessing the link can view the permitted profile.
- Anonymous note submission works.
- Notes appear under the original author's Private Notes and Activity.
- Author sees the contributor as Someone.
- Info modal displays available device metadata.
- Anonymous visitors cannot modify anything else.

Also verify:
- WhatsApp preview contains exactly the intended two-line profile information.
- Name and unit are bold.
- DOB is smaller and regular weight.
- No Bride/Groom, DOB label, Unit label or marketing text appears.
- Normal and special sharing links have correct permissions.
- Revoked tokens no longer work.
- No existing authenticated sharing or notes functionality regresses.

Run typecheck, lint and relevant automated tests.

Update VMV implementation documentation with the new sharing permission model and security boundaries.
```

### Clarifications / Supplementary Requirements
- None beyond the original prompt. The explicit requirement to use the full date of birth including day (`YYYY-Mmm-DD`, e.g. `1998-Jul-23`) wherever available supersedes the earlier `YYYY-Mmm`-only external share note recorded in `2026-12-25-vmv-profile-sharing-search-filter-modal-refinements.md`. Time of birth remains excluded from external match DTOs and share previews.

---

## Part B — Initial Repository Findings

- **Share Preview & Message (`lib/seeker/share.ts`, `services/shared-profile.service.ts`, `lib/vmv/unit-pages.tsx`):**
  - Previously emitted 4 lines (`<Name> (<Bride|Groom>)`, `DOB: <YYYY-Mmm>`, `Unit: <Unit>`, `Shared via Vivaha Maha Vedika`).
  - `buildSharedProfilePageMetadata` included `— Vivaha Maha Vedika` in `<title>`, `og:site_name: "Vivaha Maha Vedika"`, and `Bride`/`Groom` labels.
  - `toCandidateProfileCardDto` omitted birth day (`dateOfBirth` set to `YYYY-MM` only for `audience: "match"`), preventing external match shares from displaying the full date (`YYYY-Mmm-DD`).
- **Share Profile Popup (`components/seeker/ShareProfileModal.tsx`):**
  - Rendered a 4-row key-value `.metaCard` (`Profile Name`, `Profile Type`, `Date of Birth`, `Unit Name`), a `"Share Message (Vivaha Maha Vedika)"` label, and had no optional public-note permission toggle or token revocation UI.
- **Shared Profile Access & Notes (`services/shared-profile.service.ts`, `components/seeker/SharedProfileClient.tsx`, `components/seeker/AllianceActivityPanel.tsx`):**
  - Shared routes strictly required authentication (except the crawler-safe sign-in shell) and had no scoped capability-token persistence layer, anonymous note composer, rate limiter, device metadata sanitizer, or Info modal.
  - `AllianceRecord` / `AllianceTimelineEntry` had `eventType: "PRIVATE_COMMENT"` with no anonymous contributor distinction or browser-reported technical metadata fields.
- **Persistence Architecture (`lib/db/index.ts`, `lib/db/local-file-db.ts`, `firestore.rules`):**
  - Per-unit isolation follows `UnitDataPlane` (`units/{unitId}/{collection}` in Firestore, root collections for legacy default unit `vastalliance`, partitioned local test DB, and in-memory stores for unit tests).
  - No `profileShareTokens` store or Firestore deny rule existed yet.

---

## Part C — Implementation Report

### Files Created
- [types/profile-share.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/profile-share.ts) — Types for `ProfileShareScope`, `ProfileShareTokenStatus`, `ProfileShareTokenRecord`, `ProfileShareLinkSummaryDto`, `AnonymousNoteDeviceMetadata`, and `AnonymousNoteClientMetadata`.
- [lib/seeker/device-metadata.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/device-metadata.ts) — Zero-dependency User-Agent parser, bare-hostname referrer extractor, strict server-side metadata sanitizer (`"Not available"` fallback, `reportedByBrowser: true`, no IP storage), and non-invasive browser metadata collector.
- [lib/seeker/share-token.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/share-token.ts) — CSPRNG token generation (`ps1.<nonce>.<hmac>` with 192-bit entropy and zero PII/DB IDs in the URL), constant-time HMAC-SHA256 verification bound to `(unitId, profileId, authorUserId, scope)`, SHA-256 hashing (`hashShareToken`), ephemeral HMAC-hashed-IP sliding-window rate limiter (`5 / 10m` per IP+token, `15 / 1h` per IP), and note sanitization helper.
- [lib/db/profile-share-token-types.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/profile-share-token-types.ts) — `IProfileShareTokenStore` persistence interface.
- [lib/db/in-memory-profile-share-token-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/in-memory-profile-share-token-store.ts) — Serialized in-memory share token store adapter.
- [lib/db/firestore-profile-share-token-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-profile-share-token-store.ts) — Firestore adapter targeting `units/{unitId}/profileShareTokens/{tokenHash}` (or root `profileShareTokens/{tokenHash}` for legacy default unit `vastalliance`), using single-field `profileId` query + in-memory filtering (no extra composite indexes required).
- [services/profile-share.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/profile-share.service.ts) — Full token lifecycle (`listActiveShareLinks`, `createPublicNoteShareLink`, `revokeShareLink`, `revokeAllShareLinks`, `validateShareTokenForAccess`, `submitAnonymousNote`, `getSharedPhotoContentByToken`).
- [lib/api/profile-share-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/profile-share-handlers.ts) — Shared handlers for authenticated link management (CSRF + spoof rejection + `Cache-Control: no-store`), anonymous note submission (same-origin + honeypot + rate limit + zero leakage), and token-gated image-only photo streaming.
- Dual API route handlers:
  - [app/api/units/[unitSlug]/profiles/[profileId]/share-links/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/%5BunitSlug%5D/profiles/%5BprofileId%5D/share-links/route.ts)
  - [app/api/profiles/[profileId]/share-links/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/profiles/%5BprofileId%5D/share-links/route.ts)
  - [app/api/units/[unitSlug]/profiles/[profileId]/share-links/[shareId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/%5BunitSlug%5D/profiles/%5BprofileId%5D/share-links/%5BshareId%5D/route.ts)
  - [app/api/profiles/[profileId]/share-links/[shareId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/profiles/%5BprofileId%5D/share-links/%5BshareId%5D/route.ts)
  - [app/api/units/[unitSlug]/profiles/[profileId]/share-notes/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/%5BunitSlug%5D/profiles/%5BprofileId%5D/share-notes/route.ts)
  - [app/api/profiles/[profileId]/share-notes/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/profiles/%5BprofileId%5D/share-notes/route.ts)
  - [app/api/units/[unitSlug]/profiles/[profileId]/share-photo/[fileId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/units/%5BunitSlug%5D/profiles/%5BprofileId%5D/share-photo/%5BfileId%5D/route.ts)
  - [app/api/profiles/[profileId]/share-photo/[fileId]/route.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/api/profiles/%5BprofileId%5D/share-photo/%5BfileId%5D/route.ts)
- [components/seeker/AnonymousNoteInfoModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AnonymousNoteInfoModal.tsx) and [components/seeker/AnonymousNoteInfoModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AnonymousNoteInfoModal.module.css) — Application modal displaying all 11 browser-reported device metadata fields in key-value format with `"Not available"` fallbacks and explicit self-reported disclaimer (zero IP addresses, no browser alerts).
- [tests/vmv-share-permissions-and-anonymous-notes.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-share-permissions-and-anonymous-notes.test.tsx) — Comprehensive unit & integration suite covering two-line previews, full DOB formatting, token hashing/binding/isolation/revocation, anonymous note submission & metadata, honeypot, length limits, rate limits, non-private link-author scoping, and scoped photo endpoint restrictions.

### Files Modified
- [types/alliance.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/alliance.ts) — Added `"ANONYMOUS_PRIVATE_COMMENT"` event type, optional `isAnonymous`, `contributorLabel`, `source`, `deviceMetadata` on `AllianceTimelineEntry`, and optional `shareDateOfBirth` on `CandidateProfileCardDto`.
- [lib/db/local-file-db.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/local-file-db.ts) — Added `profileShareTokens` partition snapshot field and `LocalFileProfileShareTokenStore`.
- [lib/db/index.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/index.ts) — Wired `shareTokens: IProfileShareTokenStore` into `UnitDataPlane`, singleton getters, testing setters, and `resetAllStoresForTesting`.
- [lib/seeker/match-filters.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/match-filters.ts) — Added `formatFullBirthDate` (`YYYY-Mmm-DD` with calendar-date validation, no UTC conversion, fallback to `YYYY-Mmm`).
- [lib/seeker/share.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/share.ts) — Simplified `ProfileShareMetadata`, `buildProfileShareText`, `buildProfileShareMessage`, and `invokeNativeProfileShare` to the exact two-line format (`<Full Name> (<Unit>)` + `<YYYY-Mmm-DD>`), prioritizing full-day dates (`YYYY-Mmm-DD`) across `dateOfBirth`, `shareDateOfBirth`, and `formattedBirthDateTime` before falling back to `YYYY-Mmm`; added optional `shareToken` parameter to `buildShareProfilePath` and `buildShareProfileUrl`.
- [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts) — Populated `shareDateOfBirth` (date only, never time of birth) in `toCandidateProfileCardDto`; allowed `deletePrivateComment` to remove `ANONYMOUS_PRIVATE_COMMENT` entries owned by `ctx.userId` while keeping `updatePrivateComment` strictly limited to `PRIVATE_COMMENT`.
- [services/shared-profile.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/shared-profile.service.ts) — Updated `getSharedProfileMetadata` to emit strictly the two-line format with full DOB and validate optional `shareToken`; added `getSharedProfileForAnonymousToken` returning a read-only DTO with `contactDetailsVisible: false` and scoped `share-photo` URLs (zero notes, Alliance state, or owner IDs).
- [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx), [app/[unitSlug]/profile/[profileId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/%5BunitSlug%5D/profile/%5BprofileId%5D/page.tsx), and [app/vastalliance/profile/[profileId]/page.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/app/vastalliance/profile/%5BprofileId%5D/page.tsx) — Forwarded `share` query parameter to metadata and page renderers; omitted `og:site_name` and marketing text on permitted profile previews; added `robots: { index: false, follow: false, nocache: true }` and `referrer: "no-referrer"` for token URLs; added anonymous share-mode rendering and invalid/revoked link card.
- [components/seeker/ShareProfileModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.tsx) and [components/seeker/ShareProfileModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.module.css) — Removed the 4-row key-value `.metaCard`; replaced with compact two-line preview (bold `Full Name (unit)` + smaller regular-weight `YYYY-Mmm-DD`); renamed label to `Share Message`; added **Anyone can add notes** checkbox (default UNCHECKED on every open) directly above `Shareable Profile URL`, with link generation, immediate revert to normal link when unchecked, and `ConfirmModal`-backed `Revoke link` / `Revoke all` actions.
- [components/seeker/ProfileViewModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.tsx) and [components/seeker/SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx) — Added `allowPublicNotesOption` prop (defaulting to `viewerRole !== "PUBLIC"` so unauthenticated public feed dialogs hide the checkbox).
- [components/seeker/AllianceActivityPanel.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AllianceActivityPanel.tsx) and [components/seeker/AllianceActivityPanel.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AllianceActivityPanel.module.css) — Rendered anonymous notes with author **`Someone`**, submission timestamp, **Info** button opening `AnonymousNoteInfoModal`, and Delete-only action (no Edit button); added `AnonymousNoteComposer` sticky footer with hidden honeypot and non-invasive browser metadata submission.
- [components/seeker/SharedProfileClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SharedProfileClient.tsx) — Added `anonymousShareMode` / `anonymousShareToken` support hiding existing notes, Save/Hide/Edit/Contact/Share controls, and account redirects while keeping the normal profile-view modal and sticky anonymous notes footer.
- [firestore.rules](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/firestore.rules) — Added explicit `allow read, write: if false;` deny rule for `/profileShareTokens/{tokenHash}`.
- [docs/security/AUTHORIZATION_AND_SECURITY.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/security/AUTHORIZATION_AND_SECURITY.md) — Documented the simplified two-line preview policy, `profileShareTokens` capability model, revocation, anonymous note isolation, rate limiting, and privacy restrictions.
- [tests/vmv-profile-modal-photo-nav-search-share.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-profile-modal-photo-nav-search-share.test.tsx) — Updated assertions for the new two-line share preview, generated message, OG metadata, and Share Profile modal layout.

### Files Removed
None.

### Data Model, API & Security Notes
- **Token storage:** `units/{unitId}/profileShareTokens/{tokenHash}` (and `profileShareTokens/{tokenHash}` for legacy default unit `vastalliance`). Raw tokens are never persisted.
- **No fake identities:** Anonymous notes store `authorId: tokenRecord.authorUserId` purely to bind them into the link author's private notes collection, while distinguishing them with `eventType: "ANONYMOUS_PRIVATE_COMMENT"`, `isAnonymous: true`, `contributorLabel: "Someone"`, and `source: "PUBLIC_SHARE_LINK"`.
- **Rate limiting:** Enforced at two layers — ephemeral HMAC-hashed-IP sliding window (`5 / 10m` per IP+token, `15 / 1h` per IP) and atomic persisted per-token `recentSubmissionTimestamps` (`20 / 1h`) for multi-instance serverless consistency without storing IP addresses.
- **Bug caught & fixed during verification:** `buildProfileShareMetadata` initially called `formatFullBirthDate(profile.dateOfBirth)` first, which fell back to `YYYY-Mmm` on match DTOs (`"1998-07"`) and short-circuited before checking `profile.shareDateOfBirth` (`"1998-Jul-23"`). Updated to prefer any full `YYYY-Mmm-DD` candidate before falling back to `YYYY-Mmm`.
- **Secret configuration:** Uses optional `SHARE_TOKEN_SECRET` environment variable and falls back to `getSessionSecret()` (`SESSION_SECRET` / `YETVAST_SESSION_SECRET`) so no new mandatory environment variable is required to deploy.

---

## Part D — Verification

### TypeScript Typecheck (`npm.cmd run typecheck`)
- Intermediate runs caught:
  1. Duplicate `LocalFileProfileShareTokenStore` insertion during initial edit of `lib/db/local-file-db.ts` (fixed via clean single edit).
  2. Test helper calls (`createSeeker`/`createUnit` -> `resolveOrLinkOrCreateAtomic`/`createUnitAtomic`) and `SeekerUploadedFile` fixture field names (`sizeBytes` -> `fileSize`, plus required metadata fields) in `tests/vmv-share-permissions-and-anonymous-notes.test.tsx`.
- Final run (after all edits): **PASS** (`exit code 0`, zero errors).

### ESLint (`npm.cmd run lint`)
- Result: **PASS** (`exit code 0`, zero errors; pre-existing `@next/next/no-img-element` warnings only in `AddProfileForm.tsx`, `SquareFileUploader.tsx`, `UploadedFilesSection.tsx`, `SeekerOnboarding.tsx`, and `SeekerProfileView.tsx`).

### Automated Tests (`npx.cmd vitest run`)
- Full 6-suite targeted run (prior to the `SeekerUploadedFile` test fixture field fix):
  - `tests/vmv-global-ui-consolidation-not-verified.test.tsx` (9 tests) — 199ms
  - `tests/vmv-matches-redesign-linkage-hidden.test.tsx` (1 test) — 259ms
  - `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` (7 tests) — 265ms
  - `tests/vmv-share-permissions-and-anonymous-notes.test.tsx` (4 tests) — 258ms
  - `tests/vmv-seeker-experience-redesign.test.tsx` (5 tests) — 347ms
  - `tests/vmv-matches-private-profiles-unitadmin.test.tsx` (3 tests) — 471ms
  - Result: `Test Files 6 passed (6)`, `Tests 29 passed (29)`, `Duration 6.89s`, `exit code 0`.
- Re-run after `SeekerUploadedFile` fixture fix:
  - `tests/vmv-share-permissions-and-anonymous-notes.test.tsx`: `Test Files 1 passed (1)`, `Tests 4 passed (4)`, `Duration 5.89s` (tests `127ms`), `exit code 0`.

### Production Build (`npm.cmd run build`)
- Result: **PASS** (`exit code 0`, `✓ Generating static pages (33/33)`).
- Verified dynamic routes emitted:
  - `ƒ /[unitSlug]/profile/[profileId]` (308 B / 346 kB)
  - `ƒ /vastalliance/profile/[profileId]` (308 B / 346 kB)
  - `ƒ /api/profiles/[profileId]/share-links` (404 B / 106 kB)
  - `ƒ /api/profiles/[profileId]/share-links/[shareId]` (404 B / 106 kB)
  - `ƒ /api/profiles/[profileId]/share-notes` (404 B / 106 kB)
  - `ƒ /api/profiles/[profileId]/share-photo/[fileId]` (404 B / 106 kB)
  - `ƒ /api/units/[unitSlug]/profiles/[profileId]/share-links` (404 B / 106 kB)
  - `ƒ /api/units/[unitSlug]/profiles/[profileId]/share-links/[shareId]` (404 B / 106 kB)
  - `ƒ /api/units/[unitSlug]/profiles/[profileId]/share-notes` (404 B / 106 kB)
  - `ƒ /api/units/[unitSlug]/profiles/[profileId]/share-photo/[fileId]` (404 B / 106 kB)

### Status Classification
- **Implemented:** Simplified two-line share previews/messages/metadata with full DOB, simplified Share Profile modal, optional `"Anyone can add notes"` capability token model with revocation, anonymous note submission as `Someone`, self-reported device Info modal, rate limiting/honeypot/sanitization, scoped image-only photo proxy, and Firestore deny rules.
- **Tested (automated):** Typecheck (`0` errors), ESLint (`0` errors), 29/29 targeted Vitest tests passing across 6 suites (including post-edit re-run of `vmv-share-permissions-and-anonymous-notes.test.tsx`), and Next.js production build (`33/33` pages).
- **Documented:** `docs/security/AUTHORIZATION_AND_SECURITY.md` updated and this implementation record created.
- **Unverified interactively on live devices/staging:** Real WhatsApp/Telegram link-preview rendering on deployed HTTPS origin (confirming crawler omits any extra hostname/site line), live browser clipboard/native share sheet UX when toggling the checkbox, interactive anonymous note submission on mobile/desktop browsers with real User-Agent/screen/viewport/referrer headers, and Firestore security rules deployment (`firebase deploy --only firestore:rules`).

---

## Part E — Remaining Work

- **Firestore Rules Deployment:** Deploy updated `firestore.rules` (adding `/profileShareTokens/{tokenHash}`) to staging and production Firebase projects.
- **Optional Environment Variable:** Optionally configure a dedicated `SHARE_TOKEN_SECRET` in staging/production (defaults cleanly to `SESSION_SECRET` / `YETVAST_SESSION_SECRET` if unset).
- **Live Staging & Device Verification:**
  - Paste both a normal link and a `?share=...` link (including for a `PRIVATE` profile) into WhatsApp/Telegram to verify the exact two-line preview card (`Harshita Gowda (vmv1test)` / `1998-Jul-23`) with zero `Bride`/`Groom`, `DOB:`, `Unit:`, or marketing text.
  - Open the Share Profile modal interactively, verify the checkbox starts unchecked, check it, verify URL/message update, uncheck it, verify normal link returns, copy and open the public-note link in an incognito browser, submit a note, verify it appears as `Someone` with the **Info** modal under the author's Private Notes & Activity, and verify **Revoke link** / **Revoke all** immediately invalidates the link.
- **Note on Existing Test Baseline:** No unrelated suites were modified; `tests/vmv-platform.test.ts:342` (previously noted in earlier implementation records) was not touched or re-run in this task.
- **Potential Future Enhancements:** Optional expiration-date picker for public-note share links (schema already supports `expiresAt`) and per-link management list inside the Share Profile modal if authors ever need to revoke individual historical links separately rather than `Revoke link` (current session) / `Revoke all`.
