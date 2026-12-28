import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { nowInSeconds, signToken, verifyToken } from "@/lib/auth/signed-token";
import { HttpError } from "@/lib/errors";
import type { VastSessionUser } from "@/types/user";
import type { VmvSeekerRecord, VmvSeekerUnitContext } from "@/types/vmv-seeker";

export const SEEKER_CONTEXT_COOKIE_NAME = "vmv_seeker_context";
const TOKEN_PURPOSE = "vmv-seeker-context-v1.";
const DEFAULT_CONTEXT_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface SeekerContextTokenPayload extends VmvSeekerUnitContext {
  v: 1;
  sessionId: string;
  iat: number;
  exp: number;
  nonce: string;
}

/**
 * Signs a tamper-evident, host-bound VMV unit-context token strictly for an ACTIVE,
 * identity-linked Seeker registration. Refuses pending or unlinked registrations.
 */
export function signSeekerContextToken(params: {
  seeker: Pick<VmvSeekerRecord, "seekerId" | "yvUserId" | "unitId" | "unitSlug" | "role" | "status">;
  sessionUser: Pick<VastSessionUser, "yvUserId" | "sessionId"> & { exp?: number };
  ttlSeconds?: number;
}): { token: string; maxAgeSeconds: number; payload: SeekerContextTokenPayload } {
  const { seeker, sessionUser } = params;
  if (seeker.status !== "ACTIVE" || !seeker.yvUserId || !seeker.yvUserId.trim()) {
    throw new HttpError(
      403,
      "Cannot issue unit-bound Seeker context for a pending or inactive registration.",
      seeker.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE"
    );
  }
  if (
    seeker.role !== "SEEKER" ||
    seeker.yvUserId.trim().toLowerCase() !== sessionUser.yvUserId.trim().toLowerCase()
  ) {
    throw new HttpError(
      403,
      "Forbidden: Seeker registration does not belong to the authenticated identity.",
      "INVALID_SEEKER_CONTEXT"
    );
  }

  const nowSeconds = nowInSeconds();
  const requestedTtl = params.ttlSeconds ?? DEFAULT_CONTEXT_TTL_SECONDS;
  const maxSessionRemaining =
    typeof sessionUser.exp === "number" ? Math.max(0, sessionUser.exp - nowSeconds) : requestedTtl;
  const maxAgeSeconds = Math.min(requestedTtl, maxSessionRemaining);

  const sessionId =
    sessionUser.sessionId && sessionUser.sessionId.trim()
      ? sessionUser.sessionId.trim()
      : crypto.randomBytes(16).toString("hex");

  const payload: SeekerContextTokenPayload = {
    v: 1,
    yvUserId: seeker.yvUserId.trim(),
    seekerId: seeker.seekerId,
    unitId: seeker.unitId,
    unitSlug: seeker.unitSlug.trim().toLowerCase(),
    role: "SEEKER",
    sessionId,
    iat: nowSeconds,
    exp: nowSeconds + maxAgeSeconds,
    nonce: crypto.randomBytes(12).toString("hex"),
  };

  return { token: signToken(payload, TOKEN_PURPOSE), maxAgeSeconds, payload };
}

/**
 * Verifies signature, expiration, schema version, and optional binding to the
 * current verified Yet Vast Auth session user and session ID.
 */
export function verifySeekerContextToken(
  token: string | null | undefined,
  expectedSession?: Pick<VastSessionUser, "yvUserId" | "sessionId"> | null
): SeekerContextTokenPayload | null {
  const payload = verifyToken<SeekerContextTokenPayload>(token, TOKEN_PURPOSE);
  if (!payload || payload.v !== 1 || payload.role !== "SEEKER") return null;
  const { yvUserId, seekerId, unitId, unitSlug, sessionId } = payload;
  const isFilled = (value: unknown): value is string =>
    typeof value === "string" && value.trim() !== "";
  if (![yvUserId, seekerId, unitId, unitSlug, sessionId].every(isFilled)) return null;

  if (expectedSession) {
    const expectedSessionId = expectedSession.sessionId?.trim();
    if (
      yvUserId!.trim().toLowerCase() !== expectedSession.yvUserId.trim().toLowerCase() ||
      (expectedSessionId && sessionId !== expectedSessionId)
    ) {
      return null;
    }
  }
  return payload as SeekerContextTokenPayload;
}

/**
 * Reads and verifies the current host-bound `vmv_seeker_context` cookie.
 * Returns `{ present: false, payload: null }` when absent, or `{ present: true, payload: null }`
 * when present but tampered, expired, or bound to a different user/session.
 */
export async function readSeekerContextCookie(
  expectedSession?: Pick<VastSessionUser, "yvUserId" | "sessionId"> | null
): Promise<{ present: boolean; payload: SeekerContextTokenPayload | null }> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(SEEKER_CONTEXT_COOKIE_NAME)?.value;
    if (!raw) {
      return { present: false, payload: null };
    }
    return {
      present: true,
      payload: verifySeekerContextToken(raw, expectedSession),
    };
  } catch {
    return { present: false, payload: null };
  }
}

/**
 * Writes the host-bound HttpOnly unit-context cookie (never sets Domain).
 */
export function setSeekerContextCookie(
  response: NextResponse,
  token: string,
  maxAgeSeconds: number
): void {
  response.cookies.set({
    name: SEEKER_CONTEXT_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.max(60, maxAgeSeconds),
  });
}

/**
 * Clears the host-bound unit-context cookie without touching Yet Vast Auth cookies.
 */
export function clearSeekerContextCookie(response: NextResponse): void {
  response.cookies.delete(SEEKER_CONTEXT_COOKIE_NAME);
}
