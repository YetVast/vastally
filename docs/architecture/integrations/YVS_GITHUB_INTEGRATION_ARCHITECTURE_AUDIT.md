# YVS Architecture Compliance Audit & VastAlliance GitHub Integration Remediation

**Audit Scope:** Yet Vast Solutions Ecosystem (`yetvast-auth`, `Cogmit`, `YaiStudio`, `vastally`, `yappout`, `fyuniloc`)  
**Task Type:** Read-Only Architectural Audit & Migration Planning (No application code modified)  
**Target Output:** `YVS_GITHUB_INTEGRATION_ARCHITECTURE_AUDIT.md`  
**Audit Date:** 2026-11-29  

---

## Status Taxonomy Used Throughout This Report

Every component, contract, and recommendation in this document is explicitly tagged using one of five verification classifications:

| Status Tag | Meaning |
|---|---|
| **`Implemented and verified`** | Code, schema, or documentation directly inspected in local workspace files and supported by in-repo implementation/test evidence. |
| **`Implemented but not externally verified`** | Code exists locally in the repository, but live external behavior (GitHub OAuth, live GitHub REST API calls, live Cloud Firestore, or live DNS/Vercel runtime) was not executed or verified during this audit. |
| **`Partially implemented`** | Foundational interfaces, schemas, or partial integration exist, while critical end-to-end runtime capabilities are absent. |
| **`Proposed`** | Target architecture, interface contracts, security controls, or migration steps designed during this audit and not yet implemented. |
| **`Missing`** | Capability, package, endpoint, or store does not exist anywhere in the inspected workspace repositories. |

---

## 1. Executive Summary

### Core Finding

