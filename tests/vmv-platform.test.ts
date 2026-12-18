import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "fs/promises";
import path from "path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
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
import { resolveServerAuthContext } from "@/lib/auth/context";
import { formatRoleLabel, resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
import { revokeSessionById } from "@/lib/auth/revocation";
import { normalizeUnitSlug, validateUnitSlug } from "@/lib/vmv/slug";
import { Navbar } from "@/components/layout/Navbar";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { VmvUnitsListClient } from "@/components/vmv/VmvUnitsListClient";
import VmvAdminLayout from "@/app/vmv-admin/layout";
import VmvAdminUnitsPage from "@/app/vmv-admin/page";
import VmvAdminCreateUnitPage from "@/app/vmv-admin/editunit/page";
import VmvAdminEditUnitPage from "@/app/vmv-admin/editunit/[unitId]/page";
import UnitAdminDashboardPage from "@/app/unitadmin/page";
import EditAssignedUnitPage from "@/app/editunit/[unitId]/page";
import HomePage from "@/app/page";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

const mockPathHolder = { pathname: "/vmv-admin" };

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

const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function installMockCentralGitHub(options?: { failOnPathSubstring?: string }) {
  const repoFiles = new Map<string, { sha: string; contentBase64: string }>();
  const deletedPaths: string[] = [];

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
          grantId: "ghgrant_vmv_1",
          applicationId: "vastalliance-test-app",
          tenancyMode: "app_delegated",
          accessToken: "ghs_vmv_mock_token",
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
        if (options?.failOnPathSubstring && repoPath.includes(options.failOnPathSubstring)) {
          return new Response(JSON.stringify({ message: "Simulated GitHub upload error" }), {
            status: 500,
          });
        }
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
        deletedPaths.push(repoPath);
        return new Response(JSON.stringify({ commit: { sha: "del_sha" } }), { status: 200 });
      }
    }

    return new Response("Unexpected upstream call", { status: 500 });
  });

  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { repoFiles, deletedPaths };
}

