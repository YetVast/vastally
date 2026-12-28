import crypto from "crypto";

const MIN_SECRET_LENGTH = 32;
const DEV_SECRET = "dev-insecure-session-secret-change-in-production-vmv-2026";

export function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET || process.env.YETVAST_SESSION_SECRET;
  if (process.env.NODE_ENV === "production" && (secret?.length ?? 0) < MIN_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be set to at least ${MIN_SECRET_LENGTH} characters in production.`
    );
  }
  return secret || DEV_SECRET;
}

/** Constant-time comparison, so response times never reveal how much of a secret matched. */
export function secureEquals(actual: string, expected: string): boolean {
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sign(encodedPayload: string, purpose: string): string {
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(`${purpose}${encodedPayload}`)
    .digest("base64url");
}

export function nowInSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

/**
 * Makes a tamper-proof token that expires. `purpose` is part of the signature, so a token issued for
 * one use is refused everywhere else.
 */
export function signToken<T extends { exp: number }>(payload: T, purpose: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  return `${encoded}.${sign(encoded, purpose)}`;
}

/** Returns the payload of a genuine token that has not expired, otherwise null. */
export function verifyToken<T extends { exp: number }>(
  token: string | null | undefined,
  purpose: string
): Partial<T> | null {
  const [encoded, signature, ...rest] = (token ?? "").split(".");
  if (!encoded || !signature || rest.length > 0) return null;
  if (!secureEquals(signature, sign(encoded, purpose))) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as Partial<T>;
    return typeof payload?.exp === "number" && payload.exp > nowInSeconds() ? payload : null;
  } catch {
    return null;
  }
}
