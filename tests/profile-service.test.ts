import { beforeEach, describe, expect, it } from "vitest";
import { getUnitDataPlane, resetAllStoresForTesting } from "@/lib/db";
import { moderationService } from "@/services/moderation.service";
import { profileService } from "@/services/profile.service";
import { makeDirectoryProfile, makeUser } from "./helpers/fixtures";

describe("Records of the older profile directory", () => {
  const alice = makeUser("alice");
  const bob = makeUser("bob");
  const admin = makeUser("admin", { role: "UNIT_ADMIN" });
  const store = () => getUnitDataPlane().profiles;

  beforeEach(async () => {
    resetAllStoresForTesting();
    await store().saveProfile(
      makeDirectoryProfile("ALICE1", alice, {
        name: "Alice Seeker",
        details: [
          { id: "d1", label: "Occupation", value: "Junior Dev", section: "employment", sortOrder: 1 },
        ],
      })
    );
  });

  it("finds a member's own record and nobody else's", async () => {
    expect((await profileService.getOwnProfile(alice))?.name).toBe("Alice Seeker");
    expect(await profileService.getOwnProfile(bob)).toBeNull();
  });

  it("requires a name", async () => {
    for (const name of ["", "   ", undefined, 7]) {
      await expect(profileService.updateProfile("ALICE1", alice, { name })).rejects.toThrow(
        /Profile name is mandatory/
      );
    }
  });

  it("updates name and rows but never identity, owner, status or sections", async () => {
    const updated = await profileService.updateProfile("ALICE1", alice, {
      name: " Alice Senior ",
      details: [
        { id: "d1", label: "Occupation", value: "Senior Dev" },
        { label: "Company", value: "TechCorp" },
        { label: "Empty", value: " " },
        "not a row",
      ],
      ...{ profileId: "OTHER", createdByUserId: "bob", status: "VERIFIED" },
    });

    expect(updated).toMatchObject({
      profileId: "ALICE1",
      name: "Alice Senior",
      createdByUserId: "alice",
      createdAt: "2026-12-01T00:00:00.000Z",
      status: "NOT_VERIFIED",
      details: [
        { id: "d1", label: "Occupation", value: "Senior Dev", section: "employment" },
        { label: "Company", value: "TechCorp" },
      ],
    });
    expect(await store().getProfileById("ALICE1")).toEqual(updated);
  });

  it("lets only the creator and UnitAdmins change or delete a record", async () => {
    await expect(profileService.updateProfile("ALICE1", bob, { name: "X" })).rejects.toThrow(
      /Forbidden/
    );
    await expect(profileService.deleteProfile("ALICE1", bob)).rejects.toThrow(/Forbidden/);

    await profileService.updateProfile("ALICE1", admin, { name: "Corrected" });
    await profileService.deleteProfile("ALICE1", alice);
    expect(await profileService.getOwnProfile(alice)).toBeNull();
    await expect(profileService.updateProfile("ALICE1", alice, { name: "X" })).rejects.toThrow(
      /not found/i
    );
  });

  it("records who changed the status and keeps the tag in step with it", async () => {
    await expect(moderationService.changeStatus("ALICE1", alice, "VERIFIED")).rejects.toThrow(
      /UnitAdmin privileges required/
    );

    const verified = await moderationService.changeStatus(
      "ALICE1",
      admin,
      "VERIFIED",
      "Checked by phone."
    );
    expect(verified.tags).toEqual(["Verified by Admin"]);
    expect(verified.moderationHistory).toMatchObject([
      {
        actorId: "admin",
        fromStatus: "NOT_VERIFIED",
        toStatus: "VERIFIED",
        reason: "Checked by phone.",
      },
    ]);

    const ignored = await moderationService.changeStatus("ALICE1", admin, "IGNORED");
    expect(ignored.tags).toEqual([]);
    expect(ignored.moderationHistory).toHaveLength(2);
    expect(ignored.moderationHistory[0]).toMatchObject({
      fromStatus: "VERIFIED",
      toStatus: "IGNORED",
    });
  });

  it("shows only verified records on the public feed, without contact details", async () => {
    const details = [
      { id: "1", label: "City", value: "Pune" },
      { id: "2", label: "Mobile Number", value: "+91 90000 00001" },
      { id: "3", label: "Notes", value: "call us", section: "contact" as const },
    ];
    await store().saveProfile(
      makeDirectoryProfile("BOB1", bob, { name: "Bob", status: "VERIFIED", details })
    );
    const feed = await store().listPublicProfiles({});
    expect(feed).toMatchObject({ total: 1, totalPages: 1 });
    expect(feed.profiles[0]!.details.map((row) => row.label)).toEqual(["City"]);
    expect((await store().listPublicProfiles({ search: "90000" })).total).toBe(0);
  });
});
