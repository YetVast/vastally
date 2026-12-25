import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import { AnonymousNoteInfoModal } from "@/components/seeker/AnonymousNoteInfoModal";
import { ShareProfileModal } from "@/components/seeker/ShareProfileModal";
import { SharedProfileClient } from "@/components/seeker/SharedProfileClient";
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
import {
  buildSanitizedDeviceMetadata,
  extractReferrerDomain,
  NOT_AVAILABLE_LABEL,
  parseUserAgentDetails,
} from "@/lib/seeker/device-metadata";
import { formatFullBirthDate } from "@/lib/seeker/match-filters";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
} from "@/lib/seeker/share";
import {
  ANON_NOTE_IP_TOKEN_MAX,
  deriveEphemeralIpBucketKey,
  hashShareToken,
  resetAnonymousNoteRateLimitsForTesting,
} from "@/lib/seeker/share-token";
import { buildSharedProfilePageMetadata, renderSharedProfilePage } from "@/lib/vmv/unit-pages";
import { allianceService } from "@/services/alliance.service";
import { profileShareService } from "@/services/profile-share.service";
import { seekerService } from "@/services/seeker.service";
import {
  getSharedProfileForAnonymousToken,
  getSharedProfileForViewer,
  getSharedProfileMetadata,
} from "@/services/shared-profile.service";
import { handleAnonymousShareNotePost } from "@/lib/api/profile-share-handlers";
import { NextRequest } from "next/server";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

vi.stubGlobal("React", React);

