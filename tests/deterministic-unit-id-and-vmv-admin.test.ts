import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  resetAllStoresForTesting,
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setSubmissionStoreForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import {
  assertVmvAdmin,
  getConfiguredVmvAdminUserId,
  isVmvAdminUserId,
  resolvePlatformRoleAndUnits,
} from "@/lib/auth/rbac";
import {
  formatUtcUnitTimestamp,
  generateUnitId,
  normalizeUnitNameForId,
} from "@/lib/vmv/unit-id";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import { registerActiveVmvAdminSession } from "@/lib/auth/vmv-admin-session";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
  usePathname: vi.fn(() => "/vmv-admin"),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

describe("Deterministic VMV Unit IDs", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const APP_ORIGIN = "http://localhost:3000";
  const SECRET = "det-unit-id-test-secret-32chars!";
  let vmvStore: InMemoryVmvControlPlaneStore;

  const vmvAdmin: VastSessionUser = {
    yvUserId: "yv_single_admin",
    role: "VMV_ADMIN",
    displayName: "VMV Platform Admin",
    email: "vmv-admin@example.test",
    provider: "google",
    authenticatedAt: "2026-12-22T14:30:00.000Z",
    sessionId: "sess_vmv_single_01",
  };

  beforeEach(async () => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: "yv_single_admin",
      SESSION_SECRET: "det-unit-id-session-secret-2026!",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_AUTH_CLIENT_SECRET: SECRET,
      GITHUB_REPO_BRANCH: "main",
    };

    resetAllStoresForTesting();
    vmvStore = new InMemoryVmvControlPlaneStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

    const mock = createMockYetVastCentralStorage({
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: SECRET,
      assignedOwner: "det-owner",
    });
    globalThis.fetch = mock.fetchImpl;
    await registerActiveVmvAdminSession({
      sessionId: vmvAdmin.sessionId!,
      yvUserId: vmvAdmin.yvUserId,
      issuedAt: vmvAdmin.authenticatedAt,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    mockSessionHolder.user = vmvAdmin;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("formats the documented Hyderabad example accurately in UTC", () => {
    const ts = new Date("2026-12-22T14:35:08.000Z");
    expect(generateUnitId("Hyderabad", ts)).toBe("hyderabad_unit2026Dec22143508");
  });

  it("uses title-case three-letter English month abbreviations for all 12 months", () => {
    const expectedMonths = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    expectedMonths.forEach((abbr, idx) => {
      const date = new Date(Date.UTC(2026, idx, 5, 9, 4, 3));
      expect(formatUtcUnitTimestamp(date)).toBe(`2026${abbr}05090403`);
    });
  });

  it("formats 24-hour timestamps and produces timezone-independent UTC IDs", () => {
    expect(formatUtcUnitTimestamp(new Date("2026-01-01T00:05:09.000Z"))).toBe("2026Jan01000509");
    expect(formatUtcUnitTimestamp(new Date("2026-06-15T23:59:59.999Z"))).toBe("2026Jun15235959");

    // Same instant expressed in IST (+05:30) and PST (-08:00) must produce the exact same UTC ID
    const fromIst = new Date("2026-12-22T20:05:08+05:30");
    const fromPst = new Date("2026-12-22T06:35:08-08:00");
    expect(generateUnitId("Hyderabad", fromIst)).toBe("hyderabad_unit2026Dec22143508");
    expect(generateUnitId("Hyderabad", fromPst)).toBe("hyderabad_unit2026Dec22143508");
  });

  it("normalizes unit names consistently and rejects names with no alphanumeric characters", () => {
    expect(normalizeUnitNameForId("  Hyderabad  ")).toBe("hyderabad");
    expect(normalizeUnitNameForId("Sri Venkateswara   Unit!")).toBe("sri-venkateswara-unit");
    expect(normalizeUnitNameForId("North---East & West___2026")).toBe("north-east-west-2026");
    expect(normalizeUnitNameForId("!!! @@@ ---")).toBe("");
    expect(() => generateUnitId("!!! ---", new Date("2026-12-22T14:35:08.000Z"))).toThrow();
  });

  it("creates units with server-generated ID matching createdAt and ignores client-supplied unitId", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T14:35:08.250Z"));
    await registerActiveVmvAdminSession({
      sessionId: vmvAdmin.sessionId!,
      yvUserId: vmvAdmin.yvUserId,
      issuedAt: "2026-12-22T14:30:00.000Z",
      expiresAt: "2026-12-29T14:30:00.000Z",
    });

    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const res = await unitsPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: "client_spoofed_id_999",
          name: "  Hyderabad  ",
          slug: "hyderabad",
          unitAdminEmails: ["hyd@example.test"],
        }),
      })
    );

    expect(res.status).toBe(201);
    const data = await res.json();
    const unit = data.unit as UnitRecord;
    expect(unit.unitId).toBe("hyderabad_unit2026Dec22143508");
    expect(unit.unitId).not.toBe("client_spoofed_id_999");
    expect(unit.createdAt).toBe("2026-12-22T14:35:08.250Z");
    expect(data.detailsUrl).toBe("/vmv-admin/editunit/hyderabad_unit2026Dec22143508");

    // Verify stored doc matches exact ID and has no random suffix
    const stored = await vmvStore.getUnitById("hyderabad_unit2026Dec22143508");
    expect(stored).not.toBeNull();
    expect(stored?.createdAt).toBe(unit.createdAt);
    expect(await vmvStore.getUnitById("client_spoofed_id_999")).toBeNull();
  });

  it("creates same-name units at different seconds with distinct deterministic IDs without overwriting", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T14:35:08.100Z"));

    const first = await vmvPlatformService.createUnit(vmvAdmin, {
      name: "Hyderabad",
      slug: "hyderabad-one",
      unitAdminEmails: ["one@example.test"],
    });

    vi.setSystemTime(new Date("2026-12-22T14:35:09.100Z"));
    const second = await vmvPlatformService.createUnit(vmvAdmin, {
      name: "Hyderabad",
      slug: "hyderabad-two",
      unitAdminEmails: ["two@example.test"],
    });

    expect(first.unit.unitId).toBe("hyderabad_unit2026Dec22143508");
    expect(second.unit.unitId).toBe("hyderabad_unit2026Dec22143509");
    expect(first.unit.unitId).not.toBe(second.unit.unitId);
    expect(await vmvStore.listUnits()).toHaveLength(2);
    expect((await vmvStore.getUnitById("hyderabad_unit2026Dec22143508"))?.slug).toBe("hyderabad-one");
    expect((await vmvStore.getUnitById("hyderabad_unit2026Dec22143509"))?.slug).toBe("hyderabad-two");
  });

  it("retries with a fresh UTC second timestamp on same-name same-second collision without overwriting or random suffixes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T14:35:08.800Z"));

    // First unit already occupies hyderabad_unit2026Dec22143508
    const first = await vmvPlatformService.createUnit(vmvAdmin, {
      name: "Hyderabad",
      slug: "hyderabad-existing",
      unitAdminEmails: ["first@example.test"],
    });
    expect(first.unit.unitId).toBe("hyderabad_unit2026Dec22143508");

    // Second creation starts in the exact same UTC second
    const pendingSecond = vmvPlatformService.createUnit(vmvAdmin, {
      name: "Hyderabad",
      slug: "hyderabad-second",
      unitAdminEmails: ["second@example.test"],
    });

    // Advance fake timers past the UTC second boundary
    await vi.advanceTimersByTimeAsync(250);
    const second = await pendingSecond;

    expect(second.unit.unitId).toBe("hyderabad_unit2026Dec22143509");
    expect(second.unit.unitId).toMatch(/^hyderabad_unit\d{4}[A-Z][a-z]{2}\d{8}$/);
    expect(second.unit.createdAt.startsWith("2026-12-22T14:35:09.")).toBe(true);

    // Ensure first unit was NOT overwritten
    const storedFirst = await vmvStore.getUnitById("hyderabad_unit2026Dec22143508");
    expect(storedFirst?.slug).toBe("hyderabad-existing");
    expect(storedFirst?.unitAdminEmails).toEqual(["first@example.test"]);
  });

  it("returns 409 when same-name ID collision persists across all retry attempts", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-22T14:35:08.900Z"));

    const originalCreate = vmvStore.createUnitAtomic.bind(vmvStore);
    vi.spyOn(vmvStore, "createUnitAtomic").mockImplementation(async (unit) => {
      if (unit.name === "Collision Unit") {
        return { created: false, reason: "UNIT_EXISTS" };
      }
      return originalCreate(unit);
    });

    const createPromise = vmvPlatformService.createUnit(vmvAdmin, {
      name: "Collision Unit",
      slug: "collision-unit",
      unitAdminEmails: ["col@example.test"],
    });
    const rejectionExpectation = expect(createPromise).rejects.toMatchObject({ status: 409 });

    await vi.advanceTimersByTimeAsync(6000);
    await rejectionExpectation;
  });

  it("keeps existing legacy random-ID units working normally without renaming them", async () => {
    const legacyId = "unit_testvmv1_b9cc3c25";
    await vmvStore.createUnitAtomic({
      unitId: legacyId,
      slug: "testvmv1",
      name: "Legacy Unit",
      displayName: "Legacy Unit",
      unitAdmins: [],
      unitAdminEmails: ["legacy@example.test"],
      unitAdminYvUserIds: [],
      activeUnitAdminYvUserIds: [],
      status: "ACTIVE",
      theme: {},
      features: {
        publicFeedEnabled: true,
        seekerOnboardingEnabled: true,
        addProfileEnabled: true,
        documentSubmissionsEnabled: true,
        githubStorageEnabled: true,
      },
      dataStoreConfig: {
        mode: "unit_scoped_firestore",
        provisioningStatus: "READY",
      },
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:00:00.000Z",
      createdByUserId: "yv_single_admin",
      createdByYvUserId: "yv_single_admin",
    });

    const listed = await vmvPlatformService.listUnitsForVmvAdmin(vmvAdmin);
    expect(listed.some((u) => u.unitId === legacyId)).toBe(true);

    const updated = await vmvPlatformService.updateUnitByVmvAdmin(vmvAdmin, legacyId, {
      name: "Legacy Unit Updated",
      slug: "testvmv1",
      unitAdminEmails: ["legacy@example.test"],
    });
    expect(updated.unit.unitId).toBe(legacyId);
    expect(updated.unit.name).toBe("Legacy Unit Updated");
  });

  it("displays generated unitId after creation in edit mode and never predicts it in create mode", () => {
    const createHtml = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "create",
        actorRole: "VMV_ADMIN",
        submitApiUrl: "/api/vmv-admin/units",
      })
    );
    expect(createHtml).not.toContain("_unit2026");
    expect(createHtml).not.toContain("Server-generated immutable identifier.");

    const editUnit: UnitRecord = {
      unitId: "hyderabad_unit2026Dec22143508",
      slug: "hyderabad",
      name: "Hyderabad",
      displayName: "Hyderabad",
      unitAdminEmails: ["hyd@example.test"],
      status: "ACTIVE",
      theme: {},
      features: {
        publicFeedEnabled: true,
        seekerOnboardingEnabled: true,
        addProfileEnabled: true,
        documentSubmissionsEnabled: true,
        githubStorageEnabled: true,
      },
      dataStoreConfig: {
        mode: "unit_scoped_firestore",
        provisioningStatus: "READY",
      },
      createdAt: "2026-12-22T14:35:08.000Z",
      updatedAt: "2026-12-22T14:35:08.000Z",
      createdByUserId: "yv_single_admin",
    };

    const editHtml = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "edit",
        actorRole: "VMV_ADMIN",
        submitApiUrl: `/api/vmv-admin/units/${encodeURIComponent(editUnit.unitId)}`,
        initialUnit: editUnit,
        createdSuccessBanner: true,
      })
    );
    expect(editHtml).toContain("Unit created and saved. Unit ID: hyderabad_unit2026Dec22143508");
    expect(editHtml).toContain("hyderabad_unit2026Dec22143508");
    expect(editHtml).toContain("Server-generated immutable identifier.");
  });
});

