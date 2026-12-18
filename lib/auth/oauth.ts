import { AuthError, isAuthError } from "@yetvast/auth";
import {
  clearApplicationDiscoveryCache,
  createYetVastAuthClient,
  deriveCanonicalCallbackUrl,
  normalizeApplicationOrigin,
  type AppAuthorizeRedirectResult,
  type DiscoveredApplicationIdentity,
  type ExchangeCodeForAssertionResult,
  type YetVastAuthConsumerClient,
} from "@yetvast/auth/server";

export interface VmvOAuthFlowOptions {
  appOrigin?: string | undefined;
  requestOrigin?: string | undefined;
  authServerOrigin?: string | undefined;
  customJwksUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface VmvLoginInitiationResult extends AppAuthorizeRedirectResult {
  appOrigin: string;
  authServerOrigin: string;
  discoveredIdentity: DiscoveredApplicationIdentity;
}

export interface VmvCodeExchangeResult extends ExchangeCodeForAssertionResult {
  appOrigin: string;
  discoveredIdentity: DiscoveredApplicationIdentity;
}

/**
 * Normalizes and validates an HTTP(S) origin string.
 */
function normalizeHttpOrigin(rawOrigin: string, label: string): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed) {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message: `${label} cannot be empty.`,
      safeMessage: "Application authentication origin is invalid.",
      httpStatus: 400,
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message: `${label} "${rawOrigin}" is not a valid URL.`,
      safeMessage: "Application authentication origin is invalid.",
      httpStatus: 400,
    });
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message: `${label} must use http: or https: protocol (received "${parsed.protocol}").`,
      safeMessage: "Application authentication origin is invalid.",
      httpStatus: 400,
    });
  }

  return normalizeApplicationOrigin(parsed.origin);
}

function getConfiguredAppOrigin(): string | undefined {
  const configuredRaw =
    process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();
  return configuredRaw
    ? normalizeHttpOrigin(configuredRaw, "NEXT_PUBLIC_APP_ORIGIN / APP_ORIGIN")
    : undefined;
}

function getConfiguredClientSecret(): string | undefined {
  return process.env.YETVAST_AUTH_CLIENT_SECRET?.trim() || undefined;
}

/**
 * Resolves and normalizes the central Yet Vast Auth server origin.
 */
export function getAuthServerOrigin(overrideOrigin?: string): string {
  const raw =
    overrideOrigin?.trim() || process.env.YETVAST_AUTH_ORIGIN?.trim() || "https://auth.yetvast.com";
  return normalizeHttpOrigin(raw, "YETVAST_AUTH_ORIGIN");
}

/**
 * Derives and validates the consumer application origin from configured runtime environment
 * (`NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN`) and/or the incoming request origin.
 *
 * When a configured origin exists and an incoming request origin is also provided,
 * both must match exactly to block forged Host-header or wrong-origin flows.
 */
export function resolveAppOrigin(requestOrigin?: string): string {
  const normalizedConfigured = getConfiguredAppOrigin();

  const normalizedRequest = requestOrigin
    ? normalizeHttpOrigin(requestOrigin, "Request origin")
    : undefined;

  if (normalizedConfigured) {
    if (normalizedRequest && normalizedRequest !== normalizedConfigured) {
      throw new AuthError({
        code: "CONFIGURATION_INVALID",
        message: `Request origin "${normalizedRequest}" does not match configured application origin "${normalizedConfigured}".`,
        safeMessage: "Request origin does not match configured application origin.",
        httpStatus: 400,
      });
    }

    return normalizedConfigured;
  }

  if (normalizedRequest) {
    return normalizedRequest;
  }

  throw new AuthError({
    code: "CONFIGURATION_INVALID",
    message:
      "Application origin is not configured. Set NEXT_PUBLIC_APP_ORIGIN or provide a valid request origin.",
    safeMessage: "Application authentication configuration is incomplete.",
    httpStatus: 500,
  });
}

/**
 * Derives the canonical SDK callback URL (`${appOrigin}/api/auth/callback`).
 */
export function getCallbackUri(origin: string): string {
  return deriveCanonicalCallbackUrl(normalizeHttpOrigin(origin, "Application origin"));
}

