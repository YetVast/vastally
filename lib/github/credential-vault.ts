/**
 * Server-only AES-256-GCM encryption for persisted GitHub OAuth access tokens.
 * Tokens are encrypted at rest before being stored in Firestore or in-memory store.
 */
import crypto from "crypto";

interface EncryptedTokenEnvelope {
  ciphertext: string;
  iv: string;
  tag: string;
}

function getEncryptionKey(): Buffer {
  const rawKey =
    process.env.CREDENTIAL_ENCRYPTION_KEY ||
    process.env.YETVAST_CREDENTIAL_ENCRYPTION_KEY ||
    process.env.SESSION_SECRET ||
    process.env.YETVAST_SESSION_SECRET;

  if (!rawKey || rawKey.trim() === "") {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "CREDENTIAL_ENCRYPTION_KEY or SESSION_SECRET must be defined in production."
      );
    }
    return crypto
      .createHash("sha256")
      .update("vastalliance-dev-github-vault-key")
      .digest();
  }

  try {
    const decoded = Buffer.from(rawKey, "base64");
    if (decoded.length === 32) return decoded;
  } catch {
    // Fallback to SHA-256 derivation
  }

  return crypto.createHash("sha256").update(rawKey).digest();
}

export function encryptGitHubToken(plaintextToken: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);

  let ciphertext = cipher.update(plaintextToken, "utf8", "hex");
  ciphertext += cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");

  const envelope: EncryptedTokenEnvelope = {
    ciphertext,
    iv: iv.toString("hex"),
    tag,
  };

  return Buffer.from(JSON.stringify(envelope)).toString("base64url");
}

export function decryptGitHubToken(serialized: string): string | null {
  try {
    const raw = Buffer.from(serialized, "base64url").toString("utf8");
    const envelope = JSON.parse(raw) as EncryptedTokenEnvelope;

    const key = getEncryptionKey();
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(envelope.iv, "hex")
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, "hex"));

    let plaintext = decipher.update(envelope.ciphertext, "hex", "utf8");
    plaintext += decipher.final("utf8");
    return plaintext;
  } catch {
    return null;
  }
}
