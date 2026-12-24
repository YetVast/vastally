import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getUnitDataPlane,
  resetAllStoresForTesting,
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setSubmissionStoreForTesting,
  setVmvControlPlaneStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import { issueCsrfToken } from "@/lib/auth/csrf";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { deriveDefaultBirthFilter } from "@/lib/seeker/match-filters";
import { seekerService } from "@/services/seeker.service";
import { allianceService, toCandidateProfileCardDto } from "@/services/alliance.service";
import { adminProfilesService } from "@/services/admin-profiles.service";
import { Navbar } from "@/components/layout/Navbar";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import {
  GET as unitSeekersGet,
  POST as unitSeekersPost,
} from "@/app/api/units/[unitSlug]/seekers/route";
import {
  DELETE as unitSeekerDelete,
  GET as unitSeekerGet,
  PUT as unitSeekerPut,
} from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import { GET as unitSeekerFilesGet } from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/route";
import { GET as unitAdminSeekersGet } from "@/app/api/units/[unitSlug]/admin/seekers/route";
import { GET as unitAdminUnifiedProfilesGet } from "@/app/api/units/[unitSlug]/admin/unified-profiles/route";
import { PATCH as unitAdminUnifiedStatusPatch } from "@/app/api/units/[unitSlug]/admin/unified-profiles/[profileId]/status/route";
import { GET as seekerProfilesGet } from "@/app/api/units/[unitSlug]/seeker/profiles/route";
import { PATCH as primaryProfilePatch } from "@/app/api/units/[unitSlug]/seeker/primary-profile/route";
import { GET as matchesGet } from "@/app/api/units/[unitSlug]/matches/route";
import { GET as matchPhotoGet } from "@/app/api/units/[unitSlug]/matches/photos/[candidateProfileId]/[fileId]/route";
import { POST as allianceActionPost } from "@/app/api/units/[unitSlug]/alliances/action/route";
import { GET as allianceEventsGet } from "@/app/api/units/[unitSlug]/alliances/[allianceId]/events/route";
import {
  GET as allianceCommentsGet,
  POST as allianceCommentsPost,
} from "@/app/api/units/[unitSlug]/alliances/[allianceId]/comments/route";
import {
  DELETE as allianceCommentDelete,
  PATCH as allianceCommentPatch,
} from "@/app/api/units/[unitSlug]/alliances/[allianceId]/comments/[entryId]/route";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

(globalThis as unknown as { React: typeof React }).React = React;

const APP_ORIGIN = "http://localhost:3000";
const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };
const mockPathHolder: { pathname: string } = { pathname: "/alpha/matches" };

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
  usePathname: () => mockPathHolder.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

function makeUnit(unitId: string, slug: string, displayName: string): UnitRecord {
  const now = "2026-12-23T12:00:00.000Z";
  return {
    unitId,
    slug,
    name: displayName,
    displayName,
    unitAdmins: [
      {
        yvUserId: "yv_unitadmin_alpha",
        email: "unitadmin@alpha.test",
        displayName: "Alpha UnitAdmin",
        status: "ACTIVE",
        assignedAt: now,
        assignedByYvUserId: "vmv_admin_root",
        updatedAt: now,
      },
    ],
    unitAdminEmails: ["unitadmin@alpha.test"],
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
    createdAt: now,
    updatedAt: now,
    createdByYvUserId: "vmv_admin_root",
    createdByUserId: "vmv_admin_root",
  };
}

function makeUser(
  yvUserId: string,
  displayName: string,
  email: string,
  role: VastSessionUser["role"] = "SEEKER"
): VastSessionUser {
  return {
    yvUserId,
    role,
    displayName,
    email,
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-23T12:00:00.000Z",
    sessionId: `sess_${yvUserId}`,
  };
}

function makeAuthCtx(user: VastSessionUser, unit: UnitRecord): ServerAuthorizationContext {
  return {
    user,
    userId: user.yvUserId,
    platformRole: "SEEKER",
    activeUnitId: unit.unitId,
    unitSlug: unit.slug,
    unitRole: "SEEKER",
    assignedUnitIds: [],
    session: {
      isValid: true,
      sessionId: user.sessionId || `sess_${user.yvUserId}`,
      issuedAt: "2026-12-23T12:00:00.000Z",
      expiresAt: "2026-12-30T12:00:00.000Z",
      revoked: false,
    },
  };
}

