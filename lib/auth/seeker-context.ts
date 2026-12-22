import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { getSessionSecret } from "@/lib/auth/session";
import type { VastSessionUser } from "@/types/user";
import type { VmvSeekerRecord, VmvSeekerUnitContext } from "@/types/vmv-seeker";

export const SEEKER_CONTEXT_COOKIE_NAME = "vmv_seeker_context";
const TOKEN_DOMAIN_PREFIX = "vmv-seeker-context-v1.";
const DEFAULT_CONTEXT_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

export interface SeekerContextTokenPayload extends VmvSeekerUnitContext {
  v: 1;
  sessionId: string;
  iat: number;
  exp: number;
  nonce: string;
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, "utf-8").toString("base64url");
}

function base64UrlDecode(value: string): string {
  return Buffer.from(value, "base64url").toString("utf-8");
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${TOKEN_DOMAIN_PREFIX}${encodedPayload}`)
    .digest("base64url");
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
    const err = new Error(
      "Cannot issue unit-bound Seeker context for a pending or inactive registration."
    ) as Error & { status?: number; code?: string };
    err.status = 403;
    err.code = seeker.status === "SUSPENDED" ? "SEEKER_SUSPENDED" : "SEEKER_NOT_ACTIVE";
    throw err;
  }

  if (seeker.role !== "SEEKER") {
    const err = new Error("Invalid Seeker role for unit context token.") as Error & {
      status?: number;
    };
    err.status = 403;
    throw err;
  }

  if (seeker.yvUserId.trim().toLowerCase() !== sessionUser.yvUserId.trim().toLowerCase()) {
    const err = new Error(
      "Forbidden: Seeker registration does not belong to the authenticated identity."
    ) as Error & { status?: number; code?: string };
    err.status = 403;
    err.code = "INVALID_SEEKER_CONTEXT";
    throw err;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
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

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encodedPayload);
  return {
    token: `${encodedPayload}.${signature}`,
    maxAgeSeconds,
    payload,
  };
}

/**
 * Verifies signature, expiration, schema version, and optional binding to the
 * current verified Yet Vast Auth session user and session ID.
 */
export function verifySeekerContextToken(
  token: string | null | undefined,
  expectedSession?: Pick<VastSessionUser, "yvUserId" | "sessionId"> | null
): SeekerContextTokenPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSignature = signPayload(encodedPayload);
  if (signature.length !== expectedSignature.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encodedPayload)) as Partial<SeekerContextTokenPayload>;
    const nowSeconds = Math.floor(Date.now() / 1000);

    if (parsed.v !== 1) return null;
    if (parsed.role !== "SEEKER") return null;
    if (typeof parsed.exp !== "number" || parsed.exp <= nowSeconds) return null;
    if (
      typeof parsed.yvUserId !== "string" ||
      !parsed.yvUserId.trim() ||
      typeof parsed.seekerId !== "string" ||
      !parsed.seekerId.trim() ||
      typeof parsed.unitId !== "string" ||
      !parsed.unitId.trim() ||
      typeof parsed.unitSlug !== "string" ||
      !parsed.unitSlug.trim() ||
      typeof parsed.sessionId !== "string" ||
      !parsed.sessionId.trim()
    ) {
      return null;
    }

    if (expectedSession) {
      if (parsed.yvUserId.trim().toLowerCase() !== expectedSession.yvUserId.trim().toLowerCase()) {
        return null;
      }
      if (
        expectedSession.sessionId &&
        expectedSession.sessionId.trim() &&
        parsed.sessionId !== expectedSession.sessionId.trim()
      ) {
        return null;
      }
    }

    return parsed as SeekerContextTokenPayload;
  } catch {
    return null;
  }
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
