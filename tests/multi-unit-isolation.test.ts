import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getUnitDataPlane, getVmvControlPlaneStore, resetAllStoresForTesting } from "@/lib/db";
import type { VmvControlPlaneStore } from "@/lib/db/unit-store";
import { SEEKER_CONTEXT_COOKIE_NAME } from "@/lib/auth/seeker-context";
import { LocalPrivateDocumentStorage, setDocumentStorageForTesting } from "@/lib/storage";
import { Navbar } from "@/components/layout/Navbar";
import { renderUnitHomePage } from "@/lib/vmv/unit-pages/home";
import UnitAdminDashboardPage from "@/app/unitadmin/page";
import EditAssignedUnitPage from "@/app/editunit/[unitId]/page";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
signRequestsAs(mockSessionHolder);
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
  useSearchParams: () => new URLSearchParams(),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";
import { NextRequest, memberCookie, registerMember, signRequestsAs } from "./helpers/app";
import { requestCookies } from "./helpers/cookies";
import { makeDirectoryProfile } from "./helpers/fixtures";

function installMockCentralGitHub() {
  const mock = createMockYetVastCentralStorage({
    expectedClientSecret: "multiunit-secret-0001",
    assignedOwner: "yvs-central-owner",
  });
  globalThis.fetch = mock.fetchImpl;
  return { repoFiles: mock.repoFiles };
}

