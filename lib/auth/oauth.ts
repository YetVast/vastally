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

export { clearApplicationDiscoveryCache };

export interface VmvOAuthFlowOptions {
  /** Overrides the configured application origin. */
  appOrigin?: string;
  requestOrigin?: string;
  authServerOrigin?: string;
  customJwksUrl?: string;
  fetchImpl?: typeof fetch;
}

type AuthErrorCode = ConstructorParameters<typeof AuthError>[0]["code"];

function authError(
  code: AuthErrorCode,
  httpStatus: number,
  message: string,
  safeMessage: string,
  cause?: unknown
): AuthError {
  return new AuthError({ code, httpStatus, message, safeMessage, ...(cause ? { cause } : {}) });
}

function normalizeHttpOrigin(rawOrigin: string, label: string): string {
  const url = URL.canParse(rawOrigin.trim()) ? new URL(rawOrigin.trim()) : null;
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
    throw authError(
      "CONFIGURATION_INVALID",
      400,
      `${label} "${rawOrigin}" is not a valid http(s) URL.`,
      "Application authentication origin is invalid."
    );
  }
  return normalizeApplicationOrigin(url.origin);
}

function getConfiguredAppOrigin(): string | undefined {
  const raw = process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();
  return raw ? normalizeHttpOrigin(raw, "NEXT_PUBLIC_APP_ORIGIN / APP_ORIGIN") : undefined;
}

function getAuthServerOrigin(override?: string): string {
  return normalizeHttpOrigin(
    override?.trim() || process.env.YETVAST_AUTH_ORIGIN?.trim() || "https://auth.yetvast.com",
    "YETVAST_AUTH_ORIGIN"
  );
}

/**
 * This application's public origin: the configured one, or else the request's. When both exist they
 * must match, which blocks forged Host headers.
 */
export function resolveAppOrigin(requestOrigin?: string, appOrigin?: string): string {
  const configured = appOrigin
    ? normalizeHttpOrigin(appOrigin, "Application origin")
    : getConfiguredAppOrigin();
  const requested = requestOrigin && normalizeHttpOrigin(requestOrigin, "Request origin");
  if (configured && requested && requested !== configured) {
    throw authError(
      "CONFIGURATION_INVALID",
      400,
      `Request origin "${requested}" does not match configured application origin "${configured}".`,
      "Request origin does not match configured application origin."
    );
  }
  const origin = configured || requested;
  if (!origin) {
    throw authError(
      "CONFIGURATION_INVALID",
      500,
      "Application origin is not configured. Set NEXT_PUBLIC_APP_ORIGIN or provide a valid request origin.",
      "Application authentication configuration is incomplete."
    );
  }
  return origin;
}

/** Without a limit, a sign-in service that hangs would leave everybody waiting for minutes. */
const AUTH_TIMEOUT_MS = 15_000;

const fetchWithTimeout: typeof fetch = (input, init) =>
  fetch(input, { signal: AbortSignal.timeout(AUTH_TIMEOUT_MS), ...init });

function createClient(
  options: VmvOAuthFlowOptions,
  credentials: { appOrigin?: string; clientSecret?: string }
): YetVastAuthConsumerClient {
  return createYetVastAuthClient({
    authServerOrigin: getAuthServerOrigin(options.authServerOrigin),
    ...credentials,
    ...(options.customJwksUrl ? { jwksUrl: options.customJwksUrl } : {}),
    fetchImpl: options.fetchImpl ?? fetchWithTimeout,
  });
}

/**
 * Client for the Connection Centre and its diagnostics, which identify this app with
 * `YETVAST_AUTH_CLIENT_SECRET` when it is set. Sign-in never uses the secret.
 */
export function createVmvAuthClient(options: VmvOAuthFlowOptions = {}): {
  authClient: YetVastAuthConsumerClient;
} {
  const clientSecret = process.env.YETVAST_AUTH_CLIENT_SECRET?.trim();
  const isOriginKnown = Boolean(options.appOrigin || getConfiguredAppOrigin());
  const appOrigin =
    isOriginKnown || !clientSecret
      ? resolveAppOrigin(options.requestOrigin, options.appOrigin)
      : undefined;
  return {
    authClient: createClient(options, {
      ...(appOrigin ? { appOrigin } : {}),
      ...(clientSecret ? { clientSecret } : {}),
    }),
  };
}

/**
 * Looks up this app's registration in Yet Vast Auth by its origin and checks that it is approved
 * and belongs to this origin. Sign-in is a public PKCE client, so no secret is sent.
 */
