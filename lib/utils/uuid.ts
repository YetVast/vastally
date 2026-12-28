/** Random version 4 UUID, in the browser and on the server. */
export function generateUUID(): string {
  const { crypto } = globalThis;
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  if (typeof crypto?.getRandomValues !== "function") {
    throw new Error(
      "Cryptographically secure random number generator is unavailable in the current environment."
    );
  }
  // Browsers offer `randomUUID` on secure (https) pages only.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

/** Short random id for a row or record, such as `edu-1f3a…`. */
export function generatePrefixedId(prefix: string): string {
  return `${prefix}-${generateUUID().replace(/-/g, "").slice(0, 12)}`;
}
