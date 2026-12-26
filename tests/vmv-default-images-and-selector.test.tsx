import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.stubGlobal("React", React);

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/alpha/matches",
  useSearchParams: () => new URLSearchParams(),
}));

import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { ProfileTypeSelector } from "@/components/seeker/ProfileTypeSelector";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import {
  DEFAULT_BRIDE_IMAGE_PATH,
  DEFAULT_GROOM_IMAGE_PATH,
  PROFILE_TYPE_SELECTION_LABELS,
  getDefaultProfileImageAlt,
  getDefaultProfileImagePath,
  resolveProfileImageSrc,
} from "@/lib/seeker/default-profile-images";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { VastSessionUser } from "@/types/user";

const SEEKER_USER: VastSessionUser = {
  yvUserId: "usr_seeker_default_img",
  email: "seeker@example.test",
  displayName: "Test Seeker",
  role: "SEEKER",
  provider: "google",
  authenticatedAt: "2026-12-26T00:00:00.000Z",
};

const BRIDE_NO_PHOTO: CandidateProfileCardDto = {
  profileId: "BRIDE_NOPHOTO_1",
  profileType: "BRIDE",
  candidateIdentity: "Bride",
  fullName: "Ananya Kapoor",
  dateOfBirth: "1997-03-14",
  birthYearMonthDisplay: "1997-Mar",
  birthYearMonthKey: "1997-03",
  status: "NOT_VERIFIED",
  visibility: "PUBLIC",
  photos: [],
  candidateDetails: [{ id: "c1", label: "Height", value: "5ft 5in" }],
  employment: [],
  familyDetails: [],
  education: [],
  contactDetails: [],
  contactDetailsVisible: false,
  createdAt: "2026-12-26T00:00:00.000Z",
  updatedAt: "2026-12-26T00:00:00.000Z",
};

const GROOM_NO_PHOTO: CandidateProfileCardDto = {
  ...BRIDE_NO_PHOTO,
  profileId: "GROOM_NOPHOTO_1",
  profileType: "GROOM",
  candidateIdentity: "Groom",
  fullName: "Aarav Mehta",
};

const BRIDE_WITH_PHOTO: CandidateProfileCardDto = {
  ...BRIDE_NO_PHOTO,
  profileId: "BRIDE_WITHPHOTO_1",
  photos: [
    {
      fileId: "ph_real_1",
      originalFileName: "ananya-real.jpg",
      mimeType: "image/jpeg",
      previewUrl: "/api/units/alpha/matches/photos/BRIDE_WITHPHOTO_1/ph_real_1",
    },
  ],
};