export async function discoverVmvIdentity(options: VmvOAuthFlowOptions = {}): Promise<{
  identity: DiscoveredApplicationIdentity;
  authClient: YetVastAuthConsumerClient;
  appOrigin: string;
}> {
  const appOrigin = resolveAppOrigin(options.requestOrigin, options.appOrigin);
  const authClient = createClient(options, { appOrigin });

  let identity: DiscoveredApplicationIdentity;
  try {
    identity = await authClient.discoverIdentity();
  } catch (error) {
    if (isAuthError(error)) throw error;
    throw authError(
      "PROVIDER_UNAVAILABLE",
      502,
      "Application identity discovery failed.",
      "Unable to verify application registration with Yet Vast Auth.",
      error
    );
  }

  const { applicationId, callbackUrl, status } = identity;
  if (!applicationId || typeof applicationId !== "string") {
    throw authError(
      "APPLICATION_NOT_REGISTERED",
      502,
      "Discovery response is missing a canonical applicationId.",
      "Application registration discovery returned an invalid response."
    );
  }
  const primaryOrigin = normalizeHttpOrigin(identity.primaryOrigin, "Discovered primaryOrigin");
  if (primaryOrigin !== appOrigin) {
    throw authError(
      "CONFIGURATION_INVALID",
      400,
      `Discovered primaryOrigin "${primaryOrigin}" does not match configured origin "${appOrigin}".`,
      "Discovered application origin does not match requesting application."
    );
  }
  if (
    normalizeHttpOrigin(callbackUrl, "Discovered callbackUrl") !== primaryOrigin ||
    new URL(callbackUrl).pathname !== "/api/auth/callback"
  ) {
    throw authError(
      "INVALID_REDIRECT_URI",
      400,
      `Discovered callbackUrl "${callbackUrl}" does not match canonical callback "${deriveCanonicalCallbackUrl(primaryOrigin)}".`,
      "Discovered callback URL does not match application origin contract."
    );
  }
  if (status && status !== "APPROVED") {
    throw authError(
      "APPLICATION_PENDING_APPROVAL",
      403,
      `Discovered application "${applicationId}" is not approved (status=${status}).`,
      "Application registration is not active."
    );
  }
  return { identity, authClient, appOrigin };
}

/** Starts Google sign-in (PKCE) and returns where to send the browser. */
export async function initiateYetVastGoogleLogin(
  options: VmvOAuthFlowOptions
): Promise<AppAuthorizeRedirectResult & { appOrigin: string }> {
  const { identity, authClient, appOrigin } = await discoverVmvIdentity(options);
  const redirect = await authClient.createAuthorizeRedirect({
    provider: "google",
    redirectUri: identity.callbackUrl,
  });
  if (redirect.applicationId !== identity.applicationId) {
    throw authError(
      "CONFIGURATION_INVALID",
      500,
      `Authorize redirect resolved mismatched applicationId "${redirect.applicationId}" (expected "${identity.applicationId}").`,
      "Authentication initialization failed due to application identity mismatch."
    );
  }
  return { ...redirect, appOrigin };
}

/** Exchanges the single-use code for an identity whose signature and audience were checked. */
export async function exchangeYetVastCode(
  params: VmvOAuthFlowOptions & { code: string; codeVerifier?: string; redirectUri?: string }
): Promise<ExchangeCodeForAssertionResult> {
  const codeVerifier = params.codeVerifier?.trim();
  if (!codeVerifier) {
    throw authError(
      "AUTHORIZATION_CODE_INVALID",
      400,
      "PKCE code_verifier is required for public-client token exchange.",
      "Missing PKCE verification state. Please sign in again."
    );
  }

  const { identity, authClient } = await discoverVmvIdentity(params);
  const { applicationId, callbackUrl } = identity;
  if (params.redirectUri && params.redirectUri !== callbackUrl) {
    throw authError(
      "INVALID_REDIRECT_URI",
      400,
      `Callback redirectUri "${params.redirectUri}" does not match registered callback "${callbackUrl}".`,
      "Callback redirect URI mismatch during token exchange."
    );
  }

  const result = await authClient.exchangeCallback({
    code: params.code,
    codeVerifier,
    redirectUri: callbackUrl,
  });
  if (result.applicationId !== applicationId || result.assertion.aud !== applicationId) {
    throw authError(
      "SESSION_INVALID",
      401,
      `Assertion audience "${result.assertion.aud}" does not match discovered applicationId "${applicationId}".`,
      "Verified identity assertion does not match this application."
    );
  }
  return result;
}

/** Keeps "return to" addresses inside this site, so sign-in links cannot send people elsewhere. */
export function sanitizeRelativeReturnTo(raw: string | null | undefined): string | null {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\\\r\n\0]/.test(trimmed)) {
    return null;
  }
  const base = "https://vmv.local";
  if (!URL.canParse(trimmed, base)) return null;
  const url = new URL(trimmed, base);
  return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : null;
}
