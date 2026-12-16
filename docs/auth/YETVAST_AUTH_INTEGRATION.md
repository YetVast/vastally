# VastAlliance — Yet Vast Auth Integration Specification

**Standard ID:** YVA-AUTH-INT-001  
**Authority:** Yet Vast Auth (`https://auth.yetvast.com`)  
**Package:** `@yetvast/auth@^0.3.2`  
**Registry:** `https://npm.pkg.github.com`  
**Effective Date:** 2026-11-29  

---

## 1. Authentication Architecture

VastAlliance consumes Yet Vast Auth for central identity. It does not maintain a competing identity store, user registry, or password database.

### 1.1 Identity Principles
- **Dynamic Configuration & Identity Resolution:** VastAlliance never hardcodes or overrides `YETVAST_APP_ID`. When `YETVAST_AUTH_CLIENT_SECRET` is configured, `@yetvast/auth/server` (`createYetVastAuthClient`) dynamically resolves canonical `applicationId`, `primaryOrigin`, `callbackUrl`, and `allowedRedirectUris` via authenticated `POST https://auth.yetvast.com/api/applications/discover`—enabling Next.js Server Components (such as `/admin/settings`) and background operations to run without duplicating `NEXT_PUBLIC_APP_ORIGIN` or trusting arbitrary browser-supplied request origins. For public-client flows without `clientSecret`, it resolves via `GET /api/applications/discover?origin=...`.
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
    App->>App: Resolves platform role (VMV_ADMIN if yvUserId === YETVAST_VMV_ADMIN_USER_ID, UNIT_ADMIN if assigned in vmv_unit_admins, else SEEKER)
    App->>User: Set-Cookie: yv_alliance_session (HttpOnly, SameSite=Lax)<br/>Clear yv_alliance_oauth_flow<br/>302 Redirect to /, /vmv-admin, or /unitadmin
```

---

## 3. SDK Integration Reference

VastAlliance uses `createYetVastAuthClient` from `@yetvast/auth/server` inside [lib/auth/oauth.ts](../../lib/auth/oauth.ts):

### 3.1 Client Initialization & Dynamic Configuration Resolution
```typescript
import { createYetVastAuthClient } from "@yetvast/auth/server";

// Confidential server mode (no NEXT_PUBLIC_APP_ORIGIN duplication required):
const authClient = createYetVastAuthClient({
  authServerOrigin: process.env.YETVAST_AUTH_ORIGIN || "https://auth.yetvast.com",
  clientSecret: process.env.YETVAST_AUTH_CLIENT_SECRET,
});

// Resolves canonical applicationId, primaryOrigin, callbackUrl, and allowedRedirectUris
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

### 3.4 VMVAdmin Identification (`YETVAST_VMV_ADMIN_USER_ID`)
Per VastMatchesVerse platform rules:
- The server inspects `process.env.YETVAST_VMV_ADMIN_USER_ID` (single canonical `yvUserId`; fail-closed if unset, blank, or multi-valued).
- If `assertion.yvUserId` matches `YETVAST_VMV_ADMIN_USER_ID`, the platform role is set to `VMV_ADMIN`.
- UnitAdmin access is resolved independently from active assignments in `vmv_unit_admins`; otherwise the user is `SEEKER`.
- Never trust client-submitted role parameters.
