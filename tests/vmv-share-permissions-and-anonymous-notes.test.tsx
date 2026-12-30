import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as linksRoute from "@/app/api/units/[unitSlug]/profiles/[profileId]/share-links/route";
import * as linkRoute from "@/app/api/units/[unitSlug]/profiles/[profileId]/share-links/[shareId]/route";
import * as notesRoute from "@/app/api/units/[unitSlug]/profiles/[profileId]/share-notes/route";
import * as photoRoute from "@/app/api/units/[unitSlug]/profiles/[profileId]/share-photo/[fileId]/route";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import { AnonymousNoteInfoModal } from "@/components/seeker/AnonymousNoteInfoModal";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { SelectShareItemsModal } from "@/components/seeker/SelectShareItemsModal";
import { ShareProfileModal } from "@/components/seeker/ShareProfileModal";
import {
  getUnitDataPlane,
  getVmvControlPlaneStore,
  getVmvSeekerStore,
  resetAllStoresForTesting,
} from "@/lib/db";
import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataSections";
import * as githubStorage from "@/lib/github/github-storage";
import {
  buildSanitizedDeviceMetadata,
  extractReferrerDomain,
  NOT_AVAILABLE_LABEL,
  parseUserAgentDetails,
} from "@/lib/seeker/device-metadata";
import { formatFullBirthDate } from "@/lib/seeker/match-filters";
import { MATCH_TABS } from "@/lib/seeker/match-tabs";
import { getClientIp, maskIp } from "@/lib/utils/client-ip";
import { resetRequestLimitsForTesting } from "@/lib/utils/rate-limit";
import {
  buildShareProfilePath,
  buildProfileShareMessage,
  buildProfileShareMetadata,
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
  hashShareToken,
} from "@/lib/seeker/share-token";
import {
  buildSyntheticBiodata,
  VMV1TEST_SYNTHETIC_PROFILES,
} from "@/lib/test-data/vmv1test-synthetic-profiles";
import {
  buildSharedProfilePageMetadata,
  renderSharedProfilePage,
} from "@/lib/vmv/shared-profile-page";
import { allianceService } from "@/services/alliance.service";
import { listMatches } from "@/services/matches.service";
import { getOwnProfileCards } from "@/services/own-profiles.service";
import { profileShareService } from "@/services/profile-share.service";
import {
  getSharedProfileForAnonymousToken,
  getSharedProfileForViewer,
} from "@/services/shared-profile.service";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { callRoute, signInAs, signOut } from "./helpers/app";
import {
  assignedAdmin,
  makeCandidate,
  makeCard,
  makeUnit,
  makeUploadedFile,
  makeUser,
} from "./helpers/fixtures";

