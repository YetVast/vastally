import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as seekersRoute from "@/app/api/units/[unitSlug]/seekers/route";
import * as seekerRoute from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import AddProfilePage from "@/app/[unitSlug]/addprofile/page";
import EditBioDataPage from "@/app/[unitSlug]/editBioData/[seekerUniqueId]/page";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { getUnitDataPlane, resetAllStoresForTesting } from "@/lib/db";
import { HttpError } from "@/lib/errors";
import {
  getBirthDateBounds,
  parse24HourTo12HourParts,
  to24HourFrom12HourParts,
  validateAddProfileInput,
} from "@/lib/seeker/profile";
import { seekerService } from "@/services/seeker.service";
import type { CreateSeekerRecordInput } from "@/types/seeker";
import { callRoute, signIn, signOut } from "./helpers/app";
import { LEGACY_UNIT, makeUser } from "./helpers/fixtures";

vi.stubGlobal("React", React);
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  usePathname: () => "/vastalliance/addprofile",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const params = { unitSlug: "vastalliance" };
const unit = LEGACY_UNIT;
const today = new Date(2026, 11, 11);

const bride: Partial<CreateSeekerRecordInput> = {
  profileType: "BRIDE",
  firstName: "Riya",
  surname: "Patel",
  dateOfBirth: "1991-01-01",
  timeOfBirth: "07:47",
};

