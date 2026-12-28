import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as unifiedRoute from "@/app/api/units/[unitSlug]/admin/unified-profiles/route";
import * as statusRoute from "@/app/api/units/[unitSlug]/admin/unified-profiles/[profileId]/status/route";
import * as commentsRoute from "@/app/api/units/[unitSlug]/alliances/[allianceId]/comments/route";
import * as commentRoute from "@/app/api/units/[unitSlug]/alliances/[allianceId]/comments/[entryId]/route";
import * as actionRoute from "@/app/api/units/[unitSlug]/alliances/action/route";
import * as matchesRoute from "@/app/api/units/[unitSlug]/matches/route";
import * as photoRoute from "@/app/api/units/[unitSlug]/matches/photos/[candidateProfileId]/[fileId]/route";
import * as primaryRoute from "@/app/api/units/[unitSlug]/seeker/primary-profile/route";
import * as seekersRoute from "@/app/api/units/[unitSlug]/seekers/route";
import * as seekerRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import * as filesRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/route";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { Navbar } from "@/components/layout/Navbar";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { getUnitDataPlane, getVmvControlPlaneStore, resetAllStoresForTesting } from "@/lib/db";
import * as githubStorage from "@/lib/github/github-storage";
import { adminProfilesService } from "@/services/admin-profiles.service";
import { loadOwnProfiles } from "@/services/own-profiles.service";
import { seekerService } from "@/services/seeker.service";
import type { MatchSectionTab } from "@/types/alliance";
import type { SeekerRecord } from "@/types/seeker";
import { callRoute, signIn, signInAs, signOut } from "./helpers/app";
import {
  assignedAdmin,
  makeAllianceView,
  makeCandidate,
  makeCard,
  makeDirectoryProfile,
  makeUnit,
  makeUploadedFile,
  makeUser,
} from "./helpers/fixtures";

vi.stubGlobal("React", React);
vi.mock("next/navigation", () => ({
  usePathname: () => "/alpha/matches",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
}));

const author = makeUser("yv_author");
const other = makeUser("yv_other");
const third = makeUser("yv_third");
const unitAdmin = makeUser("yv_unitadmin");
const vmvAdmin = makeUser("vmv_admin_root");
const unit = makeUnit("alpha", { displayName: "Alpha Community", ...assignedAdmin(unitAdmin) });
const unitProps = { unitSlug: "alpha", unitDisplayName: "Alpha Community" };
const params = { unitSlug: "alpha" };
const api = "/api/units/alpha";
const noCounts = { open: 0, received: 0, sent: 0, contacted: 0, saved: 0, hidden: 0 };

async function listTab(tab: MatchSectionTab): Promise<string[]> {
  const { status, body } = await callRoute(
    matchesRoute.GET,
    `${api}/matches?tab=${tab}&filterMode=all`,
    params
  );
  expect(status).toBe(200);
  return body.items.map((item: { profile: { profileId: string } }) => item.profile.profileId);
}
const act = (action: string, actorProfileId: string, targetProfileId = actorProfileId) =>
  callRoute(actionRoute.POST, `${api}/alliances/action`, params, {
    body: { action, actorProfileId, targetProfileId },
  });
const openPhoto = async (candidateProfileId: string, fileId: string) =>
  (
    await callRoute(photoRoute.GET, `${api}/matches/photos/${candidateProfileId}/${fileId}`, {
      ...params,
      candidateProfileId,
      fileId,
    })
  ).status;
const setStatus = (profileId: string, status: string) =>
  callRoute(
    statusRoute.PATCH,
    `${api}/admin/unified-profiles/${profileId}/status`,
    { ...params, profileId },
    { method: "PATCH", body: { status } }
  );

