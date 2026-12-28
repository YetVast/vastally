import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as act } from "@/app/api/units/[unitSlug]/alliances/action/route";
import { GET as listRequests } from "@/app/api/units/[unitSlug]/admin/contact-requests/route";
import { PATCH as answerRequest } from "@/app/api/units/[unitSlug]/admin/contact-requests/[requestId]/route";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { getUnitDataPlane, getVmvControlPlaneStore, resetAllStoresForTesting } from "@/lib/db";
import { describeMatchAction, getContactState } from "@/lib/seeker/match-actions";
import type { MatchesResponseDto } from "@/types/alliance";
import { callRoute, signIn } from "./helpers/app";
import {
  assignedAdmin,
  makeAllianceView,
  makeCandidate,
  makeCard,
  makeUnit,
  makeUser,
} from "./helpers/fixtures";

(globalThis as unknown as { React: typeof React }).React = React;

const admin = makeUser("yv_admin", { role: "UNIT_ADMIN" });
const member = makeUser("yv_member");
const unit = makeUnit("alpha", assignedAdmin(admin));
const PHONE = "+91 98450 12345";

vi.mock("next/navigation", () => ({
  usePathname: () => "/alpha/matches",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

const params = { unitSlug: unit.slug };
const adminPath = `/api/units/${unit.slug}/admin/contact-requests`;
const answer = (requestId: string, decision: string) =>
  callRoute(answerRequest, `${adminPath}/${requestId}`, { ...params, requestId }, {
    method: "PATCH",
    body: { decision },
  });

describe("Asking the bureau for the contact details of a candidate without a family account", () => {
  const groom = makeCandidate(member, unit, { profileType: "GROOM", dateOfBirth: "1992-04-10" });
  const base = makeCandidate(admin, unit, { firstName: "Kavya", dateOfBirth: "1996-02-01" });
  const bride = {
    ...base,
    ownerUserId: null,
    ownerEmail: null,
    biodata: {
      ...base.biodata,
      contactDetails: [{ id: "c1", label: "Phone", value: PHONE, sortOrder: 1 }],
    },
  };

  const askForContact = async () => {
    await signIn(member, unit);
    return callRoute(act, `/api/units/${unit.slug}/alliances/action`, params, {
      body: {
        action: "CONTACT",
        actorProfileId: groom.seekerUniqueId,
        targetProfileId: bride.seekerUniqueId,
      },
    });
  };

  beforeEach(async () => {
    resetAllStoresForTesting();
    await getVmvControlPlaneStore().createUnitAtomic(unit);
    const { seekers } = getUnitDataPlane(unit);
    await seekers.createSeeker(groom);
    await seekers.createSeeker(bride);
  });

  it("shows the number to the member only after an admin of the bureau shares it", async () => {
    const asked = await askForContact();
    expect(asked.status).toBe(200);
    expect(JSON.stringify(asked.body)).not.toContain(PHONE);
    expect(getContactState(asked.body.targetProfile, asked.body.alliance)).toBe("requested");

    // The member cannot read or answer the bureau's list.
    const requestId = asked.body.alliance.allianceId;
    expect((await callRoute(listRequests, adminPath, params)).status).toBe(403);
    expect((await answer(requestId, "SHARE")).status).toBe(403);

    await signIn(admin);
    const { status, body } = await callRoute(listRequests, adminPath, params);
    expect(status).toBe(200);
    expect(body.requests).toMatchObject([
      { requestId, candidate: { profileId: bride.seekerUniqueId } },
    ]);
    expect((await answer(requestId, "MAYBE")).status).toBe(400);
    expect((await answer(requestId, "SHARE")).status).toBe(200);
    expect((await callRoute(listRequests, adminPath, params)).body.requests).toEqual([]);

    const shared = await askForContact();
    expect(shared.body.targetProfile.contactDetails).toMatchObject([{ value: PHONE }]);
    expect(getContactState(shared.body.targetProfile, shared.body.alliance)).toBe("contacted");
  });

  it("keeps the number private when the bureau declines, and lets the member ask again", async () => {
    const asked = await askForContact();
    await signIn(admin);
    expect((await answer(asked.body.alliance.allianceId, "DECLINE")).status).toBe(200);
    expect((await callRoute(listRequests, adminPath, params)).body.requests).toEqual([]);
    const again = await askForContact();
    expect(again.status).toBe(200);
    expect(JSON.stringify(again.body)).not.toContain(PHONE);
  });
});

describe("What a member is told about contact details", () => {
  const unlinked = makeCard({ hasLinkedAccount: false, hasAvailableContactInfo: true });
  const linked = makeCard({ hasLinkedAccount: true });

  it("knows when they can be asked for", () => {
    expect(getContactState(unlinked, null)).toBe("available");
    expect(getContactState({ ...unlinked, hasAvailableContactInfo: false }, null)).toBe("unavailable");
    expect(getContactState({ ...unlinked, isPrivateProfile: true }, null)).toBe("unavailable");
    expect(getContactState(unlinked, makeAllianceView({ contacted: true }))).toBe("requested");
    expect(getContactState(linked, null)).toBe("unavailable");
    expect(getContactState(linked, makeAllianceView({ contactEnabled: true }))).toBe("available");
    expect(
      getContactState(linked, makeAllianceView({ contactEnabled: true, contacted: true }))
    ).toBe("contacted");
  });

  it("says who decides", () => {
    expect(describeMatchAction("CONTACT", unlinked).question).toContain("the bureau decides");
    expect(describeMatchAction("CONTACT", linked).question).toContain("unlock");
    const windowFor = (contactState: "available" | "requested") =>
      renderToStaticMarkup(
        <ProfileViewModal
          profile={unlinked}
          onClose={() => {}}
          defaultContactOpen
          contactState={contactState}
          onContactOptionClick={contactState === "available" ? () => {} : undefined}
        />
      );
    expect(windowFor("available")).toContain("Ask for Contact");
    expect(windowFor("requested")).toContain("The bureau has been asked");
    expect(windowFor("requested")).not.toContain("Ask for Contact");
  });
});

describe("Long lists of matches", () => {
  const render = (totalItems: number) => {
    const data: MatchesResponseDto = {
      tab: "open",
      primaryProfile: makeCard({ profileId: "mine" }),
      allOwnProfilesCount: 1,
      defaultFilter: null,
      appliedFilter: { mode: "all" } as MatchesResponseDto["appliedFilter"],
      items: [{ profile: makeCard({ fullName: "Kavya Rao" }), alliance: null }],
      totalItems,
      counts: { open: totalItems, received: 0, sent: 0, contacted: 0, saved: 0, hidden: 0 },
    };
    return renderToStaticMarkup(
      <MatchesClient unitSlug="alpha" unitDisplayName="Alpha" initialData={data} />
    );
  };

  it("offers the rest when the server holds back more than it sent", () => {
    expect(render(63)).toContain("Show More (62 more)");
    expect(render(1)).not.toContain("Show More");
  });
});
