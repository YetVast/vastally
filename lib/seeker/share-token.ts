import crypto from "crypto";
import { getSessionSecret } from "@/lib/auth/signed-token";
import type { ProfileShareScope } from "@/types/profile-share";

export const SHARE_TOKEN_VERSION = "ps1" as const;
export const PUBLIC_NOTES_SCOPE: ProfileShareScope = "VIEW_PROFILE_AND_ADD_NOTES";

/** Anonymous note rate limits (enforced across both ephemeral IP buckets & persistent token windows). */
export const ANON_NOTE_IP_TOKEN_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const ANON_NOTE_IP_TOKEN_MAX = 5;
export const ANON_NOTE_IP_GLOBAL_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const ANON_NOTE_IP_GLOBAL_MAX = 15;
export const ANON_NOTE_TOKEN_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const ANON_NOTE_TOKEN_MAX = 20;

export function getShareTokenSecret(): string {
  const dedicated = process.env.SHARE_TOKEN_SECRET?.trim();
  if (dedicated) return dedicated;
  return getSessionSecret();
}

function computeShareTokenSignature(params: {
  nonce: string;
  unitId: string;
  profileId: string;
  authorUserId: string;
  scope: ProfileShareScope;
}): string {
  return crypto
    .createHmac("sha256", getShareTokenSecret())
    .update(
      `${SHARE_TOKEN_VERSION}\0${params.nonce}\0${params.unitId}\0${params.profileId}\0${params.authorUserId}\0${params.scope}`
    )
    .digest("base64url");
}

/**
 * Generates a cryptographically secure, unguessable, HMAC-signed capability token.
 *
 * Privacy invariant:
 * - The raw token (`ps1.<nonce>.<sig>`) contains ZERO user IDs, profile IDs, unit IDs,
 *   email addresses, session tokens, or internal database identifiers.
 * - The server stores only `tokenHash = SHA-256(rawToken)`.
 */
export function generateSignedProfileShareToken(params: {
  unitId: string;
  profileId: string;
  authorUserId: string;
  scope?: ProfileShareScope;
}): {
  rawToken: string;
  tokenHash: string;
  shareId: string;
} {
  const scope = params.scope ?? PUBLIC_NOTES_SCOPE;
  const nonce = crypto.randomBytes(24).toString("base64url"); // 192-bit CSPRNG entropy
  const sig = computeShareTokenSignature({
    nonce,
    unitId: params.unitId,
    profileId: params.profileId,
    authorUserId: params.authorUserId,
    scope,
  });
  const rawToken = `${SHARE_TOKEN_VERSION}.${nonce}.${sig}`;
  const tokenHash = hashShareToken(rawToken);
  const shareId = `shr_${crypto.randomBytes(12).toString("hex")}`;
  return { rawToken, tokenHash, shareId };
}

export function hashShareToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function parseShareToken(
  rawToken: string | null | undefined
): { version: string; nonce: string; signature: string } | null {
  if (!rawToken || typeof rawToken !== "string") return null;
  const trimmed = rawToken.trim();
  if (trimmed.length < 40 || trimmed.length > 200) return null;
  const parts = trimmed.split(".");
  if (parts.length !== 3) return null;
  const [version, nonce, signature] = parts;
  if (version !== SHARE_TOKEN_VERSION) return null;
  if (!/^[A-Za-z0-9_-]{24,64}$/.test(nonce)) return null;
  if (!/^[A-Za-z0-9_-]{32,86}$/.test(signature)) return null;
  return { version, nonce, signature };
}

/**
 * Verifies the HMAC-SHA256 binding of a raw token against the authoritative server record
 * using constant-time comparison.
 */
export function verifyShareTokenSignature(
  rawToken: string,
  binding: {
    unitId: string;
    profileId: string;
    authorUserId: string;
    scope: ProfileShareScope;
  }
): boolean {
  const parsed = parseShareToken(rawToken);
  if (!parsed) return false;
  const expectedSig = computeShareTokenSignature({
    nonce: parsed.nonce,
    unitId: binding.unitId,
    profileId: binding.profileId,
    authorUserId: binding.authorUserId,
    scope: binding.scope,
  });
  if (parsed.signature.length !== expectedSig.length) return false;
  return crypto.timingSafeEqual(
    Buffer.from(parsed.signature),
    Buffer.from(expectedSig)
  );
}