function resolveValidatedStaticOrigin(
  options?: VmvOAuthFlowOptions,
  allowDynamicClientSecret = false,
): {
  authServerOrigin: string;
  staticAppOrigin: string | undefined;
  clientSecret: string | undefined;
} {
  const authServerOrigin = getAuthServerOrigin(options?.authServerOrigin);
  const clientSecret = allowDynamicClientSecret ? getConfiguredClientSecret() : undefined;
  const normalizedRequest = options?.requestOrigin
    ? normalizeHttpOrigin(options.requestOrigin, "Request origin")
    : undefined;
  const configuredOrigin = getConfiguredAppOrigin();

  let staticAppOrigin: string | undefined;
  if (options?.appOrigin) {
    staticAppOrigin = normalizeHttpOrigin(options.appOrigin, "Application origin");
    if (normalizedRequest && normalizedRequest !== staticAppOrigin) {
      throw new AuthError({
        code: "CONFIGURATION_INVALID",
        message: `Request origin "${normalizedRequest}" does not match configured application origin "${staticAppOrigin}".`,
        safeMessage: "Request origin does not match configured application origin.",
        httpStatus: 400,
      });
    }
  } else if (configuredOrigin) {
    if (normalizedRequest && normalizedRequest !== configuredOrigin) {
      throw new AuthError({
        code: "CONFIGURATION_INVALID",
        message: `Request origin "${normalizedRequest}" does not match configured application origin "${configuredOrigin}".`,
        safeMessage: "Request origin does not match configured application origin.",
        httpStatus: 400,
      });
    }
    staticAppOrigin = configuredOrigin;
  } else if (!clientSecret) {
    staticAppOrigin = resolveAppOrigin(normalizedRequest);
  }

  return { authServerOrigin, staticAppOrigin, clientSecret };
}

/**
 * Instantiates the `@yetvast/auth/server` client strictly for Public Client (PKCE Only)
 * identity authentication. Never reads or forwards `YETVAST_AUTH_CLIENT_SECRET`, so stale
 * or service-only client secrets cannot break public PKCE discovery or token exchange.
 */
export function createVmvPublicAuthClient(options?: VmvOAuthFlowOptions): {
  authClient: YetVastAuthConsumerClient;
  authServerOrigin: string;
  appOrigin: string;
} {
  const { authServerOrigin, staticAppOrigin } = resolveValidatedStaticOrigin(options, false);
  if (!staticAppOrigin) {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message:
        "Application origin is not configured. Set NEXT_PUBLIC_APP_ORIGIN or provide a valid request origin.",
      safeMessage: "Application authentication configuration is incomplete.",
      httpStatus: 500,
    });
  }

  const authClient = createYetVastAuthClient({
    authServerOrigin,
    appOrigin: staticAppOrigin,
    ...(options?.customJwksUrl ? { jwksUrl: options.customJwksUrl } : {}),
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });

  return { authClient, authServerOrigin, appOrigin: staticAppOrigin };
}

/**
 * Instantiates the `@yetvast/auth/server` client for server-to-server service brokerage
 * (such as delegated GitHub Storage), using `YETVAST_AUTH_CLIENT_SECRET` when configured.
 * Identity OAuth flows (`discoverVmvIdentity`, `initiateYetVastGoogleLogin`,
 * `exchangeYetVastCode`) use `createVmvPublicAuthClient` instead.
 */
export function createVmvAuthClient(options?: VmvOAuthFlowOptions): {
  authClient: YetVastAuthConsumerClient;
  authServerOrigin: string;
  appOrigin?: string | undefined;
} {
  const { authServerOrigin, staticAppOrigin, clientSecret } = resolveValidatedStaticOrigin(
    options,
    true,
  );

  const authClient = createYetVastAuthClient({
    authServerOrigin,
    ...(staticAppOrigin ? { appOrigin: staticAppOrigin } : {}),
    ...(clientSecret ? { clientSecret } : {}),
    ...(options?.customJwksUrl ? { jwksUrl: options.customJwksUrl } : {}),
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });

  return { authClient, authServerOrigin, appOrigin: staticAppOrigin };
}

function isRequestOriginPermittedByIdentity(
  requestOrigin: string,
  discoveredPrimaryOrigin: string,
  identity: DiscoveredApplicationIdentity,
): string | null {
  if (requestOrigin === discoveredPrimaryOrigin) {
    return discoveredPrimaryOrigin;
  }
  if (identity.allowedRedirectUris) {
    for (const uri of identity.allowedRedirectUris) {
      try {
        if (normalizeHttpOrigin(uri, "Allowed redirect URI") === requestOrigin) {
          return uri;
        }
      } catch {
        // ignore invalid entry
      }
    }
  }
  return null;
}

/**
 * Resolves and validates the trusted consumer origin for Public Client (PKCE Only)
 * authentication flows using `NEXT_PUBLIC_APP_ORIGIN` / `APP_ORIGIN` and/or `requestOrigin`.
 */
export async function resolveTrustedAppOrigin(
  requestOrigin?: string,
  _options?: VmvOAuthFlowOptions,
): Promise<string> {
  return resolveAppOrigin(requestOrigin);
}

