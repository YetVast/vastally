import { describe, expect, it, vi } from "vitest";
import { generatePrefixedId, generateUUID, randomUUID } from "@/lib/utils/uuid";

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

describe("Centralized Cryptographically Secure UUID Utility", () => {
  it("generates an RFC 4122 version 4 compliant UUID string", () => {
    const id = generateUUID();
    expect(id).toMatch(UUID_V4_REGEX);
  });

  it("exports randomUUID as an alias for generateUUID", () => {
    expect(randomUUID).toBe(generateUUID);
    const id = randomUUID();
    expect(id).toMatch(UUID_V4_REGEX);
  });

  it("generates 1,000 distinct, collision-resistant UUIDs", () => {
    const set = new Set<string>();
    const count = 1000;
    for (let i = 0; i < count; i++) {
      const id = generateUUID();
      expect(id).toMatch(UUID_V4_REGEX);
      set.add(id);
    }
    expect(set.size).toBe(count);
  });

  it("generates secure prefixed IDs replacing Math.random patterns", () => {
    const eduId = generatePrefixedId("edu");
    expect(eduId).toMatch(/^edu-[0-9a-f]{12}$/i);

    const empId = generatePrefixedId("emp");
    expect(empId).toMatch(/^emp-[0-9a-f]{12}$/i);

    const newId = generatePrefixedId("new");
    expect(newId).toMatch(/^new-[0-9a-f]{12}$/i);
    expect(newId.startsWith("new-")).toBe(true);
  });

  it("falls back gracefully to crypto.getRandomValues when randomUUID is unavailable", () => {
    const originalRandomUUID = globalThis.crypto?.randomUUID;

    try {
      // Simulate older browser without crypto.randomUUID
      if (globalThis.crypto) {
        // @ts-expect-error test mock
        delete globalThis.crypto.randomUUID;
      }

      const id = generateUUID();
      expect(id).toMatch(UUID_V4_REGEX);

      // Verify version digit is 4 and variant is 8, 9, a, or b
      const parts = id.split("-");
      expect(parts[2].startsWith("4")).toBe(true);
      expect(["8", "9", "a", "b", "A", "B"]).toContain(parts[3][0]);
    } finally {
      if (originalRandomUUID && globalThis.crypto) {
        globalThis.crypto.randomUUID = originalRandomUUID;
      }
    }
  });

  it("falls back to Node.js crypto when WebCrypto global is unavailable", () => {
    const originalCrypto = globalThis.crypto;

    try {
      // Simulate non-browser environment without Web Crypto
      // @ts-expect-error test mock
      delete globalThis.crypto;

      const id = generateUUID();
      expect(id).toMatch(UUID_V4_REGEX);
    } finally {
      if (originalCrypto) {
        globalThis.crypto = originalCrypto;
      }
    }
  });

  it("throws a descriptive error when no cryptographically secure source is available", () => {
    const originalCrypto = globalThis.crypto;
    const originalProcess = globalThis.process;

    try {
      // @ts-expect-error test mock
      delete globalThis.crypto;
      // @ts-expect-error test mock
      delete globalThis.process;

      expect(() => generateUUID()).toThrow(
        /Cryptographically secure random number generator is unavailable/i
      );
    } finally {
      if (originalCrypto) {
        globalThis.crypto = originalCrypto;
      }
      if (originalProcess) {
        globalThis.process = originalProcess;
      }
    }
  });
});
