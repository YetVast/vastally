import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { BiodataProfileView } from "@/components/document/BiodataProfileView";
import { AllianceActivityPanel, AllianceNoteComposer } from "@/components/seeker/AllianceActivityPanel";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { ErrorModal } from "@/components/ui/ErrorModal";
import { LoadingOverlay } from "@/components/ui/LoadingOverlay";
import { TabSearchBar } from "@/components/ui/TabSearchBar";
import {
  formatProfileStatusLabel,
  normalizeModerationStatus,
  normalizeProfileStatus,
  parseModerationStatusParam,
} from "@/lib/seeker/status";
import {
  migrateStatuses,
  shouldMigrateStatusValue,
} from "@/scripts/migrate-profile-status-not-verified-cli";
import { MemoryDocumentDatabase } from "@/lib/db/document-db";
import type { AllianceViewerDto, CandidateProfileCardDto } from "@/types/alliance";
import type { VastSessionUser } from "@/types/user";

vi.stubGlobal("React", React);

const SAMPLE_PROFILE: CandidateProfileCardDto = {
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
      originalFileName: "portrait.jpg",
      mimeType: "image/jpeg",
      previewUrl: "/api/units/alpha/matches/photos/ANANYAK1997Mar140642A/p1",
    },
  ],
  candidateDetails: [{ id: "c1", label: "Height", value: "5ft 5in" }],
  employment: [{ id: "emp1", designation: "Staff Engineer", employer: "Yet Vast" }],
  familyDetails: [{ id: "f1", label: "Father", value: "Ramesh Kapoor" }],
  education: [{ id: "edu1", qualification: "B.Tech", institution: "IIT Hyderabad" }],
  contactDetails: [{ id: "ct1", label: "Phone", value: "+91 9876543210" }],
  contactDetailsVisible: true,
  hasLinkedAccount: true,
  hasAvailableContactInfo: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
};

const SAMPLE_ALLIANCE: AllianceViewerDto = {
  allianceId: "al_test_1",
  unitId: "unit_alpha",
  orientationInitialized: true,
  role: "sender",
  interestState: "ACCEPTED",
  contactEnabled: true,
  contactEnabledAt: "2026-01-02T00:00:00.000Z",
  contacted: false,
  contactedAt: null,
  interestSentAt: "2026-01-01T10:00:00.000Z",
  interestAcceptedAt: "2026-01-02T00:00:00.000Z",
  interestCancelledAt: null,
  mySaved: true,
  mySavedAt: "2026-01-01T09:00:00.000Z",
  myHidden: false,
  myHiddenAt: null,
  sharedEvents: [],
  myPrivateEntries: [
    {
      entryId: "note_1",
      authorId: "usr_a",
      authorProfileId: "prof_a",
      visibility: "PRIVATE",
      eventType: "PRIVATE_COMMENT",
      message: "Last private note stays readable above footer.",
      createdAt: "2026-01-03T00:00:00.000Z",
    },
  ],
  updatedAt: "2026-01-03T00:00:00.000Z",
};

const ADMIN_USER: VastSessionUser = {
  yvUserId: "usr_admin",
  displayName: "Unit Admin",
  email: "admin@example.com",
  emailVerified: true,
  role: "UNIT_ADMIN",
  provider: "google",
  authenticatedAt: "2026-01-01T00:00:00.000Z",
};