A recent implementation in **VastAlliance** (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`) introduced an independent GitHub OAuth flow (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `/api/auth/github/connect`, `/api/auth/github/callback`), a local AES-256-GCM credential vault (`lib/github/credential-vault.ts`), a Firestore token store (`app_integrations/github_storage`), and bespoke GitHub REST API wrappers (`lib/github/github-storage.ts`, `lib/github/github-storage-auth.ts`) to provision `YVSApps_Data_VastAlliance` and store seeker biodata/config images.

This violates the intended Yet Vast Solutions (YVS) shared-platform architecture (`YVS-ADS-001` / `@yetvast/auth`), which mandates three separated layers:

1. **Yet Vast Auth (`auth.yetvast.com`)** as the sole identity and connected-provider credential authority.
2. **`@yvsol/github-storage`** as the shared GitHub repository provisioning and CRUD package (extracted from Cogmit's GitHub implementation).
3. **Child applications** (`Cogmit`, `YaiStudio`, `VastAlliance`, `Yappout`, `Fyuniverse`) consuming platform auth and storage contracts rather than duplicating OAuth clients and GitHub REST logic.

### Root Cause Discovered in Ecosystem Inspection

VastAlliance's deviation did not occur in isolation — **two systemic platform gaps** forced child applications into workarounds:

1. **Gap 1 — Yet Vast Auth does not yet store, scope, or broker GitHub repository-access (`repo`) tokens:**  
   In `yetvast-auth/packages/auth/src/providers/github.ts`, `GitHubOAuthProvider` requests only `["read:user", "user:email"]` and explicitly **discards the access token** after identity lookup (line 191). While `ServicesConfigSchema` (`config/schema.ts`) models `services.github.capabilities.{repositoryRead, repositoryWrite}` and `getServiceIntegrationStatuses()` projects it, **Yet Vast Auth has no storage OAuth consent flow, no encrypted token vault in `AuthPersistenceTx`, no application-scoped storage authorization records, and no server-to-server credential/token proxy API.** **`Missing`**
2. **Gap 2 — `@yvsol/github-storage` does not exist yet:**  
   Inspection across `c:\Users\yviyv\yvscodes\YetVastSolutions\` confirms **no `@yvsol/github-storage` repository or workspace package exists**. Because of these two gaps, **three** YVS applications independently implemented GitHub OAuth + GitHub file CRUD (`Cogmit` via `next-auth` + `@octokit/rest`, `YaiStudio` via custom OAuth + `yai_vault` + `fetch`, and `vastally` by adapting `YaiStudio`'s implementation). **`Missing`**

### Critical Immediate Security Incident Discovered During Audit

- **`vastally/.env.example` contains live credentials/secrets in the current dirty working tree (`M .env.example`, lines 45–118)**, including Firebase service-account private keys, GitHub personal access tokens (`ghp_...`), Ed25519 signing keys, and Google/GitHub OAuth client secrets. **`Implemented and verified` (defect observed directly)**
- **Immediate action required (outside this read-only audit):** Purge lines 45–118 from `vastally/.env.example` before any commit and rotate every exposed credential/key immediately.

### Recommended Remediation Path

1. **Do NOT delete VastAlliance's working GitHub storage features prematurely** before central replacement capabilities exist.
2. **Phase 1 (`yetvast-auth`):** Add explicit, application-scoped **GitHub Storage Connection & Credential Custody** (separate from identity login/linking), supporting both **per-user grants** (`Cogmit`, `YAI Studio`) and **admin/tenant delegated grants** (`VastAlliance`), backed by envelope-encrypted persistence in `FirestoreAuthStore` and signed consumer server-to-server brokerage. **`Proposed`**
3. **Phase 2 (`@yvsol/github-storage`):** Extract Cogmit's generic GitHub client/retry/repo-discovery/SHA/file-CRUD primitives (combined with VastAlliance/YAI Studio's binary upload & content proxy patterns) into `@yvsol/github-storage`, strictly excluding Cogmit domain logic (`cogsIndex.json`, `NPPCogs/`, `deletedCogs/`). **`Proposed`**
4. **Phase 3 (`vastally`):** Remove `/api/auth/github/*`, `lib/github/credential-vault.ts`, `lib/github/github-storage-auth.ts`, `GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, and Firestore raw-token persistence (`app_integrations/github_storage`), replacing them with Yet Vast Auth connected-service authorization + `@yvsol/github-storage`, while preserving `YVSApps_Data_VastAlliance`, `appData/config/*`, `appData/{docId}/*`, rollback, and seeker/admin workflows. **`Proposed`**
5. **Phase 4 (`Cogmit`) & Phase 5 (`YaiStudio`, `yappout`, `fyuniloc`):** Migrate Cogmit from `next-auth` to `@yetvast/auth` + `@yvsol/github-storage`, align YAI Studio onto `@yvsol/github-storage` + Yet Vast Auth storage custody, and ensure `fyuniloc` and `yappout` remain free of unnecessary GitHub storage dependencies. **`Proposed`**

---

## 2. Existing Architecture

### Current Ecosystem Topology

Currently, YVS has **fragmented** GitHub integration across repositories:

```mermaid
flowchart TB
    subgraph Central["Yet Vast Auth (yetvast-auth) — Identity Only"]
        YVA_Auth["Google OIDC + GitHub OAuth\n(read:user, user:email — token discarded)"]
        YVA_AppReg["Application Registry + JWKS\n(DR-005 / DR-008)"]
        YVA_SvcStatus["ServicesConfigSchema.github\n(Status flag only — no token vault)"]
    end

    subgraph Cogmit["Cogmit (Independent Stack)"]
        C_NextAuth["next-auth v5 beta\n(read:user user:email repo)"]
        C_Octokit["src/lib/github.ts + @octokit/rest\n(Cookie JWT token + Cogmit domain logic)"]
    end

    subgraph YaiStudio["YAI Studio (Split Identity + Storage)"]
        Y_YVA["@yetvast/auth ^0.3.0\n(Identity Auth)"]
        Y_GHOAuth["Custom /api/auth/github/*\n(scope=repo)"]
        Y_Vault["yai_vault (AES-256-GCM + KV/Cookie)\n+ custom fetch API client"]
    end

    subgraph VastAlliance["VastAlliance (Split Identity + Copied Storage)"]
        V_YVA["@yetvast/auth ^0.3.0\n(DR-008 Identity Auth)"]
        V_GHOAuth["Copied /api/auth/github/*\n(scope=repo)"]
        V_Vault["credential-vault.ts (AES-256-GCM)\n+ Firestore app_integrations/github_storage"]
        V_GHStor["lib/github/github-storage.ts\n(fetch CRUD + proxy + rollback)"]
    end

    subgraph OtherApps["Other YVS Apps"]
        YappOut["yappout (@yetvast/auth ^0.2.0)\nIdentity only — No GitHub API"]
        Fyuni["fyuniloc (Next 16)\nNo Auth / No GitHub"]
    end

    C_NextAuth -->|"GitHub OAuth"| GH["GitHub REST API"]
    Y_GHOAuth -->|"GitHub OAuth"| GH
    V_GHOAuth -->|"GitHub OAuth"| GH
    C_Octokit --> GH
    Y_Vault --> GH
    V_GHStor --> GH
    Y_YVA --> YVA_Auth
    V_YVA --> YVA_Auth
    YappOut --> YVA_Auth
```

### Architectural Standards Baseline (`yvs-guidelines` & `yetvast-auth/docs`)

Directly observed authoritative standards:

| Document | Key Mandate | Status |
|---|---|---|
| `yetvast-auth/docs/standards/YVS_Application_Development_Standards.md` (`YVS-ADS-001` §8.2.1) | All YVS consumer apps must use `@yetvast/auth/server` (`createYetVastAuthClient`), canonical `/api/auth/callback`, dynamic origin discovery; never hardcode App IDs or hand-roll auth URLs. | **`Implemented and verified`** |
| `yetvast-auth/docs/decisions/DR-005-central-firestore-and-auth-authority.md` | Central Cloud Firestore via `firebase-admin`; Google creates persistent `YvUser`; unlinked GitHub is ephemeral (`yvUserId: null`) unless `allowEphemeralGithub: true`; never merge accounts by email. | **`Implemented and verified`** |
| `yetvast-auth/docs/decisions/DR-008-mandatory-consumer-auth-integration-contract.md` | Enforces `createYetVastAuthClient({ authServerOrigin, appOrigin })` and compliance CLI `check-consumer-auth-compliance`. | **`Implemented and verified`** |
| `yetvast-auth/docs/architecture.md` (§4) | Explicitly states: *"Encrypted storage envelope for GitHub repository API tokens (distinct from authentication sessions) remains separate and out of scope for identity authentication."* | **`Implemented and verified`** |
| `yetvast-auth/docs/VASTALLIANCE_INTEGRATION.md` | VastAlliance uses `allowEphemeralGithub: false`, `requirePersistentIdentity: true`, Google-only persistent identity. | **`Implemented and verified`** |
| `YaiStudio/docs/auth/AUTHENTICATION_AND_GITHUB_ACCESS.md` (§5) | Explicitly anticipated central gap: *"If the chosen Auth flow cannot provide GitHub API credentials/scopes, implement a separate, explicit GitHub storage authorization step."* | **`Implemented and verified`** |

---

## 3. Repository-by-Repository Implementation Audit

### 3.1 Yet Vast Auth (`yetvast-auth`)

| Capability | Current Implementation | Status |
|---|---|---|
| Central Google OIDC + JWKS + EdDSA/RS256 assertions | `packages/auth/src/providers/google.ts`, `apps/auth-server/src/app/api/oauth/*`, `apps/auth-server/src/app/api/token/route.ts` | **`Implemented and verified`** |
| Central GitHub OAuth sign-in | `GitHubOAuthProvider` (`packages/auth/src/providers/github.ts`), requests `["read:user", "user:email"]`, fetches `/user` and `/user/emails`, **discards `access_token` at line 191**. | **`Implemented and verified`** |
| Explicit GitHub account linking & unlinking | `AccountLinkingService` (`packages/auth/src/linking/service.ts`), `/api/account/link`, `/api/account/unlink` with CSRF protection, collision blocking, and last-method guard. | **`Implemented and verified`** |
| Service config schema & public projection | `ServicesConfigSchema.github` (`config/schema.ts:88-100`) defines `capabilities: { repositoryRead, repositoryWrite }`; `getServiceIntegrationStatuses` projects status. | **`Partially implemented`** |
| Encrypted GitHub storage token custody | `AuthPersistenceTx` (`persistence/contracts.ts`) has `users`, `identities`, `sessions`, `oauthTransactions`, `authCodes`, `linkingOps`, `appRegistrations`, `memberships`, `recoveryCodes`, `auditEvents` — **zero credential/vault methods**. | **`Missing`** |
| GitHub storage OAuth consent (`repo` / GitHub App) | No endpoint exists to request elevated GitHub repository permissions for a linked user or authorized admin. | **`Missing`** |
| Application-scoped GitHub token brokerage / status API | Consumer apps cannot query whether a `yvUserId` has granted GitHub storage access for their `applicationId`, nor exchange for scoped storage tokens. | **`Missing`** |
| Live Firebase / OAuth deployment verification | Docs (`threat-model.md`) note live GCP/OAuth credentials are managed externally. | **`Implemented but not externally verified`** |

**Answers to Section 3 Audit Questions (1–10):**
1. *How GitHub OAuth sign-in works:* Standard OAuth2 authorization code exchange in `GitHubOAuthProvider` (`read:user`, `user:email`), mapped via `(provider: "github", providerSubjectId: String(user.id))` in `ProviderIdentityIndex`. Yielded session is `ephemeral_github` (`yvUserId: null`) unless explicitly linked to an existing persistent `YvUser`, gated per-app by `allowEphemeralGithub`. **`Implemented and verified`**
2. *How GitHub account linking works:* Signed-in central user initiates `POST /api/account/link` with CSRF header + re-auth check; `AccountLinkingService` completes OAuth state binding and attaches immutable numeric GitHub subject ID atomically in `FirestoreAuthStore.runInTransaction`. **`Implemented and verified`**
3. *Where GitHub provider tokens are stored:* **Nowhere.** `packages/auth/src/providers/github.ts:191` explicitly comments: `// Access token is used transiently for identity lookup only and never persisted or returned.` **`Implemented and verified`**
4. *Whether tokens are encrypted at rest:* N/A — not stored. **`Missing`**
5. *Whether token expiration and revocation are handled:* Identity sessions handle expiration/revocation, **not** GitHub OAuth/GitHub App repository tokens. **`Missing`**
6. *Whether GitHub connection status is exposed through an authenticated API:* Only identity linkage (`linkedIdentities` on `/account` / assertion session) is exposed; **repository storage capability status is not**. **`Partially implemented`**
7. *Whether a consumer application can request additional GitHub repository permissions:* **No.** `ApplicationRegistration` (`applications/contracts.ts`) has `enabledProviders`, `allowEphemeralGithub`, and `requirePersistentIdentity`, with no GitHub storage permission/scope field or request endpoint. **`Missing`**
8. *Whether connected GitHub credentials can be securely used by an authorized child application without exposing raw tokens:* **No.** No proxy or server-to-server credential grant API exists. **`Missing`**
9. *Whether authorization can be scoped to a specific application and user:* Identity memberships are per-`(applicationId, yvUserId)`, but storage grants do not exist. **`Missing`**
10. *Whether disconnecting GitHub revokes or invalidates dependent application access:* `unlinkIdentity` revokes GitHub-tied identity sessions in `yetvast-auth`, but has no storage token revocation/GitHub OAuth grant deletion hook and cannot cascade storage revocation to child apps. **`Partially implemented`**

---

### 3.2 Cogmit (`Cogmit`)

| Aspect | Current Implementation | Status |
|---|---|---|
| Auth Stack | `next-auth` `^5.0.0-beta.32` (`src/auth.ts`), GitHub provider only (`AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`), **zero `@yetvast/auth` integration**. | **`Implemented but not externally verified`** |
| Requested Scopes | `AUTH_GITHUB_SCOPE = "read:user user:email repo"` (`src/constants/index.ts:159`). | **`Implemented and verified`** |
| Access Token Custody | `account.access_token` stored inside NextAuth encrypted JWT cookie (`__Secure-authjs.session-token` / `authjs.session-token`), decoded server-side by `getAccessToken()` in `src/lib/github.ts`. No separate refresh token/expiration handling observed. | **`Implemented but not externally verified`** |
| GitHub Client & Error Handling | `@octokit/rest` `^22.0.1`; custom `AuthenticationRequiredError` + `isGitHubAuthError`; exponential backoff retry on `RETRYABLE_HTTP_STATUSES` (`getFileContent` lines 155–181). | **`Implemented and verified`** |
| Repository Naming & Multi-Repo Model | `COGMIT_REPO_PRIVATE = "YVSApps_Data_Cogmit_Private"`, `COGMIT_REPO_PUBLIC = "YVSApps_Data_Cogmit_Public"`, plus published companion `COGMIT_REPO_PUBLISHED` (`reconcileArchitecture`, `publish-actions.ts`). | **`Implemented and verified`** |
| Repo Discovery & Validation | `listUserRepositories`, `detectCogmitRepository`, `validateCogmitRepository` (checks `cogsIndex.json`), `isRepositorySafeToInitialize` (checks root entries only contain safe auto-files). | **`Implemented and verified`** |
| Repo Creation & Bootstrapping | `createCogmitRepository` (`auto_init: false`), `initializeCogmitRepository`, `reconcileArchitecture` / `reconcileRepoStructure`. | **`Implemented and verified`** |
| File/Tree Operations | `getDefaultBranch`, `octokit.rest.repos.getContent` (UTF-8 base64 decode), `createOrUpdateFileContents` (with SHA fetch/pass for updates in `publish-actions.ts`), `git.getRef` + recursive `git.getTree` (`getProjects` lines 878–909). | **`Implemented and verified`** |
| Domain Coupling | Generic GitHub calls are tightly interleaved with Cogmit domain structures (`cogsIndex.json`, `projects/*/projectData.json`, `NPPCogs/`, `deletedCogs/`, `cogmits/`, `RootCogNotFoundError`). | **`Implemented and verified`** |

---

### 3.3 YAI Studio (`YaiStudio`)

| Aspect | Current Implementation | Status |
|---|---|---|
| Identity Auth | `@yetvast/auth` `^0.3.0` (`YVS_Application_Development_Standards.md` / `DR-008` pattern). | **`Implemented and verified`** |
| Independent GitHub OAuth | `/api/auth/github/connect`, `/api/auth/github/callback`, `src/lib/auth/github-storage-auth.ts` (`scope=repo`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`). | **`Implemented but not externally verified`** |
| Token Vault | `src/lib/storage/credential-vault.ts` (`yai_vault` AES-256-GCM encryption persisted in Vercel KV and/or cookie). | **`Implemented but not externally verified`** |
| GitHub REST API Client | Custom `fetch`-based `src/lib/github/api-client.ts` (no `@octokit/rest`), targets `YVSApps_Data_YaiStudio`. | **`Implemented and verified`** |
| Repo Provisioning & Status | `/api/github/connection`, `/api/github/repository/create`, `/app/(app)/github-connect/page.tsx`. | **`Implemented but not externally verified`** |

---

### 3.4 VastAlliance (`vastally`)

