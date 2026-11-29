import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seekerSubmissionService } from "@/services/seeker-submission.service";
import { adminConfigService } from "@/services/admin-config.service";
import { notificationService } from "@/services/notification.service";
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
import {
  DATA_REPO_NAME,
  checkGitHubConnectionStatus,
  provisionVastAllianceRepository,
} from "@/lib/github/github-storage-auth";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
import {
  GitHubPartialUploadError,
  uploadSeekerDocumentsToGitHub,
} from "@/lib/github/github-storage";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { VastSessionUser } from "@/types/user";

describe("Seeker Onboarding, GitHub Storage, Moderation & Admin Config", () => {
  let profileStore: InMemoryProfileStore;
  let seekerStore: InMemorySeekerSubmissionStore;
  let notificationStore: InMemoryNotificationStore;
  let configStore: InMemoryConfigStore;
  let ghConnectionStore: InMemoryGitHubConnectionStore;
  const originalFetch = globalThis.fetch;

  const seeker1: VastSessionUser = {
    yvUserId: "seeker_1",
    role: "MATCH_SEEKER",
    displayName: "Aarav Mehta",
    email: "aarav@example.com",
    provider: "google",
    authenticatedAt: "2026-11-27T08:00:00Z",
  };

  const seeker2: VastSessionUser = {
    yvUserId: "seeker_2",
    role: "MATCH_SEEKER",
    displayName: "Priya Shah",
    email: "priya@example.com",
    provider: "google",
    authenticatedAt: "2026-11-27T08:00:00Z",
  };

  const adminUser: VastSessionUser = {
    yvUserId: "admin_yv",
    role: "ADMIN",
    displayName: "Admin Yagnik",
    email: "admin@example.com",
    provider: "google",
    authenticatedAt: "2026-11-27T08:00:00Z",
  };

  beforeEach(async () => {
    profileStore = new InMemoryProfileStore();
    seekerStore = new InMemorySeekerSubmissionStore();
    notificationStore = new InMemoryNotificationStore();
    configStore = new InMemoryConfigStore();
    ghConnectionStore = new InMemoryGitHubConnectionStore();

    setProfileStoreForTesting(profileStore);
    setSeekerSubmissionStoreForTesting(seekerStore);
    setNotificationStoreForTesting(notificationStore);
    setConfigStoreForTesting(configStore);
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
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("assigns opposite seeker & candidate identities accurately for Looking for Bride and Looking for Groom", async () => {
    const brideCase = resolveSeekerCandidateIdentity("LOOKING_FOR_BRIDE");
    expect(brideCase.seekerGender).toBe("MALE");
    expect(brideCase.seekerIdentity).toBe("Groom");
    expect(brideCase.candidateGender).toBe("FEMALE");
    expect(brideCase.candidateIdentity).toBe("Bride");
    expect(brideCase.namePromptLabel).toBe("Enter Bride's Name");
    expect(brideCase.uploadHeading).toBe("Upload Bride's Biodata");
    expect(brideCase.uploadInstructions).toBe("Upload the bride candidate's biodata (PDF or images).");

    const groomCase = resolveSeekerCandidateIdentity("LOOKING_FOR_GROOM");
    expect(groomCase.seekerGender).toBe("FEMALE");
    expect(groomCase.seekerIdentity).toBe("Bride");
    expect(groomCase.candidateGender).toBe("MALE");
    expect(groomCase.candidateIdentity).toBe("Groom");
    expect(groomCase.namePromptLabel).toBe("Enter Groom's Name");
    expect(groomCase.uploadHeading).toBe("Upload Groom's Biodata");
    expect(groomCase.uploadInstructions).toBe("Upload the groom candidate's biodata (PDF or images).");

    const sub1 = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Ananya Desai",
    });
    expect(sub1.selection).toBe("LOOKING_FOR_BRIDE");
    expect(sub1.seekerGender).toBe("MALE");
    expect(sub1.seekerIdentity).toBe("Groom");
    expect(sub1.candidateGender).toBe("FEMALE");
    expect(sub1.candidateIdentity).toBe("Bride");
    expect(sub1.lookingFor).toBe("FEMALE");
    expect(sub1.candidateName).toBe("Ananya Desai");
    expect(sub1.profileStatus).toBe("DRAFT");
    expect(sub1.documentPaths).toEqual([]);
    expect(sub1.documentCount).toBe(0);

    const sub2 = await seekerSubmissionService.createSubmission(seeker2, {
      selection: "LOOKING_FOR_GROOM",
      candidateName: "Rohan Verma",
    });
    expect(sub2.selection).toBe("LOOKING_FOR_GROOM");
    expect(sub2.seekerGender).toBe("FEMALE");
    expect(sub2.seekerIdentity).toBe("Bride");
    expect(sub2.candidateGender).toBe("MALE");
    expect(sub2.candidateIdentity).toBe("Groom");
    expect(sub2.lookingFor).toBe("MALE");
  });

  it("validates candidate name (empty, too short, too long, and trimming)", async () => {
    await expect(
      seekerSubmissionService.createSubmission(seeker1, {
        selection: "LOOKING_FOR_BRIDE",
        candidateName: "   ",
      })
    ).rejects.toThrow(/at least 2 characters/);

    await expect(
      seekerSubmissionService.createSubmission(seeker1, {
        selection: "LOOKING_FOR_BRIDE",
        candidateName: "A",
      })
    ).rejects.toThrow(/at least 2 characters/);

    await expect(
      seekerSubmissionService.createSubmission(seeker1, {
        selection: "LOOKING_FOR_BRIDE",
        candidateName: "X".repeat(121),
      })
    ).rejects.toThrow(/not exceed 120 characters/);

    const valid = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "  Meera Joshi  ",
    });
    expect(valid.candidateName).toBe("Meera Joshi");
  });

  it("prevents duplicate active submissions for the same authenticated seeker", async () => {
    const first = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Ananya Desai",
    });

    await expect(
      seekerSubmissionService.createSubmission(seeker1, {
        selection: "LOOKING_FOR_BRIDE",
        candidateName: "Another Candidate",
      })
    ).rejects.toThrow(/already have an active biodata submission/);

    // Finalize to PENDING_REVIEW, then reject; once rejected, seeker can create a new submission
    await seekerSubmissionService.finalizeSubmission(
      first.submissionId,
      seeker1,
      [
        {
          originalFileName: "ananya.pdf",
          storedFileName: `${first.submissionId}-1.pdf`,
          githubPath: `appData/${first.submissionId}/${first.submissionId}-1.pdf`,
          mimeType: "application/pdf",
          fileSize: 512,
          fileIndex: 1,
        },
      ],
      {
        owner: "yetvast-admin",
        repo: DATA_REPO_NAME,
        repoId: 777001,
        branch: "main",
        folderPath: `appData/${first.submissionId}`,
      }
    );

    await seekerSubmissionService.reviewSubmission(first.submissionId, adminUser, {
      action: "REJECT",
      remarks: "Incomplete pages",
    });

    const retry = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Ananya Desai Updated",
    });
    expect(retry.submissionId).not.toBe(first.submissionId);
  });

  it("uploads files to YVSApps_Data_VastAlliance under /appData/{docId}/ with sequential naming {docId}-1.ext..{docId}-n.ext", async () => {
    const putCalls: Array<{ url: string; body: Record<string, unknown> }> = [];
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
      if (!init?.method || init.method === "GET") {
        return new Response("Not Found", { status: 404 });
      }
      if (init.method === "PUT") {
        const body = JSON.parse(String(init.body));
        putCalls.push({ url, body });
        const pathPart = url.split("/contents/")[1];
        return new Response(
          JSON.stringify({
            content: {
              path: pathPart,
              sha: `sha_${putCalls.length}`,
              html_url: `https://github.com/yetvast-admin/${DATA_REPO_NAME}/blob/main/${pathPart}`,
            },
          }),
          { status: 201 }
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const uploadResult = await uploadSeekerDocumentsToGitHub("abc123", [
      { name: "biodata.PDF", mimeType: "application/pdf", size: 1200, base64Content: "JVBERi0=" },
      { name: "photo_front.jpeg", mimeType: "image/jpeg", size: 800, base64Content: "/9j/4AA=" },
      { name: "family.png", mimeType: "image/png", size: 900, base64Content: "iVBORw0=" },
    ]);

    expect(uploadResult.repository.repo).toBe(DATA_REPO_NAME);
    expect(uploadResult.repository.repoId).toBe(777001);
    expect(uploadResult.repository.owner).toBe("yetvast-admin");
    expect(uploadResult.files).toHaveLength(3);
    expect(uploadResult.files[0].storedFileName).toBe("abc123-1.pdf");
    expect(uploadResult.files[0].githubPath).toBe("appData/abc123/abc123-1.pdf");
    expect(uploadResult.files[0].uploadedAt).toBeDefined();
    expect(uploadResult.files[1].storedFileName).toBe("abc123-2.jpeg");
    expect(uploadResult.files[1].githubPath).toBe("appData/abc123/abc123-2.jpeg");
    expect(uploadResult.files[2].storedFileName).toBe("abc123-3.png");
    expect(uploadResult.files[2].githubPath).toBe("appData/abc123/abc123-3.png");
    expect(putCalls).toHaveLength(3);
  });

  it("rolls back partial GitHub uploads and handles rate limits cleanly", async () => {
    const deleteCalls: string[] = [];
    let putCount = 0;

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
      if (!init?.method || init.method === "GET") {
        return new Response("Not Found", { status: 404 });
      }
      if (init.method === "PUT") {
        putCount++;
        if (putCount >= 2) {
          return new Response("API rate limit exceeded", {
            status: 403,
            headers: { "x-ratelimit-remaining": "0", "retry-after": "0" },
          });
        }
        const pathPart = url.split("/contents/")[1];
        return new Response(
          JSON.stringify({
            content: { path: pathPart, sha: "sha_1", html_url: "https://github.com/x" },
          }),
          { status: 201 }
        );
      }
      if (init.method === "DELETE") {
        deleteCalls.push(url.split("/contents/")[1]);
        return new Response(JSON.stringify({ commit: { sha: "del" } }), { status: 200 });
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const sub = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Ananya Desai",
    });

    await expect(
      uploadSeekerDocumentsToGitHub(sub.submissionId, [
        { name: "doc1.pdf", mimeType: "application/pdf", size: 500, base64Content: "JVBERi0=" },
        { name: "doc2.png", mimeType: "image/png", size: 500, base64Content: "iVBORw0=" },
      ])
    ).rejects.toThrow(GitHubPartialUploadError);

    // First uploaded file was rolled back
    expect(deleteCalls).toEqual([`appData/${sub.submissionId}/${sub.submissionId}-1.pdf`]);

    // Submission remains in DRAFT so seeker can retry safely
    const current = await seekerSubmissionService.getSubmissionById(sub.submissionId, seeker1);
    expect(current.profileStatus).toBe("DRAFT");
  });

  it("completes end-to-end seeker finalization, admin notification, approval, seeker notification, and public feed visibility", async () => {
    const sub = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Kavya Nair",
    });

    // Finalize after GitHub upload
    const finalized = await seekerSubmissionService.finalizeSubmission(
      sub.submissionId,
      seeker1,
      [
        {
          originalFileName: "kavya_biodata.pdf",
          storedFileName: `${sub.submissionId}-1.pdf`,
          githubPath: `appData/${sub.submissionId}/${sub.submissionId}-1.pdf`,
          mimeType: "application/pdf",
          fileSize: 2048,
          fileIndex: 1,
        },
      ],
      {
        owner: "yetvast-org",
        repo: "vastalliance-private-docs",
        branch: "main",
        folderPath: `appData/${sub.submissionId}`,
      }
    );

    expect(finalized.profileStatus).toBe("PENDING_REVIEW");
    expect(finalized.documentCount).toBe(1);

    // Admin notification generated
    const adminNotifs = await notificationService.listAdminNotifications(adminUser);
    expect(adminNotifs).toHaveLength(1);
    expect(adminNotifs[0].submissionId).toBe(sub.submissionId);
    expect(adminNotifs[0].subjectName).toBe("Kavya Nair");

    // Before approval: Public Feed does NOT contain profile
    const feedBefore = await profileStore.listPublicProfiles({});
    expect(feedBefore.profiles).toHaveLength(0);

    // Admin approves submission
    const approved = await seekerSubmissionService.reviewSubmission(sub.submissionId, adminUser, {
      action: "APPROVE",
      remarks: "Verified all documents",
    });

    expect(approved.profileStatus).toBe("APPROVED");
    expect(approved.reviewedBy).toBe("Admin Yagnik");
    expect(approved.reviewedAt).toBeDefined();
    expect(approved.profileId).toBeDefined();

    // Public Feed now contains approved candidate profile (referring strictly to candidate, never seeker gender)
    const feedAfter = await profileStore.listPublicProfiles({});
    expect(feedAfter.profiles).toHaveLength(1);
    expect(feedAfter.profiles[0].name).toBe("Kavya Nair");
    expect(feedAfter.profiles[0].tags).toContain("Verified by Admin");
    const detailMap = new Map(feedAfter.profiles[0].details.map((d) => [d.label, d.value]));
    expect(detailMap.get("Profile Type")).toBe("Bride");
    expect(detailMap.get("Gender")).toBe("Female");
    expect(detailMap.has("Seeker Gender")).toBe(false);

    // Seeker receives approval notification
    const seekerNotifs = await notificationService.listUserNotifications(seeker1);
    expect(seekerNotifs).toHaveLength(1);
    expect(seekerNotifs[0].status).toBe("APPROVED");
    expect(seekerNotifs[0].profileId).toBe(approved.profileId);
  });

  it("handles admin rejection without exposing profile in public feed and notifies seeker", async () => {
    const sub = await seekerSubmissionService.createSubmission(seeker2, {
      selection: "LOOKING_FOR_GROOM",
      candidateName: "Siddharth Rao",
    });

    await seekerSubmissionService.finalizeSubmission(
      sub.submissionId,
      seeker2,
      [
        {
          originalFileName: "sid.jpg",
          storedFileName: `${sub.submissionId}-1.jpg`,
          githubPath: `appData/${sub.submissionId}/${sub.submissionId}-1.jpg`,
          mimeType: "image/jpeg",
          fileSize: 1024,
          fileIndex: 1,
        },
      ],
      {
        owner: "yetvast-org",
        repo: "vastalliance-private-docs",
        branch: "main",
        folderPath: `appData/${sub.submissionId}`,
      }
    );

    const rejected = await seekerSubmissionService.reviewSubmission(sub.submissionId, adminUser, {
      action: "REJECT",
      remarks: "Blurry document image",
    });

    expect(rejected.profileStatus).toBe("REJECTED");
    expect(rejected.reviewRemarks).toBe("Blurry document image");

    const feed = await profileStore.listPublicProfiles({});
    expect(feed.profiles).toHaveLength(0);

    const seekerNotifs = await notificationService.listUserNotifications(seeker2);
    expect(seekerNotifs).toHaveLength(1);
    expect(seekerNotifs[0].status).toBe("REJECTED");
    expect(seekerNotifs[0].remarks).toBe("Blurry document image");
  });

  it("enforces test-data isolation from public feed, real stats, and real notifications, and cleans up test data", async () => {
    // Non-admin cannot create a test submission even if requested
    const forcedReal = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Normal Seeker Candidate",
      isTestSubmission: true,
    });
    expect(forcedReal.isTestSubmission).toBe(false);

    // Admin creates isolated test submission
    const testSub = await seekerSubmissionService.createSubmission(adminUser, {
      selection: "LOOKING_FOR_GROOM",
      candidateName: "Test Groom Candidate",
      isTestSubmission: true,
    });
    expect(testSub.isTestSubmission).toBe(true);

    // Finalizing test submission must NOT trigger real admin notifications
    await seekerSubmissionService.finalizeSubmission(
      testSub.submissionId,
      adminUser,
      [
        {
          originalFileName: "test.pdf",
          storedFileName: `${testSub.submissionId}-1.pdf`,
          githubPath: `appData/test/${testSub.submissionId}/${testSub.submissionId}-1.pdf`,
          mimeType: "application/pdf",
          fileSize: 512,
          fileIndex: 1,
        },
      ],
      {
        owner: "yetvast-org",
        repo: "vastalliance-private-docs",
        branch: "main",
        folderPath: `appData/test/${testSub.submissionId}`,
      }
    );

    const adminNotifs = await notificationService.listAdminNotifications(adminUser);
    expect(adminNotifs).toHaveLength(0);

    // Excluded from default admin listing, visible only with includeTest=true
    const realList = await seekerSubmissionService.listAllSubmissions(adminUser, undefined, false);
    expect(realList.some((s) => s.submissionId === testSub.submissionId)).toBe(false);

    const testIncludedList = await seekerSubmissionService.listAllSubmissions(adminUser, undefined, true);
    expect(testIncludedList.some((s) => s.submissionId === testSub.submissionId)).toBe(true);

    // Approving test submission creates an isolated test profile that NEVER appears in Public Feed or real stats
    const approvedTest = await seekerSubmissionService.reviewSubmission(testSub.submissionId, adminUser, {
      action: "APPROVE",
    });
    expect(approvedTest.profileId).toBeDefined();

    const publicFeed = await profileStore.listPublicProfiles({});
    expect(publicFeed.profiles).toHaveLength(0);

    const realStats = await profileStore.getStats(false);
    expect(realStats.totalProfiles).toBe(0);

    const testStats = await profileStore.getStats(true);
    expect(testStats.totalProfiles).toBe(1);

    // Cleanup removes both test submissions and test profiles
    await seekerSubmissionService.cleanupTestSubmissions(adminUser);
    const afterCleanupSubs = await seekerSubmissionService.listAllSubmissions(adminUser, undefined, true);
    expect(afterCleanupSubs.some((s) => s.isTestSubmission)).toBe(false);
    const afterCleanupStats = await profileStore.getStats(true);
    expect(afterCleanupStats.totalProfiles).toBe(0);
  });

  it("manages admin configuration images under /appData/config/ and rejects modifying locked displayName", async () => {
    const uploadedPaths: string[] = [];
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
      if (!init?.method || init.method === "GET") {
        return new Response("Not Found", { status: 404 });
      }
      if (init.method === "PUT") {
        const pathPart = url.split("/contents/")[1];
        uploadedPaths.push(pathPart);
        return new Response(
          JSON.stringify({ content: { path: pathPart, sha: "cfg_sha", html_url: "https://github.com/cfg" } }),
          { status: 201 }
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    // Non-admin blocked
    await expect(adminConfigService.getConfig(seeker1)).rejects.toThrow(/Administrator/);
    await expect(
      adminConfigService.updateConfig(seeker1, {
        brideSelectionImageBase64: "AAAA",
        brideSelectionImageMimeType: "image/png",
      })
    ).rejects.toThrow(/Administrator/);

    // Locked displayName modification rejected
    await expect(
      adminConfigService.updateConfig(adminUser, {
        displayName: "CustomName",
      })
    ).rejects.toThrow(/cannot be modified/);

    // Admin uploads replacement bride and groom images
    const updated = await adminConfigService.updateConfig(adminUser, {
      brideSelectionImageBase64: Buffer.from("fake-png").toString("base64"),
      brideSelectionImageMimeType: "image/png",
      groomSelectionImageBase64: Buffer.from("fake-jpg").toString("base64"),
      groomSelectionImageMimeType: "image/jpeg",
    });

    expect(uploadedPaths).toEqual([
      "appData/config/bride-selection-image.png",
      "appData/config/groom-selection-image.jpg",
    ]);
    expect(updated.displayName).toBe("VastAlliance");
    expect(updated.brideSelectionImagePath).toBe("appData/config/bride-selection-image.png");
    expect(updated.groomSelectionImagePath).toBe("appData/config/groom-selection-image.jpg");
    expect(updated.brideSelectionImageUrl).toBe(
      "/api/github-content?path=appData%2Fconfig%2Fbride-selection-image.png"
    );

    const publicCfg = await adminConfigService.getPublicConfig();
    expect(publicCfg.displayName).toBe("VastAlliance");
    expect(publicCfg.brideSelectionImageUrl).toBe(updated.brideSelectionImageUrl);
    expect(publicCfg.groomSelectionImageUrl).toBe(updated.groomSelectionImageUrl);
  });

  it("prevents duplicate moderation calls on already approved or rejected submissions", async () => {
    const sub = await seekerSubmissionService.createSubmission(seeker1, {
      selection: "LOOKING_FOR_BRIDE",
      candidateName: "Nandini Patel",
    });

    await seekerSubmissionService.finalizeSubmission(
      sub.submissionId,
      seeker1,
      [
        {
          originalFileName: "nandini.pdf",
          storedFileName: `${sub.submissionId}-1.pdf`,
          githubPath: `appData/${sub.submissionId}/${sub.submissionId}-1.pdf`,
          mimeType: "application/pdf",
          fileSize: 1024,
          fileIndex: 1,
        },
      ],
      {
        owner: "yetvast-admin",
        repo: DATA_REPO_NAME,
        repoId: 777001,
        branch: "main",
        folderPath: `appData/${sub.submissionId}`,
      }
    );

    await seekerSubmissionService.reviewSubmission(sub.submissionId, adminUser, {
      action: "APPROVE",
      remarks: "First approval",
    });

    // Repeated approval or rejection must be blocked with 409
    await expect(
      seekerSubmissionService.reviewSubmission(sub.submissionId, adminUser, {
        action: "APPROVE",
      })
    ).rejects.toThrow(/already APPROVED/);

    await expect(
      seekerSubmissionService.reviewSubmission(sub.submissionId, adminUser, {
        action: "REJECT",
      })
    ).rejects.toThrow(/already APPROVED/);
  });

  it("handles YVSApps_Data_VastAlliance detection, creation, private verification, and revoked token errors via central auth broker", async () => {
    // 1. Repository missing -> creates private YVSApps_Data_VastAlliance
    let repoCreated = false;
    let grantStatus: "ACTIVE" | "REVOKED" = "ACTIVE";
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
      if (url === "https://auth.yetvast.com/api/services/github/status") {
        return new Response(
          JSON.stringify({
            connected: grantStatus === "ACTIVE",
            grant: {
              grantId: "ghgrant_test_1",
              applicationId: "vastalliance-test-app",
              yvUserId: "admin_yv",
              tenancyMode: "app_delegated",
              githubAccountId: "999",
              githubLogin: "yetvast-admin",
              authMechanism: "github_app_installation",
              scopes: [],
              status: grantStatus,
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
            accessToken: "ghs_central_brokered_token",
            authMechanism: "github_app_installation",
            githubLogin: "yetvast-admin",
            githubAccountId: "999",
            scopes: [],
          }),
          { status: 200 },
        );
      }
      if (url === "https://api.github.com/user") {
        return new Response(
          JSON.stringify({ login: "yetvast-admin", id: 999, name: "YetVast Admin" }),
          { status: 200 }
        );
      }
      if (url.endsWith(`/repos/yetvast-admin/${DATA_REPO_NAME}`) && (!init?.method || init.method === "GET")) {
        if (!repoCreated) return new Response("Not Found", { status: 404 });
        return new Response(
          JSON.stringify({
            id: 888002,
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
      if (url === "https://api.github.com/user/repos" && init?.method === "POST") {
        const body = JSON.parse(String(init.body));
        expect(body.name).toBe(DATA_REPO_NAME);
        expect(body.private).toBe(true);
        repoCreated = true;
        return new Response(
          JSON.stringify({
            id: 888002,
            name: DATA_REPO_NAME,
            full_name: `yetvast-admin/${DATA_REPO_NAME}`,
            private: true,
            default_branch: "main",
            html_url: `https://github.com/yetvast-admin/${DATA_REPO_NAME}`,
            owner: { login: "yetvast-admin" },
          }),
          { status: 201 }
        );
      }
      return new Response("Unexpected", { status: 500 });
    }) as typeof fetch;

    const statusMissing = await checkGitHubConnectionStatus();
    expect(statusMissing.connected).toBe(true);
    expect(statusMissing.repoExists).toBe(false);
    expect(statusMissing.connectionStatus).toBe("REPO_MISSING");

    const provisioned = await provisionVastAllianceRepository();
    expect(provisioned.alreadyExists).toBe(false);
    expect(provisioned.repository.id).toBe(888002);
    expect(provisioned.repository.private).toBe(true);

    const statusReady = await checkGitHubConnectionStatus();
    expect(statusReady.connectionStatus).toBe("READY");
    expect(statusReady.repoPrivate).toBe(true);
    expect(statusReady.repoId).toBe(888002);

    // 2. Rejects if existing YVSApps_Data_VastAlliance is public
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
      if (url === "https://api.github.com/user") {
        return new Response(JSON.stringify({ login: "yetvast-admin", id: 999 }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: 888002,
          name: DATA_REPO_NAME,
          full_name: `yetvast-admin/${DATA_REPO_NAME}`,
          private: false,
          default_branch: "main",
          html_url: `https://github.com/yetvast-admin/${DATA_REPO_NAME}`,
          owner: { login: "yetvast-admin" },
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    await expect(provisionVastAllianceRepository()).rejects.toThrow(/NOT private/i);

    // 3. Detects revoked central grant and transitions status cleanly to REVOKED
    grantStatus = "REVOKED";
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
            connected: false,
            grant: {
              grantId: "ghgrant_test_1",
              applicationId: "vastalliance-test-app",
              yvUserId: "admin_yv",
              tenancyMode: "app_delegated",
              githubAccountId: "999",
              githubLogin: "yetvast-admin",
              authMechanism: "github_app_installation",
              scopes: [],
              status: "REVOKED",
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
      return new Response("Bad credentials", { status: 401 });
    }) as typeof fetch;
    const revokedStatus = await checkGitHubConnectionStatus();
    expect(revokedStatus.connected).toBe(false);
    expect(revokedStatus.connectionStatus).toBe("REVOKED");
  });
});