describe("VMV Global UI Consolidation, Shared ProfileViewModal & NOT_VERIFIED Migration", () => {
  it("hides scrollbars globally without overflow:hidden and sets main content padding to 0.1rem 1rem", () => {
    const globalsCss = fs.readFileSync(path.join(process.cwd(), "app/globals.css"), "utf-8");
    const layoutTsx = fs.readFileSync(path.join(process.cwd(), "app/layout.tsx"), "utf-8");

    expect(globalsCss).toContain("scrollbar-width: none;");
    expect(globalsCss).toContain("-ms-overflow-style: none;");
    expect(globalsCss).toContain("::-webkit-scrollbar");
    expect(globalsCss).toContain("display: none;");
    expect(globalsCss).not.toContain("overflow: hidden;");
    expect(globalsCss).toContain("padding: 0.1rem 1rem;");
    expect(layoutTsx).toContain('import "./globals.css";');
    expect(layoutTsx).toContain('className="vmvMainContent"');
    expect(layoutTsx).not.toContain('padding: "2rem 1.5rem"');
  });

  it("uses fixed consistent 85dvh Profile View modal sizing with and without photos and 85dvh lightbox", () => {
    const modalCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/ProfileViewModal.module.css"),
      "utf-8"
    );
    const profileCss = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/SeekerProfileView.module.css"),
      "utf-8"
    );
    expect(modalCss).toContain("min-height: 85dvh;");
    expect(modalCss).toContain("height: 85dvh;");
    expect(modalCss).toContain("max(5dvh, env(safe-area-inset-top))");
    expect(modalCss).toContain("max(10dvh, env(safe-area-inset-bottom))");
    expect(profileCss).toContain("min-height: 85dvh;");
    expect(profileCss).toContain("height: 8.5dvh;");
    expect(profileCss).toContain("min-height: 500px;");
    expect(profileCss).toContain("minmax(0, 30%) minmax(0, 70%)");
  });

  it("enforces Candidate -> Employment -> Family -> Education order in BiodataProfileView and schemaMapper", () => {
    const html = renderToStaticMarkup(
      React.createElement(BiodataProfileView, {
        name: "Ananya Kapoor",
        profileType: "BRIDE",
        candidateDetails: [{ id: "c1", label: "Height", value: "5ft 5in" }],
        employment: [{ id: "emp1", designation: "Engineer" }],
        familyDetails: [{ id: "f1", label: "Father", value: "Ramesh" }],
        education: [{ id: "edu1", qualification: "B.Tech" }],
        contactDetails: [{ id: "ct1", label: "Phone", value: "+91 9876543210" }],
      })
    );
    const candIdx = html.indexOf("Bride Details");
    const empIdx = html.indexOf("Employment Details");
    const famIdx = html.indexOf("Family Details");
    const eduIdx = html.indexOf("Education Details");
    const contactIdx = html.indexOf("Contact Details");

    expect(candIdx).toBeGreaterThan(-1);
    expect(empIdx).toBeGreaterThan(candIdx);
    expect(famIdx).toBeGreaterThan(empIdx);
    expect(eduIdx).toBeGreaterThan(famIdx);
    expect(contactIdx).toBeGreaterThan(eduIdx);

    const viewSrc = fs.readFileSync(
      path.join(process.cwd(), "components/seeker/SeekerProfileView.tsx"),
      "utf-8"
    );
    const modalBioSlice = viewSrc.slice(viewSrc.indexOf("profile-view-details-panel"));
    expect(modalBioSlice.indexOf('"Candidate Details"')).toBeLessThan(
      modalBioSlice.indexOf('"Employment Details"')
    );
    expect(modalBioSlice.indexOf('"Employment Details"')).toBeLessThan(
      modalBioSlice.indexOf('"Family Details"')
    );
    expect(modalBioSlice.indexOf('"Family Details"')).toBeLessThan(
      modalBioSlice.indexOf('"Education Details"')
    );
  });

  it("removes permanent Contact dropdown and Notes option button, and mounts static notes footer only when Private Notes exists", () => {
    // Seeker modal WITH Private Notes
    const seekerWithNotesHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: SAMPLE_PROFILE,
        viewerRole: "SEEKER",
        onClose: () => {},
        showContactOption: true,
        showNotesSection: true,
        forceNotesOpen: true,
        expandedFooter: React.createElement(AllianceActivityPanel, {
          alliance: SAMPLE_ALLIANCE,
          unitSlug: "alpha",
          hideComposer: true,
        }),
        notesFooter: React.createElement(AllianceNoteComposer, {
          allianceId: SAMPLE_ALLIANCE.allianceId,
          unitSlug: "alpha",
          currentPrivateEntries: SAMPLE_ALLIANCE.myPrivateEntries,
          variant: "sticky-footer",
        }),
      })
    );

    expect(seekerWithNotesHtml).toContain('data-testid="profile-view-modal-close"');
    expect(seekerWithNotesHtml).toContain('data-testid="profile-option-contact-btn"');
    expect(seekerWithNotesHtml).not.toContain('data-testid="profile-contact-details-toggle"');
    expect(seekerWithNotesHtml).not.toContain('data-testid="profile-option-notes-btn"');
    expect(seekerWithNotesHtml).not.toContain('data-testid="profile-contact-details-panel"');
    expect(seekerWithNotesHtml).toContain('data-testid="profile-modal-static-footer"');
    expect(seekerWithNotesHtml).toContain('data-testid="private-note-input"');
    expect(seekerWithNotesHtml).toContain('data-testid="private-note-send-btn"');
    expect(seekerWithNotesHtml).toContain("Last private note stays readable above footer.");

    // Contact clicked with zero contact info shows exact empty message inside expanded panel
    const emptyContactHtml = renderToStaticMarkup(
      React.createElement(ProfileViewModal, {
        profile: { ...SAMPLE_PROFILE, contactDetails: [], hasAvailableContactInfo: false },
        viewerRole: "SEEKER",
        onClose: () => {},
        defaultContactOpen: true,
      })
    );
    expect(emptyContactHtml).toContain("No contact information available");
    expect(emptyContactHtml).not.toContain('data-testid="profile-modal-static-footer"');

    // UnitAdmin modal has NO static notes footer and NO duplicate Close View button
    const adminDashboardSrc = fs.readFileSync(
      path.join(process.cwd(), "components/admin/AdminDashboard.tsx"),
      "utf-8"
    );
    expect(adminDashboardSrc).toContain("ProfileViewModal");
    expect(adminDashboardSrc).not.toContain("<SeekerProfileView");
    expect(adminDashboardSrc).not.toContain("Close View");
    expect(adminDashboardSrc).toContain('data-testid="unitadmin-mobile-cards"');
    expect(adminDashboardSrc).toContain('data-testid="unitadmin-unified-table"');
  });

  it("renders centered TabSearchBar (collapsed & expanded purple search) and LoadingOverlay + ErrorModal", () => {
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(TabSearchBar, {
        activeQuery: "",
        onSubmitSearch: () => {},
        onClearSearch: () => {},
      })
    );
    expect(collapsedHtml).toContain('data-testid="tab-search-open-btn"');

    const expandedHtml = renderToStaticMarkup(
      React.createElement(TabSearchBar, {
        activeQuery: "ananya",
        expanded: true,
        onSubmitSearch: () => {},
        onClearSearch: () => {},
      })
    );
    const closeIdx = expandedHtml.indexOf('data-testid="tab-search-close-btn"');
    const inputIdx = expandedHtml.indexOf('data-testid="tab-search-input"');
    const submitIdx = expandedHtml.indexOf('data-testid="tab-search-submit-btn"');
    expect(closeIdx).toBeGreaterThan(-1);
    expect(inputIdx).toBeGreaterThan(closeIdx);
    expect(submitIdx).toBeGreaterThan(inputIdx);
    expect(expandedHtml).toContain('enterKeyHint="search"');

    const overlayHtml = renderToStaticMarkup(
      React.createElement(LoadingOverlay, {
        visible: true,
        message: "Searching profiles...",
        mode: "overlay",
      })
    );
    expect(overlayHtml).toContain('data-testid="vmv-loading-overlay"');
    expect(overlayHtml).toContain("Searching profiles...");

    const errHtml = renderToStaticMarkup(
      React.createElement(ErrorModal, {
        open: true,
        title: "Operation Failed",
        message: "Network timeout",
        onClose: () => {},
      })
    );
    expect(errHtml).toContain('data-testid="global-error-modal"');
    expect(errHtml).toContain("Network timeout");
  });

  it("renders Search and Filter on every tab including Contacted, Saved, Hidden, and UnitAdmin", () => {
    for (const tab of ["open", "received", "sent", "contacted", "saved", "hidden"] as const) {
      const html = renderToStaticMarkup(
        React.createElement(MatchesClient, {
          unitDisplayName: "Alpha",
          unitSlug: "alpha",
          initialData: {
            tab,
            primaryProfile: SAMPLE_PROFILE,
            allOwnProfilesCount: 1,
            defaultFilter: { mode: "all" },
            appliedFilter: { mode: "all" },
            items: [],
            totalItems: 0,
            counts: { open: 1, received: 2, contacted: 3, sent: 4, saved: 5, hidden: 6 },
          },
        })
      );
      expect(html).toContain(`data-testid="tab-search-${tab}-open-btn"`);
      expect(html).toContain('data-testid="matches-filter-btn"');
    }

    const adminHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        unitId: "unit_alpha",
        unitSlug: "alpha",
        unitDisplayName: "Alpha",
        initialStats: {
          totalProfiles: 4,
          pendingProfiles: 1,
          verifiedProfiles: 2,
          ignoredProfiles: 1,
        },
      })
    );
    expect(adminHtml).toContain('data-testid="admin-tab-search-open-btn"');
    expect(adminHtml).toContain('data-testid="admin-filter-btn"');
    expect(adminHtml).toContain('data-testid="admin-count-card-NOT_VERIFIED"');
    expect(adminHtml).toContain("Not Verified");
    expect(adminHtml).not.toContain(">Pending<");
  });

  it("normalizes legacy statuses to NOT_VERIFIED and preserves PRIVATE strictly", () => {
    expect(normalizeModerationStatus("PENDING")).toBe("NOT_VERIFIED");
    expect(normalizeModerationStatus("PENDING_REVIEW")).toBe("NOT_VERIFIED");
    expect(normalizeModerationStatus("UNVERIFIED")).toBe("NOT_VERIFIED");
    expect(normalizeModerationStatus("NOT_VERIFIED")).toBe("NOT_VERIFIED");
    expect(normalizeModerationStatus("VERIFIED")).toBe("VERIFIED");
    expect(normalizeModerationStatus("IGNORED")).toBe("IGNORED");
    expect(normalizeProfileStatus("PENDING", { isPrivate: true })).toBe("PRIVATE");
    expect(normalizeProfileStatus("PRIVATE")).toBe("PRIVATE");
    expect(parseModerationStatusParam("PENDING")).toBe("NOT_VERIFIED");
    expect(parseModerationStatusParam("PENDING_REVIEW")).toBe("NOT_VERIFIED");
    expect(parseModerationStatusParam("UNVERIFIED")).toBe("NOT_VERIFIED");
    expect(parseModerationStatusParam("NOT_VERIFIED")).toBe("NOT_VERIFIED");
    expect(formatProfileStatusLabel("NOT_VERIFIED")).toBe("Not Verified");
    expect(formatProfileStatusLabel("PRIVATE")).toBe("Private");

    expect(shouldMigrateStatusValue("PENDING")).toBe(true);
    expect(shouldMigrateStatusValue("PENDING_REVIEW")).toBe(true);
    expect(shouldMigrateStatusValue("UNVERIFIED")).toBe(true);
    expect(shouldMigrateStatusValue("NOT_VERIFIED")).toBe(false);
    expect(shouldMigrateStatusValue("VERIFIED")).toBe(false);
    expect(shouldMigrateStatusValue("IGNORED")).toBe(false);
    expect(shouldMigrateStatusValue("PRIVATE")).toBe(false);
  });

  it("renames old statuses in every bureau once, and leaves everything else alone", async () => {
    const pending = {
      status: "PENDING",
      ownerUserId: "u1",
      createdAt: "2026-01-01T00:00:00.000Z",
      moderationHistory: [{ fromStatus: "PENDING", toStatus: "PENDING" }],
    };
    const privateSeeker = {
      status: "PRIVATE",
      visibility: "PRIVATE",
      creationSource: "PRIVATE_PROFILE_BY_USER",
    };
    const db = new MemoryDocumentDatabase({
      vmv_units: { u_alpha: { unitId: "u_alpha", slug: "alpha" } },
      profiles: {
        pending,
        review: { status: "PENDING_REVIEW" },
        verified: { status: "VERIFIED" },
      },
      seekers: { unverified: { status: "UNVERIFIED" }, private: privateSeeker },
      "units/u_alpha/seekers": { other: { status: "PENDING" }, odd: { status: "WHATEVER" } },
    });
    const statusOf = async (collection: string, id: string) =>
      ((await db.get(collection, id)) as { status?: string } | null)?.status;

    expect(await migrateStatuses(db, "dry-run")).toMatchObject({ changed: 4, remaining: 4 });
    expect(await statusOf("profiles", "pending")).toBe("PENDING");
    expect(await migrateStatuses(db, "verify-only")).toMatchObject({ changed: 0, remaining: 4 });

    // One bureau only, then the rest.
    expect(await migrateStatuses(db, "apply", "alpha")).toMatchObject({ changed: 1, remaining: 0 });
    const applied = await migrateStatuses(db, "apply");
    expect(applied).toMatchObject({ changed: 3, remaining: 0 });
    expect(applied.collections.flatMap(({ anomalies }) => anomalies)).toEqual([
      expect.stringContaining('odd: status "WHATEVER"'),
    ]);

    expect(await db.get("profiles", "pending")).toEqual({ ...pending, status: "NOT_VERIFIED" });
    expect(await statusOf("profiles", "review")).toBe("NOT_VERIFIED");
    expect(await statusOf("profiles", "verified")).toBe("VERIFIED");
    expect(await statusOf("seekers", "unverified")).toBe("NOT_VERIFIED");
    expect(await statusOf("units/u_alpha/seekers", "other")).toBe("NOT_VERIFIED");
    expect(await db.get("seekers", "private")).toEqual(privateSeeker);

    expect(await migrateStatuses(db, "apply")).toMatchObject({ changed: 0, remaining: 0 });
    await expect(migrateStatuses(db, "apply", "missing")).rejects.toThrow(/not found/);
  });

  it("renders SeekerProfileView status badge with Not Verified and Private accurately", () => {
    const html = renderToStaticMarkup(
      React.createElement(SeekerProfileView, { profile: SAMPLE_PROFILE })
    );
    expect(html).toContain('data-profile-status="NOT_VERIFIED"');
    expect(html).toContain("Not Verified");

    const privHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: {
          ...SAMPLE_PROFILE,
          status: "PRIVATE",
          isPrivateProfile: true,
          visibility: "PRIVATE",
        },
      })
    );
    expect(privHtml).toContain('data-profile-status="PRIVATE"');
    expect(privHtml).toContain("Private");
    expect(privHtml).not.toContain("Not Verified");
  });
});
