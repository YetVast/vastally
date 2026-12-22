import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import {
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { DEFAULT_LEGACY_UNIT_ID, DEFAULT_LEGACY_UNIT_SLUG } from "@/lib/vmv/slug";
import {
  checkGitHubConnectionStatus,
  DATA_REPO_NAME,
} from "@/lib/github/github-storage-auth";
import {
  createNestedStorageFolders,
  createStorageFolder,
  deleteStorageFile,
  deleteStorageFolderContents,
  listStorageFolderContents,
  readStorageFile,
  updateStorageFile,
  uploadConfigImageToGitHub,
  uploadSeekerDocumentsToGitHub,
  uploadStorageFile,
} from "@/lib/github/github-storage";
import { VastSessionUser } from "@/types/user";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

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

describe("VMV Central Yet Vast-Owned PAT Storage Integration", () => {
  const originalFetch = globalThis.fetch;
  let ghConnectionStore: InMemoryGitHubConnectionStore;
  let seekerStore: InMemorySeekerSubmissionStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;

  async function bindLegacySeeker(user: VastSessionUser) {
    mockSessionHolder.user = user;
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: DEFAULT_LEGACY_UNIT_ID,
      unitSlug: DEFAULT_LEGACY_UNIT_SLUG,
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

  const adminUser: VastSessionUser = {
    yvUserId: "yvnowyv",
    role: "VMV_ADMIN",
    displayName: "Admin",
    email: "admin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-21T08:00:00Z",
  };

  const seekerA: VastSessionUser = {
    yvUserId: "seeker_a",
    role: "MATCH_SEEKER",
    displayName: "Seeker A",
    email: "seekera@example.com",
    provider: "google",
    authenticatedAt: "2026-12-21T08:00:00Z",
  };

  const seekerB: VastSessionUser = {
    yvUserId: "seeker_b",
    role: "MATCH_SEEKER",
    displayName: "Seeker B",
    email: "seekerb@example.com",
    provider: "google",
    authenticatedAt: "2026-12-21T08:00:00Z",
  };

  beforeEach(() => {
    setProfileStoreForTesting(new InMemoryProfileStore());
    seekerStore = new InMemorySeekerSubmissionStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setSeekerSubmissionStoreForTesting(seekerStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    ghConnectionStore = new InMemoryGitHubConnectionStore();
    setGitHubConnectionStoreForTesting(ghConnectionStore);
    mockCookiesHolder.values = {};

    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    process.env.YETVAST_VMV_ADMIN_USER_ID = "yvnowyv";
    process.env.YETVAST_AUTH_ORIGIN = "https://auth.yetvast.com";
    process.env.NEXT_PUBLIC_APP_ORIGIN = "http://localhost:3000";
    process.env.YETVAST_AUTH_CLIENT_SECRET = "vmv-central-pat-secret-01";
    process.env.GITHUB_REPO_BRANCH = "main";
    clearApplicationDiscoveryCache();
    mockSessionHolder.user = null;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("blocks interactive OAuth connect and resolves status cleanly without any GitHub account or token endpoint call", async () => {
    const { GET: connectRoute } = await import("@/app/api/github/connect/route");
    const mockCentral = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-central-pat-secret-01",
      assignedOwner: "yetvasts",
    });
    globalThis.fetch = mockCentral.fetchImpl;
    mockSessionHolder.user = adminUser;

    const connectRes = await connectRoute(new NextRequest("http://localhost:3000/api/github/connect"));
    expect(connectRes.status).toBe(409);
    const connectJson = await connectRes.json();
    expect(connectJson.code).toBe("CENTRAL_PAT_MODE_ACTIVE");

    const status = await checkGitHubConnectionStatus("http://localhost:3000", undefined, adminUser.yvUserId);
    expect(status.connected).toBe(true);
    expect(status.storageMode).toBe("yetvast_owned");
    expect(status.centralStatusLabel).toBe("Central Storage: Connected");
    expect(status.connectionStatus).toBe("READY");
    expect(status.repoName).toBe(DATA_REPO_NAME);
    expect(status.repoPrivate).toBe(true);
    expect(status.githubLogin).toBeUndefined();
    expect(status.repoFullName).toBeUndefined();

    // Never calls /api/services/github/token or /api/services/github/connect-intent
    expect(mockCentral.calls.some((c) => c.endpoint === "/api/services/github/token")).toBe(false);
    expect(mockCentral.calls.some((c) => c.endpoint === "/api/services/github/connect-intent")).toBe(false);
    expect(
      mockCentral.calls.some(
        (c) => c.endpoint === "/api/services/github/status" && c.body.storage_mode === "yetvast_owned",
      ),
    ).toBe(true);
  });

  it("supports full server-side folder and file CRUD operations via Yet Vast Auth central PAT API", async () => {
    const mockCentral = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-central-pat-secret-01",
      assignedOwner: "dynamic-org-owner",
    });
    globalThis.fetch = mockCentral.fetchImpl;

    // 1. Create folder & nested folders
    await createStorageFolder("appData/units/u1");
    await createNestedStorageFolders("appData/units/u1/seekers/seeker_1/docs");

    // 2. Upload file
    await uploadStorageFile(
      "appData/units/u1/seekers/seeker_1/docs/profile.txt",
      Buffer.from("initial content", "utf-8"),
      "upload profile",
    );

    // 3. List folder contents
    const entries = await listStorageFolderContents("appData/units/u1/seekers/seeker_1/docs");
    expect(entries.some((e) => e.name === "profile.txt" && e.type === "file")).toBe(true);
    expect(entries.some((e) => e.name === ".gitkeep")).toBe(true);

    // 4. Read file
    const readInitial = await readStorageFile("appData/units/u1/seekers/seeker_1/docs/profile.txt");
    expect(readInitial?.buffer.toString("utf-8")).toBe("initial content");

    // 5. Update file
    await updateStorageFile(
      "appData/units/u1/seekers/seeker_1/docs/profile.txt",
      Buffer.from("updated content", "utf-8"),
      "update profile",
      { expectedSha: readInitial?.sha },
    );
    const readUpdated = await readStorageFile("appData/units/u1/seekers/seeker_1/docs/profile.txt");
    expect(readUpdated?.buffer.toString("utf-8")).toBe("updated content");

    // 6. Delete single file
    const deleted = await deleteStorageFile(
      "appData/units/u1/seekers/seeker_1/docs/profile.txt",
      "delete profile",
    );
    expect(deleted).toBe(true);
    expect(await readStorageFile("appData/units/u1/seekers/seeker_1/docs/profile.txt")).toBeNull();

    // 7. Delete permitted folder contents (and refuse root deletion)
    await expect(deleteStorageFolderContents("appData", "forbidden")).rejects.toThrow(/not permitted/i);
    await expect(deleteStorageFolderContents("appData/units", "forbidden")).rejects.toThrow(/not permitted/i);
    const folderDel = await deleteStorageFolderContents(
      "appData/units/u1/seekers/seeker_1",
      "cleanup seeker folder",
    );
    expect(folderDel.deletedPaths).toContain("appData/units/u1/seekers/seeker_1/docs/.gitkeep");
  });

  it("allows seeker to upload, read, and delete own document while blocking another seeker and revoking on assignment removal", async () => {
    const { POST: createSubPost } = await import("@/app/api/seeker/submissions/route");
    const { POST: uploadPost } = await import("@/app/api/seeker/upload/route");
    const { GET: subDetailGet, DELETE: subDelete } = await import(
      "@/app/api/seeker/submissions/[submissionId]/route"
    );
    const { GET: contentGet } = await import("@/app/api/github-content/route");

    const mockCentral = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-central-pat-secret-01",
      assignedOwner: "yetvasts",
    });
    globalThis.fetch = mockCentral.fetchImpl;

    // 1. Seeker A creates & uploads without any GitHub account or local OAuth grant
    await bindLegacySeeker(seekerA);
    const subRes = await createSubPost(
      new NextRequest("http://localhost:3000/api/seeker/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selection: "LOOKING_FOR_BRIDE", candidateName: "Kavita Joshi" }),
      }),
    );
    expect(subRes.status).toBe(201);
    const { submission } = await subRes.json();

    const uploadForm = new FormData();
    uploadForm.append("submissionId", submission.submissionId);
    uploadForm.append(
      "files[]",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "biodata.pdf", {
        type: "application/pdf",
      }),
    );
    const upRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: uploadForm,
      }),
    );
    expect(upRes.status).toBe(200);
    const upJson = await upRes.json();
    const docPath = upJson.submission.documentPaths[0].githubPath as string;
    expect(docPath).toMatch(new RegExp(`^appData/${submission.submissionId}/`));
    expect(JSON.stringify(upJson)).not.toContain("yetvasts");
    expect(JSON.stringify(upJson)).not.toContain("github.com");

    // 2. Seeker A CAN read their own uploaded document
    const ownRead = await contentGet(
      new NextRequest(`http://localhost:3000/api/github-content?path=${encodeURIComponent(docPath)}`),
    );
    expect(ownRead.status).toBe(200);

    // 3. Seeker B CANNOT read or delete Seeker A's document or submission
    await bindLegacySeeker(seekerB);
    const crossReadMeta = await subDetailGet(
      new NextRequest(`http://localhost:3000/api/seeker/submissions/${submission.submissionId}`),
      { params: Promise.resolve({ submissionId: submission.submissionId }) },
    );
    expect(crossReadMeta.status).toBe(403);

    const crossReadDoc = await contentGet(
      new NextRequest(`http://localhost:3000/api/github-content?path=${encodeURIComponent(docPath)}`),
    );
    expect(crossReadDoc.status).toBe(403);

    const crossDelete = await subDelete(
      new NextRequest(
        `http://localhost:3000/api/seeker/submissions/${submission.submissionId}?path=${encodeURIComponent(docPath)}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ submissionId: submission.submissionId }) },
    );
    expect(crossDelete.status).toBe(403);

    // 4. Reject arbitrary path write & traversal
    await expect(
      uploadSeekerDocumentsToGitHub("../config", [
        { name: "bad.pdf", mimeType: "application/pdf", size: 5, base64Content: "JVBERi0=" },
      ]),
    ).rejects.toThrow(/Invalid submissionId/i);
    await expect(uploadConfigImageToGitHub("../escape.png", "AAAA")).rejects.toThrow();

    // 5. Seeker A CAN delete their own uploaded document
    await bindLegacySeeker(seekerA);
    const ownDelete = await subDelete(
      new NextRequest(
        `http://localhost:3000/api/seeker/submissions/${submission.submissionId}?path=${encodeURIComponent(docPath)}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ submissionId: submission.submissionId }) },
    );
    expect(ownDelete.status).toBe(200);
    const delJson = await ownDelete.json();
    expect(delJson.deleted).toBe(true);
    expect(delJson.submission.documentCount).toBe(0);

    // 6. Revoking central storage assignment prevents further operations immediately
    mockCentral.setState({ assignedRepo: "" });
    const statusAfterRevoke = await checkGitHubConnectionStatus("http://localhost:3000");
    expect(statusAfterRevoke.connected).toBe(false);
    expect(statusAfterRevoke.centralStatusLabel).toBe("Central Storage: Configuration Required");
    expect(statusAfterRevoke.errorCode).toBe("REPOSITORY_NOT_ASSIGNED");
  });
});
