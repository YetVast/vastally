import crypto from "crypto";
import { getSessionSecret } from "@/lib/auth/signed-token";
import type { ProfileShareScope } from "@/types/profile-share";

export const SHARE_TOKEN_VERSION = "ps1" as const;
export const PUBLIC_NOTES_SCOPE: ProfileShareScope = "VIEW_PROFILE_AND_ADD_NOTES";

/** How many notes one link takes, whoever writes them. Counted in the database. */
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