/**
 * Derives an irreversible, non-stored HMAC key from a request IP purely for in-memory
 * rate-limit bucketing. Raw IP addresses are never logged, persisted, or exposed.
 */
export function deriveEphemeralIpBucketKey(headers: {
  get(name: string): string | null;
}): string {
  const xff = headers.get("x-forwarded-for");
  const rawIp =
    (xff ? xff.split(",")[0]?.trim() : "") ||
    headers.get("x-real-ip")?.trim() ||
    "unknown";
  return crypto
    .createHmac("sha256", getShareTokenSecret())
    .update(`anon-ip-bucket\0${rawIp}`)
    .digest("hex")
    .slice(0, 24);
}

const ipTokenBuckets = new Map<string, number[]>();
const ipGlobalBuckets = new Map<string, number[]>();

function pruneBucket(map: Map<string, number[]>, key: string, cutoffMs: number): number[] {
  const existing = map.get(key);
  if (!existing) return [];
  const kept = existing.filter((ts) => ts >= cutoffMs);
  if (kept.length === 0) {
    map.delete(key);
  } else {
    map.set(key, kept);
  }
  return kept;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

/**
 * Checks and records an ephemeral per-IP and per-(IP, token) sliding-window rate limit.
 * Combined with the persisted per-token `recentSubmissionTimestamps` check inside
 * `profileShareService.submitAnonymousNote` for multi-instance serverless protection.
 */
export function checkAndRecordAnonymousNoteIpRateLimit(params: {
  ipBucketKey: string;
  tokenHash: string;
  nowMs?: number;
}): RateLimitCheckResult {
  const nowMs = params.nowMs ?? Date.now();
  const tokenPairKey = `${params.ipBucketKey}:${params.tokenHash.slice(0, 16)}`;

  const ipTokenHits = pruneBucket(
    ipTokenBuckets,
    tokenPairKey,
    nowMs - ANON_NOTE_IP_TOKEN_WINDOW_MS
  );
  if (ipTokenHits.length >= ANON_NOTE_IP_TOKEN_MAX) {
    const oldest = ipTokenHits[0]!;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((oldest + ANON_NOTE_IP_TOKEN_WINDOW_MS - nowMs) / 1000)
      ),
    };
  }

  const ipGlobalHits = pruneBucket(
    ipGlobalBuckets,
    params.ipBucketKey,
    nowMs - ANON_NOTE_IP_GLOBAL_WINDOW_MS
  );
  if (ipGlobalHits.length >= ANON_NOTE_IP_GLOBAL_MAX) {
    const oldest = ipGlobalHits[0]!;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((oldest + ANON_NOTE_IP_GLOBAL_WINDOW_MS - nowMs) / 1000)
      ),
    };
  }

  ipTokenHits.push(nowMs);
  ipGlobalHits.push(nowMs);
  ipTokenBuckets.set(tokenPairKey, ipTokenHits);
  ipGlobalBuckets.set(params.ipBucketKey, ipGlobalHits);

  // Soft bound memory growth
  if (ipTokenBuckets.size > 5000) {
    const firstKey = ipTokenBuckets.keys().next().value;
    if (firstKey) ipTokenBuckets.delete(firstKey);
  }
  if (ipGlobalBuckets.size > 5000) {
    const firstKey = ipGlobalBuckets.keys().next().value;
    if (firstKey) ipGlobalBuckets.delete(firstKey);
  }

  return { allowed: true };
}

export function resetAnonymousNoteRateLimitsForTesting(): void {
  ipTokenBuckets.clear();
  ipGlobalBuckets.clear();
}

/**
 * Sanitizes anonymous note text: removes unsafe ASCII control characters (keeping newlines/tabs)
 * and trims surrounding whitespace.
 */
export function sanitizeAnonymousNoteMessage(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n/g, "\n")
    .trim();
}
