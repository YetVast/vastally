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
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildProfileShareText,
  buildShareProfilePath,
  buildShareProfileUrl,
  invokeNativeProfileShare,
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

const secondGroomViewer: VastSessionUser = {
  yvUserId: "yv_groom_second",
  displayName: "Second Groom",
  email: "groom2@alpha.test",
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
      issuedAt: "2026-12-25T00:00:00.000Z",
      expiresAt: "2027-01-01T00:00:00.000Z",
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

describe("VMV Profile Modal Sizing, Photo Navigation, Search/Filter UI, Sharing & Private Notes", () => {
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

  it("uses fixed 85dvh modal dimensions with/without photos, ~10% empty photo area, and auto-expands All Details when no photos", () => {
    const modalCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/ProfileViewModal.module.css"),
      "utf-8"
    );
    const profileCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/SeekerProfileView.module.css"),
      "utf-8"
    );

    // Single fixed 85dvh height regardless of photo availability
    expect(modalCss).toContain("min-height: 85dvh;");
    expect(modalCss).toContain("height: 85dvh;");
    expect(modalCss).not.toContain("min-height: 60dvh;");
    expect(modalCss).toContain("max(5dvh, env(safe-area-inset-top))");
    expect(modalCss).toContain("max(10dvh, env(safe-area-inset-bottom))");

    // Empty photo area ~10% of 85dvh popup (8.5dvh) centered
    expect(profileCss).toContain("height: 8.5dvh;");
    expect(profileCss).toContain(".photosRowModalWithPhotos {\n  min-height: 500px;\n  height: 500px;\n}");
    expect(profileCss).not.toContain("min-height: 220px;");
    expect(profileCss).toContain("object-fit: contain;");
    expect(profileCss).toContain("min-height: 85dvh;");

    // No photos: All Details automatically expanded in order Candidate -> Employment -> Family -> Education
    const noPhotoHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_NO_PHOTOS,
        viewerRole: "SEEKER",
        onClose: () => {},
      })
    );
    expect(noPhotoHtml).toContain('data-has-photos="false"');
    expect(noPhotoHtml).toContain("No photos added yet.");
    expect(noPhotoHtml).toContain('aria-expanded="true" data-testid="profile-more-details-toggle"');
    expect(noPhotoHtml).toContain('data-testid="profile-view-details-panel"');
    const cIdx = noPhotoHtml.indexOf("Candidate Details");
    const eIdx = noPhotoHtml.indexOf("Employment Details");
    const fIdx = noPhotoHtml.indexOf("Family Details");
    const edIdx = noPhotoHtml.indexOf("Education Details");
    expect(cIdx).toBeGreaterThan(-1);
    expect(eIdx).toBeGreaterThan(cIdx);
    expect(fIdx).toBeGreaterThan(eIdx);
    expect(edIdx).toBeGreaterThan(fIdx);

    // With photos: preserves existing default collapsed All Details behavior
    const withPhotoAdminHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_WITH_PHOTOS,
        viewerRole: "UNIT_ADMIN",
        onClose: () => {},
      })
    );
    expect(withPhotoAdminHtml).toContain('data-has-photos="true"');
    expect(withPhotoAdminHtml).toContain('aria-expanded="false" data-testid="profile-more-details-toggle"');
    expect(withPhotoAdminHtml).not.toContain('data-testid="profile-view-details-panel"');
  });

  it("enforces photo navigation hierarchy: cards open Profile View, Photo View only inside modal", () => {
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

  it("centers Search button across all 6 tabs and AdminDashboard, removes external Show All, and renames Reset -> Show All inside popup", () => {
    const searchCss = fs.readFileSync(
      path.join(process.cwd(), "components/ui/TabSearchBar.module.css"),
      "utf-8"
    );
    const matchesCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/MatchesClient.module.css"),
      "utf-8"
    );
    const adminCss = fs.readFileSync(
      path.join(process.cwd(), "components/admin/AdminDashboard.module.css"),
      "utf-8"
    );

    const closeBlock = searchCss.slice(searchCss.indexOf(".closeBtn {"));
    expect(closeBlock).toContain("background-color: var(--destructive);");
    expect(closeBlock).toContain("border: 1px solid var(--destructive);");
    // Responsive single-row flex toolbars (never force Search onto a separate row with order: -1)
    expect(matchesCss).toContain("display: flex;");
    expect(matchesCss).toContain(".searchCenterSlot");
    expect(matchesCss).not.toContain("order: -1;");
    expect(adminCss).toContain("background-color: transparent;");
    expect(adminCss).toContain("border: none;");
    expect(adminCss).not.toContain("order: -1;");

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
      // Show All MUST NOT appear externally in the filter row when no filter is active!
      expect(rowSlice).not.toContain(">Show All<");
      expect(html).not.toContain('data-testid="active-filter-summary"');
      if (tab === "open") {
        expect(rowSlice).toContain('data-testid="dob-quick-filter-btn"');
      }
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

    const matchesSrc = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/MatchesClient.tsx"),
      "utf-8"
    );
    expect(matchesSrc).toContain('data-testid="filter-show-all-btn"\n                    >\n                      Show All\n                    </button>');
    expect(matchesSrc).toContain("setFilterDropdownOpen(false);");
    expect(matchesSrc).toContain("{!searchExpanded && (");

    const adminSrc = fs.readFileSync(
      path.join(process.cwd(), "components/admin/AdminDashboard.tsx"),
      "utf-8"
    );
    expect(adminSrc).toContain('data-testid="admin-filter-show-all-btn"\n                  >\n                    Show All\n                  </button>');
  });

  it("generates Vivaha Maha Vedika WhatsApp share message, invokes Web Share API cleanly, and places Share rightmost", async () => {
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
    expect(cardHtml.indexOf('data-testid="profile-option-share-btn"')).toBeGreaterThan(
      cardHtml.indexOf(">Hide</button>")
    );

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

    const absUrl = buildShareProfileUrl("alpha", "ANANYAK1997Mar140642A", "https://vmv.yetvast.com/");
    expect(absUrl).toBe("https://vmv.yetvast.com/alpha/profile/ANANYAK1997Mar140642A");
    expect(buildShareProfilePath("alpha", "ANANYAK1997Mar140642A")).toBe(
      "/alpha/profile/ANANYAK1997Mar140642A"
    );

    const meta = buildProfileShareMetadata(SAMPLE_WITH_PHOTOS, {
      unitSlug: "alpha",
      unitDisplayName: "Alpha Unit",
    });
    expect(meta).toEqual({
      profileName: "Ananya Kapoor",
      birthDateDisplay: "1997-Mar-14",
      unitName: "Alpha Unit",
      relativePath: "/alpha/profile/ANANYAK1997Mar140642A",
    });

    const shareText = buildProfileShareText(meta);
    const shareMessage = buildProfileShareMessage(meta, absUrl);
    expect(shareText).toBe("Ananya Kapoor (Alpha Unit)\n1997-Mar-14");
    expect(shareMessage).toBe(`Ananya Kapoor (Alpha Unit)\n1997-Mar-14\n${absUrl}`);
    expect(shareMessage).not.toContain("Bride");
    expect(shareMessage).not.toContain("Groom");
    expect(shareMessage).not.toContain("DOB:");
    expect(shareMessage).not.toContain("Unit:");
    expect(shareMessage).not.toContain("Shared via Vivaha Maha Vedika");
    expect(shareMessage).not.toContain("Yet Vast Auth");
    expect(shareText).not.toContain("Yet Vast Auth");

    // Verify native Web Share API invocation (never auto-opens WhatsApp)
    const shareMock = vi.fn(async () => {});
    const originalNav = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      value: { share: shareMock, canShare: () => true },
      configurable: true,
    });
    try {
      const outcome = await invokeNativeProfileShare(meta, absUrl);
      expect(outcome).toBe("shared");
      expect(shareMock).toHaveBeenCalledWith({
        title: "Ananya Kapoor (Alpha Unit)",
        text: shareText,
        url: absUrl,
      });
    } finally {
      Object.defineProperty(globalThis, "navigator", {
        value: originalNav,
        configurable: true,
      });
    }

    // ShareProfileModal displays compact two-line preview (no key-value card), checkbox unchecked by default, Share Message, URL, Copy Link, and Close
    const shareModalHtml = renderToStaticMarkup(
      React.createElement(ShareProfileModal, {
        open: true,
        profile: SAMPLE_WITH_PHOTOS,
        unit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        onClose: () => {},
      })
    );
    expect(shareModalHtml).toContain("Share Profile");
    expect(shareModalHtml).toContain("Ananya Kapoor (Alpha Unit)");
    expect(shareModalHtml).toContain("1997-Mar-14");
    expect(shareModalHtml).not.toContain("Profile Name");
    expect(shareModalHtml).not.toContain("Profile Type");
    expect(shareModalHtml).not.toContain("Date of Birth");
    expect(shareModalHtml).not.toContain("Unit Name");
    expect(shareModalHtml).not.toContain("Bride");
    expect(shareModalHtml).not.toContain("DOB:");
    expect(shareModalHtml).not.toContain("Unit:");
    expect(shareModalHtml).not.toContain("Shared via Vivaha Maha Vedika");
    expect(shareModalHtml).not.toContain("Yet Vast Auth");
    expect(shareModalHtml).toContain("Anyone Can Add Notes");
    expect(shareModalHtml).toContain("Add My Preferred Info");
    expect(shareModalHtml).not.toContain("Always Add These Items If Available");
    expect(shareModalHtml).not.toContain("checked=\"\"");
    expect(shareModalHtml).toContain("/alpha/profile/ANANYAK1997Mar140642A");
    expect(shareModalHtml).toContain("Copy Link");
    expect(shareModalHtml).toContain("Close");
  });

  it("enforces strict auth, private metadata isolation, and crawler-safe Vivaha Maha Vedika sign-in shell", async () => {
    await registerSeeker(brideOwner, unitAlpha);
    await registerSeeker(groomViewer, unitAlpha);
    await registerSeeker(otherBrideViewer, unitAlpha);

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

    expect((await getSharedProfileForViewer(groomCtx, unitAlpha, publicBride.seekerUniqueId)).ok).toBe(true);
    expect((await getSharedProfileForViewer(alphaAdminCtx, unitAlpha, publicBride.seekerUniqueId)).ok).toBe(true);
    expect(await getSharedProfileForViewer(otherBrideCtx, unitAlpha, publicBride.seekerUniqueId)).toEqual({
      ok: false,
      reason: "ACCESS_DENIED",
    });
    expect(await getSharedProfileForViewer(betaAdminCtx, unitAlpha, publicBride.seekerUniqueId)).toEqual({
      ok: false,
      reason: "ACCESS_DENIED",
    });

    // Unauthenticated shared route returns crawler-safe Vivaha Maha Vedika redirect shell
    // preserving OG tags and redirecting real browsers to unit login with returnTo preserved
    mockSessionHolder.user = null;
    const unauthNode = await renderSharedProfilePage({
      unitSlug: "alpha",
      profileId: publicBride.seekerUniqueId,
    });
    const unauthHtml = renderToStaticMarkup(unauthNode as React.ReactElement);
    expect(unauthHtml).toContain('data-testid="shared-profile-auth-redirect"');
    expect(unauthHtml).toContain("Vivaha Maha Vedika");
    expect(unauthHtml).not.toContain("Ananya Public"); // zero biodata/profile details in unauth HTML body
    expect(unauthHtml).toContain(
      encodeURIComponent(
        `/api/units/alpha/seeker/enter?next=${encodeURIComponent(
          `/alpha/profile/${publicBride.seekerUniqueId}`
        )}`
      )
    );
    expect(sanitizeRelativeReturnTo("https://evil.example/steal")).toBeNull();
    expect(sanitizeRelativeReturnTo("//evil.example/steal")).toBeNull();

    // Private profile strictly author-only (other Seekers, UnitAdmin, AND VMVAdmin denied!)
    expect((await getSharedProfileForViewer(brideOwnerCtx, unitAlpha, privateProfile.seekerUniqueId)).ok).toBe(true);
    expect(await getSharedProfileForViewer(groomCtx, unitAlpha, privateProfile.seekerUniqueId)).toEqual({
      ok: false,
      reason: "ACCESS_DENIED",
    });
    expect(await getSharedProfileForViewer(alphaAdminCtx, unitAlpha, privateProfile.seekerUniqueId)).toEqual({
      ok: false,
      reason: "ACCESS_DENIED",
    });
    expect(await getSharedProfileForViewer(vmvAdminCtx, unitAlpha, privateProfile.seekerUniqueId)).toEqual({
      ok: false,
      reason: "ACCESS_DENIED",
    });

    // Non-private metadata uses simplified exact two-line format (full DOB with day, no Bride/Groom, no labels, no marketing text!)
    const publicNextMeta = await buildSharedProfilePageMetadata({
      unitSlug: "alpha",
      profileId: publicBride.seekerUniqueId,
    });
    expect(publicNextMeta.title).toBe("Ananya Public (Alpha Unit)");
    expect(publicNextMeta.description).toBe("1997-Mar-14");
    expect(publicNextMeta.openGraph?.title).toBe("Ananya Public (Alpha Unit)");
    expect(publicNextMeta.openGraph?.description).toBe("1997-Mar-14");
    expect(publicNextMeta.openGraph?.siteName).toBeUndefined();
    expect(JSON.stringify(publicNextMeta)).not.toContain("Bride");
    expect(JSON.stringify(publicNextMeta)).not.toContain("DOB:");
    expect(JSON.stringify(publicNextMeta)).not.toContain("Unit:");
    expect(JSON.stringify(publicNextMeta)).not.toContain("Vivaha Maha Vedika");
    expect(JSON.stringify(publicNextMeta)).not.toContain("Yet Vast Auth");

    // Private metadata NEVER leaks personal details unauthenticated or to UnitAdmin
    const privMetaUnauth = await getSharedProfileMetadata(null, unitAlpha, privateProfile.seekerUniqueId);
    expect(privMetaUnauth.title).not.toContain("SecretName");
    expect(privMetaUnauth.description).not.toContain("1996");
    expect(privMetaUnauth.description).not.toContain("Alpha Unit");
    expect(privMetaUnauth.allowOpenGraphProfile).toBe(false);
    expect(privMetaUnauth.nocache).toBe(true);

    const privMetaAdmin = await getSharedProfileMetadata(alphaAdminCtx, unitAlpha, privateProfile.seekerUniqueId);
    expect(privMetaAdmin.title).not.toContain("SecretName");
    expect(privMetaAdmin.allowOpenGraphProfile).toBe(false);

    expect((await resolveServerAuthContext({ unitSlug: "alpha" })).context).toBeNull();
  });

  it("renders fixed Private Notes footer on shared profile views, auto-saves on note send without duplicates, and isolates notes between users", async () => {
    await registerSeeker(brideOwner, unitAlpha);
    await registerSeeker(groomViewer, unitAlpha);
    await registerSeeker(secondGroomViewer, unitAlpha);

    const publicBride = await seekerService.createSeeker(
      brideOwner,
      {
        profileType: "BRIDE",
        firstName: "Neha",
        surname: "SharedNotes",
        dateOfBirth: "1997-07-11",
        timeOfBirth: "07:00",
      },
      { unit: unitAlpha }
    );
    await seekerService.createSeeker(
      groomViewer,
      {
        profileType: "GROOM",
        firstName: "Vikram",
        surname: "One",
        dateOfBirth: "1993-02-01",
        timeOfBirth: "08:00",
      },
      { unit: unitAlpha }
    );
    await seekerService.createSeeker(
      secondGroomViewer,
      {
        profileType: "GROOM",
        firstName: "Suresh",
        surname: "Two",
        dateOfBirth: "1992-03-01",
        timeOfBirth: "09:00",
      },
      { unit: unitAlpha }
    );

    const brideOwnerCtx = makeCtx(brideOwner, unitAlpha, "SEEKER", []);
    const groom1Ctx = makeCtx(groomViewer, unitAlpha, "SEEKER", []);
    const groom2Ctx = makeCtx(secondGroomViewer, unitAlpha, "SEEKER", []);

    // SharedProfileClient ALWAYS renders fixed Private Notes footer even when initialAlliance === null
    mockPathnameHolder.value = `/alpha/profile/${publicBride.seekerUniqueId}`;
    expect(
      renderToStaticMarkup(
        React.createElement(Navbar, {
          user: groomViewer,
          platformRole: "SEEKER",
          activeUnits: [{ unitId: unitAlpha.unitId, slug: "alpha", displayName: "Alpha Unit" }],
        })
      )
    ).toBe("");

    const sharedHtml = renderToStaticMarkup(
      React.createElement(SharedProfileClient, {
        initialProfile: SAMPLE_WITH_PHOTOS,
        initialAlliance: null,
        viewerRole: "SEEKER",
        isPrivateProfile: false,
        canEdit: false,
        editHref: null,
        actorProfileId: "VIKRAM1993Feb010800A",
        apiBasePath: "/api/units/alpha",
        returnHref: "/alpha/matches?tab=open",
        shareUnit: { unitSlug: "alpha", unitDisplayName: "Alpha Unit" },
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
      })
    );
    expect(sharedHtml).toContain('data-testid="profile-modal-static-footer"');
    expect(sharedHtml).toContain('placeholder="Add a private note (only visible to you)..."');
    expect(sharedHtml).toContain('data-testid="private-note-send-btn"');
    expect(sharedHtml).toContain('data-testid="profile-option-share-btn"');

    // Sending first note auto-saves profile in groom1's Saved Profiles
    const note1 = await allianceService.addPrivateNoteForProfile(
      groom1Ctx,
      unitAlpha,
      publicBride.seekerUniqueId,
      "Groom 1 strictly private note"
    );
    expect(note1.autoSaved).toBe(true);
    expect(note1.alliance.mySaved).toBe(true);
    expect(note1.comments.map((c) => c.message)).toContain("Groom 1 strictly private note");

    // Sending second note does NOT duplicate saved profile record
    const note2 = await allianceService.addPrivateNoteForProfile(
      groom1Ctx,
      unitAlpha,
      publicBride.seekerUniqueId,
      "Second follow-up note"
    );
    expect(note2.autoSaved).toBe(false);
    expect(note2.alliance.allianceId).toBe(note1.alliance.allianceId);
    const savedListGroom1 = await allianceService.listMatches(groom1Ctx, unitAlpha, {
      tab: "saved",
      filter: { mode: "all" },
    });
    const matchesInSaved = savedListGroom1.items.filter(
      (i) => i.profile.profileId === publicBride.seekerUniqueId
    );
    expect(matchesInSaved).toHaveLength(1);

    // Second groom's view & notes are strictly isolated from Groom 1
    const groom2View = await getSharedProfileForViewer(groom2Ctx, unitAlpha, publicBride.seekerUniqueId);
    expect(groom2View.ok).toBe(true);
    if (groom2View.ok) {
      expect(groom2View.alliance).toBeNull();
    }
    const noteGroom2 = await allianceService.addPrivateNoteForProfile(
      groom2Ctx,
      unitAlpha,
      publicBride.seekerUniqueId,
      "Groom 2 independent private note"
    );
    expect(noteGroom2.autoSaved).toBe(true);
    expect(
      noteGroom2.comments
        .filter((c) => c.eventType === "PRIVATE_COMMENT")
        .map((c) => c.message)
    ).toEqual(["Groom 2 independent private note"]);
    expect(
      noteGroom2.comments.some((c) => c.eventType === "PROFILE_SAVED")
    ).toBe(true);

    // Profile owner NEVER gains access to Groom 1's or Groom 2's private notes!
    const ownerView = await getSharedProfileForViewer(brideOwnerCtx, unitAlpha, publicBride.seekerUniqueId);
    expect(ownerView.ok).toBe(true);
    if (ownerView.ok) {
      expect(ownerView.alliance?.myPrivateEntries ?? []).toEqual([]);
    }

    // Re-checking Groom 1 confirms Groom 1 only sees Groom 1's notes
    const groom1View = await getSharedProfileForViewer(groom1Ctx, unitAlpha, publicBride.seekerUniqueId);
    expect(groom1View.ok).toBe(true);
    if (groom1View.ok) {
      const texts = groom1View.alliance?.myPrivateEntries.map((e) => e.message) ?? [];
      expect(texts).toContain("Groom 1 strictly private note");
      expect(texts).toContain("Second follow-up note");
      expect(texts).not.toContain("Groom 2 independent private note");
    }
  });

  it("preserves alliance visibility on hidden non-private profiles for shared view", async () => {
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
