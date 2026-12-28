import crypto from "crypto";
import { cookies } from "next/headers";
import { nowInSeconds, signToken, verifyToken } from "@/lib/auth/signed-token";
import type { VastSessionPayload, VastSessionUser } from "@/types/user";

export const SESSION_COOKIE_NAME = "yv_alliance_session";
export const OAUTH_COOKIE_NAME = "yv_alliance_oauth_flow";
const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
/** Sessions were always signed without a purpose; keep it that way so nobody is signed out. */
const SESSION_PURPOSE = "";

export type VerifiedSessionUserWithClaims = VastSessionUser & {
  iat?: number;
  exp?: number;
};

/** Creates a signed session token with its own `sessionId`. */
export function signSessionToken(
  user: VastSessionUser,
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS
): string {
  const iat = nowInSeconds();
  return signToken<VastSessionPayload>(
    {
      ...user,
      sessionId: user.sessionId || crypto.randomBytes(16).toString("hex"),
      iat,
      exp: iat + ttlSeconds,
    },
    SESSION_PURPOSE
  );
}

/** Verifies a signed session token. Returns null if invalid or expired. */
export function verifySessionToken(token: string | undefined): VastSessionPayload | null {
  const payload = verifyToken<VastSessionPayload>(token, SESSION_PURPOSE);
  return payload?.yvUserId && payload.role ? (payload as VastSessionPayload) : null;
}

/** The signed-in user according to the session cookie, or null. */
export async function getSessionUser(): Promise<VerifiedSessionUserWithClaims | null> {
  try {
    return verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
  } catch {
    return null;
  }
}
