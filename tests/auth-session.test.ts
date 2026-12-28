import { describe, expect, it } from "vitest";
import { signSessionToken, verifySessionToken } from "@/lib/auth/session";
import { resolveUserRole } from "@/lib/auth/rbac";
import { VastSessionUser } from "@/types/user";

describe("Session Management & RBAC Security", () => {
  const sampleUser: VastSessionUser = {
    yvUserId: "yvnowyv",
    role: "ADMIN",
    displayName: "Yagnik Patel",
    email: "yvnowyv@gmail.com",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-11-16T22:00:00.000Z",
  };

  it("signs and successfully verifies a valid host-bound session token", () => {
    const token = signSessionToken(sampleUser);
    expect(typeof token).toBe("string");
    expect(token.split(".")).toHaveLength(2);

    const verified = verifySessionToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.yvUserId).toBe("yvnowyv");
    expect(verified?.role).toBe("ADMIN");
    expect(verified?.displayName).toBe("Yagnik Patel");
    expect(verified?.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it("rejects tampered session tokens", () => {
    const token = signSessionToken(sampleUser);
    const [payload, sig] = token.split(".");

    // Alter payload data
    const tamperedPayload = Buffer.from(
      JSON.stringify({ ...sampleUser, role: "SUPER_ADMIN" })
    ).toString("base64url");

    const tamperedToken = `${tamperedPayload}.${sig}`;
    expect(verifySessionToken(tamperedToken)).toBeNull();

    // Alter signature
    const badSigToken = `${payload}.${sig.slice(0, -2)}xx`;
    expect(verifySessionToken(badSigToken)).toBeNull();
  });

  it("rejects expired session tokens", () => {
    // Expired TTL (-10 seconds)
    const expiredToken = signSessionToken(sampleUser, -10);
    expect(verifySessionToken(expiredToken)).toBeNull();
  });

  it("identifies single-ID VMV_ADMIN from YETVAST_VMV_ADMIN_USER_ID and fails closed when missing or multi-valued", () => {
    const prevSingle = process.env.YETVAST_VMV_ADMIN_USER_ID;
    const prevMulti = process.env.YETVAST_VMV_ADMIN_USER_IDS;
    const prevLegacy = process.env.YETVAST_APP_ADMIN_USER_IDS;

    try {
      delete process.env.YETVAST_VMV_ADMIN_USER_ID;
      process.env.YETVAST_VMV_ADMIN_USER_IDS = "yvnowyv";
      process.env.YETVAST_APP_ADMIN_USER_IDS = "yvnowyv";
      // Legacy env vars alone must NEVER grant VMV_ADMIN
      expect(resolveUserRole("yvnowyv")).toBe("SEEKER");

      // Multi-value / comma-separated / array values must fail closed
      process.env.YETVAST_VMV_ADMIN_USER_ID = "yvnowyv,admin_user";
      expect(resolveUserRole("yvnowyv")).toBe("SEEKER");
      process.env.YETVAST_VMV_ADMIN_USER_ID = '["yvnowyv"]';
      expect(resolveUserRole("yvnowyv")).toBe("SEEKER");
      process.env.YETVAST_VMV_ADMIN_USER_ID = "   ";
      expect(resolveUserRole("yvnowyv")).toBe("SEEKER");

      // Single canonical Yet Vast ID succeeds (case-insensitive)
      process.env.YETVAST_VMV_ADMIN_USER_ID = "yvnowyv";
      expect(resolveUserRole("yvnowyv")).toBe("VMV_ADMIN");
      expect(resolveUserRole("YVNOWYV")).toBe("VMV_ADMIN");
      expect(resolveUserRole("regular_seeker")).toBe("SEEKER");
    } finally {
      if (prevSingle === undefined) delete process.env.YETVAST_VMV_ADMIN_USER_ID;
      else process.env.YETVAST_VMV_ADMIN_USER_ID = prevSingle;
      if (prevMulti === undefined) delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
      else process.env.YETVAST_VMV_ADMIN_USER_IDS = prevMulti;
      if (prevLegacy === undefined) delete process.env.YETVAST_APP_ADMIN_USER_IDS;
      else process.env.YETVAST_APP_ADMIN_USER_IDS = prevLegacy;
    }
  });
});
