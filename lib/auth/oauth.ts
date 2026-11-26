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

export interface VastAllianceOAuthFlowOptions {
  appOrigin?: string | undefined;
  requestOrigin?: string | undefined;
  authServerOrigin?: string | undefined;
  customJwksUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}

export interface VastAllianceLoginInitiationResult extends AppAuthorizeRedirectResult {
  appOrigin: string;
  authServerOrigin: string;
  discoveredIdentity: DiscoveredApplicationIdentity;
}

export interface VastAllianceCodeExchangeResult extends ExchangeCodeForAssertionResult {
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

/**
 * Resolves and normalizes the central Yet Vast Auth server origin.
 */
export function getAuthServerOrigin(overrideOrigin?: string): string {
  const raw = overrideOrigin?.trim() || process.env.YETVAST_AUTH_ORIGIN?.trim() || "https://auth.yetvast.com";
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
  const configuredRaw =
    process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();

  const normalizedRequest = requestOrigin
    ? normalizeHttpOrigin(requestOrigin, "Request origin")
    : undefined;

  if (configuredRaw) {
    const normalizedConfigured = normalizeHttpOrigin(
      configuredRaw,
      "NEXT_PUBLIC_APP_ORIGIN / APP_ORIGIN",
    );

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

/**
 * Instantiates the official `@yetvast/auth/server` client configured strictly
 * with `authServerOrigin` and `appOrigin` (never a hardcoded or env application ID).
 */
export function createVastAllianceAuthClient(options?: VastAllianceOAuthFlowOptions): {
  authClient: YetVastAuthConsumerClient;
  authServerOrigin: string;
  appOrigin: string;
} {
  const authServerOrigin = getAuthServerOrigin(options?.authServerOrigin);
  const appOrigin = options?.appOrigin
    ? normalizeHttpOrigin(options.appOrigin, "Application origin")
    : resolveAppOrigin(options?.requestOrigin);
  const clientSecret = process.env.YETVAST_AUTH_CLIENT_SECRET?.trim();

  const authClient = createYetVastAuthClient({
    authServerOrigin,
    appOrigin,
    ...(clientSecret ? { clientSecret } : {}),
    ...(options?.customJwksUrl ? { jwksUrl: options.customJwksUrl } : {}),
    ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });

  return { authClient, authServerOrigin, appOrigin };
}

/**
 * Discovers the canonical registered identity from Yet Vast Auth by origin and validates
 * primaryOrigin, canonical callback path, and approval status before returning.
 */
export async function discoverVastAllianceIdentity(
  options?: VastAllianceOAuthFlowOptions,
): Promise<{
  identity: DiscoveredApplicationIdentity;
  authClient: YetVastAuthConsumerClient;
  authServerOrigin: string;
  appOrigin: string;
}> {
  const { authClient, authServerOrigin, appOrigin } = createVastAllianceAuthClient(options);

  let identity: DiscoveredApplicationIdentity;
  try {
    identity = await authClient.discoverIdentity();
  } catch (error) {
    const authError = isAuthError(error)
      ? error
      : new AuthError({
          code: "PROVIDER_UNAVAILABLE",
          message: `Application identity discovery failed for "${appOrigin}" against "${authServerOrigin}": ${
            error instanceof Error ? error.message : String(error)
          }`,
          safeMessage: "Unable to verify application registration with Yet Vast Auth.",
          httpStatus: 502,
          cause: error,
        });

    console.error("Yet Vast Auth origin discovery failed:", {
      code: authError.code,
      httpStatus: authError.httpStatus,
      appOrigin,
      authServerOrigin,
      message: authError.message,
    });
    throw authError;
  }

  if (!identity.applicationId || typeof identity.applicationId !== "string") {
    throw new AuthError({
      code: "APPLICATION_NOT_REGISTERED",
      message: `Discovery response for "${appOrigin}" is missing a canonical applicationId.`,
      safeMessage: "Application registration discovery returned an invalid response.",
      httpStatus: 502,
    });
  }

  const discoveredPrimaryOrigin = normalizeHttpOrigin(
    identity.primaryOrigin,
    "Discovered primaryOrigin",
  );
  if (discoveredPrimaryOrigin !== appOrigin) {
    throw new AuthError({
      code: "CONFIGURATION_INVALID",
      message: `Discovered primaryOrigin "${discoveredPrimaryOrigin}" does not match requesting origin "${appOrigin}".`,
      safeMessage: "Discovered application origin does not match requesting application.",
      httpStatus: 400,
    });
  }

  const callbackUrlOrigin = normalizeHttpOrigin(identity.callbackUrl, "Discovered callbackUrl");
  const expectedCallbackUrl = deriveCanonicalCallbackUrl(appOrigin);
  if (
    callbackUrlOrigin !== appOrigin ||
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

  return { identity, authClient, authServerOrigin, appOrigin };
}

/**
 * Initiates the Google OAuth PKCE flow against Yet Vast Auth using the dynamically
 * discovered canonical applicationId and verified callback URL.
 */
export async function initiateYetVastGoogleLogin(
  originOrOptions: string | VastAllianceOAuthFlowOptions,
): Promise<VastAllianceLoginInitiationResult> {
  const options: VastAllianceOAuthFlowOptions =
    typeof originOrOptions === "string"
      ? { appOrigin: resolveAppOrigin(originOrOptions) }
      : {
          ...originOrOptions,
          appOrigin: originOrOptions.appOrigin
            ? normalizeHttpOrigin(originOrOptions.appOrigin, "Application origin")
            : resolveAppOrigin(originOrOptions.requestOrigin),
        };

  const { identity, authClient, authServerOrigin, appOrigin } =
    await discoverVastAllianceIdentity(options);

  const redirectResult = await authClient.createAuthorizeRedirect({
    provider: "google",
    redirectUri: identity.callbackUrl,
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
 * Exchanges the single-use authorization code for a JWKS-verified identity assertion
 * using the dynamically discovered canonical application identity and callback URL.
 */
export async function exchangeYetVastCode(params: {
  code: string;
  codeVerifier?: string | undefined;
  appOrigin?: string | undefined;
  requestOrigin?: string | undefined;
  authServerOrigin?: string | undefined;
  customJwksUrl?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}): Promise<VastAllianceCodeExchangeResult> {
  const resolvedOrigin = params.appOrigin
    ? normalizeHttpOrigin(params.appOrigin, "Application origin")
    : resolveAppOrigin(params.requestOrigin);

  const { identity, authClient, appOrigin } = await discoverVastAllianceIdentity({
    appOrigin: resolvedOrigin,
    authServerOrigin: params.authServerOrigin,
    customJwksUrl: params.customJwksUrl,
    fetchImpl: params.fetchImpl,
  });

  const exchangeResult = await authClient.exchangeCallback({
    code: params.code,
    codeVerifier: params.codeVerifier,
    redirectUri: identity.callbackUrl,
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

export { clearApplicationDiscoveryCache };
