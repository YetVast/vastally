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
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import VmvAdminUnitsPage from "@/app/vmv-admin/page";
import VmvAdminEditUnitPage from "@/app/vmv-admin/editunit/[unitId]/page";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import type { VastSessionUser } from "@/types/user";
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

describe("Generic Add Unit Creation, Persistence, Listing, Recovery & Redirect Lifecycle", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const APP_ORIGIN = "http://localhost:3000";
  const SECRET = "unit-lifecycle-secret-32chars-01";
  let vmvStore: InMemoryVmvControlPlaneStore;

  const vmvAdmin: VastSessionUser = {
    yvUserId: "yv_lifecycle_admin",
    role: "VMV_ADMIN",
    displayName: "Lifecycle Admin",
    email: "admin@example.test",
    provider: "google",
    authenticatedAt: "2026-12-21T12:00:00Z",
    sessionId: "sess_lifecycle_admin",
  };

  beforeEach(() => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: "yv_lifecycle_admin",
      SESSION_SECRET: "lifecycle-session-secret-2026",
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

    mockSessionHolder.user = vmvAdmin;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("creates multiple dynamic units, persists them, lists them after reload, edits them, and resolves canonical routes", async () => {
    const mock = createMockYetVastCentralStorage({
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: SECRET,
      assignedOwner: "dynamic-owner",
    });
    globalThis.fetch = mock.fetchImpl;

    const { GET: unitsGet, POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const { PATCH: unitPatch } = await import("@/app/api/vmv-admin/units/[unitId]/route");

    const fixtures = Array.from({ length: 3 }, (_, idx) => {
      const n = idx + 1;
      return {
        name: `Sample Community ${n}`,
        slug: `sample-community-${n}`,
        email: `coordinator-${n}@example.test`,
      };
    });

    const createdUnits: Array<{ unit: UnitRecord; detailsUrl: string }> = [];
    for (const item of fixtures) {
      const res = await unitsPost(
        new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: item.name,
            slug: item.slug,
            unitAdminEmails: [item.email],
            idempotencyKey: `idem-${item.slug}`,
          }),
        })
      );
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.unit.status).toBe("ACTIVE");
      expect(data.unit.dataStoreConfig.provisioningStatus).toBe("READY");
      expect(data.unit.provisioningState.stage).toBe("COMPLETED");
      expect(data.detailsUrl).toBe(`/vmv-admin/editunit/${encodeURIComponent(data.unit.unitId)}`);
      expect(mock.repoFiles.has(`appData/units/${data.unit.unitId}/unitdata/unit.json`)).toBe(true);
      createdUnits.push({ unit: data.unit, detailsUrl: data.detailsUrl });
    }

    // Listing API returns every created unit
    const listRes = await unitsGet();
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.units).toHaveLength(fixtures.length);

    // Server-rendered /vmv-admin listing (reload simulation) renders every unit
    const listPageHtml = renderToStaticMarkup(await VmvAdminUnitsPage());
    for (const created of createdUnits) {
      expect(listPageHtml).toContain(created.unit.name);
      expect(listPageHtml).toContain(created.detailsUrl);
    }

    // Canonical edit page loads each persisted unit & invalid unit IDs trigger notFound()
    const first = createdUnits[0]!;
    const editPageHtml = renderToStaticMarkup(
      await VmvAdminEditUnitPage({
        params: Promise.resolve({ unitId: first.unit.unitId }),
        searchParams: Promise.resolve({ created: "1" }),
      })
    );
    expect(editPageHtml).toContain(first.unit.name);
    expect(editPageHtml).toContain("Unit created and saved.");
    expect(editPageHtml).not.toContain("central GitHub storage");

    await expect(
      VmvAdminEditUnitPage({
        params: Promise.resolve({ unitId: "unit_nonexistent_000000" }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow("NEXT_NOT_FOUND");

    // Existing unit editing persists cleanly
    const patchRes = await unitPatch(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units/${first.unit.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Renamed Community 1",
          slug: first.unit.slug,
          unitAdminEmails: ["updated-coord@example.test"],
        }),
      }),
      { params: Promise.resolve({ unitId: first.unit.unitId }) }
    );
    expect(patchRes.status).toBe(200);
    const reloaded = await vmvStore.getUnitById(first.unit.unitId);
    expect(reloaded?.name).toBe("Renamed Community 1");
    expect(reloaded?.unitAdminEmails).toContain("updated-coord@example.test");
  });

  it("enforces atomic slug uniqueness under concurrent creation and idempotent retries", async () => {
    const mock = createMockYetVastCentralStorage({
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: SECRET,
      assignedOwner: "dynamic-owner",
    });
    globalThis.fetch = mock.fetchImpl;

    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const slug = `race-slug-${Date.now()}`;

    const [res1, res2] = await Promise.all([
      unitsPost(
        new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Race Unit A",
            slug,
            unitAdminEmails: ["a@example.test"],
          }),
        })
      ),
      unitsPost(
        new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Race Unit B",
            slug,
            unitAdminEmails: ["b@example.test"],
          }),
        })
      ),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([201, 409]);
    expect(await vmvStore.listUnits()).toHaveLength(1);

    // Idempotent retry with same key returns existing unit without duplicating
    const idemKey = `idem-once-${Date.now()}`;
    const firstIdem = await unitsPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Idempotent Unit",
          slug: `idem-unit-${Date.now()}`,
          unitAdminEmails: ["idem@example.test"],
          idempotencyKey: idemKey,
        }),
      })
    );
    expect(firstIdem.status).toBe(201);
    const firstData = await firstIdem.json();

    const secondIdem = await unitsPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Idempotent Unit",
          slug: firstData.unit.slug,
          unitAdminEmails: ["idem@example.test"],
          idempotencyKey: idemKey,
        }),
      })
    );
    expect(secondIdem.status).toBe(200);
    const secondData = await secondIdem.json();
    expect(secondData.deduplicated).toBe(true);
    expect(secondData.unit.unitId).toBe(firstData.unit.unitId);
    expect(await vmvStore.listUnits()).toHaveLength(2);
  });

  it("enforces atomic slug uniqueness directly on vmv_units without a separate slug-index collection", async () => {
    const firstUnit = await vmvStore.createUnitAtomic({
      unitId: "unique_alpha_unit2026Dec22100000",
      slug: "unique-alpha-slug",
      name: "Unique Alpha",
      displayName: "Unique Alpha",
      unitAdmins: [
        {
          yvUserId: null,
          email: "alpha@example.test",
          displayName: "Alpha",
          status: "ACTIVE",
          assignedAt: "2026-12-22T10:00:00.000Z",
          assignedByYvUserId: "yv_lifecycle_admin",
          updatedAt: "2026-12-22T10:00:00.000Z",
        },
      ],
      unitAdminEmails: ["alpha@example.test"],
      status: "PENDING_SETUP",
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
        githubRepoName: DATA_REPO_NAME,
        provisioningStatus: "PROVISIONING_PENDING",
      },
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      createdByYvUserId: "yv_lifecycle_admin",
      createdByUserId: "yv_lifecycle_admin",
    });
    expect(firstUnit.created).toBe(true);

    const dupSlug = await vmvStore.createUnitAtomic({
      unitId: "unique_beta_unit2026Dec22100001",
      slug: "unique-alpha-slug",
      name: "Unique Beta",
      displayName: "Unique Beta",
      unitAdmins: [],
      unitAdminEmails: [],
      status: "PENDING_SETUP",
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
        githubRepoName: DATA_REPO_NAME,
        provisioningStatus: "PROVISIONING_PENDING",
      },
      createdAt: "2026-12-22T10:00:01.000Z",
      updatedAt: "2026-12-22T10:00:01.000Z",
      createdByYvUserId: "yv_lifecycle_admin",
      createdByUserId: "yv_lifecycle_admin",
    });
    expect(dupSlug.created).toBe(false);
    expect(dupSlug.reason).toBe("SLUG_TAKEN");

    // Same unitId collision must never overwrite existing document
    const dupId = await vmvStore.createUnitAtomic({
      unitId: "unique_alpha_unit2026Dec22100000",
      slug: "different-slug",
      name: "Overwrite Attempt",
      displayName: "Overwrite Attempt",
      unitAdmins: [],
      unitAdminEmails: [],
      status: "PENDING_SETUP",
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
        githubRepoName: DATA_REPO_NAME,
        provisioningStatus: "PROVISIONING_PENDING",
      },
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      createdByYvUserId: "yv_lifecycle_admin",
      createdByUserId: "yv_lifecycle_admin",
    });
    expect(dupId.created).toBe(false);
    expect(dupId.reason).toBe("UNIT_EXISTS");
    expect((await vmvStore.getUnitById("unique_alpha_unit2026Dec22100000"))?.name).toBe(
      "Unique Alpha"
    );
  });

  it("resumes partial-failure unit via same idempotencyKey without losing persisted work", async () => {
    const mock = createMockYetVastCentralStorage({
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: SECRET,
      assignedOwner: "dynamic-owner",
      failOnPathSubstring: "unit.json",
    });
    globalThis.fetch = mock.fetchImpl;

    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const idemKey = `idem-resume-${Date.now()}`;
    const slug = `resumable-unit-${Date.now()}`;

    const failRes = await unitsPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Resumable Unit",
          slug,
          unitAdminEmails: ["resume@example.test"],
          idempotencyKey: idemKey,
        }),
      })
    );
    expect(failRes.status).toBeGreaterThanOrEqual(400);
    const failJson = await failRes.json();
    expect(failJson.recoverable).toBe(true);
    expect(failJson.unitId).toBeTruthy();

    // Unit record and UnitAdmin assignment exist in DB as PENDING_SETUP
    const pendingUnit = await vmvStore.getUnitById(failJson.unitId);
    expect(pendingUnit?.status).toBe("PENDING_SETUP");
    expect(await vmvStore.listUnitAdminAssignments({ unitId: failJson.unitId, status: "ACTIVE" })).toHaveLength(1);

    // Fix storage and retry with the same idempotencyKey
    mock.setState({ failOnPathSubstring: undefined });
    const retryRes = await unitsPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Resumable Unit",
          slug,
          unitAdminEmails: ["resume@example.test"],
          idempotencyKey: idemKey,
        }),
      })
    );
    expect(retryRes.status).toBe(200);
    const retryJson = await retryRes.json();
    expect(retryJson.unit.unitId).toBe(failJson.unitId);
    expect(retryJson.unit.status).toBe("ACTIVE");
    expect(retryJson.deduplicated).toBe(true);
    expect(await vmvStore.listUnits()).toHaveLength(1);
  });

  it("never renders the empty-state message when loading units fails and fails fast in production without Firestore", async () => {
    const errorHtml = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialUnitsError: "Production Firestore persistence is not configured.",
        initialGitHubStatus: {
          connected: true,
          storageMode: "yetvast_owned",
          centralStatusLabel: "Central Storage: Connected",
          repoName: DATA_REPO_NAME,
          repoExists: true,
          repoPrivate: true,
          repoOwnerMatch: true,
          connectionStatus: "READY",
        },
      })
    );

    expect(errorHtml).toContain("Unable to Load Units:");
    expect(errorHtml).toContain("Production Firestore persistence is not configured.");
    expect(errorHtml).toContain("Retry");
    expect(errorHtml).not.toContain("No matrimony units configured yet.");

    // Verify getVmvControlPlaneStore() fails closed in production when Firebase env is absent
    resetAllStoresForTesting();
    const { getVmvControlPlaneStore } = await import("@/lib/db");
    const prevNodeEnv = process.env.NODE_ENV;
    delete process.env.VMV_FIREBASE_PROJECT_ID;
    delete process.env.VMV_FIREBASE_CLIENT_EMAIL;
    delete process.env.VMV_FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    try {
      expect(() => getVmvControlPlaneStore()).toThrow(
        /Production VMV Firestore persistence is not configured/i
      );
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
    }
  });
});