/**
 * Resolves and validates the trusted application origin for server-to-server service brokerage
 * (falling back to dynamic registry discovery via `YETVAST_AUTH_CLIENT_SECRET` when no static
 * origin or `requestOrigin` is supplied, e.g. inside Server Components).
 */
export async function resolveServiceAppOrigin(
  requestOrigin?: string,
  options?: VmvOAuthFlowOptions,
): Promise<string> {
  const configured = getConfiguredAppOrigin();
  if (configured || requestOrigin) {
    return resolveAppOrigin(requestOrigin);
  }
  if (getConfiguredClientSecret()) {
    const { authClient } = createVmvAuthClient(options);
    const identity = await authClient.discoverIdentity();
    return normalizeHttpOrigin(identity.primaryOrigin, "Discovered primaryOrigin");
  }
  return resolveAppOrigin(requestOrigin);
}

/**
 * Discovers the canonical registered identity from Yet Vast Auth using the Public Client
 * (PKCE Only) origin-discovery contract (`GET /api/applications/discover?origin=...`) and
 * validates primaryOrigin, canonical callback path, request origin, and approval status.
 */
export async function discoverVmvIdentity(
  options?: VmvOAuthFlowOptions,
): Promise<{
  identity: DiscoveredApplicationIdentity;
  authClient: YetVastAuthConsumerClient;
  authServerOrigin: string;
  appOrigin: string;
  matchedCallbackUrl: string;
}> {
  const { authClient, authServerOrigin, appOrigin: staticAppOrigin } =
    createVmvPublicAuthClient(options);

  let identity: DiscoveredApplicationIdentity;
  try {
    identity = await authClient.discoverIdentity();
  } catch (error) {
    const authError = isAuthError(error)
      ? error
      : new AuthError({
          code: "PROVIDER_UNAVAILABLE",
          message: `Application identity discovery failed against "${authServerOrigin}": ${
            error instanceof Error ? error.message : String(error)
          }`,
          safeMessage: "Unable to verify application registration with Yet Vast Auth.",
          httpStatus: 502,
          cause: error,
        });

    console.error("Yet Vast Auth configuration discovery failed:", {
      code: authError.code,
      httpStatus: authError.httpStatus,
      appOrigin: staticAppOrigin ?? null,
      authServerOrigin,
      message: authError.message,
    });
    throw authError;
  }

  if (!identity.applicationId || typeof identity.applicationId !== "string") {
    throw new AuthError({
      code: "APPLICATION_NOT_REGISTERED",
      message: "Discovery response is missing a canonical applicationId.",
      safeMessage: "Application registration discovery returned an invalid response.",
      httpStatus: 502,
    });
  }

  const discoveredPrimaryOrigin = normalizeHttpOrigin(
    identity.primaryOrigin,
    "Discovered primaryOrigin",
  );
  if (staticAppOrigin && discoveredPrimaryOrigin !== staticAppOrigin) {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message: `Discovered primaryOrigin "${discoveredPrimaryOrigin}" does not match configured origin "${staticAppOrigin}".`,
      safeMessage: "Discovered application origin does not match requesting application.",
      httpStatus: 400,
    });
  }

  const callbackUrlOrigin = normalizeHttpOrigin(identity.callbackUrl, "Discovered callbackUrl");
  const expectedCallbackUrl = deriveCanonicalCallbackUrl(discoveredPrimaryOrigin);
  if (
    callbackUrlOrigin !== discoveredPrimaryOrigin ||
    new URL(identity.callbackUrl).pathname !== "/api/auth/callback"
  ) {
    throw new AuthError({
      code: "INVALID_REDIRECT_URI",
      message: `Discovered callbackUrl "${identity.callbackUrl}" does not match canonical callback "${expectedCallbackUrl}".`,
      safeMessage: "Discovered callback URL does not match application origin contract.",
      httpStatus: 400,
    });
  }

  if (identity.status && identity.status !== "APPROVED") {
    throw new AuthError({
      code: "APPLICATION_PENDING_APPROVAL",
      message: `Discovered application "${identity.applicationId}" is not approved (status=${identity.status}).`,
      safeMessage: "Application registration is not active.",
      httpStatus: 403,
    });
  }

  let effectiveOrigin = discoveredPrimaryOrigin;
  let matchedCallbackUrl = identity.callbackUrl;

  if (options?.requestOrigin && !staticAppOrigin) {
    const normalizedRequest = normalizeHttpOrigin(options.requestOrigin, "Request origin");
    const permittedMatch = isRequestOriginPermittedByIdentity(
      normalizedRequest,
      discoveredPrimaryOrigin,
      identity,
    );
    if (!permittedMatch) {
      throw new AuthError({
        code: "CONFIGURATION_INVALID",
        message: `Request origin "${normalizedRequest}" does not match registered application origin "${discoveredPrimaryOrigin}".`,
        safeMessage: "Request origin does not match registered application origin.",
        httpStatus: 400,
      });
    }
    if (normalizedRequest !== discoveredPrimaryOrigin) {
      effectiveOrigin = normalizedRequest;
      matchedCallbackUrl = permittedMatch;
    }
  }

  return {
    identity,
    authClient,
    authServerOrigin,
    appOrigin: effectiveOrigin,
    matchedCallbackUrl,
  };
}

