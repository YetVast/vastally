# VMV — Sharing, Device Information, Saved Profiles, Sorting and Selective Profile Sharing

**Date:** 2026-12-25  
**Repository:** `YetVastSolutions/vastally` (VMV — Vivaha Maha Vedika / VastMatchesVerse)  
**Status:** Implemented, Typechecked, Linted, Tested (30/30 targeted tests passing across 6 suites), Built

---

## Part A — Original Implementation Prompt

```markdown
# VMV — SHARING, DEVICE INFORMATION, SAVED PROFILES, SORTING AND SELECTIVE PROFILE SHARING

Implement the following enhancements in the existing Vivaha Maha Vedika application.

Preserve the existing architecture, authentication, Firestore data model, profile visibility rules and sharing-token security. Reuse existing profile-view, Share Profile, private notes, saved profiles and modal components.

## 1. Expand device information captured with anonymous notes

Enhance the existing Note Information functionality.

Capture all reasonably available information when someone submits an anonymous note through an authorized Anyone Can Add Notes sharing link.

### Device information

Capture the following where available:

- Device category: Mobile / Tablet / Desktop.
- Device manufacturer, if reliably available.
- Device model, if reliably available.
- Device name, if explicitly exposed by the browser.
- Operating system and version.
- Browser name and version.
- Full browser User-Agent.
- Screen width and height.
- Screen pixel ratio.
- Browser viewport width and height.
- Device orientation.
- Device language.
- Available browser languages.
- Time zone.
- Touch-input support.
- Pointer type, if available.
- Color scheme preference.
- Browser platform.
- Referrer domain.
- Submission timestamp.
- IP address, captured server-side where available.

### IP address handling

- Capture the connecting IP server-side.
- Handle trusted reverse-proxy headers correctly.
- Never blindly trust arbitrary forwarded-IP headers.
- Do not expose IP addresses in the anonymous note itself.
- Display the IP only in the author's Note Information modal.
- Label it as the observed connection IP, not a verified device identity.

### MAC address and hardware identifiers

Do not attempt to collect:
- MAC addresses.
- IMEI.
- Serial numbers.
- Hardware UUIDs.
- Other inaccessible hardware identifiers.

These are not normally exposed to web applications.

Do not implement invasive browser fingerprinting or request device permissions.

### Note Information UI

Retain the existing Info button.

Display available information in organized key-value rows, grouped into:

1. Submission Information.
2. Device Information.
3. Browser Information.
4. Network Information.

Show "Not available" for unavailable values.

Clearly distinguish server-observed information from browser-reported information.

Restrict this information to the profile author.

## 2. Automatically save profiles when notes are submitted

Whenever a note is successfully submitted through an anonymous sharing link:

- Automatically add the associated profile to the original sharing author's Saved Profiles.
- If already saved, do not create a duplicate.
- Preserve existing notes and saved-profile records.
- Update the Saved Profiles UI immediately.
- Associate the note with the original author's identity and profile.

This must work even when the anonymous contributor has no Yet Vast Auth account.

## 3. Automatically save profiles when the author shares them

Whenever an authenticated profile author successfully generates or shares their own profile link:

- Automatically add that profile to the author's Saved Profiles.
- Do not create duplicate saved records.
- Perform the save operation reliably.
- Update the Saved Profiles count and UI.
- Preserve existing private notes.

Do not save a profile to another user's Saved Profiles merely because that user opens its link.

## 4. Add Sort button beside Filter in every tab

Add a Sort button immediately beside Filter in:

- Open Profiles.
- Received Interests.
- Sent Interests.
- Contacted.
- Saved Profiles.
- Hidden Profiles.

The Sort button must have consistent positioning and styling across desktop and mobile.

On clicking Sort, display a dropdown containing:

**Latest private note updated first**

Behaviour:
- Sort profiles by the latest private-note activity timestamp.
- Profiles with the newest note activity appear first.
- Profiles without notes appear afterwards.
- Use the most recent note timestamp, not the profile creation timestamp.
- Ensure the sorting is performed against the correct user's private notes.
- Do not expose another user's private note timestamps.
- Preserve other existing sorting and filtering functionality.

If no private notes exist, show the normal profile ordering.

## 5. Anyone Can Add Notes links must not require login

When a profile is shared with Anyone Can Add Notes enabled:

- Opening the link must directly display the authorized profile-view interface.
- Do not redirect the visitor to Yet Vast Auth login.
- Do not require account creation.
- Do not require an authenticated session.
- Allow anonymous visitors to view the permitted profile and submit notes.

The special sharing token must grant only:
1. Access to the specifically shared profile.
2. Permission to submit private notes to that profile under the original author's account.

It must not grant access to any other profile, account functionality, saved lists or existing private notes.

For normal sharing links, preserve existing authentication and authorization behaviour.

Revoked, expired or invalid tokens must not provide access.

## 6. Add "Add Info Items" option in Share Profile popup

Add a new option named:

**Add Info Items**

Place it inside the existing Share Profile popup.

On clicking it, open a dedicated selection modal.

### Selection modal design

Reuse the existing Profile View component for displaying profile information.

However:
- Do not display Contact, Save, Hide, Share, Edit or Delete options.
- Do not display Private Notes or Activity.
- Display profile details and photos.
- Add a checkbox on the left of every selectable detail.
- Allow users to select or deselect individual fields.
- Allow users to select or deselect complete detail sections.
- Show the number of selected items.
- Include Cancel and Apply buttons.

### Selectable information

Include all available profile fields, organized into sections:

1. Candidate Details.
2. Employment Details.
3. Education Details.
4. Family Details.
5. Contact Details.
6. Other available biodata fields.
7. Profile Photos.

Each individual key-value field must be independently selectable.

Photos must also be individually selectable.

Allow the author to select multiple photos or all photos.

Do not include internal fields such as:
- Firestore document IDs.
- Owner authentication IDs.
- Internal authorization fields.
- Moderation history.
- Private notes.
- Internal storage credentials.
- Sharing tokens.

### Applying selections

When the user clicks Apply:

- Preserve the selected fields.
- Return to the Share Profile popup.
- Display the selected items as key-value pairs below the existing two-line profile preview.
- Include the selected information in the generated share message.
- Include the selected information in the shareable profile's description where appropriate.
- Include selected photos in the shared profile experience.

The original two-line preview must always remain:

**Harshita Gowda (vmv1test)**

1998-Jul-23

The candidate name and unit name must remain bold. DOB must remain smaller and regular weight.

Selected additional fields must appear below this information.

### Shared profile rendering

When someone opens a link containing selected information:

- Render the same Profile View component.
- Display only the fields selected by the author.
- Display only the photos selected by the author.
- Preserve the normal profile-view layout.
- Do not show editing or administrative options.
- Do not expose unselected profile information through the shared-link API or its HTML response.

The selection must be stored securely and associated with the generated sharing token.

Changing the original profile must not silently grant access to newly added fields that were never selected.

### WhatsApp preview limitations

Generate profile-specific Open Graph metadata using the selected information.

Use the selected primary photo as og:image when photos have been selected.

Remember that social platforms generally support one primary preview image, even when the shared profile page contains multiple photos.

Ensure the generated metadata is server-rendered and accessible to link-preview crawlers without exposing unauthorized information.

## 7. Security and data integrity

- Keep normal sharing and special anonymous sharing permissions separate.
- Store hashes of sharing tokens, not raw tokens.
- Bind tokens to one profile, unit, author and permission scope.
- Support revocation.
- Rate-limit anonymous note submissions.
- Sanitize and validate notes.
- Prevent duplicate saved-profile records.
- Protect existing private notes.
- Protect private profiles from unauthorized access.
- Never expose authentication credentials or internal database identifiers.
- Keep device information accessible only to the appropriate profile author.

## 8. Verification

Test the following scenarios:

1. Author shares their profile: profile automatically appears in their Saved Profiles.
2. Another user opens a normal link: existing authentication rules apply.
3. Another user opens an Anyone Can Add Notes link: profile opens without login.
4. Anonymous visitor submits a note: note appears under the author's account.
5. Anonymous submission automatically saves the profile to the author's Saved Profiles.
6. Author opens Note Information: available device and network details appear.
7. Another user cannot access the note or device information.
8. Sort by Latest private note updated first works in all six tabs.
9. Add Info Items opens the selectable profile-detail interface.
10. Individual fields and photos can be selected independently.
11. Generated share message contains only selected information.
12. Shared profile displays only authorized selected information.
13. Unselected fields cannot be retrieved through the shared-link endpoint.
14. Normal sharing continues working when Anyone Can Add Notes is unchecked.
15. Revoked links no longer work.

Run TypeScript typecheck, ESLint and relevant automated tests.

Update VMV architecture and implementation documentation to reflect the new sharing permissions, metadata model, saved-profile behaviour and anonymous contribution workflow.
```