| Aspect | Current Implementation | Status |
|---|---|---|
| Identity Auth | Uses `@yetvast/auth` `^0.3.0` (`createYetVastAuthClient` in `lib/auth/oauth.ts`, host-bound `va_session` in `lib/auth/session.ts`, `ADMIN` / `MATCH_SEEKER` RBAC in `lib/auth/rbac.ts`). | **`Implemented and verified`** |
| Independent GitHub OAuth | **Copied YAI Studio pattern:** `lib/github/github-storage-auth.ts`, `/api/auth/github/connect`, `/api/auth/github/callback` using `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `scope=repo`, `va_gh_oauth_state` cookie. | **`Implemented but not externally verified`** |
| Credential Custody | `lib/github/credential-vault.ts` (AES-256-GCM using `CREDENTIAL_ENCRYPTION_KEY` or `SESSION_SECRET` fallback) + Firestore collection `app_integrations/github_storage` (`lib/db/firestore-github-connection-store.ts`, `in-memory-github-connection-store.ts`). Optional fallback `GITHUB_PAT`. | **`Implemented and verified`** |
| GitHub Storage Client | `lib/github/github-storage.ts` using native `fetch` (Contents API PUT/GET/DELETE, SHA lookup, rollback on multi-file upload failure, `uploadSeekerDocumentsToGitHub`, `uploadConfigImageToGitHub`, `fetchGitHubFileContent`, `getGitHubContentProxyUrl`). | **`Implemented and verified`** |
| Target Repo & Layout | Hardcoded `DATA_REPO_NAME = "YVSApps_Data_VastAlliance"`; `appData/config/*` (Bride/Groom images) and `appData/{docId}/*` (seeker biodata documents). | **`Implemented and verified`** |
| Admin UI & Seeker Upload | `app/admin/settings/AdminSettingsForm.tsx` ("Connect GitHub Account", "Create YVSApps_Data_VastAlliance", disconnect); `services/seeker-submission.service.ts` + `app/api/seeker/upload/route.ts` upload using stored **Admin** GitHub token. | **`Implemented and verified`** |
| Content Proxy | `app/api/github-content/route.ts` proxies private GitHub files (`appData/config/*` for any logged-in user; `appData/{docId}/*` strictly for `ADMIN`). | **`Implemented and verified`** |
| Unit Tests | `tests/seeker-onboarding.test.ts` (50 matches), `tests/seeker-routes-and-ui.test.ts` (35 matches), `tests/oauth-discovery.test.ts` (1 match) — mocked/in-memory unit coverage. | **`Implemented and verified`** |
| Working-Tree `.env.example` Leak | Dirty `vastally/.env.example` lines 45–118 expose raw private keys, PATs, and OAuth secrets. | **`Implemented and verified` (critical defect)** |

---

### 3.5 Other YVS Applications (`yappout`, `fyuniloc`)

| Application | Auth & GitHub Status | Compliance Assessment | Status |
|---|---|---|---|
| **YappOut (`yappout`)** | Uses `@yetvast/auth` `^0.2.0` (`src/auth/identityService.ts`) supporting persistent & optional ephemeral GitHub **identity** assertions (`authKind`, `yvUserId`); zero GitHub REST/Octokit calls. | Compliant with identity-only GitHub usage; should stay free of `@yvsol/github-storage` unless storage features are explicitly added later. Upgrade `@yetvast/auth` `^0.2.0` -> `^0.3.0+` when adopting `DR-008` compliance. | **`Implemented and verified`** |
| **Fyuniverse (`fyuniloc`)** | Next.js `16.3.5` app; zero references to `@yetvast/auth`, `github`, or `octokit`. | Must **never** acquire an unnecessary GitHub dependency. | **`Implemented and verified`** |

---

## 4. Existing OAuth Flows

### Flow Comparison

| Flow Step | Yet Vast Auth (Central Identity) | Cogmit (Standalone) | VastAlliance & YAI Studio (Storage Workaround) |
|---|---|---|---|
| **Initiation** | Consumer calls `authClient.createAuthorizeRedirect()` -> `${YETVAST_AUTH_ORIGIN}/authorize` | Client calls NextAuth `signIn("github")` -> `/api/auth/signin/github` | `GET /api/auth/github/connect` (Admin-gated in VastAlliance; user-gated in YAI Studio) |
| **OAuth App Owner** | Central `yetvast-auth` (`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`) | Independent Cogmit OAuth App (`AUTH_GITHUB_ID` / `AUTH_GITHUB_SECRET`) | Per-app OAuth App (`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`) |
| **Scopes Requested** | `["read:user", "user:email"]` | `"read:user user:email repo"` | `"repo"` (plus identity lookup via `/user`) |
| **CSRF / PKCE** | Server-verified `state` + `PKCE S256` + central `yv_auth_session` | NextAuth built-in CSRF/state | Signed/random `va_gh_oauth_state` `HttpOnly` cookie |
| **Callback Processing** | `auth-server` `/api/oauth/callback/github` -> exchanges code, fetches profile, **discards token**, issues auth code -> consumer `/api/auth/callback` | NextAuth `/api/auth/callback/github` -> stores `account.access_token` inside JWT cookie | `/api/auth/github/callback` -> exchanges code directly with `github.com/login/oauth/access_token`, verifies `/user` |
| **Credential Persistence** | None for GitHub access token | NextAuth `jwt` cookie (`__Secure-authjs.session-token`) | VastAlliance: AES-256-GCM in Firestore `app_integrations/github_storage`. YAI: `yai_vault` in KV/cookie |

### Critical Architectural Mismatch Highlighted

Notice the fundamental **tenancy difference** between Cogmit/YAI Studio and VastAlliance:
- **Per-User Model (`Cogmit`, `YAI Studio`):** User $U$ authenticates and writes to $U$'s own `YVSApps_Data_*` GitHub repo during $U$'s interactive browser session.
- **Admin-Tenant / Delegated Server Model (`VastAlliance`):** Only `ADMIN` connects their GitHub account to provision `YVSApps_Data_VastAlliance`. Later, unprivileged `MATCH_SEEKER` users submit biodata via `POST /api/seeker/upload` when the admin is **offline**; the VastAlliance backend retrieves the admin's stored GitHub credential (and serves config assets via `/api/github-content`) without exposing any token to seekers or browsers.

Any Yet Vast Auth storage architecture that only supports interactive user-session cookies (like Cogmit's NextAuth JWT) **would break VastAlliance**. Yet Vast Auth's central vault MUST support **offline/delegated server-to-server retrieval authorized per `applicationId` + `grantId`/`ownerYvUserId`**.

---

## 5. Token Custody and Security Assessment

| System | Storage Mechanism | Encryption at Rest | Key / Fallback Risk | Token Lifecycle & Revocation | Raw Token Exposure Risk |
|---|---|---|---|---|---|
| **`yetvast-auth`** | Identity tokens discarded (`providers/github.ts:191`) | N/A | N/A | Central identity unlink (`AccountLinkingService.unlinkIdentity`) does not issue GitHub token revocation. | None for GitHub API tokens (not retained). **`Implemented and verified`** |
| **`Cogmit`** | Encrypted NextAuth JWE session cookie | NextAuth `AUTH_SECRET` JWE | Cookie size/session tie; expires with session cookie; GitHub token itself has no refresh/revocation tracking. | Sign-out clears NextAuth cookie; no upstream GitHub OAuth grant revocation. | Low in browser (HttpOnly), moderate coupling (identity + repo token coupled in same JWT). **`Implemented but not externally verified`** |
| **`YaiStudio`** | `yai_vault` (`src/lib/storage/credential-vault.ts`) in Vercel KV / cookie | AES-256-GCM | Separate encryption secret (`CREDENTIAL_ENCRYPTION_KEY` / vault secret). | Per-user disconnect clears vault record; does not call GitHub grant revocation endpoint. | Server-only (`HttpOnly` / KV). **`Implemented but not externally verified`** |
| **`vastally`** | Firestore doc `app_integrations/github_storage` (`lib/db/firestore-github-connection-store.ts`) + optional `GITHUB_PAT` env fallback | AES-256-GCM (`lib/github/credential-vault.ts`) | **Risk:** Falls back to `SESSION_SECRET` if `CREDENTIAL_ENCRYPTION_KEY` is unset (violates key separation between cookie signing and DB token encryption). **CRITICAL:** Raw secrets leaked in dirty `.env.example`. | Admin disconnect removes Firestore doc, does not revoke OAuth authorization on GitHub (`DELETE /applications/{client_id}/grant`). Broad `repo` OAuth scope grants access to **all** admin private repos, not just `YVSApps_Data_VastAlliance`. | Server-only (`getGitHubContentProxyUrl` proxies bytes). **`Implemented and verified`** |

---

## 6. Existing Shared Package Availability

Inspection of `c:\Users\yviyv\yvscodes\YetVastSolutions\` directory tree and package manifests confirms:

| Package | Repository / Location | Availability | Current Scope |
|---|---|---|---|
| `@yetvast/auth` (`0.3.0`) | `yetvast-auth/packages/auth` (published via GitHub Packages) | **`Implemented and verified`** | Identity (`GoogleOAuthProvider`, identity-only `GitHubOAuthProvider`), linking, sessions, app registry, consumer SDK (`createYetVastAuthClient`), JWKS verification, compliance CLI. |
| `@yetvast/auth-ui` | `yetvast-auth/packages/auth-ui` | **`Implemented and verified`** | Reusable UI components for central Auth server. |
| **`@yvsol/github-storage`** | Referenced in audit scope (`@yvsol/github-storage`) | **`Missing`** | **Does not exist anywhere in the workspace.** Must be created as a shared private package under `@yvsol` scope (or `@yetvast` — confirm registry scope in Section 17). |

---

## 7. Cogmit Extraction Opportunities (`@yvsol/github-storage`)

Careful inspection of `Cogmit/src/lib/github.ts` (916 lines), `Cogmit/src/lib/cogmit-actions.ts`, and `Cogmit/src/lib/publish-actions.ts`, compared against `vastally/lib/github/github-storage.ts` and `YaiStudio/src/lib/github/api-client.ts`, cleanly separates **generic GitHub primitives** from **domain-specific code**:

### Extraction Matrix

| Cogmit / App Symbol & Capability | Classification | Target Package / Location | Rationale |
|---|---|---|---|
| `isHttpError`, `RETRYABLE_HTTP_STATUSES`, exponential backoff retry loop (`Cogmit/src/lib/github.ts:155-181`) | **Extract & Harden** | `@yvsol/github-storage` (`errors.ts`, `retry.ts`) | Core resilient HTTP/Octokit retry + `401`/`403`/`404`/`409`/`422`/`429` + `X-RateLimit-*` / `Retry-After` handling needed by all consumers. |
| `getAuthenticatedUser`, `getDefaultBranch`, `listUserRepositories` (`github.ts:280-287`) | **Extract** | `@yvsol/github-storage` (`repos.ts`) | Pure GitHub repo/account discovery; inject credential provider instead of reading NextAuth cookies. |
| `createRepository` (`createForAuthenticatedUser` with collision safety, `private`, `description`, `auto_init: false`) | **Extract & Generalize** | `@yvsol/github-storage` (`repos.ts`) | Parameterize `repoName`, `description`, `visibility`, removing `COGMIT_REPO_*` constants. |
| `isRepositorySafeToInitialize` (`github.ts:531-555`) | **Extract & Parameterize** | `@yvsol/github-storage` (`bootstrap.ts`) | Generic safety guard ensuring empty repos or only allowlisted dotfiles (`README.md`, `.gitignore`, `.gitkeep`, `LICENSE`) are initialized. |
| `getFileContent`, SHA resolution (`getFileSha`), `createOrUpdateFileContents` with `409` SHA conflict retry, `deleteFile`, recursive `git.getTree` listing | **Extract & Unify** | `@yvsol/github-storage` (`contents.ts`, `trees.ts`) | Needed by Cogmit (UTF-8 Markdown/JSON), YAI Studio (telemetry/workspace JSON), and VastAlliance (binary `Buffer` uploads for PDF/images + rollback). Note: `Cogmit` uses `@octokit/rest` while `YaiStudio`/`vastally` use `fetch`; `@yvsol/github-storage` should standardize on one thin HTTP/`@octokit/rest` core supporting both text and binary `Uint8Array`/`Buffer` payloads. |
| `getOctokit()` reading `next-auth/jwt` cookies (`github.ts:1-85`) | **Do NOT Extract (Replace)** | Replace with `GitHubCredentialProvider` interface | Eliminates coupling to `next-auth` cookies so central Yet Vast Auth tokens or GitHub App installation tokens work uniformly. |
| `COGMIT_REPO_PRIVATE`, `COGMIT_REPO_PUBLIC`, `COGMIT_REPO_PUBLISHED`, `FILE_COGS_INDEX`, `validateCogmitRepository`, `getCogmitDataStatus`, `reconcileArchitecture`, `initializeCogmitRepository`, `getRootCogIndexEntry`, `getProjects`, `RootCogNotFoundError`, `writePublishedCogmitMarkdown` | **Keep in Cogmit** | `Cogmit` (`src/lib/cogmit-repo.ts` / `cogmit-actions.ts`) | Pure Cogmit domain schema (`cogsIndex.json`, `NPPCogs/`, `deletedCogs/`, dual private/published architecture). Should consume `@yvsol/github-storage` primitives via composition. |
| Rollback on multi-file upload failure & MIME-safe binary content download (`vastally/lib/github/github-storage.ts`) | **Extract** | `@yvsol/github-storage` (`batch.ts` / `contents.ts`) | Useful generic `uploadFilesAtomicBestEffort` (best-effort rollback using created paths/SHAs) + `downloadFileContent` for any app storing binary assets. |

---

## 8. VastAlliance Architectural Deviations & File Classification

Every GitHub-related file in `vastally` was inspected and classified below. **No files were modified or deleted during this audit.**

| VastAlliance File | Current Role | Classification | Remediation Action |
|---|---|---|---|
| `lib/github/github-storage-auth.ts` | Independent GitHub OAuth URL builder, code exchange, `/user` check, `YVSApps_Data_VastAlliance` creation/lookup, `app_integrations/github_storage` save/disconnect, `GITHUB_PAT` fallback. | **Split: Move to Yet Vast Auth + Extract + Refactor** | Move OAuth handshake/token custody to Yet Vast Auth; move generic `getRepository`/`createRepository` to `@yvsol/github-storage`; keep a thin VastAlliance domain adapter (`ensureVastAllianceRepoProvisioned`). |
| `lib/github/credential-vault.ts` | AES-256-GCM encryption/decryption of raw GitHub tokens with `CREDENTIAL_ENCRYPTION_KEY` -> `SESSION_SECRET` fallback. | **Move to Yet Vast Auth / Remove from VastAlliance** | Token encryption at rest belongs exclusively in central `yetvast-auth` (`FirestoreAuthStore`). Remove local token vault from `vastally`. |
| `app/api/auth/github/connect/route.ts` | Admin-only endpoint generating `va_gh_oauth_state` and redirecting directly to `github.com/login/oauth/authorize`. | **Move to Yet Vast Auth / Refactor** | Replace with server redirect to Yet Vast Auth's central service-connection endpoint (`createGitHubStorageConnectRedirect` via `@yetvast/auth/server`). Remove direct GitHub OAuth authorize construction. |
| `app/api/auth/github/callback/route.ts` | Handles direct GitHub OAuth callback and stores encrypted access token in VastAlliance Firestore. | **Remove (replaced by central flow)** | Once Yet Vast Auth owns the GitHub OAuth callback, VastAlliance receives only a lightweight return/status callback (`/admin/settings?github=connected`) after central Auth stores the scoped grant. |
| `lib/db/github-connection-types.ts`, `lib/db/firestore-github-connection-store.ts`, `lib/db/in-memory-github-connection-store.ts` | Stores raw encrypted GitHub OAuth token + user metadata in `app_integrations/github_storage`. | **Refactor (Strip Token Custody)** | **Do NOT store raw GitHub tokens in VastAlliance Firestore.** Refactor to store only non-secret VastAlliance *tenant configuration metadata* (`repoOwner`, `repoName: "YVSApps_Data_VastAlliance"`, `branch`, `grantId`, `connectedByYvUserId`, `status`), or query connection status directly from Yet Vast Auth. |
| `app/api/github/connection/route.ts` | `GET` connection status / `DELETE` disconnect for Admin Settings. | **Refactor** | Delegate token status check and grant revocation to Yet Vast Auth server-to-server API while clearing local repo binding metadata. |
| `app/api/github/repository/create/route.ts` | Admin-only endpoint creating/verifying `YVSApps_Data_VastAlliance`. | **Refactor** | Keep endpoint authorization (`ADMIN` role check), delegate GitHub API call to `@yvsol/github-storage` using a credential obtained from Yet Vast Auth. |
| `lib/github/github-storage.ts` | Low-level GitHub Contents CRUD + VastAlliance path helpers (`appData/config/*`, `appData/{docId}/*`), rollback, and content fetch. | **Split: Extract + Retain Domain Helpers** | Move generic Contents PUT/GET/DELETE/SHA/rollback to `@yvsol/github-storage`. Retain `vastally`-specific path naming (`appData/config/`, `appData/{docId}/`), allowed MIME/file validation, and `getGitHubContentProxyUrl` in `vastally`. |
| `app/api/github-content/route.ts` | Secure RBAC content proxy (`appData/config/*` for authenticated users, `appData/{docId}/*` for `ADMIN` only). | **Retain (Rebind Underlying Client)** | Keep RBAC enforcement, path traversal guard, and response headers (`nosniff`, cache rules); swap internal fetcher to `@yvsol/github-storage` backed by Yet Vast Auth credential broker. |
| `app/admin/settings/AdminSettingsForm.tsx` & `app/admin/settings/page.tsx` | Admin Settings UI for Bride/Groom images + GitHub connection/repo provisioning panel. | **Retain & Refactor Link Target** | Keep UI and `ADMIN` UX; update "Connect GitHub Account" action to route through central Yet Vast Auth service-consent UI/API instead of `/api/auth/github/connect`. |
| `services/seeker-submission.service.ts` & `app/api/seeker/upload/route.ts` | Seeker biodata upload orchestration + rollback + Firestore submission record. | **Retain** | Preserve completely; relies on `lib/github/github-storage.ts` domain facade (whose internals move to `@yvsol/github-storage`). |
| `lib/auth/oauth.ts`, `lib/auth/session.ts`, `lib/auth/rbac.ts` | Already uses `@yetvast/auth/server` (`createYetVastAuthClient`), `ADMIN` / `MATCH_SEEKER` RBAC, host-bound session cookies. | **Retain** | Already compliant with `DR-008` for user identity. |
| `.env.example` | Lines 33–43 define GitHub OAuth/PAT env vars; **lines 45–118 contain live leaked credentials/keys**. | **Refactor + Immediate Security Scrub** | Remove `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, and `GITHUB_PAT` once migrated; **immediately purge lines 45–118 and rotate all exposed secrets.** |

---

## 9. Target Architecture

### Responsibility Separation

```mermaid
flowchart LR
    subgraph Browser["Browser (Admin / Seeker / Developer User)"]
        UI_Admin["Admin / User Browser\n(No GitHub tokens ever sent to browser)"]
    end

    subgraph ChildApps["Child Applications (Independent Domains & UI)"]
        VA["VastAlliance Server\n- @yetvast/auth/server identity + ADMIN RBAC\n- Seeker upload orchestration & moderation\n- Repo target: YVSApps_Data_VastAlliance\n- /api/github-content RBAC proxy"]
        COG["Cogmit Server\n- @yetvast/auth/server identity\n- cogsIndex / Projects / RootCogs domain\n- Repo target: YVSApps_Data_Cogmit_*"]
        YAI["YAI Studio Server\n- @yetvast/auth/server identity\n- Personal Intelligence domain\n- Repo target: YVSApps_Data_YaiStudio"]
        FYU["Fyuniverse / YappOut\n- @yetvast/auth/server (where auth used)\n- ZERO GitHub dependency"]
    end

    subgraph SharedPkg["@yvsol/github-storage (Pure Storage Library — No OAuth Secrets)"]
        GS_Core["Octokit/Fetch GitHub Client\n- Discovery, Create, Validate Repo\n- File/Tree CRUD, SHA Conflict Retry\n- Rate-limit & Error Normalization\n- CredentialProvider injection"]
    end

    subgraph CentralAuth["Yet Vast Auth (auth.yetvast.com) — Identity & Service Authority"]
        AuthCore["Central Identity & Linking\n- Google OIDC + GitHub Identity\n- yvUserId + AppRegistry"]
        Vault["Encrypted Service Token Vault\n(Firestore + Envelope Encryption)\n- Application-scoped GitHub Grants\n- User & Delegated App Grants\n- Revocation + Audit Log"]
    end

    UI_Admin -->|"Host-bound HttpOnly Session"| VA
    UI_Admin -->|"Interactive Consent Redirect"| AuthCore
    VA --> GS_Core
    COG --> GS_Core
    YAI --> GS_Core
    GS_Core -->|"Request Short-Lived Scoped Token\n(App-Signed JWT / Client Creds + Grant/User)"| Vault
    Vault -->|"GitHub Token Never Reaches Browser"| GS_Core
    GS_Core -->|"GitHub REST API"| GitHub["GitHub API"]
    AuthCore -->|"OAuth / GitHub App Flow\n(Single Central GitHub App/OAuth)"| GitHub
```

### Target Connect + Provision + Upload Sequence for VastAlliance (`Proposed`)

```mermaid
sequenceDiagram
    autonumber
    actor Admin as VastAlliance Admin (yvUserId)
    actor Seeker as Authenticated Seeker
    participant VA as VastAlliance Server
    participant YVA as Yet Vast Auth (auth.yetvast.com)
    participant GS as @yvsol/github-storage
    participant GH as GitHub API

    Note over Admin,YVA: Step 1: Admin authorizes VastAlliance to use Admin's GitHub storage
    Admin->>VA: Clicks "Connect GitHub Storage" (Admin Settings)
    VA->>VA: Verify ADMIN role & host session
    VA->>YVA: Signed redirect: authorize GitHub service grant\n(app_id, yvUserId=Admin, grantMode="delegated_app_tenant", targetRepo="YVSApps_Data_VastAlliance")
    YVA->>GH: Central GitHub App / OAuth consent (Admin approves)
    GH-->>YVA: Code / installation_id -> GitHub token encrypted in central Firestore vault
    YVA-->>VA: Redirect back with signed grantId confirmation (no raw token in URL)
    VA->>VA: Persist grantId + expectedRepo="YVSApps_Data_VastAlliance" in VastAlliance config (no token stored)

    Note over Admin,GH: Step 2: Admin provisions YVSApps_Data_VastAlliance
    Admin->>VA: POST /api/github/repository/create
    VA->>VA: Verify ADMIN role
    VA->>GS: ensureRepository(repo="YVSApps_Data_VastAlliance", private=true) via YetVastCredentialProvider(grantId)
    GS->>YVA: POST /api/services/github/token (App JWT + grantId + appId)
    YVA->>YVA: Validate appId ownership, grant active, audit access
    YVA-->>GS: Ephemeral/short-lived token (or installation token) held strictly in server memory
    GS->>GH: GET/POST /user/repos (create YVSApps_Data_VastAlliance)
    GH-->>VA: Verified owner/YVSApps_Data_VastAlliance

    Note over Seeker,GH: Step 3: Seeker uploads biodata while Admin is offline
    Seeker->>VA: POST /api/seeker/upload (multipart biodata files)
    VA->>VA: Verify Seeker session + file validation + create submission metadata
    VA->>GS: uploadFiles("appData/{docId}/...") using active Admin tenant grantId
    GS->>YVA: POST /api/services/github/token (App JWT + grantId)
    YVA-->>GS: Scoped GitHub token (server-to-server only)
    GS->>GH: PUT /repos/{owner}/YVSApps_Data_VastAlliance/contents/appData/{docId}/...
```

---

## 10. Required API Contracts (`Proposed`)

Because Yet Vast Auth currently discards GitHub tokens and exposes no storage credential endpoints, the following extensions to `@yetvast/auth` and `apps/auth-server` are required.

### 10.1 Application Registry Extension (`yetvast-auth/packages/auth/src/applications/contracts.ts`)

Extend `ApplicationRegistration` with an explicit service policy block (approved by Central Auth Admins during app registration/review):

```ts
export interface GitHubStoragePolicy {
  enabled: boolean;
  /** "user" = each user connects own GitHub (Cogmit/YAI); "app_delegated" = app admin grants tenant repo access (VastAlliance) */
  tenancyMode: "user" | "app_delegated";
  /** Allowed repository naming convention or exact repo name (e.g., "YVSApps_Data_VastAlliance") */
  allowedRepoPatterns?: string[];
  requiredCapabilities: {
    repositoryRead: boolean;
    repositoryWrite: boolean;
    repositoryCreate: boolean;
  };
}
```

### 10.2 Persistence Contract Extension (`AuthPersistenceTx`)

Add a dedicated `serviceGrants` / `encryptedServiceTokens` collection (e.g., `${prefix}github_storage_grants`) in `AuthPersistenceTx`:

- `grantId: string`
- `yvUserId: YvUserId` (owner who consented)
- `applicationId: ApplicationId` (application isolation boundary)
- `tenancyMode: "user" | "app_delegated"`
- `githubAccountId: string` & `githubLogin: string` (immutable numeric GitHub ID + handle)
- `authMechanism: "github_app_installation" | "oauth_token"`
- `installationId?: number` (if GitHub App)
- `encryptedTokenEnvelope: string` (AES-256-GCM / KMS envelope encrypted OAuth token or refresh token; never plaintext)
- `keyVersion: string` (for encryption key rotation)
- `scopes: string[]` / `permittedRepos?: string[]`
- `status: "ACTIVE" | "REVOKED" | "EXPIRED"`
- `expiresAt?: IsoTimestamp`
- `createdAt`, `updatedAt`, `lastUsedAt`, `revokedAt?: IsoTimestamp`, `revokedBy?: string`

### 10.3 Yet Vast Auth Server Endpoints (`apps/auth-server`)

| Endpoint | Caller | Auth & Security Controls | Purpose |
|---|---|---|---|
| `GET /api/services/github/connect` (or `/authorize/service/github`) | Browser (initiated via `@yetvast/auth/server` helper) | Active central `yv_auth_session` (or SSO hop matching requesting `yvUserId`); `state` + PKCE/CSRF; verifies `app.servicePolicies.github.enabled === true`; requires `requirePersistentIdentity` or app policy check | Initiates explicit GitHub storage consent screen on `auth.yetvast.com` clearly stating app name, requested repo capability, and tenancy mode (`personal` vs `admin-managed`). |
| `GET /api/services/github/callback` | Browser (from GitHub) | Validates central GitHub state; calls GitHub token exchange using central Auth secrets; validates `/user`; encrypts credential into central vault; audits `github_storage_grant_created` | Persists `GitHubStorageGrant` scoped strictly to `(applicationId, yvUserId)` and redirects browser back to consumer callback URL with non-secret `grantId` & status (never token). |
| `POST /api/services/github/token` | Consumer **Backend** only (server-to-server) | Requires registered `applicationId` + client authentication (`clientSecret` or asymmetric app assertion JWT) + `grantId` (or `yvUserId` for `"user"` mode). Rejects if `grant.applicationId !== callerAppId` or `grant.status !== "ACTIVE"` | Returns short-lived scoped credential (`accessToken`, `expiresAt`, `githubLogin`, `permittedRepos`) — mints fresh 1-hour installation token if using GitHub App, or decrypts/refreshes OAuth token if OAuth App. Logs audit event `github_storage_token_brokered`. |
| `GET /api/services/github/status` | Consumer Backend | App client auth + (`yvUserId` or `grantId`) | Returns `{ connected, grantId, status, githubLogin, authMechanism, repositoryCapabilities, updatedAt }` without any secret material. |
| `POST /api/services/github/revoke` | Consumer Backend or Central `/account` UI | Consumer client auth OR Central `yv_auth_session` + `verifyCsrfAndOrigin` | Marks grant `REVOKED`, deletes encrypted secret envelope, attempts upstream GitHub authorization revocation (`DELETE /applications/{client_id}/grant` or installation token invalidation), and logs `github_storage_grant_revoked`. |

> **Important Unlink Hook:** Update `AccountLinkingService.unlinkIdentity` in `yetvast-auth` so unlinking a GitHub identity prompts/cascades revocation of active `github_storage_grants` tied to that `(yvUserId, githubAccountId)` (with explicit warning if an `app_delegated` admin grant like VastAlliance would disrupt downstream uploads).

---

## 11. Required Shared Package Interfaces (`@yvsol/github-storage`)

`@yvsol/github-storage` must be **pure server-side storage infrastructure** (`assertServerRuntime()`), completely decoupled from `next-auth`, Next.js request objects, and any YVS app's OAuth client secrets. **`Missing` -> `Proposed`**

### Core Package Surface (`@yvsol/github-storage`)

```ts
/** Injected by host app using @yetvast/auth/server broker or test stub */
export interface GitHubCredentialProvider {
  getAccessToken(context?: { repository?: { owner: string; name: string } }): Promise<{
    token: string;
    ownerLogin?: string;
    expiresAt?: string;
  }>;
  onAuthFailure?(error: GitHubStorageError): Promise<void>;
}