vi.mock("next/navigation", () => ({
  usePathname: () => "/vmv1test/profile/HARSHIT1998Jul231010P",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

const unitTest: UnitRecord = {
  unitId: "unit_vmv1test_2026",
  slug: "vmv1test",
  name: "vmv1test",
  displayName: "vmv1test",
  unitAdmins: [
    {
      yvUserId: "yv_admin_vmv1",
      email: "admin@vmv1test.test",
      displayName: "VMV1 Admin",
      status: "ACTIVE",
      assignedAt: "2026-12-01T00:00:00.000Z",
      assignedByYvUserId: "yv_root",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  unitAdminEmails: ["admin@vmv1test.test"],
  activeUnitAdminUserIds: ["yv_admin_vmv1"],
  pendingUnitAdminEmails: [],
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
    githubRepoName: "YVSApps_Data_VastMatchesVerse",
    provisioningStatus: "READY",
  },
  storageConfig: {
    mode: "unit_scoped_firestore",
    githubRepoName: "YVSApps_Data_VastMatchesVerse",
    provisioningStatus: "READY",
  },
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  createdByYvUserId: "yv_root",
  createdByUserId: "yv_root",
};

const unitOther: UnitRecord = {
  ...unitTest,
  unitId: "unit_other_2026",
  slug: "otherunit",
  name: "otherunit",
  displayName: "otherunit",
  unitAdmins: [],
  unitAdminEmails: [],
  activeUnitAdminUserIds: [],
};

const authorUser: VastSessionUser = {
  yvUserId: "yv_author_secret_id_999",
  displayName: "Private Author",
  email: "author@vmv1test.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const groomUser: VastSessionUser = {
  yvUserId: "yv_groom_secret_id_111",
  displayName: "Rohan Viewer",
  email: "rohan@vmv1test.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const otherUser: VastSessionUser = {
  yvUserId: "yv_other_user_222",
  displayName: "Other User",
  email: "other@vmv1test.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const unitAdminUser: VastSessionUser = {
  yvUserId: "yv_admin_vmv1",
  displayName: "VMV1 Admin",
  email: "admin@vmv1test.test",
  emailVerified: true,
  role: "UNIT_ADMIN",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

function makeCtx(
  user: VastSessionUser,
  unit: UnitRecord,
  platformRole: ServerAuthorizationContext["platformRole"] = "SEEKER",
  assignedUnitIds: string[] = []
): ServerAuthorizationContext {
  return {
    user,
    userId: user.yvUserId,
    platformRole,
    activeUnitId: unit.unitId,
    unitSlug: unit.slug,
    unitRole:
      platformRole === "VMV_ADMIN" ||
      (platformRole === "UNIT_ADMIN" && assignedUnitIds.includes(unit.unitId))
        ? "UNIT_ADMIN"
        : "SEEKER",
    assignedUnitIds,
    session: {
      isValid: true,
      sessionId: user.sessionId || "sess_test_1",
      revoked: false,
      issuedAt: "2026-12-25T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
    },
  };
}

async function registerSeeker(user: VastSessionUser, unit: UnitRecord) {
  const vmvSeekers = await import("@/lib/db").then((m) => m.getVmvSeekerStore());
  const res = await vmvSeekers.resolveOrLinkOrCreateAtomic({
    yvUserId: user.yvUserId,
    unitId: unit.unitId,
    unitSlug: unit.slug,
    email: user.email,
    emailNormalized: (user.email || "").toLowerCase(),
    emailVerified: true,
    displayName: user.displayName,
    now: new Date("2026-12-25T00:00:00.000Z"),
  });
  if (!res.ok) throw new Error(res.message);
  return res.seeker;
}

describe("VMV Share Profile UI Refinement & Optional Public Notes", () => {
  beforeEach(async () => {
    resetAllStoresForTesting();
    resetAnonymousNoteRateLimitsForTesting();
    mockSessionHolder.user = null;
    process.env.SESSION_SECRET = "test-secret-vmv-share-permissions-2026";
    process.env.YETVAST_VMV_ADMIN_USER_ID = "yv_root_vmv_admin";

    const controlStore = new InMemoryVmvControlPlaneStore();
    await controlStore.createUnitAtomic(unitTest);
    await controlStore.createUnitAtomic(unitOther);
    setVmvControlPlaneStoreForTesting(controlStore);
    setVmvSeekerStoreForTesting(new InMemoryVmvSeekerStore());
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
  });

  it("renders exact two-line preview with full DOB (no Bride/Groom, DOB:, Unit:, or marketing text) across popup, message, and OG metadata", async () => {
    await registerSeeker(authorUser, unitTest);
    const created = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Harshita",
        surname: "Gowda",
        dateOfBirth: "1998-07-23",
        timeOfBirth: "10:15",
      },
      { unit: unitTest }
    );

    expect(formatFullBirthDate("1998-07-23")).toBe("1998-Jul-23");
    expect(formatFullBirthDate("1998-07-03")).toBe("1998-Jul-03");
    expect(formatFullBirthDate("1998-07")).toBe("1998-Jul");

    const sampleDto: CandidateProfileCardDto = {
      profileId: created.seekerUniqueId,
      profileType: "BRIDE",
      candidateIdentity: "Bride",
      fullName: "Harshita Gowda",
      dateOfBirth: "1998-07",
      shareDateOfBirth: "1998-Jul-23",
      birthYearMonthDisplay: "1998-Jul",
      birthYearMonthKey: "1998-07",
      status: "NOT_VERIFIED",
      visibility: "PUBLIC",
      photos: [],
      candidateDetails: [],
      employment: [],
      education: [],
      familyDetails: [],
      contactDetails: [],
      contactDetailsVisible: false,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    };

    const meta = buildProfileShareMetadata(sampleDto, {
      unitSlug: "vmv1test",
      unitDisplayName: "vmv1test",
    });
    const url = buildShareProfileUrl(
      "vmv1test",
      created.seekerUniqueId,
      "https://vmv.yetvast.com"
    );
    const message = buildProfileShareMessage(meta, url);
    expect(message).toBe(`Harshita Gowda (vmv1test)\n1998-Jul-23\n${url}`);

    const ogMeta = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: created.seekerUniqueId,
    });
    expect(ogMeta.title).toBe("Harshita Gowda (vmv1test)");
    expect(ogMeta.description).toBe("1998-Jul-23");
    expect(ogMeta.openGraph?.title).toBe("Harshita Gowda (vmv1test)");
    expect(ogMeta.openGraph?.description).toBe("1998-Jul-23");
    expect(ogMeta.openGraph?.siteName).toBeUndefined();
    const ogSerialized = JSON.stringify(ogMeta);
    expect(ogSerialized).not.toContain("Bride");
    expect(ogSerialized).not.toContain("DOB:");
    expect(ogSerialized).not.toContain("Unit:");
    expect(ogSerialized).not.toContain("Shared via Vivaha Maha Vedika");
    expect(ogSerialized).not.toContain("Yet Vast Auth");

    const modalHtml = renderToStaticMarkup(
      React.createElement(ShareProfileModal, {
        open: true,
        profile: sampleDto,
        unit: { unitSlug: "vmv1test", unitDisplayName: "vmv1test" },
        onClose: () => {},
      })
    );
    expect(modalHtml).toContain("Harshita Gowda (vmv1test)");
    expect(modalHtml).toContain("1998-Jul-23");
    expect(modalHtml).not.toContain("Profile Name");
    expect(modalHtml).not.toContain("Profile Type");
    expect(modalHtml).not.toContain("Date of Birth");
    expect(modalHtml).not.toContain("Unit Name");
    expect(modalHtml).not.toContain("Bride");
    expect(modalHtml).not.toContain("Shared via Vivaha Maha Vedika");
    // Checkbox appears immediately above Shareable Profile URL and defaults unchecked
    const checkboxIdx = modalHtml.indexOf("Anyone can add notes");
    const urlFieldIdx = modalHtml.indexOf("Shareable Profile URL");
    expect(checkboxIdx).toBeGreaterThan(-1);
    expect(urlFieldIdx).toBeGreaterThan(checkboxIdx);
    expect(modalHtml).not.toContain('data-testid="share-profile-modal-public-notes-checkbox" checked');
    // Public feed hides the checkbox
    const publicModalHtml = renderToStaticMarkup(
      React.createElement(ShareProfileModal, {
        open: true,
        profile: sampleDto,
        unit: { unitSlug: "vmv1test", unitDisplayName: "vmv1test" },
        allowPublicNotesOption: false,
        onClose: () => {},
      })
    );
    expect(publicModalHtml).not.toContain("Anyone can add notes");
  });

  it("issues hashed capability tokens without leaking user/DB IDs, isolates private profiles, supports anonymous notes as Someone with device metadata, and enforces revocation", async () => {
    await registerSeeker(authorUser, unitTest);
    await registerSeeker(groomUser, unitTest);
    await registerSeeker(otherUser, unitTest);

    const privateProfile = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Harshita",
        surname: "Gowda",
        dateOfBirth: "1998-07-23",
        timeOfBirth: "10:15",
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );

    const authorCtx = makeCtx(authorUser, unitTest);
    const otherCtx = makeCtx(otherUser, unitTest);
    const adminCtx = makeCtx(unitAdminUser, unitTest, "UNIT_ADMIN", [unitTest.unitId]);

    // Unauthorized callers CANNOT create share links on another author's private profile
    await expect(
      profileShareService.createPublicNoteShareLink(
        otherCtx,
        unitTest,
        privateProfile.seekerUniqueId
      )
    ).rejects.toThrow(/not found/i);
    await expect(
      profileShareService.createPublicNoteShareLink(
        adminCtx,
        unitTest,
        privateProfile.seekerUniqueId
      )
    ).rejects.toThrow(/not found/i);

    // Author creates a public-note share link
    const createdLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId
    );
    expect(createdLink.shareToken.startsWith("ps1.")).toBe(true);
    expect(createdLink.shareToken).not.toContain(authorUser.yvUserId);
    expect(createdLink.shareToken).not.toContain(privateProfile.seekerUniqueId);
    expect(createdLink.shareToken).not.toContain(unitTest.unitId);
    expect(createdLink.sharePath).toBe(
      `/vmv1test/profile/${encodeURIComponent(privateProfile.seekerUniqueId)}?share=${encodeURIComponent(createdLink.shareToken)}`
    );

    // Raw token is NEVER stored server-side; only SHA-256 hash is persisted
    const storedHash = hashShareToken(createdLink.shareToken);
    const storedRecord = await getUnitDataPlane(unitTest).shareTokens.getByTokenHash(
      storedHash
    );
    expect(storedRecord).not.toBeNull();
    expect(storedRecord?.tokenHash).toBe(storedHash);
    expect(JSON.stringify(storedRecord)).not.toContain(createdLink.shareToken);

    // Global profile remains strictly PRIVATE (no global exposure without token)
    const refreshedSeeker = await getUnitDataPlane(unitTest).seekers.getSeekerById(
      privateProfile.seekerUniqueId
    );
    expect(refreshedSeeker?.visibility).toBe("PRIVATE");
    expect(await getSharedProfileForViewer(otherCtx, unitTest, privateProfile.seekerUniqueId)).toEqual({
      ok: false,
      reason: "ACCESS_DENIED",
    });
    expect(
      (await getSharedProfileMetadata(null, unitTest, privateProfile.seekerUniqueId)).title
    ).not.toContain("Harshita");

    // Token cannot be reused across units or profiles
    const otherProfile = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Another",
        surname: "Desai",
        dateOfBirth: "1999-01-10",
        timeOfBirth: "09:00",
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );
    expect(
      (
        await profileShareService.validateShareTokenForAccess(
          unitTest,
          otherProfile.seekerUniqueId,
          createdLink.shareToken
        )
      ).ok
    ).toBe(false);
    expect(
      (
        await profileShareService.validateShareTokenForAccess(
          unitOther,
          privateProfile.seekerUniqueId,
          createdLink.shareToken
        )
      ).ok
    ).toBe(false);

    // Valid token exposes minimal two-line OG preview (never private notes/device info)
    const tokenOgMeta = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: privateProfile.seekerUniqueId,
      shareToken: createdLink.shareToken,
    });
    expect(tokenOgMeta.title).toBe("Harshita Gowda (vmv1test)");
    expect(tokenOgMeta.description).toBe("1998-Jul-23");
    expect(tokenOgMeta.openGraph?.siteName).toBeUndefined();
    expect(tokenOgMeta.referrer).toBe("no-referrer");
    expect(tokenOgMeta.robots).toEqual({ index: false, follow: false, nocache: true });

    // Author first adds a normal authenticated private note (must NOT leak to anonymous visitors)
    await allianceService.addPrivateNoteForProfile(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId,
      "Author secret note only for author"
    );

    // Anonymous visitor opens valid share link -> sees profile + anonymous note footer, ZERO existing notes
    const anonNode = await renderSharedProfilePage({
      unitSlug: "vmv1test",
      profileId: privateProfile.seekerUniqueId,
      shareToken: createdLink.shareToken,
    });
    const anonHtml = renderToStaticMarkup(anonNode as React.ReactElement);
    expect(anonHtml).toContain("Harshita Gowda");
    expect(anonHtml).toContain('data-testid="shared-profile-anonymous-page"');
    expect(anonHtml).toContain('data-testid="anonymous-note-composer-footer"');
    expect(anonHtml).not.toContain("Author secret note only for author");
    expect(anonHtml).not.toContain("Edit Profile");
    expect(anonHtml).not.toContain('data-testid="profile-option-share-btn"');
    expect(anonHtml).not.toContain('data-testid="profile-option-contact-btn"');

    // Anonymous visitor submits note via API handler (no auth cookie, valid token, device metadata)
    const submitReq = new NextRequest(
      `https://vmv.yetvast.com/api/units/vmv1test/profiles/${privateProfile.seekerUniqueId}/share-notes`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://vmv.yetvast.com",
          "user-agent":
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
          referer: "https://whatsapp.com/chat/12345?secret=abc",
          "x-forwarded-for": "203.0.113.42",
        },
        body: JSON.stringify({
          shareToken: createdLink.shareToken,
          message: "Family spoke well about this profile.\u0007",
          honeypot: "",
          clientMetadata: {
            screenDimensions: "412 x 915",
            viewportDimensions: "412 x 780",
            language: "en-IN",
            timeZone: "Asia/Kolkata",
            touchSupport: true,
            referrerDomain: "https://web.whatsapp.com/send?phone=91999",
          },
        }),
      }
    );
    const submitRes = await handleAnonymousShareNotePost(
      submitReq,
      "vmv1test",
      privateProfile.seekerUniqueId
    );
    expect(submitRes.status).toBe(201);
    const submitJson = await submitRes.json();
    expect(submitJson.ok).toBe(true);
    expect(typeof submitJson.submittedAt).toBe("string");
    // Response MUST NOT leak existing notes, allianceId, or author IDs
    expect(submitJson.comments).toBeUndefined();
    expect(submitJson.alliance).toBeUndefined();
    expect(submitJson.allianceId).toBeUndefined();
    expect(JSON.stringify(submitJson)).not.toContain(authorUser.yvUserId);

    // Rejects spoofed identity fields on anonymous endpoint
    const spoofReq = new NextRequest(
      `https://vmv.yetvast.com/api/units/vmv1test/profiles/${privateProfile.seekerUniqueId}/share-notes`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://vmv.yetvast.com",
        },
        body: JSON.stringify({
          shareToken: createdLink.shareToken,
          message: "Spoof attempt",
          authorId: "fake_admin_id",
        }),
      }
    );
    expect(
      (await handleAnonymousShareNotePost(spoofReq, "vmv1test", privateProfile.seekerUniqueId))
        .status
    ).toBe(400);

    // Author views Private Notes & Activity -> sees BOTH notes; anonymous note labeled "Someone" with Info button and NO IP leaked
    const authorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId
    );
    expect(authorView.ok).toBe(true);
    if (!authorView.ok || !authorView.alliance) {
      throw new Error("Expected author view with alliance");
    }
    const anonEntry = authorView.alliance.myPrivateEntries.find(
      (e) => e.eventType === "ANONYMOUS_PRIVATE_COMMENT"
    );
    expect(anonEntry).toBeDefined();
    expect(anonEntry?.isAnonymous).toBe(true);
    expect(anonEntry?.contributorLabel).toBe("Someone");
    expect(anonEntry?.source).toBe("PUBLIC_SHARE_LINK");
    expect(anonEntry?.message).toBe("Family spoke well about this profile.");
    expect(anonEntry?.deviceMetadata?.deviceCategory).toBe("Mobile");
    expect(anonEntry?.deviceMetadata?.osNameVersion).toBe("Android 14");
    expect(anonEntry?.deviceMetadata?.browserNameVersion).toBe("Chrome 131.0.0.0");
    expect(anonEntry?.deviceMetadata?.screenDimensions).toBe("412 x 915");
    expect(anonEntry?.deviceMetadata?.viewportDimensions).toBe("412 x 780");
    expect(anonEntry?.deviceMetadata?.language).toBe("en-IN");
    expect(anonEntry?.deviceMetadata?.timeZone).toBe("Asia/Kolkata");
    expect(anonEntry?.deviceMetadata?.touchSupport).toBe("Supported");
    expect(anonEntry?.deviceMetadata?.referrerDomain).toBe("web.whatsapp.com");
    expect(anonEntry?.deviceMetadata?.reportedByBrowser).toBe(true);
    // Exact IP MUST NOT be stored anywhere in entry or metadata
    expect(JSON.stringify(anonEntry)).not.toContain("203.0.113.42");

    // Activity panel shows "Someone" and Info button (and NO Edit button) beside anonymous note
    const panelHtml = renderToStaticMarkup(
      React.createElement(AllianceActivityPanel, {
        alliance: authorView.alliance,
        apiBasePath: "/api/units/vmv1test",
        commentCsrfToken: "tok",
        hideComposer: true,
      })
    );
    expect(panelHtml).toContain("Someone");
    expect(panelHtml).toContain('data-testid="anonymous-note-info-btn"');
    expect(panelHtml).toContain("Family spoke well about this profile.");

    // Info modal displays all key-value fields + browser-reported disclaimer
    const infoHtml = renderToStaticMarkup(
      React.createElement(AnonymousNoteInfoModal, {
        open: true,
        metadata: anonEntry?.deviceMetadata,
        fallbackSubmittedAt: anonEntry?.createdAt,
        onClose: () => {},
      })
    );
    expect(infoHtml).toContain("Device information reported by the submitting browser");
    expect(infoHtml).toContain("Mobile");
    expect(infoHtml).toContain("Android 14");
    expect(infoHtml).toContain("Chrome 131.0.0.0");
    expect(infoHtml).toContain("412 x 915");
    expect(infoHtml).toContain("412 x 780");
    expect(infoHtml).toContain("en-IN");
    expect(infoHtml).toContain("Asia/Kolkata");
    expect(infoHtml).toContain("Supported");
    expect(infoHtml).toContain("web.whatsapp.com");
    expect(infoHtml).not.toContain("203.0.113.42");

    // Author CANNOT edit anonymous note to impersonate Someone, CAN delete it
    await expect(
      allianceService.updatePrivateComment(
        authorCtx,
        unitTest,
        authorView.alliance.allianceId,
        anonEntry!.entryId,
        "Tampered message"
      )
    ).rejects.toThrow(/not found/i);

    // Revoke token -> metadata, page view, and anonymous note submission all fail immediately
    await profileShareService.revokeShareLink(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId,
      createdLink.shareId
    );
    expect(
      await getSharedProfileForAnonymousToken(
        unitTest,
        privateProfile.seekerUniqueId,
        createdLink.shareToken
      )
    ).toEqual({ ok: false, reason: "REVOKED" });
    expect(
      (
        await getSharedProfileMetadata(null, unitTest, privateProfile.seekerUniqueId, {
          shareToken: createdLink.shareToken,
        })
      ).title
    ).not.toContain("Harshita");
    const revokedNode = await renderSharedProfilePage({
      unitSlug: "vmv1test",
      profileId: privateProfile.seekerUniqueId,
      shareToken: createdLink.shareToken,
    });
    expect(renderToStaticMarkup(revokedNode as React.ReactElement)).toContain(
      "This share link has been revoked"
    );
    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: privateProfile.seekerUniqueId,
        rawToken: createdLink.shareToken,
        rawMessage: "Should be blocked after revoke",
        ipBucketKey: deriveEphemeralIpBucketKey(new Headers()),
      })
    ).rejects.toThrow(/revoked/i);

    // Author can delete the anonymous note after reviewing
    const delRes = await allianceService.deletePrivateComment(
      authorCtx,
      unitTest,
      authorView.alliance.allianceId,
      anonEntry!.entryId
    );
    expect(delRes.deleted).toBe(true);
    expect(delRes.comments.some((e) => e.entryId === anonEntry!.entryId)).toBe(false);
  });

  it("enforces honeypot, note-length limit, rate limiting, and Not available device metadata fallbacks", async () => {
    await registerSeeker(authorUser, unitTest);
    const seeker = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Kavya",
        surname: "Rao",
        dateOfBirth: "1996-05-12",
        timeOfBirth: "08:00",
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );
    const authorCtx = makeCtx(authorUser, unitTest);
    const link = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      seeker.seekerUniqueId
    );

    // Honeypot trap rejects automated spam
    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: seeker.seekerUniqueId,
        rawToken: link.shareToken,
        rawMessage: "Buy crypto",
        honeypot: "http://spam.example",
        ipBucketKey: "bucket_spam",
      })
    ).rejects.toThrow(/unable to submit/i);

    // Oversized note rejected
    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: seeker.seekerUniqueId,
        rawToken: link.shareToken,
        rawMessage: "a".repeat(1001),
        ipBucketKey: "bucket_len",
      })
    ).rejects.toThrow(/1000 characters/i);

    // Rate limiting blocks bursts beyond ANON_NOTE_IP_TOKEN_MAX
    for (let i = 0; i < ANON_NOTE_IP_TOKEN_MAX; i++) {
      const okRes = await profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: seeker.seekerUniqueId,
        rawToken: link.shareToken,
        rawMessage: `Valid note #${i + 1}`,
        ipBucketKey: "bucket_rl_1",
      });
      expect(okRes.ok).toBe(true);
    }
    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: seeker.seekerUniqueId,
        rawToken: link.shareToken,
        rawMessage: "Rate limited note",
        ipBucketKey: "bucket_rl_1",
      })
    ).rejects.toThrow(/too many notes/i);

    // Device metadata defaults every unavailable field to "Not available"
    expect(parseUserAgentDetails("")).toEqual({
      deviceCategory: NOT_AVAILABLE_LABEL,
      osNameVersion: NOT_AVAILABLE_LABEL,
      browserNameVersion: NOT_AVAILABLE_LABEL,
      userAgent: NOT_AVAILABLE_LABEL,
    });
    expect(extractReferrerDomain("https://sub.example.com/private/path?token=xyz")).toBe(
      "sub.example.com"
    );
    const fallbackMeta = buildSanitizedDeviceMetadata({
      submittedAt: "2026-12-25T10:00:00.000Z",
    });
    expect(fallbackMeta.deviceCategory).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.screenDimensions).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.viewportDimensions).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.language).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.timeZone).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.touchSupport).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.referrerDomain).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.reportedByBrowser).toBe(true);

    // SharedProfileClient in anonymousShareMode never mounts Share/Edit/Contact buttons
    const emptyAlliance: AllianceViewerDto | null = null;
    const clientHtml = renderToStaticMarkup(
      React.createElement(SharedProfileClient, {
        initialProfile: {
          profileId: seeker.seekerUniqueId,
          profileType: "BRIDE",
          candidateIdentity: "Bride",
          fullName: "Kavya Rao",
          dateOfBirth: "1996-05",
          birthYearMonthDisplay: "1996-May",
          birthYearMonthKey: "1996-05",
          status: "PRIVATE",
          isPrivateProfile: true,
          visibility: "PRIVATE",
          photos: [],
          candidateDetails: [],
          employment: [],
          education: [],
          familyDetails: [],
          contactDetails: [],
          contactDetailsVisible: false,
          createdAt: seeker.createdAt,
          updatedAt: seeker.updatedAt,
        },
        initialAlliance: emptyAlliance,
        viewerRole: "SEEKER",
        isPrivateProfile: true,
        canEdit: false,
        editHref: null,
        actorProfileId: null,
        apiBasePath: "/api/units/vmv1test",
        returnHref: "/vmv1test/profile/x",
        shareUnit: { unitSlug: "vmv1test", unitDisplayName: "vmv1test" },
        actionCsrfToken: "",
        commentCsrfToken: "",
        anonymousShareMode: true,
        anonymousShareToken: link.shareToken,
      })
    );
    expect(clientHtml).toContain('data-testid="anonymous-note-composer-footer"');
    expect(clientHtml).not.toContain('data-testid="private-note-input"');
  });

  it("associates anonymous notes on a non-private profile strictly with the link creator (not the profile owner or other Seekers)", async () => {
    await registerSeeker(authorUser, unitTest);
    await registerSeeker(groomUser, unitTest);
    await registerSeeker(otherUser, unitTest);

    const brideProfile = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Meera",
        surname: "Nair",
        dateOfBirth: "1997-09-18",
        timeOfBirth: "07:30",
      },
      { unit: unitTest }
    );
    await seekerService.createSeeker(
      groomUser,
      {
        profileType: "GROOM",
        firstName: "Rohan",
        surname: "Verma",
        dateOfBirth: "1994-04-02",
        timeOfBirth: "08:00",
      },
      { unit: unitTest }
    );
    await seekerService.createSeeker(
      otherUser,
      {
        profileType: "GROOM",
        firstName: "Arjun",
        surname: "Other",
        dateOfBirth: "1993-01-12",
        timeOfBirth: "09:00",
      },
      { unit: unitTest }
    );

    const groomCtx = makeCtx(groomUser, unitTest);
    const brideCtx = makeCtx(authorUser, unitTest);
    const otherCtx = makeCtx(otherUser, unitTest);

    const groomShareLink = await profileShareService.createPublicNoteShareLink(
      groomCtx,
      unitTest,
      brideProfile.seekerUniqueId
    );
    await profileShareService.submitAnonymousNote({
      unit: unitTest,
      profileId: brideProfile.seekerUniqueId,
      rawToken: groomShareLink.shareToken,
      rawMessage: "Uncle thinks education background is great.",
      ipBucketKey: "bucket_pair_1",
    });

    // Groom (link author) sees the note as Someone
    const groomView = await getSharedProfileForViewer(
      groomCtx,
      unitTest,
      brideProfile.seekerUniqueId
    );
    expect(groomView.ok).toBe(true);
    if (!groomView.ok) throw new Error("Expected groom view");
    expect(groomView.alliance?.myPrivateEntries.length).toBe(1);
    expect(groomView.alliance?.myPrivateEntries[0]?.contributorLabel).toBe("Someone");
    expect(groomView.alliance?.myPrivateEntries[0]?.message).toBe(
      "Uncle thinks education background is great."
    );

    // Bride (profile owner) and Other Groom MUST NEVER see Groom's anonymous note!
    const brideView = await getSharedProfileForViewer(
      brideCtx,
      unitTest,
      brideProfile.seekerUniqueId
    );
    expect(brideView.ok).toBe(true);
    if (!brideView.ok) throw new Error("Expected bride view");
    expect(brideView.alliance?.myPrivateEntries ?? []).toHaveLength(0);

    // Other Groom MUST NEVER see Groom's anonymous note!
    const otherView = await getSharedProfileForViewer(
      otherCtx,
      unitTest,
      brideProfile.seekerUniqueId
    );
    expect(otherView.ok).toBe(true);
    if (!otherView.ok) throw new Error("Expected other view");
    expect(otherView.alliance?.myPrivateEntries ?? []).toHaveLength(0);

    // Scoped share photo endpoint rejects invalid/revoked tokens and PDF/non-image files
    await expect(
      profileShareService.getSharedPhotoContentByToken(
        unitTest,
        brideProfile.seekerUniqueId,
        "file_any",
        "ps1.invalidtokenvalue0000000000000000.invalidSignatureValue0000000000000000"
      )
    ).rejects.toThrow(/not found/i);

    await getUnitDataPlane(unitTest).seekers.updateSeeker({
      ...brideProfile,
      uploadedFiles: [
        {
          fileId: "pdf_secret",
          unitId: unitTest.unitId,
          candidateProfileId: brideProfile.seekerUniqueId,
          seekerId: brideProfile.storageSeekerId || "sk_storage",
          fileIndex: 1,
          originalFileName: "biodata.pdf",
          storedFileName: "1.pdf",
          mimeType: "application/pdf",
          fileSize: 1024,
          githubSha: "sha_dummy",
          contentSha256: "abc123",
          githubPath: `units/vmv1test/seekers/${brideProfile.storageSeekerId || "sk_storage"}/1.pdf`,
          uploadedAt: "2026-12-25T00:00:00.000Z",
          uploadTimestamp: "2026Dec25000000",
          uploadedByYvUserId: authorUser.yvUserId,
        },
      ],
    });
    await expect(
      profileShareService.getSharedPhotoContentByToken(
        unitTest,
        brideProfile.seekerUniqueId,
        "pdf_secret",
        groomShareLink.shareToken
      )
    ).rejects.toThrow(/pdf|private/i);
  });
});
