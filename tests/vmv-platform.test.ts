import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
import { formatRoleLabel, resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
import { revokeSessionById } from "@/lib/auth/revocation";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { validateUnitSlug } from "@/lib/vmv/slug";
import { VastSessionUser } from "@/types/user";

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
  useRouter: vi.fn(() => ({ push: vi.fn() })),
}));

describe("Unified VastMatchesVerse (VMVAdmin Control Plane, RBAC & Session Revocation)", () => {
  const savedEnv = { ...process.env };
  let vmvStore: InMemoryVmvControlPlaneStore;

  const vmvAdminUser: VastSessionUser = {
    yvUserId: "vmv_boss_01",
    role: "VMV_ADMIN",
    displayName: "Platform Admin",
    email: "vmv@yetvast.com",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_vmv_01",
  };

  const applicantUser: VastSessionUser = {
    yvUserId: "applicant_01",
    role: "SEEKER",
    displayName: "Bhagaswami Operator",
    email: "operator@bhagaswami.org",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_op_01",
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

  beforeEach(() => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_IDS: "vmv_boss_01",
      SESSION_SECRET: "vmv-platform-test-secret-2026",
    };

    vmvStore = new InMemoryVmvControlPlaneStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    mockSessionHolder.user = null;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.clearAllMocks();
  });

  it("enforces standardized VMVAdmin / UnitAdmin / Seeker terminology and slug validation", () => {
    expect(formatRoleLabel("VMV_ADMIN")).toBe("VMVAdmin");
    expect(formatRoleLabel("UNIT_ADMIN")).toBe("UnitAdmin");
    expect(formatRoleLabel("ADMIN")).toBe("UnitAdmin");
    expect(formatRoleLabel("SEEKER")).toBe("Seeker");
    expect(formatRoleLabel("MATCH_SEEKER")).toBe("Seeker");

    expect(validateUnitSlug("bhagaswami").valid).toBe(true);
    expect(validateUnitSlug("ktb-matrimony").valid).toBe(true);
    expect(validateUnitSlug("vmv-admin").valid).toBe(false);
    expect(validateUnitSlug("api").valid).toBe(false);
    expect(validateUnitSlug("ab").valid).toBe(false);
    expect(validateUnitSlug("!!!").valid).toBe(false);
  });

  it("runs complete unit application lifecycle (SUBMITTED -> UNDER_REVIEW -> APPROVED -> ACTIVE) and REJECTED path", async () => {
    const { POST: applyPost, GET: applyListOwn } = await import(
      "@/app/api/unit-applications/route"
    );
    const { GET: vmvAppsGet } = await import("@/app/api/vmv-admin/applications/route");
    const { POST: reviewPost } = await import(
      "@/app/api/vmv-admin/applications/[applicationId]/review/route"
    );
    const { GET: publicUnitsGet } = await import("@/app/api/units/route");
    const { GET: overviewGet } = await import("@/app/api/vmv-admin/overview/route");

    // Initial overview reports authentic zeros
    mockSessionHolder.user = vmvAdminUser;
    const initOverview = await (await overviewGet()).json();
    expect(initOverview.overview.totalUnits).toBe(0);
    expect(initOverview.overview.pendingApplications).toBe(0);

    // Applicant submits unit application
    mockSessionHolder.user = applicantUser;
    const applyRes = await applyPost(
      new NextRequest("http://localhost:3000/api/unit-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposedName: "Bhagaswami Matrimony",
          proposedDisplayName: "Bhagaswami Matrimony Unit",
          proposedSlug: "bhagaswami",
          contactPhone: "+91 9876543210",
          communityOrRegion: "Maharashtra",
          notes: "Community matrimony unit request",
        }),
      })
    );
    expect(applyRes.status).toBe(201);
    const createdApp = (await applyRes.json()).application;
    expect(createdApp.status).toBe("SUBMITTED");
    expect(createdApp.proposedSlug).toBe("bhagaswami");

    // Applicant can list own submitted applications
    const ownList = await (await applyListOwn()).json();
    expect(ownList.applications).toHaveLength(1);

    // Non-VMVAdmin cannot review applications
    const badReviewRes = await reviewPost(
      new NextRequest(
        `http://localhost:3000/api/vmv-admin/applications/${createdApp.applicationId}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "APPROVE", slug: "bhagaswami" }),
        }
      ),
      { params: Promise.resolve({ applicationId: createdApp.applicationId }) }
    );
    expect(badReviewRes.status).toBe(403);

    // VMVAdmin moves to UNDER_REVIEW -> APPROVED (creating unit in PENDING_SETUP) -> ACTIVATE
    mockSessionHolder.user = vmvAdminUser;
    const appsBefore = await (await vmvAppsGet(new NextRequest("http://localhost:3000/api/vmv-admin/applications"))).json();
    expect(appsBefore.applications).toHaveLength(1);

    const underReviewRes = await reviewPost(
      new NextRequest(
        `http://localhost:3000/api/vmv-admin/applications/${createdApp.applicationId}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "MARK_UNDER_REVIEW" }),
        }
      ),
      { params: Promise.resolve({ applicationId: createdApp.applicationId }) }
    );
    expect(underReviewRes.status).toBe(200);
    expect((await underReviewRes.json()).application.status).toBe("UNDER_REVIEW");

    const approveRes = await reviewPost(
      new NextRequest(
        `http://localhost:3000/api/vmv-admin/applications/${createdApp.applicationId}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "APPROVE",
            slug: "bhagaswami",
            displayName: "Bhagaswami Matrimony Unit",
            unitAdminEmail: "operator@bhagaswami.org",
            activateUnit: false,
          }),
        }
      ),
      { params: Promise.resolve({ applicationId: createdApp.applicationId }) }
    );
    expect(approveRes.status).toBe(200);
    const approveJson = await approveRes.json();
    expect(approveJson.application.status).toBe("APPROVED");
    expect(approveJson.unit.status).toBe("PENDING_SETUP");

    // Before activation, unit is NOT listed in public /api/units
    const pubBefore = await (await publicUnitsGet()).json();
    expect(pubBefore.units).toHaveLength(0);

    // Activate unit
    const activateRes = await reviewPost(
      new NextRequest(
        `http://localhost:3000/api/vmv-admin/applications/${createdApp.applicationId}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "ACTIVATE" }),
        }
      ),
      { params: Promise.resolve({ applicationId: createdApp.applicationId }) }
    );
    expect(activateRes.status).toBe(200);
    const activateJson = await activateRes.json();
    expect(activateJson.application.status).toBe("ACTIVE");
    expect(activateJson.unit.status).toBe("ACTIVE");

    // Now listed in public units
    const pubAfter = await (await publicUnitsGet()).json();
    expect(pubAfter.units.map((u: { slug: string }) => u.slug)).toEqual(["bhagaswami"]);

    // Rejection workflow on second application
    mockSessionHolder.user = plainSeeker;
    const secondAppRes = await applyPost(
      new NextRequest("http://localhost:3000/api/unit-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposedName: "Duplicate Slug Test",
          proposedSlug: "rejectedunit",
          contactPhone: "+91 9123456789",
        }),
      })
    );
    const secondApp = (await secondAppRes.json()).application;

    mockSessionHolder.user = vmvAdminUser;
    const rejectRes = await reviewPost(
      new NextRequest(
        `http://localhost:3000/api/vmv-admin/applications/${secondApp.applicationId}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "REJECT",
            rejectionReason: "Incomplete organization verification.",
          }),
        }
      ),
      { params: Promise.resolve({ applicationId: secondApp.applicationId }) }
    );
    expect(rejectRes.status).toBe(200);
    expect((await rejectRes.json()).application.status).toBe("REJECTED");
  });

  it("blocks Seekers and UnitAdmins from VMVAdmin APIs and /vmv-admin SSR layout", async () => {
    const { GET: overviewGet } = await import("@/app/api/vmv-admin/overview/route");
    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const { PATCH: settingsPatch } = await import("@/app/api/vmv-admin/settings/route");
    const VmvAdminLayout = (await import("@/app/vmv-admin/layout")).default;

    // 1. Unauthenticated -> 401 on API, redirect on layout
    mockSessionHolder.user = null;
    expect((await overviewGet()).status).toBe(401);
    expect(
      (
        await unitsPost(
          new NextRequest("http://localhost:3000/api/vmv-admin/units", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: "X", slug: "xunit" }),
          })
        )
      ).status
    ).toBe(401);
    await expect(VmvAdminLayout({ children: React.createElement("div", null, "ok") })).rejects.toThrow(
      /NEXT_REDIRECT/
    );

    // 2. Provision a UnitAdmin
    mockSessionHolder.user = vmvAdminUser;
    const createRes = await unitsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "Royal Matrimony",
          slug: "royalmatrimony",
          activateImmediately: true,
          initialUnitAdminUserId: "unit_admin_royal",
          initialUnitAdminEmail: "royaladmin@example.com",
        }),
      })
    );
    expect(createRes.status).toBe(201);

    // 3. UnitAdmin trying VMVAdmin endpoints or layout -> strictly 403
    mockSessionHolder.user = {
      yvUserId: "unit_admin_royal",
      role: "UNIT_ADMIN",
      displayName: "Royal Operator",
      email: "royaladmin@example.com",
      provider: "google",
      authenticatedAt: new Date().toISOString(),
      sessionId: "sess_royal_admin",
    };

    expect((await overviewGet()).status).toBe(403);
    expect(
      (
        await settingsPatch(
          new NextRequest("http://localhost:3000/api/vmv-admin/settings", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ platformName: "Hacked" }),
          })
        )
      ).status
    ).toBe(403);

    const layoutDeniedHtml = renderToStaticMarkup(
      await VmvAdminLayout({ children: React.createElement("div", null, "SECRET_VMV") })
    );
    expect(layoutDeniedHtml).toContain("403");
    expect(layoutDeniedHtml).not.toContain("SECRET_VMV");

    // 4. Seeker trying VMVAdmin -> strictly 403
    mockSessionHolder.user = plainSeeker;
    expect((await overviewGet()).status).toBe(403);
    const seekerDeniedHtml = renderToStaticMarkup(
      await VmvAdminLayout({ children: React.createElement("div", null, "SECRET_VMV") })
    );
    expect(seekerDeniedHtml).toContain("403");
    expect(seekerDeniedHtml).not.toContain("SECRET_VMV");
  });

  it("supports email claim, assignment suspension/revocation with immediate session invalidation, and signout revocation", async () => {
    const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
    const { POST: unitAdminsPost } = await import("@/app/api/vmv-admin/unit-admins/route");
    const { PATCH: patchAssignment } = await import(
      "@/app/api/vmv-admin/unit-admins/[assignmentId]/route"
    );
    const { GET: overviewGet } = await import("@/app/api/vmv-admin/overview/route");

    // VMVAdmin creates two units
    mockSessionHolder.user = vmvAdminUser;
    const u1 = (
      await (
        await unitsPost(
          new NextRequest("http://localhost:3000/api/vmv-admin/units", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "KTB Matrimony",
              slug: "ktbmatrimony",
              activateImmediately: true,
            }),
          })
        )
      ).json()
    ).unit;
    const u2 = (
      await (
        await unitsPost(
          new NextRequest("http://localhost:3000/api/vmv-admin/units", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "Bhagaswami",
              slug: "bhagaswami",
              activateImmediately: true,
            }),
          })
        )
      ).json()
    ).unit;

    // Assign UnitAdmin by email BEFORE first login (pending email invite)
    const assignRes = await unitAdminsPost(
      new NextRequest("http://localhost:3000/api/vmv-admin/unit-admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: u1.unitId,
          email: "ktb-admin@example.com",
          displayName: "KTB Operator",
        }),
      })
    );
    expect(assignRes.status).toBe(201);
    const assignment = (await assignRes.json()).assignment;

    // Email user signs in for the first time -> atomically claimed and resolved as UNIT_ADMIN for u1
    const claimed = await resolvePlatformRoleAndUnits("yv_ktb_user_01", "ktb-admin@example.com");
    expect(claimed.platformRole).toBe("UNIT_ADMIN");
    expect(claimed.assignedUnitIds).toEqual([u1.unitId]);

    // VMVAdmin reassigns them to u2
    const reassignRes = await patchAssignment(
      new NextRequest(`http://localhost:3000/api/vmv-admin/unit-admins/${assignment.assignmentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REASSIGN", targetUnitId: u2.unitId }),
      }),
      { params: Promise.resolve({ assignmentId: assignment.assignmentId }) }
    );
    expect(reassignRes.status).toBe(200);
    const afterReassign = await resolvePlatformRoleAndUnits(
      "yv_ktb_user_01",
      "ktb-admin@example.com"
    );
    expect(afterReassign.assignedUnitIds).toEqual([u2.unitId]);

    // VMVAdmin suspends assignment -> sessions issued before suspension are immediately invalidated!
    const issuedPastTime = new Date(Date.now() - 60_000).toISOString();
    mockSessionHolder.user = {
      yvUserId: "yv_ktb_user_01",
      role: "UNIT_ADMIN",
      displayName: "KTB Operator",
      email: "ktb-admin@example.com",
      provider: "google",
      authenticatedAt: issuedPastTime,
      sessionId: "sess_ktb_old",
    };

    const { GET: unitStatsGet } = await import(
      "@/app/api/units/[unitSlug]/admin/stats/route"
    );
    expect(
      (
        await unitStatsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(200);

    // Suspend as VMVAdmin
    mockSessionHolder.user = vmvAdminUser;
    const suspendRes = await patchAssignment(
      new NextRequest(`http://localhost:3000/api/vmv-admin/unit-admins/${assignment.assignmentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SUSPEND", reason: "Policy audit" }),
      }),
      { params: Promise.resolve({ assignmentId: assignment.assignmentId }) }
    );
    expect(suspendRes.status).toBe(200);

    // Presenting old UNIT_ADMIN session cookie now fails with sessionRevoked -> 401!
    mockSessionHolder.user = {
      yvUserId: "yv_ktb_user_01",
      role: "UNIT_ADMIN",
      displayName: "KTB Operator",
      email: "ktb-admin@example.com",
      provider: "google",
      authenticatedAt: issuedPastTime,
      sessionId: "sess_ktb_old",
    };
    const resolvedRevoked = await resolveServerAuthContext({ unitSlug: "bhagaswami" });
    expect(resolvedRevoked.sessionRevoked).toBe(true);
    expect(resolvedRevoked.context).toBeNull();
    expect(
      (
        await unitStatsGet(new NextRequest("http://localhost:3000/api/units/bhagaswami/admin/stats"), {
          params: Promise.resolve({ unitSlug: "bhagaswami" }),
        })
      ).status
    ).toBe(401);

    // Signout session-ID revocation also invalidates VMVAdmin session immediately
    await revokeSessionById("sess_vmv_01", "vmv_boss_01", "signout");
    mockSessionHolder.user = vmvAdminUser;
    expect((await overviewGet()).status).toBe(401);
  });

  it("renders unified platform HomePage with zero fake units and zero Broker references", async () => {
    const HomePage = (await import("@/app/page")).default;
    const emptyHtml = renderToStaticMarkup(
      await HomePage({ searchParams: Promise.resolve({}) })
    );
    expect(emptyHtml).toContain("VastMatchesVerse");
    expect(emptyHtml).toContain("Active Matrimony Units (0)");
    expect(emptyHtml).not.toMatch(/\bbroker\b/i);

    mockSessionHolder.user = vmvAdminUser;
    const adminHomeHtml = renderToStaticMarkup(
      await HomePage({ searchParams: Promise.resolve({}) })
    );
    expect(adminHomeHtml).toContain("Open VMVAdmin Console");
    expect(adminHomeHtml).not.toMatch(/\bbroker\b/i);
  });
});
