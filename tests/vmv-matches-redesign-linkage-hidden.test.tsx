import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
import { seekerService } from "@/services/seeker.service";
import { GET as matchesGet } from "@/app/api/units/[unitSlug]/matches/route";
import { POST as allianceActionPost } from "@/app/api/units/[unitSlug]/alliances/action/route";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { NotificationToast } from "@/components/ui/NotificationToast";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { buildProfilePhotoFileName } from "@/lib/seeker/file-validation";
import fs from "fs";
import path from "path";
import {
  getMaxSelectableBirthYearMonth,
  validateBirthYearMonthFilter,
} from "@/lib/seeker/match-filters";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const APP_ORIGIN = "http://localhost:3000";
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
  usePathname: () => "/alpha/matches",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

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

const adminUser: VastSessionUser = {
  yvUserId: "yv_admin_alpha",
  displayName: "Alpha Admin",
  email: "admin@alpha.test",
  emailVerified: true,
  role: "UNIT_ADMIN",
  provider: "google",
  authenticatedAt: "2026-12-24T00:00:00.000Z",
};

const groomSeeker: VastSessionUser = {
  yvUserId: "yv_groom_1",
  displayName: "Groom Owner",
  email: "groom@alpha.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-24T00:00:00.000Z",
};

const linkedBrideOwner: VastSessionUser = {
  yvUserId: "yv_bride_linked",
  displayName: "Linked Bride Owner",
  email: "linkedbride@alpha.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-24T00:00:00.000Z",
};

const secondGroomViewer: VastSessionUser = {
  yvUserId: "yv_groom_2",
  displayName: "Other Groom",
  email: "groom2@alpha.test",
  emailVerified: true,
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-24T00:00:00.000Z",
};

