import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as commentsRoute from "@/app/api/units/[unitSlug]/alliances/[allianceId]/comments/route";
import * as actionRoute from "@/app/api/units/[unitSlug]/alliances/action/route";
import * as matchesRoute from "@/app/api/units/[unitSlug]/matches/route";
import * as photoRoute from "@/app/api/units/[unitSlug]/matches/photos/[candidateProfileId]/[fileId]/route";
import * as primaryRoute from "@/app/api/units/[unitSlug]/seeker/primary-profile/route";
import * as seekerRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { getUnitDataPlane, getVmvControlPlaneStore, resetAllStoresForTesting } from "@/lib/db";
import * as githubStorage from "@/lib/github/github-storage";
import {
  deriveDefaultBirthFilter,
  formatBirthDateTimeDisplay,
  formatBirthYearMonth,
  matchesBirthYearMonthFilter,
  validateBirthYearMonthFilter,
} from "@/lib/seeker/match-filters";
import { toCandidateProfileCardDto } from "@/lib/seeker/profile-card";
import { allianceService } from "@/services/alliance.service";
import { listMatches } from "@/services/matches.service";
import { getOwnProfileCards, loadOwnProfiles } from "@/services/own-profiles.service";
import { seekerService } from "@/services/seeker.service";
import type { AllianceActionType, MatchSectionTab } from "@/types/alliance";
import type { SeekerRecord } from "@/types/seeker";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import { callRoute, signIn, signInAs, signOut } from "./helpers/app";
import {
  makeAllianceView,
  makeCandidate,
  makeCard,
  makeUnit,
  makeUploadedFile,
  makeUser,
} from "./helpers/fixtures";

