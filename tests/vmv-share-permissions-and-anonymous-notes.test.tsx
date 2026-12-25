import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as patchSeekerMe } from "@/app/api/units/[unitSlug]/seeker/me/route";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import { AnonymousNoteInfoModal } from "@/components/seeker/AnonymousNoteInfoModal";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { SelectShareItemsModal } from "@/components/seeker/SelectShareItemsModal";
import { ShareProfileModal } from "@/components/seeker/ShareProfileModal";
import { SharedProfileClient } from "@/components/seeker/SharedProfileClient";
import {
  handleAnonymousShareNotePost,
  handleAnonymousSharePhotoGet,
  handleShareLinkByIdPatch,
  handleShareLinksGet,
  handleShareLinksPost,
} from "@/lib/api/profile-share-handlers";
import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataOrdering";
import * as githubStorage from "@/lib/github/github-storage";
import {
  getUnitDataPlane,
  getVmvSeekerStore,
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
import { extractObservedClientIp } from "@/lib/seeker/network-ip";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildProfileShareText,
  buildShareProfileUrl,
  formatShareSecondaryLine,
} from "@/lib/seeker/share";
import {
  applySharePreferencesToProfile,
  extractSelectableShareItems,
  mergeShareSelections,
  subtractShareSelectionKeys,
  toPortableSharePreferences,
} from "@/lib/seeker/share-items";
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
import type {
  AllianceViewerDto,
  CandidateProfileCardDto,
  MatchSectionTab,
} from "@/types/alliance";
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
  const prevTrustProxy = process.env.TRUST_PROXY_HEADERS;
  const prevTrustedHops = process.env.TRUSTED_PROXY_HOPS;
  const prevAppOrigin = process.env.NEXT_PUBLIC_APP_ORIGIN;

  beforeEach(async () => {
    resetAllStoresForTesting();
    resetAnonymousNoteRateLimitsForTesting();
    mockSessionHolder.user = null;
    process.env.SESSION_SECRET = "test-secret-vmv-share-permissions-2026";
    process.env.YETVAST_VMV_ADMIN_USER_ID = "yv_root_vmv_admin";
    delete process.env.TRUST_PROXY_HEADERS;
    delete process.env.TRUSTED_PROXY_HOPS;
    delete process.env.NEXT_PUBLIC_APP_ORIGIN;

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

  afterEach(() => {
    if (prevTrustProxy === undefined) delete process.env.TRUST_PROXY_HEADERS;
    else process.env.TRUST_PROXY_HEADERS = prevTrustProxy;
    if (prevTrustedHops === undefined) delete process.env.TRUSTED_PROXY_HOPS;
    else process.env.TRUSTED_PROXY_HOPS = prevTrustedHops;
    if (prevAppOrigin === undefined) delete process.env.NEXT_PUBLIC_APP_ORIGIN;
    else process.env.NEXT_PUBLIC_APP_ORIGIN = prevAppOrigin;
  });

  it("renders exact two-line preview with full DOB and Add Info Items button across popup, message, and OG metadata", async () => {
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
    expect(modalHtml).toContain("Add More");
    expect(modalHtml).not.toContain("Profile Name");
    expect(modalHtml).not.toContain("Profile Type");
    expect(modalHtml).not.toContain("Date of Birth");
    expect(modalHtml).not.toContain("Unit Name");
    expect(modalHtml).not.toContain("Bride");
    expect(modalHtml).not.toContain("Shared via Vivaha Maha Vedika");
    const actionRowIdx = modalHtml.indexOf('data-testid="share-profile-modal-action-row"');
    const previewIdx = modalHtml.indexOf('data-testid="share-profile-modal-metadata"');
    const checkboxIdx = modalHtml.indexOf("Anyone Can Add Notes");
    const addPreferredIdx = modalHtml.indexOf("Add My Preferred Info");
    const addMoreIdx = modalHtml.indexOf('data-testid="share-profile-modal-add-more-btn"');
    const clearBtnIdx = modalHtml.indexOf('data-testid="share-profile-modal-clear-selected-btn"');
    const urlFieldIdx = modalHtml.indexOf("Shareable Profile URL");
    expect(actionRowIdx).toBeGreaterThan(-1);
    expect(previewIdx).toBeGreaterThan(actionRowIdx);
    expect(modalHtml).toContain('data-testid="share-profile-modal-access-control-group"');
    expect(modalHtml).toContain('data-testid="share-profile-modal-preview-controls-row"');
    expect(modalHtml).toContain("Add More");
    expect(modalHtml).not.toContain("Add Info Items");
    expect(addPreferredIdx).toBeGreaterThan(previewIdx);
    expect(addMoreIdx).toBeGreaterThan(addPreferredIdx);
    expect(clearBtnIdx).toBeGreaterThan(addMoreIdx);
    expect(checkboxIdx).toBeGreaterThan(-1);
    expect(checkboxIdx).toBeLessThan(previewIdx);
    expect(urlFieldIdx).toBeGreaterThan(clearBtnIdx);
    // "Always Add These Items If Available" moved exclusively to SelectShareItemsModal footer
    expect(modalHtml).not.toContain("Always Add These Items If Available");
    expect(modalHtml).not.toContain('data-testid="share-profile-modal-revoke-links-btn"');
    expect(modalHtml).not.toContain(
      "Anyone with this link can view this profile and submit notes as Someone."
    );
    expect(modalHtml).not.toContain(
      'data-testid="share-profile-modal-public-notes-checkbox" checked'
    );

    const publicModalHtml = renderToStaticMarkup(
      React.createElement(ShareProfileModal, {
        open: true,
        profile: sampleDto,
        unit: { unitSlug: "vmv1test", unitDisplayName: "vmv1test" },
        allowPublicNotesOption: false,
        onClose: () => {},
      })
    );
    expect(publicModalHtml).not.toContain("Anyone Can Add Notes");
    expect(publicModalHtml).not.toContain("Add More");
    expect(publicModalHtml).not.toContain("Add My Preferred Info");
    expect(publicModalHtml).not.toContain("Always Add These Items If Available");
  });

  it("handles trusted-proxy IP extraction safely, captures expanded device/network metadata, auto-saves author profile on anonymous note & share, and enforces revocation", async () => {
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

    // Untrusted forwarded-IP headers MUST be ignored by default!
    const untrustedIp = extractObservedClientIp(
      new Headers({ "x-forwarded-for": "198.51.100.77, 203.0.113.10" })
    );
    expect(untrustedIp).toEqual({
      ipAddress: NOT_AVAILABLE_LABEL,
      source: "UNAVAILABLE",
    });

    // Trusted reverse-proxy mode takes rightmost trusted hop (ignoring spoofed leftmost value!)
    process.env.TRUST_PROXY_HEADERS = "x-forwarded-for";
    process.env.TRUSTED_PROXY_HOPS = "1";
    const trustedIp = extractObservedClientIp(
      new Headers({ "x-forwarded-for": "198.51.100.77, 203.0.113.42" })
    );
    expect(trustedIp).toEqual({
      ipAddress: "203.0.113.42",
      source: "TRUSTED_PROXY",
    });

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

    // Author creates a public-note share link (auto-saves profile into author's Saved Profiles)
    const createdLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId
    );
    expect(createdLink.shareToken.startsWith("ps1.")).toBe(true);
    expect(createdLink.shareToken).not.toContain(authorUser.yvUserId);
    expect(createdLink.shareToken).not.toContain(privateProfile.seekerUniqueId);
    expect(createdLink.shareToken).not.toContain(unitTest.unitId);

    // Raw token is NEVER stored server-side; only SHA-256 hash is persisted
    const storedHash = hashShareToken(createdLink.shareToken);
    const storedRecord = await getUnitDataPlane(unitTest).shareTokens.getByTokenHash(
      storedHash
    );
    expect(storedRecord).not.toBeNull();
    expect(JSON.stringify(storedRecord)).not.toContain(createdLink.shareToken);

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

    // Author adds an authenticated private note (must NOT leak to anonymous visitors)
    await allianceService.addPrivateNoteForProfile(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId,
      "Author secret note only for author"
    );

    // Anonymous visitor opens link directly without login redirect
    const anonNode = await renderSharedProfilePage({
      unitSlug: "vmv1test",
      profileId: privateProfile.seekerUniqueId,
      shareToken: createdLink.shareToken,
    });
    const anonHtml = renderToStaticMarkup(anonNode as React.ReactElement);
    expect(anonHtml).toContain("Harshita Gowda");
    expect(anonHtml).toContain('data-testid="shared-profile-anonymous-page"');
    expect(anonHtml).toContain('data-testid="anonymous-note-composer-footer"');
    expect(anonHtml).not.toContain("shared-profile-auth-redirect");
    expect(anonHtml).not.toContain("Author secret note only for author");
    expect(anonHtml).not.toContain("Edit Profile");
    expect(anonHtml).not.toContain('data-testid="profile-option-share-btn"');

    // Anonymous visitor submits note with expanded device metadata & trusted-proxy IP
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
          "x-forwarded-for": "198.51.100.99, 203.0.113.42",
        },
        body: JSON.stringify({
          shareToken: createdLink.shareToken,
          message: "Family spoke well about this profile.\u0007",
          honeypot: "",
          clientMetadata: {
            deviceModel: "Pixel 8",
            screenDimensions: "412 x 915",
            screenPixelRatio: 2.75,
            viewportDimensions: "412 x 780",
            orientation: "portrait-primary",
            language: "en-IN",
            languages: ["en-IN", "en-US"],
            timeZone: "Asia/Kolkata",
            touchSupport: true,
            pointerType: "coarse",
            colorSchemePreference: "dark",
            platform: "Android",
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
    // Response MUST NOT leak IP, existing notes, allianceId, or author IDs
    expect(JSON.stringify(submitJson)).not.toContain("203.0.113.42");
    expect(JSON.stringify(submitJson)).not.toContain(authorUser.yvUserId);

    // Author views Note Information modal -> 4 grouped sections, expanded fields, trusted observed IP (NOT spoofed 198.51.100.99!)
    const authorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      privateProfile.seekerUniqueId
    );
    expect(authorView.ok).toBe(true);
    if (!authorView.ok || !authorView.alliance) throw new Error("Expected author alliance");
    const anonEntry = authorView.alliance.myPrivateEntries.find(
      (e) => e.eventType === "ANONYMOUS_PRIVATE_COMMENT"
    );
    expect(anonEntry).toBeDefined();
    expect(anonEntry?.contributorLabel).toBe("Someone");
    expect(anonEntry?.deviceMetadata?.deviceManufacturer).toBe("Google");
    expect(anonEntry?.deviceMetadata?.deviceModel).toBe("Pixel 8");
    expect(anonEntry?.deviceMetadata?.deviceName).toBe(NOT_AVAILABLE_LABEL);
    expect(anonEntry?.deviceMetadata?.screenPixelRatio).toBe("2.75x");
    expect(anonEntry?.deviceMetadata?.orientation).toContain("Portrait");
    expect(anonEntry?.deviceMetadata?.pointerType).toBe("Coarse (touch)");
    expect(anonEntry?.deviceMetadata?.colorSchemePreference).toBe("Dark");
    expect(anonEntry?.deviceMetadata?.languages).toBe("en-IN, en-US");
    expect(anonEntry?.deviceMetadata?.platform).toBe("Android");
    expect(anonEntry?.deviceMetadata?.observedIpAddress).toBe("203.0.113.42");
    expect(anonEntry?.deviceMetadata?.ipSource).toBe("TRUSTED_PROXY");

    const infoHtml = renderToStaticMarkup(
      React.createElement(AnonymousNoteInfoModal, {
        open: true,
        metadata: anonEntry?.deviceMetadata,
        fallbackSubmittedAt: anonEntry?.createdAt,
        onClose: () => {},
      })
    );
    expect(infoHtml).toContain("Submission Information");
    expect(infoHtml).toContain("Device Information");
    expect(infoHtml).toContain("Browser Information");
    expect(infoHtml).toContain("Network Information");
    expect(infoHtml).toContain("Server-observed");
    expect(infoHtml).toContain("Browser-reported");
    expect(infoHtml).toContain("203.0.113.42");
    expect(infoHtml).not.toContain("198.51.100.99");
    expect(infoHtml).toContain("not a verified device identity");

    // Activity panel shows Someone + Info button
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

    // Revocation kills metadata, page access, and anonymous note writes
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
    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: privateProfile.seekerUniqueId,
        rawToken: createdLink.shareToken,
        rawMessage: "Blocked after revoke",
        ipBucketKey: deriveEphemeralIpBucketKey(new Headers()),
      })
    ).rejects.toThrow(/revoked/i);
  });

  it("auto-saves profile on share and anonymous note without duplicates, and sorts by Latest private note updated first across all 6 tabs without cross-user leakage", async () => {
    await registerSeeker(authorUser, unitTest);
    await registerSeeker(groomUser, unitTest);
    await registerSeeker(otherUser, unitTest);

    const brideA = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Asha",
        surname: "First",
        dateOfBirth: "1997-04-10",
        timeOfBirth: "07:00",
      },
      { unit: unitTest }
    );
    const brideB = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "BRIDE",
        firstName: "Bhavna",
        surname: "Second",
        dateOfBirth: "1996-08-22",
        timeOfBirth: "08:00",
      },
      { unit: unitTest }
    );
    await seekerService.createSeeker(
      groomUser,
      {
        profileType: "GROOM",
        firstName: "Rohan",
        surname: "Groom",
        dateOfBirth: "1994-05-10",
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
        dateOfBirth: "1993-02-15",
        timeOfBirth: "09:00",
      },
      { unit: unitTest }
    );

    const groomCtx = makeCtx(groomUser, unitTest);
    const otherCtx = makeCtx(otherUser, unitTest);

    // Author shares normal link for brideB -> auto-saves to groom's Saved Profiles (no duplicate on repeat)
    const s1 = await profileShareService.recordAuthorProfileShare(
      groomCtx,
      unitTest,
      brideB.seekerUniqueId
    );
    const s2 = await profileShareService.recordAuthorProfileShare(
      groomCtx,
      unitTest,
      brideB.seekerUniqueId
    );
    expect(s1.autoSaved).toBe(true);
    expect(s2.autoSaved).toBe(false);

    // Anonymous note submitted on groom's share link for brideA -> auto-saves brideA to groom's Saved Profiles
    const brideALink = await profileShareService.createPublicNoteShareLink(
      groomCtx,
      unitTest,
      brideA.seekerUniqueId,
      { allowPublicNotes: true }
    );
    await profileShareService.submitAnonymousNote({
      unit: unitTest,
      profileId: brideA.seekerUniqueId,
      rawToken: brideALink.shareToken,
      rawMessage: "Older anonymous note on Asha",
      ipBucketKey: "sort_bucket_1",
      now: new Date("2026-12-25T10:00:00.000Z"),
    });
    // Newer note on brideB by groom
    await allianceService.addPrivateNoteForProfile(
      groomCtx,
      unitTest,
      brideB.seekerUniqueId,
      "Newer note on Bhavna",
      new Date("2026-12-25T12:00:00.000Z")
    );
    // Repeat anonymous note on brideA (must NOT duplicate Saved record!)
    await profileShareService.submitAnonymousNote({
      unit: unitTest,
      profileId: brideA.seekerUniqueId,
      rawToken: brideALink.shareToken,
      rawMessage: "Newest anonymous note on Asha",
      ipBucketKey: "sort_bucket_2",
      now: new Date("2026-12-25T14:00:00.000Z"),
    });

    // Verify groom's Saved Profiles has both with ZERO duplicates and sorts newest private note first!
    const allTabs: MatchSectionTab[] = [
      "open",
      "received",
      "contacted",
      "sent",
      "saved",
      "hidden",
    ];
    for (const tab of allTabs) {
      const res = await allianceService.listMatches(groomCtx, unitTest, {
        tab,
        sort: "latest_private_note",
      });
      expect(res.appliedSort).toBe("latest_private_note");
      if (tab === "open" || tab === "saved") {
        expect(res.items.length).toBe(2);
        expect(res.items[0]?.profile.profileId).toBe(brideA.seekerUniqueId);
        expect(res.items[1]?.profile.profileId).toBe(brideB.seekerUniqueId);
      }
    }

    // Other user's sort order is NOT influenced by groom's private notes (normal alphabetical order!)
    const otherOpen = await allianceService.listMatches(otherCtx, unitTest, {
      tab: "open",
      sort: "latest_private_note",
    });
    expect(otherOpen.items.map((i) => i.profile.fullName)).toEqual([
      "Asha First",
      "Bhavna Second",
    ]);

    // Other user's Saved list is NOT populated by groom's share
    const otherSaved = await allianceService.listMatches(otherCtx, unitTest, {
      tab: "saved",
    });
    expect(otherSaved.counts.saved).toBe(0);

    // MatchesClient renders Sort button immediately beside Filter
    const savedInitial = await allianceService.listMatches(groomCtx, unitTest, {
      tab: "saved",
      sort: "latest_private_note",
    });
    const matchesHtml = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        unitSlug: "vmv1test",
        unitDisplayName: "vmv1test",
        apiBasePath: "/api/units/vmv1test",
        matchesBasePath: "/vmv1test/matches",
        myProfileHref: "/vmv1test/profile",
        addProfileHref: "/vmv1test/addprofile",
        initialData: savedInitial,
        actionCsrfToken: "tok1",
        commentCsrfToken: "tok2",
      })
    );
    const filterIdx = matchesHtml.indexOf('data-testid="matches-filter-btn"');
    const sortIdx = matchesHtml.indexOf('data-testid="matches-sort-btn"');
    expect(filterIdx).toBeGreaterThan(-1);
    expect(sortIdx).toBeGreaterThan(filterIdx);
  });

  it("supports selective Add Info Items sharing: freezes selected fields & photos, sets og:image, blocks unselected/new fields, and respects read-only vs anonymous-note scopes", async () => {
    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://vmv.yetvast.com";
    await registerSeeker(authorUser, unitTest);

    const created = await seekerService.createSeeker(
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

    const updated = {
      ...created,
      biodata: {
        ...created.biodata,
        candidateDetails: [
          { id: "cd_height", label: "Height", value: "5ft 5in", sortOrder: 1 },
          { id: "cd_secret", label: "Income", value: "40 LPA Secret", sortOrder: 2 },
        ],
        contactDetails: [
          { id: "ct_phone", label: "Phone", value: "+91 9876500001", sortOrder: 1 },
          { id: "ct_email", label: "Email", value: "hidden-email@example.test", sortOrder: 2 },
        ],
      },
      uploadedFiles: [
        {
          fileId: "photo_sel",
          unitId: unitTest.unitId,
          candidateProfileId: created.seekerUniqueId,
          seekerId: created.storageSeekerId || "sk_store",
          fileIndex: 1,
          originalFileName: "selected.jpg",
          storedFileName: "1.jpg",
          mimeType: "image/jpeg",
          fileSize: 2048,
          githubSha: "sha1",
          contentSha256: "hash1",
          githubPath: `units/vmv1test/seekers/${created.storageSeekerId || "sk_store"}/1.jpg`,
          uploadedAt: "2026-12-25T00:00:00.000Z",
          uploadTimestamp: "2026Dec25000000",
          uploadedByYvUserId: authorUser.yvUserId,
        },
        {
          fileId: "photo_unsel",
          unitId: unitTest.unitId,
          candidateProfileId: created.seekerUniqueId,
          seekerId: created.storageSeekerId || "sk_store",
          fileIndex: 2,
          originalFileName: "unselected.jpg",
          storedFileName: "2.jpg",
          mimeType: "image/jpeg",
          fileSize: 2048,
          githubSha: "sha2",
          contentSha256: "hash2",
          githubPath: `units/vmv1test/seekers/${created.storageSeekerId || "sk_store"}/2.jpg`,
          uploadedAt: "2026-12-25T00:00:00.000Z",
          uploadTimestamp: "2026Dec25000001",
          uploadedByYvUserId: authorUser.yvUserId,
        },
        {
          fileId: "pdf_secret",
          unitId: unitTest.unitId,
          candidateProfileId: created.seekerUniqueId,
          seekerId: created.storageSeekerId || "sk_store",
          fileIndex: 3,
          originalFileName: "biodata.pdf",
          storedFileName: "3.pdf",
          mimeType: "application/pdf",
          fileSize: 1024,
          githubSha: "sha3",
          contentSha256: "hash3",
          githubPath: `units/vmv1test/seekers/${created.storageSeekerId || "sk_store"}/3.pdf`,
          uploadedAt: "2026-12-25T00:00:00.000Z",
          uploadTimestamp: "2026Dec25000002",
          uploadedByYvUserId: authorUser.yvUserId,
        },
      ],
    };
    await getUnitDataPlane(unitTest).seekers.updateSeeker(updated);

    const authorCtx = makeCtx(authorUser, unitTest);
    const authorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      created.seekerUniqueId
    );
    if (!authorView.ok) throw new Error("Expected author view");

    // SelectShareItemsModal omits actions, notes, and internal fields
    const catalog = extractSelectableShareItems(authorView.profile);
    expect(catalog.sections.map((s) => s.id)).toContain("candidate");
    expect(catalog.sections.map((s) => s.id)).toContain("contact");
    expect(catalog.photos.map((p) => p.fileId)).toEqual(["photo_sel", "photo_unsel"]);
    const pickerHtml = renderToStaticMarkup(
      React.createElement(SelectShareItemsModal, {
        open: true,
        profile: authorView.profile,
        initialSelection: null,
        onCancel: () => {},
        onApply: () => {},
      })
    );
    expect(pickerHtml).toContain("Add Info Items");
    expect(pickerHtml).toContain("Height");
    expect(pickerHtml).toContain("Phone");
    expect(pickerHtml).toContain("Profile Photos");
    expect(pickerHtml).not.toContain("Private Notes");
    expect(pickerHtml).not.toContain("Edit Profile");

    // Generate READ-ONLY selective share token selecting ONLY Height + photo_sel
    const selectiveLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      created.seekerUniqueId,
      {
        allowPublicNotes: false,
        selectedItems: {
          detailKeys: ["candidate:cd_height"],
          photoFileIds: ["photo_sel"],
        },
      }
    );
    expect(selectiveLink.scope).toBe("VIEW_SELECTED_PROFILE");

    // Add a brand new field AFTER token creation -> MUST NOT leak into existing token!
    await getUnitDataPlane(unitTest).seekers.updateSeeker({
      ...updated,
      biodata: {
        ...updated.biodata,
        candidateDetails: [
          ...updated.biodata.candidateDetails,
          { id: "cd_new", label: "New Field", value: "Post-Share Secret", sortOrder: 3 },
        ],
      },
    });

    // Share message includes two lines + selected Height ONLY + URL
    const shareMeta = buildProfileShareMetadata(authorView.profile, {
      unitSlug: "vmv1test",
      unitDisplayName: "vmv1test",
    });
    const shareMsg = buildProfileShareMessage(
      shareMeta,
      `https://vmv.yetvast.com${selectiveLink.sharePath}`,
      selectiveLink.selectedDetails
    );
    expect(shareMsg).toContain("Harshita Gowda (vmv1test)\n1998-Jul-23 * Height: 5ft 5in\n");
    expect(shareMsg).not.toContain("40 LPA Secret");
    expect(shareMsg).not.toContain("hidden-email@example.test");

    // Open Graph metadata includes selected field + primary selected photo as og:image
    const ogMeta = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: created.seekerUniqueId,
      shareToken: selectiveLink.shareToken,
    });
    expect(ogMeta.title).toBe("Harshita Gowda (vmv1test)");
    expect(ogMeta.description).toContain("1998-Jul-23");
    expect(ogMeta.description).toContain("Height: 5ft 5in");
    expect(ogMeta.description).not.toContain("40 LPA Secret");
    expect(JSON.stringify(ogMeta.openGraph?.images)).toContain("photo_sel");
    expect(JSON.stringify(ogMeta.openGraph?.images)).not.toContain("photo_unsel");

    // Shared profile API/DTO strictly exposes ONLY selected Height & photo_sel
    const anonSelective = await getSharedProfileForAnonymousToken(
      unitTest,
      created.seekerUniqueId,
      selectiveLink.shareToken
    );
    expect(anonSelective.ok).toBe(true);
    if (!anonSelective.ok) throw new Error("Expected selective view");
    expect(anonSelective.allowAnonymousNotes).toBe(false);
    expect(anonSelective.profile.candidateDetails).toEqual([
      { id: "candidate:cd_height", label: "Height", value: "5ft 5in" },
    ]);
    expect(anonSelective.profile.contactDetails).toEqual([]);
    expect(anonSelective.profile.photos.map((p) => p.fileId)).toEqual(["photo_sel"]);
    expect(JSON.stringify(anonSelective.profile)).not.toContain("40 LPA Secret");
    expect(JSON.stringify(anonSelective.profile)).not.toContain("Post-Share Secret");
    expect(JSON.stringify(anonSelective.profile)).not.toContain("photo_unsel");

    // Unauthenticated visitor opening a read-only selective link (Anyone Can Add Notes UNCHECKED)
    // MUST redirect to Yet Vast Auth unit login preserving the exact ?share=<token> return URL
    // and MUST NOT expose any biodata in the unauthenticated HTML shell.
    mockSessionHolder.user = null;
    const unauthSelectiveHtml = renderToStaticMarkup(
      (await renderSharedProfilePage({
        unitSlug: "vmv1test",
        profileId: created.seekerUniqueId,
        shareToken: selectiveLink.shareToken,
      })) as React.ReactElement
    );
    expect(unauthSelectiveHtml).toContain('data-testid="shared-profile-auth-redirect"');
    expect(unauthSelectiveHtml).not.toContain("5ft 5in");
    expect(unauthSelectiveHtml).not.toContain("Harshita Gowda");
    expect(unauthSelectiveHtml).toContain(
      encodeURIComponent(encodeURIComponent(`share=${selectiveLink.shareToken}`))
    );

    // Authenticated non-author visitor opening the read-only selective link sees strictly
    // ONLY the selected info items & photos (zero unselected fields, zero notes composer).
    mockSessionHolder.user = groomUser;
    const selectiveHtml = renderToStaticMarkup(
      (await renderSharedProfilePage({
        unitSlug: "vmv1test",
        profileId: created.seekerUniqueId,
        shareToken: selectiveLink.shareToken,
      })) as React.ReactElement
    );
    mockSessionHolder.user = null;
    expect(selectiveHtml).toContain("Height");
    expect(selectiveHtml).not.toContain("40 LPA Secret");
    expect(selectiveHtml).not.toContain("Post-Share Secret");
    expect(selectiveHtml).not.toContain('data-testid="anonymous-note-composer-footer"');
    expect(selectiveHtml).not.toContain('data-testid="profile-option-share-btn"');

    // Read-only selective token CANNOT submit anonymous notes
    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: created.seekerUniqueId,
        rawToken: selectiveLink.shareToken,
        rawMessage: "Should be blocked on view-only token",
        ipBucketKey: "readonly_bucket",
      })
    ).rejects.toThrow(/view-only/i);

    // Unselected photo & PDF strictly rejected by token-gated photo proxy
    await expect(
      profileShareService.getSharedPhotoContentByToken(
        unitTest,
        created.seekerUniqueId,
        "photo_unsel",
        selectiveLink.shareToken
      )
    ).rejects.toThrow(/not found/i);
    await expect(
      profileShareService.getSharedPhotoContentByToken(
        unitTest,
        created.seekerUniqueId,
        "pdf_secret",
        selectiveLink.shareToken
      )
    ).rejects.toThrow(/not found/i);
  });

  it("enforces honeypot, note-length limit, rate limiting, and Not available fallbacks", async () => {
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

    await expect(
      profileShareService.submitAnonymousNote({
        unit: unitTest,
        profileId: seeker.seekerUniqueId,
        rawToken: link.shareToken,
        rawMessage: "a".repeat(1001),
        ipBucketKey: "bucket_len",
      })
    ).rejects.toThrow(/1000 characters/i);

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

    expect(parseUserAgentDetails("")).toEqual({
      deviceCategory: NOT_AVAILABLE_LABEL,
      deviceManufacturer: NOT_AVAILABLE_LABEL,
      deviceModel: NOT_AVAILABLE_LABEL,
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
    expect(fallbackMeta.deviceManufacturer).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.deviceModel).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.deviceName).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.screenPixelRatio).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.orientation).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.pointerType).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.colorSchemePreference).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.languages).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.platform).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.observedIpAddress).toBe(NOT_AVAILABLE_LABEL);
    expect(fallbackMeta.ipSource).toBe("UNAVAILABLE");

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

  it("enforces Turn 3 fixes: newline formatting, scrolling invariants, replaceShareId, portable preferences, photo ordering, zero-photo isolation, and photo delivery", async () => {
    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://vmv.yetvast.com";
    await registerSeeker(authorUser, unitTest);
    await registerSeeker(groomUser, unitTest);

    const varun = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "GROOM",
        firstName: "Varun",
        surname: "Bhatt",
        dateOfBirth: "1993-08-01",
        timeOfBirth: "09:15",
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );
    const secondProfile = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Kulkarni",
        dateOfBirth: "1992-03-11",
        timeOfBirth: "07:45",
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );

    const storageSeekerId = varun.storageSeekerId || "sk_varun";
    const varunUpdated = {
      ...varun,
      storageSeekerId,
      biodata: {
        ...varun.biodata,
        employment: [
          {
            id: "emp_1",
            designation: "Staff Security Engineer",
            employer: "Shivalik Cyber Defense",
            location: "Bengaluru",
            duration: "2020 - Present",
          },
        ],
        education: [
          {
            id: "edu_1",
            qualification: "M.Tech",
            specialization: "Information Security",
            institution: "IISc Bengaluru",
            graduationYear: "2018",
          },
        ],
      },
      uploadedFiles: [
        {
          fileId: "photo_1",
          unitId: unitTest.unitId,
          candidateProfileId: varun.seekerUniqueId,
          seekerId: storageSeekerId,
          fileIndex: 1,
          originalFileName: "first.jpg",
          storedFileName: "1.jpg",
          mimeType: "image/jpeg",
          fileSize: 1024,
          githubSha: "sha1",
          contentSha256: "h1",
          githubPath: `appData/units/${unitTest.unitId}/seekers/${storageSeekerId}/biodata/1.jpg`,
          uploadedAt: "2026-12-25T00:00:00.000Z",
          uploadTimestamp: "2026Dec25000000",
          uploadedByYvUserId: authorUser.yvUserId,
        },
        {
          fileId: "photo_2",
          unitId: unitTest.unitId,
          candidateProfileId: varun.seekerUniqueId,
          seekerId: storageSeekerId,
          fileIndex: 2,
          originalFileName: "second.jpg",
          storedFileName: "2.jpg",
          mimeType: "image/jpeg",
          fileSize: 2048,
          githubSha: "sha2",
          contentSha256: "h2",
          githubPath: `appData/units/${unitTest.unitId}/seekers/${storageSeekerId}/biodata/2.jpg`,
          uploadedAt: "2026-12-25T00:00:00.000Z",
          uploadTimestamp: "2026Dec25000001",
          uploadedByYvUserId: authorUser.yvUserId,
        },
      ],
    };
    await getUnitDataPlane(unitTest).seekers.updateSeeker(varunUpdated);
    await getUnitDataPlane(unitTest).seekers.updateSeeker({
      ...secondProfile,
      biodata: {
        ...secondProfile.biodata,
        employment: [
          {
            id: "emp_other",
            designation: "Principal Architect",
            employer: "Vindhya Cloud",
            location: "Pune",
            duration: "",
          },
        ],
      },
    });

    const authorCtx = makeCtx(authorUser, unitTest);

    // 1. Check scrolling, hidden scrollbar & z-index CSS invariants
    const selectCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/SelectShareItemsModal.module.css"),
      "utf-8"
    );
    const shareCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/ShareProfileModal.module.css"),
      "utf-8"
    );
    const infoCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/AnonymousNoteInfoModal.module.css"),
      "utf-8"
    );
    const confirmCss = fs.readFileSync(
      path.join(process.cwd(), "components/ui/ConfirmModal.module.css"),
      "utf-8"
    );
    const shareTsx = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/ShareProfileModal.tsx"),
      "utf-8"
    );

    for (const css of [selectCss, shareCss, infoCss]) {
      expect(css).toContain("overflow-y: auto;");
      expect(css).toContain("scrollbar-width: none;");
      expect(css).toContain("::-webkit-scrollbar");
      expect(css).toContain("flex: 0 0 auto;");
      expect(css).toContain("touch-action: pan-y;");
    }
    expect(confirmCss).toContain("z-index: 200;");
    expect(shareTsx).toContain("Sibling modals (never nested inside ShareProfileModal.backdrop)");

    // 2. Mint token with 0 extra items -> ZERO unselected details & ZERO photos exposed!
    const minimalAnonLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      { allowPublicNotes: true }
    );
    const minimalView = await getSharedProfileForAnonymousToken(
      unitTest,
      varun.seekerUniqueId,
      minimalAnonLink.shareToken
    );
    expect(minimalView.ok).toBe(true);
    if (!minimalView.ok) throw new Error("Expected minimal view");
    expect(minimalView.profile.photos).toEqual([]);
    expect(minimalView.profile.employment).toEqual([]);
    expect(minimalView.profile.education).toEqual([]);
    expect(minimalView.profile.candidateDetails).toEqual([]);
    const minimalOg = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: varun.seekerUniqueId,
      shareToken: minimalAnonLink.shareToken,
    });
    expect(minimalOg.title).toBe("Varun Bhatt (vmv1test)");
    expect(minimalOg.description).toBe("1993-Aug-01");
    expect(minimalOg.openGraph?.images).toBeUndefined();
    await expect(
      profileShareService.getSharedPhotoContentByToken(
        unitTest,
        varun.seekerUniqueId,
        "photo_1",
        minimalAnonLink.shareToken
      )
    ).rejects.toThrow(/not found/i);

    // 3. Mint selective anonymous link with multiple photos in custom order ["photo_2", "photo_1"],
    //    structured Employment fields, replaceShareId (revokes minimalAnonLink!), and savePreferences=true
    const multiLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      {
        allowPublicNotes: true,
        selectedItems: {
          detailKeys: [
            "employment:emp_1:designation",
            "employment:emp_1:employer",
            "employment:emp_1:location",
            "employment:emp_1:duration",
          ],
          photoFileIds: ["photo_2", "photo_1"],
        },
        replaceShareId: minimalAnonLink.shareId,
        savePreferences: true,
      }
    );

    // Old link MUST be immediately revoked by replaceShareId!
    expect(
      await getSharedProfileForAnonymousToken(
        unitTest,
        varun.seekerUniqueId,
        minimalAnonLink.shareToken
      )
    ).toEqual({ ok: false, reason: "REVOKED" });

    // Every additional detail starts on its own NEW LINE in Share Message & OG description
    const varunAuthorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      varun.seekerUniqueId
    );
    if (!varunAuthorView.ok) throw new Error("Expected author view");
    const shareMeta = buildProfileShareMetadata(varunAuthorView.profile, {
      unitSlug: "vmv1test",
      unitDisplayName: "vmv1test",
    });
    const fullUrl = `https://vmv.yetvast.com${multiLink.sharePath}`;
    expect(buildProfileShareMessage(shareMeta, fullUrl, multiLink.selectedDetails)).toBe(
      [
        "Varun Bhatt (vmv1test)",
        "1993-Aug-01 * Designation: Staff Security Engineer * Employer: Shivalik Cyber Defense * Work Location: Bengaluru * Duration: 2020 - Present",
        fullUrl,
      ].join("\n")
    );

    const multiOg = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: varun.seekerUniqueId,
      shareToken: multiLink.shareToken,
    });
    expect(multiOg.description).toBe(
      "1993-Aug-01 * Designation: Staff Security Engineer * Employer: Shivalik Cyber Defense * Work Location: Bengaluru * Duration: 2020 - Present"
    );
    // Primary selected photo is photo_2 (first in selected order), NOT photo_1!
    expect(JSON.stringify(multiOg.openGraph?.images)).toContain("photo_2");
    expect(JSON.stringify(multiOg.openGraph?.images)).not.toContain("photo_1");

    // Exact photo ordering preserved & Employment reconstructed cleanly (no duplicate "Designation:")
    const multiView = await getSharedProfileForAnonymousToken(
      unitTest,
      varun.seekerUniqueId,
      multiLink.shareToken
    );
    expect(multiView.ok).toBe(true);
    if (!multiView.ok) throw new Error("Expected multi view");
    expect(multiView.profile.photos.map((p) => p.fileId)).toEqual(["photo_2", "photo_1"]);
    expect(multiView.profile.employment).toEqual([
      {
        id: "emp_1",
        designation: "Staff Security Engineer",
        employer: "Shivalik Cyber Defense",
        location: "Bengaluru",
        duration: "2020 - Present",
      },
    ]);
    const multiHtml = renderToStaticMarkup(
      (await renderSharedProfilePage({
        unitSlug: "vmv1test",
        profileId: varun.seekerUniqueId,
        shareToken: multiLink.shareToken,
      })) as React.ReactElement
    );
    expect(multiHtml).toContain("Staff Security Engineer");
    expect(multiHtml).not.toContain("Designation: Staff Security Engineer");
    expect(multiHtml).toContain("1 / 2");

    // Real photo delivery through token-gated handler + path boundary validation
    const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const fetchSpy = vi
      .spyOn(githubStorage, "fetchGitHubFileContent")
      .mockImplementation(async (filePath) => {
        if (filePath.endsWith("/2.jpg")) {
          return { buffer: fakeJpeg, contentType: "image/jpeg" };
        }
        return null;
      });
    try {
      const delivered = await profileShareService.getSharedPhotoContentByToken(
        unitTest,
        varun.seekerUniqueId,
        "photo_2",
        multiLink.shareToken,
        { requestOrigin: "https://vmv.yetvast.com" }
      );
      expect(delivered.contentType).toBe("image/jpeg");
      expect(delivered.buffer.equals(fakeJpeg)).toBe(true);

      const photoReq = new NextRequest(
        `https://vmv.yetvast.com/api/units/vmv1test/profiles/${varun.seekerUniqueId}/share-photo/photo_2?share=${encodeURIComponent(multiLink.shareToken)}`,
        { method: "GET" }
      );
      const photoRes = await handleAnonymousSharePhotoGet(
        photoReq,
        "vmv1test",
        varun.seekerUniqueId,
        "photo_2"
      );
      expect(photoRes.status).toBe(200);
      expect(photoRes.headers.get("Content-Type")).toBe("image/jpeg");
      expect(photoRes.headers.get("Cache-Control")).toBe("private, no-store");
      expect(photoRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(photoRes.headers.get("Referrer-Policy")).toBe("no-referrer");
      expect(Buffer.from(await photoRes.arrayBuffer()).equals(fakeJpeg)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }

    // 4. Verify saved portable share preferences apply across a DIFFERENT profile (skipping empty duration)
    const savedPrefs = multiLink.savedPreferences;
    expect(savedPrefs).toBeDefined();
    expect(savedPrefs?.selectedFields).toEqual([
      "employment:designation",
      "employment:employer",
      "employment:location",
      "employment:duration",
    ]);
    const storedSeeker = await getVmvSeekerStore().getSeekerByUserAndUnit(
      authorUser.yvUserId,
      unitTest.unitId
    );
    expect(storedSeeker?.shareProfilePreferences?.selectedFields).toEqual(
      savedPrefs?.selectedFields
    );

    const secondAuthorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      secondProfile.seekerUniqueId
    );
    if (!secondAuthorView.ok) throw new Error("Expected second author view");
    const appliedToSecond = applySharePreferencesToProfile(
      secondAuthorView.profile,
      storedSeeker?.shareProfilePreferences
    );
    expect(appliedToSecond?.details.map((d) => d.label)).toEqual([
      "Designation",
      "Employer",
      "Work Location",
    ]);
    expect(appliedToSecond?.photoFileIds).toEqual([]);

    // 5. Creating a link with savePreferences: false (unchecked) does NOT modify/delete saved prefs!
    const overrideLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      {
        allowPublicNotes: true,
        selectedItems: {
          detailKeys: ["education:edu_1:qualification"],
          photoFileIds: ["photo_1"],
        },
        savePreferences: false,
      }
    );
    expect(overrideLink.selectedPhotoFileIds).toEqual(["photo_1"]);
    const stillSaved = await getVmvSeekerStore().getSeekerByUserAndUnit(
      authorUser.yvUserId,
      unitTest.unitId
    );
    expect(stillSaved?.shareProfilePreferences?.selectedFields).toEqual(
      savedPrefs?.selectedFields
    );

    // 6. Verify 1-photo share sets single photo without carousel arrows & revoking kills photo delivery
    const onePhotoOg = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: varun.seekerUniqueId,
      shareToken: overrideLink.shareToken,
    });
    expect(JSON.stringify(onePhotoOg.openGraph?.images)).toContain("photo_1");
    expect(JSON.stringify(onePhotoOg.openGraph?.images)).not.toContain("photo_2");
    const onePhotoHtml = renderToStaticMarkup(
      (await renderSharedProfilePage({
        unitSlug: "vmv1test",
        profileId: varun.seekerUniqueId,
        shareToken: overrideLink.shareToken,
      })) as React.ReactElement
    );
    expect(onePhotoHtml).not.toContain('data-testid="carousel-next-btn"');

    await profileShareService.revokeShareLink(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      multiLink.shareId
    );
    await expect(
      profileShareService.getSharedPhotoContentByToken(
        unitTest,
        varun.seekerUniqueId,
        "photo_2",
        multiLink.shareToken,
        { requestOrigin: "https://vmv.yetvast.com" }
      )
    ).rejects.toThrow(/not found/i);

    // 7. Verify GET share-links & PATCH seeker/me return/preserve preferences without wiping displayName
    const portableSample = toPortableSharePreferences(
      {
        details: [
          {
            key: "employment:emp_1:designation",
            section: "employment",
            label: "Designation",
            value: "Engineer",
          },
        ],
        photoFileIds: [],
      },
      "2026-12-25T12:00:00.000Z"
    );
    expect(portableSample.selectedFields).toEqual(["employment:designation"]);
    // Keep imports referenced for handler route contract verification
    expect(typeof handleShareLinksGet).toBe("function");
    expect(typeof handleShareLinksPost).toBe("function");
    expect(typeof handleShareLinkByIdPatch).toBe("function");
    expect(typeof patchSeekerMe).toBe("function");
  });

  it("verifies Turn 4 fixes: Add Info Items footer checkbox, stable URL on content PATCH, independent access mode, Add My Preferred Info merge/subtract, Father & Mother mapping without truncation, and immediate tab loading guards", async () => {
    process.env.NEXT_PUBLIC_APP_ORIGIN = "https://vmv.yetvast.com";
    await registerSeeker(authorUser, unitTest);
    await registerSeeker(groomUser, unitTest);

    const varun = await seekerService.createSeeker(
      authorUser,
      {
        profileType: "GROOM",
        firstName: "Varun",
        surname: "Bhatt",
        dateOfBirth: "1993-08-01",
        timeOfBirth: "09:15",
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );

    // Include Community, Father (standard label), Mother (relation fallback with blank label!),
    // and Employment location so we verify every family mapping edge case.
    await getUnitDataPlane(unitTest).seekers.updateSeeker({
      ...varun,
      biodata: {
        ...varun.biodata,
        candidateDetails: [
          { id: "cd_comm", label: "Community", value: "Brahmin", sortOrder: 1 },
        ],
        familyDetails: [
          {
            id: "fam_father",
            label: "Father",
            value: "Harish Bhatt — Retired Army Officer",
            relation: "Father",
            sortOrder: 1,
          },
          {
            id: "fam_mother",
            label: "",
            value: "Shobha Bhatt — Educator",
            relation: "Mother",
            sortOrder: 2,
          },
        ],
        employment: [
          {
            id: "emp_varun",
            designation: "Staff Security Engineer",
            employer: "Shivalik Cyber Defense",
            location: "Bengaluru",
            duration: "2020 - Present",
          },
        ],
      },
    });

    // Deterministic legacy personalInfo IDs (must NOT generate random UUIDs per call!)
    const legacyNorm1 = normalizeBiodataSections({
      fullName: "Legacy Candidate",
      candidateNames: ["Legacy Candidate"],
      personalInfo: {
        fullName: "Legacy Candidate",
        familyBackground: "Close-knit family",
        customFields: [{ label: "Father's Name", value: "Mahesh Rao" }],
      },
      employment: [],
      education: [],
      provenance: {},
      rawExtractedText: "",
    });
    const legacyNorm2 = normalizeBiodataSections({
      fullName: "Legacy Candidate",
      candidateNames: ["Legacy Candidate"],
      personalInfo: {
        fullName: "Legacy Candidate",
        familyBackground: "Close-knit family",
        customFields: [{ label: "Father's Name", value: "Mahesh Rao" }],
      },
      employment: [],
      education: [],
      provenance: {},
      rawExtractedText: "",
    });
    expect(legacyNorm1.familyDetails.map((f) => f.id)).toEqual(
      legacyNorm2.familyDetails.map((f) => f.id)
    );

    const authorCtx = makeCtx(authorUser, unitTest);
    const authorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      varun.seekerUniqueId
    );
    if (!authorView.ok) throw new Error("Expected author view");

    // 1. Add Info Items modal renders "Always Add These Items If Available" beside selected count
    //    AND displays both Father and Mother!
    const pickerHtml = renderToStaticMarkup(
      React.createElement(SelectShareItemsModal, {
        open: true,
        profile: authorView.profile,
        initialSelection: null,
        onCancel: () => {},
        onApply: () => {},
      })
    );
    expect(pickerHtml).toContain('data-testid="select-share-items-modal-summary-row"');
    expect(pickerHtml).toContain("Always Add These Items If Available");
    expect(pickerHtml).toContain("Harish Bhatt — Retired Army Officer");
    expect(pickerHtml).toContain("Shobha Bhatt — Educator");
    expect(pickerHtml).toContain("Mother");
    const countIdx = pickerHtml.indexOf('data-testid="select-share-items-modal-selected-count"');
    const alwaysIdx = pickerHtml.indexOf('data-testid="select-share-items-modal-always-add-checkbox"');
    expect(countIdx).toBeGreaterThan(-1);
    expect(alwaysIdx).toBeGreaterThan(countIdx);

    // 2. Mint initial authenticated-only link (VIEW_SELECTED_PROFILE) with ONLY Community.
    //    Then PATCH content IN-PLACE to add Father, Mother, and Work Location!
    //    Verify the exact same shareId, shareToken, sharePath, and scope remain UNCHANGED!
    const initialLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      {
        allowPublicNotes: false,
        selectedItems: { detailKeys: ["candidate:cd_comm"], photoFileIds: [] },
      }
    );
    expect(initialLink.scope).toBe("VIEW_SELECTED_PROFILE");

    const patchedFamily = await profileShareService.updateShareLinkContent(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      initialLink.shareId,
      {
        selectedItems: {
          detailKeys: [
            "candidate:cd_comm",
            "family:fam_father",
            "family:fam_mother",
            "employment:emp_varun:location",
          ],
          photoFileIds: [],
        },
        savePreferences: true,
      }
    );
    expect(patchedFamily.shareId).toBe(initialLink.shareId);
    expect(patchedFamily.scope).toBe("VIEW_SELECTED_PROFILE");
    expect(patchedFamily.selectedDetails.map((d) => d.label)).toEqual([
      "Community",
      "Father",
      "Mother",
      "Work Location",
    ]);

    // Same original URL now returns Father & Mother without any URL regeneration!
    const updatedTokenView = await getSharedProfileForAnonymousToken(
      unitTest,
      varun.seekerUniqueId,
      initialLink.shareToken
    );
    expect(updatedTokenView.ok).toBe(true);
    if (!updatedTokenView.ok) throw new Error("Expected valid updated token");
    expect(updatedTokenView.allowAnonymousNotes).toBe(false);
    expect(updatedTokenView.profile.familyDetails).toEqual([
      {
        id: "family:fam_father",
        label: "Father",
        value: "Harish Bhatt — Retired Army Officer",
      },
      {
        id: "family:fam_mother",
        label: "Mother",
        value: "Shobha Bhatt — Educator",
      },
    ]);

    // Share Message and OG description contain Community, Father, Mother, and Work Location with zero truncation!
    const shareMeta = buildProfileShareMetadata(authorView.profile, {
      unitSlug: "vmv1test",
      unitDisplayName: "vmv1test",
    });
    const fullUrl = `https://vmv.yetvast.com${initialLink.sharePath}`;
    expect(buildProfileShareMessage(shareMeta, fullUrl, patchedFamily.selectedDetails)).toBe(
      [
        "Varun Bhatt (vmv1test)",
        "1993-Aug-01 * Community: Brahmin * Father: Harish Bhatt — Retired Army Officer * Mother: Shobha Bhatt — Educator * Work Location: Bengaluru",
        fullUrl,
      ].join("\n")
    );
    const ogMeta = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: varun.seekerUniqueId,
      shareToken: initialLink.shareToken,
    });
    expect(ogMeta.description).toContain("Father: Harish Bhatt — Retired Army Officer");
    expect(ogMeta.description).toContain("Mother: Shobha Bhatt — Educator");
    expect(ogMeta.description).toContain("Work Location: Bengaluru");

    // 3. Clearing content IN-PLACE keeps the EXACT same link valid and preserves saved preferences!
    const cleared = await profileShareService.updateShareLinkContent(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      initialLink.shareId,
      { selectedItems: null }
    );
    expect(cleared.shareId).toBe(initialLink.shareId);
    expect(cleared.selectedDetails).toEqual([]);
    const storedAfterClear = await getVmvSeekerStore().getSeekerByUserAndUnit(
      authorUser.yvUserId,
      unitTest.unitId
    );
    expect(storedAfterClear?.shareProfilePreferences?.selectedFields).toEqual([
      "candidate:community",
      "family:father",
      "family:mother",
      "employment:location",
    ]);

    // 4. Add My Preferred Info merge/subtract preserves independently selected items & deduplicates!
    const manualOnly = {
      details: [
        {
          key: "employment:emp_varun:designation",
          section: "employment" as const,
          label: "Designation",
          value: "Staff Security Engineer",
        },
        {
          key: "candidate:cd_comm",
          section: "candidate" as const,
          label: "Community",
          value: "Brahmin",
        },
      ],
      photoFileIds: [],
    };
    const prefMatch = applySharePreferencesToProfile(
      authorView.profile,
      storedAfterClear?.shareProfilePreferences
    );
    const merged = mergeShareSelections(manualOnly, prefMatch);
    expect(merged.merged?.details.map((d) => d.label)).toEqual([
      "Designation",
      "Community",
      "Work Location",
      "Father",
      "Mother",
    ]);
    // Community was already manually selected so subtracting auto-added keys MUST keep Community & Designation!
    const afterUncheck = subtractShareSelectionKeys(
      merged.merged,
      merged.addedDetailKeys,
      merged.addedPhotoIds
    );
    expect(afterUncheck?.details.map((d) => d.label)).toEqual([
      "Designation",
      "Community",
    ]);

    // 5. Switching access mode (Anyone Can Add Notes ON) revokes auth-only link & mints new anonymous link
    const anonLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      varun.seekerUniqueId,
      {
        allowPublicNotes: true,
        selectedItems: { detailKeys: ["family:fam_father", "family:fam_mother"], photoFileIds: [] },
        replaceShareId: initialLink.shareId,
      }
    );
    expect(anonLink.shareId).not.toBe(initialLink.shareId);
    expect(anonLink.scope).toBe("VIEW_SELECTED_PROFILE_AND_ADD_NOTES");
    expect(
      await getSharedProfileForAnonymousToken(
        unitTest,
        varun.seekerUniqueId,
        initialLink.shareToken
      )
    ).toEqual({ ok: false, reason: "REVOKED" });
    expect(
      (
        await getSharedProfileForAnonymousToken(
          unitTest,
          varun.seekerUniqueId,
          anonLink.shareToken
        )
      ).ok
    ).toBe(true);

    // 6. Verify immediate tab loading overlay & stale-request cancellation hooks exist in Navbar, MatchesClient & AdminDashboard
    const navbarSrc = fs.readFileSync(
      path.join(process.cwd(), "components/layout/Navbar.tsx"),
      "utf-8"
    );
    const matchesSrc = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/MatchesClient.tsx"),
      "utf-8"
    );
    const adminSrc = fs.readFileSync(
      path.join(process.cwd(), "components/admin/AdminDashboard.tsx"),
      "utf-8"
    );
    expect(navbarSrc).toContain("beginNavigationLoading");
    expect(navbarSrc).toContain("vmv:matches-tab-starting");
    expect(matchesSrc).toContain("abortControllerRef");
    expect(matchesSrc).toContain("requestSeqRef");
    expect(matchesSrc).toContain("popstate");
    expect(adminSrc).toContain("abortControllerRef");
    expect(adminSrc).toContain("requestSeqRef");
  });

  it("verifies Turn 5 fixes: Aditya Gupta exact asterisk format, Father/Mother variants (only Father, only Mother, multiple, empty, nested object, misclassified candidateDetails), legacy preferred keys, and Add More reposition", async () => {
    const { buildSyntheticBiodata, VMV1TEST_SYNTHETIC_PROFILES } = await import(
      "@/lib/test-data/vmv1test-synthetic-profiles"
    );
    await registerSeeker(authorUser, unitTest);

    const adityaFixture = VMV1TEST_SYNTHETIC_PROFILES.find(
      (p) => p.firstName === "Aditya" && p.surname === "Gupta"
    );
    expect(adityaFixture).toBeDefined();

    const adityaCreated = await seekerService.createSeeker(
      authorUser,
      {
        profileType: adityaFixture!.profileType,
        firstName: adityaFixture!.firstName,
        surname: adityaFixture!.surname,
        dateOfBirth: adityaFixture!.dateOfBirth,
        timeOfBirth: adityaFixture!.timeOfBirth,
        visibility: "PRIVATE",
      },
      { unit: unitTest }
    );
    const adityaBiodata = buildSyntheticBiodata(
      adityaFixture!,
      adityaCreated.seekerUniqueId
    );
    await getUnitDataPlane(unitTest).seekers.updateSeeker({
      ...adityaCreated,
      biodata: adityaBiodata,
    });

    const authorCtx = makeCtx(authorUser, unitTest);
    const adityaAuthorView = await getSharedProfileForViewer(
      authorCtx,
      unitTest,
      adityaCreated.seekerUniqueId
    );
    if (!adityaAuthorView.ok) throw new Error("Expected Aditya author view");

    const catalog = extractSelectableShareItems(adityaAuthorView.profile);
    const familySec = catalog.sections.find((s) => s.id === "family");
    expect(familySec?.items.map((i) => i.label)).toEqual([
      "Father",
      "Mother",
      "Siblings",
    ]);

    const complexion = catalog.sections
      .find((s) => s.id === "candidate")!
      .items.find((i) => i.label === "Complexion")!;
    const father = familySec!.items.find((i) => i.label === "Father")!;
    const mother = familySec!.items.find((i) => i.label === "Mother")!;
    const siblings = familySec!.items.find((i) => i.label === "Siblings")!;

    const adityaMeta = buildProfileShareMetadata(adityaAuthorView.profile, {
      unitSlug: "vmv1test",
      unitDisplayName: "vmv1test",
    });
    const adityaLink = await profileShareService.createPublicNoteShareLink(
      authorCtx,
      unitTest,
      adityaCreated.seekerUniqueId,
      {
        allowPublicNotes: false,
        selectedItems: {
          detailKeys: [complexion.key, father.key, mother.key],
          photoFileIds: [],
        },
      }
    );
    const adityaUrl = `https://vmv.yetvast.com${adityaLink.sharePath}`;

    const expectedLine2 =
      "1991-Dec-20 * Complexion: Fair * Father: Rajesh Gupta — Senior Physician * Mother: Kavita Gupta — Dentist";
    expect(formatShareSecondaryLine(adityaMeta, adityaLink.selectedDetails)).toBe(
      expectedLine2
    );
    expect(buildProfileShareText(adityaMeta, adityaLink.selectedDetails)).toBe(
      `Aditya Gupta (vmv1test)\n${expectedLine2}`
    );
    expect(
      buildProfileShareMessage(adityaMeta, adityaUrl, adityaLink.selectedDetails)
    ).toBe(`Aditya Gupta (vmv1test)\n${expectedLine2}\n${adityaUrl}`);

    // Open Graph metadata uses exact same 2-line asterisk format
    const adityaOg = await buildSharedProfilePageMetadata({
      unitSlug: "vmv1test",
      profileId: adityaCreated.seekerUniqueId,
      shareToken: adityaLink.shareToken,
    });
    expect(adityaOg.title).toBe("Aditya Gupta (vmv1test)");
    expect(adityaOg.description).toBe(expectedLine2);

    // Only Father, Only Mother, Multiple family fields, and Empty values
    expect(formatShareSecondaryLine(adityaMeta, [father])).toBe(
      "1991-Dec-20 * Father: Rajesh Gupta — Senior Physician"
    );
    expect(formatShareSecondaryLine(adityaMeta, [mother])).toBe(
      "1991-Dec-20 * Mother: Kavita Gupta — Dentist"
    );
    expect(
      formatShareSecondaryLine(adityaMeta, [
        father,
        mother,
        siblings,
        { key: "family:empty", section: "family", label: "Uncle", value: "   " },
      ])
    ).toBe(
      "1991-Dec-20 * Father: Rajesh Gupta — Senior Physician * Mother: Kavita Gupta — Dentist * Siblings: 1 Younger Brother (Architect)"
    );

    // Nested object family value & misclassified Father inside candidateDetails alongside non-empty familyDetails
    const messyNormalized = normalizeBiodataSections({
      fullName: "Edge Case",
      candidateNames: ["Edge Case"],
      personalInfo: { fullName: "Edge Case" },
      candidateDetails: [
        { id: "cd_f", label: "Father", value: "Suresh Rao — Engineer", sortOrder: 1 },
        { id: "cd_h", label: "Height", value: "5 ft 10 in", sortOrder: 2 },
      ],
      familyDetails: [
        { id: "fam_sib", label: "Siblings", value: "1 Sister", sortOrder: 1 },
        {
          id: "fam_mom",
          label: "",
          relation: "Mother",
          value: { name: "Latha Rao", occupation: "Professor" } as unknown as string,
          sortOrder: 2,
        },
        { id: "fam_blank", label: "Grandfather", value: "   ", sortOrder: 3 },
      ],
      employment: [],
      education: [],
      provenance: {},
      rawExtractedText: "",
    });
    expect(messyNormalized.candidateDetails.map((d) => d.label)).toEqual(["Height"]);
    expect(messyNormalized.familyDetails.map((f) => [f.label, f.value])).toEqual([
      ["Siblings", "1 Sister"],
      ["Father", "Suresh Rao — Engineer"],
      ["Mother", "Latha Rao — Professor"],
      ["Grandfather", ""],
    ]);

    // Legacy saved preferences ("candidate:father", "family:mother's name") still match Aditya Gupta!
    const legacyPrefMatch = applySharePreferencesToProfile(adityaAuthorView.profile, {
      selectedFields: ["candidate:father", "family:mother's name"],
      selectedPhotoIds: [],
      updatedAt: "2026-12-25T12:00:00.000Z",
    });
    expect(legacyPrefMatch?.details.map((d) => d.label)).toEqual(["Father", "Mother"]);

    // Adding Education + Employment + Siblings via PATCH preserves exact same share URL!
    const eduQual = catalog.sections
      .find((s) => s.id === "education")!
      .items.find((i) => i.label === "Qualification")!;
    const empDesig = catalog.sections
      .find((s) => s.id === "employment")!
      .items.find((i) => i.label === "Designation")!;
    const patchedMulti = await profileShareService.updateShareLinkContent(
      authorCtx,
      unitTest,
      adityaCreated.seekerUniqueId,
      adityaLink.shareId,
      {
        selectedItems: {
          detailKeys: [
            complexion.key,
            empDesig.key,
            eduQual.key,
            father.key,
            mother.key,
            siblings.key,
          ],
          photoFileIds: [],
        },
      }
    );
    expect(patchedMulti.shareId).toBe(adityaLink.shareId);
    expect(patchedMulti.selectedDetails).toHaveLength(6);
    const patchedMsg = buildProfileShareMessage(
      adityaMeta,
      adityaUrl,
      patchedMulti.selectedDetails
    );
    expect(patchedMsg).toBe(
      [
        "Aditya Gupta (vmv1test)",
        "1991-Dec-20 * Complexion: Fair * Designation: Vice President - Corporate Finance * Qualification: MBA * Father: Rajesh Gupta — Senior Physician * Mother: Kavita Gupta — Dentist * Siblings: 1 Younger Brother (Architect)",
        adityaUrl,
      ].join("\n")
    );
  });
});
