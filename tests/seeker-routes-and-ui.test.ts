import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import * as createRepositoryRoute from "@/app/api/github/repository/create/route";
import * as contentRoute from "@/app/api/units/[unitSlug]/github-content/route";
import * as filesRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/route";
import UnitHomePage from "@/app/[unitSlug]/page";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { getUnitDataPlane, resetAllStoresForTesting } from "@/lib/db";
import { callRoute, signIn, signOut } from "./helpers/app";
import { LEGACY_UNIT, makeCandidate, makeUser } from "./helpers/fixtures";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const params = { unitSlug: "vastalliance" };

describe("Uploads, stored files and screens of the original bureau", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env;
  const seeker = makeUser("seeker_1");
  const vmvAdmin = makeUser("vmv_admin");
  let storage: ReturnType<typeof createMockYetVastCentralStorage>;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: "storage-secret",
      YETVAST_VMV_ADMIN_USER_ID: vmvAdmin.yvUserId,
    };
    resetAllStoresForTesting();
    clearApplicationDiscoveryCache();
    storage = createMockYetVastCentralStorage({
      expectedClientSecret: "storage-secret",
      assignedOwner: "hidden-owner",
    });
    globalThis.fetch = storage.fetchImpl;
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
    signOut();
  });

  it("checks number, type, content and size of uploaded files", async () => {
    const candidate = makeCandidate(seeker, LEGACY_UNIT);
    const seekerUniqueId = candidate.seekerUniqueId;
    await getUnitDataPlane(LEGACY_UNIT).seekers.createSeeker(candidate);
    await signIn(seeker, LEGACY_UNIT);

    const upload = (...files: File[]) => {
      const body = new FormData();
      files.forEach((file) => body.append("files[]", file));
      return callRoute(
        filesRoute.POST,
        `/api/units/vastalliance/seekers/${seekerUniqueId}/files`,
        { ...params, seekerUniqueId },
        { body }
      );
    };
    const pdf = (name: string, extra = 0) =>
      new File([PDF, new Uint8Array([extra])], name, { type: "application/pdf" });

    const huge = new Uint8Array(15 * 1024 * 1024 + 10);
    huge.set(PDF);
    const refused: Array<[File[], RegExp]> = [
      [[], /file/i],
      [Array.from({ length: 8 }, (_, i) => pdf(`doc${i}.pdf`, i)), /maximum.*7/i],
      [[new File(["alert(1)"], "script.js", { type: "text/javascript" })], /unsupported/i],
      [[new File(["NOT_A_PDF"], "fake.pdf", { type: "application/pdf" })], /damaged, or is not really/],
      [[new File([huge], "huge.pdf", { type: "application/pdf" })], /15 ?MB/i],
    ];
    for (const [files, message] of refused) {
      const { status, body } = await upload(...files);
      expect(status).toBeGreaterThanOrEqual(400);
      expect(status).toBeLessThan(500);
      expect(body.error).toMatch(message);
    }
    expect(storage.repoFiles.size).toBe(0);

    const accepted = await upload(
      pdf("biodata.pdf"),
      new File([PNG], "portrait.png", { type: "image/png" })
    );
    expect(accepted.status).toBe(201);
    expect(accepted.body.uploadCount).toBe(2);
    const saved = await getUnitDataPlane(LEGACY_UNIT).seekers.getSeekerById(seekerUniqueId);
    expect(saved!.uploadedFiles!.map((file) => file.storedFileName)).toEqual([
      `${seekerUniqueId}_file1.pdf`,
      `${seekerUniqueId}_photo2.png`,
    ]);
  });

  it("shows selection pictures to members, and other people's documents only to the bureau", async () => {
    const store = (path: string, bytes: Uint8Array) =>
      storage.repoFiles.set(path, {
        sha: "sha",
        contentBase64: Buffer.from(bytes).toString("base64"),
      });
    store("appData/config/bride-selection-image.png", PNG);
    store("appData/seekers/SKR_123/biodata/SKR_123_file1.pdf", PDF);
    const read = (path: string) =>
      callRoute(
        contentRoute.GET,
        `/api/units/vastalliance/github-content?path=${encodeURIComponent(path)}`,
        params
      );
    const picture = "appData/config/bride-selection-image.png";
    const document = "appData/seekers/SKR_123/biodata/SKR_123_file1.pdf";

    expect((await read(picture)).status).toBe(401);
    await signIn(seeker, LEGACY_UNIT);
    expect((await read(picture)).status).toBe(200);
    expect((await read(document)).status).toBe(403);

    await signIn(vmvAdmin);
    expect((await read("appData/../secrets.txt")).status).toBe(400);
    const opened = await read(document);
    expect(opened.status).toBe(200);
    expect(opened.response.headers.get("Content-Type")).toBe("application/pdf");
    expect(opened.response.headers.get("Cache-Control")).toContain("no-store");
  });

  it("lets only the VMVAdmin create the storage repository", async () => {
    const create = () =>
      callRoute(createRepositoryRoute.POST, "/api/github/repository/create", {}, { method: "POST" });
    expect((await create()).status).toBe(401);
    await signIn(seeker, LEGACY_UNIT);
    expect((await create()).status).toBe(403);
    await signIn(vmvAdmin);
    const created = await create();
    expect(created.status).toBe(200);
    expect(JSON.stringify(created.body)).not.toMatch(/hidden-owner|github\.com|gh[op]_/);
  });

  it("opens the original bureau at its own address like any other bureau", async () => {
    await signIn(seeker, LEGACY_UNIT);
    const html = renderToStaticMarkup(
      await UnitHomePage({ params: Promise.resolve(params), searchParams: Promise.resolve({}) })
    );
    expect(html).toContain("Add Profile");
    expect(html).toContain('href="/vastalliance/matches?tab=open"');
    expect(html).toContain('href="/vastalliance/settings"');
  });

  it("renders the bureau editor and the bureau dashboard", () => {
    const editorHtml = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "edit",
        actorRole: "UNIT_ADMIN",
        submitApiUrl: "/api/unitadmin/units/vastalliance",
        backHref: "/unitadmin",
        initialUnit: { ...LEGACY_UNIT, unitAdminEmails: ["admin@example.com"] },
      })
    );
    expect(editorHtml).toContain('value="VastAlliance"');
    for (const label of ["Unit Name", "Unit Slug", "UnitAdmin Email Addresses", "Preview"]) {
      expect(editorHtml).toContain(label);
    }

    const dashboardHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        unitId: "vastalliance",
        unitSlug: "vastalliance",
        unitDisplayName: "VastAlliance",
        initialProfiles: [],
        initialStats: {
          totalProfiles: 0,
          pendingProfiles: 0,
          verifiedProfiles: 0,
          ignoredProfiles: 0,
        },
      })
    );
    expect(dashboardHtml).toContain('href="/vastalliance/settings"');
    expect(dashboardHtml).toContain("Unit Settings");
    expect(dashboardHtml).toContain('data-testid="unitadmin-unified-table"');
    expect(dashboardHtml).toContain("Total Profiles");
  });
});