describe("VMV Global Canonical Bride & Groom Default Images and Square Selector", () => {
  it("stores valid canonical JPEG assets at the configured public paths and removes SelectionIllustration", () => {
    const brideAsset = path.join(process.cwd(), "public", DEFAULT_BRIDE_IMAGE_PATH);
    const groomAsset = path.join(process.cwd(), "public", DEFAULT_GROOM_IMAGE_PATH);

    expect(fs.existsSync(brideAsset)).toBe(true);
    expect(fs.existsSync(groomAsset)).toBe(true);

    const brideBytes = fs.readFileSync(brideAsset);
    const groomBytes = fs.readFileSync(groomAsset);
    expect(brideBytes.length).toBeGreaterThan(10_000);
    expect(groomBytes.length).toBeGreaterThan(10_000);
    // JPEG SOI marker: FF D8 FF
    expect([brideBytes[0], brideBytes[1], brideBytes[2]]).toEqual([0xff, 0xd8, 0xff]);
    expect([groomBytes[0], groomBytes[1], groomBytes[2]]).toEqual([0xff, 0xd8, 0xff]);

    expect(
      fs.existsSync(path.join(process.cwd(), "components/seeker/SelectionIllustration.tsx"))
    ).toBe(false);
  });

  it("resolves canonical paths, uploaded precedence, failure fallbacks, and alt text from one helper", () => {
    expect(getDefaultProfileImagePath("BRIDE")).toBe(DEFAULT_BRIDE_IMAGE_PATH);
    expect(getDefaultProfileImagePath("Bride")).toBe(DEFAULT_BRIDE_IMAGE_PATH);
    expect(getDefaultProfileImagePath("GROOM")).toBe(DEFAULT_GROOM_IMAGE_PATH);
    expect(getDefaultProfileImagePath("Groom")).toBe(DEFAULT_GROOM_IMAGE_PATH);
    expect(getDefaultProfileImagePath(null)).toBeNull();
    expect(getDefaultProfileImagePath("OTHER")).toBeNull();

    // Uploaded image always takes precedence
    expect(
      resolveProfileImageSrc({
        profileType: "BRIDE",
        uploadedImageUrl: "/api/matches/photos/p1/ph1",
      })
    ).toEqual({
      src: "/api/matches/photos/p1/ph1",
      isDefault: false,
      defaultSrc: DEFAULT_BRIDE_IMAGE_PATH,
    });

    // Failed uploaded image falls back to canonical default for actual profile type
    expect(
      resolveProfileImageSrc({
        profileType: "GROOM",
        uploadedImageUrl: "/broken.jpg",
        uploadedImageFailed: true,
      })
    ).toEqual({
      src: DEFAULT_GROOM_IMAGE_PATH,
      isDefault: true,
      defaultSrc: DEFAULT_GROOM_IMAGE_PATH,
    });

    // Both failed returns null so neutral text fallback renders cleanly
    expect(
      resolveProfileImageSrc({
        profileType: "BRIDE",
        uploadedImageUrl: "/broken.jpg",
        uploadedImageFailed: true,
        defaultImageFailed: true,
      })
    ).toEqual({
      src: null,
      isDefault: true,
      defaultSrc: DEFAULT_BRIDE_IMAGE_PATH,
    });

    expect(getDefaultProfileImageAlt("BRIDE", "Ananya")).toBe(
      "Default Bride portrait for Ananya"
    );
    expect(getDefaultProfileImageAlt("GROOM", "Aarav")).toBe(
      "Default Groom portrait for Aarav"
    );
    expect(PROFILE_TYPE_SELECTION_LABELS.BRIDE).toBe("Bride's Profile");
    expect(PROFILE_TYPE_SELECTION_LABELS.GROOM).toBe("Groom's Profile");
  });

  it("renders DefaultProfileImage with canonical defaults or uploaded precedence and zero emojis", () => {
    const brideHtml = renderToStaticMarkup(
      React.createElement(DefaultProfileImage, {
        profileType: "BRIDE",
        subjectName: "Ananya",
      })
    );
    expect(brideHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(brideHtml).toContain('data-default-image="true"');
    expect(brideHtml).not.toMatch(/[👩👨👰🤵👤]/);

    const groomHtml = renderToStaticMarkup(
      React.createElement(DefaultProfileImage, {
        profileType: "GROOM",
        subjectName: "Aarav",
      })
    );
    expect(groomHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(groomHtml).toContain('data-default-image="true"');

    const uploadedHtml = renderToStaticMarkup(
      React.createElement(DefaultProfileImage, {
        profileType: "BRIDE",
        src: "/api/matches/photos/p1/ph1",
        subjectName: "Ananya",
      })
    );
    expect(uploadedHtml).toContain('src="/api/matches/photos/p1/ph1"');
    expect(uploadedHtml).toContain('data-default-image="false"');
    expect(uploadedHtml).not.toContain(DEFAULT_BRIDE_IMAGE_PATH);
  });

  it("renders redesigned square ProfileTypeSelector cards with labels strictly below images, states, and CSS Module invariants", () => {
    const html = renderToStaticMarkup(
      React.createElement(ProfileTypeSelector, {
        selectedType: "BRIDE",
        onSelect: () => {},
        testIdPrefix: "modal-direction",
      })
    );
    expect(html).toContain('data-testid="modal-direction-BRIDE" data-selected="true"');
    expect(html).toContain('data-testid="modal-direction-GROOM" data-selected="false"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(html).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(html).toContain("Bride&#x27;s Profile");
    expect(html).toContain("Groom&#x27;s Profile");
    expect(html).toContain('data-testid="modal-direction-selected-BRIDE"');
    expect(html).not.toContain('data-testid="modal-direction-selected-GROOM"');
    expect(html).not.toMatch(/[👩👨👰🤵👤]/);

    // Label strictly appears AFTER image inside each card
    const brideImgIdx = html.indexOf(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    const brideLabelIdx = html.indexOf("Bride&#x27;s Profile");
    const groomImgIdx = html.indexOf(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    const groomLabelIdx = html.indexOf("Groom&#x27;s Profile");
    expect(brideImgIdx).toBeGreaterThan(-1);
    expect(brideLabelIdx).toBeGreaterThan(brideImgIdx);
    expect(groomImgIdx).toBeGreaterThan(-1);
    expect(groomLabelIdx).toBeGreaterThan(groomImgIdx);

    const disabledHtml = renderToStaticMarkup(
      React.createElement(ProfileTypeSelector, {
        selectedType: null,
        onSelect: () => {},
        disabled: true,
      })
    );
    expect(disabledHtml).toContain("disabled=");

    const selectorCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/ProfileTypeSelector.module.css"),
      "utf-8"
    );
    expect(selectorCss).toContain("grid-template-columns: repeat(2, minmax(0, 1fr));");
    expect(selectorCss).toContain("aspect-ratio: 1 / 1;");
    expect(selectorCss).toContain("object-fit: cover;");
    expect(selectorCss).toContain("object-position: top center;");
    expect(selectorCss).toContain(":hover:not(:disabled)");
    expect(selectorCss).toContain(":focus-visible");
    expect(selectorCss).toContain(".cardSelected");
    expect(selectorCss).toContain(":disabled");
  });

  it("uses canonical default images in AddProfileModal (single-file & paste), AddProfileForm, and SeekerOnboarding with Extract & Continue preserved", () => {
    const singleFileHtml = renderToStaticMarkup(
      React.createElement(AddProfileModal, {
        open: true,
        onClose: () => {},
        apiBasePath: "/api",
        unitBasePath: "",
        addProfileHref: "/addprofile",
        initialStep: "single-file",
      })
    );
    expect(singleFileHtml).toContain("Step 1: Select Bride or Groom");
    expect(singleFileHtml).toContain('data-testid="modal-direction-BRIDE"');
    expect(singleFileHtml).toContain('data-testid="modal-direction-GROOM"');
    expect(singleFileHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(singleFileHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(singleFileHtml).toContain("Bride&#x27;s Profile");
    expect(singleFileHtml).toContain("Groom&#x27;s Profile");
    expect(singleFileHtml).toContain("Extract &amp; Continue");
    expect(singleFileHtml).not.toMatch(/[👩👨]/);

    const pasteHtml = renderToStaticMarkup(
      React.createElement(AddProfileModal, {
        open: true,
        onClose: () => {},
        apiBasePath: "/api",
        unitBasePath: "",
        addProfileHref: "/addprofile",
        initialStep: "paste",
      })
    );
    expect(pasteHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(pasteHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(pasteHtml).not.toMatch(/[👩👨]/);

    const manualHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: SEEKER_USER,
        referenceYear: 2026,
      })
    );
    expect(manualHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(manualHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(manualHtml).not.toMatch(/[👩👨]/);

    const onboardingHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: SEEKER_USER,
      })
    );
    expect(onboardingHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(onboardingHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
  });

  it("renders canonical Bride/Groom defaults when no photo exists and preserves uploaded photos across cards, modals, My Profile, Matches tabs, AdminDashboard, and UnitEditorForm", () => {
    const brideCardHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, { profile: BRIDE_NO_PHOTO })
    );
    expect(brideCardHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(brideCardHtml).toContain('data-testid="profile-default-image"');
    expect(brideCardHtml).toContain("No photos added yet.");

    const groomModalHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: GROOM_NO_PHOTO,
        onClose: () => {},
      })
    );
    expect(groomModalHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(groomModalHtml).toContain('data-has-photos="false"');
    expect(groomModalHtml).toContain("No photos added yet.");

    const uploadedCardHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, { profile: BRIDE_WITH_PHOTO })
    );
    expect(uploadedCardHtml).toContain(
      'src="/api/units/alpha/matches/photos/BRIDE_WITHPHOTO_1/ph_real_1"'
    );
    expect(uploadedCardHtml).not.toContain(DEFAULT_BRIDE_IMAGE_PATH);

    const loadingHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: BRIDE_NO_PHOTO,
        variant: "modal",
        photosLoading: true,
      })
    );
    expect(loadingHtml).toContain('data-testid="photos-loading-indicator"');
    expect(loadingHtml).not.toContain(DEFAULT_BRIDE_IMAGE_PATH);

    // Contacted compact title-only row renders thumbnail without photo carousel row
    const contactedRowHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: GROOM_NO_PHOTO,
        titleOnly: true,
      })
    );
    expect(contactedRowHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(contactedRowHtml).toContain('data-testid="profile-title-only-avatar"');
    expect(contactedRowHtml).not.toContain('data-testid="profile-view-row-photos"');

    // MyProfile
    const myProfileHtml = renderToStaticMarkup(
      React.createElement(MyProfilesClient, {
        unitDisplayName: "Alpha",
        apiBasePath: "/api/units/alpha",
        addProfileHref: "/alpha/addprofile",
        editBioDataPrefix: "/alpha/editBioData",
        matchesHref: "/alpha/matches?tab=open",
        initialProfiles: [BRIDE_NO_PHOTO, BRIDE_WITH_PHOTO],
        initialPrimaryProfileId: BRIDE_NO_PHOTO.profileId,
        initialDefaultFilter: null,
        primaryCsrfToken: "tok",
      })
    );
    expect(myProfileHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(myProfileHtml).toContain(
      'src="/api/units/alpha/matches/photos/BRIDE_WITHPHOTO_1/ph_real_1"'
    );

    // Matches tabs (open, received, sent, saved, hidden, contacted)
    for (const tab of ["open", "received", "sent", "saved", "hidden", "contacted"] as const) {
      const tabHtml = renderToStaticMarkup(
        React.createElement(MatchesClient, {
          unitDisplayName: "Alpha",
          apiBasePath: "/api/units/alpha",
          matchesBasePath: "/alpha/matches",
          myProfileHref: "/alpha/profile",
          addProfileHref: "/alpha/addprofile",
          actionCsrfToken: "tok",
          commentCsrfToken: "tok",
          initialData: {
            tab,
            primaryProfile: GROOM_NO_PHOTO,
            allOwnProfilesCount: 1,
            defaultFilter: null,
            appliedFilter: { mode: "all" },
            items: [
              { profile: BRIDE_NO_PHOTO, alliance: null },
              { profile: GROOM_NO_PHOTO, alliance: null },
            ],
            counts: { open: 2, received: 2, sent: 2, contacted: 2, saved: 2, hidden: 2 },
          },
        })
      );
      expect(tabHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
      expect(tabHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    }

    // UnitAdmin Dashboard table + mobile cards
    const adminHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: { ...SEEKER_USER, role: "UNIT_ADMIN" },
        unitSlug: "alpha",
        unitDisplayName: "Alpha",
        initialProfiles: [
          {
            profileId: BRIDE_NO_PHOTO.profileId,
            sourceCollection: "seekers",
            profileName: BRIDE_NO_PHOTO.fullName,
            profileType: "Bride",
            dateOfBirthDisplay: "1997-Mar-14",
            ownerDisplay: "seeker@example.test",
            createdByLabel: "Seeker",
            status: "NOT_VERIFIED",
            createdAt: BRIDE_NO_PHOTO.createdAt,
            updatedAt: BRIDE_NO_PHOTO.updatedAt,
            cardDto: BRIDE_NO_PHOTO,
          },
          {
            profileId: GROOM_NO_PHOTO.profileId,
            sourceCollection: "seekers",
            profileName: GROOM_NO_PHOTO.fullName,
            profileType: "Groom",
            dateOfBirthDisplay: "1997-Mar-14",
            ownerDisplay: "seeker@example.test",
            createdByLabel: "Seeker",
            status: "VERIFIED",
            createdAt: GROOM_NO_PHOTO.createdAt,
            updatedAt: GROOM_NO_PHOTO.updatedAt,
            cardDto: GROOM_NO_PHOTO,
          },
        ],
        initialStats: {
          totalProfiles: 2,
          pendingProfiles: 1,
          verifiedProfiles: 1,
          ignoredProfiles: 0,
          addedByAdmin: 0,
          addedBySeeker: 2,
        },
      })
    );
    expect(adminHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(adminHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);

    // UnitEditorForm shows canonical default images when no custom override is uploaded
    const unitEditorHtml = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "edit",
        actorRole: "UNIT_ADMIN",
        submitApiUrl: "/api/unitadmin/units/alpha",
        backHref: "/unitadmin",
        initialUnit: {
          unitId: "alpha",
          slug: "alpha",
          name: "Alpha",
          displayName: "Alpha",
          unitAdmins: [],
          unitAdminEmails: ["admin@example.test"],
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
          createdAt: "2026-12-26T00:00:00.000Z",
          updatedAt: "2026-12-26T00:00:00.000Z",
          createdByYvUserId: "usr_admin",
          createdByUserId: "usr_admin",
        },
      })
    );
    expect(unitEditorHtml).toContain(`src="${DEFAULT_BRIDE_IMAGE_PATH}"`);
    expect(unitEditorHtml).toContain(`src="${DEFAULT_GROOM_IMAGE_PATH}"`);
    expect(unitEditorHtml).toContain("Using default VMV Bride image");
    expect(unitEditorHtml).toContain("Using default VMV Groom image");
  });
});