### Clarifications / Supplementary Requirements
- **IP address policy update vs previous task:** The earlier task (`2026-12-25-vmv-share-profile-ui-refinement-and-public-notes.md`) excluded IP collection completely; this prompt explicitly authorizes capturing the server-observed connecting IP strictly from trusted reverse-proxy headers (never blindly trusting arbitrary forwarded-IP headers) and displaying it **only** inside the author's Note Information modal labeled as an observed connection IP (not verified device identity).

---

## Part B — Initial Repository Findings

- Building directly on top of the earlier `profileShareTokens` capability-token implementation (`ps1.<nonce>.<hmac>` hashed via SHA-256).
- `middleware.ts` does not exist; `app/[unitSlug]/layout.tsx` does not redirect unauthenticated visitors on `?share=` links; `renderSharedProfilePage` already handled `?share=` before `if (!ctx)`.
- Gaps identified before this enhancement:
  - `AnonymousNoteDeviceMetadata` lacked device manufacturer, model, device name, screen pixel ratio, orientation, pointer type, color scheme preference, available languages, platform, and server-observed trusted-proxy IP address, and `AnonymousNoteInfoModal` rendered a single flat list instead of 4 grouped sections distinguishing **Server-observed** vs **Browser-reported**.
  - `submitAnonymousNote` did not auto-save the profile into the author's Saved Profiles; `createPublicNoteShareLink` and normal link sharing did not auto-save the profile into the author's Saved Profiles.
  - `MatchesClient` and `allianceService.listMatches` had no **Sort** button or `latest_private_note` sort option.
  - `ShareProfileModal` had no **Add Info Items** selective field/photo sharing picker, frozen token allowlist, selective Open Graph description, or `og:image` wiring.