describe("Multi-Unit Isolation, Cross-Unit URL Enforcement & Unit Seeker Semantics", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  let vmvStore: VmvControlPlaneStore;
  let repoFiles: Map<string, { sha: string; contentBase64: string }>;
  let tempStorageDir: string;
  let unitBhagaswami: UnitRecord;
  let unitRoyal: UnitRecord;

  async function bindSeekerToUnit(user: VastSessionUser, unit: UnitRecord) {
    mockSessionHolder.user = user;
    const res = await registerMember(user, unit);
    requestCookies.set(SEEKER_CONTEXT_COOKIE_NAME, memberCookie(res, user));
  }

  const vmvAdmin: VastSessionUser = {
    yvUserId: "vmv_super_1",
    role: "VMV_ADMIN",
    displayName: "VMV Super Admin",
    email: "vmv@yetvast.com",
    emailVerified: true,
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_vmv_1",
  };

  const bhagaswamiAdmin: VastSessionUser = {
    yvUserId: "unit_admin_bhag",
    role: "UNIT_ADMIN",
    displayName: "Bhagaswami UnitAdmin",
    email: "admin@bhagaswami.org",
    emailVerified: true,
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_bhag_1",
  };

  const royalAdmin: VastSessionUser = {
    yvUserId: "unit_admin_royal",
    role: "UNIT_ADMIN",
    displayName: "Royal UnitAdmin",
    email: "admin@royal.org",
    emailVerified: true,
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_royal_1",
  };

  const seekerUser: VastSessionUser = {
    yvUserId: "seeker_multi_1",
    role: "SEEKER",
    displayName: "Meera Joshi",
    email: "meera@example.com",
    emailVerified: true,
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_seeker_multi_1",
  };

  beforeEach(async () => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_super_1",
      SESSION_SECRET: "multi-unit-isolation-secret-2026",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: "multiunit-secret-0001",
      GITHUB_REPO_BRANCH: "main",
    };
    clearApplicationDiscoveryCache();

    resetAllStoresForTesting();
    vmvStore = getVmvControlPlaneStore();
    requestCookies.clear();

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
    const { GET: adminProfilesGet } = await import(
      "@/app/api/units/[unitSlug]/admin/unified-profiles/route"
    );
    const { GET: adminSeekersGet } = await import(
      "@/app/api/units/[unitSlug]/admin/seeker-registrations/route"
    );
    const { GET: editUnitApiGet, PATCH: editUnitApiPatch } = await import(
      "@/app/api/unitadmin/units/[unitId]/route"
    );

    // Bhagaswami UnitAdmin can access Bhagaswami APIs, /unitadmin, and /editunit/[bhagaswamiUnitId]
    mockSessionHolder.user = bhagaswamiAdmin;
    expect(
      (
        await adminProfilesGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/unified-profiles"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(200);

    const ownUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(ownUnitAdminHtml).toContain("<h1>Bhagaswami Matrimony</h1>");
    expect(ownUnitAdminHtml).toContain(`href="/${unitBhagaswami.slug}/settings"`);

    const ownEditPageHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitBhagaswami.unitId }) })
    );
    expect(ownEditPageHtml).toContain("Bhagaswami Matrimony");
    expect(ownEditPageHtml).toContain("admin@bhagaswami.org");

    // Bhagaswami UnitAdmin manipulating URL to access Royal Matrimony admin APIs & pages -> 403
    expect(
      (
        await adminProfilesGet(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/unified-profiles"),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminProfilesGet(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/unified-profiles"),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminSeekersGet(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/seeker-registrations"),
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
    expect(crossUnitAdminHtml).toContain('data-testid="page-forbidden"');

    const crossEditPageHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitRoyal.unitId }) })
    );
    expect(crossEditPageHtml).toContain('data-testid="page-forbidden"');

    // Server-rendered /royalmatrimony home strictly blocks unassigned bhagaswamiAdmin with 403
    // (never auto-converts a UnitAdmin into a Seeker on another unit)
    const royalHomeHtml = renderToStaticMarkup(
      await renderUnitHomePage({ unitSlug: "royalmatrimony" })
    );
    expect(royalHomeHtml).toContain('data-testid="page-forbidden"');
    expect(royalHomeHtml).not.toContain("Go to UnitAdmin Dashboard");

    // Seeker attempting /unitadmin, /editunit/[unitId], or any unit's admin API -> 403
    mockSessionHolder.user = seekerUser;
    const seekerUnitAdminHtml = renderToStaticMarkup(
      await UnitAdminDashboardPage({ searchParams: Promise.resolve({}) })
    );
    expect(seekerUnitAdminHtml).toContain('data-testid="page-forbidden"');

    const seekerEditHtml = renderToStaticMarkup(
      await EditAssignedUnitPage({ params: Promise.resolve({ unitId: unitBhagaswami.unitId }) })
    );
    expect(seekerEditHtml).toContain('data-testid="page-forbidden"');

    expect(
      (
        await adminProfilesGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/unified-profiles"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(403);
  });

  it("isolates profiles, seekers (identical names), selection images, and unit GitHub biodata folders without UnitAdmin GitHub login", async () => {
    const { POST: seekersPost } = await import("@/app/api/units/[unitSlug]/seekers/route");
    const { GET: seekerEditGet } = await import(
      "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route"
    );
    const { PATCH: unitAdminPatch } = await import("@/app/api/unitadmin/units/[unitId]/route");
    const { GET: configImageGet } = await import("@/app/api/units/[unitSlug]/config/image/route");
    const { GET: ghContentGet } = await import("@/app/api/units/[unitSlug]/github-content/route");

    // 1. Every bureau keeps its profiles to itself
    await getUnitDataPlane(unitBhagaswami).profiles.saveProfile(
      makeDirectoryProfile("BHAG1", bhagaswamiAdmin, { name: "Bhagaswami Verified Candidate" })
    );
    await getUnitDataPlane(unitRoyal).profiles.saveProfile(
      makeDirectoryProfile("ROYAL1", royalAdmin, { name: "Royal Verified Candidate" })
    );
    const namesIn = async (unit: typeof unitRoyal) =>
      (await getUnitDataPlane(unit).profiles.listProfiles()).map(({ name }) => name);
    expect(await namesIn(unitBhagaswami)).toEqual(["Bhagaswami Verified Candidate"]);
    expect(await namesIn(unitRoyal)).toEqual(["Royal Verified Candidate"]);
    await bindSeekerToUnit(seekerUser, unitRoyal);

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

    await bindSeekerToUnit(seekerUser, unitBhagaswami);
    const imgInBhag = await ghContentGet(
      new NextRequest(
        `http://localhost:3000${updatedUnit.brideSelectionImageUrl}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(imgInBhag.status).toBe(200);

    await bindSeekerToUnit(seekerUser, unitRoyal);
    const imgInRoyal = await configImageGet(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/config/image?slot=bride"),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(imgInRoyal.status).toBe(404);

    // 4. GitHub content proxy denies cross-unit prefixes server-side (403)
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

  it("enforces unit suspension, and adapts Navbar", async () => {
    const { GET: adminProfilesGet } = await import(
      "@/app/api/units/[unitSlug]/admin/unified-profiles/route"
    );

    await bindSeekerToUnit(seekerUser, unitRoyal);

    // 1. Suspend Bhagaswami -> blocks seeker home and UnitAdmin admin APIs
    await vmvStore.updateUnit(unitBhagaswami.unitId, (current) => ({ ...current, status: "SUSPENDED" }));

    mockSessionHolder.user = bhagaswamiAdmin;
    expect(
      (
        await adminProfilesGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/unified-profiles"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(403);

    mockSessionHolder.user = seekerUser;
    const suspendedHomeHtml = renderToStaticMarkup(
      await renderUnitHomePage({ unitSlug: "bhagaswami" })
    );
    expect(suspendedHomeHtml).toContain("Suspended");

    // 2. Navbar strict UnitAdmin scoping: stays locked to assigned unit with exact 3 options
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
    expect(navForCrossAdmin).toContain("Bhagaswami Matrimony");
    expect(navForCrossAdmin).not.toContain("Royal Matrimony");
    expect(navForCrossAdmin).toContain("Unit Dashboard");
    expect(navForCrossAdmin).toContain("Unit Settings");
    expect(navForCrossAdmin).toContain("Add Profile");
    expect(navForCrossAdmin).not.toContain("Public Feed");
    expect(navForCrossAdmin).not.toContain("/unitadmin");
    expect(navForCrossAdmin).not.toContain(">Units<");
  });
});
