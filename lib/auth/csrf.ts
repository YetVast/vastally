import crypto from "crypto";
import { NextRequest } from "next/server";
import { getSessionSecret } from "@/lib/auth/session";
import { VastSessionUser } from "@/types/user";

const DEFAULT_CSRF_TTL_SECONDS = 2 * 60 * 60; // 2 hours

interface CsrfTokenPayload {
  sub: string;
  scope: string;
  iat: number;
  exp: number;
  nonce: string;
}

export class CsrfValidationError extends Error {
  public readonly status = 403;

  constructor(message: string) {
    super(message);
    this.name = "CsrfValidationError";
  }
}

export function issueCsrfToken(
  user: VastSessionUser,
  scope: string,
  ttlSeconds = DEFAULT_CSRF_TTL_SECONDS
): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const payload: CsrfTokenPayload = {
    sub: user.yvUserId,
    scope,
    iat: nowSeconds,
    exp: nowSeconds + ttlSeconds,
    nonce: crypto.randomBytes(12).toString("hex"),
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  return `${encoded}.${signature}`;
}

export function verifyCsrfToken(
  token: string | null | undefined,
  user: VastSessionUser,
  scope: string
): boolean {
  if (!token || typeof token !== "string" || !token.includes(".")) {
    return false;
  }

  const parts = token.split(".");
  if (parts.length !== 2) return false;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return false;

  const expectedSig = crypto
    .createHmac("sha256", getSessionSecret())
    .update(encoded)
    .digest("base64url");

  if (signature.length !== expectedSig.length) {
    return false;
  }
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
    return false;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf-8")
    ) as Partial<CsrfTokenPayload>;

    const nowSeconds = Math.floor(Date.now() / 1000);
    if (!payload.exp || payload.exp < nowSeconds) return false;
    if (!payload.sub || payload.sub !== user.yvUserId) return false;
    if (!payload.scope || payload.scope !== scope) return false;

    return true;
  } catch {
    return false;
  }
}

function normalizeOrigin(raw: string): string | null {
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

/**
 * Enforces same-origin protections per VastAlliance's security standard
 * (`docs/security/AUTHORIZATION_AND_SECURITY.md`): validates `Sec-Fetch-Site`,
 * `Origin`, and `Referer` against the approved application origin.
 */
export function assertSameOriginMutation(request: NextRequest): void {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite === "cross-site") {
    throw new CsrfValidationError("Cross-site mutation requests are forbidden.");
  }

  const configuredOriginRaw =
    process.env.NEXT_PUBLIC_APP_ORIGIN?.trim() || process.env.APP_ORIGIN?.trim();
  const approvedOrigin =
    (configuredOriginRaw ? normalizeOrigin(configuredOriginRaw) : null) || request.nextUrl.origin;

  const originHeader = request.headers.get("origin")?.trim();
  if (originHeader) {
    const parsedOrigin = normalizeOrigin(originHeader);
    if (!parsedOrigin || parsedOrigin !== approvedOrigin) {
      throw new CsrfValidationError("Origin header does not match the approved application origin.");
    }
    return;
  }

  const refererHeader = request.headers.get("referer")?.trim();
  if (refererHeader) {
    const parsedRefererOrigin = normalizeOrigin(refererHeader);
    if (!parsedRefererOrigin || parsedRefererOrigin !== approvedOrigin) {
      throw new CsrfValidationError("Referer header does not match the approved application origin.");
    }
  }
}

/**
 * Validates both same-origin request headers and the signed per-user CSRF token.
 */
export function assertProtectedMutation(
  request: NextRequest,
  user: VastSessionUser,
  scope: string,
  bodyToken?: string | null
): void {
  assertSameOriginMutation(request);

  const token = request.headers.get("x-csrf-token")?.trim() || bodyToken?.trim() || "";
  if (!verifyCsrfToken(token, user, scope)) {
    throw new CsrfValidationError("Invalid or missing CSRF token.");
  }
}
