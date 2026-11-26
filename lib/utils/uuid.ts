/**
 * Centralized, cryptographically secure UUID and identifier generation utility.
 *
 * Designed for universal execution across client-side browsers and server-side runtimes.
 * Does not import Node.js-only modules statically, preventing Webpack bundling issues.
 *
 * Conforms to RFC 4122 version 4 UUID specification.
 */

declare const __non_webpack_require__: undefined | ((module: string) => any);

// Global crypto accessor safe across browser, web worker, and Node.js environments
function getWebCrypto(): Crypto | undefined {
  if (typeof globalThis !== "undefined" && globalThis.crypto) {
    return globalThis.crypto;
  }
  if (typeof window !== "undefined" && window.crypto) {
    return window.crypto;
  }
  if (typeof self !== "undefined" && self.crypto) {
    return self.crypto;
  }
  return undefined;
}

/**
 * Generates an RFC 4122 version 4 UUID string.
 *
 * Resolution strategy:
 * 1. Checks `globalThis.crypto.randomUUID()` (standard in modern browsers and Node 19+).
 * 2. Secure fallback: uses `crypto.getRandomValues()` if `randomUUID()` is not present (older browsers / restricted contexts).
 * 3. Server fallback: uses Node.js `crypto` via dynamic non-webpack require if Web Crypto is absent.
 * 4. Never falls back to `Math.random()`. Throws if no cryptographically secure source is found.
 */
export function generateUUID(): string {
  const webCrypto = getWebCrypto();

  // 1. Primary: native randomUUID on Web Crypto API
  if (typeof webCrypto?.randomUUID === "function") {
    return webCrypto.randomUUID();
  }

  // 2. Cryptographic fallback: getRandomValues() formatting an RFC 4122 v4 UUID
  if (typeof webCrypto?.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    webCrypto.getRandomValues(bytes);

    // Set version bits: 4 (0100) in byte 6
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    // Set variant bits: RFC 4122 (10xx) in byte 8
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }

  // 3. Server-side Node.js fallback (without static import to prevent browser bundling)
  if (typeof process !== "undefined" && process.versions?.node) {
    try {
      const nodeCrypto = typeof __non_webpack_require__ !== "undefined"
        ? __non_webpack_require__("crypto")
        : typeof require !== "undefined"
          ? require("crypto")
          : undefined;

      if (nodeCrypto) {
        if (typeof nodeCrypto.randomUUID === "function") {
          return nodeCrypto.randomUUID();
        }
        if (typeof nodeCrypto.randomBytes === "function") {
          const bytes = nodeCrypto.randomBytes(16);
          bytes[6] = (bytes[6] & 0x0f) | 0x40;
          bytes[8] = (bytes[8] & 0x3f) | 0x80;
          const hex = bytes.toString("hex");
          return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
        }
      }
    } catch {
      // Fall through to error
    }
  }

  throw new Error(
    "Cryptographically secure random number generator is unavailable in the current environment."
  );
}

/**
 * Drop-in alias for generateUUID matching standard randomUUID API.
 */
export const randomUUID = generateUUID;

/**
 * Generates a cryptographically secure random ID with a custom prefix.
 * Replaces insecure Math.random() patterns across the UI.
 *
 * @param prefix - Prefix string, e.g. "edu", "emp", "new"
 */
export function generatePrefixedId(prefix: string): string {
  const uuid = generateUUID();
  const compact = uuid.replace(/-/g, "").slice(0, 12);
  return `${prefix}-${compact}`;
}
