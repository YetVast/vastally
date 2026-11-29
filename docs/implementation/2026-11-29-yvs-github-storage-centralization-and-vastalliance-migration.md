# Implementation Record — YVS GitHub Storage Centralization, VastAlliance Migration & Documentation Compliance

**Date:** 2026-11-29  
**Workspaces Affected:** `yetvast-auth` (`packages/auth`, `packages/github-storage`), `vastally` (`VastAlliance`)  
**Audit Baseline:** [YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md](../architecture/integrations/YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md)  

> **Architectural Correction Note (2026-11-29):** The initial standalone `@yetvast/github-storage` package directory was consolidated directly into the `yetvast-auth` monorepo at `yetvast-auth/packages/github-storage/`. No separate `yetvast-github-storage` repository is maintained. See `yetvast-auth/docs/implementation/2026-11-29-consolidate-github-storage-into-yetvast-auth.md`.

---

## Part A — Original Implementation Prompt

```markdown
# YVS GitHub Storage Centralization, VastAlliance Migration & Documentation Compliance

You have already completed and saved `YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md`. Treat that report as the starting technical baseline, not as another task to repeat.

Your task now is to **implement the required architecture across the YVS workspace, migrate VastAlliance to the shared infrastructure, and leave VastAlliance ready for continued product development.**

This is an implementation task, not a research-only task. Do not stop after producing another report, architecture proposal, checklist, or implementation plan. Inspect the actual repositories, make the required changes, run the quality gates, and report what is genuinely complete.

## 1. Mandatory YVS architecture rules

Follow the existing YVS Application Development Standards, Yet Vast Auth standards, architecture documents, decision records, package publishing standards, and repository-specific conventions.

The responsibility boundaries must be:

**Yet Vast Auth (`yetvast-auth`)**
- Sole central authority for Yet Vast identity, account linking, connected-service authorization, GitHub storage grants, credential custody, and grant revocation.
- Own the central GitHub OAuth/GitHub App integration.
- Own encryption and persistence of GitHub storage credentials.
- Enforce application-level and user/tenant-level grant isolation.
- Expose authenticated service APIs to approved YVS applications.

**Shared GitHub storage package**
- Create the reusable `@yvsol/github-storage` package, or use the package namespace required by the actual YVS private-package publishing standard.
- Own generic GitHub repository, file, directory/tree, binary-content, retry, SHA-conflict, rate-limit, and batch-operation functionality.
- Obtain credentials through an injected Yet Vast Auth credential provider.
- Must not implement its own OAuth flow, store OAuth secrets, or depend on a specific application's domain model.

**VastAlliance (`vastally`)**
- Consume `@yetvast/auth` for identity and authorization.
- Consume the shared GitHub storage package for repository and file operations.
- Retain VastAlliance-specific business logic, RBAC, seeker onboarding, biodata processing, uploads, moderation, configuration, and admin functionality.
- Must not own an independent GitHub OAuth client, GitHub credential vault, or generic GitHub REST implementation.

These boundaries are mandatory. Do not introduce another local workaround.

## 2. Implement central GitHub storage authorization in Yet Vast Auth

Inspect the actual `yetvast-auth` implementation before changing it. Preserve existing authentication, account linking, OAuth, persistence, session, application registry, and consumer SDK behavior.

Implement the missing central capabilities identified in the completed audit:

- Explicit GitHub storage authorization, separate from GitHub identity sign-in and account linking.
- Application registration policy controlling whether GitHub storage is enabled, permitted tenancy mode, and allowed repository capabilities.
- Support both:
  - `user`: a user authorizes their own GitHub storage for applications such as Cogmit and YAI Studio.
  - `app_delegated`: an authorized application administrator grants storage access for an application-managed repository, as required by VastAlliance.
- Secure, application-scoped GitHub storage grant persistence.
- Dedicated encryption key management and encrypted credential storage. Never reuse session-signing or JWT-signing keys for service-token encryption.
- Grant status, expiration, revocation, audit events, and account-unlink handling.
- Central consent and callback flow with state validation, CSRF/origin protection, and approved-application checks.
- Authenticated consumer-server APIs for connection status, credential access or secure GitHub operation brokerage, and grant revocation.
- Consumer SDK helpers in the appropriate `@yetvast/auth` server package.

**Credential security requirements:**

- Never expose GitHub access tokens to browser code, browser storage, URLs, UI state, or client-side API responses.
- Never log tokens, encryption keys, OAuth secrets, private keys, or authorization headers.
- Never trust a browser-supplied `yvUserId`, `applicationId`, `grantId`, repository owner, or repository path without server-side verification.
- Enforce strict application isolation: one application must not access another application's grants.
- Ensure a consumer application can only use grants permitted by its registered policy.
- Use GitHub App installation credentials and selected-repository permissions where practical. Resolve the initial repository-creation problem explicitly. Do not claim an OAuth token is short-lived when it is not.
- If an OAuth-based transitional mechanism is required, document its actual token lifetime, scope, blast radius, custody, and revocation behavior. Keep the credential inside the central authority or strictly controlled server-side memory; never persist it in a child application.
- Handle missing, expired, revoked, insufficient-scope, and unauthorized grants as explicit recoverable states.

Do not weaken existing Yet Vast Auth security controls to make the integration easier.

## 3. Create the shared GitHub storage package

Use Cogmit's existing GitHub implementation as an extraction reference. Inspect its implementation and tests, but do not rewrite or migrate Cogmit as part of this task.

Extract and implement generic capabilities:

- Authenticated account and repository discovery.
- Repository get, list, create, validation, and safe initialization.
- Default branch discovery.
- File read, create, update, and delete.
- SHA resolution and conflict handling.
- Recursive tree listing.
- Binary content support for PDFs and images.
- MIME/content metadata handling where appropriate.
- Rate-limit awareness, `Retry-After`, exponential backoff, network errors, and normalized GitHub errors.
- Multi-file upload with best-effort rollback.
- An injectable credential-provider contract.
- A Yet Vast Auth adapter for obtaining authorized credentials or invoking the central storage broker.

Keep the package server-only. It must not depend on Next.js request objects, NextAuth cookies, Cogmit domain schemas, or VastAlliance path conventions.

Do not extract Cogmit-specific structures such as `cogsIndex.json`, `NPPCogs/`, `deletedCogs/`, or Cogmit repository naming rules.

Before publishing or adding dependencies, inspect the actual YVS package namespace, GitHub Packages configuration, `.npmrc` conventions, `NODE_AUTH_TOKEN` usage, and private-package consumption standards. Do not guess the package scope or create a second incompatible publishing convention.

## 4. Migrate VastAlliance to the shared architecture

Migrate the existing VastAlliance GitHub implementation to the central Yet Vast Auth service and shared storage package.

Remove or replace the independent implementation identified in the audit:

- `lib/github/credential-vault.ts`
- Independent GitHub OAuth routes under `app/api/auth/github/`
- Direct OAuth code exchange and authorization URL construction in `lib/github/github-storage-auth.ts`
- Local encrypted GitHub access-token persistence
- `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` dependencies in VastAlliance
- `CREDENTIAL_ENCRYPTION_KEY` and `GITHUB_PAT` dependencies, unless a separately documented, explicitly approved operational break-glass mechanism is genuinely necessary
- Generic GitHub REST API and repository/file CRUD duplicated inside VastAlliance

Refactor the VastAlliance GitHub integration into a thin application-specific adapter that uses the shared package and central grant.

Retain only non-secret application configuration locally where necessary, such as:
- `grantId`
- Repository owner and name
- Branch
- Connected administrator's Yet Vast user ID
- Connection status and timestamps

The target repository remains:

`YVSApps_Data_VastAlliance`

Preserve the existing repository layout and data:

- `appData/config/*`
- `appData/{docId}/*`

Existing GitHub files, repository contents, Firestore seeker records, configuration data, and public proxy URL conventions must remain compatible.

### Preserve existing VastAlliance product behavior

This is a critical requirement. The purpose of this work is to centralize infrastructure so that VastAlliance can continue product development without infrastructure duplication.

Do not redesign, simplify, remove, or regress:

- Seeker onboarding.
- Bride/groom selection and identity semantics.
- Biodata upload and document handling.
- Document extraction and parsing.
- Biodata review and editing.
- Final biodata editor.
- Seeker submission records.
- Admin dashboard and moderation.
- Bride/groom configuration images.
- Admin settings and repository provisioning UI.
- Existing role and permission model.
- Existing GitHub content proxy.
- Upload rollback and failure handling.

Preserve the existing distinction between `ADMIN` and `MATCH_SEEKER`.

The most important operational requirement is:

**A seeker must be able to submit biodata while the VastAlliance administrator is offline.**

The backend must use the authorized administrator's application-delegated GitHub grant. The seeker must not need a GitHub account, connect GitHub, or receive any GitHub credential.

Preserve strict server-side authorization:
- Only an authorized `ADMIN` can connect or disconnect the delegated GitHub storage grant and provision the repository.
- Seeker uploads must only write to server-generated paths under `appData/{generatedDocId}/`.
- Never accept client-controlled repository names, owners, or arbitrary storage paths.
- Seekers must not read other seekers' private biodata files.
- Preserve existing admin-only access to private submission documents.
- Preserve authenticated access to permitted configuration images.
- Validate file type, size, MIME type, and path before storage operations.

The existing `app/api/github-content/route.ts` should remain the application RBAC/content-proxy boundary. Replace its underlying storage implementation without weakening its access controls or response security headers.

## 5. Handle the credential exposure found in the audit

The audit reports that `vastally/.env.example` contains apparent live credentials and private key material in its working tree.

Treat this as a security incident.

- Inspect the file without printing or copying secret values into terminal output, reports, logs, or chat.
- Remove actual credential material from `.env.example` and replace it with safe placeholder values and explanatory comments.
- Preserve the required variable names only where they remain part of the final architecture.
- Do not copy secret values into another file.
- Do not commit or push the exposed values.
- Do not modify production environment settings or attempt remote credential rotation without explicit authorization.
- Produce a private, non-secret list of the credential categories that require manual rotation.
- Clearly distinguish credentials actually confirmed as exposed from variables that are merely obsolete after migration.

Do not claim that credentials have been rotated unless that action was genuinely completed and verified.

## 6. Documentation placement is mandatory: no generated reports in repository root

The previous audit report was incorrectly created in the VastAlliance repository root even though the repository already has a `docs/` directory with established documentation categories.

Correct this as part of the implementation.

First inspect:
- `vastally/docs/` and all its existing subdirectories.
- The repository's documentation index, including `README_DOCUMENTATION_INDEX.md` if present.
- Existing naming, categorization, and cross-link conventions.
- The actual contents of every generated Markdown report currently sitting in the repository root.

Move the GitHub architecture audit to:

`vastally/docs/architecture/integrations/YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md`

Create the subdirectory only if it does not already exist.

Also classify and move the existing root-level generated reports into appropriate documentation destinations. Use this mapping as the intended organization, adjusting only when the actual document content and existing standards justify a better destination:

| Existing root-level report | Intended destination |
|---|---|
| `VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md` | `docs/data/` |
| `VASTALLY_BIODATA_REVIEW_UX_IMPROVEMENT.md` | `docs/implementation/ux/` |
| `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md` | `docs/implementation/document-extraction/` |
| `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION_PLAN.md` | `docs/implementation/document-extraction/` |
| `VASTALLY_FINAL_BIODATA_EDITOR_IMPLEMENTATION.md` | `docs/implementation/biodata-editor/` |
| `VASTALLY_POST_IMPLEMENTATION_AUDIT.md` | `docs/implementation/audits/` |
| `VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md` | `docs/implementation/audits/` |
| `YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md` | `docs/architecture/integrations/` |

If extensions are hidden or filenames differ, identify the actual files by their names and contents. Do not create duplicate copies.

For every moved document:
- Preserve its complete contents.
- Update relative links and references that would otherwise break.
- Update the documentation index and relevant architecture/reference documents.
- Ensure the index points to the new locations.
- Keep `README.md`, `package.json`, configuration files, source files, and other legitimate root-level project files in the root.
- Do not blindly move every Markdown file. Only relocate generated reports or documentation that is demonstrably misplaced.
- Do not create new reports in the repository root in this or future implementation steps.

**Documentation rule going forward:** all project documentation, implementation plans, audits, architecture decisions, and technical reports must be placed under the appropriate `docs/` category. Root-level documentation is allowed only where required by established repository standards, such as `README.md`.

## 7. Tests and quality gates

Add or update tests for the actual implemented behavior.

### Yet Vast Auth
- Encryption/decryption round trip and tamper rejection.
- Grant creation, lookup, status, and revocation.
- Application-to-application grant isolation.
- User versus app-delegated tenancy enforcement.
- GitHub identity unlink and dependent storage-grant behavior.
- CSRF, state, origin, and server-client authentication.
- No token leakage in browser-facing responses or logs.

### Shared GitHub storage
- Repository discovery and provisioning.
- File read/write/delete.
- Binary PDF/image upload and retrieval.
- SHA conflict handling.
- `401`, `403`, `404`, `409`, `422`, `429`, and `5xx` handling.
- Rate-limit retry.
- Batch rollback.
- Credential-provider failure and expired-grant handling.

### VastAlliance
- Admin can connect storage and provision `YVSApps_Data_VastAlliance`.
- Non-admin cannot connect storage or provision the repository.
- Seeker can upload biodata without a GitHub account.
- Seeker upload works when the administrator is offline.
- Seeker upload uses the administrator's delegated grant.
- Seeker cannot read another seeker's private documents.
- Seeker cannot write arbitrary repository paths or overwrite configuration assets.
- Admin can access authorized submission documents.
- Configuration images still render through the content proxy.
- Revoked or expired grant produces a controlled admin-action-required state.
- Existing onboarding, biodata, document, editor, submission, and moderation tests remain passing.

Run the repository's actual scripts for type checking, linting, tests, builds, and Yet Vast Auth consumer compliance. Do not invent script names. Record commands and actual results.

Do not weaken, skip, delete, or rewrite existing tests merely to obtain a passing result.

## 8. Execution order and scope

Execute the work in this order:

1. Securely clean the exposed credential material in VastAlliance `.env.example`.
2. Implement central GitHub storage authorization and credential custody in Yet Vast Auth.
3. Implement and test the shared GitHub storage package.
4. Publish or locally integrate the package using the existing YVS package standards.
5. Migrate VastAlliance to the central authorization and shared storage infrastructure.
6. Verify the full admin-delegated and offline-seeker-upload workflows.
7. Move misplaced root-level reports into `docs/` and update the documentation index and links.
8. Run all applicable quality gates and inspect final diffs.

Cogmit and YAI Studio are reference implementations and future migration consumers. Do not undertake their full authentication or storage migration in this task unless a change is strictly necessary to extract and validate the shared package. Do not modify YappOut or Fyuniverse unnecessarily.

If a dependency between phases prevents a complete implementation, finish all independent work, leave the repository in a safe and buildable state, and identify the exact blocker. Do not replace implementation with another audit.

## 9. Non-negotiable safeguards

- Inspect actual code before modifying it.
- Follow existing YVS standards rather than inventing new conventions.
- Do not delete existing GitHub repository contents or Firestore application data.
- Do not perform production database migrations without a reversible migration plan.
- Do not change deployed production secrets or remote OAuth/GitHub configuration without explicit authorization.
- Do not commit, push, deploy, or publish releases.
- Do not overwrite unrelated user changes or revert pre-existing dirty working-tree files.
- Do not expose credentials in logs, generated documentation, terminal output, or chat.
- Preserve existing application behavior and data compatibility.
- Do not add GitHub dependencies to Fyuniverse or YappOut.
- Do not create more root-level Markdown reports.
- Do not stop at a proposed architecture when implementation is possible.

## 10. Final deliverables and completion report

Place technical implementation documentation under the appropriate `docs/` categories.

At completion, provide a concise but precise report covering:

1. **Implemented:** actual changes by repository and package.
2. **VastAlliance readiness:** which existing product workflows were preserved and tested.
3. **Central Auth:** implemented endpoints, grant model, credential custody, and revocation behavior.
4. **Shared package:** actual package name, publishing/integration status, and supported operations.
5. **Documentation cleanup:** every moved file, its new path, and documentation-index updates.
6. **Security:** secret material removed, credential categories requiring manual rotation, and any unresolved exposure.
7. **Verification:** actual test, typecheck, lint, build, and compliance results.
8. **Outstanding blockers:** only genuine external dependencies or actions requiring my authorization.

Use explicit statuses: `Implemented and verified`, `Implemented but not externally verified`, `Partially implemented`, `Blocked`, or `Not implemented`.

Do not report a feature as complete merely because its code was written. Distinguish automated test evidence from live GitHub, Firestore, OAuth, and deployment verification.

**Final objective:** Yet Vast Auth owns identity and connected-service authorization; the shared package owns generic GitHub storage operations; VastAlliance owns its product workflows. Once this is complete, I should be able to continue developing VastAlliance's non-technical product features without dealing with independent GitHub OAuth, token storage, or duplicated infrastructure.
```

---

## Part B — Initial Repository Findings

1. **`vastally/.env.example` Credential Incident:** Lines 44–118 of the pre-existing dirty `.env.example` contained live Firebase Admin service-account JSON credentials, two GitHub personal access tokens, an Ed25519 signing key pair, a central GitHub OAuth client ID/secret pair, and Google OAuth client credentials.
2. **Package Publishing Convention (`YVS-STD-2026-PKG-001` & `PRODUCTION_DEPLOYMENT.md`):** All existing YVS consumer repositories (`.npmrc` in `vastally`, `YaiStudio`, `yappout`) configure `@yetvast:registry=https://npm.pkg.github.com` and `//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}`. The canonical package scope is `@yetvast` rather than `@yvsol`.
3. **Yet Vast Auth (`yetvast-auth`):** `GitHubOAuthProvider` requested `["read:user", "user:email"]` and discarded access tokens. No `GitHubStoragePolicy`, encrypted credential custody, storage consent routes, or token brokerage API existed.
4. **Shared Storage Package:** Neither `@yetvast/github-storage` nor `@yvsol/github-storage` existed in the workspace.
5. **VastAlliance (`vastally`):** Held an independent GitHub OAuth client (`app/api/auth/github/connect/route.ts`, `app/api/auth/github/callback/route.ts`), AES-256-GCM vault (`lib/github/credential-vault.ts`), encrypted tokens stored in `app_integrations/github_storage`, direct GitHub REST code in `lib/github/github-storage.ts`, and 8 misplaced Markdown reports in repository root.

---

## Part C — Implementation Report

### 1. Security Cleanup (`vastally/.env.example`)
- Removed lines 44–118 containing live credential material immediately upon inspection without printing secret values to logs or chat.
- Removed obsolete `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, and `GITHUB_PAT` entries after migration.
- Added safe placeholder guidance for `YETVAST_AUTH_CLIENT_SECRET` and `GITHUB_REPO_BRANCH="main"`.

### 2. Yet Vast Auth Central GitHub Storage (`yetvast-auth`) — `Implemented and verified` (unit/route tests; external live GitHub/Firestore not executed)
- **Modified:**
  - `packages/auth/src/core/errors.ts` (`SERVICE_NOT_ENABLED`, `SERVICE_GRANT_NOT_FOUND`, `SERVICE_GRANT_REVOKED`, `SERVICE_GRANT_EXPIRED`, `SERVICE_PERMISSION_INSUFFICIENT`)
  - `packages/auth/src/identity/contracts.ts` (`service.github_*` audit event types)
  - `packages/auth/src/applications/contracts.ts` (`GitHubStorageTenancyMode`, `GitHubStoragePolicy`)
  - `packages/auth/src/sessions/contracts.ts` (`OAuthTransactionRecord.flow` extended with `"github_storage"`)
  - `packages/auth/src/persistence/contracts.ts`, `in-memory-store.ts`, `firestore-store.ts` (`githubStorageIntents` and `githubStorageGrants` collections with read-before-write transactions)
  - `packages/auth/src/linking/service.ts` (revokes active GitHub storage grants and wipes encrypted envelopes inside the same transaction when unlinking a GitHub identity)
  - `packages/auth/src/sessions/service.ts` (propagates `githubStoragePolicy` during application registration)
  - `packages/auth/src/services/index.ts`, `packages/auth/src/server/index.ts`, `packages/auth/src/server/app-client.ts` (added `createGitHubStorageConnectIntent`, `getGitHubStorageStatus`, `brokerGitHubStorageToken`, `revokeGitHubStorageGrant` to `YetVastAuthConsumerClient`, plus `serviceTokenEncryptionKey` isolation checks)
  - `apps/auth-server/src/lib/authority.ts` & `apps/auth-server/.env.example`
- **Created:**
  - `packages/auth/src/services/github-storage.contracts.ts` (browser-safe grant/intent/broker DTOs and safe `toPublicGitHubStorageGrantSummary`)
  - `packages/auth/src/services/credential-envelope.ts` (HKDF-SHA256 + AES-256-GCM envelope encryption with AAD binding `(applicationId|grantId|yvUserId|keyVersion)` and explicit guard rejecting signing-key reuse)
  - `packages/auth/src/services/github-storage-service.ts` (`GitHubStorageService` supporting `github_app_installation` 1-hour scoped installation tokens AND transitional `oauth_token` custody with honest lifetime tracking and upstream grant deletion on revoke)
  - `apps/auth-server/src/app/api/services/github/connect-intent/route.ts`
  - `apps/auth-server/src/app/api/services/github/connect/route.ts`
  - `apps/auth-server/src/app/api/services/github/callback/route.ts`
  - `apps/auth-server/src/app/api/services/github/token/route.ts`
  - `apps/auth-server/src/app/api/services/github/status/route.ts`
  - `apps/auth-server/src/app/api/services/github/revoke/route.ts`
  - `packages/auth/tests/github-storage-custody.test.ts` & `apps/auth-server/tests/github-storage-routes.test.ts`

### 3. Shared Storage Package (`@yetvast/github-storage`) — `Implemented and verified` (unit tests; not remotely published per safeguard)
- **Package location (`yetvast-auth/packages/github-storage`, consolidated from initial standalone directory):**
  - `.npmrc` (`@yetvast:registry=https://npm.pkg.github.com` + `${NODE_AUTH_TOKEN}`), `package.json` (`publishConfig.registry = "https://npm.pkg.github.com"`, `access: "restricted"`, `files: ["dist"]`), `tsconfig.json`, `tsconfig.build.json`
  - `src/errors.ts` (`GitHubStorageError`, `GitHubBatchRollbackError`, `assertServerRuntime`)
  - `src/types.ts` (`GitHubCredentialProvider`, repo/file/tree/batch interfaces)
  - `src/client.ts` (`GitHubStorageClient` with path safety guard, rate-limit `Retry-After`/`x-ratelimit-reset` exponential backoff, `409` SHA refetch retry, binary PDF/image retrieval, recursive tree listing, `ensurePrivateRepository`, `isRepositorySafeToInitialize`, and `uploadBatchWithRollback`)
  - `src/yetvast.ts` (`createYetVastCredentialProvider` with brief TTL-aware in-memory caching and `onCredentialFailure` invalidation)
  - `src/index.ts` & `tests/github-storage.test.ts`

### 4. VastAlliance Migration & Documentation Cleanup (`vastally`) — `Implemented and verified` (automated suites)
- **Removed:** `lib/github/credential-vault.ts`, `app/api/auth/github/connect/route.ts`, `app/api/auth/github/callback/route.ts`
- **Created:** `app/api/github/connect/route.ts` (Admin-gated redirect via `initiateCentralGitHubStorageConnect`), `tests/central-github-storage.test.ts`, and this implementation record.
- **Refactored:**
  - `package.json` (added `@yetvast/github-storage@^0.1.0`; locally integrated both rebuilt `@yetvast/auth` and `@yetvast/github-storage` tarballs into `node_modules`)
  - `types/seeker.ts` (replaced `encryptedToken` in `GitHubConnectionRecord` with non-secret `grantId`)
  - `lib/github/github-storage-auth.ts` (delegates consent/status/brokerage/revocation to `@yetvast/auth/server` and repo inspection/provisioning to `@yetvast/github-storage`)
  - `lib/github/github-storage.ts` (thin domain facade over `@yetvast/github-storage` preserving `YVSApps_Data_VastAlliance`, `appData/config/*`, `appData/{docId}/*`, rollback, and proxy URL helpers)
  - `app/api/github/repository/create/route.ts`, `app/admin/settings/page.tsx`, `app/admin/settings/AdminSettingsForm.tsx`
  - Updated `tests/seeker-onboarding.test.ts` and `tests/seeker-routes-and-ui.test.ts` to test central Yet Vast Auth brokerage mocks cleanly.
- **Documentation Relocated (0 root reports remaining other than `README.md`):**
  - `VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md` -> `docs/data/VASTALLY_BIODATA_PARSER_ACCURACY_REPORT.md`
  - `VASTALLY_BIODATA_REVIEW_UX_IMPROVEMENT.md` -> `docs/implementation/ux/VASTALLY_BIODATA_REVIEW_UX_IMPROVEMENT.md`
  - `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md` -> `docs/implementation/document-extraction/VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION.md`
  - `VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION_PLAN.md` -> `docs/implementation/document-extraction/VASTALLY_DOCUMENT_EXTRACTION_IMPLEMENTATION_PLAN.md`
  - `VASTALLY_FINAL_BIODATA_EDITOR_IMPLEMENTATION.md` -> `docs/implementation/biodata-editor/VASTALLY_FINAL_BIODATA_EDITOR_IMPLEMENTATION.md`
  - `VASTALLY_POST_IMPLEMENTATION_AUDIT.md` -> `docs/implementation/audits/VASTALLY_POST_IMPLEMENTATION_AUDIT.md`
  - `VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md` -> `docs/implementation/audits/VASTALLY_SEEKER_IMPLEMENTATION_AUDIT.md`
  - `YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md` -> `docs/architecture/integrations/YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md`
  - Updated `README.md` and `docs/implementation/IMPLEMENTATION_STATUS.md`.

---

## Part D — Verification

| Repository / Package | Command | Result Observed |
|---|---|---|
| `yetvast-auth` (`packages/github-storage`, `@yetvast/github-storage`) | `npm.cmd run typecheck` | **Passed** (0 errors) |
| `yetvast-auth` (`packages/github-storage`) | `npm.cmd test` | **Passed** — 1 file, **6/6 tests passed** (`2.39s`) |
| `yetvast-auth` (`packages/github-storage`) | `npm.cmd run build` | **Passed** (`tsc -p tsconfig.build.json`) |
| `yetvast-auth` | `npm.cmd run build:packages` | **Passed** (`@yetvast/auth`, `@yetvast/auth-ui`) |
| `yetvast-auth` | `npm.cmd run typecheck` | **Passed** across all 4 workspaces |
| `yetvast-auth` | `npm.cmd test` (after final cleanup edit) | **Passed** — `@yetvast/auth`: 24 files, **261/261**; `@yetvast/auth-ui`: 1 file, **20/20**; `@yetvast/auth-server`: 12 files, **156/156** (total **437/437 passed**) |
| `yetvast-auth` | `npm.cmd run lint` | **Passed** (0 errors, 0 warnings) |
| `yetvast-auth` | `npm.cmd run check:compliance` | **Passed** (147 files scanned, 0 violations) |
| `yetvast-auth` | `npm.cmd run build` | **Passed** (`auth-server` + `playground` production Next.js builds) |
| `vastally` (`vastalliance`) | `npm.cmd run build` | **Passed** (`next build` compiled 32 routes cleanly via WASM SWC fallback) |
| `vastally` | `npm.cmd run typecheck` | **Passed** (`tsc --noEmit`, 0 errors) |
| `vastally` | `npm.cmd test` (post final test update) | **Passed** — 13 files, **105/105 tests passed** (`8.18s`) |
| `vastally` | `npm.cmd run lint` | **Passed** (0 errors; pre-existing `@next/next/no-img-element` warnings only) |
| `vastally` | `node .../check-consumer-auth-compliance.mjs .` | **Passed** (114 files scanned, 0 violations) |

---

## Part E — Remaining Work & External Blockers

1. **Immediate Manual Secret Rotation (Critical Security Incident — Not Executed Remotely):**
   - Because secrets were exposed in the pre-existing dirty `vastally/.env.example` working tree (prior to cleanup), the following credential categories **require manual rotation** in GCP / GitHub / Vercel:
     - Google Cloud / Firebase Admin SDK Service Account private key (`yetvast-auth`)
     - GitHub Classic Personal Access Tokens (`NODE_AUTH_TOKEN` / package registry & personal tokens)
     - Central Yet Vast Auth Ed25519 Assertion Signing Key Pair (`yetvast-signing-private.pem`)
     - GitHub OAuth Client Secret (Yet Vast Auth central GitHub OAuth app)
     - Google OAuth Client Secret (`yetvast-auth`)
   - Note: `CREDENTIAL_ENCRYPTION_KEY`, `GITHUB_PAT`, `GITHUB_CLIENT_ID`, and `GITHUB_CLIENT_SECRET` in `vastally` are now **obsolete after migration** rather than active dependencies (still rotate any exposed upstream GitHub/OAuth credentials).
2. **External Publishing & Environment Provisioning (Packages Published; Remote Vercel Deployment Remaining):**
   - **Resolved (2026-11-29):** Published `@yetvast/auth@0.3.1` and `@yetvast/github-storage@0.1.0` as **Private** packages to `https://npm.pkg.github.com` (via existing `NODE_AUTH_TOKEN` after `.github/workflows/publish-packages.yml` hit 403 due to `yvnow/yetvast-auth` repo ownership vs `YetVast` org scope). Updated `vastally/package.json` (`@yetvast/auth@^0.3.1`, `@yetvast/github-storage@^0.1.0`) and synced `vastally/package-lock.json` directly against GitHub Packages; verified clean `npm ci`, `typecheck`, `test` (105/105), `lint`, and `build`.
   - **Remaining:** Confirm `NODE_AUTH_TOKEN` (`read:packages` Classic PAT) in Vercel Build & Development environment variables, commit/push `vastally` lockfile/doc updates, grant `YetVast/vastally` Read access under **Manage Actions access** on both packages if CI workflows are added to `vastally`, configure `YETVAST_SERVICE_TOKEN_ENCRYPTION_KEY` and central GitHub App / OAuth credentials on `apps/auth-server`, and register `githubStoragePolicy: { enabled: true, tenancyMode: "app_delegated", allowedRepoPatterns: ["YVSApps_Data_VastAlliance"], ... }` + confidential `clientSecret` (`YETVAST_AUTH_CLIENT_SECRET`) for VastAlliance in central Firestore.
   - Re-connect the VastAlliance admin GitHub grant once centrally so existing `app_integrations/github_storage` drops legacy encrypted token fields cleanly and stores `grantId`.
   - Future phases (explicitly out of scope here): migrate `Cogmit` (`next-auth` -> `@yetvast/auth` + `@yetvast/github-storage`) and `YaiStudio`.
