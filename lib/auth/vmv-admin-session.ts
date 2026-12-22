import crypto from "crypto";
import {
  discoverApplicationForStorage,
  resolveCentralAuthConfig,
} from "@/lib/github/yetvast-central-storage-client";

export const VMV_ADMIN_SESSION_REPLACED = "session_replaced" as const;
export const VMV_ADMIN_SESSION_EXPIRED = "session_expired" as const;
export const VMV_ADMIN_SESSION_REVOKED = "session_revoked" as const;
export const VMV_ADMIN_SESSION_SLOT_KEY = "admin_session" as const;

const APP_ID_CACHE_TTL_MS = 300_000;
const appIdCache = new Map<string, { applicationId: string; expiresAt: number }>();

export function clearVmvAdminSessionDiscoveryCache(): void {
  appIdCache.clear();
}

export function hashVmvAdminSessionId(sessionId: string): string {
  return crypto.createHash("sha256").update(sessionId).digest("hex");
}

async function resolveCentralSessionClient(requestOrigin?: string): Promise<{
  authServerOrigin: string;
  clientSecret: string;
  applicationId: string;
}> {
  const config = resolveCentralAuthConfig({ requestOrigin });
  const secretHash = crypto.createHash("sha256").update(config.clientSecret).digest("hex");
  const cacheKey = `${config.authServerOrigin}|${secretHash}|${config.origin ?? ""}`;
  const cached = appIdCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      authServerOrigin: config.authServerOrigin,
      clientSecret: config.clientSecret,
      applicationId: cached.applicationId,
    };
  }

  const { application } = await discoverApplicationForStorage({
    requestOrigin,
    authServerOrigin: config.authServerOrigin,
    clientSecret: config.clientSecret,
  });

  appIdCache.set(cacheKey, {
    applicationId: application.applicationId,
    expiresAt: Date.now() + APP_ID_CACHE_TTL_MS,
  });

  return {
    authServerOrigin: config.authServerOrigin,
    clientSecret: config.clientSecret,
    applicationId: application.applicationId,
  };
}