describe("Members' screens, private profiles and the bureau's dashboard", () => {
  beforeEach(async () => {
    resetAllStoresForTesting();
    vi.stubEnv("YETVAST_VMV_ADMIN_USER_ID", vmvAdmin.yvUserId);
    await getVmvControlPlaneStore().createUnitAtomic(unit);
  });

  afterEach(() => {
    signOut();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("has four sections in the menu, and the account pages under the account button", () => {
    const html = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: author,
        platformRole: "SEEKER",
        activeUnits: [{ unitId: unit.unitId, slug: "alpha", displayName: "Alpha Community" }],
      })
    );
    const menu = html.match(/<nav[\s\S]*?<\/nav>/)![0];
    const labels = [
      ...menu.matchAll(
        /<span[^>]*navTextLabel[^>]*>([^<]+)(?:<span[^>]*>([^<]+)<\/span>)?<\/span>/g
      ),
    ].map(([, text, more]) => text + (more ?? ""));
    expect(labels).toEqual(["Matches", "Contacted", "Saved", "Hidden Profiles"]);
    for (const tab of ["open", "contacted", "saved", "hidden"]) {
      expect(menu).toContain(`href="/alpha/matches?tab=${tab}"`);
    }
    for (const icon of ["heart", "phone-call", "bookmark", "eye-off"]) {
      expect(menu).toContain(`lucide-${icon}`);
    }
    expect(menu).not.toContain("My Profile");

    const account = html.slice(html.indexOf('role="menu"'));
    for (const page of ["profile", "addprofile", "settings"]) {
      expect(account).toContain(`href="/alpha/${page}"`);
    }
  });

  it("shows matches in three tabs, and offers private profiles among the saved ones", () => {
    const card = makeCard();
    const render = (tab: MatchSectionTab, items: Parameters<typeof MatchesClient>[0]["initialData"]["items"]) =>
      renderToStaticMarkup(
        React.createElement(MatchesClient, {
          ...unitProps,
          initialData: {
            tab,
            primaryProfile: tab === "open" ? card : null,
            allOwnProfilesCount: tab === "open" ? 1 : 0,
            defaultFilter: { mode: "all" },
            appliedFilter: { mode: "all" },
            counts: noCounts,
            items,
            totalItems: items.length,
          },
        })
      );
    const open = render("open", []);
    expect(open).toContain('data-testid="matches-filter-btn"');
    expect(open).toContain('data-filter-active="false"');
    expect(open).not.toContain('data-testid="matches-filter-popover"');
    expect(open).not.toContain("add-private-profile-btn");
    const start = open.indexOf('aria-label="Matches sections"');
    const tabs = open.slice(start, open.indexOf("</nav>", start));
    expect(tabs.match(/Open|Received|Sent|Contacted|Saved|Hidden/g)).toEqual(
      expect.arrayContaining(["Open", "Received", "Sent"])
    );
    expect(tabs).not.toMatch(/Contacted|Saved|Hidden/);

    const saved = render("saved", [
      {
        profile: { ...card, fullName: "Private Candidate", visibility: "PRIVATE", isPrivateProfile: true },
        isPrivateProfile: true,
        alliance: makeAllianceView({ recordKind: "PRIVATE_PROFILE", mySaved: true }),
      },
    ]);
    expect(saved).toContain('data-testid="add-private-profile-btn"');
    expect(saved).toContain('href="/alpha/addprofile?mode=private"');
    expect(saved).toContain("Private Candidate");
    expect(saved).not.toContain("Create a profile to start matching");

    const myProfiles = renderToStaticMarkup(
      React.createElement(MyProfilesClient, {
        ...unitProps,
        initialProfiles: [],
        initialPrimaryProfileId: null,
        initialDefaultFilter: null,
      })
    );
    expect(myProfiles).not.toContain("Open Matches");
  });

  it("marks private profiles as private everywhere", () => {
    const form = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: author,
        isPrivateMode: true,
        referenceYear: 2026,
        unitSlug: "alpha",
      })
    );
    expect(form).toMatch(/private/i);

    const view = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: makeCard({ status: "PRIVATE", isPrivateProfile: true, visibility: "PRIVATE" }),
      })
    );
    expect(view).toContain('data-testid="private-profile-badge"');
    expect(view).toContain('data-profile-status="PRIVATE"');
    expect(view).not.toMatch(/>(Not Verified|Verified|Ignored)</);

    const activity = renderToStaticMarkup(
      React.createElement(AllianceActivityPanel, {
        unitSlug: "alpha",
        alliance: makeAllianceView({
          recordKind: "PRIVATE_PROFILE",
          myPrivateEntries: [
            {
              entryId: "c1",
              authorId: author.yvUserId,
              authorProfileId: "p_sample",
              visibility: "PRIVATE",
              eventType: "PRIVATE_COMMENT",
              message: "My private observation",
              createdAt: "2026-12-23T12:00:00.000Z",
            },
          ],
        }),
      })
    );
    expect(activity).toContain("Private Comments");
    expect(activity).toContain("My private observation");
    expect(activity).not.toContain("Shared Event");
  });

  describe("a private profile", () => {
    let mine: SeekerRecord;
    let second: SeekerRecord;
    let bride: SeekerRecord;
    let allianceId: string;
    const seekerParams = () => ({ ...params, seekerUniqueId: mine.seekerUniqueId });
    const comment = (message: string) =>
      callRoute(
        commentsRoute.POST,
        `${api}/alliances/${allianceId}/comments`,
        { ...params, allianceId },
        { body: { message } }
      );
    const changeComment = (entryId: string, method: "PATCH" | "DELETE", message?: string) =>
      callRoute(
        commentRoute[method],
        `${api}/alliances/${allianceId}/comments/${entryId}`,
        { ...params, allianceId, entryId },
        { method, ...(message ? { body: { message } } : {}) }
      );

    beforeEach(async () => {
      const add = async (body: object) => {
        const created = await callRoute(seekersRoute.POST, `${api}/seekers`, params, { body });
        expect(created.status).toBe(201);
        return created.body.seeker as SeekerRecord;
      };
      const meera = {
        profileType: "BRIDE",
        firstName: "Meera",
        surname: "Kapoor",
        dateOfBirth: "1994-05-10",
        timeOfBirth: "09:15",
      };
      await signIn(other, unit);
      bride = await add(meera);
      await signIn(author, unit);
      // The same person may be somebody's private profile: nobody is told about the other one.
      mine = await add({ ...meera, visibility: "PRIVATE" });
      second = await add({
        profileType: "GROOM",
        firstName: "Kabir",
        surname: "Desai",
        dateOfBirth: "1992-11-04",
        visibility: "PRIVATE",
      });
      const [alliance] = await getUnitDataPlane(unit).alliances.listAlliancesForProfile(
        mine.seekerUniqueId
      );
      allianceId = alliance.allianceId;

      vi.spyOn(githubStorage, "fetchGitHubFileContent").mockResolvedValue({
        buffer: Buffer.from([0xff, 0xd8, 0xff]),
        contentType: "image/jpeg",
      });
      const stored = (await getUnitDataPlane(unit).seekers.getSeekerById(mine.seekerUniqueId))!;
      await getUnitDataPlane(unit).seekers.updateSeeker({
        ...stored,
        uploadedFiles: [
          makeUploadedFile(stored, unit, "photo", 1),
          makeUploadedFile(stored, unit, "document", 2, "application/pdf"),
        ],
      });
    });

    it("belongs to its author alone and takes no part in matching", async () => {
      expect(mine).toMatchObject({
        creationSource: "PRIVATE_PROFILE_BY_USER",
        visibility: "PRIVATE",
        status: "PRIVATE",
        ownerUserId: author.yvUserId,
      });
      for (const status of ["NOT_VERIFIED", "IGNORED"] as const) {
        await expect(
          seekerService.updateSeekerModerationStatus(
            mine.seekerUniqueId,
            makeUser("admin", { role: "UNIT_ADMIN" }),
            status,
            undefined,
            unit
          )
        ).rejects.toMatchObject({ status: 404 });
      }
      expect(
        await getUnitDataPlane(unit).alliances.getAllianceById(allianceId)
      ).toMatchObject({
        recordKind: "PRIVATE_PROFILE",
        senderId: author.yvUserId,
        senderProfileId: mine.seekerUniqueId,
        receiverId: "",
        participantUserIds: [author.yvUserId],
        participantProfileIds: [mine.seekerUniqueId],
        sharedEvents: [],
      });

      const own = await loadOwnProfiles(await signInAs(author, unit), unit);
      expect(own).toMatchObject({ profiles: [], primary: null });
      expect(own.privateProfiles).toHaveLength(2);
      const asPrimary = await callRoute(primaryRoute.PATCH, `${api}/seeker/primary-profile`, params, {
        method: "PATCH",
        body: { profileId: mine.seekerUniqueId },
      });
      expect(asPrimary.status).toBeGreaterThanOrEqual(400);
    });

    it("can be unsaved, hidden and shown again without being lost", async () => {
      const [first, last] = [mine.seekerUniqueId, second.seekerUniqueId];
      expect((await listTab("saved")).sort()).toEqual([first, last].sort());

      const unsaved = await act("UNSAVE", last);
      expect(unsaved.body.alliance.mySaved).toBe(false);
      expect(await listTab("saved")).toEqual([first]);

      expect((await act("HIDE", first)).status).toBe(200);
      expect(await listTab("hidden")).toEqual([first]);
      expect((await act("UNHIDE", first)).status).toBe(200);
      expect(await listTab("saved")).toEqual([first]);
      for (const id of [first, last]) {
        expect(await getUnitDataPlane(unit).seekers.getSeekerById(id)).toMatchObject({
          status: "PRIVATE",
          visibility: "PRIVATE",
        });
      }
    });

    it("keeps its author's notes, photos and edits", async () => {
      expect(await openPhoto(mine.seekerUniqueId, "photo")).toBe(200);
      expect(await openPhoto(mine.seekerUniqueId, "document")).toBe(403);

      const first = await comment("First private note");
      const other = await comment("Second private note");
      expect([first.status, other.status]).toEqual([201, 201]);
      const { entryId } = first.body.comment;
      expect((await changeComment(entryId, "PATCH", "First note, edited")).status).toBe(200);
      const removed = await changeComment(other.body.comment.entryId, "DELETE");
      const notes = (entries: Array<{ eventType: string; message: string }>) =>
        entries.filter((entry) => entry.eventType === "PRIVATE_COMMENT").map((entry) => entry.message);
      expect(notes(removed.body.comments)).toEqual(["First note, edited"]);

      const edited = await callRoute(
        seekerRoute.PUT,
        `${api}/seekers/${mine.seekerUniqueId}`,
        seekerParams(),
        {
          method: "PUT",
          body: { biodata: mine.biodata, profileType: "BRIDE", dateOfBirth: "1994-06-12" },
        }
      );
      expect(edited.status).toBe(200);
      const stored = await getUnitDataPlane(unit).alliances.getAllianceById(allianceId);
      expect(notes(stored!.privateEntries)).toEqual(["First note, edited"]);
      expect(stored!.sharedEvents).toEqual([]);
    });

    it("does not exist for anybody else, administrators included", async () => {
      const { entryId } = (await comment("Private")).body.comment;
      const request = (method: "GET" | "PUT") =>
        callRoute(seekerRoute[method], `${api}/seekers/${mine.seekerUniqueId}`, seekerParams(), {
          method,
          ...(method === "PUT" ? { body: { biodata: mine.biodata } } : {}),
        });
      const listFiles = () =>
        callRoute(filesRoute.GET, `${api}/seekers/${mine.seekerUniqueId}/files`, seekerParams());

      await signIn(third, unit);
      const groom = await seekerService.createSeeker(
        third,
        { profileType: "GROOM", firstName: "Dev", surname: "Patel", dateOfBirth: "1990-02-01" },
        { unit }
      );
      expect(await listTab("open")).toEqual([bride.seekerUniqueId]);
      expect(await listTab("saved")).toEqual([]);
      const interest = (target: SeekerRecord) =>
        act("SEND_INTEREST", groom.seekerUniqueId, target.seekerUniqueId);
      expect((await interest(mine)).status).toBe(404);
      expect((await interest(bride)).body.alliance.interestState).toBe("SENT");
      expect((await request("GET")).status).toBe(404);
      expect((await request("PUT")).status).toBe(404);
      expect((await listFiles()).status).toBe(404);
      expect(await openPhoto(mine.seekerUniqueId, "photo")).toBe(404);
      expect((await comment("Hello")).status).toBe(403);
      expect((await changeComment(entryId, "PATCH", "tamper")).status).toBe(403);

      for (const admin of [unitAdmin, vmvAdmin]) {
        await signIn(admin);
        expect((await request("GET")).status).toBe(404);
        expect((await listFiles()).status).toBe(404);
        expect((await setStatus(mine.seekerUniqueId, "VERIFIED")).status).toBe(404);
        const list = await callRoute(unifiedRoute.GET, `${api}/admin/unified-profiles`, params);
        const ids = list.body.profiles.map((item: { profileId: string }) => item.profileId);
        expect(ids.sort()).toEqual([bride.seekerUniqueId, groom.seekerUniqueId].sort());
      }

      await signIn(author, unit);
      const removed = await callRoute(
        seekerRoute.DELETE,
        `${api}/seekers/${second.seekerUniqueId}`,
        { ...params, seekerUniqueId: second.seekerUniqueId },
        { method: "DELETE" }
      );
      expect(removed.status).toBe(200);
      expect(await listTab("saved")).toEqual([mine.seekerUniqueId]);
    });
  });

  it("gives the bureau one list of all its candidates, with counts and statuses", async () => {
    const { seekers, profiles } = getUnitDataPlane(unit);
    const anjali = makeCandidate(other, unit, { firstName: "Anjali", surname: "Verma" });
    await seekers.createSeeker(anjali);
    await seekers.createSeeker(makeCandidate(other, unit, { firstName: "Secret", isPrivate: true }));
    const legacy = makeDirectoryProfile("prof_legacy", unitAdmin, {
      name: "Raghav Joshi",
      status: "VERIFIED",
      creationSource: "UNIT_ADMIN",
      details: [
        { id: "d1", label: "Profile Type", value: "Groom", sortOrder: 1 },
        { id: "d2", label: "Date of Birth", value: "1990-09-20", sortOrder: 2 },
      ],
    });
    await profiles.saveProfile(legacy);

    await signIn(other, unit);
    const refused = await callRoute(unifiedRoute.GET, `${api}/admin/unified-profiles`, params);
    expect(refused.status).toBe(403);

    const { user } = await signInAs(unitAdmin, unit, { asMember: false });
    const asAdmin = { ...user, role: "UNIT_ADMIN" as const };
    const list = (query?: Parameters<typeof adminProfilesService.listUnifiedProfiles>[2]) =>
      adminProfilesService.listUnifiedProfiles(asAdmin, unit, query);
    const all = await list();
    expect(all.counts).toEqual({
      totalProfiles: 2,
      pendingProfiles: 1,
      verifiedProfiles: 1,
      ignoredProfiles: 0,
    });
    expect(all.profiles.map((item) => item.profileName).sort()).toEqual([
      "Anjali Verma",
      "Raghav Joshi",
    ]);
    const ids = (result: typeof all) => result.profiles.map((item) => item.profileId);
    expect(ids(await list({ status: "VERIFIED" }))).toEqual([legacy.profileId]);
    expect(ids(await list({ search: "anjali" }))).toEqual([anjali.seekerUniqueId]);

    const html = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        ...unitProps,
        unitId: unit.unitId,
        initialProfiles: all.profiles,
        initialStats: all.counts,
      })
    );
    expect(html).toContain('data-testid="admin-count-card-ALL"');
    for (const text of ["Total Profiles", "Not Verified", "Verified", "Ignored", "Anjali Verma"]) {
      expect(html).toContain(text);
    }
    expect(html).not.toMatch(/Document Submissions|Seeker Biodata|Secret/);
    const head = html.match(/<thead>[\s\S]*?<\/thead>/)![0];
    expect([...head.matchAll(/<th>([^<]+)<\/th>/g)].map(([, text]) => text)).toEqual([
      "Profile Name",
      "Profile Type",
      "Date of Birth",
      "Owner",
      "Created By",
      "Status",
    ]);

    for (const status of ["VERIFIED", "IGNORED", "NOT_VERIFIED"]) {
      const changed = await setStatus(anjali.seekerUniqueId, status);
      expect(changed.body).toMatchObject({ profile: { status }, counts: { totalProfiles: 2 } });
    }
    const ignored = await setStatus(legacy.profileId, "IGNORED");
    expect(ignored.body.counts.ignoredProfiles).toBe(1);

    const [card] = (await list({ search: "anjali" })).profiles;
    const view = renderToStaticMarkup(
      React.createElement(SeekerProfileView, { profile: card.cardDto, showProfileTypeBadge: true })
    );
    expect(view).toContain("Anjali Verma");
    expect(view).toContain("1995-Jun");
    expect(view).not.toContain("private-profile-badge");
  });
});
