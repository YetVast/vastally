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
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { formatRoleLabel, resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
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

import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

function installMockCentralGitHub(options?: { failOnPathSubstring?: string }) {
  const mock = createMockYetVastCentralStorage({
    expectedClientSecret: "vmv-platform-client-secret",
    assignedOwner: "yvs-central-owner",
    failOnPathSubstring: options?.failOnPathSubstring,
  });
  globalThis.fetch = mock.fetchImpl;
  return { repoFiles: mock.repoFiles, deletedPaths: mock.deletedPaths };
}

describe("Unified VastMatchesVerse — Simplified VMVAdmin, UnitAdmin & Security Boundaries", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let vmvStore: InMemoryVmvControlPlaneStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let ghConnectionStore: InMemoryGitHubConnectionStore;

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
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    ghConnectionStore = new InMemoryGitHubConnectionStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    mockCookiesHolder.values = {};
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
    expect(listHtml).toContain('href="/vmv-admin/editunit"');
    expect(listHtml).toContain("Central Storage: Connected");
    expect(listHtml).not.toContain("Connect Central GitHub");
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

    // 4. SEEKER on "/" sees two primary sections: My Profile and Matches
    const seekerNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: plainSeeker,
        platformRole: "SEEKER",
      })
    );
    expect(seekerNavHtml).toContain("My");
    expect(seekerNavHtml).toContain("Profile");
    expect(seekerNavHtml).toContain('href="/profile"');
    expect(seekerNavHtml).toContain("Matches");
    expect(seekerNavHtml).toContain('href="/matches?tab=open"');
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
    await expect(VmvAdminUnitsPage()).rejects.toThrow("NEXT_REDIRECT:/api/auth/signin?returnTo=/vmv-admin");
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
    // Removed email ("extra@example.com") should no longer be ACTIVE in embedded unitAdmins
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
    const unitAdminAtVmvHtml = renderToStaticMarkup(await VmvAdminUnitsPage());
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

    await bindSeekerToUnit(plainSeeker, unitA);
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

  it("preserves recoverable PENDING_SETUP unit on storage failure and resumes safely without duplicating records", async () => {
    const mock = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-platform-client-secret",
      assignedOwner: "yvs-central-owner",
      failOnPathSubstring: "bride-selection-image.png",
    });
    globalThis.fetch = mock.fetchImpl;
    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const { POST: provisionPost } = await import("@/app/api/vmv-admin/units/[unitId]/provision/route");

    mockSessionHolder.user = vmvAdminUser;
    const failRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Partial Fail Matrimony",
          slug: "partial-fail-matrimony",
          unitAdminEmails: ["fail@example.com"],
          idempotencyKey: "idem-partial-fail-01",
          brideImageAction: "UPLOAD",
          brideSelectionImageBase64: VALID_PNG_BASE64,
          brideSelectionImageMimeType: "image/png",
        }),
      })
    );

    expect(failRes.status).toBeGreaterThanOrEqual(400);
    const failJson = await failRes.json();
    expect(failJson.recoverable).toBe(true);
    expect(failJson.unitId).toBeTruthy();
    expect(failJson.detailsUrl).toBe(`/vmv-admin/editunit/${encodeURIComponent(failJson.unitId)}`);

    // Persisted in authoritative DB in PENDING_SETUP state (visible in Units list, slug reserved)
    const pending = await vmvStore.getUnitById(failJson.unitId);
    expect(pending?.status).toBe("PENDING_SETUP");
    expect(pending?.dataStoreConfig.provisioningStatus).toBe("PROVISIONING_PENDING");
    expect(pending?.provisioningState?.stage).toBe("STORAGE_FAILED");
    expect(await vmvStore.listUnits()).toHaveLength(1);

    // Clear simulated storage failure and resume provisioning cleanly
    mock.setState({ failOnPathSubstring: undefined });
    const resumeRes = await provisionPost(
      new NextRequest(`http://localhost:3000/api/vmv-admin/units/${failJson.unitId}/provision`, {
        method: "POST",
      }),
      { params: Promise.resolve({ unitId: failJson.unitId }) }
    );
    expect(resumeRes.status).toBe(200);
    const resumeJson = await resumeRes.json();
    expect(resumeJson.unit.unitId).toBe(failJson.unitId);
    expect(resumeJson.unit.status).toBe("ACTIVE");
    expect(resumeJson.unit.dataStoreConfig.provisioningStatus).toBe("READY");
    expect(resumeJson.unit.provisioningState.stage).toBe("COMPLETED");
    expect(resumeJson.detailsUrl).toBe(failJson.detailsUrl);
    expect(await vmvStore.listUnits()).toHaveLength(1);
    expect(mock.repoFiles.has(`appData/units/${failJson.unitId}/unitdata/unit.json`)).toBe(true);
  });

  it("revokes UnitAdmin access immediately on removal without creating session-revocation records or corrupting Yet Vast Auth sessions", async () => {
    installMockCentralGitHub();
    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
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

    // Removed UnitAdmin immediately loses UNIT_ADMIN privileges (drops to SEEKER)
    // while underlying Yet Vast Auth session remains intact (no vmv_revoked_sessions collection).
    mockSessionHolder.user = ktbAdminSession;
    const afterRemoval = await resolveServerAuthContext({ unitSlug: "ktb-matrimony" });
    expect(afterRemoval.sessionRevoked).toBe(false);
    expect(afterRemoval.context?.platformRole).toBe("SEEKER");
    expect(afterRemoval.context?.unitRole).toBe("SEEKER");
    expect(afterRemoval.context?.assignedUnitIds).toEqual([]);

    const { PATCH: unitAdminPatch } = await import("@/app/api/unitadmin/units/[unitId]/route");
    expect(
      (
        await unitAdminPatch(
          new NextRequest(`http://localhost:3000/api/unitadmin/units/${createdUnit.unitId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "KTB Hijack",
              slug: "ktb-matrimony",
              unitAdminEmails: ["ktb-admin@example.com"],
            }),
          }),
          { params: Promise.resolve({ unitId: createdUnit.unitId }) }
        )
      ).status
    ).toBe(403);
  });
});
