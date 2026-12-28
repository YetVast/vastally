import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { execFile } from "child_process";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { promisify } from "util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as testDataRoute from "@/app/api/units/[unitSlug]/admin/test-data/route";
import UnitAdminTestDataPage from "@/app/unitadmin/test/page";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { issueCsrfToken } from "@/lib/auth/csrf";
import { getUnitDataPlane, resetAllStoresForTesting } from "@/lib/db";
import { LocalPrivateDocumentStorage, setDocumentStorageForTesting } from "@/lib/storage";
import {
  assertSafeTestDataEnvironment,
  inspectTestDataEnvironment,
  TestDataEnvironmentError,
} from "@/lib/test-data/environment";
import { TEST_DATA_MODULE_ORDER } from "@/lib/test-data/modules";
import { run } from "@/scripts/test-db-cli";
import { testSeedService } from "@/services/test-seed.service";
import { callRoute, signIn, signOut } from "./helpers/app";
import { LEGACY_UNIT, makeCandidate, makeDirectoryProfile, makeUser } from "./helpers/fixtures";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => "/unitadmin",
  useSearchParams: () => new URLSearchParams(),
}));

const execFileAsync = promisify(execFile);
const ORIGIN = "http://localhost:3000";
const unit = LEGACY_UNIT;

/** Every setting that decides which database is in use. */
const ENVIRONMENT = [
  "VERCEL_ENV",
  "APP_ENV",
  "VASTALLY_ENV",
  "VMV_FIREBASE_PROJECT_ID",
  "VMV_FIREBASE_CLIENT_EMAIL",
  "VMV_FIREBASE_PRIVATE_KEY",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_CLIENT_EMAIL",
  "FIREBASE_PRIVATE_KEY",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "FIRESTORE_EMULATOR_HOST",
  "VASTALLY_ALLOW_FIRESTORE_TEST_DB",
  "VASTALLY_TEST_DB_PATH",
  "VASTALLY_DB_MODE",
];