describe("Adding a profile and editing its biodata", () => {
  const admin = makeUser("yv_admin_1", { role: "UNIT_ADMIN", email: "admin@yetvast.com" });
  const memberA = makeUser("yv_seeker_a", { displayName: "Riya Patel", email: "riya@gmail.com" });
  const memberB = makeUser("yv_seeker_b", { email: "other@gmail.com" });

  const create = (body: object) =>
    callRoute(seekersRoute.POST, "/api/units/vastalliance/seekers", params, { body });

  beforeEach(() => {
    vi.stubEnv("YETVAST_VMV_ADMIN_USER_ID", admin.yvUserId);
    resetAllStoresForTesting();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    signOut();
  });

  it("converts between the 12-hour picker and stored 24-hour times", () => {
    for (const [time, hour12, minute, meridiem] of [
      ["07:47", "07", "47", "AM"],
      ["22:43", "10", "43", "PM"],
      ["00:00", "12", "00", "AM"],
      ["12:00", "12", "00", "PM"],
      ["", "", "", "AM"],
    ] as const) {
      expect(parse24HourTo12HourParts(time)).toEqual({ hour12, minute, meridiem });
      expect(to24HourFrom12HourParts(hour12, minute, meridiem)).toBe(time);
    }
  });

  it("accepts births from 15 August 1947, 10:43 PM, up to 18 years ago for brides and 21 for grooms", () => {
    expect(getBirthDateBounds(today, "BRIDE")).toMatchObject({
      minDate: "1947-08-15",
      maxDate: "2008-01-01",
    });
    expect(getBirthDateBounds(today, "GROOM").maxDate).toBe("2005-01-01");
    expect(getBirthDateBounds(new Date(2030, 0, 1)).maxDate).toBe("2012-01-01");

    const check = (dateOfBirth: string, timeOfBirth: string, profileType = "BRIDE") =>
      validateAddProfileInput(
        { ...bride, profileType: profileType as "BRIDE", dateOfBirth, timeOfBirth },
        { requireSeekerEmail: false, referenceDate: today }
      ).errors;

    expect(check("1947-08-15", "22:43")).toEqual({});
    expect(check("1947-08-15", "22:42").timeOfBirth).toMatch(/10:43 PM/);
    expect(check("1947-08-14", "23:59").dateOfBirth).toMatch(/August 15, 1947/);
    expect(check("2008-01-01", "00:00")).toEqual({});
    expect(check("2008-01-01", "23:59")).toEqual({});
    expect(check("2008-01-02", "00:00").dateOfBirth).toMatch(/January 1, 2008/);
    expect(check("2005-01-01", "23:59", "GROOM")).toEqual({});
    expect(check("2005-01-02", "00:00", "GROOM").dateOfBirth).toMatch(/at least 21/);
  });

  it("allows an unknown birth time, but not half of one, and names every missing field", () => {
    const check = (input: Partial<CreateSeekerRecordInput>) =>
      validateAddProfileInput(input, { requireSeekerEmail: true, referenceDate: today });
    const withEmail = { ...bride, seekerEmail: "family@example.com" };

    expect(check({ ...withEmail, timeOfBirth: "" }).isValid).toBe(true);
    expect(check({ ...withEmail, timeOfBirth: "07:?" }).errors.timeOfBirth).toMatch(/both/);
    expect(check({ ...withEmail, dateOfBirth: "" }).errors.dateOfBirth).toMatch(/required/);
    expect(
      Object.keys(check({ ...bride, profileType: undefined, firstName: "123", surname: "", seekerEmail: "x" }).errors).sort()
    ).toEqual(["firstName", "profileType", "seekerEmail", "surname"]);
  });

  it("refuses a second profile with the same name and birth date, even when both arrive at once", async () => {
    await getUnitDataPlane(unit).config.saveConfig({
      id: "vastalliance_config",
      displayName: unit.displayName,
      adminContactPhone: "+91 9876543210",
      updatedAt: today.toISOString(),
      updatedBy: admin.yvUserId,
    });
    const results = await Promise.allSettled([
      seekerService.createSeeker(memberA, { ...bride, firstName: "  Riya  ", surname: "Patel " }, { unit }),
      seekerService.createSeeker(
        memberB,
        { ...bride, firstName: "riya", surname: "  PATEL", timeOfBirth: "09:15" },
        { unit }
      ),
    ]);
    const saved = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
    const refused = results.flatMap((result) => (result.status === "rejected" ? [result.reason] : []));
    expect(saved).toHaveLength(1);
    expect(refused).toHaveLength(1);

    // A member learns whom to call, but not which profile it is.
    expect(refused[0]).toBeInstanceOf(HttpError);
    expect(refused[0]).toMatchObject({ status: 409, details: { adminContactPhone: "+91 9876543210" } });
    expect(refused[0].details).not.toHaveProperty("existingSeekerId");

    await signIn(admin);
    const forAdmin = await create({ ...bride, firstName: "RIYA", seekerEmail: "another@example.com" });
    expect(forAdmin.status).toBe(409);
    expect(forAdmin.body).toMatchObject({
      code: "DUPLICATE_SEEKER_NAME",
      existingSeekerId: saved[0].seekerUniqueId,
    });

    // Somebody else with the same name is welcome.
    const namesake = await create({
      ...bride,
      dateOfBirth: "1993-04-04",
      seekerEmail: "another@example.com",
    });
    expect(namesake.status).toBe(201);
    expect(namesake.body.seeker.seekerUniqueId).not.toBe(saved[0].seekerUniqueId);
  });

  it("takes the owner from the session, whatever the request claims, and gives out random IDs", async () => {
    expect((await create(bride)).status).toBe(401);

    await signIn(memberA, unit);
    const own = await create({ ...bride, role: "ADMIN", seekerEmail: "victim@example.com" });
    expect(own.status).toBe(201);
    expect(own.body.seeker).toMatchObject({
      creationSource: "MATCH_SEEKER",
      ownerUserId: memberA.yvUserId,
      ownerEmail: memberA.email,
      createdByUserId: memberA.yvUserId,
      tags: [],
    });

    await signIn(admin);
    const forFamily = await create({
      profileType: "GROOM",
      firstName: "Vikram",
      surname: "Rao",
      dateOfBirth: "1992-06-15",
      timeOfBirth: "14:30",
      seekerEmail: "  Vikram.Rao@Gmail.com ",
    });
    expect(forFamily.status).toBe(201);
    expect(forFamily.body.seeker).toMatchObject({
      creationSource: "ADMIN",
      createdByUserId: admin.yvUserId,
      ownerUserId: null,
      ownerEmail: "vikram.rao@gmail.com",
      tags: ["Added by Admin"],
    });
    expect(forFamily.body.seeker.seekerUniqueId).toMatch(/^VM[0-9A-Z]{12}$/);
    expect(forFamily.body.seeker.seekerUniqueId).not.toMatch(/VIKRAM|1992/);
  });

  it("opens a profile for its family and the bureau only", async () => {
    const candidate = await seekerService.createSeeker(
      admin,
      { ...bride, firstName: "Meera", surname: "Joshi", seekerEmail: memberA.email! },
      { unit }
    );
    const { seekerUniqueId } = candidate;
    const editPage = async () =>
      renderToStaticMarkup(
        await EditBioDataPage({ params: Promise.resolve({ ...params, seekerUniqueId }) })
      );
    const api = (biodata?: object) =>
      callRoute(
        biodata ? seekerRoute.PUT : seekerRoute.GET,
        `/api/units/vastalliance/seekers/${seekerUniqueId}`,
        { ...params, seekerUniqueId },
        biodata ? { method: "PUT", body: { biodata } } : {}
      );

    await expect(
      AddProfilePage({ params: Promise.resolve(params), searchParams: Promise.resolve({}) })
    ).rejects.toThrow(/NEXT_REDIRECT/);
    await expect(editPage()).rejects.toThrow(/NEXT_REDIRECT/);

    await signIn(memberB, unit);
    expect((await api()).status).toBe(403);
    expect((await api(candidate.biodata)).status).toBe(403);
    const refused = await editPage();
    expect(refused).toContain("Unauthorized Access");
    expect(refused).not.toContain("Meera Joshi");

    // The same address, but Yet Vast never verified that it is theirs.
    const impostor = makeUser("impostor", { email: memberA.email, emailVerified: false });
    await expect(
      seekerService.getSeekerForEdit(seekerUniqueId, impostor, unit)
    ).rejects.toMatchObject({ status: 403 });

    await signIn(memberA, unit);
    const opened = await editPage();
    for (const text of ["Save Bio-Data", "Meera Joshi", seekerUniqueId]) {
      expect(opened).toContain(text);
    }
    const linked = await getUnitDataPlane(unit).seekers.getSeekerById(seekerUniqueId);
    expect(linked?.ownerUserId).toBe(memberA.yvUserId);

    const biodata = {
      ...candidate.biodata,
      contactDetails: [{ id: "c1", label: "WhatsApp", value: "9876543210", sortOrder: 1 }],
    };
    const saved = await api(biodata);
    expect(saved.status).toBe(200);
    expect(saved.body.seeker.biodata.contactDetails).toHaveLength(1);
    expect(saved.body.seeker.details).toContainEqual(expect.objectContaining({ label: "WhatsApp" }));

    await signIn(admin);
    expect((await api(biodata)).status).toBe(200);
  });

  it("shows bureau staff the dashboard with an Add Profile button", () => {
    const html = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        unitId: unit.unitId,
        unitSlug: unit.slug,
        unitDisplayName: unit.displayName,
        initialProfiles: [],
        initialStats: { totalProfiles: 0, pendingProfiles: 0, verifiedProfiles: 0, ignoredProfiles: 0 },
      })
    );
    for (const text of [
      'data-testid="unitadmin-unified-table"',
      "Add Profile",
      "Total Profiles",
      "Not Verified",
      "Verified",
      "Ignored",
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain("Seeker ID");
  });

  it("asks for a type first, then for details, with nothing made up in advance", () => {
    const form = (user: typeof admin, props: Partial<React.ComponentProps<typeof AddProfileForm>> = {}) =>
      renderToStaticMarkup(
        React.createElement(AddProfileForm, {
          currentUser: user,
          unitSlug: unit.slug,
          referenceYear: 2026,
          ...props,
        })
      );

    const start = form(admin);
    expect(start).toContain("Add Profile as UnitAdmin");
    for (const text of ["Bride&#x27;s Profile", "Groom&#x27;s Profile", "bride-default.jpg", "groom-default.jpg"]) {
      expect(start).toContain(text);
    }
    expect(start).not.toContain('type="file"');

    const customPicture = "/api/units/vastalliance/config/image?slot=bride&v=1";
    const chosen = form(admin, { initialBrideImageUrl: customPicture, initialProfileType: "BRIDE" });
    for (const text of [
      'data-testid="selected-profile-type-bar"',
      "Change",
      "config/image?slot=bride",
      "time of birth</legend>",
      ">AM<",
      ">PM<",
      "Email address",
    ]) {
      expect(chosen).toContain(text);
    }
    expect(chosen).not.toContain("Groom&#x27;s Profile");
    expect(chosen).not.toContain("1991");

    const reopened = form(admin, { initialProfileType: "BRIDE", initialTypePickerOpen: true });
    expect(reopened).toContain('data-testid="manual-direction-BRIDE" data-selected="true"');
    expect(reopened).toContain('data-testid="manual-direction-GROOM" data-selected="false"');
    expect(reopened).toContain("Bride’s Initial Details");

    const forMember = form(memberA, { initialProfileType: "GROOM" });
    expect(forMember).toContain("Groom’s Initial Details");
    expect(forMember).not.toContain("as UnitAdmin");
    expect(forMember).not.toContain('name="email"');

    // The words the bureau uses internally never appear.
    for (const html of [start, chosen, reopened, forMember]) {
      expect(html).not.toMatch(/\b(seeker|candidate)\b/i);
    }
  });

  it("shows the bureau's contact details in its settings", () => {
    const html = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "edit",
        actorRole: "UNIT_ADMIN",
        submitApiUrl: "/api/unitadmin/units/vastalliance",
        backHref: "/unitadmin",
        initialUnit: {
          ...unit,
          unitAdminEmails: ["unitadmin@yetvast.com"],
          unitAdminPhone: "+91 9876543210",
        },
      })
    );
    for (const text of ["UnitAdmin Phone Number", "+91 9876543210", "unitadmin@yetvast.com"]) {
      expect(html).toContain(text);
    }
  });

  it("opens the biodata editor with the details that were entered", async () => {
    const candidate = await seekerService.createSeeker(
      admin,
      { ...bride, profileType: "GROOM", firstName: "Rohan", surname: "Sharma", seekerEmail: "r@example.com" },
      { unit }
    );
    const html = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: candidate,
        currentUser: admin,
        unitSlug: unit.slug,
      })
    );
    for (const text of [
      "Save Bio-Data",
      "Upload Photos / Bio-Data",
      "Groom Name",
      'id="profile-type-select"',
      "Employment Details",
      "Education Details",
      "Family Details",
      "Contact Details",
      'value="Rohan Sharma"',
      'value="1991-01-01"',
      'value="07:47"',
      "1991-Jan-01 07:47 AM",
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('value="Gender"');
    expect(html).not.toContain("Candidate Details");
  });
});
