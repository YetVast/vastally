# VastAlliance — Yet Vast Auth Integration Specification

**Standard ID:** YVA-AUTH-INT-001  
**Authority:** Yet Vast Auth (`https://auth.yetvast.com`)  
**Package:** `@yetvast/auth@^0.3.1`  
**Registry:** `https://npm.pkg.github.com`  
**Effective Date:** 2026-11-26  

---

## 1. Authentication Architecture

VastAlliance consumes Yet Vast Auth for central identity. It does not maintain a competing identity store, user registry, or password database.

### 1.1 Identity Principles
- **Dynamic Origin-Based Discovery:** VastAlliance never hardcodes or overrides `YETVAST_APP_ID`. `@yetvast/auth/server` (`createYetVastAuthClient`) discovers the canonical registered `applicationId` and `/api/auth/callback` URI dynamically from `https://auth.yetvast.com/api/applications/discover` using the verified application origin (`NEXT_PUBLIC_APP_ORIGIN` / runtime origin).
- **Central Identity:** Canonical `yvUserId` derived from verified Google identity (e.g., `yvnowyv`).
- **Single Identity Provider:** Google is the sole persistent identity provider in V0. GitHub sign-in is not enabled.
- **Host-Bound Session:** VastAlliance manages its own local session cookie (`yv_alliance_session`) containing the verified `yvUserId`, application role (`ADMIN` vs. `MATCH_SEEKER`), display name, and session expiry.
- **No Shared Wildcard Cookies:** The session cookie is scoped strictly to the VastAlliance application host.

---

## 2. OAuth 2.0 PKCE Authorization Code Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as User Browser
    participant App as VastAlliance (App Server)
    participant Auth as Yet Vast Auth (auth.yetvast.com)

    User->>App: Clicks "Sign in with Google"
    App->>Auth: GET /api/applications/discover?origin=...
    Auth-->>App: Returns canonical applicationId & callbackUrl
    App->>App: createYetVastAuthClient().createAuthorizeRedirect()<br/>Generates state, codeVerifier, S256 codeChallenge
    App->>User: Set-Cookie: yv_alliance_oauth_flow (HttpOnly)<br/>302 Redirect to Auth /authorize
    User->>Auth: GET /authorize?app_id=<discovered>&state=...&code_challenge=...
    Auth->>User: Authenticates via Google
    Auth->>User: 302 Redirect to /api/auth/callback?code=...&state=...
    User->>App: GET /api/auth/callback?code=...&state=...
    App->>App: Verifies state, origin, and discovered applicationId
    App->>Auth: POST /api/token (server-to-server)<br/>app_id=<discovered> + code + codeVerifier
    Auth-->>App: Returns { assertion_token }
    App->>App: Verifies JWT via JWKS (expectedAudience = discovered applicationId)
    App->>App: Resolves role (ADMIN if yvUserId in YETVAST_APP_ADMIN_USER_IDS, else MATCH_SEEKER)
    App->>User: Set-Cookie: yv_alliance_session (HttpOnly, SameSite=Lax)<br/>Clear yv_alliance_oauth_flow<br/>302 Redirect to / or /adminDahsboard
```

---

## 3. SDK Integration Reference

VastAlliance uses `createYetVastAuthClient` from `@yetvast/auth/server` inside [lib/auth/oauth.ts](../../lib/auth/oauth.ts):

### 3.1 Client Initialization & Origin Discovery
```typescript
import { createYetVastAuthClient } from "@yetvast/auth/server";

const authClient = createYetVastAuthClient({
  authServerOrigin: process.env.YETVAST_AUTH_ORIGIN || "https://auth.yetvast.com",
  appOrigin, // Resolved from NEXT_PUBLIC_APP_ORIGIN / APP_ORIGIN and validated against request origin
});

const discoveredIdentity = await authClient.discoverIdentity();
```

### 3.2 Sign-In Initiation (`createAuthorizeRedirect`)
```typescript
const redirectResult = await authClient.createAuthorizeRedirect({
  provider: "google",
  redirectUri: discoveredIdentity.callbackUrl,
});
```

### 3.3 Token Exchange & Verification (`exchangeCallback`)
```typescript
const { assertion, applicationId } = await authClient.exchangeCallback({
  code,
  codeVerifier,
  redirectUri: discoveredIdentity.callbackUrl,
});
```

### 3.4 Admin Identification (`YETVAST_APP_ADMIN_USER_IDS`)
Per Yet Vast standards:
- The server inspects `process.env.YETVAST_APP_ADMIN_USER_IDS` (comma-separated list of canonical `yvUserId` strings).
- If `assertion.yvUserId` is present in this allowlist, the VastAlliance role is set to `ADMIN`.
- Otherwise, the user is assigned the role `MATCH_SEEKER`.
- Never trust client-submitted role parameters.
