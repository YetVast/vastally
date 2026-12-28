import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import * as contentRoute from "@/app/api/units/[unitSlug]/github-content/route";
import * as fileRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/[fileId]/route";
import * as filesRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/route";
import { getUnitDataPlane, getVmvControlPlaneStore, resetAllStoresForTesting } from "@/lib/db";
import {
  deleteStorageFile,
  readStorageFile,
  uploadConfigImageToGitHub,
  uploadStorageFile,
} from "@/lib/github/github-storage";
import {
  checkGitHubConnectionStatus,
  DATA_REPO_NAME,
  provisionVmvRepository,
} from "@/lib/github/github-storage-auth";
import { callRoute, signIn } from "./helpers/app";
import { makeCandidate, makeUnit, makeUser } from "./helpers/fixtures";
import {
  createMockYetVastCentralStorage,
  type MockCentralStorageOptions,
} from "./helpers/mock-yetvast-central-storage";

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);

describe("Private file storage", () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = process.env;
  const unit = makeUnit("alpha");
  const owner = makeUser("owner");
  const stranger = makeUser("stranger");
  const unitAdmin = makeUser("unit_admin");

  function mockStorage(options: MockCentralStorageOptions = {}) {
    const mock = createMockYetVastCentralStorage({
      expectedClientSecret: "storage-secret",
      assignedOwner: "storage-owner",
      ...options,
    });
    globalThis.fetch = mock.fetchImpl;
    return mock;
  }

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: "storage-secret",
    };
    resetAllStoresForTesting();
    clearApplicationDiscoveryCache();
  });

  afterEach(() => {
    process.env = originalEnv;
    globalThis.fetch = originalFetch;
  });

  it("reports a ready storage without asking for anybody's GitHub account", async () => {
    const mock = mockStorage();
    expect(await checkGitHubConnectionStatus("http://localhost:3000")).toEqual({
      connected: true,
      connectionStatus: "READY",
      centralStatusLabel: "Central Storage: Connected",
      repoName: DATA_REPO_NAME,
    });
    const endpoints = mock.calls.map((call) => call.endpoint);
    expect(endpoints).toContain("/api/services/github/status");
    expect(endpoints).not.toContain("/api/services/github/token");
    expect(endpoints).not.toContain("/api/services/github/connect-intent");
  });

  it("creates a missing repository, and refuses to use a public one", async () => {
    const mock = mockStorage({ repoExists: false });
    expect(await checkGitHubConnectionStatus()).toMatchObject({
      connected: false,
      connectionStatus: "REPO_MISSING",
      centralStatusLabel: "Central Storage: Configuration Required",
    });

    expect(await provisionVmvRepository()).toEqual({ alreadyExists: false });
    expect((await checkGitHubConnectionStatus()).connectionStatus).toBe("READY");

    mock.setState({ repoPrivate: false });
    await expect(provisionVmvRepository()).rejects.toThrow(/not private/i);
    expect(await checkGitHubConnectionStatus()).toMatchObject({
      connected: false,
      connectionStatus: "REPO_PUBLIC",
    });

    mock.setState({ repoPrivate: true, centralPatAvailable: false });
    expect(await checkGitHubConnectionStatus()).toMatchObject({
      connected: false,
      errorCode: "CENTRAL_PAT_UNAVAILABLE",
    });
  });

  it("saves, reads, replaces and deletes a file, and refuses paths outside the data folder", async () => {
    mockStorage();
    const path = "appData/units/u1/seekers/s1/biodata/profile.txt";
    await uploadStorageFile(path, Buffer.from("first"), "add");
    expect((await readStorageFile(path))?.buffer.toString()).toBe("first");
    await uploadStorageFile(path, Buffer.from("second"), "replace");
    expect((await readStorageFile(path))?.buffer.toString()).toBe("second");
    expect(await deleteStorageFile(path, "delete")).toBe(true);
    expect(await readStorageFile(path)).toBeNull();

    for (const bad of ["../secret", "appData/../x", "appData//x", "appData\\x", ""]) {
      await expect(uploadStorageFile(bad, Buffer.from("x"), "bad")).rejects.toThrow();
      await expect(readStorageFile(bad)).rejects.toThrow();
    }
    await expect(uploadConfigImageToGitHub("../escape.png" as "bride", { base64Content: "AAAA", mimeType: "image/png" }, unit)).rejects.toThrow();
  });

  describe("a candidate's files", () => {
    const candidate = makeCandidate(owner, unit);
    const seekerUniqueId = candidate.seekerUniqueId;
    const params = { unitSlug: "alpha", seekerUniqueId };
    const filesPath = `/api/units/alpha/seekers/${seekerUniqueId}/files`;

    const pdfForm = () => {
      const form = new FormData();
      form.append("files[]", new File([PDF], "Asha Rao biodata.pdf", { type: "application/pdf" }));
      return form;
    };
    const readContent = (path: string) =>
      callRoute(
        contentRoute.GET,
        `/api/units/alpha/github-content?path=${encodeURIComponent(path)}`,
        { unitSlug: "alpha" }
      );

    beforeEach(async () => {
      await getVmvControlPlaneStore().createUnitAtomic({
        ...unit,
        unitAdmins: [
          {
            displayName: "Unit Admin",
            updatedAt: unit.createdAt,
            yvUserId: unitAdmin.yvUserId,
            email: unitAdmin.email!,
            status: "ACTIVE",
            assignedAt: unit.createdAt,
            assignedByYvUserId: "vmv_admin",
          },
        ],
        activeUnitAdminUserIds: [unitAdmin.yvUserId],
      });
      await getUnitDataPlane(unit).seekers.createSeeker(candidate);
    });

    it("can be added, read and deleted by their owner but not by another member", async () => {
      const mock = mockStorage();
      await signIn(owner, unit);
      const added = await callRoute(filesRoute.POST, filesPath, params, { body: pdfForm() });
      expect(added.status).toBe(201);
      const [file] = added.body.uploaded;
      // Neither the storage account nor the candidate's name shows up in the answer or the path.
      expect(JSON.stringify(added.body)).not.toMatch(/storage-owner|github\.com/);
      const [storedPath] = [...mock.repoFiles.keys()].filter((path) => path.endsWith(".pdf"));
      expect(storedPath).toMatch(/^appData\/units\/unit_alpha\/seekers\//);
      expect(storedPath).not.toMatch(/asha|rao/i);

      const filePath = `${filesPath}/${file.fileId}`;
      const fileParams = { ...params, fileId: file.fileId };
      const own = await callRoute(fileRoute.GET, filePath, fileParams);
      expect(own.status).toBe(200);
      expect(new Uint8Array(await own.response.arrayBuffer())).toEqual(PDF);

      await signIn(stranger, unit);
      expect((await callRoute(filesRoute.GET, filesPath, params)).status).toBe(403);
      expect((await callRoute(fileRoute.GET, filePath, fileParams)).status).toBe(403);
      expect(
        (await callRoute(fileRoute.DELETE, filePath, fileParams, { method: "DELETE" })).status
      ).toBe(403);
      expect((await readContent(storedPath!)).status).toBe(403);
      expect((await readContent("appData/units/other/seekers/x/a.pdf")).status).toBe(403);
      expect((await readContent("appData/units/unit_alpha/../x")).status).toBe(400);

      await signIn(owner, unit);
      const removed = await callRoute(fileRoute.DELETE, filePath, fileParams, {
        method: "DELETE",
      });
      expect(removed.body).toMatchObject({ deleted: true, files: [], uploadCount: 0 });
      expect(mock.repoFiles.has(storedPath!)).toBe(false);
    });

    it("can be added by the bureau for an imported candidate who has no owner", async () => {
      mockStorage();
      const imported = makeCandidate(makeUser("importer", { role: "UNIT_ADMIN" }), unit, {
        firstName: "Imported",
      });
      expect(imported.ownerUserId).toBeNull();
      await getUnitDataPlane(unit).seekers.createSeeker(imported);

      await signIn(unitAdmin);
      const id = imported.seekerUniqueId;
      const added = await callRoute(
        filesRoute.POST,
        `/api/units/alpha/seekers/${id}/files`,
        { unitSlug: "alpha", seekerUniqueId: id },
        { body: pdfForm() }
      );
      expect(added.status).toBe(201);
      expect(added.body.files).toHaveLength(1);
    });

    it("fail with a plain message when the storage is taken away", async () => {
      const mock = mockStorage();
      await signIn(owner, unit);
      mock.setState({ assignedRepo: "" });
      expect(await checkGitHubConnectionStatus()).toMatchObject({
        connected: false,
        errorCode: "REPOSITORY_NOT_ASSIGNED",
      });
      const failed = await callRoute(filesRoute.POST, filesPath, params, { body: pdfForm() });
      expect(failed.status).toBeGreaterThanOrEqual(400);
      expect(failed.body.error).toMatch(/storage is temporarily unavailable/i);

      // Nothing stays reserved for the failed attempt.
      const saved = await getUnitDataPlane(unit).seekers.getSeekerById(seekerUniqueId);
      expect(saved?.uploadedFiles ?? []).toHaveLength(0);
      mock.setState({ assignedRepo: DATA_REPO_NAME });
      const retried = await callRoute(filesRoute.POST, filesPath, params, { body: pdfForm() });
      expect(retried.status).toBe(201);
    });
  });
});
