import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "fs/promises";
import os from "os";
import path from "path";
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
import { LocalPrivateDocumentStorage, setDocumentStorageForTesting } from "@/lib/storage";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { Navbar } from "@/components/layout/Navbar";
import { renderUnitHomePage } from "@/lib/vmv/unit-pages";
import UnitAdminDashboardPage from "@/app/unitadmin/page";
import EditAssignedUnitPage from "@/app/editunit/[unitId]/page";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockPathHolder = { pathname: "/bhagaswami" };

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
  usePathname: vi.fn(() => mockPathHolder.pathname),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

function installMockCentralGitHub() {
  const repoFiles = new Map<string, { sha: string; contentBase64: string }>();

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method || "GET").toUpperCase();

    if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
      return new Response(
        JSON.stringify({
          applicationId: "vastalliance-test-app",
          name: "VastAlliance",
          primaryOrigin: "http://localhost:3000",
          callbackUrl: "http://localhost:3000/api/auth/callback",
          status: "APPROVED",
        }),
        { status: 200 }
      );
    }

    if (url === "https://auth.yetvast.com/api/services/github/token") {
      return new Response(
        JSON.stringify({
          grantId: "ghgrant_multi_1",
          applicationId: "vastalliance-test-app",
          tenancyMode: "app_delegated",
          accessToken: "ghs_multi_test_token",
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          authMechanism: "github_app_installation",
          githubLogin: "yvs-admin-gh",
          githubAccountId: "999",
          scopes: [],
        }),
        { status: 200 }
      );
    }

    if (method === "GET" && url.endsWith(`/repos/yvs-admin-gh/${DATA_REPO_NAME}`)) {
      return new Response(
        JSON.stringify({
          id: 9001,
          name: DATA_REPO_NAME,
          full_name: `yvs-admin-gh/${DATA_REPO_NAME}`,
          private: true,
          default_branch: "main",
          owner: { login: "yvs-admin-gh" },
        }),
        { status: 200 }
      );
    }

    if (url.includes("/contents/")) {
      const encodedPath = url.split("/contents/")[1]!.split("?")[0]!;
      const repoPath = decodeURIComponent(encodedPath);

      if (method === "GET") {
        const existing = repoFiles.get(repoPath);
        if (!existing) {
          return new Response("Not Found", { status: 404 });
        }
        return new Response(
          JSON.stringify({
            type: "file",
            name: repoPath.split("/").pop() || "file",
            path: repoPath,
            sha: existing.sha,
            content: existing.contentBase64,
            encoding: "base64",
          }),
          { status: 200 }
        );
      }

      if (method === "PUT") {
        const parsed = JSON.parse(String(init?.body || "{}")) as { content?: string };
        const sha = `sha_${repoFiles.size + 1}`;
        repoFiles.set(repoPath, {
          sha,
          contentBase64: parsed.content || "",
        });
        return new Response(
          JSON.stringify({
            content: { path: repoPath, sha, html_url: `https://github.com/${repoPath}` },
          }),
          { status: 201 }
        );
      }

      if (method === "DELETE") {
        repoFiles.delete(repoPath);
        return new Response(JSON.stringify({ commit: { sha: "del_sha" } }), { status: 200 });
      }
    }

    return new Response("Unexpected upstream call", { status: 500 });
  });

  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { repoFiles };
}