describe("Single VMV Admin Identity Enforcement", () => {
  const savedEnv = { ...process.env };
  let vmvStore: InMemoryVmvControlPlaneStore;

  beforeEach(() => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: "yv_only_admin",
      SESSION_SECRET: "single-admin-rbac-test-secret!",
    };
    resetAllStoresForTesting();
    vmvStore = new InMemoryVmvControlPlaneStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("allows only the single configured YETVAST_VMV_ADMIN_USER_ID and rejects forged VMV_ADMIN roles", () => {
    expect(getConfiguredVmvAdminUserId()).toBe("yv_only_admin");
    expect(isVmvAdminUserId("yv_only_admin")).toBe(true);
    expect(isVmvAdminUserId("YV_ONLY_ADMIN")).toBe(true);
    expect(isVmvAdminUserId("other_user")).toBe(false);

    // Authorized user succeeds
    expect(() =>
      assertVmvAdmin({
        yvUserId: "yv_only_admin",
        role: "VMV_ADMIN",
        displayName: "Only Admin",
        email: "only@example.test",
        provider: "google",
        authenticatedAt: "2026-12-22T14:35:08.000Z",
      })
    ).not.toThrow();

    // Non-admin carrying forged role="VMV_ADMIN" MUST be rejected with 403
    expect(() =>
      assertVmvAdmin({
        yvUserId: "attacker_user",
        role: "VMV_ADMIN",
        displayName: "Attacker",
        email: "attacker@example.test",
        provider: "google",
        authenticatedAt: "2026-12-22T14:35:08.000Z",
      })
    ).toThrow(/Forbidden/);

    // ServerAuthorizationContext with platformRole="VMV_ADMIN" but mismatched userId MUST be rejected
    const spoofedCtx: ServerAuthorizationContext = {
      user: {
        yvUserId: "attacker_user",
        role: "VMV_ADMIN",
        displayName: "Attacker",
        email: "attacker@example.test",
        provider: "google",
        authenticatedAt: "2026-12-22T14:35:08.000Z",
      },
      userId: "attacker_user",
      platformRole: "VMV_ADMIN",
      activeUnitId: null,
      unitSlug: null,
      unitRole: null,
      assignedUnitIds: [],
      session: {
        sessionId: "sess_spoof",
        issuedAt: "2026-12-22T14:35:08.000Z",
        expiresAt: "2026-12-29T14:35:08.000Z",
        isValid: true,
        revoked: false,
      },
    };
    expect(() => assertVmvAdmin(spoofedCtx)).toThrow(/Forbidden/);
  });

  it("never provisions a second VMV_ADMIN even if a user is assigned as UnitAdmin across units", async () => {
    await vmvStore.createUnitAtomic({
      unitId: "hyderabad_unit2026Dec22143508",
      slug: "hyderabad",
      name: "Hyderabad",
      displayName: "Hyderabad",
      unitAdmins: [],
      unitAdminEmails: ["coord@example.test"],
      unitAdminYvUserIds: [],
      activeUnitAdminYvUserIds: [],
      status: "ACTIVE",
      theme: {},
      features: {
        publicFeedEnabled: true,
        seekerOnboardingEnabled: true,
        addProfileEnabled: true,
        documentSubmissionsEnabled: true,
        githubStorageEnabled: true,
      },
      dataStoreConfig: {
        mode: "unit_scoped_firestore",
        provisioningStatus: "READY",
      },
      createdAt: "2026-12-22T14:35:08.000Z",
      updatedAt: "2026-12-22T14:35:08.000Z",
      createdByUserId: "yv_only_admin",
    });

    const authorizedAdmin: VastSessionUser = {
      yvUserId: "yv_only_admin",
      role: "VMV_ADMIN",
      displayName: "Only Admin",
      email: "only@example.test",
      provider: "google",
      authenticatedAt: "2026-12-22T14:35:08.000Z",
    };

    await vmvPlatformService.addOrAssignUnitAdmin(
      authorizedAdmin,
      "hyderabad_unit2026Dec22143508",
      {
        yvUserId: "yv_second_user",
        email: "second@example.test",
        displayName: "Second User",
      }
    );

    const resolvedSecond = await resolvePlatformRoleAndUnits(
      "yv_second_user",
      "second@example.test"
    );
    expect(resolvedSecond.platformRole).toBe("UNIT_ADMIN");
    expect(resolvedSecond.platformRole).not.toBe("VMV_ADMIN");

    const resolvedSeeker = await resolvePlatformRoleAndUnits(
      "yv_seeker",
      "seeker@example.test"
    );
    expect(resolvedSeeker.platformRole).toBe("SEEKER");
  });
});
