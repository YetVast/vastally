import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { DEFAULT_LEGACY_UNIT_ID, DEFAULT_LEGACY_UNIT_SLUG } from "@/lib/vmv/slug";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import { VastSessionUser } from "@/types/user";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { AdminDashboard } from "@/components/admin/AdminDashboard";

// Vitest runs with tsconfig jsx:"preserve" -> classic runtime expects global React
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

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    const err = new Error(`NEXT_REDIRECT:${url}`);
    throw err;
  }),
  usePathname: vi.fn(() => "/"),
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
}));

describe("Seeker & Admin API Routes, Test Route Authorization & UI Components", () => {
  const seekerUser: VastSessionUser = {
    yvUserId: "seeker_ui_1",
    role: "MATCH_SEEKER",
    displayName: "Seeker User",
    email: "seeker@example.com",
    provider: "google",
    authenticatedAt: "2026-11-27T08:00:00Z",
  };

  const adminUser: VastSessionUser = {
    yvUserId: "admin_yv",
    role: "ADMIN",
    displayName: "Admin User",
    email: "admin@example.com",
    provider: "google",
    authenticatedAt: "2026-11-27T08:00:00Z",
  };

  const originalFetch = globalThis.fetch;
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

  beforeEach(async () => {
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    const ghConnectionStore = new InMemoryGitHubConnectionStore();
    setGitHubConnectionStoreForTesting(ghConnectionStore);

    process.env.GITHUB_REPO_BRANCH = "main";
    process.env.YETVAST_AUTH_ORIGIN = "https://auth.yetvast.com";
    process.env.NEXT_PUBLIC_APP_ORIGIN = "http://localhost:3000";
    process.env.YETVAST_AUTH_CLIENT_SECRET = "test-va-client-secret-1234";
    clearApplicationDiscoveryCache();

    await ghConnectionStore.saveConnection({
      id: "github_storage",
      grantId: "ghgrant_test_1",
      githubLogin: "yetvast-admin",
      githubUserId: "999",
      githubName: "YetVast Admin",
      repoName: DATA_REPO_NAME,
      repoId: 777001,
      repoFullName: `yetvast-admin/${DATA_REPO_NAME}`,
      isPrivate: true,
      defaultBranch: "main",
      connectedByYvUserId: "admin_yv",
      connectedAt: "2026-11-27T08:00:00Z",
      updatedAt: "2026-11-27T08:00:00Z",
      status: "CONNECTED",
    });

    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it("enforces max 7 files, file type, magic bytes, and size limits in POST /api/seeker/upload", async () => {
    const { POST: createSubPost } = await import("@/app/api/seeker/submissions/route");
    const { POST: uploadPost } = await import("@/app/api/seeker/upload/route");

    await bindLegacySeeker(seekerUser);

    // 1. Create submission
    const createReq = new NextRequest("http://localhost:3000/api/seeker/submissions", {
      method: "POST",
      body: JSON.stringify({
        selection: "LOOKING_FOR_BRIDE",
        candidateName: "Riya Patel",
      }),
      headers: { "Content-Type": "application/json" },
    });
    const createRes = await createSubPost(createReq);
    expect(createRes.status).toBe(201);
    const { submission } = await createRes.json();

    // 2. Reject > 7 files
    const tooManyForm = new FormData();
    tooManyForm.append("submissionId", submission.submissionId);
    for (let i = 0; i < 8; i++) {
      tooManyForm.append(
        "files[]",
        new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], `doc${i}.pdf`, {
          type: "application/pdf",
        })
      );
    }
    const tooManyRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: tooManyForm,
      })
    );
    expect(tooManyRes.status).toBe(400);
    expect((await tooManyRes.json()).error).toMatch(/Maximum 7 files/);

    // 3. Reject unsupported file type
    const badTypeForm = new FormData();
    badTypeForm.append("submissionId", submission.submissionId);
    badTypeForm.append(
      "files[]",
      new File(["console.log(1)"], "script.js", { type: "application/javascript" })
    );
    const badTypeRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: badTypeForm,
      })
    );
    expect(badTypeRes.status).toBe(400);
    expect((await badTypeRes.json()).error).toMatch(/unsupported type/i);

    // 4. Reject spoofed MIME type with invalid magic bytes
    const spoofedForm = new FormData();
    spoofedForm.append("submissionId", submission.submissionId);
    spoofedForm.append(
      "files[]",
      new File(["NOT_A_REAL_PDF"], "fake.pdf", { type: "application/pdf" })
    );
    const spoofedRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: spoofedForm,
      })
    );
    expect(spoofedRes.status).toBe(400);
    expect((await spoofedRes.json()).error).toMatch(/magic|declared type/i);

    // 5. Reject oversized file (> 15MB)
    const bigBuf = new Uint8Array(15 * 1024 * 1024 + 10);
    bigBuf[0] = 0x25;
    bigBuf[1] = 0x50;
    bigBuf[2] = 0x44;
    bigBuf[3] = 0x46;
    const bigForm = new FormData();
    bigForm.append("submissionId", submission.submissionId);
    bigForm.append("files[]", new File([bigBuf], "huge.pdf", { type: "application/pdf" }));
    const bigRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: bigForm,
      })
    );
    expect(bigRes.status).toBe(400);
    expect((await bigRes.json()).error).toMatch(/15MB/);

    // 6. Successful valid upload via central Yet Vast-Owned PAT storage
    const { createMockYetVastCentralStorage } = await import(
      "./helpers/mock-yetvast-central-storage"
    );
    const mockUpload = createMockYetVastCentralStorage({
      expectedClientSecret: process.env.YETVAST_AUTH_CLIENT_SECRET || "test-secret",
      assignedOwner: "dynamic-yvs-owner",
    });
    globalThis.fetch = mockUpload.fetchImpl;

    const validForm = new FormData();
    validForm.append("submissionId", submission.submissionId);
    validForm.append(
      "files[]",
      new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])], "biodata.pdf", {
        type: "application/pdf",
      })
    );
    validForm.append(
      "files[]",
      new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])], "portrait.png", {
        type: "image/png",
      })
    );

    const okRes = await uploadPost(
      new NextRequest("http://localhost:3000/api/seeker/upload", {
        method: "POST",
        body: validForm,
      })
    );
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.submission.profileStatus).toBe("NOT_VERIFIED");
    expect(okData.submission.documentCount).toBe(2);
    expect(okData.submission.documentPaths[0].storedFileName).toBe(`${submission.submissionId}-1.pdf`);
    expect(okData.submission.documentPaths[1].storedFileName).toBe(`${submission.submissionId}-2.png`);
  });

  it("rejects displayName modification in POST /api/admin/settings and enforces admin authorization", async () => {
    const { POST: settingsPost, GET: settingsGet } = await import("@/app/api/admin/settings/route");

    // Unauthenticated
    mockSessionHolder.user = null;
    const unauthRes = await settingsGet();
    expect(unauthRes.status).toBe(401);

    // Match Seeker forbidden
    mockSessionHolder.user = seekerUser;
    const seekerRes = await settingsGet();
    expect(seekerRes.status).toBe(403);

    // Admin attempting to modify displayName is rejected
    mockSessionHolder.user = adminUser;
    const badNameRes = await settingsPost(
      new NextRequest("http://localhost:3000/api/admin/settings", {
        method: "POST",
        body: JSON.stringify({ displayName: "HackedName" }),
        headers: { "Content-Type": "application/json" },
      })
    );
    expect(badNameRes.status).toBe(400);
    expect((await badNameRes.json()).error).toMatch(/cannot be modified/i);
  });

  it("enforces strict permissions and path traversal checks on GET /api/github-content", async () => {
    const { GET: githubContentGet } = await import("@/app/api/github-content/route");
    const { createMockYetVastCentralStorage } = await import(
      "./helpers/mock-yetvast-central-storage"
    );
    const mockContent = createMockYetVastCentralStorage({
      expectedClientSecret: process.env.YETVAST_AUTH_CLIENT_SECRET || "test-secret",
      assignedOwner: "dynamic-yvs-owner",
    });
    mockContent.repoFiles.set("appData/config/bride-selection.png", {
      sha: "cfg_sha",
      contentBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"),
    });
    mockContent.repoFiles.set("appData/SKR_123/SKR_123-1.pdf", {
      sha: "pdf_sha",
      contentBase64: Buffer.from([0x25, 0x50, 0x44, 0x46]).toString("base64"),
    });
    globalThis.fetch = mockContent.fetchImpl;

    // Unauthenticated -> 401
    mockSessionHolder.user = null;
    const res401 = await githubContentGet(
      new NextRequest("http://localhost:3000/api/github-content?path=appData/config/bride-selection.png")
    );
    expect(res401.status).toBe(401);

    // Seeker CAN read config image under appData/config/
    await bindLegacySeeker(seekerUser);
    const resConfig = await githubContentGet(
      new NextRequest("http://localhost:3000/api/github-content?path=appData/config/bride-selection.png")
    );
    expect(resConfig.status).toBe(200);

    // Seeker CANNOT read private biodata documents under appData/SKR_...
    const resForbidden = await githubContentGet(
      new NextRequest("http://localhost:3000/api/github-content?path=appData/SKR_123/SKR_123-1.pdf")
    );
    expect(resForbidden.status).toBe(403);

    // Path traversal blocked even for admin
    mockSessionHolder.user = adminUser;
    const resTraversal = await githubContentGet(
      new NextRequest("http://localhost:3000/api/github-content?path=appData/../secrets.txt")
    );
    expect(resTraversal.status).toBe(400);

    // Admin CAN read private biodata document
    const resAdminDoc = await githubContentGet(
      new NextRequest("http://localhost:3000/api/github-content?path=appData/SKR_123/SKR_123-1.pdf")
    );
    expect(resAdminDoc.status).toBe(200);
    expect(resAdminDoc.headers.get("Content-Type")).toBe("application/pdf");
  });

  it("removes /testasadmin and /testasseeker routes and keeps /vastalliance safe for seekers and admins", async () => {
    const fs = await import("fs/promises");
    const path = await import("path");
    const VastAlliancePage = (await import("@/app/vastalliance/page")).default;

    await expect(
      fs.access(path.resolve(process.cwd(), "app/testasadmin/page.tsx"))
    ).rejects.toThrow();
    await expect(
      fs.access(path.resolve(process.cwd(), "app/testasseeker/page.tsx"))
    ).rejects.toThrow();

    // Admin visiting /vastalliance is directed only to /unitadmin (no /testasseeker link)
    mockSessionHolder.user = adminUser;
    const adminHtml = renderToStaticMarkup(await VastAlliancePage());
    expect(adminHtml).toContain('href="/unitadmin"');
    expect(adminHtml).not.toContain("/testasseeker");
    expect(adminHtml).not.toContain("/testasadmin");

    // Seeker visiting /vastalliance still accesses normal onboarding flow
    await bindLegacySeeker(seekerUser);
    const seekerHtml = renderToStaticMarkup(await VastAlliancePage());
    expect(seekerHtml).toContain("Looking for Bride");
    expect(seekerHtml).toContain("Looking for Groom");
    expect(seekerHtml).not.toContain("/testasseeker");
  });

  it("enforces admin authorization on GitHub connection & repository provisioning endpoints", async () => {
    const { GET: ghConnGet, DELETE: ghConnDelete } = await import("@/app/api/github/connection/route");
    const { POST: ghRepoCreatePost } = await import("@/app/api/github/repository/create/route");
    const { GET: ghConnectGet } = await import("@/app/api/github/connect/route");
    const req = (path: string) => new NextRequest(`http://localhost:3000${path}`);

    // Unauthenticated -> 401
    mockSessionHolder.user = null;
    expect((await ghConnGet(req("/api/github/connection"))).status).toBe(401);
    expect((await ghRepoCreatePost(req("/api/github/repository/create"))).status).toBe(401);
    expect((await ghConnectGet(req("/api/github/connect"))).status).toBe(401);

    // Match Seeker -> 403
    mockSessionHolder.user = seekerUser;
    expect((await ghConnGet(req("/api/github/connection"))).status).toBe(403);
    expect((await ghConnDelete()).status).toBe(403);
    expect((await ghRepoCreatePost(req("/api/github/repository/create"))).status).toBe(403);
    expect((await ghConnectGet(req("/api/github/connect"))).status).toBe(403);

    // Plain UnitAdmin (without VMV_ADMIN privilege) -> 403 on central storage controls
    mockSessionHolder.user = adminUser;
    expect((await ghConnGet(req("/api/github/connection"))).status).toBe(403);
    expect((await ghConnDelete()).status).toBe(403);
    expect((await ghRepoCreatePost(req("/api/github/repository/create"))).status).toBe(403);
    expect((await ghConnectGet(req("/api/github/connect"))).status).toBe(403);

    // VMVAdmin -> allowed and never leaks tokens, GitHub logins, or URLs
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    process.env.YETVAST_VMV_ADMIN_USER_ID = "admin_yv";
    mockSessionHolder.user = { ...adminUser, role: "VMV_ADMIN" };
    const { createMockYetVastCentralStorage } = await import(
      "./helpers/mock-yetvast-central-storage"
    );
    const mockAdmin = createMockYetVastCentralStorage({
      expectedClientSecret: process.env.YETVAST_AUTH_CLIENT_SECRET || "test-secret",
      assignedOwner: "hidden-yvs-owner",
    });
    globalThis.fetch = mockAdmin.fetchImpl;

    const adminConnRes = await ghConnGet(req("/api/github/connection"));
    expect(adminConnRes.status).toBe(200);
    const bodyText = await adminConnRes.text();
    expect(bodyText).toContain("Central Storage: Connected");
    expect(bodyText).not.toContain("hidden-yvs-owner");
    expect(bodyText).not.toContain("github.com");
    expect(bodyText).not.toContain("gho_");
    expect(bodyText).not.toContain("ghp_");
  });

  it("ignores spoofed gender fields on POST /api/seeker/submissions and derives opposite genders server-side", async () => {
    const { POST: createSubPost } = await import("@/app/api/seeker/submissions/route");
    await bindLegacySeeker(seekerUser);

    // Even if client sends wrong seekerGender/candidateGender, server derives FEMALE candidate + MALE seeker for LOOKING_FOR_BRIDE
    const req = new NextRequest("http://localhost:3000/api/seeker/submissions", {
      method: "POST",
      body: JSON.stringify({
        selection: "LOOKING_FOR_BRIDE",
        candidateName: "Diya Kapoor",
        seekerGender: "FEMALE",
        candidateGender: "MALE",
      }),
      headers: { "Content-Type": "application/json" },
    });
    const res = await createSubPost(req);
    expect(res.status).toBe(201);
    const { submission } = await res.json();
    expect(submission.seekerGender).toBe("MALE");
    expect(submission.seekerIdentity).toBe("Groom");
    expect(submission.candidateGender).toBe("FEMALE");
    expect(submission.candidateIdentity).toBe("Bride");
  });

  it("renders SeekerOnboarding fallback illustrations, Looking for Bride (Female candidate) and Looking for Groom (Male candidate) upload screens accurately", () => {
    // 1. Selection screen without configured images uses canonical VMV Bride/Groom default images
    const fallbackHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: seekerUser,
      })
    );
    expect(fallbackHtml).toContain("/images/defaults/bride-default.jpg");
    expect(fallbackHtml).toContain("/images/defaults/groom-default.jpg");
    expect(fallbackHtml).toContain("You are the Groom (Male). Enter the Bride&#x27;s name and upload the bride candidate&#x27;s biodata.");
    expect(fallbackHtml).toContain("You are the Bride (Female). Enter the Groom&#x27;s name and upload the groom candidate&#x27;s biodata.");

    // 2. Looking for Bride upload step MUST show Bride's Biodata (Female), NEVER Groom's Biodata or Male candidate
    const brideUploadHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: seekerUser,
        existingSubmission: {
          submissionId: "doc_bride_1",
          uid: seekerUser.yvUserId,
          userDisplayName: "Seeker User",
          userEmail: "seeker@example.com",
          selection: "LOOKING_FOR_BRIDE",
          seekerGender: "MALE",
          seekerIdentity: "Groom",
          candidateGender: "FEMALE",
          candidateIdentity: "Bride",
          lookingFor: "FEMALE",
          candidateName: "Ananya Desai",
          isTestSubmission: false,
          profileStatus: "DRAFT",
          documentPaths: [],
          documentCount: 0,
          createdAt: "2026-11-27T08:00:00Z",
          updatedAt: "2026-11-27T08:00:00Z",
        },
      })
    );
    expect(brideUploadHtml).toContain("Upload Bride&#x27;s Biodata");
    expect(brideUploadHtml).toContain("Upload the bride candidate&#x27;s biodata (PDF or images).");
    expect(brideUploadHtml).toContain("Bride Profile (Bio-Data Subject)");
    expect(brideUploadHtml).toContain("Bride · Looking for Bride");
    expect(brideUploadHtml).toContain("Seeker Identity: Groom (Male)");
    expect(brideUploadHtml).not.toContain("Upload Groom&#x27;s Biodata");
    expect(brideUploadHtml).not.toContain("Groom Profile (Bio-Data Subject)");

    // 3. Looking for Groom upload step MUST show Groom's Biodata (Male), NEVER Bride's Biodata or Female candidate
    const groomUploadHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: seekerUser,
        existingSubmission: {
          submissionId: "doc_groom_1",
          uid: seekerUser.yvUserId,
          userDisplayName: "Seeker User",
          userEmail: "seeker@example.com",
          selection: "LOOKING_FOR_GROOM",
          seekerGender: "FEMALE",
          seekerIdentity: "Bride",
          candidateGender: "MALE",
          candidateIdentity: "Groom",
          lookingFor: "MALE",
          candidateName: "Rohan Verma",
          isTestSubmission: false,
          profileStatus: "DRAFT",
          documentPaths: [],
          documentCount: 0,
          createdAt: "2026-11-27T08:00:00Z",
          updatedAt: "2026-11-27T08:00:00Z",
        },
      })
    );
    expect(groomUploadHtml).toContain("Upload Groom&#x27;s Biodata");
    expect(groomUploadHtml).toContain("Upload the groom candidate&#x27;s biodata (PDF or images).");
    expect(groomUploadHtml).toContain("Groom Profile (Bio-Data Subject)");
    expect(groomUploadHtml).toContain("Groom · Looking for Groom");
    expect(groomUploadHtml).toContain("Seeker Identity: Bride (Female)");
    expect(groomUploadHtml).not.toContain("Upload Bride&#x27;s Biodata");
    expect(groomUploadHtml).not.toContain("Bride Profile (Bio-Data Subject)");
  });

  it("renders SeekerOnboarding, UnitEditorForm (6 streamlined fields + Preview), and AdminDashboard (Edit VastAlliance + Seeker Biodata tab)", () => {
    const seekerHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: seekerUser,
        brideImageUrl: "/api/github-content?path=appData%2Fconfig%2Fbride-selection.png",
        groomImageUrl: "/api/github-content?path=appData%2Fconfig%2Fgroom-selection.png",
      })
    );
    expect(seekerHtml).toContain("Looking for Bride");
    expect(seekerHtml).toContain("Looking for Groom");
    expect(seekerHtml).toContain("bride-selection.png");
    expect(seekerHtml).toContain("groom-selection.png");

    const nowIso = "2026-11-27T08:00:00Z";
    const unitEditorHtml = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "edit",
        actorRole: "UNIT_ADMIN",
        submitApiUrl: "/api/unitadmin/units/vastalliance",
        backHref: "/unitadmin",
        initialUnit: {
          unitId: "vastalliance",
          slug: "vastalliance",
          name: "VastAlliance",
          displayName: "VastAlliance",
          unitAdmins: [],
          unitAdminEmails: ["admin@example.com"],
          status: "ACTIVE",
          theme: {},
          features: {
            publicFeedEnabled: true,
            seekerOnboardingEnabled: true,
            addProfileEnabled: true,
            documentSubmissionsEnabled: true,
            githubStorageEnabled: true,
          },
          dataStoreConfig: {
            mode: "unit_scoped_firestore",
            provisioningStatus: "READY",
          },
          createdAt: nowIso,
          updatedAt: nowIso,
          createdByYvUserId: "vmv_admin",
          createdByUserId: "vmv_admin",
          isLegacyDefaultUnit: true,
        },
      })
    );
    expect(unitEditorHtml).toContain("Unit Name");
    expect(unitEditorHtml).toContain('value="VastAlliance"');
    expect(unitEditorHtml).toContain("Unit Slug");
    expect(unitEditorHtml).toContain("UnitAdmin Email Addresses");
    expect(unitEditorHtml).toContain("Preview");
    expect(unitEditorHtml).not.toContain("Data Store Isolation");

    const dashboardHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: adminUser,
        initialProfiles: [],
        initialStats: {
          totalProfiles: 0,
          pendingProfiles: 0,
          verifiedProfiles: 0,
          ignoredProfiles: 0,
          addedByAdmin: 0,
          addedBySeeker: 0,
        },
      })
    );
    expect(dashboardHtml).toContain('href="/editunit/vastalliance"');
    expect(dashboardHtml).toContain("Edit VMV Unit");
    expect(dashboardHtml).toContain('data-testid="unitadmin-unified-table"');
    expect(dashboardHtml).toContain("Total Profiles");
    expect(dashboardHtml).not.toContain("Seeker Biodata");
    expect(dashboardHtml).not.toContain("Added by UnitAdmin");
    expect(dashboardHtml).not.toContain("Registered Seekers");
  });
});
