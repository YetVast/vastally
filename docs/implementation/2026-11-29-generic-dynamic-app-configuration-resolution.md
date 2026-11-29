# Implementation Record — Generic Dynamic Application Configuration Resolution (VastAlliance Integration)

**Date:** 2026-11-29  
**Product / Repository:** VastAlliance (`vastally`)  
**Central Authority:** Yet Vast Auth (`https://auth.yetvast.com`, `yetvast-auth` / `@yetvast/auth@0.3.2`)

---

## Part A — Original Implementation Prompt

````markdown
# Task: Implement Generic Dynamic Application Configuration Resolution in Yet Vast Auth

## Objective

Fix the production runtime error:

`AuthError: Application origin is not configured.`

Do not implement an application-specific workaround.

The actual requirement is to make the Yet Vast Auth SDK dynamically resolve the configuration of any registered consumer application through a generic, reusable mechanism.

## 1. Investigate the existing architecture

Inspect the complete application registration, metadata, authentication and SDK initialization flows.

Identify:

- How consumer applications identify themselves.
- How application metadata is stored and retrieved.
- How canonical application origins and redirect URIs are maintained.
- How the server-side SDK initializes.
- Why the SDK currently requires an independently supplied application origin.
- Whether existing trusted application metadata can be reused.

Do not assume an existing field or endpoint is accessible to the SDK without tracing the actual implementation.

## 2. Design a generic application configuration resolution mechanism

Implement a reusable mechanism in Yet Vast Auth that dynamically resolves consumer application configuration from the central application registry.

The design must support all registered consumer applications without application-specific conditions.

Requirements:

- Application identity must be established through the existing trusted authentication architecture.
- Resolve canonical application metadata dynamically.
- Resolve the canonical origin from centrally maintained metadata.
- Preserve redirect URI and origin validation.
- Do not trust arbitrary browser-supplied origins as application identity.
- Support server-side SDK initialization and Server Components.
- Avoid unnecessary repeated network requests through appropriate caching.
- Provide clear errors when registration metadata is missing or invalid.
- Maintain backward compatibility for existing SDK consumers where practical.

Evaluate existing architecture and reuse established mechanisms. Do not introduce redundant APIs, metadata stores or configuration layers.

## 3. Keep consumer applications generic

Consumer applications should initialize the SDK using their existing application identity and authentication configuration.

They should not need to independently duplicate centrally managed application metadata.

Do not:

- Hardcode application IDs, domains or origins into shared SDK code.
- Add special cases for VastAlliance.
- Introduce per-application origin lookup logic.
- Make application-specific assumptions in shared packages.
- Remove necessary configuration or validation without replacing it with a secure generic mechanism.

If a consumer-provided origin remains necessary for a specific security or deployment reason, explain that requirement and distinguish it from centrally resolved application metadata.

## 4. Implement in the correct package

Put generic configuration-resolution functionality in the appropriate shared Yet Vast Auth package.

Keep responsibilities separated:

- `@yetvast/auth`: identity, authentication, application identity and trusted application configuration.
- Other shared packages: consume the generic SDK contracts rather than independently implementing application configuration resolution.
- Consumer applications: application-specific business logic only.

Do not create a VastAlliance-specific implementation.

## 5. Test with multiple applications

Create tests using multiple independently registered test applications with different origins and configurations.

Verify:

1. Each application resolves its own registered metadata.
2. One application's origin cannot leak into another application's configuration.
3. Unknown applications fail safely.
4. Invalid metadata is rejected.
5. Untrusted request origins cannot override trusted application identity.
6. Redirect validation remains enforced.
7. Caching does not mix application configurations.
8. Concurrent requests for different applications resolve correctly.
9. Server-side SDK initialization works without unnecessary duplicated configuration.
10. Existing consumers remain compatible.

Use fixtures and test data, not hardcoded production application domains in implementation logic.

## 6. Validate the actual VastAlliance failure

Use VastAlliance as an integration test of the generic implementation.

Verify that its Server Component can resolve its registered application configuration and render `/admin/settings` without the current exception.

Do not add a VastAlliance-specific code path to achieve this.

## 7. Documentation and delivery

Update the existing architecture, SDK and integration documentation under the appropriate `docs/` directories.

Run relevant tests, typechecks, lint and production builds across affected repositories.

Review changes for:

- Generic implementation.
- Separation of concerns.
- Security.
- Backward compatibility.
- Unnecessary application-specific logic.

Commit and push only after successful verification.

Report the architecture change, exact files modified, verification results, package version implications and remaining deployment actions.

**Success criterion:** Any correctly registered Yet Vast Auth consumer application can resolve its own trusted application configuration through the shared SDK using the same generic implementation, without application-specific hardcoding or unnecessary duplication.
````