---

## Part C — Implementation Report

### Files Created
- [lib/seeker/network-ip.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/network-ip.ts) — Server-only trusted reverse-proxy IP extractor (`extractObservedClientIp`) validating candidates with `net.isIP()`, ignoring arbitrary spoofed forwarded-IP headers unless trusted via `TRUST_PROXY_HEADERS`, `VERCEL=1`, or Cloud Run `K_SERVICE`, and reading `TRUSTED_PROXY_HOPS` from the **right** of `x-forwarded-for`.
- [lib/seeker/share-items.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/share-items.ts) — Client/server-safe catalog builder (`extractSelectableShareItems`), server-side allowlist freezer (`sanitizeAndFreezeSelectedItems`), strict projection (`buildSelectiveSharedProfileDto`), and share-message line formatter (`formatSelectedDetailsLines`).
- [components/seeker/SelectShareItemsModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SelectShareItemsModal.tsx) and [components/seeker/SelectShareItemsModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SelectShareItemsModal.module.css) — Dedicated **Add Info Items** picker modal reusing Profile View header/section conventions (no Contact/Save/Hide/Share/Edit/Delete, no Private Notes/Activity), independent checkboxes per key-value field and per photo, section Select All / Deselect All checkboxes with indeterminate state, live selected count, Cancel, and Apply.