describe("Multi-Unit Isolation, Cross-Unit URL Enforcement & Unit Seeker Semantics", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let vmvStore: InMemoryVmvControlPlaneStore;
  let ghConnectionStore: InMemoryGitHubConnectionStore;
  let repoFiles: Map<string, { sha: string; contentBase64: string }>;
  let tempStorageDir: string;
  let unitBhagaswami: UnitRecord;
  let unitRoyal: UnitRecord;

  const vmvAdmin: VastSessionUser = {
    yvUserId: "vmv_super_1",
    role: "VMV_ADMIN",
    displayName: "VMV Super Admin",
    email: "vmv@yetvast.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_vmv_1",
  };

  const bhagaswamiAdmin: VastSessionUser = {
    yvUserId: "unit_admin_bhag",
    role: "UNIT_ADMIN",
    displayName: "Bhagaswami UnitAdmin",
    email: "admin@bhagaswami.org",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_bhag_1",
  };

  const royalAdmin: VastSessionUser = {
    yvUserId: "unit_admin_royal",
    role: "UNIT_ADMIN",
    displayName: "Royal UnitAdmin",
    email: "admin@royal.org",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_royal_1",
  };

  const seekerUser: VastSessionUser = {
    yvUserId: "seeker_multi_1",
    role: "SEEKER",
    displayName: "Meera Joshi",
    email: "meera@example.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_seeker_multi_1",
  };

  beforeEach(async () => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_IDS: "vmv_super_1",
      SESSION_SECRET: "multi-unit-isolation-secret-2026",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: "multiunit-secret-0001",
      GITHUB_REPO_BRANCH: "main",
    };
    clearApplicationDiscoveryCache();

    vmvStore = new InMemoryVmvControlPlaneStore();
    ghConnectionStore = new InMemoryGitHubConnectionStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setGitHubConnectionStoreForTesting(ghConnectionStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

    await ghConnectionStore.saveConnection({
      id: "github_storage",
      grantId: "ghgrant_multi_1",
      githubLogin: "yvs-admin-gh",
      githubUserId: "999",
      repoName: DATA_REPO_NAME,
      repoId: 9001,
      repoFullName: `yvs-admin-gh/${DATA_REPO_NAME}`,
      isPrivate: true,
      defaultBranch: "main",
      connectedByYvUserId: "vmv_super_1",
      connectedAt: "2026-12-01T08:00:00Z",
      updatedAt: "2026-12-01T08:00:00Z",
      status: "CONNECTED",
    });

    repoFiles = installMockCentralGitHub().repoFiles;

    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "vastally-multiunit-"));
    setDocumentStorageForTesting(new LocalPrivateDocumentStorage(tempStorageDir));

    const { POST: createUnitPost } = await import("@/app/api/vmv-admin/units/route");
    mockSessionHolder.user = vmvAdmin;

    const resA = await createUnitPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Bhagaswami Matrimony",
          slug: "bhagaswami",
          unitAdminEmails: ["admin@bhagaswami.org"],
        }),
      })
    );
    expect(resA.status).toBe(201);
    unitBhagaswami = (await resA.json()).unit;

    const resB = await createUnitPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Royal Matrimony",
          slug: "royalmatrimony",
          unitAdminEmails: ["admin@royal.org"],
        }),
      })
    );
    expect(resB.status).toBe(201);
    unitRoyal = (await resB.json()).unit;

    mockSessionHolder.user = null;
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    setDocumentStorageForTesting(null);
    await fs.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
    vi.clearAllMocks();
  });

  it("prevents cross-unit administration on /unitadmin, /editunit/[unitId], and unit admin APIs", async () => {
    const { GET: statsGet } = await import("@/app/api/units/[unitSlug]/admin/stats/route");
    const { GET: adminProfilesGet } = await import(
      "@/app/api/units/[unitSlug]/admin/profiles/route"
    );
    const { GET: adminSeekersGet } = await import(
      "@/app/api/units/[unitSlug]/admin/seekers/route"
    );
    const { GET: editUnitApiGet, PATCH: editUnitApiPatch } = await import(
      "@/app/api/unitadmin/units/[unitId]/route"
    );

    // Bhagaswami UnitAdmin can access Bhagaswami APIs, /unitadmin, and /editunit/[bhagaswamiUnitId]
    mockSessionHolder.user = bhagaswamiAdmin;
    expect(
      (
        await statsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(200);

    const ownUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(ownUnitAdminHtml).toContain("Bhagaswami Matrimony — UnitAdmin Dashboard");
    expect(ownUnitAdminHtml).toContain(`href="/editunit/${unitBhagaswami.unitId}"`);

    const ownEditPageHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitBhagaswami.unitId }) })
    );
    expect(ownEditPageHtml).toContain("Bhagaswami Matrimony");
    expect(ownEditPageHtml).toContain("admin@bhagaswami.org");

    // Bhagaswami UnitAdmin manipulating URL to access Royal Matrimony admin APIs & pages -> 403
    expect(
      (
        await statsGet(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/stats"),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminProfilesGet(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/profiles"),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminSeekersGet(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/seekers"),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).status
    ).toBe(403);

    expect(
      (
        await editUnitApiGet(
          new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitRoyal.unitId}`),
          { params: Promise.resolve({ unitId: unitRoyal.unitId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await editUnitApiPatch(
          new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitRoyal.unitId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "Hijacked Royal",
              slug: "royalmatrimony",
              unitAdminEmails: ["admin@bhagaswami.org"],
            }),
          }),
          { params: Promise.resolve({ unitId: unitRoyal.unitId }) }
        )
      ).status
    ).toBe(403);

    const crossUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({ unit: unitRoyal.unitId }) })
    );
    expect(crossUnitAdminHtml).toContain("403");

    const crossEditPageHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitRoyal.unitId }) })
    );
    expect(crossEditPageHtml).toContain("403");

    // Server-rendered /royalmatrimony home shows ZERO UnitAdmin banner to bhagaswamiAdmin
    const royalHomeHtml = renderToStaticMarkup(
      await renderUnitHomePage({ unitSlug: "royalmatrimony" })
    );
    expect(royalHomeHtml).not.toContain("Go to UnitAdmin Dashboard");

    // Seeker attempting /unitadmin, /editunit/[unitId], or any unit's admin API -> 403
    mockSessionHolder.user = seekerUser;
    const seekerUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(seekerUnitAdminHtml).toContain("403");

    const seekerEditHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitBhagaswami.unitId }) })
    );
    expect(seekerEditHtml).toContain("403");

    expect(
      (
        await statsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(403);
  });

  it("isolates profiles, seekers (identical names), feeds, selection images, and unit GitHub biodata folders without UnitAdmin GitHub login", async () => {
    const { POST: adminProfilesPost } = await import(
      "@/app/api/units/[unitSlug]/admin/profiles/route"
    );
    const { POST: moderationPost } = await import(
      "@/app/api/units/[unitSlug]/admin/moderation/route"
    );
    const { GET: feedGet } = await import("@/app/api/units/[unitSlug]/feed/route");
    const { POST: seekersPost } = await import("@/app/api/units/[unitSlug]/seekers/route");
    const { GET: seekerEditGet } = await import(
      "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route"
    );
    const { PATCH: unitAdminPatch } = await import("@/app/api/unitadmin/units/[unitId]/route");
    const { GET: configImageGet } = await import("@/app/api/units/[unitSlug]/config/image/route");
    const { GET: ghContentGet } = await import("@/app/api/units/[unitSlug]/github-content/route");
    const { POST: unitSeekerSubPost } = await import(
      "@/app/api/units/[unitSlug]/seeker/submissions/route"
    );
    const { POST: unitSeekerUploadPost } = await import(
      "@/app/api/units/[unitSlug]/seeker/upload/route"
    );

    // 1. Profile & public feed isolation across units
    mockSessionHolder.user = bhagaswamiAdmin;
    const pA = (
      await (
        await adminProfilesPost(
          new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/profiles", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "Bhagaswami Verified Candidate",
              details: [{ label: "City", value: "Pune" }],
            }),
          }),
          { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
        )
      ).json()
    ).profile;
    const modA = await moderationPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: pA.profileId, action: "VERIFY" }),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(modA.status).toBe(200);

    mockSessionHolder.user = royalAdmin;
    const pB = (
      await (
        await adminProfilesPost(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/profiles", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "Royal Verified Candidate",
              details: [{ label: "City", value: "Jaipur" }],
            }),
          }),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).json()
    ).profile;
    const modB = await moderationPost(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: pB.profileId, action: "VERIFY" }),
      }),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(modB.status).toBe(200);

    mockSessionHolder.user = seekerUser;
    const feedA = await (
      await feedGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/feed"), {
        params: Promise.resolve({ unitSlug: "bhagaswami" }),
      })
    ).json();
    expect(feedA.profiles.map((p: { name: string }) => p.name)).toEqual([
      "Bhagaswami Verified Candidate",
    ]);

    const feedB = await (
      await feedGet(new NextRequest("http://localhost:3000/api/units/royalmatrimony/feed"), {
        params: Promise.resolve({ unitSlug: "royalmatrimony" }),
      })
    ).json();
    expect(feedB.profiles.map((p: { name: string }) => p.name)).toEqual([
      "Royal Verified Candidate",
    ]);

    // 2. Identical Seeker Name+DOB+TOB allowed in two different units cleanly
    const identicalPayload = {
      profileType: "BRIDE",
      firstName: "Aarohi",
      surname: "Kulkarni",
      dateOfBirth: "1996-05-14",
      timeOfBirth: "08:30",
      seekerEmail: "aarohi@example.com",
    };
    mockSessionHolder.user = bhagaswamiAdmin;
    const skrARes = await seekersPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(identicalPayload),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(skrARes.status).toBe(201);
    const createdSeekerA = (await skrARes.json()).seeker;

    // Cross-unit lookup BEFORE Royal creates its own identical name MUST return 404
    mockSessionHolder.user = royalAdmin;
    expect(
      (
        await seekerEditGet(new NextRequest("http://localhost:3000"), {
          params: Promise.resolve({
            unitSlug: "royalmatrimony",
            seekerUniqueId: createdSeekerA.seekerUniqueId,
          }),
        })
      ).status
    ).toBe(404);

    // Royal Matrimony can STILL create a Seeker with identical Name+DOB+TOB inside its own unit scope
    const skrBRes = await seekersPost(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(identicalPayload),
      }),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(skrBRes.status).toBe(201);

    // 3. UnitAdmin updates selection image using VMVAdmin's central GitHub repo WITHOUT UnitAdmin connecting GitHub
    const validPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    mockSessionHolder.user = bhagaswamiAdmin;
    const editRes = await unitAdminPatch(
      new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitBhagaswami.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Bhagaswami Matrimony",
          slug: "bhagaswami",
          unitAdminEmails: ["admin@bhagaswami.org"],
          brideImageAction: "UPLOAD",
          brideSelectionImageBase64: validPngBase64,
          brideSelectionImageMimeType: "image/png",
        }),
      }),
      { params: Promise.resolve({ unitId: unitBhagaswami.unitId }) }
    );
    expect(editRes.status).toBe(200);
    const updatedUnit = (await editRes.json()).unit as UnitRecord;
    expect(updatedUnit.brideSelectionImagePath).toBe(
      `appData/units/${unitBhagaswami.unitId}/unitdata/bride-selection-image.png`
    );
    expect(
      repoFiles.has(`appData/units/${unitBhagaswami.unitId}/unitdata/bride-selection-image.png`)
    ).toBe(true);

    mockSessionHolder.user = seekerUser;
    const imgInBhag = await ghContentGet(
      new NextRequest(
        `http://localhost:3000${updatedUnit.brideSelectionImageUrl}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(imgInBhag.status).toBe(200);

    const imgInRoyal = await configImageGet(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/config/image?slot=bride"),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(imgInRoyal.status).toBe(404);

    // 4. Unit-scoped biodata uploads write strictly to central repo appData/units/[unitId]/biodata/[subId]/
    const subRes = await unitSeekerSubPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/seeker/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selection: "LOOKING_FOR_BRIDE", candidateName: "Riya" }),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(subRes.status).toBe(201);
    const subId = (await subRes.json()).submission.submissionId as string;

    const uploadForm = new FormData();
    uploadForm.append("submissionId", subId);
    uploadForm.append(
      "files[]",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "biodata.pdf", {
        type: "application/pdf",
      })
    );
    const uploadRes = await unitSeekerUploadPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/seeker/upload", {
        method: "POST",
        body: uploadForm,
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(uploadRes.status).toBe(200);
    const uploadedPath = (await uploadRes.json()).submission.documentPaths[0].githubPath as string;
    expect(uploadedPath).toMatch(
      new RegExp(`^appData/units/${unitBhagaswami.unitId}/biodata/${subId}/`)
    );
    expect(repoFiles.has(uploadedPath)).toBe(true);

    // 5. GitHub content proxy denies cross-unit prefixes server-side (403)
    mockSessionHolder.user = bhagaswamiAdmin;
    const crossProxyRes = await ghContentGet(
      new NextRequest(
        `http://localhost:3000/api/units/bhagaswami/github-content?path=${encodeURIComponent(
          `appData/units/${unitRoyal.unitId}/biodata/SUB_OTHER/biodata.pdf`
        )}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(crossProxyRes.status).toBe(403);
  });

  it("enforces unit suspension & feature toggles, preserves opposite-gender seeker semantics, and adapts Navbar", async () => {
    const { GET: feedGet } = await import("@/app/api/units/[unitSlug]/feed/route");
    const { GET: statsGet } = await import("@/app/api/units/[unitSlug]/admin/stats/route");

    // 1. Opposite-gender seeker onboarding semantics check
    expect(resolveSeekerCandidateIdentity("LOOKING_FOR_BRIDE")).toMatchObject({
      seekerGender: "MALE",
      candidateGender: "FEMALE",
    });
    expect(resolveSeekerCandidateIdentity("LOOKING_FOR_GROOM")).toMatchObject({
      seekerGender: "FEMALE",
      candidateGender: "MALE",
    });

    // 2. Disable public feed feature on Bhagaswami -> 403 on Bhagaswami, 200 on Royal
    await vmvStore.updateUnit(unitBhagaswami.unitId, (current) => ({
      updated: {
        ...current,
        features: { ...current.features, publicFeedEnabled: false },
      },
    }));

    mockSessionHolder.user = seekerUser;
    expect(
      (
        await feedGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/feed"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await feedGet(new NextRequest("http://localhost:3000/api/units/royalmatrimony/feed"), {
          params: Promise.resolve({ unitSlug: "royalmatrimony" }),
        })
      ).status
    ).toBe(200);

    // 3. Suspend Bhagaswami -> blocks seeker home, feed, and UnitAdmin admin APIs
    await vmvStore.updateUnit(unitBhagaswami.unitId, (current) => ({
      updated: { ...current, status: "SUSPENDED" },
    }));

    mockSessionHolder.user = bhagaswamiAdmin;
    expect(
      (
        await statsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(403);

    mockSessionHolder.user = seekerUser;
    const suspendedHomeHtml = renderToStaticMarkup(
      await renderUnitHomePage({ unitSlug: "bhagaswami" })
    );
    expect(suspendedHomeHtml).toContain("Suspended");

    // 4. Navbar context adaptation: shows UnitAdmin ONLY when assigned to active route unit
    mockPathHolder.pathname = "/royalmatrimony";
    const navForCrossAdmin = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: bhagaswamiAdmin,
        platformRole: "UNIT_ADMIN",
        assignedUnits: [
          {
            unitId: unitBhagaswami.unitId,
            slug: unitBhagaswami.slug,
            displayName: unitBhagaswami.displayName,
          },
        ],
        activeUnits: [
          { unitId: unitRoyal.unitId, slug: unitRoyal.slug, displayName: unitRoyal.displayName },
        ],
      })
    );
    expect(navForCrossAdmin).toContain("Royal Matrimony");
    expect(navForCrossAdmin).not.toContain("/unitadmin");
    expect(navForCrossAdmin).toContain("Seeker");
  });
});
