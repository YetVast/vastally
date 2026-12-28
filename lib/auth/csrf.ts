import crypto from "crypto";
import type { NextRequest } from "next/server";
import { nowInSeconds, signToken, verifyToken } from "@/lib/auth/signed-token";
import { HttpError } from "@/lib/errors";
import type { VastSessionUser } from "@/types/user";

export const CSRF_HEADER = "x-csrf-token";
const CSRF_PURPOSE = "vmv-csrf-v1.";
const DEFAULT_TTL_SECONDS = 2 * 60 * 60;

type CsrfUser = Pick<VastSessionUser, "yvUserId">;
interface CsrfTokenPayload {
  sub: string;
  exp: number;
  nonce: string;
}

export class CsrfValidationError extends HttpError {
  constructor(message: string) {
    super(403, message, "CSRF_INVALID");
    this.name = "CsrfValidationError";
  }
}

/** A short-lived token proving that a request was made by this app's own pages for this user. */
export function issueCsrfToken(user: CsrfUser, ttlSeconds = DEFAULT_TTL_SECONDS): string {
  return signToken<CsrfTokenPayload>(
    {
      sub: user.yvUserId,
      exp: nowInSeconds() + ttlSeconds,
      nonce: crypto.randomBytes(12).toString("hex"),
    },
    CSRF_PURPOSE
  );
}

export function verifyCsrfToken(token: string | null | undefined, user: CsrfUser): boolean {
  const payload = verifyToken<CsrfTokenPayload>(token, CSRF_PURPOSE);
  return Boolean(payload?.sub) && payload?.sub === user.yvUserId;
}

function parseOrigin(raw: string | null | undefined): string | null {
  return raw && URL.canParse(raw.trim()) ? new URL(raw.trim()).origin : null;
}

/** Refuses requests that another website made a visitor's browser send. */
export function assertSameOriginMutation(request: NextRequest): void {
  if (request.headers.get("sec-fetch-site")?.trim().toLowerCase() === "cross-site") {
    throw new CsrfValidationError("Cross-site mutation requests are forbidden.");
  }
  const approvedOrigin =
    parseOrigin(process.env.NEXT_PUBLIC_APP_ORIGIN) ??
    parseOrigin(process.env.APP_ORIGIN) ??
    request.nextUrl.origin;
  const sender = request.headers.get("origin") || request.headers.get("referer");
  if (sender && parseOrigin(sender) !== approvedOrigin) {
    throw new CsrfValidationError("The request did not come from the approved application origin.");
  }
}

export function assertProtectedMutation(request: NextRequest, user: CsrfUser): void {
  assertSameOriginMutation(request);
  if (!verifyCsrfToken(request.headers.get(CSRF_HEADER), user)) {
    throw new CsrfValidationError("Invalid or missing CSRF token.");
  }
}
