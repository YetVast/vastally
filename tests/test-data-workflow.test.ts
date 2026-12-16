import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getConfigStore,
  getNotificationStore,
  getProfileStore,
  getSeekerStore,
  getSeekerSubmissionStore,
  getSubmissionStore,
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
import { LocalPrivateDocumentStorage, setDocumentStorageForTesting } from "@/lib/storage";
import { issueCsrfToken } from "@/lib/auth/csrf";
import {
  assertSafeTestDataEnvironment,
  inspectTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import { TEST_DATA_MODULE_ORDER } from "@/lib/test-data/modules";
import { profileService } from "@/services/profile.service";
import { seekerService } from "@/services/seeker.service";
import { testSeedService } from "@/services/test-seed.service";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminSettingsForm } from "@/app/admin/settings/AdminSettingsForm";
import { VastSessionUser } from "@/types/user";
import { runCli } from "@/scripts/test-db-cli";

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
  usePathname: vi.fn(() => "/adminDahsboard"),
}));

describe("Module /test Workflow, Authorization, Environment Guards & Repeatable Seeding", () => {
  const savedEnv = { ...process.env };
  let profileStore: InMemoryProfileStore;
  let seekerStore: InMemorySeekerStore;
  let submissionStore: InMemorySubmissionStore;
  let seekerSubmissionStore: InMemorySeekerSubmissionStore;
  let notificationStore: InMemoryNotificationStore;
  let configStore: InMemoryConfigStore;
  let tempStorageDir: string;

  const adminUser: VastSessionUser = {
    yvUserId: "yvnowyv",
    role: "ADMIN",
    displayName: "Admin User",
    email: "admin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-11T10:00:00Z",
  };

  const otherAdminUser: VastSessionUser = {
    yvUserId: "yv_admin_2",
    role: "ADMIN",
    displayName: "Second Admin",
    email: "admin2@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-11T10:00:00Z",
  };

  const seekerUser: VastSessionUser = {
    yvUserId: "seeker_1",
    role: "MATCH_SEEKER",
    displayName: "Regular Seeker",
    email: "seeker@example.com",
    provider: "google",
    authenticatedAt: "2026-12-11T10:00:00Z",
  };

  beforeEach(async () => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      SESSION_SECRET: "test-session-secret-for-csrf-and-auth-2026",
      YETVAST_APP_ADMIN_USER_IDS: "yvnowyv,yv_admin_2",
    };
    delete process.env.VERCEL_ENV;
    delete process.env.APP_ENV;
    delete process.env.VASTALLY_ENV;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
    delete process.env.FIRESTORE_EMULATOR_HOST;
    delete process.env.VASTALLY_ALLOW_FIRESTORE_TEST_DB;
    delete process.env.VASTALLY_TEST_DB_PATH;
    delete process.env.VASTALLY_DB_MODE;

    profileStore = new InMemoryProfileStore();
    seekerStore = new InMemorySeekerStore();
    submissionStore = new InMemorySubmissionStore();
    seekerSubmissionStore = new InMemorySeekerSubmissionStore();
    notificationStore = new InMemoryNotificationStore();
    configStore = new InMemoryConfigStore();

    setProfileStoreForTesting(profileStore);
    setSeekerStoreForTesting(seekerStore);
    setSubmissionStoreForTesting(submissionStore);
    setSeekerSubmissionStoreForTesting(seekerSubmissionStore);
    setNotificationStoreForTesting(notificationStore);
    setConfigStoreForTesting(configStore);
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
    setVmvControlPlaneStoreForTesting(new InMemoryVmvControlPlaneStore());

    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "vastally-testdata-"));
    setDocumentStorageForTesting(new LocalPrivateDocumentStorage(tempStorageDir));
    mockSessionHolder.user = null;
  });

  afterEach(async () => {
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    setDocumentStorageForTesting(null);
    vi.clearAllMocks();
    await fs.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  it("removes /testasadmin and /testasseeker routes and exposes /test links from every admin module screen when enabled", () => {
    const dashboardEnabledHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: adminUser,
        initialStats: {
          totalProfiles: 0,
          pendingProfiles: 0,
          verifiedProfiles: 0,
          ignoredProfiles: 0,
          addedByAdmin: 0,
          addedBySeeker: 0,
        },
        testDataEnabled: true,
      })
    );
    expect(dashboardEnabledHtml).toContain('href="/adminDahsboard/test?module=profiles"');
    expect(dashboardEnabledHtml).not.toContain("/testasadmin");
    expect(dashboardEnabledHtml).not.toContain("/testasseeker");

    const dashboardDisabledHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: adminUser,
        initialStats: {
          totalProfiles: 0,
          pendingProfiles: 0,
          verifiedProfiles: 0,
          ignoredProfiles: 0,
          addedByAdmin: 0,
          addedBySeeker: 0,
        },
        testDataEnabled: false,
      })
    );
    expect(dashboardDisabledHtml).not.toContain("/adminDahsboard/test");

    const settingsEnabledHtml = renderToStaticMarkup(
      React.createElement(AdminSettingsForm, {
        initialConfig: {
          id: "vastalliance_config",
          displayName: "VastAlliance",
          updatedAt: "2026-12-11T10:00:00Z",
        },
        testDataEnabled: true,
      })
    );
    expect(settingsEnabledHtml).toContain('href="/admin/settings/test"');

    const settingsDisabledHtml = renderToStaticMarkup(
      React.createElement(AdminSettingsForm, {
        initialConfig: {
          id: "vastalliance_config",
          displayName: "VastAlliance",
          updatedAt: "2026-12-11T10:00:00Z",
        },
        testDataEnabled: false,
      })
    );
    expect(settingsDisabledHtml).not.toContain("/admin/settings/test");
  });

  it("enforces admin authorization on /adminDahsboard/test, /admin/settings/test, and /api/admin/test-data without writing on GET", async () => {
    const DashboardTestPage = (await import("@/app/adminDahsboard/test/page")).default;
    const SettingsTestPage = (await import("@/app/admin/settings/test/page")).default;
    const { GET: testDataGet, POST: testDataPost } = await import("@/app/api/admin/test-data/route");

    // 1. Unauthenticated -> redirect on pages, 401 on API
    mockSessionHolder.user = null;
    await expect(DashboardTestPage({})).rejects.toThrow(/NEXT_REDIRECT/);
    await expect(SettingsTestPage()).rejects.toThrow(/NEXT_REDIRECT/);

    const unauthGet = await testDataGet(
      new NextRequest("http://localhost:3000/api/admin/test-data?module=profiles")
    );
    expect(unauthGet.status).toBe(401);

    const unauthPost = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ module: "profiles", action: "seed" }),
      })
    );
    expect(unauthPost.status).toBe(401);

    // 2. Match Seeker -> 403 on pages and API, zero DB writes
    mockSessionHolder.user = seekerUser;
    const seekerDashHtml = renderToStaticMarkup(await DashboardTestPage({}));
    expect(seekerDashHtml).toContain("403");
    expect(seekerDashHtml).toContain("Unauthorized Access");

    const seekerSettingsHtml = renderToStaticMarkup(await SettingsTestPage());
    expect(seekerSettingsHtml).toContain("403");
    expect(seekerSettingsHtml).toContain("Unauthorized Access");

    const seekerApiGet = await testDataGet(
      new NextRequest("http://localhost:3000/api/admin/test-data?module=profiles")
    );
    expect(seekerApiGet.status).toBe(403);

    const seekerApiPost = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          module: "profiles",
          action: "seed",
          csrfToken: issueCsrfToken(seekerUser, "admin-test-data"),
        }),
      })
    );
    expect(seekerApiPost.status).toBe(403);
    expect((await profileStore.listProfiles({ includeTest: true })).total).toBe(0);

    // 3. Admin GET loads page identifying module and explicit "Add test data" action with ZERO DB writes
    mockSessionHolder.user = adminUser;
    for (const mod of ["profiles", "seekers", "submissions", "seeker-submissions"] as const) {
      const html = renderToStaticMarkup(
        await DashboardTestPage({ searchParams: Promise.resolve({ module: mod }) })
      );
      expect(html).toContain("Add test data");
      expect(html).toContain("Module Test Data Workflow");
    }

    const settingsHtml = renderToStaticMarkup(await SettingsTestPage());
    expect(settingsHtml).toContain("UnitAdmin Settings (Unit Config) — Test Data");
    expect(settingsHtml).toContain("Add test data");

    // Verify GET wrote nothing to any store
    expect((await profileStore.listProfiles({ includeTest: true })).total).toBe(0);
    expect(await seekerStore.listSeekers()).toHaveLength(0);
    expect(await submissionStore.listAllSubmissions()).toHaveLength(0);
    expect(await seekerSubmissionStore.listAllSubmissions(undefined, true)).toHaveLength(0);
    expect(await configStore.getConfig()).toBeNull();
  });

  it("enforces CSRF token and Same-Origin protections on POST /api/admin/test-data", async () => {
    const { POST: testDataPost } = await import("@/app/api/admin/test-data/route");
    mockSessionHolder.user = adminUser;

    // Missing CSRF token -> 403
    const missingTokenRes = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({ module: "profiles", action: "seed" }),
      })
    );
    expect(missingTokenRes.status).toBe(403);

    // Token minted for another admin -> 403
    const wrongUserToken = issueCsrfToken(otherAdminUser, "admin-test-data");
    const wrongUserRes = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          "X-CSRF-Token": wrongUserToken,
        },
        body: JSON.stringify({ module: "profiles", action: "seed" }),
      })
    );
    expect(wrongUserRes.status).toBe(403);

    // Cross-site Origin header -> 403
    const validToken = issueCsrfToken(adminUser, "admin-test-data");
    const badOriginRes = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
          "X-CSRF-Token": validToken,
        },
        body: JSON.stringify({ module: "profiles", action: "seed" }),
      })
    );
    expect(badOriginRes.status).toBe(403);

    // Cross-site Sec-Fetch-Site -> 403
    const crossSiteFetchRes = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          "Sec-Fetch-Site": "cross-site",
          "X-CSRF-Token": validToken,
        },
        body: JSON.stringify({ module: "profiles", action: "seed" }),
      })
    );
    expect(crossSiteFetchRes.status).toBe(403);

    // Valid same-origin POST with signed CSRF token -> 200 and seeds profiles
    const okRes = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          "X-CSRF-Token": validToken,
        },
        body: JSON.stringify({ module: "profiles", action: "seed", csrfToken: validToken }),
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.result.created).toHaveLength(5);
    expect((await profileStore.listProfiles({})).total).toBe(5);
  });

  it("blocks test routes and seeding in production environments or when database appears to be production", async () => {
    const DashboardTestPage = (await import("@/app/adminDahsboard/test/page")).default;
    const SettingsTestPage = (await import("@/app/admin/settings/test/page")).default;
    const { GET: testDataGet, POST: testDataPost } = await import("@/app/api/admin/test-data/route");

    mockSessionHolder.user = adminUser;
    const validToken = issueCsrfToken(adminUser, "admin-test-data");

    // 1. NODE_ENV=production -> 404 / notFound() / service refusal
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    await expect(DashboardTestPage({})).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(SettingsTestPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(
      (
        await testDataGet(
          new NextRequest("http://localhost:3000/api/admin/test-data?module=profiles")
        )
      ).status
    ).toBe(404);
    expect(
      (
        await testDataPost(
          new NextRequest("http://localhost:3000/api/admin/test-data", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "http://localhost:3000",
              "X-CSRF-Token": validToken,
            },
            body: JSON.stringify({ module: "profiles", action: "seed" }),
          })
        )
      ).status
    ).toBe(404);
    await expect(testSeedService.seedModuleAsAdmin("profiles", adminUser)).rejects.toThrow(
      TestDataEnvironmentError
    );
    expect(await runCli(["setup"])).toBe(1);

    // 2. Non-prod NODE_ENV with production-looking Firebase project -> fails safely
    (process.env as Record<string, string | undefined>).NODE_ENV = "development";
    process.env.FIREBASE_PROJECT_ID = "vastalliance-prod";
    process.env.FIREBASE_CLIENT_EMAIL = "firebase-adminsdk@vastalliance-prod.iam.gserviceaccount.com";

    expect(() => assertSafeTestDataEnvironment()).toThrow(TestDataEnvironmentError);
    const blockedPageHtml = renderToStaticMarkup(await DashboardTestPage({}));
    expect(blockedPageHtml).toContain("Test Data Workflow Disabled (Safety Guard)");
    expect(blockedPageHtml).not.toContain("Add test data");

    const blockedPostRes = await testDataPost(
      new NextRequest("http://localhost:3000/api/admin/test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
          "X-CSRF-Token": validToken,
        },
        body: JSON.stringify({ module: "profiles", action: "seed" }),
      })
    );
    expect(blockedPostRes.status).toBe(403);
    expect(await runCli(["setup"])).toBe(1);

    // 3. Non-prod Firestore Emulator configuration is recognized as safe
    delete process.env.FIREBASE_CLIENT_EMAIL;
    process.env.FIREBASE_PROJECT_ID = "demo-vastalliance-test";
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
    const emuStatus = inspectTestDataEnvironment();
    expect(emuStatus.allowed).toBe(true);
    expect(emuStatus.dbKind).toBe("firestore-emulator");
  });

  it("seeds all 5 modules idempotently with valid schemas/statuses and performs scoped cleanup leaving unrelated records intact", async () => {
    // Pre-create unrelated real/custom records in the test DB that MUST survive seeding & cleanup
    const unrelatedProfile = await profileService.createProfile(seekerUser, {
      name: "Unrelated Custom Profile",
      details: [{ label: "City", value: "Jaipur", section: "candidate" }],
    });
    const unrelatedSeeker = await seekerService.createSeeker(adminUser, {
      profileType: "BRIDE",
      firstName: "Unrelated",
      surname: "Person",
      dateOfBirth: "1992-03-15",
      timeOfBirth: "09:30",
      seekerEmail: "unrelated@example.test",
    });

    // First seed across every module
    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const firstRun = await testSeedService.seedModuleAsAdmin(moduleId, adminUser);
      expect(firstRun.created.length).toBeGreaterThan(0);
      expect(firstRun.alreadyPresent).toHaveLength(0);
    }

    // Verify all valid statuses & relationships exist
    const allProfiles = await profileStore.listProfiles({ limit: 50 });
    expect(allProfiles.profiles.some((p) => p.status === "VERIFIED")).toBe(true);
    expect(allProfiles.profiles.some((p) => p.status === "PENDING")).toBe(true);
    expect(allProfiles.profiles.some((p) => p.status === "IGNORED")).toBe(true);

    // Public feed contains verified profiles and strips sensitive contact fields
    const publicFeed = await profileStore.listPublicProfiles({ limit: 50 });
    expect(publicFeed.profiles.length).toBeGreaterThanOrEqual(4);
    const ananyaPublic = publicFeed.profiles.find((p) => p.name === "Ananya Deshmukh");
    expect(ananyaPublic).toBeDefined();
    expect(ananyaPublic!.details.some((d) => d.label === "Phone" || d.label === "Email")).toBe(
      false
    );

    // Seekers cover Bride/Groom + PENDING/VERIFIED/IGNORED + name index
    const allSeekers = await seekerStore.listSeekers();
    expect(allSeekers.some((s) => s.profileType === "BRIDE")).toBe(true);
    expect(allSeekers.some((s) => s.profileType === "GROOM")).toBe(true);
    expect(allSeekers.some((s) => s.status === "VERIFIED")).toBe(true);
    expect(allSeekers.some((s) => s.status === "PENDING")).toBe(true);
    expect(allSeekers.some((s) => s.status === "IGNORED")).toBe(true);

    // Document submissions cover PENDING_REVIEW, APPROVED, REJECTED, DRAFT + stored PDF stub
    const allDocSubs = await submissionStore.listAllSubmissions();
    expect(allDocSubs.map((s) => s.status).sort()).toEqual([
      "APPROVED",
      "DRAFT",
      "PENDING_REVIEW",
      "REJECTED",
    ]);

    // Seeker submissions cover PENDING_REVIEW, APPROVED, REJECTED, DRAFT + Bride/Groom
    const allSeekerSubs = await seekerSubmissionStore.listAllSubmissions();
    expect(allSeekerSubs.some((s) => s.profileStatus === "PENDING_REVIEW")).toBe(true);
    expect(allSeekerSubs.some((s) => s.profileStatus === "APPROVED")).toBe(true);
    expect(allSeekerSubs.some((s) => s.profileStatus === "REJECTED")).toBe(true);
    expect(allSeekerSubs.some((s) => s.profileStatus === "DRAFT")).toBe(true);

    // Settings seeded cleanly
    const seededConfig = await configStore.getConfig();
    expect(seededConfig?.displayName).toBe("VastAlliance");
    expect(seededConfig?.adminContactPhone).toBe("+91 90000 12345");
    expect(seededConfig?.brideSelectionImageUrl).toContain("/api/config/image?slot=bride");
    expect(seededConfig?.groomSelectionImageUrl).toContain("/api/config/image?slot=groom");

    // Second seed run MUST be repeatable (0 created, all alreadyPresent, no duplicates)
    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const secondRun = await testSeedService.seedModuleAsAdmin(moduleId, adminUser);
      expect(secondRun.created).toHaveLength(0);
      expect(secondRun.alreadyPresent.length).toBeGreaterThan(0);
    }
    expect((await profileStore.listProfiles({ limit: 50 })).total).toBe(allProfiles.total);
    expect(await seekerStore.listSeekers()).toHaveLength(allSeekers.length);

    // Scoped cleanup removes ONLY fixtures and preserves unrelated user records
    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const cleanupRun = await testSeedService.cleanupModuleAsAdmin(moduleId, adminUser);
      expect(cleanupRun.removed.length).toBeGreaterThan(0);
    }

    const remainingProfiles = await profileStore.listProfiles({ limit: 50 });
    expect(remainingProfiles.profiles.map((p) => p.profileId)).toEqual([
      unrelatedProfile.profileId,
    ]);
    const remainingSeekers = await seekerStore.listSeekers();
    expect(remainingSeekers.map((s) => s.seekerUniqueId)).toEqual([
      unrelatedSeeker.seekerUniqueId,
    ]);
    expect(await submissionStore.listAllSubmissions()).toHaveLength(0);
    expect(await seekerSubmissionStore.listAllSubmissions()).toHaveLength(0);
    expect(await notificationStore.listNotifications()).toHaveLength(0);
  });

  it("initializes, seeds idempotently, persists across reloads, and cleans up via the isolated local test DB CLI", async () => {
    const tempDbFile = path.join(tempStorageDir, "isolated-test-db.json");
    process.env.VASTALLY_DB_MODE = "local-test-db";
    process.env.VASTALLY_TEST_DB_PATH = tempDbFile;
    resetAllStoresForTesting();

    // Add an unrelated manual record directly to the isolated local DB before CLI seed
    const manualProfile = await profileService.createProfile(seekerUser, {
      name: "Manual Local DB Profile",
    });

    // Run CLI setup twice
    expect(await runCli(["setup"])).toBe(0);
    expect(await runCli(["setup"])).toBe(0);

    // Reset in-process store singletons to prove persistence on disk across restarts
    resetAllStoresForTesting();
    const persistedProfiles = await getProfileStore().listProfiles({ limit: 50 });
    expect(persistedProfiles.total).toBe(8); // 1 manual + 5 profiles + 2 approved submission profiles
    expect(persistedProfiles.profiles.some((p) => p.profileId === manualProfile.profileId)).toBe(
      true
    );
    expect(await getSeekerStore().listSeekers()).toHaveLength(4);
    expect(await getSubmissionStore().listAllSubmissions()).toHaveLength(4);
    expect(await getSeekerSubmissionStore().listAllSubmissions()).toHaveLength(5);
    expect((await getConfigStore().getConfig())?.adminContactPhone).toBe("+91 90000 12345");
    expect(await getNotificationStore().listNotifications()).toHaveLength(3);

    // Run CLI cleanup and verify manual record remains untouched
    expect(await runCli(["cleanup"])).toBe(0);
    resetAllStoresForTesting();
    const afterCleanup = await getProfileStore().listProfiles({ limit: 50 });
    expect(afterCleanup.profiles.map((p) => p.profileId)).toEqual([manualProfile.profileId]);
  });

  it("executes scripts/test-db.mjs CLI wrapper against an isolated test DB and fails closed on production env", async () => {
    const { execFileSync } = await import("child_process");
    const cliDbFile = path.join(tempStorageDir, "cli-subprocess-test-db.json");
    const scriptPath = path.resolve(process.cwd(), "scripts/test-db.mjs");

    const firstOut = execFileSync(process.execPath, [scriptPath, "setup"], {
      env: {
        ...process.env,
        NODE_ENV: "test",
        VASTALLY_DB_MODE: "local-test-db",
        VASTALLY_TEST_DB_PATH: cliDbFile,
      },
      encoding: "utf-8",
    });
    expect(firstOut).toContain("Initialized isolated test DB");
    expect(firstOut).toContain("created=5");

    const secondOut = execFileSync(process.execPath, [scriptPath, "setup"], {
      env: {
        ...process.env,
        NODE_ENV: "test",
        VASTALLY_DB_MODE: "local-test-db",
        VASTALLY_TEST_DB_PATH: cliDbFile,
      },
      encoding: "utf-8",
    });
    expect(secondOut).toContain("created=0, alreadyPresent=5");

    // Verify production safety guard blocks the real CLI subprocess
    let failedInProd = false;
    try {
      execFileSync(process.execPath, [scriptPath, "setup"], {
        env: {
          ...process.env,
          NODE_ENV: "production",
          VASTALLY_TEST_DB_PATH: cliDbFile,
        },
        encoding: "utf-8",
        stdio: "pipe",
      });
    } catch {
      failedInProd = true;
    }
    expect(failedInProd).toBe(true);
  });
});