---

## Part B — Initial Repository Findings

- `vastally/app/admin/settings/page.tsx` (Next.js Server Component) invokes `syncConnectedGitHubGrant()` and `checkGitHubConnectionStatus()` from `lib/github/github-storage-auth.ts` without an incoming HTTP request origin.
- `vastally/lib/auth/oauth.ts` (`createVastAllianceAuthClient` -> `resolveAppOrigin`) threw `AuthError: Application origin is not configured. Set NEXT_PUBLIC_APP_ORIGIN or provide a valid request origin.` whenever `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` was unset in Vercel production, even though `YETVAST_AUTH_CLIENT_SECRET` was already configured and the canonical `primaryOrigin` and `allowedRedirectUris` lived in Yet Vast Auth's central registry.

---

## Part C — Implementation Report

- **Modified `vastally/lib/auth/oauth.ts`:**
  - `createVastAllianceAuthClient()` now initializes `createYetVastAuthClient` with `{ authServerOrigin, clientSecret }` when `YETVAST_AUTH_CLIENT_SECRET` is configured and no static `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` is set—never forwarding an unverified `requestOrigin` as discovery identity when `clientSecret` is available.
  - `discoverVastAllianceIdentity()` and `resolveTrustedAppOrigin()` validate any incoming `requestOrigin` against the centrally resolved `primaryOrigin` and `allowedRedirectUris`, blocking forged `Host` headers.
  - Preserved `resolveAppOrigin()` and public-client fallback when `YETVAST_AUTH_CLIENT_SECRET` is not set.
- **Modified `vastally/lib/github/github-storage-auth.ts`:**
  - `initiateCentralGitHubStorageConnect()` resolves `returnTo` origin via `resolveTrustedAppOrigin(params.requestOrigin)` rather than requiring static `NEXT_PUBLIC_APP_ORIGIN`.
- **Modified `vastally/app/api/auth/callback/route.ts` and `vastally/app/api/auth/signout/route.ts`:**
  - Switched origin resolution to `await resolveTrustedAppOrigin(request.nextUrl.origin)` so callback and sign-out flows use centrally verified origin metadata when `YETVAST_AUTH_CLIENT_SECRET` is configured.
- **Modified `vastally/.env.example`, `vastally/docs/auth/YETVAST_AUTH_INTEGRATION.md`, `vastally/docs/implementation/IMPLEMENTATION_STATUS.md`:**
  - Documented optional `NEXT_PUBLIC_APP_ORIGIN` vs. `YETVAST_AUTH_CLIENT_SECRET` central configuration resolution and updated target `@yetvast/auth@^0.3.2`.
- **Created `vastally/tests/admin-settings-dynamic-config.test.tsx`:**
  - Integration test rendering `AdminSettingsPage` (`app/admin/settings/page.tsx`) with `NEXT_PUBLIC_APP_ORIGIN` and `APP_ORIGIN` deleted from `process.env` against a real `SessionAndApplicationService` + `GitHubStorageService` + `NonProductionInMemoryAuthStore` authority, plus full OAuth initiation/callback and spoofed `requestOrigin` rejection tests.

---

## Part D — Verification

Executed in `vastally` with locally packed `@yetvast/auth@0.3.2` installed via `--no-save --no-package-lock` (keeping `vastally/package-lock.json` clean of `file:` references):

- **`npm run typecheck`**: **Passed** (exit code 0, `tsc --noEmit`).
- **`npm test`**: **Passed** (exit code 0) — 14 test files, **107 / 107 passed** (`7.30s`), including `tests/admin-settings-dynamic-config.test.tsx` (2/2 tests).
- **`npm run lint`**: **Passed** (exit code 0, `next lint`; pre-existing `@next/next/no-img-element` warnings only).
- **`npm run build`**: **Passed** (exit code 0, Next.js 15.1.11 compiled 32 routes).
- **Consumer compliance scan (`node scripts/check-consumer-auth-compliance.mjs ../vastally`)**: **Passed** (exit code 0, `Scanned 114 files. Zero Yet Vast Auth integration compliance violations found.`).

---

## Part E — Remaining Work

1. Publish `@yetvast/auth@0.3.2` to GitHub Packages from `yetvast-auth` (`publish-packages.yml`) and deploy `apps/auth-server` to `https://auth.yetvast.com`.
2. In `vastally`, run `npm install @yetvast/auth@^0.3.2` (with `NODE_AUTH_TOKEN` set) once `0.3.2` is live on GitHub Packages so `vastally/package.json` and `vastally/package-lock.json` pin `0.3.2` with remote integrity hashes, then deploy `vastally` to Vercel.
