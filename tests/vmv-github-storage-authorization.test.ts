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
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import {
  checkGitHubConnectionStatus,
  DATA_REPO_NAME,
  resolveActiveCentralStorageContext,
} from "@/lib/github/github-storage-auth";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import type { VastSessionUser } from "@/types/user";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) =>
      mockCookiesHolder.values[name]
        ? { name, value: mockCookiesHolder.values[name] }
        : undefined,
  })),
}));

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

describe("VMV — Centrally Assigned Yet Vast-Owned GitHub Storage (Complete Workflow)", () => {
  const originalFetch = globalThis.fetch;
  const AUTH_ORIGIN = "https://auth.yetvast.com";
  const APP_ORIGIN = "http://localhost:3000";
  const APP_ID = "vmv-yetvast-com";
  const CLIENT_SECRET = "vmv-valid-client-secret-32chars-01";
  const VMV_ADMIN_ID = "yv_vmv_admin_1";

  let vmvStore: InMemoryVmvControlPlaneStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;

  async function bindSeekerToUnit(
    user: VastSessionUser,
    unit: { unitId: string; slug: string }
  ) {
    mockSessionHolder.user = user;
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email: user.email,
      emailNormalized: user.email ? user.email.trim().toLowerCase() : null,
      emailVerified: true,
      displayName: user.displayName,
      now: new Date(),
    });
    if (!res.ok) throw new Error(res.message);
    const signed = signSeekerContextToken({ seeker: res.seeker, sessionUser: user });
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signed.token;
  }

  const vmvAdminUser: VastSessionUser = {
    yvUserId: VMV_ADMIN_ID,
    role: "VMV_ADMIN",
    displayName: "VMV Admin",
    email: "vmvadmin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-21T10:00:00Z",
    sessionId: "sess_vmv_admin_1",
  };

  const unitAAdmin: VastSessionUser = {
    yvUserId: "yv_unit_admin_a",
    role: "UNIT_ADMIN",
    displayName: "Unit A Admin",
    email: "admin-a@example.com",
    provider: "google",
    authenticatedAt: "2026-12-21T10:00:00Z",
    sessionId: "sess_unit_admin_a",
  };

  const unitBAdmin: VastSessionUser = {
    yvUserId: "yv_unit_admin_b",
    role: "UNIT_ADMIN",
    displayName: "Unit B Admin",
    email: "admin-b@example.com",
    provider: "google",
    authenticatedAt: "2026-12-21T10:00:00Z",
    sessionId: "sess_unit_admin_b",
  };

  const seekerA: VastSessionUser = {
    yvUserId: "yv_seeker_a",
    role: "SEEKER",
    displayName: "Seeker A",
    email: "seekera@example.com",
    provider: "google",
    authenticatedAt: "2026-12-21T10:00:00Z",
    sessionId: "sess_seeker_a",
  };

  const seekerB: VastSessionUser = {
    yvUserId: "yv_seeker_b",
    role: "SEEKER",
    displayName: "Seeker B",
    email: "seekerb@example.com",
    provider: "google",
    authenticatedAt: "2026-12-21T10:00:00Z",
    sessionId: "sess_seeker_b",
  };

  beforeEach(() => {
    resetAllStoresForTesting();
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
    vmvStore = new InMemoryVmvControlPlaneStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    mockCookiesHolder.values = {};

    process.env.YETVAST_VMV_ADMIN_USER_ID = VMV_ADMIN_ID;
    process.env.YETVAST_AUTH_ORIGIN = AUTH_ORIGIN;
    process.env.NEXT_PUBLIC_APP_ORIGIN = APP_ORIGIN;
    process.env.YETVAST_AUTH_CLIENT_SECRET = CLIENT_SECRET;
    process.env.GITHUB_REPO_BRANCH = "main";
    mockSessionHolder.user = null;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders neutral 'Central Storage: Connected' UI with no GitHub login, connect button, or reauth prompts", async () => {
    const mock = createMockYetVastCentralStorage({
      applicationId: APP_ID,
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: CLIENT_SECRET,
      assignedOwner: "yetvasts",
    });
    globalThis.fetch = mock.fetchImpl;

    const status = await checkGitHubConnectionStatus(APP_ORIGIN, undefined, VMV_ADMIN_ID);
    expect(status.connected).toBe(true);
    expect(status.centralStatusLabel).toBe("Central Storage: Connected");
    expect(status.connectionStatus).toBe("READY");
    expect(status.repoName).toBe(DATA_REPO_NAME);
    expect(status.repoPrivate).toBe(true);
    expect(status.githubLogin).toBeUndefined();
    expect(status.repoFullName).toBeUndefined();
    expect(status.grantId).toBeUndefined();

    const html = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: status,
      }),
    );

    expect(html).toContain("Central Storage: Connected");
    expect(html).not.toContain("Connect Central GitHub");
    expect(html).not.toContain("Reauthorize via Yet Vast Auth");
    expect(html).not.toContain("yetvasts");
    expect(html).not.toContain("github.com");
    expect(html).not.toContain(CLIENT_SECRET);
  });

  it("produces precise Application Configuration Errors for missing secret, invalid secret, unapproved app, and origin mismatch", async () => {
    const mock = createMockYetVastCentralStorage({
      applicationId: APP_ID,
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: CLIENT_SECRET,
      assignedOwner: "yetvasts",
    });
    globalThis.fetch = mock.fetchImpl;

    // 1. Missing client secret
    delete process.env.YETVAST_AUTH_CLIENT_SECRET;
    const missingStatus = await checkGitHubConnectionStatus(APP_ORIGIN, undefined, VMV_ADMIN_ID);
    expect(missingStatus.connected).toBe(false);
    expect(missingStatus.centralStatusLabel).toBe("Central Storage: Configuration Required");
    expect(missingStatus.errorCode).toBe("MISSING_CLIENT_SECRET");
    expect(missingStatus.errorCategory).toBe("APPLICATION_AUTH_ERROR");

    const missingHtml = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: missingStatus,
      }),
    );
    expect(missingHtml).toContain("Central Storage: Configuration Required");
    expect(missingHtml).toContain("Application Configuration Error:");
    expect(missingHtml).not.toContain("GitHub Connection Required");

    // 2. Invalid/stale client secret
    process.env.YETVAST_AUTH_CLIENT_SECRET = "stale-secret-from-deleted-app";
    const invalidStatus = await checkGitHubConnectionStatus(APP_ORIGIN, undefined, VMV_ADMIN_ID);
    expect(invalidStatus.connected).toBe(false);
    expect(invalidStatus.errorCode).toBe("INVALID_CLIENT_CREDENTIALS");
    expect(invalidStatus.errorCategory).toBe("APPLICATION_AUTH_ERROR");
    expect(invalidStatus.error).toMatch(/YETVAST_AUTH_CLIENT_SECRET/i);

    // 3. Application not approved
    process.env.YETVAST_AUTH_CLIENT_SECRET = CLIENT_SECRET;
    mock.setState({ applicationStatus: "PENDING" });
    const pendingStatus = await checkGitHubConnectionStatus(APP_ORIGIN, undefined, VMV_ADMIN_ID);
    expect(pendingStatus.connected).toBe(false);
    expect(pendingStatus.errorCode).toBe("APPLICATION_NOT_APPROVED");
    expect(pendingStatus.errorCategory).toBe("APPLICATION_NOT_APPROVED");

    // 4. Origin mismatch
    mock.setState({ applicationStatus: "APPROVED" });
    const mismatchStatus = await checkGitHubConnectionStatus(
      "https://wrong-origin.example.com",
      undefined,
      VMV_ADMIN_ID,
    );
    expect(mismatchStatus.connected).toBe(false);
    expect(mismatchStatus.errorCode).toBe("ORIGIN_MISMATCH");
    expect(mismatchStatus.errorCategory).toBe("ORIGIN_MISMATCH");
  });

  it("reports policy disabled, repository unassigned, missing capabilities, and central PAT unavailable accurately", async () => {
    const mock = createMockYetVastCentralStorage({
      applicationId: APP_ID,
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: CLIENT_SECRET,
      assignedOwner: "yetvasts",
    });
    globalThis.fetch = mock.fetchImpl;

    mock.setState({ yetVastOwnedEnabled: false });
    const disabled = await checkGitHubConnectionStatus(APP_ORIGIN);
    expect(disabled.connected).toBe(false);
    expect(disabled.errorCode).toBe("STORAGE_POLICY_DISABLED");

    mock.setState({ yetVastOwnedEnabled: true, assignedRepo: "" });
    const unassigned = await checkGitHubConnectionStatus(APP_ORIGIN);
    expect(unassigned.connected).toBe(false);
    expect(unassigned.errorCode).toBe("REPOSITORY_NOT_ASSIGNED");

    mock.setState({
      assignedRepo: DATA_REPO_NAME,
      capabilities: { read: true, create: true, update: false, delete: false, repositoryCreate: false },
    });
    const missingCaps = await checkGitHubConnectionStatus(APP_ORIGIN);
    expect(missingCaps.connected).toBe(false);
    expect(missingCaps.errorCode).toBe("CAPABILITY_DENIED");
    expect(missingCaps.error).toContain("Update");
    expect(missingCaps.error).toContain("Delete");

    mock.setState({
      capabilities: { read: true, create: true, update: true, delete: true, repositoryCreate: true },
      centralPatAvailable: false,
    });
    const patDown = await checkGitHubConnectionStatus(APP_ORIGIN);
    expect(patDown.connected).toBe(false);
    expect(patDown.errorCode).toBe("CENTRAL_PAT_UNAVAILABLE");
  });

  it("runs complete end-to-end unit, AppAdmin, seeker upload/read/delete, cross-tenant denial, and revocation flow", async () => {
    const { POST: createUnitPost } = await import("@/app/api/vmv-admin/units/route");
    const { POST: unitSeekerSubPost } = await import(
      "@/app/api/units/[unitSlug]/seeker/submissions/route"
    );
    const { POST: unitSeekerUploadPost } = await import(
      "@/app/api/units/[unitSlug]/seeker/upload/route"
    );
    const { DELETE: unitSeekerDocDelete } = await import(
      "@/app/api/units/[unitSlug]/seeker/submissions/[submissionId]/route"
    );
    const { GET: unitContentGet } = await import(
      "@/app/api/units/[unitSlug]/github-content/route"
    );

    const mock = createMockYetVastCentralStorage({
      applicationId: APP_ID,
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: CLIENT_SECRET,
      assignedOwner: "dynamically-resolved-owner",
    });
    globalThis.fetch = mock.fetchImpl;

    // 1. Dynamically resolves owner from Yet Vast Auth (never hardcoded)
    const ctx = await resolveActiveCentralStorageContext(APP_ORIGIN);
    expect(ctx.owner).toBe("dynamically-resolved-owner");
    expect(ctx.repo).toBe(DATA_REPO_NAME);

    // 2. VMV Admin (no GitHub account) creates Unit A and Unit B with separate AppAdmins
    mockSessionHolder.user = vmvAdminUser;
    const unitARes = await createUnitPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Unit Alpha",
          slug: "unit-alpha",
          unitAdminEmails: ["admin-a@example.com"],
        }),
      }),
    );
    expect(unitARes.status).toBe(201);
    const unitA = (await unitARes.json()).unit;
    expect(mock.repoFiles.has(`appData/units/${unitA.unitId}/unitdata/unit.json`)).toBe(true);
    expect(mock.repoFiles.has(`appData/units/${unitA.unitId}/biodata/.gitkeep`)).toBe(true);
    expect(mock.repoFiles.has(`appData/units/${unitA.unitId}/seekers/.gitkeep`)).toBe(true);

    const unitBRes = await createUnitPost(
      new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Unit Beta",
          slug: "unit-beta",
          unitAdminEmails: ["admin-b@example.com"],
        }),
      }),
    );
    expect(unitBRes.status).toBe(201);
    const unitB = (await unitBRes.json()).unit;
    expect(unitB.unitId).not.toBe(unitA.unitId);

    // 3. Seeker A uploads document into Unit Alpha (no GitHub account)
    await bindSeekerToUnit(seekerA, unitA);
    const subRes = await unitSeekerSubPost(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-alpha/seeker/submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selection: "LOOKING_FOR_BRIDE", candidateName: "Priya Sharma" }),
      }),
      { params: Promise.resolve({ unitSlug: "unit-alpha" }) },
    );
    expect(subRes.status).toBe(201);
    const { submission } = await subRes.json();

    const form = new FormData();
    form.append("submissionId", submission.submissionId);
    form.append(
      "files[]",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "biodata.pdf", {
        type: "application/pdf",
      }),
    );
    const upRes = await unitSeekerUploadPost(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-alpha/seeker/upload`, {
        method: "POST",
        body: form,
      }),
      { params: Promise.resolve({ unitSlug: "unit-alpha" }) },
    );
    expect(upRes.status).toBe(200);
    const upJson = await upRes.json();
    const docPath = upJson.submission.documentPaths[0].githubPath as string;
    expect(docPath.startsWith(`appData/units/${unitA.unitId}/biodata/${submission.submissionId}/`)).toBe(
      true,
    );

    // 4. Seeker A reads own uploaded document
    const seekerARead = await unitContentGet(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-alpha/github-content?path=${encodeURIComponent(docPath)}`),
      { params: Promise.resolve({ unitSlug: "unit-alpha" }) },
    );
    expect(seekerARead.status).toBe(200);

    // 5. Unit A AppAdmin CAN read Unit A's document
    mockSessionHolder.user = unitAAdmin;
    const adminARead = await unitContentGet(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-alpha/github-content?path=${encodeURIComponent(docPath)}`),
      { params: Promise.resolve({ unitSlug: "unit-alpha" }) },
    );
    expect(adminARead.status).toBe(200);

    // 6. Unit B AppAdmin CANNOT read Unit A's document (neither via unit-alpha nor via unit-beta)
    mockSessionHolder.user = unitBAdmin;
    const adminBCrossUnit = await unitContentGet(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-alpha/github-content?path=${encodeURIComponent(docPath)}`),
      { params: Promise.resolve({ unitSlug: "unit-alpha" }) },
    );
    expect(adminBCrossUnit.status).toBe(403);

    const adminBPathSpoof = await unitContentGet(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-beta/github-content?path=${encodeURIComponent(docPath)}`),
      { params: Promise.resolve({ unitSlug: "unit-beta" }) },
    );
    expect(adminBPathSpoof.status).toBe(403);

    // 7. Seeker B CANNOT read or delete Seeker A's document
    await bindSeekerToUnit(seekerB, unitA);
    const seekerBRead = await unitContentGet(
      new NextRequest(`${APP_ORIGIN}/api/units/unit-alpha/github-content?path=${encodeURIComponent(docPath)}`),
      { params: Promise.resolve({ unitSlug: "unit-alpha" }) },
    );
    expect(seekerBRead.status).toBe(403);

    const seekerBDelete = await unitSeekerDocDelete(
      new NextRequest(
        `${APP_ORIGIN}/api/units/unit-alpha/seeker/submissions/${submission.submissionId}?path=${encodeURIComponent(docPath)}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ unitSlug: "unit-alpha", submissionId: submission.submissionId }) },
    );
    expect(seekerBDelete.status).toBe(403);

    // 8. Seeker A deletes own document
    await bindSeekerToUnit(seekerA, unitA);
    const seekerADelete = await unitSeekerDocDelete(
      new NextRequest(
        `${APP_ORIGIN}/api/units/unit-alpha/seeker/submissions/${submission.submissionId}?path=${encodeURIComponent(docPath)}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ unitSlug: "unit-alpha", submissionId: submission.submissionId }) },
    );
    expect(seekerADelete.status).toBe(200);
    expect(mock.repoFiles.has(docPath)).toBe(false);

    // 9. Revoking central storage assignment immediately blocks further operations
    mock.setState({ assignedRepo: "" });
    await expect(resolveActiveCentralStorageContext(APP_ORIGIN)).rejects.toThrow(
      /not assigned/i,
    );

    // 10. Verify zero token/OAuth calls were ever made
    expect(mock.calls.some((c) => c.endpoint === "/api/services/github/token")).toBe(false);
    expect(mock.calls.some((c) => c.endpoint === "/api/services/github/connect-intent")).toBe(false);
  });
});