/**
 * Initiates the Google OAuth PKCE flow against Yet Vast Auth using the dynamically
 * discovered canonical applicationId and verified callback URL.
 */
export async function initiateYetVastGoogleLogin(
  originOrOptions: string | VmvOAuthFlowOptions,
): Promise<VmvLoginInitiationResult> {
  const options: VmvOAuthFlowOptions =
    typeof originOrOptions === "string"
      ? { requestOrigin: originOrOptions }
      : originOrOptions;

  const { identity, authClient, authServerOrigin, appOrigin, matchedCallbackUrl } =
    await discoverVmvIdentity(options);

  const redirectResult = await authClient.createAuthorizeRedirect({
    provider: "google",
    redirectUri: matchedCallbackUrl,
  });

  if (redirectResult.applicationId !== identity.applicationId) {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message: `Authorize redirect resolved mismatched applicationId "${redirectResult.applicationId}" (expected "${identity.applicationId}").`,
      safeMessage: "Authentication initialization failed due to application identity mismatch.",
      httpStatus: 500,
    });
  }

  return {
    ...redirectResult,
    appOrigin,
    authServerOrigin,
    discoveredIdentity: identity,
  };
}

/**
 * Exchanges the single-use authorization code and PKCE `codeVerifier` for a JWKS-verified
 * identity assertion using the dynamically discovered canonical public client identity and
 * callback URL (without sending any `client_secret`).
 */
export async function exchangeYetVastCode(params: {
  code: string;
  codeVerifier?: string | undefined;
  redirectUri?: string | undefined;
  appOrigin?: string | undefined;
  requestOrigin?: string | undefined;
  authServerOrigin?: string | undefined;
  customJwksUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}): Promise<VmvCodeExchangeResult> {
  const codeVerifier = params.codeVerifier?.trim();
  if (!codeVerifier) {
    throw new AuthError({
      code: "AUTHORIZATION_CODE_INVALID",
      message: "PKCE code_verifier is required for public-client token exchange.",
      safeMessage: "Missing PKCE verification state. Please sign in again.",
      httpStatus: 400,
    });
  }

  const { identity, authClient, appOrigin, matchedCallbackUrl } =
    await discoverVmvIdentity({
      appOrigin: params.appOrigin,
      requestOrigin: params.requestOrigin,
      authServerOrigin: params.authServerOrigin,
      customJwksUrl: params.customJwksUrl,
      fetchImpl: params.fetchImpl,
    });

  if (params.redirectUri && params.redirectUri !== matchedCallbackUrl) {
    throw new AuthError({
      code: "INVALID_REDIRECT_URI",
      message: `Callback redirectUri "${params.redirectUri}" does not match registered callback "${matchedCallbackUrl}".`,
      safeMessage: "Callback redirect URI mismatch during token exchange.",
      httpStatus: 400,
    });
  }

  const exchangeResult = await authClient.exchangeCallback({
    code: params.code,
    codeVerifier,
    redirectUri: matchedCallbackUrl,
  });

  if (
    exchangeResult.applicationId !== identity.applicationId ||
    exchangeResult.assertion.aud !== identity.applicationId
  ) {
    throw new AuthError({
      code: "SESSION_INVALID",
      message: `Assertion audience "${exchangeResult.assertion.aud}" does not match discovered applicationId "${identity.applicationId}".`,
      safeMessage: "Verified identity assertion does not match this application.",
      httpStatus: 401,
    });
  }

  return {
    ...exchangeResult,
    appOrigin,
    discoveredIdentity: identity,
  };
}

export function sanitizeRelativeReturnTo(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) return null;
  if (trimmed.startsWith("//") || trimmed.includes("\\") || /[\r\n\0]/.test(trimmed)) {
    return null;
  }
  try {
    const testUrl = new URL(trimmed, "https://vmv.local");
    if (testUrl.origin !== "https://vmv.local") return null;
    return `${testUrl.pathname}${testUrl.search}${testUrl.hash}`;
  } catch {
    return null;
  }
}

export { clearApplicationDiscoveryCache };
