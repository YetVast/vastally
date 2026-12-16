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
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setSubmissionStoreForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { LocalPrivateDocumentStorage, setDocumentStorageForTesting } from "@/lib/storage";
import { renderUnitAdminDashboardPage, renderUnitHomePage } from "@/lib/vmv/unit-pages";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { Navbar } from "@/components/layout/Navbar";
import { VastSessionUser } from "@/types/user";
import { UnitRecord } from "@/types/vmv";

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
  useRouter: vi.fn(() => ({ push: vi.fn() })),
}));

describe("Multi-Unit Isolation, Cross-Unit URL Enforcement & Unit Seeker Semantics", () => {
  const savedEnv = { ...process.env };
  let vmvStore: InMemoryVmvControlPlaneStore;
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
    };

    vmvStore = new InMemoryVmvControlPlaneStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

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
          displayName: "Bhagaswami Matrimony",
          slug: "bhagaswami",
          activateImmediately: true,
          initialUnitAdminUserId: "unit_admin_bhag",
          initialUnitAdminEmail: "admin@bhagaswami.org",
          initialUnitAdminName: "Bhagaswami UnitAdmin",
        }),
      })
    );
    unitBhagaswami = (await resA.json()).unit;

    const resB = await createUnitPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Royal Matrimony",
          displayName: "Royal Matrimony",
          slug: "royalmatrimony",
          activateImmediately: true,
          initialUnitAdminUserId: "unit_admin_royal",
          initialUnitAdminEmail: "admin@royal.org",
          initialUnitAdminName: "Royal UnitAdmin",
        }),
      })
    );
    unitRoyal = (await resB.json()).unit;

    mockSessionHolder.user = null;
  });

  afterEach(async () => {
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    setDocumentStorageForTesting(null);
    await fs.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
    vi.clearAllMocks();
  });

  it("prevents cross-unit administration by direct URL or API access", async () => {
    const { GET: statsGet } = await import("@/app/api/units/[unitSlug]/admin/stats/route");
    const { GET: adminProfilesGet } = await import(
      "@/app/api/units/[unitSlug]/admin/profiles/route"
    );
    const { GET: adminSeekersGet } = await import(
      "@/app/api/units/[unitSlug]/admin/seekers/route"
    );
    const { POST: adminSettingsPost } = await import(
      "@/app/api/units/[unitSlug]/admin/settings/route"
    );

    // Bhagaswami UnitAdmin can access Bhagaswami admin APIs
    mockSessionHolder.user = bhagaswamiAdmin;
    expect(
      (
        await statsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(200);

    // Bhagaswami UnitAdmin manipulating URL to access Royal Matrimony admin APIs -> 403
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
        await adminSettingsPost(
          new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/settings", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ adminContactPhone: "+91 9999999999" }),
          }),
          { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
        )
      ).status
    ).toBe(403);

    // Server-rendered SSR page for /royalmatrimony/admin blocks bhagaswamiAdmin
    const royalPageHtml = renderToStaticMarkup(
      await renderUnitAdminDashboardPage({ unitSlug: "royalmatrimony" })
    );
    expect(royalPageHtml).toContain("403");
    expect(royalPageHtml).not.toContain("Add Profile (UnitAdmin)");

    // Server-rendered /royalmatrimony home shows ZERO UnitAdmin banner to bhagaswamiAdmin
    const royalHomeHtml = renderToStaticMarkup(
      await renderUnitHomePage({ unitSlug: "royalmatrimony" })
    );
    expect(royalHomeHtml).not.toContain("Go to UnitAdmin Dashboard");

    // Seeker attempting any unit's admin endpoints -> 403
    mockSessionHolder.user = seekerUser;
    expect(
      (
        await statsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(403);
  });

  it("isolates profiles, seekers (including identical names), feeds, settings images, and GitHub storage prefixes per unit", async () => {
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
    const { POST: settingsPost } = await import(
      "@/app/api/units/[unitSlug]/admin/settings/route"
    );
    const { GET: configImageGet } = await import("@/app/api/units/[unitSlug]/config/image/route");
    const { GET: ghContentGet } = await import("@/app/api/units/[unitSlug]/github-content/route");

    // 1. Admin A creates & verifies a profile in Bhagaswami; Admin B creates a different profile in Royal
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

    const verifyB = await moderationPost(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: pB.profileId, action: "VERIFY" }),
      }),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(verifyB.status).toBe(200);

    // Cross-unit moderation blocked (403) while own-unit verify succeeds (200)
    mockSessionHolder.user = bhagaswamiAdmin;
    const crossMod = await moderationPost(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: pB.profileId, action: "VERIFY" }),
      }),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(crossMod.status).toBe(403);

    const verifyA = await moderationPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: pA.profileId, action: "VERIFY" }),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(verifyA.status).toBe(200);

    // Bhagaswami public feed contains ONLY pA; Royal contains ONLY pB
    const feedA = await (
      await feedGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/feed"), {
        params: Promise.resolve({ unitSlug: "bhagaswami" }),
      })
    ).json();
    const feedB = await (
      await feedGet(new NextRequest("http://localhost:3000/api/units/royalmatrimony/feed"), {
        params: Promise.resolve({ unitSlug: "royalmatrimony" }),
      })
    ).json();
    expect(feedA.profiles.map((p: { profileId: string }) => p.profileId)).toEqual([pA.profileId]);
    expect(feedB.profiles.map((p: { profileId: string }) => p.profileId)).toEqual([pB.profileId]);

    // 2. Identical normalized seeker name ("Rohan Patel") succeeds independently across two units,
    // while colliding within the SAME unit (409)
    const rohanPayload = {
      profileType: "GROOM",
      firstName: "Rohan",
      surname: "Patel",
      dateOfBirth: "1992-05-10",
      timeOfBirth: "10:15",
      seekerEmail: "rohan@example.com",
    };

    mockSessionHolder.user = bhagaswamiAdmin;
    const seekerA1 = await seekersPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rohanPayload),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(seekerA1.status).toBe(201);
    const createdSeekerA = (await seekerA1.json()).seeker;

    const duplicateSameUnit = await seekersPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rohanPayload),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(duplicateSameUnit.status).toBe(409);

    mockSessionHolder.user = bhagaswamiAdmin;
    const bhagOnlySeekerRes = await seekersPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileType: "BRIDE",
          firstName: "Kiran",
          surname: "Desai",
          dateOfBirth: "1994-07-20",
          timeOfBirth: "08:00",
          seekerEmail: "kiran@bhagaswami.org",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(bhagOnlySeekerRes.status).toBe(201);
    const bhagOnlySeeker = (await bhagOnlySeekerRes.json()).seeker;

    mockSessionHolder.user = royalAdmin;
    const seekerB1 = await seekersPost(
      new NextRequest("http://localhost:3000/api/units/royalmatrimony/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rohanPayload),
      }),
      { params: Promise.resolve({ unitSlug: "royalmatrimony" }) }
    );
    expect(seekerB1.status).toBe(201);

    // Bhagaswami-only seeker record does not exist inside Royal Matrimony even for RoyalAdmin -> 404
    const crossEditRes = await seekerEditGet(
      new NextRequest(
        `http://localhost:3000/api/units/royalmatrimony/seekers/${bhagOnlySeeker.seekerUniqueId}`
      ),
      {
        params: Promise.resolve({
          unitSlug: "royalmatrimony",
          seekerUniqueId: bhagOnlySeeker.seekerUniqueId,
        }),
      }
    );
    expect(crossEditRes.status).toBe(404);
    expect(createdSeekerA.seekerUniqueId).toBeTruthy();

    // 3. Config image isolation across units
    const validPngBase64 =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    mockSessionHolder.user = bhagaswamiAdmin;
    const cfgSave = await settingsPost(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brideSelectionImageBase64: validPngBase64,
          brideSelectionImageMimeType: "image/png",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(cfgSave.status).toBe(200);
    const savedCfg = (await cfgSave.json()).config;
    expect(savedCfg.brideSelectionImageUrl).toContain("/api/units/bhagaswami/config/image");

    mockSessionHolder.user = seekerUser;
    const imgInBhag = await configImageGet(
      new NextRequest("http://localhost:3000/api/units/bhagaswami/config/image?slot=bride"),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(imgInBhag.status).toBe(200);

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
          `appData/units/${unitRoyal.unitId}/SUB_OTHER/biodata.pdf`
        )}`
      ),
      { params: Promise.resolve({ unitSlug: "bhagaswami" }) }
    );
    expect(crossProxyRes.status).toBe(403);
  });

  it("enforces unit suspension and feature toggles, preserves opposite-gender seeker semantics, and adapts Navbar", async () => {
    const { PATCH: patchUnit } = await import("@/app/api/vmv-admin/units/[unitId]/route");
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
    mockSessionHolder.user = vmvAdmin;
    await patchUnit(
      new NextRequest(`http://localhost:3000/api/vmv-admin/units/${unitBhagaswami.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          features: { ...unitBhagaswami.features, publicFeedEnabled: false },
        }),
      }),
      { params: Promise.resolve({ unitId: unitBhagaswami.unitId }) }
    );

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

    // 3. Suspend Bhagaswami -> blocks seeker home, public config/feed, AND UnitAdmin admin APIs
    await patchUnit(
      new NextRequest(`http://localhost:3000/api/vmv-admin/units/${unitBhagaswami.unitId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED" }),
      }),
      { params: Promise.resolve({ unitId: unitBhagaswami.unitId }) }
    );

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

    // 4. Navbar context adaptation: shows UnitAdmin Dashboard ONLY when assigned to active route unit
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
    expect(navForCrossAdmin).not.toContain("/royalmatrimony/admin");
    expect(navForCrossAdmin).toContain("Seeker");
  });
});