describe("Sample data for trying out the app", () => {
  const admin = makeUser("yvnowyv", { role: "ADMIN" });
  const otherAdmin = makeUser("yv_admin_2");
  const member = makeUser("seeker_1");
  let folder: string;

  const stores = () => getUnitDataPlane(unit);
  const profileIds = async () =>
    (await stores().profiles.listProfiles({ includeTest: true })).map((item) => item.profileId);
  const change = (body: object, headers?: Record<string, string>) =>
    callRoute(
      testDataRoute.POST,
      "/api/units/vastalliance/admin/test-data",
      { unitSlug: unit.slug },
      { body, headers }
    );
  const openPage = async (query: { module?: string } = {}) =>
    renderToStaticMarkup(await UnitAdminTestDataPage({ searchParams: Promise.resolve(query) }));

  beforeEach(async () => {
    for (const name of ENVIRONMENT) vi.stubEnv(name, "");
    vi.stubEnv("NEXT_PUBLIC_APP_ORIGIN", ORIGIN);
    vi.stubEnv("SESSION_SECRET", "test-session-secret-for-csrf-and-auth-2026");
    vi.stubEnv("YETVAST_VMV_ADMIN_USER_ID", admin.yvUserId);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    resetAllStoresForTesting();
    folder = await fs.mkdtemp(path.join(os.tmpdir(), "vastally-testdata-"));
    setDocumentStorageForTesting(new LocalPrivateDocumentStorage(folder));
  });

  afterEach(async () => {
    signOut();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    resetAllStoresForTesting();
    setDocumentStorageForTesting(null);
    await fs.rm(folder, { recursive: true, force: true });
  });

  it("is linked from the dashboard only where it may be used", () => {
    const dashboard = (testDataEnabled: boolean) =>
      renderToStaticMarkup(
        React.createElement(AdminDashboard, {
          testDataEnabled,
          unitId: unit.unitId,
          unitSlug: unit.slug,
          unitDisplayName: unit.displayName,
        })
      );
    expect(dashboard(true)).toContain(
      'href="/unitadmin/test?unit=vastalliance&amp;module=profiles"'
    );
    expect(dashboard(false)).not.toContain("/unitadmin/test");
  });

  it("is for administrators, and looking at it changes nothing", async () => {
    const seed = { module: "profiles", action: "seed" };
    await expect(openPage()).rejects.toThrow(/NEXT_REDIRECT/);
    expect((await change(seed)).status).toBe(401);

    await signIn(member, unit);
    expect(await openPage()).toContain("Unauthorized Access");
    expect((await change(seed)).status).toBe(403);

    await signIn(admin);
    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const html = await openPage({ module: moduleId });
      expect(html).toContain("Add test data");
      expect(html).toContain("Module Test Data Workflow");
    }
    expect(await profileIds()).toEqual([]);
    expect(await stores().seekers.listSeekers()).toEqual([]);
    expect(await stores().config.getConfig()).toBeNull();
  });

  it("refuses requests that did not come from the app itself", async () => {
    await signIn(admin);
    const seed = { module: "profiles", action: "seed" };
    const refused: Array<Record<string, string>> = [
      { "x-csrf-token": "" },
      { "x-csrf-token": issueCsrfToken(otherAdmin) },
      { Origin: "https://evil.example" },
      { Origin: ORIGIN, "Sec-Fetch-Site": "cross-site" },
    ];
    for (const headers of refused) expect((await change(seed, headers)).status).toBe(403);
    expect(await profileIds()).toEqual([]);

    const accepted = await change(seed, { Origin: ORIGIN });
    expect(accepted.status).toBe(200);
    expect(accepted.body.result.created).toHaveLength(5);
    expect(await profileIds()).toHaveLength(5);
  });

  it("does not exist in production, nor with a database that looks real", async () => {
    await signIn(admin);
    const seed = { module: "profiles", action: "seed" };

    vi.stubEnv("VERCEL_ENV", "production");
    await expect(openPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await change(seed)).status).toBe(404);
    await expect(testSeedService.seedModuleAsAdmin("profiles", admin, unit)).rejects.toThrow(
      TestDataEnvironmentError
    );
    expect(await run(["setup"])).toBe(1);

    vi.stubEnv("VERCEL_ENV", "");
    for (const prefix of ["VMV_FIREBASE", "FIREBASE"]) {
      vi.stubEnv(`${prefix}_PROJECT_ID`, "vastalliance-prod");
      expect(() => assertSafeTestDataEnvironment()).toThrow(TestDataEnvironmentError);
      const html = await openPage();
      expect(html).toContain("Test Data Workflow Disabled (Safety Guard)");
      expect(html).not.toContain("Add test data");
      expect((await change(seed)).status).toBe(403);
      expect(await run(["setup"])).toBe(1);
      vi.stubEnv(`${prefix}_PROJECT_ID`, "");
    }

    vi.stubEnv("VMV_FIREBASE_PROJECT_ID", "demo-vastalliance-test");
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080");
    expect(inspectTestDataEnvironment()).toMatchObject({
      allowed: true,
      dbKind: "firestore-emulator",
    });
  });

  it("adds every sample once, and removes only the samples again", async () => {
    const ownProfile = makeDirectoryProfile("REAL_PROFILE", member);
    const ownCandidate = makeCandidate(admin, unit, { firstName: "Unrelated" });
    await stores().profiles.saveProfile(ownProfile);
    await stores().seekers.createSeeker(ownCandidate);

    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const first = await testSeedService.seedModuleAsAdmin(moduleId, admin, unit);
      expect(first.created.length).toBeGreaterThan(0);
      expect(first.alreadyPresent).toHaveLength(0);
    }

    const everyStatus = ["IGNORED", "NOT_VERIFIED", "VERIFIED"];
    const profiles = await stores().profiles.listProfiles({ includeTest: true });
    const seekers = await stores().seekers.listSeekers();
    expect([...new Set(profiles.map((item) => item.status))].sort()).toEqual(everyStatus);
    expect([...new Set(seekers.map((item) => item.status))].sort()).toEqual(everyStatus);
    expect([...new Set(seekers.map((item) => item.profileType))].sort()).toEqual(["BRIDE", "GROOM"]);

    const feed = await stores().profiles.listPublicProfiles({ limit: 50 });
    const ananya = feed.profiles.find((item) => item.name === "Ananya Deshmukh");
    expect(ananya).toBeDefined();
    expect(ananya!.details.some(({ label }) => label === "Phone" || label === "Email")).toBe(false);

    const config = await stores().config.getConfig();
    expect(config).toMatchObject({
      displayName: "VastAlliance",
      adminContactPhone: "+91 90000 12345",
    });
    for (const slot of ["bride", "groom"] as const) {
      expect(config![`${slot}SelectionImageUrl`]).toContain(
        `/api/units/vastalliance/config/image?slot=${slot}`
      );
    }

    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const second = await testSeedService.seedModuleAsAdmin(moduleId, admin, unit);
      expect(second.created).toHaveLength(0);
      expect(second.alreadyPresent.length).toBeGreaterThan(0);
    }
    expect(await profileIds()).toHaveLength(profiles.length);
    expect(await stores().seekers.listSeekers()).toHaveLength(seekers.length);

    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      const cleanup = await testSeedService.cleanupModuleAsAdmin(moduleId, admin, unit);
      expect(cleanup.removed.length).toBeGreaterThan(0);
    }
    expect(await profileIds()).toEqual([ownProfile.profileId]);
    const left = await stores().seekers.listSeekers();
    expect(left.map((item) => item.seekerUniqueId)).toEqual([ownCandidate.seekerUniqueId]);
  });

  it("keeps samples in a local file between runs of the command", async () => {
    vi.stubEnv("VASTALLY_DB_MODE", "local-test-db");
    vi.stubEnv("VASTALLY_TEST_DB_PATH", path.join(folder, "test-db", "data.json"));
    resetAllStoresForTesting();
    await stores().profiles.saveProfile(makeDirectoryProfile("MANUAL", member));

    expect(await run(["setup"])).toBe(0);
    expect(await run(["setup"])).toBe(0);
    resetAllStoresForTesting();
    expect(await profileIds()).toHaveLength(6);
    expect(await stores().seekers.listSeekers()).toHaveLength(4);
    expect((await stores().config.getConfig())?.adminContactPhone).toBe("+91 90000 12345");

    expect(await run(["cleanup"])).toBe(0);
    resetAllStoresForTesting();
    expect(await profileIds()).toEqual(["MANUAL"]);
  });

  it("works from the command line, except in production", async () => {
    const setup = (NODE_ENV: string, file: string) =>
      execFileAsync(process.execPath, [path.resolve("scripts/test-db.mjs"), "setup"], {
        env: {
          ...process.env,
          NODE_ENV: NODE_ENV as "test",
          VASTALLY_DB_MODE: "local-test-db",
          VASTALLY_TEST_DB_PATH: path.join(folder, "test-db", file),
        },
      });
    const [first] = await Promise.all([
      setup("test", "cli.json"),
      expect(setup("production", "never.json")).rejects.toThrow(),
    ]);
    expect(first.stdout).toContain("Initialized isolated test DB");
    expect(first.stdout).toContain("created=5");
    expect((await setup("test", "cli.json")).stdout).toContain("created=0, alreadyPresent=5");
    await expect(fs.access(path.join(folder, "test-db", "never.json"))).rejects.toThrow();
  }, 60_000);
});