### Files Modified
- [types/profile-share.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/profile-share.ts) — Expanded `ProfileShareScope` (`VIEW_PROFILE_AND_ADD_NOTES`, `VIEW_SELECTED_PROFILE`, `VIEW_SELECTED_PROFILE_AND_ADD_NOTES`), added `ShareSelectedItems` frozen snapshot types, and expanded `AnonymousNoteDeviceMetadata` / `AnonymousNoteClientMetadata` with all device/browser/network fields.
- [lib/seeker/device-metadata.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/device-metadata.ts) — Added reliable manufacturer/model UA parsing, pixel ratio, orientation, pointer type, color scheme preference, languages list, platform, permission-free Chromium Client Hints (`userAgentData.getHighEntropyValues(['model', 'platform'])` inside try/catch), and server-observed IP sanitization. No MAC, IMEI, serial number, hardware UUID, invasive fingerprinting, or permissions.
- [lib/db/firestore-profile-share-token-store.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/db/firestore-profile-share-token-store.ts) — Updated `normalizeLoadedToken` to preserve all 3 `ProfileShareScope` values and `selectedItems`.
- [lib/seeker/share.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/seeker/share.ts) — Appended optional selected detail lines strictly below the preserved two-line preview in `buildProfileShareText`, `buildProfileShareMessage`, and `invokeNativeProfileShare`.
- [services/profile-share.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/profile-share.service.ts):
  - Added atomic `ensureSavedInAuthorAllianceAtomic` helper preventing duplicate Saved records while preserving existing notes, hidden flags, and orientation.
  - Added `recordAuthorProfileShare` (auto-saves author's profile when sharing a normal link).
  - Updated `createPublicNoteShareLink` to accept `allowPublicNotes` and `selectedItems` (freezing against the caller's authoritative DTO so non-owners cannot freeze private contact details), mint scoped HMAC tokens, and auto-save to the author's Saved Profiles.
  - Updated `submitAnonymousNote` to reject read-only `VIEW_SELECTED_PROFILE` tokens (`403`), record server-observed IP metadata, and atomically auto-save the profile into the sharing author's Saved Profiles even when the visitor has no account.
  - Updated `getSharedPhotoContentByToken` to strictly reject unselected photos (`404 SHARE_PHOTO_NOT_SELECTED`) on selective share tokens.
- [lib/api/profile-share-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/profile-share-handlers.ts) — Passed `extractObservedClientIp(request.headers)` into `submitAnonymousNote`; supported `mode: "record_share"`, `allowPublicNotes`, and `selectedItems` on `POST .../share-links`.
- [services/shared-profile.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/shared-profile.service.ts) and [lib/vmv/unit-pages.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/vmv/unit-pages.tsx) — Applied frozen `buildSelectiveSharedProfileDto` server-side so unselected fields/photos and future profile additions never leak; emitted selected details in OG description and first selected photo as `og:image` (`twitter.card: "summary_large_image"`); forwarded `allowAnonymousNotes`, `selectiveShareMode`, and `hasSelectedContacts` to `SharedProfileClient`.
- [types/alliance.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/types/alliance.ts), [lib/api/seeker-experience-handlers.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/lib/api/seeker-experience-handlers.ts), and [services/alliance.service.ts](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/services/alliance.service.ts) — Added `MatchSortOption` (`"default" | "latest_private_note"`) sorting strictly by the authenticated caller's own `myPrivateEntries` timestamps (considering `metadata.editedAt` and `createdAt`, profiles without notes afterwards, normal order preserved when no notes exist).
- [components/seeker/AnonymousNoteInfoModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AnonymousNoteInfoModal.tsx) and [components/seeker/AnonymousNoteInfoModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AnonymousNoteInfoModal.module.css) — Reorganized into 4 grouped sections (**Submission Information**, **Device Information**, **Browser Information**, **Network Information**) with clear **Server-observed** vs **Browser-reported** badges, `"Not available"` fallbacks, and observed connection IP caveat.
- [components/seeker/ShareProfileModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.tsx) and [components/seeker/ShareProfileModal.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ShareProfileModal.module.css) — Added **Add Info Items** button, displayed selected items as key-value pairs (plus selected photo count & Edit/Clear) strictly below the preserved 2-line preview, wired `mintScopedShareLink` and `recordNormalShareAutoSave`, and dispatched `vmv:saved-profiles-changed`.
- [components/seeker/AllianceActivityPanel.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/AllianceActivityPanel.tsx) — Updated `AnonymousNoteComposer` to `await collectBrowserDeviceMetadata()`.
- [components/seeker/ProfileViewModal.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/ProfileViewModal.tsx), [components/seeker/SeekerProfileView.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SeekerProfileView.tsx), and [components/seeker/SharedProfileClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/SharedProfileClient.tsx) — Added `defaultDetailsOpen` and selective/read-only share rendering (hiding note composer when `allowAnonymousNotes === false`, displaying explicitly selected contact details read-only without action buttons).
- [components/seeker/MatchesClient.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.tsx) and [components/seeker/MatchesClient.module.css](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/components/seeker/MatchesClient.module.css) — Added **Sort** button and dropdown (`Default order`, `Latest private note updated first`) immediately beside **Filter** across all 6 tabs, plus `vmv:saved-profiles-changed` listener for immediate Saved Profiles UI/count refresh.
- [docs/architecture/ARCHITECTURE.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/architecture/ARCHITECTURE.md) and [docs/security/AUTHORIZATION_AND_SECURITY.md](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/docs/security/AUTHORIZATION_AND_SECURITY.md) — Documented scoped capability model, selective allowlists, trusted-proxy IP handling, auto-save semantics, and private-note sorting.
- [tests/vmv-share-permissions-and-anonymous-notes.test.tsx](file:///c:/Users/yviyv/yvscodes/YetVastSolutions/vastally/tests/vmv-share-permissions-and-anonymous-notes.test.tsx) — Expanded comprehensive tests covering trusted-proxy IP extraction, expanded metadata modal sections, auto-save on share & anonymous note without duplicates, sorting across all 6 tabs without cross-user leakage, `Add Info Items` selective freezing, `og:image`, post-share field isolation, read-only vs anonymous-note scopes, and photo/PDF gating.

### Files Removed
None.

### Data Model & Environment Variable Notes
- No breaking Firestore collection changes; existing `profileShareTokens` records remain valid and default cleanly to `VIEW_PROFILE_AND_ADD_NOTES` with no `selectedItems`.
- **Optional environment variables for IP observation:**
  - `TRUST_PROXY_HEADERS`: `"false"` (default when unset outside Vercel/Cloud Run), `"true"`, or comma-separated allowlist (e.g. `"cf-connecting-ip,x-real-ip,x-forwarded-for"`). Automatically trusts Vercel (`VERCEL=1`) and Cloud Run (`K_SERVICE`) headers.
  - `TRUSTED_PROXY_HOPS`: Positive integer (default `1`) specifying how many hops from the right of `x-forwarded-for` to trust.
  - `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN`: Used to construct absolute `og:image` URLs for WhatsApp/crawler previews.

---

## Part D — Verification

### TypeScript Typecheck (`npm.cmd run typecheck`)
- Result: **PASS** (`exit code 0`, zero errors).

### ESLint (`npm.cmd run lint`)
- Initial run: **PASS** (`exit code 0`, zero errors; pre-existing `@next/next/no-img-element` warnings plus one `react-hooks/exhaustive-deps` warning on `selectedDetailItems` in `ShareProfileModal.tsx`, subsequently wrapped in `useMemo` and re-verified).

### Automated Tests (`npx.cmd vitest run`)
- Full 6-suite targeted run:
  - `tests/vmv-global-ui-consolidation-not-verified.test.tsx` (9 tests) — 371ms
  - `tests/vmv-matches-redesign-linkage-hidden.test.tsx` (1 test) — 396ms
  - `tests/vmv-profile-modal-photo-nav-search-share.test.tsx` (7 tests) — 578ms
  - `tests/vmv-share-permissions-and-anonymous-notes.test.tsx` (5 tests) — 629ms
  - `tests/vmv-seeker-experience-redesign.test.tsx` (5 tests) — 529ms
  - `tests/vmv-matches-private-profiles-unitadmin.test.tsx` (3 tests) — 600ms
  - Result: `Test Files 6 passed (6)`, `Tests 30 passed (30)`, `Duration 12.66s`, `exit code 0`.

### Production Build (`npm.cmd run build`)
- Result: **PASS** (`exit code 0`, `✓ Generating static pages (33/33)`).

### Status Classification
- **Implemented:** All Sections 1–7 across expanded metadata & trusted-proxy IP handling, author auto-save on anonymous note submission and link sharing, **Sort** button (`Latest private note updated first`) across all 6 tabs, login-free `Anyone Can Add Notes` access, **Add Info Items** selective field/photo sharing with frozen server-side allowlists and `og:image`.
- **Tested (automated):** Typecheck, ESLint, 30/30 targeted Vitest tests, and Next.js production build all pass.
- **Documented:** `ARCHITECTURE.md`, `AUTHORIZATION_AND_SECURITY.md`, and this implementation record updated.
- **Unverified interactively on live devices/staging:** Live WhatsApp/Telegram `og:image` rendering (requires deployed HTTPS origin with `NEXT_PUBLIC_APP_ORIGIN` set), real-browser `userAgentData.getHighEntropyValues` & `matchMedia` reporting on iOS/Android/desktop, and proxy IP capture under the production reverse proxy configuration.

---

## Part E — Remaining Work

- **Environment Configuration (Staging/Production):**
  - Confirm `NEXT_PUBLIC_APP_ORIGIN` (or `APP_ORIGIN`) is set so `og:image` emits a full HTTPS URL for social link-preview crawlers.
  - Configure `TRUST_PROXY_HEADERS` (and `TRUSTED_PROXY_HOPS` if behind multiple proxies) if hosted outside Vercel/Cloud Run; leave unset or `"false"` otherwise so spoofed headers are ignored.
  - Deploy updated `firestore.rules` (including `/profileShareTokens/{tokenHash}`) if not yet deployed.
- **Interactive Browser & Crawler QA:**
  - Verify live WhatsApp/Telegram link preview with a selective link containing a selected primary photo (`og:image`) and selected details.
  - Verify live desktop/mobile **Sort** dropdown beside **Filter** across all 6 tabs and immediate Saved Profiles badge/list refresh after sharing a profile or receiving an anonymous note.
  - Verify **Add Info Items** checkbox toggling (individual fields, section select-all/indeterminate, photo selection, Cancel/Apply) across desktop and small mobile viewports.