vi.mock("next/navigation", () => ({
  usePathname: () => "/vmv1test/profile/some-profile",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

const ORIGIN = "https://vmv.yetvast.com";
const author = makeUser("yv_author_secret_id_999", { displayName: "Private Author" });
const groom = makeUser("yv_groom_secret_id_111", { displayName: "Rohan Viewer" });
const other = makeUser("yv_other_user_222");
const admin = makeUser("yv_admin_vmv1");
const unit = makeUnit("vmv1test", assignedAdmin(admin));
const otherUnit = makeUnit("otherunit");
const shareUnit = { unitSlug: unit.slug, unitDisplayName: unit.displayName };

type Biodata = Partial<SeekerRecord["biodata"]>;
const row = (id: string, label: string, value: string) => ({ id, label, value });
const job = (id: string, designation: string, employer: string, location: string, duration = "") => ({
  id,
  designation,
  employer,
  location,
  duration,
});

/** Saves a candidate; `photos` and `pdf` become files that are already uploaded. */
async function save(
  candidate: SeekerRecord,
  { biodata = {}, photos = [], pdf }: { biodata?: Biodata; photos?: string[]; pdf?: string } = {}
) {
  const record = {
    ...candidate,
    biodata: { ...candidate.biodata, ...biodata },
    uploadedFiles: [
      ...photos.map((id, index) => makeUploadedFile(candidate, unit, id, index + 1)),
      ...(pdf ? [makeUploadedFile(candidate, unit, pdf, 9, "application/pdf")] : []),
    ],
  };
  await getUnitDataPlane(unit).seekers.createSeeker(record);
  return record;
}
const makePrivate = (firstName: string, surname: string, dateOfBirth: string, type = "GROOM") =>
  makeCandidate(author, unit, {
    isPrivate: true,
    profileType: type as "BRIDE" | "GROOM",
    firstName,
    surname,
    dateOfBirth,
  });

const openPage = async (profileId: string, shareToken?: string) =>
  renderToStaticMarkup(
    await renderSharedProfilePage({ unitSlug: unit.slug, profileId, shareToken })
  );
const readPreview = (profileId: string, shareToken?: string) =>
  buildSharedProfilePageMetadata({ unitSlug: unit.slug, profileId, shareToken });
async function viewAsAuthor(ctx: ServerAuthorizationContext, profileId: string) {
  const view = await getSharedProfileForViewer(ctx, unit, profileId);
  if (!view.ok) throw new Error(`Expected to see the profile, got ${view.reason}.`);
  return view;
}
async function viewWithLink(profileId: string, token: string, inUnit: UnitRecord = unit) {
  const view = await getSharedProfileForAnonymousToken(inUnit, profileId, token);
  if (!view.ok) throw new Error(`Expected the link to work, got ${view.reason}.`);
  return view;
}
const note = (profileId: string, rawToken: string, rawMessage: string, more: object = {}) =>
  profileShareService.submitAnonymousNote({
    unit,
    profileId,
    rawToken,
    rawMessage,
    visitorIp: "203.0.113.42",
    ...more,
  });

describe("Sharing a profile", () => {
  beforeEach(async () => {
    resetAllStoresForTesting();
    resetRequestLimitsForTesting();
    for (const name of ["TRUST_PROXY_HEADERS", "TRUSTED_PROXY_HOPS", "APP_ORIGIN"]) {
      vi.stubEnv(name, "");
    }
    vi.stubEnv("NEXT_PUBLIC_APP_ORIGIN", ORIGIN);
    vi.stubEnv("YETVAST_VMV_ADMIN_USER_ID", "yv_root");
    for (const item of [unit, otherUnit]) await getVmvControlPlaneStore().createUnitAtomic(item);
  });

  afterEach(() => {
    signOut();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("shows a two-line preview in the share window and the message", () => {
    expect(["1998-07-23", "1998-07-03", "1998-07"].map(formatFullBirthDate)).toEqual([
      "1998-Jul-23",
      "1998-Jul-03",
      "1998-Jul",
    ]);
    const profile = makeCard({
      profileId: "HARSHITA",
      profileType: "BRIDE",
      candidateIdentity: "Bride",
      fullName: "Harshita Gowda",
      dateOfBirth: "1998-07",
      shareDateOfBirth: "1998-Jul-23",
    });
    const url = buildShareProfileUrl(unit.slug, profile.profileId, ORIGIN);
    expect(buildProfileShareMessage(buildProfileShareMetadata(profile, shareUnit), url)).toBe(
      `Harshita Gowda (vmv1test)\n1998-Jul-23\n${url}`
    );

    const render = (allowPublicNotesOption?: boolean) =>
      renderToStaticMarkup(
        React.createElement(ShareProfileModal, {
          open: true,
          profile,
          unit: shareUnit,
          allowPublicNotesOption,
          onClose: () => {},
        })
      );
    const html = render();
    const inOrder = [
      'data-testid="share-profile-modal-action-row"',
      "Anyone Can Add Notes",
      'data-testid="share-profile-modal-metadata"',
      "Harshita Gowda (vmv1test)",
      "1998-Jul-23",
      "Add My Preferred Info",
      'data-testid="share-profile-modal-add-more-btn"',
      'data-testid="share-profile-modal-clear-selected-btn"',
      "Shareable Profile URL",
    ].map((text) => html.indexOf(text));
    expect(inOrder.every((position) => position > -1)).toBe(true);
    expect(inOrder).toEqual([...inOrder].sort((a, b) => a - b));
    for (const text of ["Bride", "Date of Birth", "Always Add These Items", "checked"]) {
      expect(html).not.toContain(text);
    }
    const plain = render(false);
    for (const text of ["Anyone Can Add Notes", "Add More", "Add My Preferred Info"]) {
      expect(plain).not.toContain(text);
    }
  });

  it("keeps windows scrollable, with the confirmation on top", () => {
    const css = (file: string) =>
      fs.readFileSync(path.resolve("components", `${file}.module.css`), "utf-8");
    for (const file of ["seeker/SelectShareItemsModal", "seeker/ShareProfileModal", "ui/Modal"]) {
      expect(css(file)).toContain("overflow-y: auto;");
    }
    const layer = (name: string) =>
      Number(css("ui/Modal").match(new RegExp(`\\.${name} \\{\\s*z-index: (\\d+)`))?.[1]);
    expect(layer("question")).toBeGreaterThan(layer("window"));
    expect(layer("error")).toBeGreaterThan(layer("question"));
  });

  it("makes links whose secret is never stored and that fit one profile only", async () => {
    const profile = await save(makePrivate("Harshita", "Gowda", "1998-07-23", "BRIDE"));
    const second = await save(makePrivate("Another", "Desai", "1999-01-10", "BRIDE"));
    const profileId = profile.seekerUniqueId;

    const refused = [
      await signInAs(other, unit),
      await signInAs(admin, unit, { asMember: false }),
    ];
    for (const ctx of refused) {
      await expect(
        profileShareService.createPublicNoteShareLink(ctx, unit, profileId)
      ).rejects.toThrow(/not found/i);
    }

    const ctx = await signInAs(author, unit);
    const { shareToken } = await profileShareService.createPublicNoteShareLink(ctx, unit, profileId);
    expect(shareToken).toMatch(/^ps1\./);
    for (const secret of [author.yvUserId, profileId, unit.unitId]) {
      expect(shareToken).not.toContain(secret);
    }
    const stored = await getUnitDataPlane(unit).shareTokens.getByTokenHash(hashShareToken(shareToken));
    expect(stored).not.toBeNull();
    expect(JSON.stringify(stored)).not.toContain(shareToken);

    const check = profileShareService.validateShareTokenForAccess.bind(profileShareService);
    expect((await check(unit, profileId, shareToken)).ok).toBe(true);
    expect((await check(unit, second.seekerUniqueId, shareToken)).ok).toBe(false);
    expect((await check(otherUnit, profileId, shareToken)).ok).toBe(false);
  });

  it("believes a visitor's address only from a trusted proxy", () => {
    const headers = new Headers({ "x-forwarded-for": "198.51.100.77, 203.0.113.42" });
    expect(getClientIp(headers)).toBeNull();
    vi.stubEnv("TRUST_PROXY_HEADERS", "x-forwarded-for");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    expect(getClientIp(headers)).toBe("203.0.113.42");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
    expect(getClientIp(headers)).toBe("198.51.100.77");
    expect(getClientIp(new Headers({ "x-forwarded-for": "no address" }))).toBeNull();
    expect(getClientIp(new Headers({ "x-forwarded-for": "[2001:db8::7]" }))).toBe("2001:db8::7");

    // What is kept does not lead to one household.
    expect(["203.0.113.42", "2001:db8:85a3:8d3::7344", "2001:db8::7", "::1", "Not Available"].map(maskIp)).toEqual(
      ["203.0.113.x", "2001:db8:85a3:x", "2001:db8:x", "x", "Not Available"]
    );
  });

  it("lets a visitor without an account leave a note that only the sharer reads", async () => {
    vi.stubEnv("TRUST_PROXY_HEADERS", "x-forwarded-for");
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    const profile = await save(makePrivate("Harshita", "Gowda", "1998-07-23", "BRIDE"));
    const profileId = profile.seekerUniqueId;
    const ctx = await signInAs(author, unit);
    const link = await profileShareService.createPublicNoteShareLink(ctx, unit, profileId);
    await allianceService.addPrivateNoteForProfile(ctx, unit, profileId, "Author secret note");

    signOut();
    const html = await openPage(profileId, link.shareToken);
    for (const text of ["Harshita Gowda", "shared-profile-anonymous-page", "anonymous-note-composer-footer"]) {
      expect(html).toContain(text);
    }
    for (const text of [
      "shared-profile-auth-redirect",
      "Author secret note",
      "Edit Profile",
      "profile-option-share-btn",
      "private-note-input",
    ]) {
      expect(html).not.toContain(text);
    }

    const sent = await callRoute(
      notesRoute.POST,
      `/api/units/vmv1test/profiles/${profileId}/share-notes`,
      { unitSlug: unit.slug, profileId },
      {
        headers: {
          origin: ORIGIN,
          "user-agent":
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
          referer: "https://whatsapp.com/chat/12345?secret=abc",
          "x-forwarded-for": "198.51.100.99, 203.0.113.42",
        },
        body: {
          shareToken: link.shareToken,
          message: "Family spoke well about this profile.\u0007",
          honeypot: "",
          clientMetadata: {
            deviceModel: "Pixel 8",
            screenPixelRatio: 2.75,
            orientation: "portrait-primary",
            languages: ["en-IN", "en-US"],
            pointerType: "coarse",
            colorSchemePreference: "dark",
            platform: "Android",
          },
        },
      }
    );
    expect(sent).toMatchObject({ status: 201, body: { ok: true } });
    expect(JSON.stringify(sent.body)).not.toContain("203.0.113.42");
    expect(JSON.stringify(sent.body)).not.toContain(author.yvUserId);

    const { alliance } = await viewAsAuthor(ctx, profileId);
    const entry = alliance!.myPrivateEntries.find(
      ({ eventType }) => eventType === "ANONYMOUS_PRIVATE_COMMENT"
    )!;
    expect(entry).toMatchObject({
      message: "Family spoke well about this profile.",
      contributorLabel: "Someone",
      deviceMetadata: {
        deviceManufacturer: "Google",
        deviceModel: "Pixel 8",
        deviceName: NOT_AVAILABLE_LABEL,
        screenPixelRatio: "2.75x",
        orientation: expect.stringContaining("Portrait"),
        pointerType: "Coarse (touch)",
        colorSchemePreference: "Dark",
        languages: "en-IN, en-US",
        platform: "Android",
        observedIpAddress: "203.0.113.x",
      },
    });
    const info = renderToStaticMarkup(
      React.createElement(AnonymousNoteInfoModal, {
        open: true,
        metadata: entry.deviceMetadata,
        fallbackSubmittedAt: entry.createdAt,
        onClose: () => {},
      })
    );
    for (const text of [
      "Submission Information",
      "Device Information",
      "Browser Information",
      "Network Information",
      "Server-observed",
      "Browser-reported",
      "203.0.113.x",
      "not a verified device identity",
    ]) {
      expect(info).toContain(text);
    }
    expect(info).not.toContain("203.0.113.42");
    expect(info).not.toContain("198.51.100.99");
    const panel = renderToStaticMarkup(
      React.createElement(AllianceActivityPanel, {
        alliance: alliance!,
        unitSlug: unit.slug,
      })
    );
    expect(panel).toContain("Someone");
    expect(panel).toContain('data-testid="anonymous-note-info-btn"');

    // Taking the link back closes the page, the preview and the notes at once.
    await profileShareService.revokeShareLink(ctx, unit, profileId, link.shareId);
    expect(await getSharedProfileForAnonymousToken(unit, profileId, link.shareToken)).toEqual({
      ok: false,
      reason: "REVOKED",
    });
    expect(JSON.stringify(await readPreview(profileId, link.shareToken))).not.toContain("Harshita");
    await expect(note(profileId, link.shareToken, "Too late")).rejects.toThrow(/revoked/i);
  });

  it("shows visitors' notes about a member's own candidate on My Profile, to that member only", async () => {
    const own = await save(
      makeCandidate(author, unit, { firstName: "Lakshmi", surname: "Narayan", dateOfBirth: "1997-03-12" })
    );
    const silent = await save(
      makeCandidate(author, unit, { firstName: "Arjun", surname: "Narayan", dateOfBirth: "1994-02-02" })
    );
    const profileId = own.seekerUniqueId;
    const ctx = await signInAs(author, unit);
    const { shareToken } = await profileShareService.createPublicNoteShareLink(ctx, unit, profileId);
    await profileShareService.createPublicNoteShareLink(ctx, unit, silent.seekerUniqueId);
    await note(profileId, shareToken, "We met at the wedding.");

    const { visitorNotes } = await getOwnProfileCards(ctx, unit);
    expect(Object.keys(visitorNotes)).toEqual([profileId]);
    expect(visitorNotes[profileId]!.myPrivateEntries.map(({ message }) => message)).toContain(
      "We met at the wedding."
    );
    const others = await getOwnProfileCards(await signInAs(other, unit), unit);
    expect(others.visitorNotes).toEqual({});
  });

  it("stops spam and says when a device detail is not known", async () => {
    const profile = await save(makePrivate("Kavya", "Rao", "1996-05-12", "BRIDE"));
    const profileId = profile.seekerUniqueId;
    const { shareToken } = await profileShareService.createPublicNoteShareLink(
      await signInAs(author, unit),
      unit,
      profileId
    );
    await expect(
      note(profileId, shareToken, "Buy crypto", { honeypot: "http://spam.example" })
    ).rejects.toThrow(/unable to submit/i);
    await expect(note(profileId, shareToken, "a".repeat(1001))).rejects.toThrow(/1000 characters/i);
    for (let sent = 0; sent < 5; sent++) {
      expect((await note(profileId, shareToken, `Note ${sent}`)).ok).toBe(true);
    }
    await expect(note(profileId, shareToken, "One too many")).rejects.toThrow(/too many notes/i);

    expect(new Set(Object.values(parseUserAgentDetails("")))).toEqual(
      new Set([NOT_AVAILABLE_LABEL])
    );
    expect(extractReferrerDomain("https://sub.example.com/private/path?token=xyz")).toBe(
      "sub.example.com"
    );
    const unknown = buildSanitizedDeviceMetadata({ submittedAt: "2026-12-25T10:00:00.000Z" });
    for (const field of ["deviceModel", "deviceName", "orientation", "languages", "observedIpAddress"]) {
      expect(unknown[field as keyof typeof unknown]).toBe(NOT_AVAILABLE_LABEL);
    }
  });

  it("saves a shared profile once, and sorts by the latest note of this member only", async () => {
    const brides = [
      ["Asha", "First", "1997-04-10"],
      ["Bhavna", "Second", "1996-08-22"],
    ] as const;
    const [asha, bhavna] = await Promise.all(
      brides.map(([firstName, surname, dateOfBirth]) =>
        save(makeCandidate(author, unit, { firstName, surname, dateOfBirth }))
      )
    ).then((records) => records.map((record) => record.seekerUniqueId));
    for (const [user, firstName] of [
      [groom, "Rohan"],
      [other, "Arjun"],
    ] as const) {
      await save(makeCandidate(user, unit, { profileType: "GROOM", firstName }));
    }
    const otherCtx = await signInAs(other, unit);
    const ctx = await signInAs(groom, unit);

    const share = () => profileShareService.recordAuthorProfileShare(ctx, unit, bhavna);
    expect((await share()).autoSaved).toBe(true);
    expect((await share()).autoSaved).toBe(false);
    const { shareToken } = await profileShareService.createPublicNoteShareLink(ctx, unit, asha);
    const at = (hour: number) => new Date(Date.UTC(2026, 11, 25, hour));
    await note(asha, shareToken, "Older note", { now: at(10) });
    await allianceService.addPrivateNoteForProfile(ctx, unit, bhavna, "Newer note", at(12));
    await note(asha, shareToken, "Newest note", { now: at(14) });

    for (const tab of MATCH_TABS) {
      const result = await listMatches(ctx, unit, { tab, sort: "latest_private_note" });
      expect(result.appliedSort).toBe("latest_private_note");
      if (tab === "open" || tab === "saved") {
        expect(result.items.map((item) => item.profile.profileId)).toEqual([asha, bhavna]);
      }
    }
    const othersOpen = await listMatches(otherCtx, unit, { tab: "open", sort: "latest_private_note" });
    expect(othersOpen.items.map((item) => item.profile.profileId)).toEqual([asha, bhavna]);
    expect(othersOpen.items.every((item) => item.alliance === null)).toBe(true);
    expect(othersOpen.counts.saved).toBe(0);

    const html = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        ...shareUnit,
        initialData: await listMatches(ctx, unit, { tab: "saved" }),
      })
    );
    const filterButton = html.indexOf('data-testid="matches-filter-btn"');
    expect(filterButton).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="matches-sort-btn"')).toBeGreaterThan(filterButton);
  });

  it("shows exactly the items that were chosen, now and later", async () => {
    const details = [
      row("cd_height", "Height", "5ft 5in"),
      row("cd_secret", "Income", "40 LPA Secret"),
    ];
    const profile = await save(makePrivate("Harshita", "Gowda", "1998-07-23", "BRIDE"), {
      biodata: {
        candidateDetails: details,
        contactDetails: [row("ct_phone", "Phone", "+91 9876500001")],
      },
      photos: ["photo_sel", "photo_unsel"],
      pdf: "pdf_secret",
    });
    const profileId = profile.seekerUniqueId;
    const ctx = await signInAs(author, unit);
    const own = await viewAsAuthor(ctx, profileId);
    const catalog = extractSelectableShareItems(own.profile);
    expect(catalog.sections.map((section) => section.id)).toEqual(
      expect.arrayContaining(["candidate", "contact"])
    );
    expect(catalog.photos.map((photo) => photo.fileId)).toEqual(["photo_sel", "photo_unsel"]);
    const picker = renderToStaticMarkup(
      React.createElement(SelectShareItemsModal, {
        profile: own.profile,
        initialSelection: null,
        onCancel: () => {},
        onApply: () => {},
      })
    );
    for (const text of ["Add Info Items", "Height", "Phone", "Profile Photos"]) {
      expect(picker).toContain(text);
    }
    expect(picker).not.toContain("Private Notes");

    const link = await profileShareService.createPublicNoteShareLink(ctx, unit, profileId, {
      allowPublicNotes: false,
      selectedItems: { detailKeys: ["candidate:cd_height"], photoFileIds: ["photo_sel"] },
    });
    expect(link.scope).toBe("VIEW_SELECTED_PROFILE");
    await getUnitDataPlane(unit).seekers.changeSeeker(profileId, () => ({
      ...profile,
      biodata: {
        ...profile.biodata,
        candidateDetails: [...details, row("cd_new", "New Field", "Post-Share Secret")],
      },
    }));
    const secrets = /40 LPA Secret|Post-Share Secret|9876500001|photo_unsel|pdf_secret/;

    const shareUrl = `${ORIGIN}${buildShareProfilePath(unit.slug, profileId, link.shareToken)}`;
    const message = buildProfileShareMessage(
      buildProfileShareMetadata(own.profile, shareUnit),
      shareUrl,
      link.selectedDetails
    );
    expect(message).toBe(
      `Harshita Gowda (vmv1test)\n1998-Jul-23 * Height: 5ft 5in\n${shareUrl}`
    );
    const { profile: shared, allowAnonymousNotes } = await viewWithLink(profileId, link.shareToken);
    expect(allowAnonymousNotes).toBe(false);
    expect(shared.candidateDetails).toEqual([
      { id: "candidate:cd_height", label: "Height", value: "5ft 5in" },
    ]);
    expect(shared.contactDetails).toEqual([]);
    expect(shared.photos.map((photo) => photo.fileId)).toEqual(["photo_sel"]);
    expect(JSON.stringify(shared)).not.toMatch(secrets);

    // This kind of link asks for a sign-in, and until then tells nothing, also not in previews.
    signOut();
    const closed = await openPage(profileId, link.shareToken);
    expect(closed).toContain('data-testid="shared-profile-auth-redirect"');
    expect(closed).toContain(encodeURIComponent(encodeURIComponent(`share=${link.shareToken}`)));
    const closedPreview = JSON.stringify(await readPreview(profileId, link.shareToken));
    expect(closed + closedPreview).not.toMatch(/5ft 5in|Harshita|1998|photo_sel/);
    const photo = (fileId: string) =>
      callRoute(
        photoRoute.GET,
        `/api/units/vmv1test/profiles/${profileId}/share-photo/${fileId}?share=${encodeURIComponent(link.shareToken)}`,
        { unitSlug: unit.slug, profileId, fileId }
      );
    expect((await photo("photo_sel")).status).toBe(401);

    await signInAs(groom, unit);
    const opened = await openPage(profileId, link.shareToken);
    expect(opened).toContain("Height");
    expect(opened).not.toMatch(secrets);
    expect(opened).not.toMatch(/anonymous-note-composer-footer|profile-option-share-btn/);
    const preview = await readPreview(profileId, link.shareToken);
    expect(preview.title).toEqual({ absolute: "Harshita Gowda (vmv1test)" });
    expect(preview.description).toBe("1998-Jul-23 * Height: 5ft 5in");
    expect(JSON.stringify(preview.openGraph)).toContain("photo_sel");
    expect(JSON.stringify(preview)).not.toMatch(secrets);
    for (const fileId of ["photo_unsel", "pdf_secret"]) {
      expect((await photo(fileId)).status).toBe(404);
    }
    await expect(note(profileId, link.shareToken, "Not allowed")).rejects.toThrow(/view-only/i);
  });

  it("lets a link stop working by itself, and changes that without a new address", async () => {
    const profile = await save(makePrivate("Harshita", "Gowda", "1998-07-23", "BRIDE"));
    const profileId = profile.seekerUniqueId;
    await signInAs(author, unit);
    const url = `/api/units/vmv1test/profiles/${profileId}/share-links`;
    const params = { unitSlug: unit.slug, profileId };
    const create = (body: object) => callRoute(linksRoute.POST, url, params, { method: "POST", body });
    const change = (shareId: string, body: object) =>
      callRoute(linkRoute.PATCH, `${url}/${shareId}`, { ...params, shareId }, { method: "PATCH", body });
    const daysFromNow = (iso: string) => Math.round((Date.parse(iso) - Date.now()) / 86_400_000);

    expect((await create({})).body.expiresAt).toBeNull();
    expect((await create({ expiresInDays: 3650 })).status).toBe(400);
    const { body: link } = await create({
      expiresInDays: 7,
      selectedItems: { detailKeys: [], photoFileIds: [] },
    });
    expect(daysFromNow(link.expiresAt)).toBe(7);

    const longer = await change(link.shareId, { expiresInDays: 30 });
    expect(daysFromNow(longer.body.expiresAt)).toBe(30);
    // Changing something else leaves the end as it is.
    expect((await change(link.shareId, { selectedItems: null })).body.expiresAt).toBe(
      longer.body.expiresAt
    );

    const open = () => getSharedProfileForAnonymousToken(unit, profileId, link.shareToken);
    expect((await open()).ok).toBe(true);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * 86_400_000 });
    try {
      expect(await open()).toEqual({ ok: false, reason: "EXPIRED" });
      await signInAs(author, unit);
      expect((await change(link.shareId, { expiresInDays: null })).status).toBe(409);
    } finally {
      vi.useRealTimers();
    }
  });

  it("delivers chosen photos in the chosen order, and replaces older links", async () => {
    const work = job("emp_1", "Staff Security Engineer", "Shivalik Cyber Defense", "Bengaluru", "2020 - Present");
    const varun = await save(makePrivate("Varun", "Bhatt", "1993-08-01"), {
      biodata: { employment: [work] },
      photos: ["photo_1", "photo_2"],
    });
    const aarav = await save(makePrivate("Aarav", "Kulkarni", "1992-03-11"), {
      biodata: { employment: [job("emp_x", "Principal Architect", "Vindhya Cloud", "Pune")] },
    });
    const profileId = varun.seekerUniqueId;
    const ctx = await signInAs(author, unit);
    const make = (options: object) =>
      profileShareService.createPublicNoteShareLink(ctx, unit, profileId, options);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    vi.spyOn(githubStorage, "fetchGitHubFileContent").mockImplementation(async (file) =>
      file.endsWith("/2.jpg") ? { buffer: jpeg, contentType: "image/jpeg" } : null
    );
    const photo = (fileId: string, token: string) =>
      callRoute(
        photoRoute.GET,
        `/api/units/vmv1test/profiles/${profileId}/share-photo/${fileId}?share=${encodeURIComponent(token)}`,
        { unitSlug: unit.slug, profileId, fileId }
      );

    // Nothing chosen: only the name and the date of birth.
    const bare = await make({});
    const { profile: bareView } = await viewWithLink(profileId, bare.shareToken);
    for (const section of ["photos", "employment", "education", "candidateDetails"] as const) {
      expect(bareView[section]).toEqual([]);
    }
    const barePreview = await readPreview(profileId, bare.shareToken);
    expect(barePreview.description).toBe("1993-Aug-01");
    expect(barePreview.openGraph?.images).toBeUndefined();
    expect((await photo("photo_1", bare.shareToken)).status).toBe(404);

    const fields = ["designation", "employer", "location", "duration"];
    const full = await make({
      selectedItems: {
        detailKeys: fields.map((field) => `employment:emp_1:${field}`),
        photoFileIds: ["photo_2", "photo_1"],
      },
      replaceShareId: bare.shareId,
      savePreferences: true,
    });
    expect(await getSharedProfileForAnonymousToken(unit, profileId, bare.shareToken)).toEqual({
      ok: false,
      reason: "REVOKED",
    });
    const secondLine =
      "1993-Aug-01 * Designation: Staff Security Engineer * Employer: Shivalik Cyber Defense * Work Location: Bengaluru * Duration: 2020 - Present";
    const own = await viewAsAuthor(ctx, profileId);
    expect(
      formatShareSecondaryLine(buildProfileShareMetadata(own.profile, shareUnit), full.selectedDetails)
    ).toBe(secondLine);
    const { profile: shared } = await viewWithLink(profileId, full.shareToken);
    expect(shared.photos.map((item) => item.fileId)).toEqual(["photo_2", "photo_1"]);
    expect(shared.employment).toEqual([work]);

    signOut();
    const preview = await readPreview(profileId, full.shareToken);
    expect(preview.description).toBe(secondLine);
    expect(JSON.stringify(preview.openGraph?.images)).toContain("photo_2");
    expect(JSON.stringify(preview.openGraph?.images)).not.toContain("photo_1");
    const page = await openPage(profileId, full.shareToken);
    expect(page).toContain("Staff Security Engineer");
    expect(page).not.toContain("Designation: Staff");
    expect(page).toContain("1 / 2");
    const { response } = await photo("photo_2", full.shareToken);
    expect(response.status).toBe(200);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "image/jpeg",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    expect(Buffer.from(await response.arrayBuffer()).equals(jpeg)).toBe(true);

    // The remembered choice works for another profile too, without its empty fields.
    const remembered = async () =>
      (await getVmvSeekerStore().getSeekerByUserAndUnit(author.yvUserId, unit.unitId))!
        .shareProfilePreferences;
    const expected = fields.map((field) => `employment:${field}`);
    expect(full.savedPreferences?.selectedFields).toEqual(expected);
    expect((await remembered())?.selectedFields).toEqual(expected);
    const applied = applySharePreferencesToProfile(
      (await viewAsAuthor(ctx, aarav.seekerUniqueId)).profile,
      await remembered()
    );
    expect(applied?.details.map(({ label }) => label)).toEqual([
      "Designation",
      "Employer",
      "Work Location",
    ]);
    expect(applied?.photoFileIds).toEqual([]);

    const onePhoto = await make({ selectedItems: { detailKeys: [], photoFileIds: ["photo_1"] } });
    expect((await remembered())?.selectedFields).toEqual(expected);
    expect(await openPage(profileId, onePhoto.shareToken)).not.toContain("carousel-next-btn");

    await profileShareService.revokeShareLink(ctx, unit, profileId, full.shareId);
    expect((await photo("photo_2", full.shareToken)).status).toBe(404);
  });

  it("changes what a link shows without changing its address", async () => {
    const profile = await save(makePrivate("Varun", "Bhatt", "1993-08-01"), {
      biodata: {
        candidateDetails: [row("cd_comm", "Community", "Brahmin")],
        familyDetails: [
          { ...row("fam_father", "Father", "Harish Bhatt — Retired Army Officer"), relation: "Father" },
          { ...row("fam_mother", "", "Shobha Bhatt — Educator"), relation: "Mother" },
        ],
        employment: [job("emp_1", "Staff Security Engineer", "Shivalik", "Bengaluru")],
      },
    });
    const profileId = profile.seekerUniqueId;
    const ctx = await signInAs(author, unit);
    const own = await viewAsAuthor(ctx, profileId);
    const picker = renderToStaticMarkup(
      React.createElement(SelectShareItemsModal, {
        profile: own.profile,
        initialSelection: null,
        onCancel: () => {},
        onApply: () => {},
      })
    );
    for (const text of ["Harish Bhatt — Retired Army Officer", "Mother", "Shobha Bhatt — Educator"]) {
      expect(picker).toContain(text);
    }
    expect(picker.indexOf("Always Add These Items If Available")).toBeGreaterThan(
      picker.indexOf('data-testid="select-share-items-modal-selected-count"')
    );

    const link = await profileShareService.createPublicNoteShareLink(ctx, unit, profileId, {
      allowPublicNotes: false,
      selectedItems: { detailKeys: ["candidate:cd_comm"], photoFileIds: [] },
    });
    const change = (selectedItems: unknown, savePreferences?: boolean) =>
      profileShareService.updateShareLinkContent(ctx, unit, profileId, link.shareId, {
        selectedItems,
        savePreferences,
      });
    const family = ["family:fam_father", "family:fam_mother"];
    const changed = await change(
      {
        detailKeys: ["candidate:cd_comm", ...family, "employment:emp_1:location"],
        photoFileIds: [],
      },
      true
    );
    expect(changed).toMatchObject({ shareId: link.shareId, scope: "VIEW_SELECTED_PROFILE" });
    expect(
      formatShareSecondaryLine(
        buildProfileShareMetadata(own.profile, shareUnit),
        changed.selectedDetails
      )
    ).toBe(
      "1993-Aug-01 * Community: Brahmin * Father: Harish Bhatt — Retired Army Officer * Mother: Shobha Bhatt — Educator * Work Location: Bengaluru"
    );
    expect((await viewWithLink(profileId, link.shareToken)).profile.familyDetails).toEqual([
      { id: family[0], label: "Father", value: "Harish Bhatt — Retired Army Officer" },
      { id: family[1], label: "Mother", value: "Shobha Bhatt — Educator" },
    ]);

    expect(await change(null)).toMatchObject({ shareId: link.shareId, selectedDetails: [] });
    const preferences = await profileShareService.getSavedSharePreferences(ctx, unit);
    expect(preferences?.selectedFields).toEqual([
      "candidate:community",
      "family:father",
      "family:mother",
      "employment:location",
    ]);

    // Preferred items join the ones picked by hand, and leave again without taking those along.
    const item = (key: string, section: "employment" | "candidate", label: string, value: string) => ({
      key,
      section,
      label,
      value,
    });
    const { merged, addedDetailKeys, addedPhotoIds } = mergeShareSelections(
      {
        details: [
          item("employment:emp_1:designation", "employment", "Designation", "Staff Security Engineer"),
          item("candidate:cd_comm", "candidate", "Community", "Brahmin"),
        ],
        photoFileIds: [],
      },
      applySharePreferencesToProfile(own.profile, preferences)
    );
    const labels = (selection: typeof merged) => selection?.details.map(({ label }) => label);
    expect(labels(merged)).toEqual([
      "Designation",
      "Community",
      "Work Location",
      "Father",
      "Mother",
    ]);
    expect(labels(subtractShareSelectionKeys(merged, addedDetailKeys, addedPhotoIds))).toEqual([
      "Designation",
      "Community",
    ]);

    // Allowing notes is a different kind of link, so it does get a new address.
    const open = await profileShareService.createPublicNoteShareLink(ctx, unit, profileId, {
      selectedItems: { detailKeys: family, photoFileIds: [] },
      replaceShareId: link.shareId,
    });
    expect(open.shareId).not.toBe(link.shareId);
    expect(open.scope).toBe("VIEW_SELECTED_PROFILE_AND_ADD_NOTES");
    expect((await getSharedProfileForAnonymousToken(unit, profileId, link.shareToken)).ok).toBe(false);
    expect((await viewWithLink(profileId, open.shareToken)).allowAnonymousNotes).toBe(true);
  });

  it("puts every chosen detail on one line, with parents under family", async () => {
    const fixture = VMV1TEST_SYNTHETIC_PROFILES.find(
      ({ firstName, surname }) => firstName === "Aditya" && surname === "Gupta"
    )!;
    const candidate = makeCandidate(author, unit, { ...fixture, isPrivate: true } as object);
    await save(candidate, { biodata: buildSyntheticBiodata(fixture) });
    const ctx = await signInAs(author, unit);
    const { profile } = await viewAsAuthor(ctx, candidate.seekerUniqueId);
    const catalog = extractSelectableShareItems(profile);
    const find = (sectionId: string, label: string) =>
      catalog.sections
        .find((section) => section.id === sectionId)!
        .items.find((candidateItem) => candidateItem.label === label)!;
    expect(
      catalog.sections.find(({ id }) => id === "family")!.items.map(({ label }) => label)
    ).toEqual(["Father", "Mother", "Siblings"]);

    const meta = buildProfileShareMetadata(profile, shareUnit);
    const line = (...items: Parameters<typeof formatShareSecondaryLine>[1] & object) =>
      formatShareSecondaryLine(meta, items);
    const father = find("family", "Father");
    const mother = find("family", "Mother");
    expect(line(father)).toBe("1991-Dec-20 * Father: Rajesh Gupta — Senior Physician");
    expect(
      line(
        find("candidate", "Complexion"),
        find("employment", "Designation"),
        find("education", "Qualification"),
        father,
        mother,
        find("family", "Siblings"),
        { key: "family:empty", section: "family", label: "Uncle", value: "   " }
      )
    ).toBe(
      "1991-Dec-20 * Complexion: Fair * Designation: Vice President - Corporate Finance * Qualification: MBA * Father: Rajesh Gupta — Senior Physician * Mother: Kavita Gupta — Dentist * Siblings: 1 Younger Brother (Architect)"
    );
    // Preferences saved before parents moved to the family section still find them.
    const older = applySharePreferencesToProfile(profile, {
      selectedFields: ["candidate:father", "family:mother's name"],
      selectedPhotoIds: [],
      updatedAt: "2026-12-25T12:00:00.000Z",
    });
    expect(older?.details.map(({ label }) => label)).toEqual(["Father", "Mother"]);
    expect(
      toPortableSharePreferences(
        { details: [find("employment", "Designation")], photoFileIds: [] },
        "2026-12-25T12:00:00.000Z"
      ).selectedFields
    ).toEqual(["employment:designation"]);
  });

  it("sorts family details out of older or untidy biodata, the same way every time", () => {
    const sort = () =>
      normalizeBiodataSections({
        candidateDetails: [
          row("cd_f", "Father", "Suresh Rao — Engineer"),
          row("cd_h", "Height", "5 ft 10 in"),
        ],
        familyDetails: [
          row("fam_sib", "Siblings", "1 Sister"),
          {
            ...row("fam_mom", "", ""),
            relation: "Mother",
            value: { name: "Latha Rao", occupation: "Professor" } as unknown as string,
          },
          row("fam_blank", "Grandfather", "   "),
        ],
      });
    const tidy = sort();
    const pairs = (rows: Array<{ label: string; value: string }>) =>
      rows.map(({ label, value }) => [label, value.trim()]);
    expect(pairs(tidy.candidateDetails)).toEqual([["Height", "5 ft 10 in"]]);
    expect(pairs(tidy.familyDetails)).toEqual([
      ["Siblings", "1 Sister"],
      ["Mother", "Latha Rao — Professor"],
      ["Grandfather", ""],
      ["Father", "Suresh Rao — Engineer"],
    ]);
    expect(sort()).toEqual(tidy);
  });
});