export interface GitHubClientOptions {
  credentialProvider: GitHubCredentialProvider;
  retry?: { maxRetries?: number; initialDelayMs?: number };
  timeoutMs?: number;
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  ownerLogin: string;
  private: boolean;
  defaultBranch: string;
  updatedAt: string | null;
}

export interface CreateRepoInput {
  name: string;
  description?: string;
  private: boolean;
  autoInit?: boolean; // default false matching Cogmit
}

export interface PutFileInput {
  owner: string;
  repo: string;
  path: string;
  content: string | Uint8Array | Buffer;
  message: string;
  branch?: string;
  expectedSha?: string;
  retryOnConflict?: boolean; // fetch fresh SHA on 409 and retry when idempotent
}

export interface DeleteFileInput {
  owner: string;
  repo: string;
  path: string;
  message: string;
  branch?: string;
  sha?: string; // resolved automatically if omitted
}

export interface BatchFileItem {
  path: string;
  content: string | Uint8Array | Buffer;
  message?: string;
}
```

### Required Primitives

1. **Repository Client (`repos`)**: `getAuthenticatedAccount()`, `listRepositories()`, `getRepository(owner, repo)`, `createRepository(input)`, `getDefaultBranch(owner, repo)`, `isRepositorySafeToInitialize(owner, repo, allowedFilenames?)`, `ensureRepository(input)`.
2. **Contents & Trees (`contents`)**: `getFile(owner, repo, path, branch?)` (returns `{ buffer, sha, contentType, size } | null`), `getFileSha(...)`, `putFile(input)`, `deleteFile(input)`, `listTree(owner, repo, branch, recursive?)`, `uploadBatchWithRollback(owner, repo, branch, files)` (preserves VastAlliance's multi-file failure rollback).
3. **Error & Rate-Limit Layer (`errors`)**: Normalized `GitHubStorageError` codes (`UNAUTHORIZED`, `FORBIDDEN_OR_SCOPE_MISSING`, `NOT_FOUND`, `CONFLICT_SHA`, `RATE_LIMITED` with `resetAt`/`retryAfterMs`, `VALIDATION_FAILED`, `NETWORK_ERROR`), centralizing Cogmit's `isHttpError` / `RETRYABLE_HTTP_STATUSES` logic + rate-limit header inspection.
4. **Auth Adapter Helper (`@yvsol/github-storage/yetvast`)**: Optional thin helper `createYetVastCredentialProvider({ authClient, grantId | getGrantContext })` calling Yet Vast Auth's `POST /api/services/github/token` with short in-memory caching (respecting TTL minus clock skew buffer).

---

## 12. Data Migration Considerations

### 12.1 VastAlliance Existing Data (`YVSApps_Data_VastAlliance` & Firestore)

- **GitHub Repository Contents:** Zero breaking changes to `YVSApps_Data_VastAlliance` directory layout (`appData/config/*` for Bride/Groom images and `appData/{docId}/*` for seeker biodata submissions). Existing commits and file paths remain 100% intact.
- **Firestore Seeker & Config Collections:** Existing `seeker_submissions` / `seeker_profiles` / `vastalliance_config` documents referencing `appData/...` paths and `/api/github-content?path=...` proxy URLs require **zero schema migration**.
- **Firestore `app_integrations/github_storage`:**
  - **Currently stores:** `{ encryptedAccessToken, connectedByYvUserId, githubLogin, repoOwner, repoName, ... }`.
  - **Migration strategy:** After deploying central Yet Vast Auth storage consent, existing VastAlliance admins perform **one-time re-consent** via Yet Vast Auth's central GitHub storage flow (recommended over attempting to migrate raw legacy OAuth tokens across encryption domains, especially if moving to a GitHub App installation grant). Once re-connected, overwrite/migrate `app_integrations/github_storage` to drop `encryptedAccessToken` and store only `{ grantId, repoOwner, repoName: "YVSApps_Data_VastAlliance", branch, connectedByYvUserId, githubLogin, connectedAt }` (or transition cleanly with a dual-read grace flag during cutover, then scrub all legacy encrypted tokens).

### 12.2 Cogmit & YAI Studio Existing Data

- **Cogmit (`YVSApps_Data_Cogmit_Private`, `YVSApps_Data_Cogmit_Public`, `YVSApps_Data_Cogmit_Published`):** Repositories and internal file schemas (`cogsIndex.json`, `projects/`, `NPPCogs/`, `deletedCogs/`) remain untouched. Users must re-authenticate via Yet Vast Auth and authorize GitHub storage on first post-migration login (explicit linking if they previously used GitHub-only NextAuth — never auto-merged by email).
- **YAI Studio (`YVSApps_Data_YaiStudio`):** Repo name and Personal Intelligence file structure remain untouched. Users re-grant storage consent centrally and `yai_vault` in Vercel KV/cookies is retired.

---

## 13. Security Requirements

The target implementation MUST enforce all 13 mandatory controls:

| Requirement | Enforcement Mechanism | Status in Proposed Target |
|---|---|---|
| 1. **No raw GitHub access tokens in browser code** | Tokens reside strictly in central `yetvast-auth` encrypted vault and transient server memory of consumer backends; client components only see `{ connected, githubLogin, repoName }`; VastAlliance images/PDFs flow through `/api/github-content` RBAC proxy. | **`Proposed`** |
| 2. **No GitHub provider secrets in child app deployments** | Remove `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` from `vastally`, `Cogmit`, and `YaiStudio`. Only `yetvast-auth` holds GitHub OAuth / GitHub App credentials. | **`Proposed`** |
| 3. **No browser-supplied user ID trusted as identity** | Every consumer endpoint verifies host-bound `HttpOnly` session cookie derived from JWKS-verified `@yetvast/auth` assertion (`getSessionUser()`). | **`Implemented and verified`** (`vastally`) / **`Proposed`** (`Cogmit`) |
| 4. **Verified Yet Vast identity on every privileged backend op** | All admin/storage endpoints assert non-null `yvUserId` (persistent identity required for GitHub storage linking/delegation). | **`Proposed`** |
| 5. **Application-level authorization** | VastAlliance enforces `user.role === "ADMIN"` (`YETVAST_APP_ADMIN_USER_IDS`) for connecting GitHub storage, provisioning `YVSApps_Data_VastAlliance`, updating config images, and viewing `appData/{docId}/*`. | **`Implemented and verified`** (retain) |
| 6. **User-level authorization & app-tenant isolation** | Central `yetvast-auth` `POST /api/services/github/token` verifies `grant.applicationId === authenticatedCallingAppId`. Cogmit tokens cannot access VastAlliance grants and vice versa. | **`Proposed`** |
| 7. **Explicit GitHub storage consent** | Separate UX and consent step from identity sign-in (`DR-005` / `YaiStudio/docs/auth/AUTHENTICATION_AND_GITHUB_ACCESS.md`). Identity linking (`read:user user:email`) never silently grants `repo` writes. | **`Proposed`** |
| 8. **Least-privilege repository permissions** | Prefer **GitHub App installation tokens** scoped to **selected repositories** (`YVSApps_Data_VastAlliance`, `YVSApps_Data_YaiStudio`, `YVSApps_Data_Cogmit_*`) over account-wide OAuth `repo` scope (see Section 17 trade-off analysis). | **`Proposed`** |
| 9. **Secure token custody** | Central `yetvast-auth` encrypts tokens/refresh credentials with dedicated AES-256-GCM / KMS KEK (`YETVAST_SERVICE_TOKEN_ENCRYPTION_KEY`) strictly separate from `SESSION_SECRET` / JWT signing keys. | **`Proposed`** |
| 10. **Token expiration & revocation handling** | Handle 1h GitHub App installation token / 8h expiring user-to-server token refresh in central Auth; handle 401 invalidation by marking grant `REVOKED`/`EXPIRED` and prompting re-consent. | **`Proposed`** |
| 11. **Auditability of repository & token operations** | Record central `SecurityAuditEvent`s (`github_storage_grant_created`, `github_storage_token_brokered`, `github_storage_grant_revoked`) alongside VastAlliance's Firestore moderation/submission logs. | **`Proposed`** |
| 12. **Isolation between child applications** | Separate central grants per `applicationId`, separate GitHub data repositories per app (`YVSApps_Data_VastAlliance` vs `YVSApps_Data_Cogmit_*` vs `YVSApps_Data_YaiStudio`). | **`Proposed`** |
| 13. **No automatic account linking based solely on matching email addresses** | Preserved strictly via `yetvast-auth` `ProviderIdentityIndex` (`(provider, providerSubjectId)`) and explicit authenticated `AccountLinkingService`. | **`Implemented and verified`** |
| **Immediate Defect Remediation** | Purge leaked private keys, PATs, and OAuth secrets from dirty `vastally/.env.example` lines 45–118 and rotate every credential immediately. | **Action Required Immediately** |

---

## 14. Phased Implementation Roadmap (`Proposed`)

| Phase | Target Repo(s) | Key Deliverables | Exit Gate / Acceptance Criteria |
|---|---|---|---|
| **Phase 0 (Immediate Hotfix)** | `vastally` (ops / secrets) | Clean lines 45–118 from `vastally/.env.example`; rotate exposed Firebase SA key, GitHub PATs, EdDSA PEM, Google & GitHub OAuth secrets. | `git diff .env.example` shows zero credentials; all rotated secrets updated in Vercel/hosting vaults. |
| **Phase 1 — Central Auth Readiness** | `yetvast-auth` (`packages/auth`, `apps/auth-server`) | Add `GitHubStoragePolicy` to `ApplicationRegistration`; add `github_storage_grants` to `AuthPersistenceTx` + `FirestoreAuthStore` with dedicated envelope encryption; implement `/api/services/github/{connect,callback,token,status,revoke}`; add consumer SDK helpers (`createGitHubStorageConnectRedirect`, `brokerGitHubStorageToken`, `getGitHubStorageStatus`, `revokeGitHubStorage`); add GitHub unlink cascade. | Unit + integration + Playwright tests pass; `check:compliance` passes; security review verifies tokens never leave server boundaries. |
| **Phase 2 — Shared Package Extraction** | New package/repo `@yvsol/github-storage` | Create `@yvsol/github-storage` extracting generic repository discovery/creation/safety-check, file/tree CRUD, SHA conflict retry, rate-limit/retry, batch rollback, and `createYetVastCredentialProvider`. Zero domain constants (`cogsIndex`, `appData`). Published cleanly via private registry (following `YET_VAST_PRIVATE_PACKAGE_CONSUMPTION_STANDARD.md`). | Full Vitest unit suite mocking GitHub REST responses (`401`, `403`, `404`, `409`, `429`, binary PDFs/images, rollback) passes at high coverage. |
| **Phase 3 — VastAlliance Migration** | `vastally` | Replace `lib/github/github-storage-auth.ts` OAuth/vault flows and `/api/auth/github/*` with central Yet Vast Auth service-consent integration; rewrite `lib/github/github-storage.ts` as thin domain path/validation adapter calling `@yvsol/github-storage`; refactor `app_integrations/github_storage` to drop `encryptedAccessToken` and store `{ grantId, repoOwner, repoName, branch }` only; keep Admin UI, `YVSApps_Data_VastAlliance`, `app/api/github-content/route.ts`, seeker onboarding, rollback, and moderation untouched in behavior. | Existing 98+ Vitest tests pass + new tests verifying Admin-only provisioning, seeker offline upload via brokered token, zero local GitHub OAuth endpoints, and `check-consumer-auth-compliance` passing. |
| **Phase 4 — Cogmit Migration** | `Cogmit` | Register Cogmit in Yet Vast Auth; replace `next-auth` (`src/auth.ts`, `/api/auth/[...nextauth]`) with `@yetvast/auth/server` (`DR-008`); refactor `src/lib/github.ts` so generic GitHub operations delegate to `@yvsol/github-storage` + Yet Vast Auth `"user"`-mode grant, while preserving all Cogmit domain logic (`cogsIndex.json`, `projects/`, `NPPCogs/`, `deletedCogs/`, public/private/published repos). | End-to-end verification of Cog create/read/update/delete/publish + `check-consumer-auth-compliance` passing. |
| **Phase 5 — Other YVS Applications** | `YaiStudio`, `yappout`, `fyuniloc` | Migrate `YaiStudio` off custom `/api/auth/github/*`, `yai_vault`, and `api-client.ts` onto central Yet Vast Auth storage + `@yvsol/github-storage` (`YVSApps_Data_YaiStudio`). Audit `yappout` (upgrade `@yetvast/auth` to `DR-008` if not already; keep storage-free). Keep `fyuniloc` free of GitHub dependencies. | Workspace-wide `check-consumer-auth-compliance` pass; `fyuniloc/package.json` contains no GitHub/Octokit packages. |

---

## 15. Testing and Verification Strategy (`Proposed`)

1. **`yetvast-auth` Verification:**
   - Unit tests (`packages/auth`): AES-256-GCM envelope encrypt/decrypt round-trip + tamper rejection; cross-application grant isolation (`app-A` token request for `app-B` `grantId` -> `403`); `unlinkIdentity` revoking tied storage grants; `tenancyMode: "app_delegated"` vs `"user"` enforcement.
   - API/E2E tests (`apps/auth-server`): CSRF/origin checks on `/api/services/github/{connect,revoke}`, client credential verification on `/api/services/github/token`, zero token leakage in public/browser responses.
2. **`@yvsol/github-storage` Verification:**
   - Mocked GitHub API tests covering `404` graceful null, `409` SHA refetch retry on file update, `429` / `5xx` exponential backoff with `Retry-After`, binary PDF/PNG/JPEG base64 round-trip, `isRepositorySafeToInitialize` rejecting repos with user source code, and multi-file `uploadBatchWithRollback` cleanup verification.
3. **`vastally` Regression & Cutover Verification:**
   - Preserve all existing unit/integration suites (`tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts`, `tests/submission-service.test.ts`, `tests/moderation-service.test.ts`, `tests/oauth-discovery.test.ts`).
   - Add mock-provider tests proving: (a) Seeker uploads succeed using Admin's `grantId` via brokered token without seeker having a GitHub account; (b) Seeker cannot trigger `/api/github/repository/create`, connect storage, or read `appData/{docId}/*`; (c) disconnecting/revoking Admin's grant cleanly transitions VastAlliance status to disconnected without crashing seeker pages (returns controlled admin-action-required error).
   - Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`, and `npx check-consumer-auth-compliance .` across each modified repository.
4. **External Staging Smoke Check (`Implemented but not externally verified` until executed):**
   - Live browser test against staging `auth.yetvast.com`, staging GitHub App/OAuth sandbox, and staging Cloud Firestore confirming `YVSApps_Data_VastAlliance` creation, config image proxy rendering, and seeker upload/moderation end-to-end.

---

## 16. Environment Variable Changes (`Proposed`)

### `yetvast-auth` (`apps/auth-server/.env.example`)
- **Keep:** `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (identity OAuth — or consolidate if using GitHub App user-to-server OAuth).
- **Add:**
  - `YETVAST_GITHUB_STORAGE_APP_ID` / `YETVAST_GITHUB_STORAGE_CLIENT_ID` / `YETVAST_GITHUB_STORAGE_CLIENT_SECRET` / `YETVAST_GITHUB_STORAGE_PRIVATE_KEY` (if GitHub App chosen for fine-grained repo scoping; keep distinct from identity OAuth if separate apps are used).
  - `YETVAST_SERVICE_TOKEN_ENCRYPTION_KEY` (32+ byte base64/hex key dedicated exclusively to encrypting stored service tokens in Firestore — never reuse `YETVAST_SESSION_SIGNING_SECRET` or `YETVAST_SIGNING_PRIVATE_KEY`).
  - `YETVAST_SERVICE_TOKEN_KEY_VERSION` (for envelope key rotation).

### `vastally` (`.env.example`)
- **Keep:** `YETVAST_AUTH_ORIGIN`, `YETVAST_APP_ADMIN_USER_IDS`, `SESSION_SECRET`, `NEXT_PUBLIC_APP_ORIGIN`, `FIREBASE_*`, `NODE_AUTH_TOKEN` (for `@yetvast/*` and `@yvsol/*` private npm install), `GITHUB_REPO_BRANCH="main"`.
- **Add (if required by registered confidential consumer client):** `YETVAST_AUTH_CLIENT_SECRET` (server-side consumer credential to call `yetvast-auth` `POST /api/services/github/token` and `POST /api/token`).
- **Remove (after Phase 3 cutover):**
  - `GITHUB_CLIENT_ID`
  - `GITHUB_CLIENT_SECRET`
  - `CREDENTIAL_ENCRYPTION_KEY`
  - `GITHUB_PAT` (unless an explicit ops-only emergency break-glass flag is retained with written justification; strongly recommend removal in production)
- **Immediate Security Cleanup:** Purge lines 45–118 containing pasted live secrets from `vastally/.env.example`.

### `Cogmit` (`.env.example`)
- **Add:** `YETVAST_AUTH_ORIGIN`, `NEXT_PUBLIC_APP_ORIGIN`, `YETVAST_AUTH_CLIENT_SECRET` (if confidential), `NODE_AUTH_TOKEN`.
- **Remove (after Phase 4 cutover):** `AUTH_SECRET` (replace with `SESSION_SECRET` / Yet Vast Auth consumer session secret), `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`, `ALLOWED_GITHUB_USERS` (if managed via `@yetvast/auth` allowlists/registration).

### `YaiStudio` (`.env.example`)
- **Remove (after Phase 5 cutover):** `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `yai_vault` encryption key env vars (retaining Yet Vast Auth vars and `NODE_AUTH_TOKEN`).

---

## 17. Risks & Unresolved Architectural Decisions

### Decision 1: GitHub App (Fine-Grained Repo Selection) vs. GitHub OAuth App (`repo` Scope) — Trade-off Analysis

| Dimension | Option A: GitHub OAuth App (`repo` scope — current workaround) | Option B: GitHub App (User-to-Server + Installation Selection) — **Recommended Target** |
|---|---|---|
| **Least Privilege** | **Poor:** `repo` grants read/write access to **every** private repository owned by the user/admin (source code, unrelated company repos). GitHub offers no single-repo scope for classic OAuth Apps. | **Strong:** Users/Admins can install the YVS GitHub App onto **only** `YVSApps_Data_VastAlliance` (or `YVSApps_Data_Cogmit_*`), preventing access to unrelated private repos. |
| **Repo Creation Catch** | Classic `repo` scope can immediately call `POST /user/repos` to create `YVSApps_Data_*` seamlessly on first run. | Installing a GitHub App on *"Only select repositories"* requires the repo to **exist first** or requires granting the GitHub App `Administration: Write` + User-to-Server token to create a repo, OR granting *"All repositories"* initially (defeating repo restriction) vs guiding repo creation / requesting elevated installation scope only at provisioning time. |
| **Token Expiration** | Non-expiring unless revoked (high blast radius if leaked, zero rotation). | Short-lived 1-hour installation tokens / expiring user tokens with refresh tokens (much lower blast radius, slightly higher central refresh complexity). |
| **Multi-App Isolation** | Single OAuth App shared centrally means central Auth enforces isolation logically via `applicationId` grants in Firestore. | Central Auth can register **one GitHub App per trust boundary** or enforce installation-to-repo policy (`allowedRepoPatterns`) centrally. |

**Recommendation:** Do **not** blindly force an immediate big-bang switch to a GitHub App during Phase 1 without validating the repository-creation UX (`YVSApps_Data_VastAlliance` does not exist prior to initial admin onboarding). Design `yetvast-auth`'s token vault contract (`authMechanism: "github_app_installation" | "oauth_token"`) to support **both**, start Phase 1–3 with centrally governed OAuth/GitHub App in `yetvast-auth` (removing secrets from child apps immediately), and migrate to GitHub App fine-grained installation permissions once the repo-creation + installation UX is validated.

### Decision 2: Per-User vs. Admin-Delegated Tenancy Security Boundary
- **Risk:** In VastAlliance, seekers trigger backend writes using an Admin's GitHub grant. If a seeker compromises upload input validation or path generation, they could overwrite `appData/config/*` or arbitrary repo files.
- **Mitigation:** VastAlliance's `lib/github/github-storage.ts` + `@yvsol/github-storage` must strictly constrain seeker writes to `appData/{generatedServerDocId}/...`, enforce file size/MIME allowlists, and never accept client-supplied repo owners, repo names, or target paths.

### Decision 3: Package Registry Scope Naming (`@yvsol` vs `@yetvast`)
- **`yetvast-auth` uses `@yetvast/*`** (`@yetvast/auth`, `@yetvast/auth-ui` published to `https://npm.pkg.github.com` under `yetvast`), whereas the audit brief specifies **`@yvsol/github-storage`**. Verify GitHub Packages org namespace (`yetvast` vs `yetvastsolutions` vs `@yvsol`) and `.npmrc` mapping (`NODE_AUTH_TOKEN`) before publishing Phase 2 so CI/Vercel builds resolve `@yvsol/github-storage` seamlessly alongside `@yetvast/auth`.

### Decision 4: Existing Leaked Secrets in `vastally/.env.example`
- **Risk:** Active secrets in the workspace file `vastally/.env.example` risk accidental git commit/push and unauthorized access to Firebase, GitHub Packages/repos, and OAuth clients.
- **Action:** Must be cleaned and rotated **immediately** as Phase 0.

---

## 18. Exact Files Requiring Modification in Each Repository

*(Read-only audit — none of these files have been modified yet.)*

### 18.1 `yetvast-auth` (`c:\Users\yviyv\yvscodes\YetVastSolutions\yetvast-auth`)

| Action | File | Purpose |
|---|---|---|
| **Modify** | `packages/auth/src/applications/contracts.ts` | Add `GitHubStoragePolicy` (`tenancyMode`, `allowedRepoPatterns`, capabilities) to `ApplicationRegistration`. |
| **Modify** | `packages/auth/src/persistence/contracts.ts` | Add `GitHubStorageGrantRecord` CRUD methods to `AuthPersistenceTx`. |
| **Modify** | `packages/auth/src/persistence/firestore-store.ts` & `in-memory-store` | Implement `${prefix}github_storage_grants` persistence with read-before-write transactions. |
| **Create** | `packages/auth/src/services/github-storage-broker.ts` & `crypto-envelope.ts` | Envelope encryption (`YETVAST_SERVICE_TOKEN_ENCRYPTION_KEY`), grant issuance, app-scoped token brokerage, and revocation logic. |
| **Modify** | `packages/auth/src/linking/service.ts` | Hook `unlinkIdentity` to revoke dependent GitHub storage grants safely. |
| **Modify** | `packages/auth/src/server/app-client.ts` & `packages/auth/src/server/index.ts` | Export consumer SDK methods (`createGitHubStorageConnectRedirect`, `brokerGitHubStorageToken`, `getGitHubStorageStatus`, `revokeGitHubStorage`). |
| **Create** | `apps/auth-server/src/app/api/services/github/{connect,callback,token,status,revoke}/route.ts` | HTTP endpoints enforcing CSRF/Origin, central session, client authentication, and audit logging. |
| **Modify** | `apps/auth-server/.env.example` | Document `YETVAST_SERVICE_TOKEN_ENCRYPTION_KEY` and GitHub storage app/OAuth config. |

### 18.2 New Package: `@yvsol/github-storage`

| Action | File | Purpose |
|---|---|---|
| **Create** | `package.json`, `tsconfig.json`, `src/index.ts` | Package boundary, server-runtime guard, exports (`./yetvast` subpath). |
| **Create** | `src/errors.ts`, `src/retry.ts` | `GitHubStorageError`, rate-limit header parsing, exponential backoff retry (extracted from Cogmit). |
| **Create** | `src/repos.ts`, `src/contents.ts`, `src/trees.ts`, `src/batch.ts` | Repo list/get/create/safety-check, file get/put/delete with `409` SHA conflict resolution, recursive tree listing, batch upload with rollback. |
| **Create** | `src/yetvast.ts` | `createYetVastCredentialProvider` calling `@yetvast/auth/server` broker API. |

### 18.3 `vastally` (`c:\Users\yviyv\yvscodes\YetVastSolutions\vastally`)

| Action | File | Purpose |
|---|---|---|
| **Modify (Phase 0 Urgent)** | `.env.example` | **Remove pasted live secrets (lines 45–118) immediately.** In Phase 3, remove `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, `GITHUB_PAT`. |
| **Modify** | `package.json` | Add `@yvsol/github-storage` dependency (and upgrade `@yetvast/auth` when Phase 1 ships). |
| **Remove** | `lib/github/credential-vault.ts` | Eliminate local AES-256-GCM token vault. |
| **Remove** | `app/api/auth/github/connect/route.ts`, `app/api/auth/github/callback/route.ts` | Eliminate independent GitHub OAuth endpoints in VastAlliance. |
| **Refactor** | `lib/github/github-storage-auth.ts` | Remove OAuth URL building, code exchange, and `GITHUB_PAT` fallback; delegate connection status/disconnect/token lookup to `@yetvast/auth/server` and repo provisioning to `@yvsol/github-storage`. |
| **Refactor** | `lib/github/github-storage.ts` | Replace bespoke `fetch` GitHub REST primitives with `@yvsol/github-storage`; retain VastAlliance `appData/config/*` and `appData/{docId}/*` path builders and content validation. |
| **Refactor** | `lib/db/github-connection-types.ts`, `lib/db/firestore-github-connection-store.ts`, `lib/db/in-memory-github-connection-store.ts` | Remove `encryptedAccessToken` field; store only non-secret tenant grant reference (`grantId`, `repoOwner`, `repoName`, `branch`, `connectedByYvUserId`). |
| **Refactor** | `app/api/github/connection/route.ts`, `app/api/github/repository/create/route.ts` | Bind to Yet Vast Auth storage status/revoke API and `@yvsol/github-storage` while preserving `ADMIN` RBAC. |
| **Modify** | `app/admin/settings/AdminSettingsForm.tsx` | Point "Connect GitHub Account" button to Yet Vast Auth central consent flow instead of local `/api/auth/github/connect`. |
| **Retain (Verify)** | `app/api/github-content/route.ts`, `services/seeker-submission.service.ts`, `services/admin-config.service.ts`, `app/api/seeker/upload/route.ts` | Preserve working seeker onboarding, upload validation, rollback, config management, and RBAC content proxy. |
| **Modify** | `tests/seeker-onboarding.test.ts`, `tests/seeker-routes-and-ui.test.ts` | Update mocks from local GitHub OAuth/vault to `@yvsol/github-storage` + Yet Vast Auth credential provider. |

### 18.4 `Cogmit` (`c:\Users\yviyv\yvscodes\YetVastSolutions\Cogmit`)

| Action | File | Purpose |
|---|---|---|
| **Modify** | `package.json`, `.env.example` | Add `@yetvast/auth` and `@yvsol/github-storage`; remove `next-auth`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`. |
| **Remove / Replace** | `src/auth.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/app/api/auth/session-status/route.ts` | Replace NextAuth GitHub login with `@yetvast/auth/server` (`createYetVastAuthClient` + `/api/auth/callback` per `DR-008`). |
| **Refactor** | `src/lib/github.ts`, `src/lib/cogmit-actions.ts`, `src/lib/publish-actions.ts` | Replace `getOctokit()` NextAuth cookie reader and raw repo/file boilerplate with `@yvsol/github-storage` + `createYetVastCredentialProvider`; retain all Cogmit domain logic (`cogsIndex.json`, `RootCog`, `NPPCogs`, `deletedCogs`, `reconcileArchitecture`). |

### 18.5 `YaiStudio`, `yappout`, `fyuniloc`

| Repository | Action & Exact Files | Purpose |
|---|---|---|
| **`YaiStudio`** | Remove `src/app/api/auth/github/{connect,callback}/route.ts`, `src/lib/storage/credential-vault.ts`, `src/lib/github/api-client.ts`; refactor `src/lib/auth/github-storage-auth.ts`, `src/app/api/github/{connection,repository/create}/route.ts`, `src/app/api/telemetry/save-github/route.ts`, `src/app/(app)/github-connect/page.tsx`, `.env.example`, `package.json`. | Consume central Yet Vast Auth GitHub storage + `@yvsol/github-storage` for `YVSApps_Data_YaiStudio`. |
| **`yappout`** | Audit/align `package.json` (`@yetvast/auth` `^0.3.0+`) and `DR-008` compliance; **no** GitHub storage changes needed. | Identity-only optional GitHub access; no repo storage dependency. |
| **`fyuniloc`** | **No modifications.** | Must remain free of `@yetvast/auth` GitHub storage or `@yvsol/github-storage` dependencies. |
