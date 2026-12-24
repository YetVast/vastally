import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { Navbar } from "@/components/layout/Navbar";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { ShareProfileModal } from "@/components/seeker/ShareProfileModal";
import { SharedProfileClient } from "@/components/seeker/SharedProfileClient";
import { sanitizeRelativeReturnTo } from "@/lib/auth/oauth";
import {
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
  buildProfileShareMetadata,
  buildShareProfilePath,
  buildShareProfileUrl,
} from "@/lib/seeker/share";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { buildSharedProfilePageMetadata, renderSharedProfilePage } from "@/lib/vmv/unit-pages";
import { allianceService } from "@/services/alliance.service";
import { seekerService } from "@/services/seeker.service";
import {
  getSharedProfileForViewer,
  getSharedProfileMetadata,
} from "@/services/shared-profile.service";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

vi.stubGlobal("React", React);

const mockPathnameHolder = { value: "/alpha/matches" };
const mockRedirect = vi.fn((url: string) => {
  const err = new Error(`NEXT_REDIRECT:${url}`) as Error & { digest?: string };
  err.digest = `NEXT_REDIRECT;replace;${url};307`;
  throw err;
});

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathnameHolder.value,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => mockRedirect(url),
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

const unitAlpha: UnitRecord = {
  unitId: "alpha_unit_2026",
  slug: "alpha",
  name: "Alpha Unit",
  displayName: "Alpha Unit",
  unitAdmins: [
    {
      yvUserId: "yv_admin_alpha",
      email: "admin@alpha.test",
      displayName: "Alpha Admin",
      status: "ACTIVE",
      assignedAt: "2026-12-01T00:00:00.000Z",
      assignedByYvUserId: "yv_root",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  unitAdminEmails: ["admin@alpha.test"],
  activeUnitAdminUserIds: ["yv_admin_alpha"],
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

const unitBeta: UnitRecord = {
  ...unitAlpha,
  unitId: "beta_unit_2026",
  slug: "beta",
  name: "Beta Unit",
  displayName: "Beta Unit",
  unitAdmins: [
    {
      yvUserId: "yv_admin_beta",
      email: "admin@beta.test",
      displayName: "Beta Admin",
      status: "ACTIVE",
      assignedAt: "2026-12-01T00:00:00.000Z",
      assignedByYvUserId: "yv_root",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ],
  unitAdminEmails: ["admin@beta.test"],
  activeUnitAdminUserIds: ["yv_admin_beta"],
};

const brideOwner: VastSessionUser = {
  yvUserId: "yv_bride_owner",
  displayName: "Bride Owner",
  email: "bride@alpha.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const groomViewer: VastSessionUser = {
  yvUserId: "yv_groom_viewer",
  displayName: "Groom Viewer",
  email: "groom@alpha.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const otherBrideViewer: VastSessionUser = {
  yvUserId: "yv_other_bride",
  displayName: "Other Bride",
  email: "otherbride@alpha.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const alphaAdmin: VastSessionUser = {
  yvUserId: "yv_admin_alpha",
  displayName: "Alpha Admin",
  email: "admin@alpha.test",
  emailVerified: true,
  role: "UNIT_ADMIN",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const betaAdmin: VastSessionUser = {
  yvUserId: "yv_admin_beta",
  displayName: "Beta Admin",
  email: "admin@beta.test",
  emailVerified: true,
  role: "UNIT_ADMIN",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

const vmvAdmin: VastSessionUser = {
  yvUserId: "yv_root_vmv_admin",
  displayName: "VMV Root Admin",
  email: "root@yetvast.test",
  emailVerified: true,
  role: "VMV_ADMIN",
  provider: "google",
  authenticatedAt: "2026-12-25T00:00:00.000Z",
};

function makeCtx(
  user: VastSessionUser,
  unit: UnitRecord,
  platformRole: ServerAuthorizationContext["platformRole"],
  assignedUnitIds: string[]
): ServerAuthorizationContext {
  const unitRole =
    platformRole === "VMV_ADMIN" ||
    (platformRole === "UNIT_ADMIN" && assignedUnitIds.includes(unit.unitId))
      ? "UNIT_ADMIN"
      : "SEEKER";
  return {
    user,
    userId: user.yvUserId,
    platformRole,
    activeUnitId: unit.unitId,
    unitSlug: unit.slug,
    unitRole,
    assignedUnitIds,
    session: {
      isValid: true,
      sessionId: user.sessionId || "sess_test",
      revoked: false,
      expiresAt: null,
    },
  };
}

const SAMPLE_WITH_PHOTOS: CandidateProfileCardDto = {
  profileId: "ANANYAK1997Mar140642A",
  profileType: "BRIDE",
  candidateIdentity: "Bride",
  fullName: "Ananya Kapoor",
  dateOfBirth: "1997-03-14",
  birthYearMonthDisplay: "1997-Mar",
  birthYearMonthKey: "1997-03",
  status: "NOT_VERIFIED",
  visibility: "PUBLIC",
  photos: [
    {
      fileId: "p1",
      originalFileName: "portrait1.jpg",
      mimeType: "image/jpeg",
      previewUrl: "/api/units/alpha/matches/photos/ANANYAK1997Mar140642A/p1",
    },
    {
      fileId: "p2",
      originalFileName: "portrait2.jpg",
      mimeType: "image/jpeg",
      previewUrl: "/api/units/alpha/matches/photos/ANANYAK1997Mar140642A/p2",
    },
  ],
  candidateDetails: [{ id: "c1", label: "Height", value: "5ft 5in" }],
  employment: [{ id: "e1", designation: "Engineer" }],
  familyDetails: [{ id: "f1", label: "Father", value: "Ramesh" }],
  education: [{ id: "ed1", qualification: "B.Tech" }],
  contactDetails: [{ id: "ct1", label: "Phone", value: "+91 9876543210" }],
  contactDetailsVisible: true,
  hasLinkedAccount: true,
  hasAvailableContactInfo: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

const SAMPLE_NO_PHOTOS: CandidateProfileCardDto = {
  ...SAMPLE_WITH_PHOTOS,
  profileId: "NOPHOTO1996Apr100800A",
  fullName: "Divya Nair",
  photos: [],
};

describe("VMV Profile Modal Sizing, Photo Navigation, Search Row, and Profile Sharing", () => {
  let vmvSeekerStore: InMemoryVmvSeekerStore;

  beforeEach(async () => {
    resetAllStoresForTesting();
    mockPathnameHolder.value = "/alpha/matches";
    mockSessionHolder.user = null;
    mockRedirect.mockClear();
    process.env.SESSION_SECRET = "test-secret-profile-modal-photo-nav-search-share-2026";
    process.env.YETVAST_VMV_ADMIN_USER_ID = "yv_root_vmv_admin";

    const cp = new InMemoryVmvControlPlaneStore();
    await cp.createUnitAtomic(unitAlpha);
    await cp.createUnitAtomic(unitBeta);
    setVmvControlPlaneStoreForTesting(cp);
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
  });

  async function registerSeeker(user: VastSessionUser, unit: UnitRecord = unitAlpha) {
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email: user.email,
      emailNormalized: user.email!.toLowerCase(),
      emailVerified: true,
      displayName: user.displayName,
      now: new Date("2026-12-25T00:00:00.000Z"),
    });
    if (!res.ok) throw new Error(res.message);
    return res.seeker;
  }

  it("1-3. applies conditional modal sizing (60dvh no photos / 85dvh with photos) and 500px min photo section", () => {
    const modalCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/ProfileViewModal.module.css"),
      "utf-8"
    );
    const profileCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/SeekerProfileView.module.css"),
      "utf-8"
    );

    // No photos: min-height 60dvh, ~10dvh top gap, remaining space below (align-items: flex-start)
    expect(modalCss).toContain(".backdropNoPhotos");
    expect(modalCss).toContain("align-items: flex-start;");
    expect(modalCss).toContain("max(10dvh, env(safe-area-inset-top))");
    expect(modalCss).toContain("min-height: 60dvh;");

    // With photos: min-height 85dvh, ~5dvh top gap, ~10dvh bottom gap
    expect(modalCss).toContain(".backdropWithPhotos");
    expect(modalCss).toContain("max(5dvh, env(safe-area-inset-top))");
    expect(modalCss).toContain("max(10dvh, env(safe-area-inset-bottom))");
    expect(modalCss).toContain("min-height: 85dvh;");

    // Photo section min-height 500px on both desktop and mobile
    expect(profileCss).toContain(".photosRowModalWithPhotos {\n  min-height: 500px;\n  height: 500px;\n}");
    expect(profileCss).not.toContain("min-height: 220px;");
    expect(profileCss).toContain("object-fit: contain;");

    // Lightbox Photo View matches 85dvh with 5dvh top / 10dvh bottom
    expect(profileCss).toContain("min-height: 85dvh;");

    // Runtime class / data attribute toggle for Seeker and UnitAdmin
    const noPhotoHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_NO_PHOTOS,
        viewerRole: "SEEKER",
        onClose: () => {},
      })
    );
    expect(noPhotoHtml).toContain('data-has-photos="false"');
    expect(noPhotoHtml).toContain("dialogNoPhotos");
    expect(noPhotoHtml).toContain("No photos added yet.");

    const withPhotoAdminHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_WITH_PHOTOS,
        viewerRole: "UNIT_ADMIN",
        onClose: () => {},
      })
    );
    expect(withPhotoAdminHtml).toContain('data-has-photos="true"');
    expect(withPhotoAdminHtml).toContain("dialogWithPhotos");
    expect(withPhotoAdminHtml).toContain('data-viewer-role="UNIT_ADMIN"');
  });

  it("4-5. enforces photo navigation hierarchy: cards open Profile View, Photo View only inside modal", () => {
    const cardHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: SAMPLE_WITH_PHOTOS,
        variant: "card",
        onNameClick: () => {},
        shareUnit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        actions: React.createElement("button", { type: "button" }, "Save"),
      })
    );
    expect(cardHtml).toContain('data-testid="card-photo-profile-trigger"');
    expect(cardHtml).not.toContain('data-testid="carousel-photo-trigger"');
    expect(cardHtml).toContain("Open profile view for Ananya Kapoor");
    expect(cardHtml).not.toContain("Open full-screen preview");

    const modalHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_WITH_PHOTOS,
        onClose: () => {},
      })
    );
    expect(modalHtml).toContain('data-testid="carousel-photo-trigger"');
    expect(modalHtml).toContain("Open full-screen preview of portrait1.jpg");

    const viewSrc = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/SeekerProfileView.tsx"),
      "utf-8"
    );
    expect(viewSrc).toContain("if (isModalMode) {\n                e.stopPropagation();\n                setFullscreenOpen(true);\n              } else if (onNameClick)");
    expect(viewSrc).toContain("onClick={onNameClick ? () => onNameClick(profile) : undefined}");
    expect(viewSrc).toContain('closeTestId: "fullscreen-photo-close"');
    expect(viewSrc).toContain('data-testid="fullscreen-prev-btn"');
    expect(viewSrc).toContain('data-testid="fullscreen-next-btn"');
  });

  it("6-8. places Search in the Filter row across all 6 tabs and AdminDashboard with a red Close button", () => {
    const searchCss = fs.readFileSync(
      path.join(process.cwd(), "components/ui/TabSearchBar.module.css"),
      "utf-8"
    );
    const closeBlock = searchCss.slice(searchCss.indexOf(".closeBtn {"));
    expect(closeBlock).toContain("background-color: var(--destructive);");
    expect(closeBlock).toContain("border: 1px solid var(--destructive);");
    expect(searchCss).toContain("max-width: 100%;");
    expect(searchCss).toContain("overflow: hidden;");

    for (const tab of ["open", "received", "sent", "contacted", "saved", "hidden"] as const) {
      const html = renderToStaticMarkup(
        React.createElement(MatchesClient, {
          unitSlug: "alpha",
          unitDisplayName: "Alpha Unit",
          apiBasePath: "/api/units/alpha",
          matchesBasePath: "/alpha/matches",
          myProfileHref: "/alpha/profile",
          addProfileHref: "/alpha/addprofile",
          actionCsrfToken: "tok",
          commentCsrfToken: "tok",
          initialData: {
            tab,
            primaryProfile: SAMPLE_WITH_PHOTOS,
            allOwnProfilesCount: 1,
            defaultFilter: { mode: "all" },
            appliedFilter: { mode: "all" },
            items: [],
            counts: { open: 1, received: 1, contacted: 1, sent: 1, saved: 1, hidden: 1 },
          },
        })
      );
      const rowIdx = html.indexOf('data-testid="matches-filter-search-row"');
      expect(rowIdx).toBeGreaterThan(-1);
      const rowSlice = html.slice(rowIdx);
      expect(rowSlice).toContain('data-testid="matches-filter-btn"');
      expect(rowSlice).toContain(`data-testid="tab-search-${tab}-open-btn"`);
      expect(html).not.toContain('data-testid="matches-search-row"');
    }

    const adminHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: alphaAdmin,
        unitSlug: "alpha",
        unitDisplayName: "Alpha Unit",
        initialStats: {
          totalProfiles: 1,
          pendingProfiles: 1,
          verifiedProfiles: 0,
          ignoredProfiles: 0,
          addedByAdmin: 0,
          addedBySeeker: 1,
        },
      })
    );
    const adminRowIdx = adminHtml.indexOf('data-testid="admin-filter-search-row"');
    expect(adminRowIdx).toBeGreaterThan(-1);
    expect(adminHtml.slice(adminRowIdx)).toContain('data-testid="admin-filter-btn"');
    expect(adminHtml.slice(adminRowIdx)).toContain('data-testid="admin-tab-search-open-btn"');

    // Verify expanded search hides Filter and other row controls
    const matchesSrc = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/MatchesClient.tsx"),
      "utf-8"
    );
    expect(matchesSrc).toContain("{!searchExpanded && (");
    expect(matchesSrc).toContain('{!searchExpanded && activeTab === "saved" && (');

    const adminSrc = fs.readFileSync(
      path.join(process.cwd(), "components/admin/AdminDashboard.tsx"),
      "utf-8"
    );
    expect(adminSrc).toContain("{!searchExpanded && (");
  });

  it("9-11. renders Share button rightmost in options rows and ShareProfileModal with correct safe metadata", () => {
    // Card options row: Share is rightmost after Save / Hide
    const cardHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: SAMPLE_WITH_PHOTOS,
        variant: "card",
        shareUnit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        actions: React.createElement(
          React.Fragment,
          null,
          React.createElement("button", { type: "button" }, "Save"),
          React.createElement("button", { type: "button" }, "Hide")
        ),
      })
    );
    const saveIdx = cardHtml.indexOf(">Save</button>");
    const hideIdx = cardHtml.indexOf(">Hide</button>");
    const shareIdx = cardHtml.indexOf('data-testid="profile-option-share-btn"');
    expect(saveIdx).toBeGreaterThan(-1);
    expect(hideIdx).toBeGreaterThan(saveIdx);
    expect(shareIdx).toBeGreaterThan(hideIdx);

    // Modal options row: Contact -> Actions -> Share (rightmost)
    const modalHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_WITH_PHOTOS,
        viewerRole: "SEEKER",
        showContactOption: true,
        shareUnit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        onClose: () => {},
        actions: React.createElement("button", { type: "button" }, "Save"),
      })
    );
    const mContact = modalHtml.indexOf('data-testid="profile-option-contact-btn"');
    const mSave = modalHtml.indexOf(">Save</button>");
    const mShare = modalHtml.indexOf('data-testid="profile-option-share-btn"');
    expect(mShare).toBeGreaterThan(mSave);
    expect(mSave).toBeGreaterThan(mContact);

    // MyProfilesClient includes Share button on cards
    const myProfilesHtml = renderToStaticMarkup(
      React.createElement(MyProfilesClient, {
        unitSlug: "alpha",
        unitDisplayName: "Alpha Unit",
        apiBasePath: "/api/units/alpha",
        addProfileHref: "/alpha/addprofile",
        editBioDataPrefix: "/alpha/editBioData",
        matchesHref: "/alpha/matches?tab=open",
        initialProfiles: [SAMPLE_WITH_PHOTOS],
        initialPrimaryProfileId: SAMPLE_WITH_PHOTOS.profileId,
        initialDefaultFilter: { mode: "all" },
        primaryCsrfToken: "tok",
      })
    );
    expect(myProfilesHtml).toContain('data-testid="profile-option-share-btn"');

    // URL & metadata helper
    expect(buildShareProfilePath("alpha", "ANANYAK1997Mar140642A")).toBe(
      "/alpha/profile/ANANYAK1997Mar140642A"
    );
    const absUrl = buildShareProfileUrl(
      "alpha",
      "ANANYAK1997Mar140642A",
      "https://vmv.yetvast.com/"
    );
    expect(absUrl).toBe("https://vmv.yetvast.com/alpha/profile/ANANYAK1997Mar140642A");
    expect(absUrl).not.toContain("token");
    expect(absUrl).not.toContain("yv_");

    const meta = buildProfileShareMetadata(SAMPLE_WITH_PHOTOS, {
      unitSlug: "alpha",
      unitDisplayName: "Alpha Unit",
    });
    expect(meta).toEqual({
      profileName: "Ananya Kapoor",
      birthYearMonth: "1997-Mar",
      unitName: "Alpha Unit",
      relativePath: "/alpha/profile/ANANYAK1997Mar140642A",
    });

    // ShareProfileModal displays title, metadata, URL, Copy Link, Close
    const shareModalHtml = renderToStaticMarkup(
      React.createElement(ShareProfileModal, {
        open: true,
        profile: SAMPLE_WITH_PHOTOS,
        unit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        onClose: () => {},
      })
    );
    expect(shareModalHtml).toContain("Share Profile");
    expect(shareModalHtml).toContain("Ananya Kapoor");
    expect(shareModalHtml).toContain("1997-Mar");
    expect(shareModalHtml).toContain("Alpha Unit");
    expect(shareModalHtml).toContain("/alpha/profile/ANANYAK1997Mar140642A");
    expect(shareModalHtml).toContain("Copy Link");
    expect(shareModalHtml).toContain("Close");

    // Private profile shows private notice inside ShareProfileModal
    const privShareHtml = renderToStaticMarkup(
      React.createElement(ShareProfileModal, {
        open: true,
        profile: {
          ...SAMPLE_WITH_PHOTOS,
          status: "PRIVATE",
          isPrivateProfile: true,
          visibility: "PRIVATE",
        },
        unit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        onClose: () => {},
      })
    );
    expect(privShareHtml).toContain('data-testid="share-profile-modal-private-notice"');
  });

  it("12-16. enforces strict server-side authorization & private metadata isolation on shared profile route", async () => {
    await registerSeeker(brideOwner, unitAlpha);
    await registerSeeker(groomViewer, unitAlpha);
    await registerSeeker(otherBrideViewer, unitAlpha);

    // Public (non-private) Bride profile
    const publicBride = await seekerService.createSeeker(
      brideOwner,
      {
        profileType: "BRIDE",
        firstName: "Ananya",
        surname: "Public",
        dateOfBirth: "1997-03-14",
        timeOfBirth: "06:42",
      },
      { unit: unitAlpha }
    );

    // Groom primary profile (opposite type -> authorized for publicBride)
    await seekerService.createSeeker(
      groomViewer,
      {
        profileType: "GROOM",
        firstName: "Rohan",
        surname: "Groom",
        dateOfBirth: "1994-05-10",
        timeOfBirth: "08:00",
      },
      { unit: unitAlpha }
    );

    // Other Bride profile (same type, no alliance -> NOT authorized for publicBride)
    await seekerService.createSeeker(
      otherBrideViewer,
      {
        profileType: "BRIDE",
        firstName: "Meera",
        surname: "SameType",
        dateOfBirth: "1998-01-12",
        timeOfBirth: "09:15",
      },
      { unit: unitAlpha }
    );

    // Strictly PRIVATE profile authored by brideOwner
    const privateProfile = await seekerService.createSeeker(
      brideOwner,
      {
        profileType: "BRIDE",
        firstName: "SecretName",
        surname: "PrivateOnly",
        dateOfBirth: "1996-11-20",
        timeOfBirth: "10:30",
        visibility: "PRIVATE",
      },
      { unit: unitAlpha }
    );

    const groomCtx = makeCtx(groomViewer, unitAlpha, "SEEKER", []);
    const brideOwnerCtx = makeCtx(brideOwner, unitAlpha, "SEEKER", []);
    const otherBrideCtx = makeCtx(otherBrideViewer, unitAlpha, "SEEKER", []);
    const alphaAdminCtx = makeCtx(alphaAdmin, unitAlpha, "UNIT_ADMIN", [unitAlpha.unitId]);
    const betaAdminCtx = makeCtx(betaAdmin, unitAlpha, "UNIT_ADMIN", [unitBeta.unitId]);
    const vmvAdminCtx = makeCtx(vmvAdmin, unitAlpha, "VMV_ADMIN", []);

    // 12. Authorized users can view non-private profile
    const groomPublicRes = await getSharedProfileForViewer(
      groomCtx,
      unitAlpha,
      publicBride.seekerUniqueId
    );
    expect(groomPublicRes.ok).toBe(true);
    if (groomPublicRes.ok) {
      expect(groomPublicRes.profile.fullName).toBe("Ananya Public");
      expect(groomPublicRes.profile.contactDetailsVisible).toBe(false);
    }

    const adminPublicRes = await getSharedProfileForViewer(
      alphaAdminCtx,
      unitAlpha,
      publicBride.seekerUniqueId
    );
    expect(adminPublicRes.ok).toBe(true);
    if (adminPublicRes.ok) {
      expect(adminPublicRes.viewerRole).toBe("UNIT_ADMIN");
    }

    // Same-type non-participant denied on non-private profile
    const sameTypeRes = await getSharedProfileForViewer(
      otherBrideCtx,
      unitAlpha,
      publicBride.seekerUniqueId
    );
    expect(sameTypeRes).toEqual({ ok: false, reason: "ACCESS_DENIED" });

    // Unassigned UnitAdmin (beta admin) denied in alpha
    const crossAdminRes = await getSharedProfileForViewer(
      betaAdminCtx,
      unitAlpha,
      publicBride.seekerUniqueId
    );
    expect(crossAdminRes).toEqual({ ok: false, reason: "ACCESS_DENIED" });

    // 13. Unauthenticated redirect preserves shared profile URL via unit enter route
    mockSessionHolder.user = null;
    await expect(
      renderSharedProfilePage({
        unitSlug: "alpha",
        profileId: publicBride.seekerUniqueId,
      })
    ).rejects.toThrow(
      `NEXT_REDIRECT:/api/auth/signin?returnTo=${encodeURIComponent(
        `/api/units/alpha/seeker/enter?next=${encodeURIComponent(
          `/alpha/profile/${publicBride.seekerUniqueId}`
        )}`
      )}`
    );

    // Open-redirect guard still blocks external URLs
    expect(sanitizeRelativeReturnTo("https://evil.example/steal")).toBeNull();
    expect(sanitizeRelativeReturnTo("//evil.example/steal")).toBeNull();
    expect(sanitizeRelativeReturnTo(`/alpha/profile/${publicBride.seekerUniqueId}`)).toBe(
      `/alpha/profile/${publicBride.seekerUniqueId}`
    );

    // 14-15. Private profile: strictly author ONLY (other Seekers, UnitAdmin, AND VMVAdmin denied!)
    const ownerPrivRes = await getSharedProfileForViewer(
      brideOwnerCtx,
      unitAlpha,
      privateProfile.seekerUniqueId
    );
    expect(ownerPrivRes.ok).toBe(true);
    if (ownerPrivRes.ok) {
      expect(ownerPrivRes.isPrivateProfile).toBe(true);
      expect(ownerPrivRes.profile.status).toBe("PRIVATE");
      expect(ownerPrivRes.profile.fullName).toBe("SecretName PrivateOnly");
    }

    expect(
      await getSharedProfileForViewer(groomCtx, unitAlpha, privateProfile.seekerUniqueId)
    ).toEqual({ ok: false, reason: "ACCESS_DENIED" });
    expect(
      await getSharedProfileForViewer(otherBrideCtx, unitAlpha, privateProfile.seekerUniqueId)
    ).toEqual({ ok: false, reason: "ACCESS_DENIED" });
    expect(
      await getSharedProfileForViewer(alphaAdminCtx, unitAlpha, privateProfile.seekerUniqueId)
    ).toEqual({ ok: false, reason: "ACCESS_DENIED" });
    expect(
      await getSharedProfileForViewer(vmvAdminCtx, unitAlpha, privateProfile.seekerUniqueId)
    ).toEqual({ ok: false, reason: "ACCESS_DENIED" });

    // Confirm sharing / reading private profile did NOT alter visibility or status
    const privCheck = await seekerService.getSeekerForEdit(
      privateProfile.seekerUniqueId,
      brideOwner,
      unitAlpha
    );
    expect(privCheck.visibility).toBe("PRIVATE");
    expect(privCheck.status).toBe("PRIVATE");

    // 16. Metadata: non-private exposes Name + DOB + Unit Name; private NEVER leaks unauthenticated or to UnitAdmin/others!
    const publicMeta = await getSharedProfileMetadata(
      null,
      unitAlpha,
      publicBride.seekerUniqueId
    );
    expect(publicMeta.title).toBe("Ananya Public");
    expect(publicMeta.description).toBe("1997-Mar · Alpha Unit");
    expect(publicMeta.allowOpenGraphProfile).toBe(true);

    const privMetaUnauth = await getSharedProfileMetadata(
      null,
      unitAlpha,
      privateProfile.seekerUniqueId
    );
    expect(privMetaUnauth.title).not.toContain("SecretName");
    expect(privMetaUnauth.description).not.toContain("1996");
    expect(privMetaUnauth.description).not.toContain("Alpha Unit");
    expect(privMetaUnauth.allowOpenGraphProfile).toBe(false);
    expect(privMetaUnauth.nocache).toBe(true);

    const privMetaAdmin = await getSharedProfileMetadata(
      alphaAdminCtx,
      unitAlpha,
      privateProfile.seekerUniqueId
    );
    expect(privMetaAdmin.title).not.toContain("SecretName");
    expect(privMetaAdmin.allowOpenGraphProfile).toBe(false);

    const privMetaOwner = await getSharedProfileMetadata(
      brideOwnerCtx,
      unitAlpha,
      privateProfile.seekerUniqueId
    );
    expect(privMetaOwner.title).toBe("SecretName PrivateOnly");
    expect(privMetaOwner.description).toBe("1996-Nov · Alpha Unit");

    // Also verify Next.js generateMetadata helper path directly
    mockSessionHolder.user = null;
    const nextPrivMeta = await buildSharedProfilePageMetadata({
      unitSlug: "alpha",
      profileId: privateProfile.seekerUniqueId,
    });
    expect(String(nextPrivMeta.title)).not.toContain("SecretName");
    expect(JSON.stringify(nextPrivMeta)).not.toContain("PrivateOnly");
    expect(JSON.stringify(nextPrivMeta)).not.toContain("1996-Nov");

    // Ensure resolveServerAuthContext also honors no-session cleanly
    expect((await resolveServerAuthContext({ unitSlug: "alpha" })).context).toBeNull();
  });

  it("17. hides Navbar and renders only ProfileViewModal on the shared profile route", () => {
    mockPathnameHolder.value = "/alpha/profile/ANANYAK1997Mar140642A";
    const navHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: groomViewer,
        platformRole: "SEEKER",
        activeUnits: [{ unitId: unitAlpha.unitId, slug: "alpha", displayName: "Alpha Unit" }],
      })
    );
    expect(navHtml).toBe("");

    mockPathnameHolder.value = "/vastalliance/profile/ANANYAK1997Mar140642A";
    const legacyNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, { user: groomViewer, platformRole: "SEEKER" })
    );
    expect(legacyNavHtml).toBe("");

    const sharedHtml = renderToStaticMarkup(
      React.createElement(SharedProfileClient, {
        initialProfile: SAMPLE_WITH_PHOTOS,
        initialAlliance: null,
        viewerRole: "SEEKER",
        isPrivateProfile: false,
        canEdit: false,
        editHref: null,
        actorProfileId: "ROHAN1994May100800A",
        apiBasePath: "/api/units/alpha",
        returnHref: "/alpha/matches?tab=open",
        shareUnit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
      })
    );
    expect(sharedHtml).toContain('data-testid="shared-profile-view-modal"');
    expect(sharedHtml).toContain('data-testid="profile-option-share-btn"');
    expect(sharedHtml).not.toContain('data-testid="matches-sticky-controls"');
    expect(sharedHtml).not.toContain("UnitAdmin Dashboard");
    expect(sharedHtml).not.toContain("Saved Profiles");
    expect(sharedHtml).not.toContain("Hidden Profiles");
  });

  it("18. preserves alliance visibility on hidden non-private profiles for shared view", async () => {
    await registerSeeker(brideOwner, unitAlpha);
    await registerSeeker(groomViewer, unitAlpha);

    const bride = await seekerService.createSeeker(
      brideOwner,
      {
        profileType: "BRIDE",
        firstName: "Kavya",
        surname: "HiddenTest",
        dateOfBirth: "1997-04-01",
        timeOfBirth: "07:00",
      },
      { unit: unitAlpha }
    );
    const groom = await seekerService.createSeeker(
      groomViewer,
      {
        profileType: "GROOM",
        firstName: "Arjun",
        surname: "Viewer",
        dateOfBirth: "1994-04-01",
        timeOfBirth: "07:00",
      },
      { unit: unitAlpha }
    );

    const groomCtx = makeCtx(groomViewer, unitAlpha, "SEEKER", []);
    await allianceService.performAction(groomCtx, unitAlpha, {
      action: "HIDE",
      actorProfileId: groom.seekerUniqueId,
      targetProfileId: bride.seekerUniqueId,
    });

    const res = await getSharedProfileForViewer(groomCtx, unitAlpha, bride.seekerUniqueId);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.alliance?.myHidden).toBe(true);
    }
  });
});