vi.stubGlobal("React", React);
vi.mock("next/navigation", () => ({
  usePathname: () => "/alpha/profile",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

const father = makeUser("yv_father", { displayName: "Ramesh Rao" });
const brideFamily = makeUser("yv_bride_family");
const groomFamily = makeUser("yv_groom_family");
const outsider = makeUser("yv_outsider");
const unit = makeUnit("alpha", { displayName: "Alpha Community" });
const otherUnit = makeUnit("beta");
const unitProps = { unitSlug: "alpha", unitDisplayName: "Alpha Community" };
const params = { unitSlug: "alpha" };
const api = "/api/units/alpha";

const PHONE = "+91 9876543210";

async function add(
  user: VastSessionUser,
  profileType: "BRIDE" | "GROOM",
  firstName: string,
  dateOfBirth: string,
  overrides: Partial<SeekerRecord> = {}
) {
  const candidate = makeCandidate(user, unit, { profileType, firstName, dateOfBirth, ...overrides });
  candidate.biodata.contactDetails = [
    { id: "phone", label: "Phone", value: PHONE, sortOrder: 1 },
  ];
  await getUnitDataPlane(unit).seekers.createSeeker(candidate);
  return candidate;
}
const id = (seeker: SeekerRecord) => seeker.seekerUniqueId;
const setPrimary = (profileId: string, more: object = {}) =>
  callRoute(primaryRoute.PATCH, `${api}/seeker/primary-profile`, params, {
    method: "PATCH",
    body: { profileId, ...more },
  });
const act = (
  ctx: ServerAuthorizationContext,
  action: AllianceActionType,
  actor: SeekerRecord,
  target: SeekerRecord
) =>
  allianceService.performAction(ctx, unit, {
    action,
    actorProfileId: id(actor),
    targetProfileId: id(target),
  });

describe("Finding matches for a family's candidates", () => {
  beforeEach(async () => {
    resetAllStoresForTesting();
    vi.stubEnv("YETVAST_VMV_ADMIN_USER_ID", "vmv_admin_root");
    for (const item of [unit, otherUnit]) await getVmvControlPlaneStore().createUnitAtomic(item);
  });

  afterEach(() => {
    signOut();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("lets one account look after several candidates, always with one primary", async () => {
    const daughter = await add(father, "BRIDE", "Kavya", "1996-05-14", {
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    const son = await add(father, "GROOM", "Arjun", "1993-08-20", {
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    const groom = await add(groomFamily, "GROOM", "Vikram", "1992-03-10");
    await signIn(groomFamily, unit);
    const ctx = await signInAs(father, unit);
    const own = await getOwnProfileCards(ctx, unit);
    expect(own.profiles).toHaveLength(2);
    expect(own.primaryProfileId).toBe(id(daughter));
    expect(own.profiles.filter((profile) => profile.isPrimary)).toHaveLength(1);

    const { alliance } = await act(ctx, "SEND_INTEREST", daughter, groom);
    const switched = await Promise.all([setPrimary(id(son)), setPrimary(id(daughter))]);
    expect(switched.map((result) => result.status)).toEqual([200, 200]);
    expect((await setPrimary(id(son))).body.primaryProfileId).toBe(id(son));
    // Interest already sent stays with the candidate it was sent for.
    expect(await getUnitDataPlane(unit).alliances.getAllianceById(alliance.allianceId)).toMatchObject({
      senderId: father.yvUserId,
      senderProfileId: id(daughter),
      receiverId: groomFamily.yvUserId,
      receiverProfileId: id(groom),
    });

    await signIn(outsider, unit);
    expect((await setPrimary(id(son))).status).toBe(403);
    expect((await setPrimary(id(son), { yvUserId: father.yvUserId })).status).toBe(400);

    const removed = await seekerService.deleteSeeker(id(son), father, unit);
    expect(removed.replacementPrimaryProfileId).toBe(id(daughter));
    await seekerService.updateSeekerModerationStatus(
      id(daughter),
      makeUser("admin", { role: "UNIT_ADMIN" }),
      "IGNORED",
      undefined,
      unit
    );
    expect((await loadOwnProfiles(ctx, unit)).primary).toBeNull();
  });

  it("filters by birth year and month, and starts with everybody", () => {
    expect(formatBirthDateTimeDisplay("1991-01-01", "07:47")).toBe("1991-Jan-01 07:47 AM");
    expect(formatBirthDateTimeDisplay("1991-12-25", "22:05")).toBe("1991-Dec-25 10:05 PM");
    expect(formatBirthYearMonth("1991-01-31")).toBe("1991-Jan");
    const everybody = deriveDefaultBirthFilter({ profileType: "GROOM", dateOfBirth: "1993-06-28" });
    expect(everybody).toEqual({ mode: "all" });

    const cutoff = (direction: "before" | "after", dateOfBirth: string) =>
      matchesBirthYearMonthFilter(dateOfBirth, {
        mode: "cutoff",
        direction,
        cutoffYearMonth: "1993-06",
      });
    expect(["1993-05-31", "1993-06-30", "1993-07-01"].map((date) => cutoff("after", date))).toEqual([
      false,
      false,
      true,
    ]);
    expect(["1993-05-31", "1993-06-01"].map((date) => cutoff("before", date))).toEqual([true, false]);

    const range = (startYearMonth: string, endYearMonth: string) =>
      validateBirthYearMonthFilter({ mode: "range", startYearMonth, endYearMonth }, everybody);
    expect(range("1998-05", "1994-01").valid).toBe(false);
    const { valid, normalized } = range("1992-01", "1995-12");
    expect(valid).toBe(true);
    expect(
      ["1991-12-31", "1992-01-01", "1995-12-31"].map((date) =>
        matchesBirthYearMonthFilter(date, normalized)
      )
    ).toEqual([false, true, true]);
  });

  it("offers candidates of the other type from other families only", async () => {
    const son = await add(father, "GROOM", "Arjun", "1993-06-15", {
      createdAt: "2026-12-01T00:00:00.000Z",
    });
    const daughter = await add(father, "BRIDE", "Kavya", "1996-01-10", {
      createdAt: "2026-12-02T00:00:00.000Z",
    });
    const meera = await add(brideFamily, "BRIDE", "Meera", "1992-11-20");
    const neha = await add(brideFamily, "BRIDE", "Neha", "1993-06-01");
    const riya = await add(brideFamily, "BRIDE", "Riya", "1995-04-12");
    await signIn(father, unit);
    const open = async (query: string) =>
      (await callRoute(matchesRoute.GET, `${api}/matches?tab=open&${query}`, params)).body;
    const ids = (result: { items: Array<{ profile: { profileId: string } }> }) =>
      result.items.map((item) => item.profile.profileId).sort();

    const everybody = await open("filterMode=default");
    expect(everybody).toMatchObject({
      primaryProfile: { profileId: id(son) },
      defaultFilter: { mode: "all" },
      appliedFilter: { mode: "all" },
      totalItems: 3,
    });
    expect(ids(everybody)).toEqual([id(meera), id(neha), id(riya)].sort());
    const range = await open("filterMode=range&start=1992-01&end=1993-06");
    expect(ids(range)).toEqual([id(meera), id(neha)].sort());

    // Other families learn the month of birth, not the day, and no contact details.
    const answer = JSON.stringify(everybody.items);
    expect(answer).toContain("1992-11");
    expect(answer).not.toContain("1992-11-20");
    expect(answer).not.toContain(PHONE);

    expect((await setPrimary(id(daughter))).body.defaultFilter).toEqual({ mode: "all" });
  });

  it("goes from interest to contact, with private notes kept apart", async () => {
    const groom = await add(father, "GROOM", "Aarav", "1991-01-01");
    const bride = await add(brideFamily, "BRIDE", "Ananya", "1994-05-15");
    const groomCtx = await signInAs(father, unit);
    const brideCtx = await signInAs(brideFamily, unit);
    const list = (ctx: ServerAuthorizationContext, tab: MatchSectionTab) =>
      listMatches(ctx, unit, { tab, filter: { mode: "all" } });

    // Saving is private: the other family sees neither the save nor that anything exists.
    expect((await act(brideCtx, "SAVE", bride, groom)).alliance.mySaved).toBe(true);
    const [offered] = (await list(groomCtx, "open")).items;
    expect(offered.profile).toMatchObject({ profileId: id(bride), contactDetails: [] });
    expect(offered.alliance).toBeNull();

    // Both press "Send interest" in the same moment: one record, and one of them wins.
    const attempts = await Promise.allSettled([
      act(groomCtx, "SEND_INTEREST", groom, bride),
      act(brideCtx, "SEND_INTEREST", bride, groom),
    ]);
    expect(attempts.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    const { alliances } = getUnitDataPlane(unit);
    const records = await alliances.listAlliancesForProfile(id(groom));
    expect(records).toHaveLength(1);
    const { allianceId, senderProfileId } = records[0];
    const groomSent = senderProfileId === id(groom);
    const [senderCtx, sender, receiverCtx, receiver] = groomSent
      ? [groomCtx, groom, brideCtx, bride]
      : [brideCtx, bride, groomCtx, groom];
    expect((await list(brideCtx, "saved")).items).toHaveLength(1);

    await expect(act(senderCtx, "CONTACT", sender, receiver)).rejects.toMatchObject({ status: 409 });
    const cancelled = await act(senderCtx, "CANCEL_INTEREST", sender, receiver);
    expect(cancelled.alliance.interestState).toBe("CANCELLED");
    const again = await act(senderCtx, "SEND_INTEREST", sender, receiver);
    expect(again.alliance).toMatchObject({ allianceId, interestState: "SENT" });
    const accepted = await act(receiverCtx, "ACCEPT_INTEREST", receiver, sender);
    expect(accepted.alliance).toMatchObject({ interestState: "ACCEPTED", contactEnabled: true });
    expect(accepted.targetProfile.contactDetails[0].value).toBe(PHONE);

    const comment = (ctx: ServerAuthorizationContext, message: string) =>
      allianceService.addPrivateComment(ctx, unit, allianceId, message);
    const sendersView = await comment(senderCtx, "NOTE_OF_SENDER");
    const receiversView = await comment(receiverCtx, "NOTE_OF_RECEIVER");
    expect(JSON.stringify(sendersView)).toContain("NOTE_OF_SENDER");
    expect(JSON.stringify(receiversView)).toContain("NOTE_OF_RECEIVER");
    expect(JSON.stringify(receiversView)).not.toContain("NOTE_OF_SENDER");
    for (const { alliance } of [sendersView, receiversView]) {
      expect(alliance.sharedEvents.map((event) => event.eventType)).toEqual(
        expect.arrayContaining(["INTEREST_SENT", "INTEREST_ACCEPTED"])
      );
      expect(alliance.sharedEvents.every((event) => event.visibility === "SHARED")).toBe(true);
    }

    const contacted = await act(senderCtx, "CONTACT", sender, receiver);
    expect(contacted.alliance.contacted).toBe(true);
    const twice = await act(senderCtx, "CONTACT", sender, receiver);
    expect(twice.alliance.sharedEvents).toHaveLength(contacted.alliance.sharedEvents.length);
    await act(senderCtx, "HIDE", sender, receiver);
    expect((await list(senderCtx, "contacted")).items).toHaveLength(0);
    expect((await list(receiverCtx, "contacted")).items).toHaveLength(1);

    // Strangers and other bureaus get nowhere, and nobody can write in somebody else's name.
    const strangerCtx = await signInAs(outsider, unit);
    await expect(comment(strangerCtx, "Hello")).rejects.toMatchObject({ status: 403 });
    await expect(
      allianceService.addPrivateComment(senderCtx, otherUnit, allianceId, "Hello")
    ).rejects.toMatchObject({ status: 404 });
    await signIn(senderCtx.user, unit);
    const forgedComment = await callRoute(
      commentsRoute.POST,
      `${api}/alliances/${allianceId}/comments`,
      { ...params, allianceId },
      { body: { message: "Forged", authorId: receiverCtx.userId } }
    );
    expect(forgedComment.status).toBe(400);
    const forgedAction = await callRoute(actionRoute.POST, `${api}/alliances/action`, params, {
      body: {
        action: "HIDE",
        actorProfileId: id(sender),
        targetProfileId: id(receiver),
        senderId: receiverCtx.userId,
      },
    });
    expect(forgedAction.status).toBe(400);
  });

  it("shows other families photos, never documents", async () => {
    const bride = makeCandidate(brideFamily, unit, { firstName: "Diya" });
    bride.uploadedFiles = [
      makeUploadedFile(bride, unit, "photo", 1),
      makeUploadedFile(bride, unit, "document", 2, "application/pdf"),
    ];
    await getUnitDataPlane(unit).seekers.createSeeker(bride);
    await add(father, "GROOM", "Rohan", "1992-01-01");
    vi.spyOn(githubStorage, "fetchGitHubFileContent").mockResolvedValue({
      buffer: Buffer.from([0xff, 0xd8, 0xff]),
      contentType: "image/jpeg",
    });
    await signIn(father, unit);
    const open = (fileId: string) =>
      callRoute(photoRoute.GET, `${api}/matches/photos/${id(bride)}/${fileId}`, {
        ...params,
        candidateProfileId: id(bride),
        fileId,
      });
    const photo = await open("photo");
    expect(photo.status).toBe(200);
    expect(photo.response.headers.get("content-type")).toBe("image/jpeg");
    expect((await open("document")).status).toBe(403);
  });

  it("edits a candidate with three fixed fields above the rest", async () => {
    const groom = await add(father, "GROOM", "Rohan", "1991-01-01", { timeOfBirth: "07:47" });
    await signIn(father, unit);
    const html = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: groom,
        currentUser: father,
        unitSlug: "alpha",
      })
    );
    expect(html).toContain("1991-Jan-01 07:47 AM");
    const order = [
      'data-testid="fixed-profile-fields"',
      'id="candidate-name-input"',
      'id="profile-type-select"',
      'data-testid="fixed-birth-datetime-field"',
      'data-testid="square-file-uploader"',
    ].map((text) => html.indexOf(text));
    expect(order[0]).toBeGreaterThan(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const text of ["Back to", ">Groom Details<", 'value="Date of Birth"', 'value="Birth Time"']) {
      expect(html).not.toContain(text);
    }

    const saved = await callRoute(
      seekerRoute.PUT,
      `${api}/seekers/${id(groom)}`,
      { ...params, seekerUniqueId: id(groom) },
      {
        method: "PUT",
        body: {
          biodata: groom.biodata,
          profileType: "GROOM",
          dateOfBirth: "1990-12-15",
          timeOfBirth: "22:30",
        },
      }
    );
    expect(saved.status).toBe(200);
    expect(saved.body.seeker).toMatchObject({
      seekerUniqueId: id(groom),
      dateOfBirth: "1990-12-15",
      timeOfBirth: "22:30",
      birthTime12h: "10:30 PM",
    });
  });

  it("shows a candidate in rows that open one by one", async () => {
    const groom = await add(father, "GROOM", "Rohan", "1990-12-15");
    const card = toCandidateProfileCardDto(groom, unit, {
      audience: "owner",
      isPrimary: true,
      contactDetailsVisible: true,
    });
    const full = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: card,
        isPrimary: true,
        actions: React.createElement("button", { type: "button" }, "Edit Bio-Data"),
      })
    );
    for (const text of [
      'data-testid="profile-view-row-identity"',
      "1990-Dec",
      'data-testid="profile-view-row-photos"',
      'data-testid="profile-view-row-details"',
      'aria-expanded="false"',
      'data-testid="profile-view-row-actions"',
    ]) {
      expect(full).toContain(text);
    }
    const compact = renderToStaticMarkup(
      React.createElement(SeekerProfileView, { profile: card, collapsedToIdentity: true })
    );
    expect(compact).toContain('data-testid="profile-view-identity-toggle"');
    expect(compact).not.toMatch(/profile-view-row-(photos|details)/);

    const myProfiles = renderToStaticMarkup(
      React.createElement(MyProfilesClient, {
        ...unitProps,
        initialProfiles: [card],
        initialPrimaryProfileId: card.profileId,
        initialDefaultFilter: { mode: "all" },
      })
    );
    expect(myProfiles).toContain("Primary Profile");
    expect(myProfiles).toContain("Edit Bio-Data");
  });

  it("lists contacted candidates by name only, and tells shared from private entries", () => {
    const contacted = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        ...unitProps,
        initialData: {
          tab: "contacted",
          primaryProfile: makeCard(),
          allOwnProfilesCount: 1,
          defaultFilter: { mode: "all" },
          appliedFilter: { mode: "all" },
          counts: { open: 0, received: 0, contacted: 1, sent: 0, saved: 0, hidden: 0 },
          totalItems: 1,
          items: [
            {
              profile: makeCard({ profileId: "other_1", fullName: "Priya Nair" }),
              alliance: makeAllianceView({
                interestState: "ACCEPTED",
                contactEnabled: true,
                contacted: true,
              }),
            },
          ],
        },
      })
    );
    expect(contacted).toContain("Priya Nair");
    expect(contacted).toContain('data-testid="profile-name-trigger"');
    expect(contacted).not.toMatch(/section-header-contacted|profile-view-row-(photos|actions)/);

    const entry = { authorId: "yv_1", authorProfileId: "p1", createdAt: "2026-12-23T09:50:00.000Z" };
    const activity = renderToStaticMarkup(
      React.createElement(AllianceActivityPanel, {
        unitSlug: "alpha",
        alliance: makeAllianceView({
          interestState: "ACCEPTED",
          contactEnabled: true,
          sharedEvents: [
            {
              ...entry,
              entryId: "e1",
              visibility: "SHARED",
              eventType: "INTEREST_SENT",
              message: "Interest sent.",
            },
          ],
          myPrivateEntries: [
            {
              ...entry,
              entryId: "n1",
              visibility: "PRIVATE",
              eventType: "PRIVATE_COMMENT",
              message: "Family spoke favorably.",
            },
          ],
        }),
      })
    );
    for (const text of ["Shared Event", "Private Note", "Family spoke favorably.", "Send"]) {
      expect(activity).toContain(text);
    }
  });

  it("keeps the profile window and the uploader the size they were designed for", () => {
    const css = (file: string) =>
      fs.readFileSync(path.resolve("components", `${file}.module.css`), "utf-8");
    for (const rule of [
      "overflow-y: auto;",
      "grid-template-columns: minmax(0, 30%) minmax(0, 70%);",
      ".photoEmptyStateCenteredModal",
      ".lightboxFullscreen",
    ]) {
      expect(css("seeker/SeekerProfileView")).toContain(rule);
    }
    for (const rule of ["width: 300px;", "height: 300px;", "overflow-x: auto;"]) {
      expect(css("biodata/SquareFileUploader")).toContain(rule);
    }
  });
});
