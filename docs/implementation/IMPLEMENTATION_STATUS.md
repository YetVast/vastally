# VastAlliance — Implementation Status Tracker

**Product:** VastAlliance (`vastally`)  
**Milestone:** V0 Foundation  
**Last Updated:** 2026-12-30  

---

> The rows below describe the app on the date of each change, and some files they name are gone. For the
> current state read [the UI revamp](2026-12-30-ui-revamp.md),
> [the cleanup and hardening record](2026-12-28-vmv-cleanup-and-hardening.md) and
> [the architecture](../architecture/ARCHITECTURE.md).

## Feature Matrix

| Feature | Status | Primary Files | Verification Evidence | Known Limitations |
|---|---|---|---|---|
| **Yet Vast Private Package Standard** | Tested | `.npmrc`, `package.json` | Isolated `npm view @yetvast/auth` with `${NODE_AUTH_TOKEN}`, `npm install` green | PAT required in CI/Vercel |
| **Yet Vast Auth Google Sign-In** | Tested | `lib/auth/oauth.ts`, `app/api/auth/*` | Authenticated `clientSecret` and origin-based dynamic configuration resolution (`createYetVastAuthClient`), authorize redirect, callback code exchange, session & logout tests | Confidential server mode resolves `primaryOrigin` centrally via `YETVAST_AUTH_CLIENT_SECRET`; public mode falls back to `NEXT_PUBLIC_APP_ORIGIN` |
| **Session & Identity Boundaries** | Tested | `lib/auth/session.ts` | 4 passing unit tests in `tests/auth-session.test.ts` | Host-bound `yv_alliance_session` cookie |
| **Application Roles (`ADMIN`, `MATCH_SEEKER`)** | Tested | `lib/auth/rbac.ts`, `app/adminDahsboard/page.tsx` | Tests in `tests/auth-session.test.ts` for `YETVAST_APP_ADMIN_USER_IDS` | Immutable server-only allowlist |
| **Profile ID Generator** | Tested | `lib/profile-id/generator.ts` | 7 passing unit tests in `tests/profile-id.test.ts` | Format `FIRST5YYYYmmmDDHHmmxxx`, 10 retry ceiling |
| **Flexible Bio-Data Profile Model** | Tested | `types/profile.ts`, `services/profile.service.ts` | 8 passing tests in `tests/profile-service.test.ts` | Text-only properties in V0 |
| **One-Profile-Per-Seeker Enforcement** | Tested | `services/profile.service.ts` | Server 409 rejection verified in `tests/profile-service.test.ts` | Applies to active (`!isDeleted`) profiles |
| **Profile Form UI (CSS Modules)** | Implemented | `components/profile/ProfileForm.tsx`, `ProfileForm.module.css` | Mandatory Name, label dropdown, custom label, row locking | Pure CSS Modules, No Tailwind |
| **Admin Dashboard (`/adminDahsboard`)** | Implemented | `app/adminDahsboard/page.tsx`, `components/admin/AdminDashboard.tsx` | Route `/adminDahsboard`, overview stats, listing, search, pagination | Preserves exact route spelling |
| **Moderation Actions & Audit Trail** | Tested | `services/moderation.service.ts` | 3 passing tests in `tests/moderation-service.test.ts` | Full audit history and status transitions |
| **Firestore Database Rules & Dual Persistence** | Implemented | `firestore.rules`, `lib/db/*` | Closed client rules, in-memory test fallback, Firebase Admin Firestore | Production needs GCP credentials |
| **Centralized GitHub Storage (`YVSApps_Data_VastAlliance`)** | Tested | `lib/github/github-storage-auth.ts`, `lib/github/github-storage.ts`, `app/api/github/*` | Uses `@yetvast/auth/server` (`^0.3.1`, `app_delegated`) + `@yetvast/github-storage` (`^0.1.0`); published privately to `https://npm.pkg.github.com`; clean `npm ci` + 105/105 tests passing | Requires `NODE_AUTH_TOKEN` (`read:packages` Classic PAT) in Vercel Build & Development env vars and pushing updated `package.json`/`package-lock.json` |
| **VMV Seeker Registration (`vmv_seekers`) & Unit-Bound Access** | Tested | `types/vmv-seeker.ts`, `lib/db/firestore-vmv-seeker-store.ts`, `services/vmv-seeker.service.ts`, `lib/auth/seeker-context.ts` | `25/25` test files (`173/173` tests) passing locally; verified `emailVerified` forwarding, atomic ID promotion, and cross-unit enforcement | Requires deploying `firestore.rules` + `firestore.indexes.json` and live smoke test |
| **Unified Profile Creation, Candidate Persistence & UnitAdmin Navbar** | Tested | `lib/db/firebase-registry.ts`, `lib/db/index.ts`, `lib/db/firestore-seeker-store.ts`, `services/seeker.service.ts`, `components/add-profile/AddProfileForm.tsx`, `lib/vmv/unit-pages.tsx`, `components/layout/Navbar.tsx` | Fixed silent prod in-memory fallback and `VMV_FIREBASE_*` binding; added idempotency + `unitId`/`unitSlug` ownership; removed duplicate Unit Home form; restricted UnitAdmin navbar to 3 options; `typecheck`, `test` (173/173), `lint`, `build` green | Live production deployment & Firestore verification pending |
| **VMV Seeker Experience Redesign (Multi-Profile Primary, Navbar, Editor, Profile View, Matches, Alliances & Private Notes)** | Tested | `types/alliance.ts`, `lib/db/*alliance*`, `lib/seeker/match-filters.ts`, `lib/seeker/primary-profile.ts`, `services/alliance.service.ts`, `services/seeker.service.ts`, `lib/api/seeker-experience-handlers.ts`, `components/biodata/SquareFileUploader.tsx`, `components/seeker/{SeekerProfileView,MyProfilesClient,MatchesClient,AllianceActivityPanel}.tsx`, `components/layout/Navbar.tsx`, `tests/vmv-seeker-experience-redesign.test.tsx` | `typecheck` exit `0`, `test` `27/27` files (`184/184` tests) exit `0`, `lint` exit `0` (warnings only), `build` exit `0` (`32/32` static pages) | Live Firestore deployment (`firestore.rules`), browser visual QA, and future direct messaging deferred |
| **VMV Turn 2 Redesign (Navbar Shortcuts, Matches UI & Filter Dropdown, Private Profiles & UnitAdmin Unified Dashboard)** | Tested | `components/layout/Navbar.tsx`, `components/seeker/{MatchesClient,MyProfilesClient,SeekerProfileView,AllianceActivityPanel}.tsx`, `components/add-profile/AddProfileForm.tsx`, `components/biodata/EditSeekerBiodataClient.tsx`, `components/admin/AdminDashboard.tsx`, `services/{admin-profiles,alliance,seeker,seeker-file}.service.ts`, `app/api/**/unified-profiles/**`, `app/api/**/comments/[entryId]/**`, `tests/vmv-matches-private-profiles-unitadmin.test.tsx` | `typecheck` exit `0`, `test` `28/28` files (`187/187` tests, `18.86s`) exit `0`, `lint` exit `0` (12 `@next/next/no-img-element` warnings, 0 errors), `build` exit `0` (`33/33` static pages) | Live Firestore deployment, browser visual QA, and future direct messaging deferred |
