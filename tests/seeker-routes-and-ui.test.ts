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
} from "@/lib/db";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { DATA_REPO_NAME } from "@/lib/github/github-storage-auth";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import { VastSessionUser } from "@/types/user";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { AdminDashboard } from "@/components/admin/AdminDashboard";

// Vitest runs with tsconfig jsx:"preserve" -> classic runtime expects global React
(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", () => ({
  getSessionUser: vi.fn(async () => mockSessionHolder.user),
}));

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

  beforeEach(async () => {
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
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
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.clearAllMocks();
  });

  it("enforces max 7 files, file type, magic bytes, and size limits in POST /api/seeker/upload", async () => {
    const { POST: createSubPost } = await import("@/app/api/seeker/submissions/route");
    const { POST: uploadPost } = await import("@/app/api/seeker/upload/route");

    mockSessionHolder.user = seekerUser;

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

    // 6. Successful valid upload (mocked GitHub API targeting YVSApps_Data_VastAlliance)
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
        return new Response(
          JSON.stringify({
            applicationId: "vastalliance-test-app",
            name: "VastAlliance",
            primaryOrigin: "http://localhost:3000",
            callbackUrl: "http://localhost:3000/api/auth/callback",
            status: "APPROVED",
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/token") {
        return new Response(
          JSON.stringify({
            grantId: "ghgrant_test_1",
            applicationId: "vastalliance-test-app",
            tenancyMode: "app_delegated",
            accessToken: "ghs_central_brokered_token",
            authMechanism: "github_app_installation",
            githubLogin: "yetvast-admin",
            githubAccountId: "999",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if ((!init?.method || init.method === "GET") && url.endsWith(`/repos/yetvast-admin/${DATA_REPO_NAME}`)) {
        return new Response(
          JSON.stringify({
            id: 777001,
            name: DATA_REPO_NAME,
            full_name: `yetvast-admin/${DATA_REPO_NAME}`,
            private: true,
            default_branch: "main",
            html_url: `https://github.com/yetvast-admin/${DATA_REPO_NAME}`,
            owner: { login: "yetvast-admin" },
          }),
          { status: 200 }
        );
      }
      if (!init?.method || init.method === "GET") return new Response("Not Found", { status: 404 });
      const pathPart = url.split("/contents/")[1];
      return new Response(
        JSON.stringify({ content: { path: pathPart, sha: "ok_sha", html_url: "https://github.com/ok" } }),
        { status: 201 }
      );
    }) as typeof fetch;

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
    expect(okData.submission.profileStatus).toBe("PENDING_REVIEW");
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

    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
        return new Response(
          JSON.stringify({
            applicationId: "vastalliance-test-app",
            name: "VastAlliance",
            primaryOrigin: "http://localhost:3000",
            callbackUrl: "http://localhost:3000/api/auth/callback",
            status: "APPROVED",
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/token") {
        return new Response(
          JSON.stringify({
            grantId: "ghgrant_test_1",
            applicationId: "vastalliance-test-app",
            tenancyMode: "app_delegated",
            accessToken: "ghs_central_brokered_token",
            authMechanism: "github_app_installation",
            githubLogin: "yetvast-admin",
            githubAccountId: "999",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if (url.includes("/contents/")) {
        return new Response(
          JSON.stringify({
            type: "file",
            sha: "cfg_sha",
            size: 4,
            content: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64"),
          }),
          { status: 200 },
        );
      }
      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { status: 200 });
    }) as typeof fetch;

    // Unauthenticated -> 401
    mockSessionHolder.user = null;
    const res401 = await githubContentGet(
      new NextRequest("http://localhost:3000/api/github-content?path=appData/config/bride-selection.png")
    );
    expect(res401.status).toBe(401);

    // Seeker CAN read config image under appData/config/
    mockSessionHolder.user = seekerUser;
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
    mockSessionHolder.user = seekerUser;
    const seekerHtml = renderToStaticMarkup(await VastAlliancePage());
    expect(seekerHtml).toContain("Looking for Bride");
    expect(seekerHtml).toContain("Looking for Groom");
    expect(seekerHtml).not.toContain("/testasseeker");
  });

  it("enforces admin authorization on GitHub connection & repository provisioning endpoints", async () => {
    const { GET: ghConnGet, DELETE: ghConnDelete } = await import("@/app/api/github/connection/route");
    const { POST: ghRepoCreatePost } = await import("@/app/api/github/repository/create/route");
    const { GET: ghConnectGet } = await import("@/app/api/github/connect/route");

    // Unauthenticated -> 401
    mockSessionHolder.user = null;
    expect((await ghConnGet()).status).toBe(401);
    expect((await ghRepoCreatePost()).status).toBe(401);
    expect((await ghConnectGet(new NextRequest("http://localhost:3000/api/github/connect"))).status).toBe(401);

    // Match Seeker -> 403
    mockSessionHolder.user = seekerUser;
    expect((await ghConnGet()).status).toBe(403);
    expect((await ghConnDelete()).status).toBe(403);
    expect((await ghRepoCreatePost()).status).toBe(403);
    expect((await ghConnectGet(new NextRequest("http://localhost:3000/api/github/connect"))).status).toBe(403);

    // Plain UnitAdmin (without VMV_ADMIN privilege) -> 403 on central GitHub connection controls
    mockSessionHolder.user = adminUser;
    expect((await ghConnGet()).status).toBe(403);
    expect((await ghConnDelete()).status).toBe(403);
    expect((await ghRepoCreatePost()).status).toBe(403);
    expect((await ghConnectGet(new NextRequest("http://localhost:3000/api/github/connect"))).status).toBe(403);

    // VMVAdmin -> allowed and never leaks token
    delete process.env.YETVAST_VMV_ADMIN_USER_IDS;
    delete process.env.YETVAST_APP_ADMIN_USER_IDS;
    process.env.YETVAST_VMV_ADMIN_USER_ID = "admin_yv";
    mockSessionHolder.user = { ...adminUser, role: "VMV_ADMIN" };
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.startsWith("https://auth.yetvast.com/api/applications/discover")) {
        return new Response(
          JSON.stringify({
            applicationId: "vastalliance-test-app",
            name: "VastAlliance",
            primaryOrigin: "http://localhost:3000",
            callbackUrl: "http://localhost:3000/api/auth/callback",
            status: "APPROVED",
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/status") {
        return new Response(
          JSON.stringify({
            connected: true,
            grant: {
              grantId: "ghgrant_test_1",
              applicationId: "vastalliance-test-app",
              yvUserId: "admin_yv",
              tenancyMode: "app_delegated",
              githubAccountId: "999",
              githubLogin: "yetvast-admin",
              authMechanism: "github_app_installation",
              scopes: [],
              status: "ACTIVE",
              createdAt: "2026-11-27T08:00:00Z",
              updatedAt: "2026-11-27T08:00:00Z",
            },
            policy: {
              enabled: true,
              tenancyMode: "app_delegated",
              requiredCapabilities: {
                repositoryRead: true,
                repositoryWrite: true,
                repositoryCreate: true,
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url === "https://auth.yetvast.com/api/services/github/token") {
        return new Response(
          JSON.stringify({
            grantId: "ghgrant_test_1",
            applicationId: "vastalliance-test-app",
            tenancyMode: "app_delegated",
            accessToken: "gho_test_admin_oauth_token",
            authMechanism: "github_app_installation",
            githubLogin: "yetvast-admin",
            githubAccountId: "999",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ login: "yetvast-admin", id: 999 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: 777001,
          name: DATA_REPO_NAME,
          full_name: `yetvast-admin/${DATA_REPO_NAME}`,
          private: true,
          default_branch: "main",
          html_url: `https://github.com/yetvast-admin/${DATA_REPO_NAME}`,
          owner: { login: "yetvast-admin" },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const adminConnRes = await ghConnGet();
    expect(adminConnRes.status).toBe(200);
    const bodyText = await adminConnRes.text();
    expect(bodyText).toContain(DATA_REPO_NAME);
    expect(bodyText).not.toContain("gho_test_admin_oauth_token");
  });

  it("ignores spoofed gender fields on POST /api/seeker/submissions and derives opposite genders server-side", async () => {
    const { POST: createSubPost } = await import("@/app/api/seeker/submissions/route");
    mockSessionHolder.user = seekerUser;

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
    // 1. Selection screen without configured images uses SVG fallback illustrations (no raw B/G boxes)
    const fallbackHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: seekerUser,
      })
    );
    expect(fallbackHtml).toContain("Bride illustration");
    expect(fallbackHtml).toContain("Groom illustration");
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
    expect(brideUploadHtml).toContain("Candidate Identity: Bride (Female)");
    expect(brideUploadHtml).toContain("Seeker Identity: Groom (Male)");
    expect(brideUploadHtml).not.toContain("Upload Groom&#x27;s Biodata");
    expect(brideUploadHtml).not.toContain("Candidate Identity: Groom (Male)");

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
    expect(groomUploadHtml).toContain("Candidate Identity: Groom (Male)");
    expect(groomUploadHtml).toContain("Seeker Identity: Bride (Female)");
    expect(groomUploadHtml).not.toContain("Upload Bride&#x27;s Biodata");
    expect(groomUploadHtml).not.toContain("Candidate Identity: Bride (Female)");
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
    expect(dashboardHtml).toContain("Edit VastAlliance");
    expect(dashboardHtml).toContain("Seeker Biodata");
  });
});