describe("Matches redesign: dynamic birth filter, account linkage, hidden profiles, and ProfileViewModal", () => {
  let vmvSeekerStore: InMemoryVmvSeekerStore;

  async function bindSeeker(user: VastSessionUser) {
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: unitAlpha.unitId,
      unitSlug: unitAlpha.slug,
      email: user.email,
      emailNormalized: user.email!.toLowerCase(),
      emailVerified: true,
      displayName: user.displayName,
      now: new Date("2026-12-24T00:00:00.000Z"),
    });
    if (!res.ok) throw new Error(res.message);
    mockSessionHolder.user = user;
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signSeekerContextToken({
      seeker: res.seeker,
      sessionUser: user,
    }).token;
    return res.seeker;
  }

  async function postAction(user: VastSessionUser, body: Record<string, unknown>) {
    await bindSeeker(user);
    const csrf = issueCsrfToken(user, "seeker-alliance-action");
    return allianceActionPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": csrf,
        },
        body: JSON.stringify({ ...body, csrfToken: csrf }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
    process.env.SESSION_SECRET = "test-session-secret-for-matches-redesign-2026-secure";

    const cp = new InMemoryVmvControlPlaneStore();
    await cp.createUnitAtomic(unitAlpha);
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

  it("enforces strict account linkage (email alone != linked), allows Save/Hide/Unhide/Contact on unlinked profiles, blocks interests, and isolates hidden profiles per user", async () => {
    // 1. Groom seeker (born 1991-01 -> default filter is STRICTLY AFTER 1991-Jan!)
    await bindSeeker(groomSeeker);
    const groomProfile = await seekerService.createSeeker(
      groomSeeker,
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Menon",
        dateOfBirth: "1991-01-15",
        timeOfBirth: "07:45",
      },
      { unit: unitAlpha }
    );

    // Second viewer to verify hidden isolation
    await bindSeeker(secondGroomViewer);
    await seekerService.createSeeker(
      secondGroomViewer,
      {
        profileType: "GROOM",
        firstName: "Kiran",
        surname: "Patel",
        dateOfBirth: "1991-01-10",
        timeOfBirth: "08:00",
      },
      { unit: unitAlpha }
    );

    // 2. Linked Bride (has verified ownerUserId + active vmv_seekers registration)
    await bindSeeker(linkedBrideOwner);
    const linkedBride = await seekerService.createSeeker(
      linkedBrideOwner,
      {
        profileType: "BRIDE",
        firstName: "Meera",
        surname: "Linked",
        dateOfBirth: "1995-06-10",
        timeOfBirth: "09:15",
      },
      { unit: unitAlpha }
    );

    // 3. Unlinked Bride WITH email only + contact phone (ownerUserId: null -> MUST NOT be linked!)
    const unlinkedWithContact = await seekerService.createSeeker(
      adminUser,
      {
        profileType: "BRIDE",
        firstName: "Kavya",
        surname: "WithContact",
        dateOfBirth: "1997-03-14",
        timeOfBirth: "06:42",
        seekerEmail: "email-only-not-linked@example.com",
      },
      { unit: unitAlpha }
    );
    await seekerService.updateSeekerBiodata(
      unlinkedWithContact.seekerUniqueId,
      adminUser,
      {
        ...unlinkedWithContact.biodata,
        contactDetails: [
          { id: "c1", label: "Phone", value: "+91 9876543210", sortOrder: 1 },
          { id: "c2", label: "Email", value: "family.contact@example.com", sortOrder: 2 },
        ],
      },
      unitAlpha
    );

    // 4. Unlinked Bride WITHOUT contact info
    const unlinkedNoContact = await seekerService.createSeeker(
      adminUser,
      {
        profileType: "BRIDE",
        firstName: "Riya",
        surname: "NoContact",
        dateOfBirth: "1999-08-20",
        timeOfBirth: "14:00",
        seekerEmail: "nocontact@example.invalid",
      },
      { unit: unitAlpha }
    );

    // 5. GET Open Profiles for groomSeeker
    await bindSeeker(groomSeeker);
    const openRes = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=default`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(openRes.status).toBe(200);
    const openData = await openRes.json();
    expect(openData.defaultFilter).toEqual({ mode: "all" });
    expect(openData.appliedFilter).toEqual({ mode: "all" });
    expect(openData.items).toHaveLength(3);

    const byId = new Map<string, typeof openData.items[0]>(
      openData.items.map((item: typeof openData.items[0]) => [item.profile.profileId, item])
    );

    // Verify linkage detection & zero premature contact leak
    expect(byId.get(linkedBride.seekerUniqueId).profile.hasLinkedAccount).toBe(true);
    expect(byId.get(unlinkedWithContact.seekerUniqueId).profile.hasLinkedAccount).toBe(false);
    expect(byId.get(unlinkedWithContact.seekerUniqueId).profile.hasAvailableContactInfo).toBe(true);
    expect(byId.get(unlinkedWithContact.seekerUniqueId).profile.contactDetailsVisible).toBe(false);
    expect(byId.get(unlinkedWithContact.seekerUniqueId).profile.contactDetails).toEqual([]);
    expect(byId.get(unlinkedNoContact.seekerUniqueId).profile.hasLinkedAccount).toBe(false);
    expect(byId.get(unlinkedNoContact.seekerUniqueId).profile.hasAvailableContactInfo).toBe(false);

    // Render Open Profiles HTML: linked shows Send Interest; unlinked w/ contact shows Contact; unlinked w/o contact shows No contact info available
    const openHtml = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        unitDisplayName: "Alpha Unit",
        apiBasePath: "/api/units/alpha",
        matchesBasePath: "/alpha/matches",
        myProfileHref: "/alpha/profile",
        addProfileHref: "/alpha/addprofile",
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
        initialData: openData,
      })
    );
    expect(openHtml).toContain("Send Interest");
    expect(openHtml).toContain("Contact");
    // Requirement 2: "No contact info available" must NEVER appear inside profile cards
    expect(openHtml).not.toContain("No contact info available");
    expect(openHtml).not.toContain('data-testid="no-contact-info-note"');
    expect(openHtml).toContain('data-testid="profile-name-trigger"');
    // Requirement 9: Quick filter button for Groom primary profile
    expect(openHtml).toContain("Born After My DOB");
    // Requirement 1: Exact identity order (Name -> DOB -> Type -> Status -> Linkage)
    const namePos = openHtml.indexOf("Kavya WithContact</span>");
    const dobPos = openHtml.indexOf("1997-Mar</span>");
    const typePos = openHtml.indexOf("Bride</span>");
    const statusPos = openHtml.indexOf("Not Verified</span>");
    const linkPos = openHtml.indexOf("Unlinked</span>");
    expect(namePos).toBeGreaterThan(-1);
    expect(dobPos).toBeGreaterThan(namePos);
    expect(typePos).toBeGreaterThan(dobPos);
    expect(statusPos).toBeGreaterThan(typePos);
    expect(linkPos).toBeGreaterThan(statusPos);

    // 6. Server MUST reject SEND_INTEREST on unlinked target (even with ownerEmail set!)
    const badInterest = await postAction(groomSeeker, {
      action: "SEND_INTEREST",
      actorProfileId: groomProfile.seekerUniqueId,
      targetProfileId: unlinkedWithContact.seekerUniqueId,
    });
    expect(badInterest.status).toBe(409);
    const badInterestBody = await badInterest.json();
    expect(badInterestBody.code).toBe("TARGET_ACCOUNT_UNLINKED");

    // 7. Server MUST reject CONTACT on unlinked target WITHOUT contact info
    const badContact = await postAction(groomSeeker, {
      action: "CONTACT",
      actorProfileId: groomProfile.seekerUniqueId,
      targetProfileId: unlinkedNoContact.seekerUniqueId,
    });
    expect(badContact.status).toBe(409);
    expect((await badContact.json()).code).toBe("NO_CONTACT_INFO_AVAILABLE");

    // 8. Unlinked target WITH contact info: SAVE & CONTACT succeed with ZERO fake receiverId / interest
    const saveUnlinked = await postAction(groomSeeker, {
      action: "SAVE",
      actorProfileId: groomProfile.seekerUniqueId,
      targetProfileId: unlinkedWithContact.seekerUniqueId,
    });
    expect(saveUnlinked.status).toBe(200);
    const saveUnlinkedBody = await saveUnlinked.json();
    expect(saveUnlinkedBody.alliance.recordKind).toBe("UNLINKED_TARGET_STATE");
    expect(saveUnlinkedBody.alliance.interestState).toBe("NONE");

    const contactUnlinked = await postAction(groomSeeker, {
      action: "CONTACT",
      actorProfileId: groomProfile.seekerUniqueId,
      targetProfileId: unlinkedWithContact.seekerUniqueId,
    });
    expect(contactUnlinked.status).toBe(200);
    const contactBody = await contactUnlinked.json();
    expect(contactBody.alliance.contacted).toBe(true);
    expect(contactBody.targetProfile.contactDetailsVisible).toBe(true);
    expect(contactBody.targetProfile.contactDetails).toHaveLength(2);

    // Ensure stored record has NO fabricated receiverId
    const storedAl = await getUnitDataPlane(unitAlpha).alliances.getAllianceById(
      contactBody.alliance.allianceId
    );
    expect(storedAl?.receiverId).toBe("");
    expect(storedAl?.participantUserIds).toEqual([groomSeeker.yvUserId]);

    // 9. HIDE removes profile from Open Profiles and surfaces it in Hidden Profiles (even under restrictive birth filter!)
    const hideRes = await postAction(groomSeeker, {
      action: "HIDE",
      actorProfileId: groomProfile.seekerUniqueId,
      targetProfileId: unlinkedNoContact.seekerUniqueId,
    });
    expect(hideRes.status).toBe(200);

    const openAfterHideRes = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=default`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const openAfterHide = await openAfterHideRes.json();
    expect(
      openAfterHide.items.some(
        (i: { profile: { profileId: string } }) =>
          i.profile.profileId === unlinkedNoContact.seekerUniqueId
      )
    ).toBe(false);
    expect(openAfterHide.counts.hidden).toBe(1);

    // Hidden tab returns the hidden profile even with a cutoff filter that excludes 1999!
    const hiddenRes = await matchesGet(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/matches?tab=hidden&filterMode=cutoff&cutoffDir=before&cutoff=1992-01`
      ),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const hiddenData = await hiddenRes.json();
    expect(hiddenData.items).toHaveLength(1);
    expect(hiddenData.items[0].profile.profileId).toBe(unlinkedNoContact.seekerUniqueId);

    // Other Seeker MUST NOT see groomSeeker's hidden relationship!
    await bindSeeker(secondGroomViewer);
    const otherOpenRes = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=default`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const otherOpen = await otherOpenRes.json();
    expect(otherOpen.counts.hidden).toBe(0);
    expect(
      otherOpen.items.some(
        (i: { profile: { profileId: string } }) =>
          i.profile.profileId === unlinkedNoContact.seekerUniqueId
      )
    ).toBe(true);

    // 10. UNHIDE restores profile to Open Profiles
    const unhideRes = await postAction(groomSeeker, {
      action: "UNHIDE",
      actorProfileId: groomProfile.seekerUniqueId,
      targetProfileId: unlinkedNoContact.seekerUniqueId,
    });
    expect(unhideRes.status).toBe(200);

    const openRestoredRes = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=default`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const openRestored = await openRestoredRes.json();
    expect(openRestored.counts.hidden).toBe(0);
    expect(
      openRestored.items.some(
        (i: { profile: { profileId: string } }) =>
          i.profile.profileId === unlinkedNoContact.seekerUniqueId
      )
    ).toBe(true);

    // 11. Shared ProfileViewModal: actual profile name (no "Profile View"), exact order, carousel,
    //     Options order (Contact [no count] ... Notes pinned extreme right), All Details, no "Collapsed" label
    const multiPhotoProfile = {
      ...contactBody.targetProfile,
      photos: [
        {
          fileId: "ph1",
          originalFileName: "photo1.jpg",
          mimeType: "image/jpeg",
          previewUrl: "/api/units/alpha/matches/photos/p1/ph1",
        },
        {
          fileId: "ph2",
          originalFileName: "photo2.png",
          mimeType: "image/png",
          previewUrl: "/api/units/alpha/matches/photos/p1/ph2",
        },
      ],
    };
    const modalHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: multiPhotoProfile,
        onClose: () => {},
        defaultContactOpen: true,
        actions: React.createElement("button", { type: "button" }, "Save"),
      })
    );
    expect(modalHtml).toContain('data-testid="profile-view-modal"');
    expect(modalHtml).not.toContain(">Profile View<");
    expect(modalHtml).not.toContain(">Collapsed<");
    expect(modalHtml).toContain('data-testid="profile-view-row-identity"');
    expect(modalHtml).toContain('data-testid="profile-view-modal-close"');
    expect(modalHtml).toContain('data-testid="photo-carousel"');
    expect(modalHtml).toContain('data-testid="carousel-prev-btn"');
    expect(modalHtml).toContain('data-testid="carousel-next-btn"');
    expect(modalHtml).toContain("1 / 2");
    expect(modalHtml).toContain('data-testid="profile-view-row-options"');
    expect(modalHtml).toContain(">Contact</span>");
    expect(modalHtml).not.toContain("Contact Details (");
    // Mandatory permanent Contact Details heading & dropdown removed
    expect(modalHtml).not.toContain('data-testid="profile-contact-details-toggle"');
    // Separate Notes button removed from options row
    expect(modalHtml).not.toContain('data-testid="profile-option-notes-btn"');
    expect(modalHtml).toContain(">All Details</span>");
    expect(modalHtml).not.toContain(">More Details</span>");
    const optContactIdx = modalHtml.indexOf('data-testid="profile-option-contact-btn"');
    const optSaveIdx = modalHtml.indexOf(">Save</button>");
    expect(optContactIdx).toBeGreaterThan(-1);
    expect(optSaveIdx).toBeGreaterThan(optContactIdx);
    // Contact details revealed directly (no extra heading) because defaultContactOpen=true
    expect(modalHtml).toContain('data-testid="profile-contact-details-panel"');
    expect(modalHtml).not.toContain(">Contact Details</span>");
    expect(modalHtml).toContain('data-testid="profile-view-row-details"');
    // Notes section only rendered when modal actually contains Private Notes content
    expect(modalHtml).not.toContain('data-testid="profile-view-row-notes"');
    expect(modalHtml).toContain('data-testid="profile-unlinked-badge"');
    expect(modalHtml).toContain('href="tel:+919876543210"');
    expect(modalHtml).toContain('href="https://wa.me/919876543210"');
    expect(modalHtml).toContain('href="mailto:family.contact%40example.com"');

    // Global NotificationToast: top-center, close button, progress bar without countdown numbers
    const toastHtml = renderToStaticMarkup(
      React.createElement(NotificationToast, {
        notification: { id: 1, type: "success", message: "Profile saved." },
        onClose: () => {},
      })
    );
    expect(toastHtml).toContain('data-testid="global-notification-toast"');
    expect(toastHtml).toContain('data-testid="global-notification-close"');
    expect(toastHtml).toContain('data-testid="global-notification-progress"');
    expect(toastHtml).toContain("Profile saved.");
    expect(toastHtml).not.toContain("20s");

    // ThemeToggle defaults to Light (Sun icon) and tokens.css never uses prefers-color-scheme
    const themeHtml = renderToStaticMarkup(React.createElement(ThemeToggle));
    expect(themeHtml).toContain('data-testid="theme-toggle-btn"');
    expect(themeHtml).toContain('data-theme-state="light"');
    expect(themeHtml).toContain("lucide-sun");
    const tokensCss = fs.readFileSync(
      path.join(process.cwd(), "lib", "tokens", "tokens.css"),
      "utf-8"
    );
    expect(tokensCss).not.toContain("@media (prefers-color-scheme");
    expect(tokensCss).toContain(':root[data-theme="dark"]');

    // Required minimum heights & non-overlapping vertical flex scroll architecture verified in CSS modules
    const profileCss = fs.readFileSync(
      path.join(process.cwd(), "components", "seeker", "SeekerProfileView.module.css"),
      "utf-8"
    );
    const modalCss = fs.readFileSync(
      path.join(process.cwd(), "components", "seeker", "ProfileViewModal.module.css"),
      "utf-8"
    );
    expect(modalCss).toContain("min-height: 60dvh;");
    expect(modalCss).toContain("min-height: 85dvh;");
    expect(modalCss).toContain("5dvh");
    expect(modalCss).toContain("10dvh");
    expect(profileCss).toContain("min-height: 85dvh;");
    expect(profileCss).toContain("min-height: 650px;");
    expect(profileCss).toContain("min-height: 500px;");
    expect(profileCss).toContain("min-height: 75px;");
    expect(profileCss).toContain("min-height: 70px;");
    expect(profileCss).toContain("min-height: 200px;");
    expect(profileCss).toContain("min-height: 50px;");
    expect(profileCss).toContain("min-height: 60px;");
    expect(profileCss).toContain("minmax(0, 30%) minmax(0, 70%)");
    expect(profileCss).toContain(".modalScrollBody > * {\n  flex: 0 0 auto;\n}");

    // Sticky Matches tabs + filter controls bar verified
    const matchesCss = fs.readFileSync(
      path.join(process.cwd(), "components", "seeker", "MatchesClient.module.css"),
      "utf-8"
    );
    expect(matchesCss).toContain(".stickyControlsBar");
    expect(matchesCss).toContain("position: sticky;");

    // Saved private profile renders Edit button (no separate Delete or Edit Bio-Data on options row)
    const savedPrivateHtml = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        unitDisplayName: "Alpha Unit",
        apiBasePath: "/api/units/alpha",
        matchesBasePath: "/alpha/matches",
        myProfileHref: "/alpha/profile",
        addProfileHref: "/alpha/addprofile",
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
        initialData: {
          tab: "saved",
          primaryProfile: null,
          allOwnProfilesCount: 0,
          defaultFilter: null,
          appliedFilter: { mode: "all" },
          items: [
            {
              profile: {
                ...multiPhotoProfile,
                profileId: "priv_saved_ui",
                fullName: "Meera Saved",
                status: "PRIVATE",
                isPrivateProfile: true,
                visibility: "PRIVATE",
              },
              alliance: null,
              isPrivateProfile: true,
            },
          ],
          counts: { open: 0, received: 0, contacted: 0, sent: 0, saved: 1, hidden: 0 },
        },
      })
    );
    expect(savedPrivateHtml).toContain('data-testid="saved-edit-btn"');
    expect(savedPrivateHtml).toContain('data-testid="private-hide-btn"');
    expect(savedPrivateHtml).toContain('data-testid="matches-sticky-controls"');
    expect(savedPrivateHtml).not.toContain("Edit Bio-Data");
    expect(savedPrivateHtml).not.toContain(">Delete</button>");

    // Photo loading indicator appears instead of empty state when photosLoading=true
    const loadingPhotosHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: { ...multiPhotoProfile, photos: [] },
        variant: "modal",
        photosLoading: true,
      })
    );
    expect(loadingPhotosHtml).toContain('data-testid="photos-loading-indicator"');
    expect(loadingPhotosHtml).toContain("Loading photos...");
    expect(loadingPhotosHtml).not.toContain("No photos added yet.");

    // Photo loading overlay also renders alongside carousel <img> before load completes
    const carouselLoadingHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: multiPhotoProfile,
        variant: "modal",
      })
    );
    expect(carouselLoadingHtml).toContain('data-testid="photos-loading-indicator"');
    expect(carouselLoadingHtml).toContain("Loading photos...");
    expect(carouselLoadingHtml).toContain('src="/api/units/alpha/matches/photos/p1/ph1"');

    // ContactActionLinks standalone check for email
    const emailLinks = renderToStaticMarkup(
      React.createElement(ContactActionLinks, { value: "family@example.com", label: "Email" })
    );
    expect(emailLinks).toContain('href="mailto:family%40example.com"');

    // Photo naming helper: `<profileId>_photo<index>.<extension>`
    expect(
      buildProfilePhotoFileName({
        profileId: "ANANYAK1997Mar140642A",
        photoIndex: 1,
        originalFileName: "portrait.JPG",
        mimeType: "image/jpeg",
      })
    ).toBe("ANANYAK1997Mar140642A_photo1.jpg");
    expect(
      buildProfilePhotoFileName({
        profileId: "ANANYAK1997Mar140642A",
        photoIndex: 2,
        originalFileName: "second.png",
        mimeType: "image/png",
      })
    ).toBe("ANANYAK1997Mar140642A_photo2.png");
    expect(
      buildProfilePhotoFileName({
        profileId: "ANANYAK1997Mar140642A",
        photoIndex: 3,
        originalFileName: "third.webp",
        mimeType: "image/webp",
      })
    ).toBe("ANANYAK1997Mar140642A_photo3.webp");

    // Dynamic 18-year max birth month calculation & server-side enforcement
    const dec2026 = new Date(Date.UTC(2026, 11, 24));
    expect(getMaxSelectableBirthYearMonth(dec2026)).toBe("2008-12");
    expect(
      validateBirthYearMonthFilter(
        { mode: "range", startYearMonth: "1995-01", endYearMonth: "2009-01" },
        { mode: "all" },
        dec2026
      ).valid
    ).toBe(false);
    expect(
      validateBirthYearMonthFilter(
        { mode: "range", startYearMonth: "1995-01", endYearMonth: "2008-12" },
        { mode: "all" },
        dec2026
      ).valid
    ).toBe(true);

    // Reusable ConfirmModal renders Hide Profile? copy & Cancel / Hide Profile actions
    const hideConfirmHtml = renderToStaticMarkup(
      React.createElement(ConfirmModal, {
        open: true,
        title: "Hide Profile?",
        message:
          "This profile will be removed from your Open Profiles and moved to Hidden Profiles. You can restore it later.",
        confirmLabel: "Hide Profile",
        variant: "danger",
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    expect(hideConfirmHtml).toContain("Hide Profile?");
    expect(hideConfirmHtml).toContain(
      "This profile will be removed from your Open Profiles and moved to Hidden Profiles. You can restore it later."
    );
    expect(hideConfirmHtml).toContain("Cancel");
    expect(hideConfirmHtml).toContain("Hide Profile");
    expect(hideConfirmHtml).toContain('role="alertdialog"');
  });
});