async function postExclusiveSession<T>(
  body: Record<string, unknown>,
  requestOrigin?: string,
): Promise<T> {
  const client = await resolveCentralSessionClient(requestOrigin);
  const endpoint = `${client.authServerOrigin}/api/sessions/exclusive`;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        app_id: client.applicationId,
        client_secret: client.clientSecret,
        slot_key: VMV_ADMIN_SESSION_SLOT_KEY,
        ...body,
      }),
      cache: "no-store",
    });
  } catch (err) {
    throw new Error(
      `Unable to reach Yet Vast Auth session coordination service: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { cause: err },
    );
  }

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const payloadMessage =
      typeof payload.safeMessage === "string"
        ? payload.safeMessage
        : typeof payload.message === "string"
          ? payload.message
          : null;
    const payloadCode = typeof payload.error === "string" ? payload.error : undefined;

    let message: string;
    let code: string | undefined = payloadCode;

    if (response.status === 404) {
      code = payloadCode ?? "EXCLUSIVE_SESSION_ENDPOINT_NOT_FOUND";
      message = payloadMessage
        ? `${payloadMessage} (POST ${endpoint}, HTTP 404).`
        : `Yet Vast Auth exclusive session endpoint not found (POST ${endpoint} returned HTTP 404). Verify that Yet Vast Auth has /api/sessions/exclusive deployed at ${client.authServerOrigin}.`;
    } else if (response.status === 401 || response.status === 403) {
      code = payloadCode ?? "EXCLUSIVE_SESSION_AUTH_FAILED";
      message =
        payloadMessage ??
        `Yet Vast Auth exclusive session authentication failed (POST ${endpoint}, HTTP ${response.status}).`;
    } else if (response.status >= 500) {
      code = payloadCode ?? "EXCLUSIVE_SESSION_SERVER_ERROR";
      message =
        payloadMessage ??
        `Yet Vast Auth exclusive session server error (POST ${endpoint}, HTTP ${response.status}).`;
    } else {
      message =
        payloadMessage ??
        `Yet Vast Auth exclusive session request failed (POST ${endpoint}, HTTP ${response.status}).`;
    }

    const err = new Error(message) as Error & {
      status?: number;
      code?: string;
      endpoint?: string;
    };
    err.status = response.status;
    err.endpoint = endpoint;
    if (code) {
      err.code = code;
    }
    throw err;
  }

  return payload as unknown as T;
}

/**
 * Atomically registers a new active VMV Admin session via central Yet Vast Auth
 * (`POST /api/sessions/exclusive`, `action: "register"`), immediately replacing
 * any prior active session across all tabs, devices, and instances.
 *
 * Strictly does NOT access VMV's own Firebase or Firestore.
 * Raw session IDs never leave VMV; only the SHA-256 hash is transmitted and persisted.
 */
export async function registerActiveVmvAdminSession(params: {
  sessionId: string;
  yvUserId: string;
  issuedAt: string;
  expiresAt: string;
  requestOrigin?: string;
}): Promise<{
  ok: true;
  applicationId: string;
  slotKey: string;
  yvUserId: string;
  issuedAt: string;
  expiresAt: string;
  replacedPrevious: boolean;
}> {
  if (!params.sessionId || !params.yvUserId) {
    throw new Error("sessionId and yvUserId are required to register the active VMV Admin session.");
  }

  const sessionIdHash = hashVmvAdminSessionId(params.sessionId);
  return postExclusiveSession(
    {
      action: "register",
      yv_user_id: params.yvUserId,
      session_id_hash: sessionIdHash,
      issued_at: params.issuedAt,
      expires_at: params.expiresAt,
    },
    params.requestOrigin,
  );
}

/**
 * Atomically clears the active VMV Admin session in central Yet Vast Auth ONLY
 * if it matches `sessionId`, preventing sign-out from a replaced session from
 * invalidating a newer active session.
 */
export async function clearActiveVmvAdminSessionIfMatches(
  sessionId: string,
  reason = "user_sign_out",
  requestOrigin?: string,
): Promise<boolean> {
  if (!sessionId) {
    return false;
  }
  const sessionIdHash = hashVmvAdminSessionId(sessionId);
  const result = await postExclusiveSession<{ ok: true; cleared: boolean }>(
    {
      action: "clear",
      session_id_hash: sessionIdHash,
      reason,
    },
    requestOrigin,
  );
  return Boolean(result.cleared);
}

/**
 * Validates that the given VMV Admin session matches the sole active session in
 * central Yet Vast Auth (`POST /api/sessions/exclusive`, `action: "validate"`)
 * and has not expired.
 *
 * Strictly does NOT access VMV's own Firebase or Firestore.
 */
export async function validateActiveVmvAdminSession(params: {
  yvUserId: string;
  sessionId?: string;
  requestOrigin?: string;
}): Promise<
  | { valid: true }
  | {
      valid: false;
      reason:
        | typeof VMV_ADMIN_SESSION_REPLACED
        | typeof VMV_ADMIN_SESSION_EXPIRED
        | typeof VMV_ADMIN_SESSION_REVOKED;
    }
> {
  if (!params.sessionId) {
    return { valid: false, reason: VMV_ADMIN_SESSION_REVOKED };
  }

  const sessionIdHash = hashVmvAdminSessionId(params.sessionId);
  const result = await postExclusiveSession<
    | { valid: true; expiresAt?: string }
    | {
        valid: false;
        reason:
          | typeof VMV_ADMIN_SESSION_REPLACED
          | typeof VMV_ADMIN_SESSION_EXPIRED
          | typeof VMV_ADMIN_SESSION_REVOKED;
      }
  >(
    {
      action: "validate",
      yv_user_id: params.yvUserId,
      session_id_hash: sessionIdHash,
    },
    params.requestOrigin,
  );

  if (result.valid) {
    return { valid: true };
  }
  return {
    valid: false,
    reason: result.reason || VMV_ADMIN_SESSION_REVOKED,
  };
}

/**
 * Returns a user-safe message for a revoked/replaced/expired VMV Admin session
 * without exposing internal session IDs, tokens, or security implementation details.
 */
export function getSafeSessionRevokedMessage(reason?: string): string {
  if (reason === VMV_ADMIN_SESSION_REPLACED) {
    return "Your VMV Admin session has ended because another sign-in became active. Please sign in again.";
  }
  if (reason === VMV_ADMIN_SESSION_EXPIRED) {
    return "Your VMV Admin session has expired. Please sign in again.";
  }
  return "Your session has expired or been signed out. Please sign in again.";
}