describe("Unified VastMatchesVerse — Simplified VMVAdmin, UnitAdmin & Security Boundaries", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let vmvStore: InMemoryVmvControlPlaneStore;
  let ghConnectionStore: InMemoryGitHubConnectionStore;

  const vmvAdminUser: VastSessionUser = {
    yvUserId: "vmv_boss_01",
    role: "VMV_ADMIN",
    displayName: "Platform Admin",
    email: "vmv@yetvast.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_vmv_01",
  };

  const unitAdminA: VastSessionUser = {
    yvUserId: "yv_bhagaswami_admin",
    role: "SEEKER",
    displayName: "Bhagaswami Admin",
    email: "bhagaswami@example.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_bhag_01",
  };

  const unitAdminB: VastSessionUser = {
    yvUserId: "yv_royal_admin",
    role: "SEEKER",
    displayName: "Royal Admin",
    email: "royal@example.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_royal_01",
  };

  const plainSeeker: VastSessionUser = {
    yvUserId: "seeker_99",
    role: "SEEKER",
    displayName: "Plain Seeker",
    email: "seeker99@example.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_seeker_99",
  };

  beforeEach(async () => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_boss_01",
      SESSION_SECRET: "vmv-platform-test-secret-2026",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: "vmv-platform-client-secret",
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
      grantId: "ghgrant_vmv_1",
      githubLogin: "yvs-admin-gh",
      githubUserId: "999",
      repoName: DATA_REPO_NAME,
      repoId: 9001,
      repoFullName: `yvs-admin-gh/${DATA_REPO_NAME}`,
      isPrivate: true,
      defaultBranch: "main",
      connectedByYvUserId: "vmv_boss_01",
      connectedAt: "2026-12-01T08:00:00Z",
      updatedAt: "2026-12-01T08:00:00Z",
      status: "CONNECTED",
    });

    mockSessionHolder.user = null;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.clearAllMocks();
  });

  it("enforces standardized VMVAdmin / UnitAdmin / Seeker labels, slug auto-normalization, and removed obsolete routes", async () => {
    expect(formatRoleLabel("VMV_ADMIN")).toBe("VMVAdmin");
    expect(formatRoleLabel("UNIT_ADMIN")).toBe("UnitAdmin");
    expect(formatRoleLabel("ADMIN")).toBe("UnitAdmin");
    expect(formatRoleLabel("SEEKER")).toBe("Seeker");
    expect(formatRoleLabel("MATCH_SEEKER")).toBe("Seeker");

    expect(normalizeUnitSlug("Bhagaswami Matrimony")).toBe("bhagaswami-matrimony");
    expect(validateUnitSlug("bhagaswami-matrimony").valid).toBe(true);
    expect(validateUnitSlug("vmv-admin").valid).toBe(false);
    expect(validateUnitSlug("unitadmin").valid).toBe(false);
    expect(validateUnitSlug("editunit").valid).toBe(false);
    expect(validateUnitSlug("admin").valid).toBe(false);

    // Obsolete routes & modules MUST NOT exist
    const obsoletePaths = [
      "app/admin/route.ts",
      "app/admin/settings/page.tsx",
      "app/adminDahsboard/page.tsx",
      "app/apply/page.tsx",
      "app/vmv-admin/applications/page.tsx",
      "app/vmv-admin/unit-admins/page.tsx",
      "app/vmv-admin/settings/page.tsx",
      "app/vmv-admin/units/page.tsx",
      "app/api/unit-applications/route.ts",
      "app/api/vmv-admin/overview/route.ts",
      "app/api/vmv-admin/applications/route.ts",
      "app/api/vmv-admin/unit-admins/route.ts",
      "app/api/vmv-admin/settings/route.ts",
      "app/api/units/[unitSlug]/github/connect/route.ts",
      "components/vmv/VmvAdminNav.tsx",
    ];
    for (const rel of obsoletePaths) {
      await expect(fs.access(path.resolve(process.cwd(), rel))).rejects.toThrow();
    }
  });

  it("renders minimal VMVAdmin layout/form without secondary nav, Back to Units, or Review Unit Summary, and renders minimal VastAlly HomePage", async () => {
    expect(DATA_REPO_NAME).toBe("YVSApps_Data_VastMatchesVerse");

    mockSessionHolder.user = vmvAdminUser;
    mockPathHolder.pathname = "/vmv-admin";
    const topNavUnitsHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: vmvAdminUser,
        platformRole: "VMV_ADMIN",
      })
    );
    expect(topNavUnitsHtml).toContain("Units");
    expect(topNavUnitsHtml).toContain("Add Unit");
    expect(topNavUnitsHtml).toContain("Platform Admin");
    expect(topNavUnitsHtml).toContain("Sign Out");
    expect(topNavUnitsHtml).not.toContain("Applications");

    // On /vmv-admin/editunit: top nav remains minimal & secondary VmvAdminNav is absent
    mockPathHolder.pathname = "/vmv-admin/editunit";
    const topNavCreateHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: vmvAdminUser,
        platformRole: "VMV_ADMIN",
      })
    );
    expect(topNavCreateHtml).toContain("Units");
    expect(topNavCreateHtml).not.toContain(">Add Unit<");
    expect(topNavCreateHtml).toContain("Sign Out");

    const vmvLayoutHtml = renderToStaticMarkup(
      await VmvAdminLayout({
        children: await VmvAdminCreateUnitPage(),
      })
    );
    expect(vmvLayoutHtml).not.toContain("VMVAdmin navigation");
    expect(vmvLayoutHtml).not.toContain("Back to Units");
    expect(vmvLayoutHtml).not.toContain("Cancel");
    expect(vmvLayoutHtml).not.toContain("Review Unit Summary");
    expect(vmvLayoutHtml).toContain("Add Unit");
    expect(vmvLayoutHtml).toContain("Unit Name");
    expect(vmvLayoutHtml).toContain("Unit Slug");
    expect(vmvLayoutHtml).toContain("UnitAdmin Email Addresses");
    expect(vmvLayoutHtml).toContain("UnitAdmin Phone Number");
    expect(vmvLayoutHtml).toContain("Bride Selection Image");
    expect(vmvLayoutHtml).toContain("Groom Selection Image");
    expect(vmvLayoutHtml).toContain("Preview");
    // Removed obsolete fields
    expect(vmvLayoutHtml).not.toContain("Display Name");
    expect(vmvLayoutHtml).not.toContain("Location / Community");
    expect(vmvLayoutHtml).not.toContain("Initial UnitAdmin Yet Vast ID");
    expect(vmvLayoutHtml).not.toContain("Data Store Isolation");
    expect(vmvLayoutHtml).not.toContain("Activate unit immediately");

    const listHtml = renderToStaticMarkup(
      React.createElement(VmvUnitsListClient, {
        initialUnits: [],
        initialGitHubStatus: {
          connected: true,
          repoName: DATA_REPO_NAME,
          repoExists: true,
          repoPrivate: true,
          repoOwnerMatch: true,
          connectionStatus: "READY",
        },
      })
    );
    expect(listHtml).toContain('href="/vmv-admin/editunit"');
    expect(listHtml).toContain("YVSApps_Data_VastMatchesVerse");
    expect(listHtml).not.toContain("YVSApps_Data_VastAlliance");
    expect(listHtml).not.toContain("Total Seekers");
    expect(listHtml).not.toContain("Pending Applications");

    // Root VMV HomePage + role-aware Navbar on "/"
    mockPathHolder.pathname = "/";

    // 1. Unauthenticated visitor on "/" sees VMV branding and Sign in with YetVastAuth, no role links
    const unauthNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: null,
        platformRole: null,
      })
    );
    expect(unauthNavHtml).toContain("VMV – Vast Matches Verse");
    expect(unauthNavHtml).toContain("Vivaha Maha Vedhika");
    expect(unauthNavHtml).toContain("Sign in with YetVastAuth");
    expect(unauthNavHtml).toContain('href="/api/auth/signin"');
    expect(unauthNavHtml).not.toContain("VMV-Admin-Portal");
    expect(unauthNavHtml).not.toContain("Unit-Admin-Portal");
    expect(unauthNavHtml).not.toContain("Matches</a>");

    // 2. VMV_ADMIN on "/" sees VMV-Admin-Portal and identity
    const vmvAdminNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: vmvAdminUser,
        platformRole: "VMV_ADMIN",
      })
    );
    expect(vmvAdminNavHtml).toContain("VMV-Admin-Portal");
    expect(vmvAdminNavHtml).toContain('href="/vmv-admin"');
    expect(vmvAdminNavHtml).toContain("Platform Admin");
    expect(vmvAdminNavHtml).not.toContain("Unit-Admin-Portal");
    expect(vmvAdminNavHtml).not.toContain("Sign in with YetVastAuth");

    // 3. UNIT_ADMIN on "/" sees Unit-Admin-Portal and identity
    const unitAdminNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: unitAdminA,
        platformRole: "UNIT_ADMIN",
      })
    );
    expect(unitAdminNavHtml).toContain("Unit-Admin-Portal");
    expect(unitAdminNavHtml).toContain('href="/unitadmin"');
    expect(unitAdminNavHtml).toContain("Bhagaswami Admin");
    expect(unitAdminNavHtml).not.toContain("VMV-Admin-Portal");

    // 4. SEEKER on "/" sees Matches and identity
    const seekerNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: plainSeeker,
        platformRole: "SEEKER",
      })
    );
    expect(seekerNavHtml).toContain("Matches");
    expect(seekerNavHtml).toContain('href="/feed"');
    expect(seekerNavHtml).toContain("Plain Seeker");
    expect(seekerNavHtml).not.toContain("VMV-Admin-Portal");
    expect(seekerNavHtml).not.toContain("Unit-Admin-Portal");

    // 5. HomePage renders two centered three-word headings and expanded VMV description without extra links/buttons
    const homeHtml = renderToStaticMarkup(React.createElement(HomePage));
    expect(homeHtml).toContain("Vast");
    expect(homeHtml).toContain("Matches");
    expect(homeHtml).toContain("Verse");
    expect(homeHtml).toContain("Vivaha");
    expect(homeHtml).toContain("Maha");
    expect(homeHtml).toContain("Vedhika");
    expect(homeHtml).toContain("community-based matrimonial coordination");
    expect(homeHtml).toContain("unit administrators");
    expect(homeHtml).not.toContain("<nav");
    expect(homeHtml).not.toContain("<a ");
    expect(homeHtml).not.toContain("<button");
  });

  it("enforces fail-closed single-ID YETVAST_VMV_ADMIN_USER_ID while preserving independent UnitAdmin authorization", async () => {
    installMockCentralGitHub();
    const { GET: unitsGet, POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");

    // Create a unit while valid single VMVAdmin is configured
    mockSessionHolder.user = vmvAdminUser;
    const createdUnitRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Independent Unit",
          slug: "independent-unit",
          unitAdminEmails: ["bhagaswami@example.com"],
        }),
      })
    );
    expect(createdUnitRes.status).toBe(201);
    const createdUnit = (await createdUnitRes.json()).unit as UnitRecord;
    expect(createdUnit.dataStoreConfig.githubRepoName).toBe("YVSApps_Data_VastMatchesVerse");

    // 1. Missing YETVAST_VMV_ADMIN_USER_ID + legacy YETVAST_APP_ADMIN_USER_IDS / ADMIN role MUST fail closed!
    delete process.env.YETVAST_VMV_ADMIN_USER_ID;
    process.env.YETVAST_APP_ADMIN_USER_IDS = "vmv_boss_01,legacy_admin";
    process.env.YETVAST_VMV_ADMIN_USER_IDS = "vmv_boss_01";

    mockSessionHolder.user = { ...vmvAdminUser, role: "ADMIN" };
    expect((await unitsGet()).status).toBe(403);
    mockSessionHolder.user = vmvAdminUser;
    expect((await unitsGet()).status).toBe(403);

    // 2. Comma-separated / invalid YETVAST_VMV_ADMIN_USER_ID MUST also fail closed!
    process.env.YETVAST_VMV_ADMIN_USER_ID = "vmv_boss_01,other_admin";
    expect((await unitsGet()).status).toBe(403);

    // 3. Even with YETVAST_VMV_ADMIN_USER_ID missing, assigned UnitAdmin still works independently!
    delete process.env.YETVAST_VMV_ADMIN_USER_ID;
    mockSessionHolder.user = unitAdminA;
    const unitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(unitAdminHtml).toContain("Independent Unit — UnitAdmin Dashboard");
  });

  it("enforces complete security & validation matrix (1..15)", async () => {
    const { repoFiles } = installMockCentralGitHub();
    const { GET: unitsGet, POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const { GET: unitGet, PATCH: unitPatch } = await import(
      "@/app/api/vmv-admin/units/[unitId]/route"
    );
    const { PATCH: unitAdminPatch } = await import("@/app/api/unitadmin/units/[unitId]/route");
    const { GET: validateSlugGet } = await import("@/app/api/units/validate-slug/route");
    const { GET: ghConnectGet } = await import("@/app/api/github/connect/route");
    const { GET: vmvGhConnectGet } = await import("@/app/api/vmv-admin/github/connect/route");

    // 1. Unauthenticated user accessing /vmv-admin, /vmv-admin/editunit, and APIs
    mockSessionHolder.user = null;
    await expect(
      VmvAdminUnitsPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_REDIRECT:/api/auth/signin?returnTo=/vmv-admin");
    await expect(VmvAdminCreateUnitPage()).rejects.toThrow(
      "NEXT_REDIRECT:/api/auth/signin?returnTo=/vmv-admin/editunit"
    );
    expect((await unitsGet()).status).toBe(401);

    // 2. Seeker accessing VMVAdmin APIs -> 403
    mockSessionHolder.user = plainSeeker;
    expect((await unitsGet()).status).toBe(403);
    expect(
      (
        await unitsPost(
          new NextRequest("http://localhost:3000/api/vmv-admin/units", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "Forbidden Unit",
              slug: "forbidden",
              unitAdminEmails: ["x@example.com"],
            }),
          })
        )
      ).status
    ).toBe(403);
    expect(
      (await vmvGhConnectGet(new NextRequest("http://localhost:3000/api/vmv-admin/github/connect")))
        .status
    ).toBe(403);

    // 3. VMVAdmin creates two units with multiple UnitAdmin emails, phone, and selection images
    mockSessionHolder.user = vmvAdminUser;
    const createPayloadA = {
      name: "Bhagaswami Matrimony",
      slug: "bhagaswami-matrimony",
      unitAdminEmails: ["Bhagaswami@Example.com", "co-admin@example.com"],
      unitAdminPhone: "+91 98765 43210",
      brideImageAction: "UPLOAD",
      brideSelectionImageBase64: VALID_PNG_BASE64,
      brideSelectionImageMimeType: "image/png",
      idempotencyKey: "idem_proceed_create_bhagaswami_1",
    };

    const createResA = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createPayloadA),
      })
    );
    expect(createResA.status).toBe(201);
    const createdA = await createResA.json();
    const unitA = createdA.unit as UnitRecord;
    expect(unitA.name).toBe("Bhagaswami Matrimony");
    expect(unitA.slug).toBe("bhagaswami-matrimony");
    expect(unitA.unitAdminEmails).toEqual(["bhagaswami@example.com", "co-admin@example.com"]);
    expect(unitA.unitAdminPhone).toBe("+91 98765 43210");
    expect(unitA.brideSelectionImagePath).toBe(
      `appData/units/${unitA.unitId}/unitdata/bride-selection-image.png`
    );
    expect(repoFiles.has(`appData/units/${unitA.unitId}/unitdata/unit.json`)).toBe(true);
    expect(repoFiles.has(`appData/units/${unitA.unitId}/biodata/.gitkeep`)).toBe(true);
    expect(repoFiles.has(`appData/units/${unitA.unitId}/unitdata/bride-selection-image.png`)).toBe(
      true
    );

    // 15. Repeated Proceed requests with same idempotencyKey MUST NOT create duplicates!
    const duplicateProceedRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createPayloadA),
      })
    );
    expect(duplicateProceedRes.status).toBe(200);
    const dedupData = await duplicateProceedRes.json();
    expect(dedupData.deduplicated).toBe(true);
    expect(dedupData.unit.unitId).toBe(unitA.unitId);
    expect(await vmvStore.listUnits()).toHaveLength(1);

    // 12. Duplicate slug creation -> 409 & validate-slug returns available: false
    const slugCheckRes = await validateSlugGet(
      new NextRequest("http://localhost:3000/api/units/validate-slug?slug=bhagaswami-matrimony")
    );
    expect((await slugCheckRes.json()).available).toBe(false);

    const dupSlugRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Another Bhagaswami",
          slug: "bhagaswami-matrimony",
          unitAdminEmails: ["other@example.com"],
        }),
      })
    );
    expect(dupSlugRes.status).toBe(409);

    // 13. Duplicate or invalid emails -> 400
    const dupEmailRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Duplicate Email Unit",
          slug: "dup-email-unit",
          unitAdminEmails: ["same@example.com", "SAME@example.com"],
        }),
      })
    );
    expect(dupEmailRes.status).toBe(400);

    // Create second unit for UnitAdmin B
    const createResB = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Royal Matrimony",
          slug: "royal-matrimony",
          unitAdminEmails: ["royal@example.com"],
        }),
      })
    );
    expect(createResB.status).toBe(201);
    const unitB = (await createResB.json()).unit as UnitRecord;

    // Seed an existing biodata file in unit A to prove edits preserve biodata files
    repoFiles.set(`appData/units/${unitA.unitId}/biodata/SUB_TEST/bio.pdf`, {
      sha: "sha_bio",
      contentBase64: "JVBERi0=",
    });

    // VMVAdmin edits unit A via /vmv-admin/editunit/[unitId] & PATCH
    const vmvEditPageHtml = renderToStaticMarkup(
      await VmvAdminEditUnitPage({
        params: Promise.resolve({ unitId: unitA.unitId }),
        searchParams: Promise.resolve({ created: "1" }),
      })
    );
    expect(vmvEditPageHtml).toContain("Bhagaswami Matrimony");
    expect(vmvEditPageHtml).toContain("Unit created and saved");

    const vmvPatchRes = await unitPatch(
      new NextRequest(`http://localhost:3000/api/vmv-admin/units/${unitA.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Bhagaswami Matrimony Updated",
          slug: "bhagaswami-matrimony",
          unitAdminEmails: ["bhagaswami@example.com", "extra@example.com"],
          unitAdminPhone: "+91 98765 00000",
          groomImageAction: "UPLOAD",
          groomSelectionImageBase64: VALID_PNG_BASE64,
          groomSelectionImageMimeType: "image/png",
        }),
      }),
      { params: Promise.resolve({ unitId: unitA.unitId }) }
    );
    expect(vmvPatchRes.status).toBe(200);
    expect(repoFiles.has(`appData/units/${unitA.unitId}/biodata/SUB_TEST/bio.pdf`)).toBe(true);
    expect(repoFiles.has(`appData/units/${unitA.unitId}/unitdata/groom-selection-image.png`)).toBe(
      true
    );

    // 4. UnitAdmin email resolution through Yet Vast Auth & accessing /unitadmin + /editunit/[ownUnitId]
    mockSessionHolder.user = unitAdminA;
    const ownResolved = await resolveServerAuthContext();
    expect(ownResolved.context?.platformRole).toBe("UNIT_ADMIN");
    expect(ownResolved.context?.assignedUnitIds).toEqual([unitA.unitId]);

    const ownUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(ownUnitAdminHtml).toContain("Bhagaswami Matrimony Updated — UnitAdmin Dashboard");

    const ownEditHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitA.unitId }) })
    );
    expect(ownEditHtml).toContain("Bhagaswami Matrimony Updated");

    // UnitAdmin updates own unit leaving 1 remaining email (valid!)
    const selfUpdateRes = await unitAdminPatch(
      new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitA.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: unitA.unitId,
          name: "Bhagaswami Matrimony Updated",
          slug: "bhagaswami-matrimony",
          unitAdminEmails: ["bhagaswami@example.com"],
          unitAdminPhone: "+91 98765 11111",
        }),
      }),
      { params: Promise.resolve({ unitId: unitA.unitId }) }
    );
    expect(selfUpdateRes.status).toBe(200);
    // Removed email ("extra@example.com") should no longer be ACTIVE in vmv_unit_admins
    const claimedExtra = await resolvePlatformRoleAndUnits("yv_extra", "extra@example.com");
    expect(claimedExtra.platformRole).toBe("SEEKER");

    // 7. UnitAdmin attempting to remove last remaining email address -> 400
    for (const badEmails of [[], [""], ["invalid-email"]]) {
      const removeLastRes = await unitAdminPatch(
        new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitA.unitId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unitId: unitA.unitId,
            name: "Bhagaswami Matrimony Updated",
            slug: "bhagaswami-matrimony",
            unitAdminEmails: badEmails,
          }),
        }),
        { params: Promise.resolve({ unitId: unitA.unitId }) }
      );
      expect(removeLastRes.status).toBe(400);
    }

    // 5. UnitAdmin A attempting to edit Unit B via page or API -> 403
    const crossEditPageHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitB.unitId }) })
    );
    expect(crossEditPageHtml).toContain("403");
    expect(
      (
        await unitAdminPatch(
          new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitB.unitId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "Hijack B",
              slug: "royal-matrimony",
              unitAdminEmails: ["bhagaswami@example.com"],
            }),
          }),
          { params: Promise.resolve({ unitId: unitB.unitId }) }
        )
      ).status
    ).toBe(403);

    // 6. UnitAdmin tampering unitId in request payload -> 403
    expect(
      (
        await unitAdminPatch(
          new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitA.unitId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              unitId: unitB.unitId,
              name: "Tampered ID",
              slug: "bhagaswami-matrimony",
              unitAdminEmails: ["bhagaswami@example.com"],
            }),
          }),
          { params: Promise.resolve({ unitId: unitA.unitId }) }
        )
      ).status
    ).toBe(403);

    // 8. UnitAdmin attempting to add themselves to another unit or elevate to VMV_ADMIN -> 403
    for (const tampered of [
      { assignedUnitIds: [unitA.unitId, unitB.unitId] },
      { targetUnitId: unitB.unitId },
      { platformRole: "VMV_ADMIN" },
      { role: "VMV_ADMIN" },
    ]) {
      expect(
        (
          await unitAdminPatch(
            new NextRequest(`http://localhost:3000/api/unitadmin/units/${unitA.unitId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: "Bhagaswami",
                slug: "bhagaswami-matrimony",
                unitAdminEmails: ["bhagaswami@example.com"],
                ...tampered,
              }),
            }),
            { params: Promise.resolve({ unitId: unitA.unitId }) }
          )
        ).status
      ).toBe(403);
    }

    // 10. UnitAdmin attempting to access VMVAdmin routes, APIs, and central GitHub connect -> 403
    const unitAdminAtVmvHtml = renderToStaticMarkup(
      await VmvAdminUnitsPage({ searchParams: Promise.resolve({}) })
    );
    expect(unitAdminAtVmvHtml).toContain("403");
    expect(
      (
        await unitGet(new NextRequest(`http://localhost:3000/api/vmv-admin/units/${unitA.unitId}`), {
          params: Promise.resolve({ unitId: unitA.unitId }),
        })
      ).status
    ).toBe(403);
    expect(
      (await ghConnectGet(new NextRequest("http://localhost:3000/api/github/connect"))).status
    ).toBe(403);

    // 9. Seeker attempting UnitAdmin routes & APIs -> 403
    mockSessionHolder.user = plainSeeker;
    const seekerUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(seekerUnitAdminHtml).toContain("403");
    const seekerEditUnitHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitA.unitId }) })
    );
    expect(seekerEditUnitHtml).toContain("403");

    // 11. UnitAdmin B & Seeker reading Unit A's private GitHub unitdata/unit.json or biodata -> 403
    const { GET: ghProxyGet } = await import("@/app/api/units/[unitSlug]/github-content/route");
    mockSessionHolder.user = unitAdminB;
    const crossReadUnitData = await ghProxyGet(
      new NextRequest(
        `http://localhost:3000/api/units/bhagaswami-matrimony/github-content?path=${encodeURIComponent(
          `appData/units/${unitA.unitId}/unitdata/unit.json`
        )}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami-matrimony" }) }
    );
    expect(crossReadUnitData.status).toBe(403);

    mockSessionHolder.user = plainSeeker;
    const seekerReadUnitJson = await ghProxyGet(
      new NextRequest(
        `http://localhost:3000/api/units/bhagaswami-matrimony/github-content?path=${encodeURIComponent(
          `appData/units/${unitA.unitId}/unitdata/unit.json`
        )}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami-matrimony" }) }
    );
    expect(seekerReadUnitJson.status).toBe(403);

    // Seeker CAN view unit's public selection image!
    const seekerReadBrideImg = await ghProxyGet(
      new NextRequest(
        `http://localhost:3000/api/units/bhagaswami-matrimony/github-content?path=${encodeURIComponent(
          `appData/units/${unitA.unitId}/unitdata/bride-selection-image.png`
        )}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami-matrimony" }) }
    );
    expect(seekerReadBrideImg.status).toBe(200);
  });

  it("handles GitHub upload failure cleanly with rollback & no partial unit persistence (requirement 14)", async () => {
    const { repoFiles, deletedPaths } = installMockCentralGitHub({
      failOnPathSubstring: "bride-selection-image.png",
    });
    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");

    mockSessionHolder.user = vmvAdminUser;
    const failRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Partial Fail Matrimony",
          slug: "partial-fail-matrimony",
          unitAdminEmails: ["fail@example.com"],
          brideImageAction: "UPLOAD",
          brideSelectionImageBase64: VALID_PNG_BASE64,
          brideSelectionImageMimeType: "image/png",
        }),
      })
    );

    expect(failRes.status).toBeGreaterThanOrEqual(400);
    // ZERO partial unit stored in DB!
    expect(await vmvStore.getUnitBySlug("partial-fail-matrimony")).toBeNull();
    expect(await vmvStore.listUnitAdminAssignments()).toHaveLength(0);
    // Previously uploaded files (e.g., .gitkeep / unit.json before bride image failed) were rolled back
    expect(deletedPaths.length).toBeGreaterThan(0);
    expect(Array.from(repoFiles.keys())).toHaveLength(0);
  });

  it("invalidates removed UnitAdmin sessions immediately and supports signout session revocation", async () => {
    installMockCentralGitHub();
    const { POST: unitsPost, } = await import("@/app/api/vmv-admin/units/route");
    const { PATCH: vmvPatchUnit } = await import("@/app/api/vmv-admin/units/[unitId]/route");

    mockSessionHolder.user = vmvAdminUser;
    const createdUnit = (
      await (
        await unitsPost(
          new NextRequest("http://localhost:3000/api/vmv-admin/units", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "KTB Matrimony",
              slug: "ktb-matrimony",
              unitAdminEmails: ["ktb-admin@example.com", "backup@example.com"],
            }),
          })
        )
      ).json()
    ).unit as UnitRecord;

    const issuedPast = new Date(Date.now() - 60_000).toISOString();
    const ktbAdminSession: VastSessionUser = {
      yvUserId: "yv_ktb_user_01",
      role: "UNIT_ADMIN",
      displayName: "KTB Admin",
      email: "ktb-admin@example.com",
      provider: "google",
      authenticatedAt: issuedPast,
      sessionId: "sess_ktb_old",
    };

    // Active before removal
    mockSessionHolder.user = ktbAdminSession;
    const beforeRemoval = await resolveServerAuthContext({ unitSlug: "ktb-matrimony" });
    expect(beforeRemoval.context?.unitRole).toBe("UNIT_ADMIN");

    // VMVAdmin removes ktb-admin@example.com from unit
    mockSessionHolder.user = vmvAdminUser;
    const removeRes = await vmvPatchUnit(
      new NextRequest(`http://localhost:3000/api/vmv-admin/units/${createdUnit.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "KTB Matrimony",
          slug: "ktb-matrimony",
          unitAdminEmails: ["backup@example.com"],
        }),
      }),
      { params: Promise.resolve({ unitId: createdUnit.unitId }) }
    );
    expect(removeRes.status).toBe(200);

    // Old session is immediately revoked
    mockSessionHolder.user = ktbAdminSession;
    const afterRemoval = await resolveServerAuthContext({ unitSlug: "ktb-matrimony" });
    expect(afterRemoval.sessionRevoked).toBe(true);
    expect(afterRemoval.context).toBeNull();

    // Signout session-ID revocation also invalidates VMVAdmin session immediately
    await revokeSessionById("sess_vmv_01", "vmv_boss_01", "signout");
    mockSessionHolder.user = vmvAdminUser;
    const { GET: unitsGet } = await import("@/app/api/vmv-admin/units/route");
    expect((await unitsGet()).status).toBe(401);
  });
});