describe("VMV Turn 2 — Seeker Navbar, Matches UI, Private Profiles & UnitAdmin Dashboard Redesign", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  let vmvStore: InMemoryVmvControlPlaneStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let unitAlpha: UnitRecord;

  const seekerAuthor = makeUser("yv_author_01", "Asha Author", "asha@example.test");
  const otherSeeker = makeUser("yv_other_02", "Kiran Other", "kiran@example.test");
  const thirdSeeker = makeUser("yv_third_03", "Dev Third", "dev@example.test");
  const unitAdminAlpha = makeUser(
    "yv_unitadmin_alpha",
    "Alpha UnitAdmin",
    "unitadmin@alpha.test",
    "UNIT_ADMIN"
  );
  const vmvAdmin = makeUser(
    "vmv_admin_root",
    "VMV Root Admin",
    "root@yetvast.test",
    "ADMIN"
  );

  async function bindSeeker(user: VastSessionUser) {
    mockSessionHolder.user = user;
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: unitAlpha.unitId,
      unitSlug: unitAlpha.slug,
      email: user.email,
      emailNormalized: user.email!.toLowerCase(),
      emailVerified: true,
      displayName: user.displayName,
      now: new Date("2026-12-23T12:00:00.000Z"),
    });
    if (!res.ok) throw new Error(res.message);
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signSeekerContextToken({
      seeker: res.seeker,
      sessionUser: user,
    }).token;
    return res.seeker;
  }

  function bindAdmin(user: VastSessionUser) {
    mockSessionHolder.user = user;
    delete mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME];
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "vmv-turn2-test-secret-32chars-minimum!",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_admin_root",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_AUTH_CLIENT_SECRET: "vmv-central-test-secret-999",
      GITHUB_REPO_BRANCH: "main",
    };

    vmvStore = new InMemoryVmvControlPlaneStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());

    unitAlpha = makeUnit("alpha_unit2026Dec23120000", "alpha", "Alpha Community");
    await vmvStore.createUnitAtomic(unitAlpha);

    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = savedEnv;
    vi.restoreAllMocks();
  });

  it("renders redesigned Seeker Navbar, removes Matches/My Profile headers, enforces tab order, Filter dropdown button, and + Add Private Profile on Saved Profiles", () => {
    mockPathHolder.pathname = "/alpha/matches";
    const navHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: seekerAuthor,
        platformRole: "SEEKER",
        activeUnits: [
          { unitId: unitAlpha.unitId, slug: "alpha", displayName: "Alpha Community" },
        ],
      })
    );

    const primaryNav = navHtml.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    const navLabels = Array.from(primaryNav.matchAll(/<span[^>]*class="[^"]*navTextLabel[^"]*"[^>]*>([^<]+)(?:<span[^>]*>([^<]+)<\/span>)?<\/span>/g)).map(
      (m) => `${m[1]}${m[2] || ""}`
    );
    expect(navLabels).toEqual(["Matches", "Contacted", "Saved", "Hidden Profiles"]);
    expect(primaryNav).toContain('href="/alpha/matches?tab=open"');
    expect(primaryNav).toContain('href="/alpha/matches?tab=contacted"');
    expect(primaryNav).toContain('href="/alpha/matches?tab=saved"');
    expect(primaryNav).toContain('href="/alpha/matches?tab=hidden"');
    expect(primaryNav).toContain("lucide-heart");
    expect(primaryNav).toContain("lucide-phone-call");
    expect(primaryNav).toContain("lucide-bookmark");
    expect(primaryNav).toContain("lucide-eye-off");
    expect(primaryNav).toContain('aria-label="Hidden Profiles"');
    expect(primaryNav).not.toContain('aria-label="Hidden Profiles menu"');
    expect(primaryNav).not.toContain("My Profile");
    expect(primaryNav).not.toContain('role="menu"');

    // Account dropdown houses My Profile, Add Profile, Account Settings
    const dropdownMatch = navHtml.slice(navHtml.indexOf('role="menu"'));
    expect(dropdownMatch).toContain('href="/alpha/profile"');
    expect(dropdownMatch).toContain('href="/alpha/addprofile"');
    expect(dropdownMatch).toContain('href="/alpha/settings"');
    expect(dropdownMatch).toContain("My Profile");
    expect(dropdownMatch).toContain("Add Profile");
    expect(dropdownMatch).toContain("Account Settings");

    // My Profile header component removed
    const myProfileHtml = renderToStaticMarkup(
      React.createElement(MyProfilesClient, {
        unitDisplayName: "Alpha Community",
        apiBasePath: "/api/units/alpha",
        addProfileHref: "/alpha/addprofile",
        editBioDataPrefix: "/alpha/editBioData",
        matchesHref: "/alpha/matches?tab=open",
        initialProfiles: [],
        initialPrimaryProfileId: null,
        initialDefaultFilter: null,
        primaryCsrfToken: "tok",
      })
    );
    expect(myProfileHtml).not.toContain("Manage all Bride and Groom profiles");
    expect(myProfileHtml).not.toContain("Open Matches");

    // Matches header removed, tab order exact, Filter dropdown button present & inactive by default
    const sampleCard = {
      profileId: "p_sample_1",
      profileType: "GROOM" as const,
      candidateIdentity: "Groom" as const,
      fullName: "Arjun Rao",
      dateOfBirth: "1992-04-10",
      birthYearMonthDisplay: "1992-Apr",
      birthYearMonthKey: "1992-04",
      status: "NOT_VERIFIED" as const,
      visibility: "PUBLIC" as const,
      photos: [],
      candidateDetails: [],
      employment: [],
      education: [],
      familyDetails: [],
      contactDetails: [],
      contactDetailsVisible: false,
      createdAt: "2026-12-23T12:00:00.000Z",
      updatedAt: "2026-12-23T12:00:00.000Z",
    };
    const defaultFilter = deriveDefaultBirthFilter(sampleCard)!;

    const openHtml = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        unitDisplayName: "Alpha Community",
        apiBasePath: "/api/units/alpha",
        matchesBasePath: "/alpha/matches",
        myProfileHref: "/alpha/profile",
        addProfileHref: "/alpha/addprofile",
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
        initialData: {
          tab: "open",
          primaryProfile: sampleCard,
          allOwnProfilesCount: 1,
          defaultFilter,
          appliedFilter: defaultFilter,
          counts: { open: 3, received: 2, sent: 1, contacted: 4, saved: 5, hidden: 2 },
          items: [],
        },
      })
    );
    expect(openHtml).not.toContain("Explore candidate-profile matches");
    expect(openHtml).toContain('data-testid="matches-filter-btn"');
    expect(openHtml).toContain('data-filter-active="false"');
    expect(openHtml).not.toContain('data-testid="matches-filter-popover"');
    expect(openHtml).not.toContain('data-testid="add-private-profile-btn"');

    // Verify Matches tab bar displays STRICTLY 3 permanent tabs: Open | Received | Sent (no dropdown)
    const matchesTabNav = openHtml.slice(
      openHtml.indexOf('aria-label="Matches sections"'),
      openHtml.indexOf("</nav>")
    );
    const openTabIdx = matchesTabNav.indexOf("Open");
    const recTabIdx = matchesTabNav.indexOf("Received");
    const sentTabIdx = matchesTabNav.indexOf("Sent");
    expect(openTabIdx).toBeGreaterThan(-1);
    expect(recTabIdx).toBeGreaterThan(openTabIdx);
    expect(sentTabIdx).toBeGreaterThan(recTabIdx);
    expect(matchesTabNav).not.toContain("Contacted");
    expect(matchesTabNav).not.toContain("Saved");
    expect(matchesTabNav).not.toContain("Hidden");
    expect(openHtml).not.toContain("matches-mobile-dropdown-btn");

    // Saved Profiles shows "+ Add Private Profile" even with 0 public profiles
    const savedHtml = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        unitDisplayName: "Alpha Community",
        apiBasePath: "/api/units/alpha",
        matchesBasePath: "/alpha/matches",
        myProfileHref: "/alpha/profile",
        addProfileHref: "/alpha/addprofile",
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
        profileStatusCsrfToken: "tok",
        initialData: {
          tab: "saved",
          primaryProfile: null,
          allOwnProfilesCount: 0,
          defaultFilter: null,
          appliedFilter: { mode: "all" },
          counts: { open: 0, received: 0, sent: 0, contacted: 0, saved: 1, hidden: 0 },
          items: [
            {
              profile: {
                ...sampleCard,
                profileId: "priv_1",
                fullName: "Private Note Candidate",
                visibility: "PRIVATE",
                isPrivateProfile: true,
              },
              isPrivateProfile: true,
              alliance: {
                allianceId: "private_priv_1",
                recordKind: "PRIVATE_PROFILE",
                unitId: unitAlpha.unitId,
                orientationInitialized: false,
                role: "sender",
                interestState: "NONE",
                contactEnabled: false,
                contactEnabledAt: null,
                contacted: false,
                contactedAt: null,
                interestSentAt: null,
                interestAcceptedAt: null,
                interestCancelledAt: null,
                mySaved: true,
                mySavedAt: "2026-12-23T12:00:00.000Z",
                myHidden: false,
                myHiddenAt: null,
                sharedEvents: [],
                myPrivateEntries: [],
                updatedAt: "2026-12-23T12:00:00.000Z",
              },
            },
          ],
        },
      })
    );
    expect(savedHtml).toContain('data-testid="add-private-profile-btn"');
    expect(savedHtml).toContain('href="/alpha/addprofile?mode=private"');
    expect(savedHtml).toContain("Private Note Candidate");
    expect(savedHtml).toContain("Private");
    expect(savedHtml).not.toContain("Create a profile to start matching");

    // Reused AddProfileForm in private mode
    const addPrivateFormHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: seekerAuthor,
        isPrivateMode: true,
        referenceYear: 2026,
      })
    );
    expect(addPrivateFormHtml.toLowerCase()).toContain("private");

    // Shared SeekerProfileView & AllianceActivityPanel private rendering
    const privateCardHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: {
          ...sampleCard,
          status: "PRIVATE",
          isPrivateProfile: true,
          visibility: "PRIVATE",
        },
      })
    );
    expect(privateCardHtml).toContain('data-testid="private-profile-badge"');
    expect(privateCardHtml).toContain('data-profile-status="PRIVATE"');
    expect(privateCardHtml).not.toContain(">Pending<");
    expect(privateCardHtml).not.toContain(">Verified<");
    expect(privateCardHtml).not.toContain(">Ignored<");

    const privateActivityHtml = renderToStaticMarkup(
      React.createElement(AllianceActivityPanel, {
        apiBasePath: "/api/units/alpha",
        commentCsrfToken: "tok",
        alliance: {
          allianceId: "private_priv_1",
          recordKind: "PRIVATE_PROFILE",
          unitId: unitAlpha.unitId,
          orientationInitialized: false,
          role: "sender",
          interestState: "NONE",
          contactEnabled: false,
          contactEnabledAt: null,
          contacted: false,
          contactedAt: null,
          interestSentAt: null,
          interestAcceptedAt: null,
          interestCancelledAt: null,
          mySaved: true,
          mySavedAt: "2026-12-23T12:00:00.000Z",
          myHidden: false,
          myHiddenAt: null,
          sharedEvents: [],
          myPrivateEntries: [
            {
              entryId: "c1",
              authorId: seekerAuthor.yvUserId,
              authorProfileId: "priv_1",
              visibility: "PRIVATE",
              eventType: "PRIVATE_COMMENT",
              message: "My private observation",
              createdAt: "2026-12-23T12:00:00.000Z",
            },
          ],
          updatedAt: "2026-12-23T12:00:00.000Z",
        },
      })
    );
    expect(privateActivityHtml).toContain("Private Comments");
    expect(privateActivityHtml).toContain("My private observation");
    expect(privateActivityHtml).not.toContain("Shared Event");
  });

  it("enforces complete private-profile persistence, collision freedom, full comment CRUD, zero UnitAdmin/VMVAdmin/Seeker access, and public-profile/alliance isolation", async () => {
    const mockCentral = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-central-test-secret-999",
      assignedOwner: "yetvast-central-org",
      primaryOrigin: APP_ORIGIN,
    });
    globalThis.fetch = mockCentral.fetchImpl;

    // Seed a PUBLIC profile first from another seeker ("Meera Kapoor")
    await bindSeeker(otherSeeker);
    const publicBride = await seekerService.createSeeker(
      otherSeeker,
      {
        profileType: "BRIDE",
        firstName: "Meera",
        surname: "Kapoor",
        dateOfBirth: "1994-05-10",
        timeOfBirth: "09:15",
      },
      { unit: unitAlpha }
    );

    // Author has NO public profiles yet, and creates TWO private profiles (one with the SAME name as publicBride!)
    await bindSeeker(seekerAuthor);
    const privPost1 = await unitSeekersPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          profileType: "BRIDE",
          firstName: "Meera",
          surname: "Kapoor",
          dateOfBirth: "1994-05-10",
          timeOfBirth: "09:15",
          visibility: "PRIVATE",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(privPost1.status).toBe(201);
    const priv1 = (await privPost1.json()).seeker;
    expect(priv1.creationSource).toBe("PRIVATE_PROFILE_BY_USER");
    expect(priv1.visibility).toBe("PRIVATE");
    expect(priv1.status).toBe("PRIVATE");
    expect(priv1.ownerUserId).toBe(seekerAuthor.yvUserId);

    // Owner/system cannot transition a private profile to moderation statuses
    await expect(
      seekerService.updateSeekerStatus(priv1.seekerUniqueId, seekerAuthor, "NOT_VERIFIED", unitAlpha)
    ).rejects.toMatchObject({ status: 400, code: "PRIVATE_PROFILE_STATUS_LOCKED" });
    await expect(
      seekerService.updateSeekerStatus(priv1.seekerUniqueId, seekerAuthor, "IGNORED", unitAlpha)
    ).rejects.toMatchObject({ status: 400, code: "PRIVATE_PROFILE_STATUS_LOCKED" });

    const privPost2 = await unitSeekersPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          profileType: "GROOM",
          firstName: "Kabir",
          surname: "Desai",
          dateOfBirth: "1992-11-04",
          timeOfBirth: "06:45",
          visibility: "PRIVATE",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(privPost2.status).toBe(201);
    const priv2 = (await privPost2.json()).seeker;

    // Verify Alliance record created with NO fake receiver account/profile and empty sharedEvents
    const priv1Alliances = await getUnitDataPlane(unitAlpha).alliances.listAlliancesForProfile(
      priv1.seekerUniqueId
    );
    expect(priv1Alliances).toHaveLength(1);
    const privAlliance = priv1Alliances[0]!;
    expect(privAlliance.recordKind).toBe("PRIVATE_PROFILE");
    expect(privAlliance.senderId).toBe(seekerAuthor.yvUserId);
    expect(privAlliance.senderProfileId).toBe(priv1.seekerUniqueId);
    expect(privAlliance.receiverId).toBe("");
    expect(privAlliance.receiverProfileId).toBe("");
    expect(privAlliance.participantUserIds).toEqual([seekerAuthor.yvUserId]);
    expect(privAlliance.participantProfileIds).toEqual([priv1.seekerUniqueId]);
    expect(privAlliance.sharedEvents).toEqual([]);

    // Attach one JPEG photo + one PDF to priv1 to test photo isolation
    const jpgPath = `appData/units/${unitAlpha.unitId}/seekers/sk_priv1/01_photo.jpg`;
    const pdfPath = `appData/units/${unitAlpha.unitId}/seekers/sk_priv1/02_biodata.pdf`;
    mockCentral.repoFiles.set(jpgPath, {
      sha: "sha_p1_jpg",
      contentBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]).toString("base64"),
    });
    mockCentral.repoFiles.set(pdfPath, {
      sha: "sha_p1_pdf",
      contentBase64: Buffer.from("%PDF-1.4\nprivate\n").toString("base64"),
    });
    await getUnitDataPlane(unitAlpha).seekers.updateSeeker({
      ...priv1,
      storageSeekerId: "sk_priv1",
      uploadedFiles: [
        {
          fileId: "priv_img_1",
          seekerId: "sk_priv1",
          unitId: unitAlpha.unitId,
          candidateProfileId: priv1.seekerUniqueId,
          fileIndex: 1,
          originalFileName: "photo.jpg",
          storedFileName: "01_photo.jpg",
          githubPath: jpgPath,
          githubSha: "sha_p1_jpg",
          mimeType: "image/jpeg",
          fileSize: 6,
          contentSha256: "p1a",
          uploadedAt: "2026-12-23T12:00:00.000Z",
          uploadTimestamp: "2026Dec23120000",
          uploadedByYvUserId: seekerAuthor.yvUserId,
        },
        {
          fileId: "priv_pdf_1",
          seekerId: "sk_priv1",
          unitId: unitAlpha.unitId,
          candidateProfileId: priv1.seekerUniqueId,
          fileIndex: 2,
          originalFileName: "doc.pdf",
          storedFileName: "02_biodata.pdf",
          githubPath: pdfPath,
          githubSha: "sha_p1_pdf",
          mimeType: "application/pdf",
          fileSize: 16,
          contentSha256: "p1b",
          uploadedAt: "2026-12-23T12:00:00.000Z",
          uploadTimestamp: "2026Dec23120000",
          uploadedByYvUserId: seekerAuthor.yvUserId,
        },
      ],
    });

    // Private profiles excluded from My Profile and CANNOT be designated primary
    const ownProfilesRes = await seekerProfilesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/profiles`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const ownProfilesJson = await ownProfilesRes.json();
    expect(ownProfilesJson.profiles).toHaveLength(0);
    expect(ownProfilesJson.primaryProfileId).toBeNull();

    const setPrivPrimary = await primaryProfilePatch(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(seekerAuthor, "seeker-primary-profile"),
        },
        body: JSON.stringify({ profileId: priv1.seekerUniqueId }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(setPrivPrimary.status).toBeGreaterThanOrEqual(400);

    // Author sees BOTH private profiles in Saved Profiles even with 0 public profiles
    const savedRes = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=saved&filterMode=all`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(savedRes.status).toBe(200);
    const savedJson = await savedRes.json();
    expect(savedJson.items.map((i: { profile: { profileId: string } }) => i.profile.profileId).sort()).toEqual(
      [priv1.seekerUniqueId, priv2.seekerUniqueId].sort()
    );

    // Removing a saved private profile via UNSAVE removes it from Saved WITHOUT deleting the underlying seeker record
    const unsavePrivRes = await allianceActionPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(seekerAuthor, "seeker-alliance-action"),
        },
        body: JSON.stringify({
          action: "UNSAVE",
          actorProfileId: priv2.seekerUniqueId,
          targetProfileId: priv2.seekerUniqueId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(unsavePrivRes.status).toBe(200);
    const unsavePrivJson = await unsavePrivRes.json();
    expect(unsavePrivJson.alliance.mySaved).toBe(false);
    // Underlying seeker record remains intact (not deleted!)
    const priv2StillExists = await getUnitDataPlane(unitAlpha).seekers.getSeekerById(
      priv2.seekerUniqueId
    );
    expect(priv2StillExists).not.toBeNull();
    expect(priv2StillExists?.isDeleted).toBe(false);
    expect(priv2StillExists?.status).toBe("PRIVATE");
    // And priv2 is removed from Saved Profiles list
    const savedAfterUnsave = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=saved&filterMode=all`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const savedAfterJson = await savedAfterUnsave.json();
    expect(savedAfterJson.items.map((i: { profile: { profileId: string } }) => i.profile.profileId)).toEqual(
      [priv1.seekerUniqueId]
    );

    // Owner can HIDE priv1 (moves Saved -> Hidden without changing PRIVATE status/visibility or deleting)
    const hidePrivRes = await allianceActionPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(seekerAuthor, "seeker-alliance-action"),
        },
        body: JSON.stringify({
          action: "HIDE",
          actorProfileId: priv1.seekerUniqueId,
          targetProfileId: priv1.seekerUniqueId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(hidePrivRes.status).toBe(200);
    const priv1AfterHide = await getUnitDataPlane(unitAlpha).seekers.getSeekerById(
      priv1.seekerUniqueId
    );
    expect(priv1AfterHide?.isDeleted).toBe(false);
    expect(priv1AfterHide?.status).toBe("PRIVATE");
    expect(priv1AfterHide?.visibility).toBe("PRIVATE");

    const hiddenAfterHide = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=hidden&filterMode=all`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const hiddenJson = await hiddenAfterHide.json();
    expect(hiddenJson.items.map((i: { profile: { profileId: string } }) => i.profile.profileId)).toEqual(
      [priv1.seekerUniqueId]
    );

    // Owner can UNHIDE priv1 back to Saved Profiles
    const unhidePrivRes = await allianceActionPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(seekerAuthor, "seeker-alliance-action"),
        },
        body: JSON.stringify({
          action: "UNHIDE",
          actorProfileId: priv1.seekerUniqueId,
          targetProfileId: priv1.seekerUniqueId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(unhidePrivRes.status).toBe(200);
    const savedAfterUnhide = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=saved&filterMode=all`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const savedUnhideJson = await savedAfterUnhide.json();
    expect(savedUnhideJson.items.map((i: { profile: { profileId: string } }) => i.profile.profileId)).toEqual(
      [priv1.seekerUniqueId]
    );

    // Author CAN view own private profile photo (200), PDF remains blocked (403)
    const authorPhotoRes = await matchPhotoGet(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/matches/photos/${priv1.seekerUniqueId}/priv_img_1`
      ),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          candidateProfileId: priv1.seekerUniqueId,
          fileId: "priv_img_1",
        }),
      }
    );
    expect(authorPhotoRes.status).toBe(200);

    const authorPdfRes = await matchPhotoGet(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/matches/photos/${priv1.seekerUniqueId}/priv_pdf_1`
      ),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          candidateProfileId: priv1.seekerUniqueId,
          fileId: "priv_pdf_1",
        }),
      }
    );
    expect(authorPdfRes.status).toBe(403);

    // Full private comment CRUD by author, preserved across profile edits
    const commentToken = issueCsrfToken(seekerAuthor, "seeker-alliance-comment");
    const addComment1 = await allianceCommentsPost(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: APP_ORIGIN,
            "x-csrf-token": commentToken,
          },
          body: JSON.stringify({ message: "First private note" }),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: privAlliance.allianceId }) }
    );
    expect(addComment1.status).toBe(201);
    const entry1Id = (await addComment1.json()).comment.entryId;

    const addComment2 = await allianceCommentsPost(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            origin: APP_ORIGIN,
            "x-csrf-token": commentToken,
          },
          body: JSON.stringify({ message: "Second private note" }),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: privAlliance.allianceId }) }
    );
    expect(addComment2.status).toBe(201);
    const entry2Id = (await addComment2.json()).comment.entryId;

    const editRes = await allianceCommentPatch(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments/${entry1Id}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            origin: APP_ORIGIN,
            "x-csrf-token": commentToken,
          },
          body: JSON.stringify({ message: "First private note — edited" }),
        }
      ),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          allianceId: privAlliance.allianceId,
          entryId: entry1Id,
        }),
      }
    );
    expect(editRes.status).toBe(200);
    const editedComments = (await editRes.json()).comments as Array<{
      entryId: string;
      eventType: string;
      message: string;
    }>;
    expect(
      editedComments.some(
        (c) => c.entryId === entry1Id && c.message === "First private note — edited"
      )
    ).toBe(true);

    const delCommentRes = await allianceCommentDelete(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments/${entry2Id}`,
        {
          method: "DELETE",
          headers: {
            origin: APP_ORIGIN,
            "x-csrf-token": commentToken,
          },
        }
      ),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          allianceId: privAlliance.allianceId,
          entryId: entry2Id,
        }),
      }
    );
    expect(delCommentRes.status).toBe(200);
    const afterDeleteComments = (await delCommentRes.json()).comments as Array<{
      entryId: string;
      eventType: string;
      message: string;
    }>;
    expect(afterDeleteComments.filter((c) => c.eventType === "PRIVATE_COMMENT")).toHaveLength(1);
    expect(afterDeleteComments.some((c) => c.entryId === entry2Id)).toBe(false);

    // Edit the private profile itself -> private comments preserved & sharedEvents still empty
    const putPrivRes = await unitSeekerPut(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${priv1.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
        body: JSON.stringify({
          biodata: priv1.biodata,
          profileType: "BRIDE",
          dateOfBirth: "1994-06-12",
          timeOfBirth: "10:00",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: priv1.seekerUniqueId }) }
    );
    expect(putPrivRes.status).toBe(200);

    const commentsAfterEdit = await allianceCommentsGet(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments`
      ),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: privAlliance.allianceId }) }
    );
    const afterEditJson = await commentsAfterEdit.json();
    const afterEditUserComments = (
      afterEditJson.comments as Array<{ eventType: string; message: string }>
    ).filter((c) => c.eventType === "PRIVATE_COMMENT");
    expect(afterEditUserComments).toHaveLength(1);
    expect(afterEditUserComments[0]!.message).toBe("First private note — edited");

    const eventsAfterEdit = await allianceEventsGet(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/events`
      ),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: privAlliance.allianceId }) }
    );
    expect(eventsAfterEdit.status).toBe(404);

    // --- STRICT ISOLATION AGAINST OTHER SEEKERS ---
    await bindSeeker(thirdSeeker);
    const thirdGroom = await seekerService.createSeeker(
      thirdSeeker,
      {
        profileType: "GROOM",
        firstName: "Dev",
        surname: "Patel",
        dateOfBirth: "1990-02-01",
        timeOfBirth: "08:00",
      },
      { unit: unitAlpha }
    );

    // Private profiles NEVER appear in Open Profiles or any other tab for another Seeker
    const thirdOpen = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=all`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const thirdOpenJson = await thirdOpen.json();
    expect(thirdOpenJson.items.map((i: { profile: { profileId: string } }) => i.profile.profileId)).toEqual([
      publicBride.seekerUniqueId,
    ]);
    const thirdSaved = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=saved&filterMode=all`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect((await thirdSaved.json()).items).toHaveLength(0);

    // Targeting private profile in Alliance action fails closed
    const badAction = await allianceActionPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(thirdSeeker, "seeker-alliance-action"),
        },
        body: JSON.stringify({
          action: "SEND_INTEREST",
          actorProfileId: thirdGroom.seekerUniqueId,
          targetProfileId: priv1.seekerUniqueId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(badAction.status).toBe(404);

    // Direct GET/PUT/files/photo/comments on private profile return 404 (or 403 for comment outsider)
    expect(
      (
        await unitSeekerGet(
          new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${priv1.seekerUniqueId}`),
          { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: priv1.seekerUniqueId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await unitSeekerPut(
          new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${priv1.seekerUniqueId}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
            body: JSON.stringify({ biodata: priv1.biodata }),
          }),
          { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: priv1.seekerUniqueId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await unitSeekerFilesGet(
          new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${priv1.seekerUniqueId}/files`),
          { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: priv1.seekerUniqueId }) }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await matchPhotoGet(
          new NextRequest(
            `${APP_ORIGIN}/api/units/alpha/matches/photos/${priv1.seekerUniqueId}/priv_img_1`
          ),
          {
            params: Promise.resolve({
              unitSlug: "alpha",
              candidateProfileId: priv1.seekerUniqueId,
              fileId: "priv_img_1",
            }),
          }
        )
      ).status
    ).toBe(404);
    expect(
      (
        await allianceCommentsGet(
          new NextRequest(
            `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments`
          ),
          { params: Promise.resolve({ unitSlug: "alpha", allianceId: privAlliance.allianceId }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await allianceCommentPatch(
          new NextRequest(
            `${APP_ORIGIN}/api/units/alpha/alliances/${privAlliance.allianceId}/comments/${entry1Id}`,
            {
              method: "PATCH",
              headers: {
                "Content-Type": "application/json",
                origin: APP_ORIGIN,
                "x-csrf-token": issueCsrfToken(thirdSeeker, "seeker-alliance-comment"),
              },
              body: JSON.stringify({ message: "tamper" }),
            }
          ),
          {
            params: Promise.resolve({
              unitSlug: "alpha",
              allianceId: privAlliance.allianceId,
              entryId: entry1Id,
            }),
          }
        )
      ).status
    ).toBe(403);

    // --- STRICT ISOLATION AGAINST BOTH UNITADMIN AND VMVADMIN ---
    for (const admin of [unitAdminAlpha, vmvAdmin]) {
      bindAdmin(admin);
      expect(
        (
          await unitSeekerGet(
            new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${priv1.seekerUniqueId}`),
            {
              params: Promise.resolve({
                unitSlug: "alpha",
                seekerUniqueId: priv1.seekerUniqueId,
              }),
            }
          )
        ).status
      ).toBe(404);
      expect(
        (
          await unitSeekerFilesGet(
            new NextRequest(
              `${APP_ORIGIN}/api/units/alpha/seekers/${priv1.seekerUniqueId}/files`
            ),
            {
              params: Promise.resolve({
                unitSlug: "alpha",
                seekerUniqueId: priv1.seekerUniqueId,
              }),
            }
          )
        ).status
      ).toBe(404);
      expect(
        (
          await unitAdminUnifiedStatusPatch(
            new NextRequest(
              `${APP_ORIGIN}/api/units/alpha/admin/unified-profiles/${priv1.seekerUniqueId}/status`,
              {
                method: "PATCH",
                headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
                body: JSON.stringify({ status: "VERIFIED" }),
              }
            ),
            { params: Promise.resolve({ unitSlug: "alpha", profileId: priv1.seekerUniqueId }) }
          )
        ).status
      ).toBe(404);
      const adminSeekersJson = await (
        await unitAdminSeekersGet(
          new NextRequest(`${APP_ORIGIN}/api/units/alpha/admin/seekers`),
          { params: Promise.resolve({ unitSlug: "alpha" }) }
        )
      ).json();
      expect(
        adminSeekersJson.seekers.some(
          (s: { seekerUniqueId: string }) => s.seekerUniqueId === priv1.seekerUniqueId
        )
      ).toBe(false);

      const unifiedJson = await (
        await unitAdminUnifiedProfilesGet(
          new NextRequest(`${APP_ORIGIN}/api/units/alpha/admin/unified-profiles`),
          { params: Promise.resolve({ unitSlug: "alpha" }) }
        )
      ).json();
      expect(
        unifiedJson.profiles.some(
          (p: { profileId: string }) => p.profileId === priv1.seekerUniqueId
        )
      ).toBe(false);
    }

    // Author deletes priv2 -> public profiles & normal Alliance pair remain unaffected
    await bindSeeker(seekerAuthor);
    const delPriv2 = await unitSeekerDelete(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${priv2.seekerUniqueId}`, {
        method: "DELETE",
        headers: {
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(seekerAuthor, "seeker-profile-status"),
        },
      }),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: priv2.seekerUniqueId }) }
    );
    expect(delPriv2.status).toBe(200);

    // Public alliance pair still works normally between thirdGroom and publicBride
    const pairResult = await allianceService.performAction(
      makeAuthCtx(thirdSeeker, unitAlpha),
      unitAlpha,
      {
        action: "SEND_INTEREST",
        actorProfileId: thirdGroom.seekerUniqueId,
        targetProfileId: publicBride.seekerUniqueId,
      }
    );
    expect(pairResult.alliance.interestState).toBe("SENT");

    // Public GET /api/units/alpha/seekers only returns author's non-private records
    const authorPublicSeekers = await unitSeekersGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect((await authorPublicSeekers.json()).seekers).toHaveLength(0);
  });

  it("renders redesigned UnitAdmin Dashboard, deduplicates unified profiles, excludes private records, filters by count cards, and persists status dropdown transitions", async () => {
    // 1. Seed 1 public Seeker, 1 private Seeker (MUST be excluded), 1 duplicate submission-linked legacy profile (MUST be deduplicated), and 1 unlinked legacy profile (MUST appear)
    await bindSeeker(otherSeeker);
    const pubSeeker = await seekerService.createSeeker(
      otherSeeker,
      {
        profileType: "BRIDE",
        firstName: "Anjali",
        surname: "Verma",
        dateOfBirth: "1995-03-14",
        timeOfBirth: "08:30",
      },
      { unit: unitAlpha }
    );
    await seekerService.createSeeker(
      otherSeeker,
      {
        profileType: "GROOM",
        firstName: "Secret",
        surname: "Candidate",
        dateOfBirth: "1991-01-01",
        timeOfBirth: "07:00",
        visibility: "PRIVATE",
      },
      { unit: unitAlpha }
    );

    const dataPlane = getUnitDataPlane(unitAlpha);
    // Duplicate submission-linked legacy profile matching pubSeeker's owner + name
    await dataPlane.profiles.saveProfile({
      profileId: "prof_dup_1",
      name: "Anjali Verma",
      details: [{ id: "d1", label: "Profile Type", value: "Bride", sortOrder: 1 }],
      status: "VERIFIED",
      tags: [],
      creationSource: "UNIT_ADMIN",
      createdBy: "kiran@example.test",
      createdByUserId: otherSeeker.yvUserId,
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
      moderationHistory: [],
      isDeleted: false,
    });
    await dataPlane.seekerSubmissions.saveSubmission({
      submissionId: "ssub_dup_1",
      uid: otherSeeker.yvUserId,
      userDisplayName: "Kiran Other",
      userEmail: "kiran@example.test",
      selection: "LOOKING_FOR_GROOM",
      seekerGender: "FEMALE",
      lookingFor: "MALE",
      candidateName: "Anjali Verma",
      isTestSubmission: false,
      profileStatus: "APPROVED",
      documentPaths: [],
      documentCount: 0,
      profileId: "prof_dup_1",
      createdAt: "2026-12-22T10:00:00.000Z",
      updatedAt: "2026-12-22T10:00:00.000Z",
    });

    // Unlinked standalone legacy profile -> MUST appear!
    await dataPlane.profiles.saveProfile({
      profileId: "prof_legacy_only",
      name: "Raghav Joshi",
      details: [
        { id: "d1", label: "Profile Type", value: "Groom", sortOrder: 1 },
        { id: "d2", label: "Date of Birth", value: "1990-09-20", sortOrder: 2 },
      ],
      status: "VERIFIED",
      tags: ["Verified by Admin"],
      creationSource: "UNIT_ADMIN",
      createdBy: "unitadmin@alpha.test",
      createdByUserId: unitAdminAlpha.yvUserId,
      createdAt: "2026-12-21T10:00:00.000Z",
      updatedAt: "2026-12-21T10:00:00.000Z",
      moderationHistory: [],
      isDeleted: false,
    });

    // Dashboard SSR layout assertions
    const dashboardHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: unitAdminAlpha,
        unitSlug: "alpha",
        unitDisplayName: "Alpha Community",
        initialProfiles: [
          {
            profileId: pubSeeker.seekerUniqueId,
            sourceCollection: "seekers",
            profileName: "Anjali Verma",
            profileType: "Bride",
            dateOfBirthDisplay: "1995-Mar",
            ownerDisplay: "anjali@example.com",
            createdByLabel: "Seeker",
            status: "NOT_VERIFIED",
            createdAt: pubSeeker.createdAt,
            updatedAt: pubSeeker.updatedAt,
            cardDto: toCandidateProfileCardDto(pubSeeker, unitAlpha, {
              audience: "owner",
              isPrimary: false,
              contactDetailsVisible: true,
            }),
          },
        ],
        initialStats: {
          totalProfiles: 2,
          pendingProfiles: 1,
          verifiedProfiles: 1,
          ignoredProfiles: 0,
          addedByAdmin: 99,
          addedBySeeker: 99,
        },
      })
    );
    expect(dashboardHtml).toContain('data-testid="admin-count-card-ALL"');
    expect(dashboardHtml).toContain('aria-pressed="true"');
    expect(dashboardHtml).toContain("Total Profiles");
    expect(dashboardHtml).toContain("Not Verified");
    expect(dashboardHtml).not.toContain("Pending Review");
    expect(dashboardHtml).toContain("Verified");
    expect(dashboardHtml).toContain("Ignored");
    expect(dashboardHtml).not.toContain("Added by UnitAdmin");
    expect(dashboardHtml).not.toContain("Candidate Profiles");
    expect(dashboardHtml).not.toContain("Seeker Profiles");
    expect(dashboardHtml).not.toContain("Document Submissions");
    expect(dashboardHtml).not.toContain("Seeker Biodata");
    expect(dashboardHtml).not.toContain("Registered Seekers");

    const theadMatch = dashboardHtml.match(/<thead>[\s\S]*?<\/thead>/)?.[0] ?? "";
    const headers = Array.from(theadMatch.matchAll(/<th>([^<]+)<\/th>/g)).map((m) => m[1]);
    expect(headers).toEqual([
      "Profile Name",
      "Profile Type",
      "Date of Birth",
      "Owner",
      "Created By",
      "Status",
    ]);

    // Non-admin Seeker denied from unified profiles API (403)
    await bindSeeker(otherSeeker);
    expect(
      (
        await unitAdminUnifiedProfilesGet(
          new NextRequest(`${APP_ORIGIN}/api/units/alpha/admin/unified-profiles`),
          { params: Promise.resolve({ unitSlug: "alpha" }) }
        )
      ).status
    ).toBe(403);

    // UnitAdmin sees exactly 2 deduplicated non-private profiles (Anjali Verma + Raghav Joshi)
    bindAdmin(unitAdminAlpha);
    const listAll = await adminProfilesService.listUnifiedProfiles(unitAdminAlpha, unitAlpha);
    expect(listAll.counts).toEqual({
      totalProfiles: 2,
      pendingProfiles: 1,
      verifiedProfiles: 1,
      ignoredProfiles: 0,
    });
    expect(listAll.profiles.map((p) => p.profileName).sort()).toEqual([
      "Anjali Verma",
      "Raghav Joshi",
    ]);

    // Filter by VERIFIED + search
    const verifiedOnly = await adminProfilesService.listUnifiedProfiles(
      unitAdminAlpha,
      unitAlpha,
      { status: "VERIFIED" }
    );
    expect(verifiedOnly.profiles.map((p) => p.profileId)).toEqual(["prof_legacy_only"]);

    const searchHit = await adminProfilesService.listUnifiedProfiles(
      unitAdminAlpha,
      unitAlpha,
      { search: "anjali" }
    );
    expect(searchHit.profiles.map((p) => p.profileId)).toEqual([pubSeeker.seekerUniqueId]);

    // Status transitions via API: NOT_VERIFIED -> VERIFIED -> IGNORED -> NOT_VERIFIED
    for (const nextStatus of ["VERIFIED", "IGNORED", "NOT_VERIFIED"] as const) {
      const res = await unitAdminUnifiedStatusPatch(
        new NextRequest(
          `${APP_ORIGIN}/api/units/alpha/admin/unified-profiles/${pubSeeker.seekerUniqueId}/status`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
            body: JSON.stringify({ status: nextStatus }),
          }
        ),
        { params: Promise.resolve({ unitSlug: "alpha", profileId: pubSeeker.seekerUniqueId }) }
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.profile.status).toBe(nextStatus);
      expect(json.counts.totalProfiles).toBe(2);
    }

    // Legacy profile status transition also persists
    const legacyPatch = await unitAdminUnifiedStatusPatch(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/admin/unified-profiles/prof_legacy_only/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json", origin: APP_ORIGIN },
          body: JSON.stringify({ status: "IGNORED" }),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", profileId: "prof_legacy_only" }) }
    );
    expect(legacyPatch.status).toBe(200);
    expect((await legacyPatch.json()).counts.ignoredProfiles).toBe(1);

    // Ensure SeekerProfileView displays non-private public card consistently for UnitAdmin modal reuse
    const pubCardDto = toCandidateProfileCardDto(pubSeeker, unitAlpha, {
      audience: "owner",
      isPrimary: false,
      contactDetailsVisible: true,
    });
    const modalViewHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: pubCardDto,
        showProfileTypeBadge: true,
      })
    );
    expect(modalViewHtml).toContain("Anjali Verma");
    expect(modalViewHtml).toContain("1995-Mar");
    expect(modalViewHtml).not.toContain('data-testid="private-profile-badge"');
  });
});
