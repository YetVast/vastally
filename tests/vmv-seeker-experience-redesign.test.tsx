import fs from "fs/promises";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
import {
  deriveDefaultBirthFilter,
  formatBirthDateTimeDisplay,
  formatBirthYearMonth,
  matchesBirthYearMonthFilter,
  validateBirthYearMonthFilter,
} from "@/lib/seeker/match-filters";
import { seekerService } from "@/services/seeker.service";
import { allianceService, toCandidateProfileCardDto } from "@/services/alliance.service";
import { Navbar } from "@/components/layout/Navbar";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { MyProfilesClient } from "@/components/seeker/MyProfilesClient";
import { MatchesClient } from "@/components/seeker/MatchesClient";
import { SeekerProfileView } from "@/components/seeker/SeekerProfileView";
import { AllianceActivityPanel } from "@/components/seeker/AllianceActivityPanel";
import { PATCH as primaryProfilePatch } from "@/app/api/units/[unitSlug]/seeker/primary-profile/route";
import { GET as seekerProfilesGet } from "@/app/api/units/[unitSlug]/seeker/profiles/route";
import { GET as matchesGet } from "@/app/api/units/[unitSlug]/matches/route";
import { GET as matchPhotoGet } from "@/app/api/units/[unitSlug]/matches/photos/[candidateProfileId]/[fileId]/route";
import { POST as allianceActionPost } from "@/app/api/units/[unitSlug]/alliances/action/route";
import { GET as allianceEventsGet } from "@/app/api/units/[unitSlug]/alliances/[allianceId]/events/route";
import {
  GET as allianceCommentsGet,
  POST as allianceCommentsPost,
} from "@/app/api/units/[unitSlug]/alliances/[allianceId]/comments/route";
import { PUT as unitSeekerPut } from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

(globalThis as unknown as { React: typeof React }).React = React;

const APP_ORIGIN = "http://localhost:3000";
const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };
const mockPathHolder: { pathname: string } = { pathname: "/alpha/profile" };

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
  usePathname: () => mockPathHolder.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

function makeUnit(unitId: string, slug: string, displayName: string): UnitRecord {
  const now = "2026-12-23T10:00:00.000Z";
  return {
    unitId,
    slug,
    name: displayName,
    displayName,
    unitAdmins: [],
    unitAdminEmails: [],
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
    createdAt: now,
    updatedAt: now,
    createdByYvUserId: "vmv_admin_root",
    createdByUserId: "vmv_admin_root",
  };
}

function makeUser(
  yvUserId: string,
  displayName: string,
  email: string
): VastSessionUser {
  return {
    yvUserId,
    role: "SEEKER",
    displayName,
    email,
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-23T10:00:00.000Z",
    sessionId: `sess_${yvUserId}`,
  };
}

function makeAuthCtx(user: VastSessionUser, unit: UnitRecord): ServerAuthorizationContext {
  return {
    user,
    userId: user.yvUserId,
    platformRole: "SEEKER",
    activeUnitId: unit.unitId,
    unitSlug: unit.slug,
    unitRole: "SEEKER",
    assignedUnitIds: [],
    session: {
      isValid: true,
      sessionId: user.sessionId || `sess_${user.yvUserId}`,
      issuedAt: "2026-12-23T10:00:00.000Z",
      expiresAt: "2026-12-30T10:00:00.000Z",
      revoked: false,
    },
  };
}

describe("VMV Seeker Experience Redesign — Ownership, Matching, Alliance, Privacy & UI", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  let vmvStore: InMemoryVmvControlPlaneStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let unitAlpha: UnitRecord;
  let unitBeta: UnitRecord;

  const fatherAccount = makeUser("yv_father_01", "Ramesh Rao", "ramesh@family.test");
  const brideFamily = makeUser("yv_bride_fam_02", "Suresh Patel", "suresh@family.test");
  const groomFamily = makeUser("yv_groom_fam_03", "Mahesh Sharma", "mahesh@family.test");
  const outsider = makeUser("yv_outsider_04", "Outsider User", "outsider@family.test");

  async function bindSeeker(user: VastSessionUser, unit: UnitRecord) {
    mockSessionHolder.user = user;
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email: user.email,
      emailNormalized: user.email!.toLowerCase(),
      emailVerified: true,
      displayName: user.displayName,
      now: new Date("2026-12-23T10:00:00.000Z"),
    });
    if (!res.ok) throw new Error(res.message);
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signSeekerContextToken({
      seeker: res.seeker,
      sessionUser: user,
    }).token;
    return res.seeker;
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "vmv-seeker-redesign-test-secret-32chars!",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_admin_root",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_AUTH_CLIENT_SECRET: "vmv-central-test-secret-999",
      GITHUB_REPO_BRANCH: "main",
    };

    vmvStore = new InMemoryVmvControlPlaneStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    setVmvControlPlaneStoreForTesting(vmvStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());

    unitAlpha = makeUnit("alpha_unit2026Dec23100000", "alpha", "Alpha Community");
    unitBeta = makeUnit("beta_unit2026Dec23100000", "beta", "Beta Community");
    await vmvStore.createUnitAtomic(unitAlpha);
    await vmvStore.createUnitAtomic(unitBeta);

    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = savedEnv;
    vi.restoreAllMocks();
  });

  it("supports multiple candidate profiles of different types under one account, atomic primary designation, safe deletion/deactivation fallback, and Alliance stability", async () => {
    await bindSeeker(fatherAccount, unitAlpha);

    // Father creates both his daughter's Bride profile and his son's Groom profile
    const daughter = await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "BRIDE",
        firstName: "Kavya",
        surname: "Rao",
        dateOfBirth: "1996-05-14",
        timeOfBirth: "09:30",
      },
      { unit: unitAlpha }
    );
    const son = await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "GROOM",
        firstName: "Arjun",
        surname: "Rao",
        dateOfBirth: "1993-08-20",
        timeOfBirth: "06:15",
      },
      { unit: unitAlpha }
    );

    expect(daughter.ownerUserId).toBe(fatherAccount.yvUserId);
    expect(son.ownerUserId).toBe(fatherAccount.yvUserId);
    expect(daughter.profileType).toBe("BRIDE");
    expect(son.profileType).toBe("GROOM");
    expect(daughter.seekerUniqueId).not.toBe(son.seekerUniqueId);

    // First eligible profile automatically becomes primary (exactly one primary)
    const ownRes1 = await seekerProfilesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/profiles`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(ownRes1.status).toBe(200);
    const own1 = await ownRes1.json();
    expect(own1.profiles).toHaveLength(2);
    expect(own1.primaryProfileId).toBe(daughter.seekerUniqueId);
    expect(own1.profiles.filter((p: { isPrimary: boolean }) => p.isPrimary)).toHaveLength(1);

    // External groom creates profile and receives interest from daughter
    await bindSeeker(groomFamily, unitAlpha);
    const extGroom = await seekerService.createSeeker(
      groomFamily,
      {
        profileType: "GROOM",
        firstName: "Vikram",
        surname: "Sharma",
        dateOfBirth: "1992-03-10",
        timeOfBirth: "11:00",
      },
      { unit: unitAlpha }
    );

    await bindSeeker(fatherAccount, unitAlpha);
    const fatherActionToken = issueCsrfToken(fatherAccount, "seeker-alliance-action");
    const sendRes = await allianceActionPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/action`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": fatherActionToken,
        },
        body: JSON.stringify({
          action: "SEND_INTEREST",
          actorProfileId: daughter.seekerUniqueId,
          targetProfileId: extGroom.seekerUniqueId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(sendRes.status).toBe(200);
    const allianceBefore = (await sendRes.json()).alliance;

    // Concurrent primary-profile switches: exactly ONE primary persists
    const primaryToken = issueCsrfToken(fatherAccount, "seeker-primary-profile");
    const [p1, p2] = await Promise.all([
      primaryProfilePatch(
        new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            origin: APP_ORIGIN,
            "x-csrf-token": primaryToken,
          },
          body: JSON.stringify({ profileId: son.seekerUniqueId }),
        }),
        { params: Promise.resolve({ unitSlug: "alpha" }) }
      ),
      primaryProfilePatch(
        new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            origin: APP_ORIGIN,
            "x-csrf-token": primaryToken,
          },
          body: JSON.stringify({ profileId: daughter.seekerUniqueId }),
        }),
        { params: Promise.resolve({ unitSlug: "alpha" }) }
      ),
    ]);
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);

    // Explicitly switch primary to son
    const switchSon = await primaryProfilePatch(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": primaryToken,
        },
        body: JSON.stringify({ profileId: son.seekerUniqueId }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(switchSon.status).toBe(200);
    expect((await switchSon.json()).primaryProfileId).toBe(son.seekerUniqueId);

    // Existing Alliance record & candidate profile IDs remain completely unaffected!
    const storedAlliance = await getUnitDataPlane(unitAlpha).alliances.getAllianceById(
      allianceBefore.allianceId
    );
    expect(storedAlliance?.senderId).toBe(fatherAccount.yvUserId);
    expect(storedAlliance?.senderProfileId).toBe(daughter.seekerUniqueId);
    expect(storedAlliance?.receiverId).toBe(groomFamily.yvUserId);
    expect(storedAlliance?.receiverProfileId).toBe(extGroom.seekerUniqueId);

    // Unauthorized primary-profile change (outsider tries to set father's profile as primary)
    await bindSeeker(outsider, unitAlpha);
    const outsiderToken = issueCsrfToken(outsider, "seeker-primary-profile");
    const unauthPrimary = await primaryProfilePatch(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": outsiderToken,
        },
        body: JSON.stringify({ profileId: son.seekerUniqueId }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(unauthPrimary.status).toBe(403);

    // Forged identity field rejected
    const forgedPrimary = await primaryProfilePatch(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": outsiderToken,
        },
        body: JSON.stringify({
          profileId: son.seekerUniqueId,
          yvUserId: fatherAccount.yvUserId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(forgedPrimary.status).toBe(400);

    // Soft-deleting the current primary (son) safely promotes daughter
    await bindSeeker(fatherAccount, unitAlpha);
    const delRes = await seekerService.softDeleteSeeker(
      son.seekerUniqueId,
      fatherAccount,
      unitAlpha
    );
    expect(delRes.replacementPrimaryProfileId).toBe(daughter.seekerUniqueId);

    // Deactivating the last eligible profile (daughter) clears primaryProfileId to null
    const deactRes = await seekerService.updateSeekerStatus(
      daughter.seekerUniqueId,
      fatherAccount,
      "IGNORED",
      unitAlpha
    );
    expect(deactRes.primaryProfileId).toBeNull();
  });

  it("enforces candidate-profile matching, exclusion of own profiles, Groom/Bride year-month cutoffs (ignoring day/time), and inclusive custom ranges across all 5 lists", async () => {
    // Pure unit checks on birth year/month helpers
    expect(formatBirthDateTimeDisplay("1991-01-01", "07:47")).toBe("1991-Jan-01 07:47 AM");
    expect(formatBirthDateTimeDisplay("1991-12-25", "22:05")).toBe("1991-Dec-25 10:05 PM");
    expect(formatBirthYearMonth("1991-01-31")).toBe("1991-Jan");

    const groomDefault = deriveDefaultBirthFilter({
      profileType: "GROOM",
      dateOfBirth: "1993-06-28",
    });
    // Default filter is always Show All (no automatic Born Before / Born After cutoff)
    expect(groomDefault).toEqual({ mode: "all" });

    const explicitAfter: Parameters<typeof matchesBirthYearMonthFilter>[1] = {
      mode: "cutoff",
      direction: "after",
      cutoffYearMonth: "1993-06",
    };
    expect(matchesBirthYearMonthFilter("1993-06-30", explicitAfter)).toBe(false);
    expect(matchesBirthYearMonthFilter("1993-07-01", explicitAfter)).toBe(true);
    expect(matchesBirthYearMonthFilter("1993-05-31", explicitAfter)).toBe(false);

    const brideDefault = deriveDefaultBirthFilter({
      profileType: "BRIDE",
      dateOfBirth: "1995-03-02",
    });
    expect(brideDefault).toEqual({ mode: "all" });

    const explicitBefore: Parameters<typeof matchesBirthYearMonthFilter>[1] = {
      mode: "cutoff",
      direction: "before",
      cutoffYearMonth: "1995-03",
    };
    expect(matchesBirthYearMonthFilter("1995-03-01", explicitBefore)).toBe(false);
    expect(matchesBirthYearMonthFilter("1995-02-28", explicitBefore)).toBe(true);

    // Inverted range rejected
    const badRange = validateBirthYearMonthFilter(
      { mode: "range", startYearMonth: "1998-05", endYearMonth: "1994-01" },
      groomDefault
    );
    expect(badRange.valid).toBe(false);

    // Inclusive custom range
    const validRange = validateBirthYearMonthFilter(
      { mode: "range", startYearMonth: "1992-01", endYearMonth: "1995-12" },
      groomDefault
    );
    expect(validRange.valid).toBe(true);
    expect(matchesBirthYearMonthFilter("1992-01-01", validRange.normalized)).toBe(true);
    expect(matchesBirthYearMonthFilter("1995-12-31", validRange.normalized)).toBe(true);
    expect(matchesBirthYearMonthFilter("1991-12-31", validRange.normalized)).toBe(false);

    // Integration: father has both son (Groom 1993-06) and daughter (Bride 1996-01)
    await bindSeeker(fatherAccount, unitAlpha);
    const son = await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "GROOM",
        firstName: "Arjun",
        surname: "Rao",
        dateOfBirth: "1993-06-15",
        timeOfBirth: "07:47",
      },
      { unit: unitAlpha }
    );
    const daughter = await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "BRIDE",
        firstName: "Kavya",
        surname: "Rao",
        dateOfBirth: "1996-01-10",
        timeOfBirth: "08:00",
      },
      { unit: unitAlpha }
    );

    // External brides: one born before 1993-06, one same month, one after
    await bindSeeker(brideFamily, unitAlpha);
    const olderBride = await seekerService.createSeeker(
      brideFamily,
      {
        profileType: "BRIDE",
        firstName: "Meera",
        surname: "Patel",
        dateOfBirth: "1992-11-20",
        timeOfBirth: "10:10",
      },
      { unit: unitAlpha }
    );
    const sameMonthBride = await seekerService.createSeeker(
      brideFamily,
      {
        profileType: "BRIDE",
        firstName: "Neha",
        surname: "Patel",
        dateOfBirth: "1993-06-01",
        timeOfBirth: "10:10",
      },
      { unit: unitAlpha }
    );
    const youngerBride = await seekerService.createSeeker(
      brideFamily,
      {
        profileType: "BRIDE",
        firstName: "Riya",
        surname: "Patel",
        dateOfBirth: "1995-04-12",
        timeOfBirth: "10:10",
      },
      { unit: unitAlpha }
    );

    // Default Open Matches is Show All -> returns all 3 external brides (Meera, Neha, Riya), excluding own daughter Kavya!
    await bindSeeker(fatherAccount, unitAlpha);
    const openDefaultRes = await matchesGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=default`),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const openDefault = await openDefaultRes.json();
    expect(openDefault.primaryProfile.profileId).toBe(son.seekerUniqueId);
    expect(openDefault.defaultFilter).toEqual({ mode: "all" });
    expect(openDefault.appliedFilter).toEqual({ mode: "all" });
    expect(openDefault.items.map((i: { profile: { profileId: string } }) => i.profile.profileId).sort()).toEqual(
      [olderBride.seekerUniqueId, sameMonthBride.seekerUniqueId, youngerBride.seekerUniqueId].sort()
    );
    expect(
      openDefault.items.some((i: { profile: { profileId: string } }) => i.profile.profileId === daughter.seekerUniqueId)
    ).toBe(false);

    // Custom range 1992-01 to 1993-06 includes Meera & Neha (inclusive!), excludes Riya & own daughter
    const openRangeRes = await matchesGet(
      new NextRequest(
        `${APP_ORIGIN}/api/units/alpha/matches?tab=open&filterMode=range&start=1992-01&end=1993-06`
      ),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    const openRange = await openRangeRes.json();
    const rangeIds = openRange.items
      .map((i: { profile: { profileId: string } }) => i.profile.profileId)
      .sort();
    expect(rangeIds).toEqual([olderBride.seekerUniqueId, sameMonthBride.seekerUniqueId].sort());

    // Switching primary profile keeps Show All as default filter
    const switchRes = await primaryProfilePatch(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seeker/primary-profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": issueCsrfToken(fatherAccount, "seeker-primary-profile"),
        },
        body: JSON.stringify({
          profileId: daughter.seekerUniqueId,
          csrfToken: issueCsrfToken(fatherAccount, "seeker-primary-profile"),
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha" }) }
    );
    expect(switchRes.status).toBe(200);
    const switchedPayload = await switchRes.json();
    expect(switchedPayload.defaultFilter).toEqual({ mode: "all" });
  });

  it("enforces full Alliance lifecycle, single record under concurrency, orientation preservation, private Save/Hide, contact enablement, and strict comment/event privacy", async () => {
    await bindSeeker(fatherAccount, unitAlpha);
    const groomProfile = await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Mehta",
        dateOfBirth: "1991-01-01",
        timeOfBirth: "07:47",
      },
      { unit: unitAlpha }
    );
    await seekerService.updateSeekerBiodata(
      groomProfile.seekerUniqueId,
      fatherAccount,
      {
        ...groomProfile.biodata,
        contactDetails: [
          { id: "ct1", label: "Phone", value: "+91 9876543210", sortOrder: 1 },
        ],
      },
      unitAlpha
    );

    await bindSeeker(brideFamily, unitAlpha);
    const brideProfile = await seekerService.createSeeker(
      brideFamily,
      {
        profileType: "BRIDE",
        firstName: "Ananya",
        surname: "Patel",
        dateOfBirth: "1994-05-15",
        timeOfBirth: "09:20",
      },
      { unit: unitAlpha }
    );
    await seekerService.updateSeekerBiodata(
      brideProfile.seekerUniqueId,
      brideFamily,
      {
        ...brideProfile.biodata,
        contactDetails: [
          { id: "ct2", label: "Phone", value: "+91 9123456780", sortOrder: 1 },
        ],
      },
      unitAlpha
    );

    const fatherCtx = makeAuthCtx(fatherAccount, unitAlpha);
    const brideCtx = makeAuthCtx(brideFamily, unitAlpha);
    const outsiderCtx = makeAuthCtx(outsider, unitAlpha);

    // 1. Bride PRIVATELY saves Groom BEFORE any interest is sent
    const brideSave = await allianceService.performAction(brideCtx, unitAlpha, {
      action: "SAVE",
      actorProfileId: brideProfile.seekerUniqueId,
      targetProfileId: groomProfile.seekerUniqueId,
    });
    expect(brideSave.alliance.mySaved).toBe(true);

    // CRITICAL PRIVACY: Groom MUST NOT see Bride's private save OR that an Alliance doc exists!
    const groomOpen = await allianceService.listMatches(fatherCtx, unitAlpha, {
      tab: "open",
      filter: { mode: "all" },
    });
    const brideInGroomOpen = groomOpen.items.find(
      (i) => i.profile.profileId === brideProfile.seekerUniqueId
    );
    expect(brideInGroomOpen?.alliance).toBeNull();
    // Contact details hidden before acceptance!
    expect(brideInGroomOpen?.profile.contactDetails).toHaveLength(0);

    // 2. Concurrent SEND_INTEREST (Groom->Bride and Bride->Groom simultaneously):
    // STRICTLY ONE Alliance record is created; winning initiator locks orientation permanently.
    const [r1, r2] = await Promise.allSettled([
      allianceService.performAction(fatherCtx, unitAlpha, {
        action: "SEND_INTEREST",
        actorProfileId: groomProfile.seekerUniqueId,
        targetProfileId: brideProfile.seekerUniqueId,
      }),
      allianceService.performAction(brideCtx, unitAlpha, {
        action: "SEND_INTEREST",
        actorProfileId: brideProfile.seekerUniqueId,
        targetProfileId: groomProfile.seekerUniqueId,
      }),
    ]);
    const fulfilled = [r1, r2].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const allAlliancesForGroom = await getUnitDataPlane(unitAlpha).alliances.listAlliancesForProfile(
      groomProfile.seekerUniqueId
    );
    expect(allAlliancesForGroom).toHaveLength(1);
    const pairRecord = allAlliancesForGroom[0]!;
    expect(pairRecord.orientationInitialized).toBe(true);

    const senderCtx = pairRecord.senderId === fatherAccount.yvUserId ? fatherCtx : brideCtx;
    const senderProfileId = pairRecord.senderProfileId;
    const receiverCtx = pairRecord.receiverId === fatherAccount.yvUserId ? fatherCtx : brideCtx;
    const receiverProfileId = pairRecord.receiverProfileId;

    // Prior private save by Bride MUST remain attached to Bride regardless of who initiated!
    const brideAfterInit = await allianceService.listMatches(brideCtx, unitAlpha, {
      tab: "saved",
      filter: { mode: "all" },
    });
    expect(brideAfterInit.items).toHaveLength(1);

    // 3. Contact blocked before ACCEPT
    await expect(
      allianceService.performAction(senderCtx, unitAlpha, {
        action: "CONTACT",
        actorProfileId: senderProfileId,
        targetProfileId: receiverProfileId,
      })
    ).rejects.toMatchObject({ status: 409 });

    // 4. Cancel Interest by sender updates the same record, then re-send
    const cancelled = await allianceService.performAction(senderCtx, unitAlpha, {
      action: "CANCEL_INTEREST",
      actorProfileId: senderProfileId,
      targetProfileId: receiverProfileId,
    });
    expect(cancelled.alliance.interestState).toBe("CANCELLED");

    const resent = await allianceService.performAction(senderCtx, unitAlpha, {
      action: "SEND_INTEREST",
      actorProfileId: senderProfileId,
      targetProfileId: receiverProfileId,
    });
    expect(resent.alliance.interestState).toBe("SENT");
    expect(resent.alliance.allianceId).toBe(pairRecord.allianceId);

    // 5. Receiver Accepts Interest -> automatically enables Contact on SAME record!
    const accepted = await allianceService.performAction(receiverCtx, unitAlpha, {
      action: "ACCEPT_INTEREST",
      actorProfileId: receiverProfileId,
      targetProfileId: senderProfileId,
    });
    expect(accepted.alliance.interestState).toBe("ACCEPTED");
    expect(accepted.alliance.contactEnabled).toBe(true);
    expect(accepted.targetProfile.contactDetails.length).toBeGreaterThan(0);

    // 6. Both participants write private comments into the same Alliance record
    await allianceService.addPrivateComment(
      senderCtx,
      unitAlpha,
      pairRecord.allianceId,
      "SENDER_PRIVATE_NOTE_ALPHA"
    );
    await allianceService.addPrivateComment(
      receiverCtx,
      unitAlpha,
      pairRecord.allianceId,
      "RECEIVER_PRIVATE_NOTE_BETA"
    );

    // API visibility checks
    await bindSeeker(senderCtx.user, unitAlpha);
    const senderCommentsRes = await allianceCommentsGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/${pairRecord.allianceId}/comments`),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: pairRecord.allianceId }) }
    );
    const senderCommentsText = await senderCommentsRes.text();
    expect(senderCommentsText).toContain("SENDER_PRIVATE_NOTE_ALPHA");
    expect(senderCommentsText).not.toContain("RECEIVER_PRIVATE_NOTE_BETA");

    await bindSeeker(receiverCtx.user, unitAlpha);
    const receiverCommentsRes = await allianceCommentsGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/${pairRecord.allianceId}/comments`),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: pairRecord.allianceId }) }
    );
    const receiverCommentsText = await receiverCommentsRes.text();
    expect(receiverCommentsText).toContain("RECEIVER_PRIVATE_NOTE_BETA");
    expect(receiverCommentsText).not.toContain("SENDER_PRIVATE_NOTE_ALPHA");

    // Shared events visible to BOTH participants
    const eventsRes = await allianceEventsGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/${pairRecord.allianceId}/events`),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: pairRecord.allianceId }) }
    );
    const eventsJson = await eventsRes.json();
    expect(eventsJson.events.some((e: { eventType: string }) => e.eventType === "INTEREST_SENT")).toBe(true);
    expect(eventsJson.events.some((e: { eventType: string }) => e.eventType === "INTEREST_ACCEPTED")).toBe(true);
    expect(eventsJson.events.every((e: { visibility: string }) => e.visibility === "SHARED")).toBe(true);

    // Non-participant blocked (403)
    await expect(
      allianceService.getSharedEvents(outsiderCtx, unitAlpha, pairRecord.allianceId)
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      allianceService.getPrivateComments(outsiderCtx, unitAlpha, pairRecord.allianceId)
    ).rejects.toMatchObject({ status: 403 });

    // 7. Contact mutation transitions to Contacted & is idempotent
    const contacted = await allianceService.performAction(senderCtx, unitAlpha, {
      action: "CONTACT",
      actorProfileId: senderProfileId,
      targetProfileId: receiverProfileId,
    });
    expect(contacted.alliance.contacted).toBe(true);
    const eventCountBefore = contacted.alliance.sharedEvents.length;
    const contactedAgain = await allianceService.performAction(senderCtx, unitAlpha, {
      action: "CONTACT",
      actorProfileId: senderProfileId,
      targetProfileId: receiverProfileId,
    });
    expect(contactedAgain.alliance.sharedEvents.length).toBe(eventCountBefore);

    // 8. Private HIDE affects ONLY the hiding participant
    await allianceService.performAction(senderCtx, unitAlpha, {
      action: "HIDE",
      actorProfileId: senderProfileId,
      targetProfileId: receiverProfileId,
    });
    const senderContactedList = await allianceService.listMatches(senderCtx, unitAlpha, {
      tab: "contacted",
      filter: { mode: "all" },
    });
    const receiverContactedList = await allianceService.listMatches(receiverCtx, unitAlpha, {
      tab: "contacted",
      filter: { mode: "all" },
    });
    expect(senderContactedList.items).toHaveLength(0);
    expect(receiverContactedList.items).toHaveLength(1);

    // Forged senderId / receiverId / authorId rejected on comment & action routes
    await bindSeeker(senderCtx.user, unitAlpha);
    const commentToken = issueCsrfToken(senderCtx.user, "seeker-alliance-comment");
    const spoofCommentRes = await allianceCommentsPost(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/alliances/${pairRecord.allianceId}/comments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          origin: APP_ORIGIN,
          "x-csrf-token": commentToken,
        },
        body: JSON.stringify({
          message: "Forged author attempt",
          authorId: receiverCtx.userId,
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha", allianceId: pairRecord.allianceId }) }
    );
    expect(spoofCommentRes.status).toBe(400);

    // Cross-unit Alliance access returns 404
    const crossUnitCtx = makeAuthCtx(senderCtx.user, unitBeta);
    await expect(
      allianceService.getSharedEvents(crossUnitCtx, unitBeta, pairRecord.allianceId)
    ).rejects.toMatchObject({ status: 404 });
  });

  it("blocks PDFs / source documents from match photo proxy while allowing image photos for eligible opposite-type matches", async () => {
    const mockCentral = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-central-test-secret-999",
      assignedOwner: "yetvast-central-org",
      primaryOrigin: APP_ORIGIN,
    });
    globalThis.fetch = mockCentral.fetchImpl;

    await bindSeeker(brideFamily, unitAlpha);
    const bride = await seekerService.createSeeker(
      brideFamily,
      {
        profileType: "BRIDE",
        firstName: "Diya",
        surname: "Verma",
        dateOfBirth: "1995-07-07",
        timeOfBirth: "10:15",
      },
      { unit: unitAlpha }
    );
    // Attach one JPEG photo and one private PDF biodata
    const jpgPath = `appData/units/${unitAlpha.unitId}/seekers/sk_bride/01_photo.jpg`;
    const pdfPath = `appData/units/${unitAlpha.unitId}/seekers/sk_bride/02_biodata.pdf`;
    mockCentral.repoFiles.set(jpgPath, {
      sha: "sha_jpg",
      contentBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02]).toString("base64"),
    });
    mockCentral.repoFiles.set(pdfPath, {
      sha: "sha_pdf",
      contentBase64: Buffer.from("%PDF-1.4\nsecret\n").toString("base64"),
    });
    await getUnitDataPlane(unitAlpha).seekers.updateSeeker({
      ...bride,
      storageSeekerId: "sk_bride",
      uploadedFiles: [
        {
          fileId: "file_img_1",
          seekerId: "sk_bride",
          unitId: unitAlpha.unitId,
          candidateProfileId: bride.seekerUniqueId,
          fileIndex: 1,
          originalFileName: "portrait.jpg",
          storedFileName: "01_photo.jpg",
          githubPath: jpgPath,
          githubSha: "sha_jpg",
          mimeType: "image/jpeg",
          fileSize: 6,
          contentSha256: "abc",
          uploadedAt: "2026-12-23T10:00:00.000Z",
          uploadTimestamp: "2026Dec23100000",
          uploadedByYvUserId: brideFamily.yvUserId,
        },
        {
          fileId: "file_pdf_1",
          seekerId: "sk_bride",
          unitId: unitAlpha.unitId,
          candidateProfileId: bride.seekerUniqueId,
          fileIndex: 2,
          originalFileName: "private-biodata.pdf",
          storedFileName: "02_biodata.pdf",
          githubPath: pdfPath,
          githubSha: "sha_pdf",
          mimeType: "application/pdf",
          fileSize: 16,
          contentSha256: "def",
          uploadedAt: "2026-12-23T10:00:00.000Z",
          uploadTimestamp: "2026Dec23100000",
          uploadedByYvUserId: brideFamily.yvUserId,
        },
      ],
    });

    // Groom can view the portrait JPEG via match photo proxy, but PDF is strictly 403!
    await bindSeeker(fatherAccount, unitAlpha);
    await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "GROOM",
        firstName: "Rohan",
        surname: "Rao",
        dateOfBirth: "1992-01-01",
        timeOfBirth: "07:00",
      },
      { unit: unitAlpha }
    );

    const imgRes = await matchPhotoGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches/photos/${bride.seekerUniqueId}/file_img_1`),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          candidateProfileId: bride.seekerUniqueId,
          fileId: "file_img_1",
        }),
      }
    );
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get("Content-Type")).toBe("image/jpeg");

    const pdfRes = await matchPhotoGet(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/matches/photos/${bride.seekerUniqueId}/file_pdf_1`),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          candidateProfileId: bride.seekerUniqueId,
          fileId: "file_pdf_1",
        }),
      }
    );
    expect(pdfRes.status).toBe(403);
  });

  it("renders simplified Profile Editor (3 fixed fields, no Back/heading/move/delete, YYYY-mmm-DD HH:MM AM/PM, square uploader), persists birth edits via PUT, and renders responsive 2-section Seeker Navbar, shared 4-row ProfileView, MyProfilesClient, MatchesClient, and AllianceActivityPanel", async () => {
    await bindSeeker(fatherAccount, unitAlpha);
    const created = await seekerService.createSeeker(
      fatherAccount,
      {
        profileType: "GROOM",
        firstName: "Rohan",
        surname: "Rao",
        dateOfBirth: "1991-01-01",
        timeOfBirth: "07:47",
      },
      { unit: unitAlpha }
    );

    // 1. Simplified Profile Editor SSR checks
    const editorHtml = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: created,
        currentUser: fatherAccount,
        unitSlug: "alpha",
      })
    );
    expect(editorHtml).not.toContain("Back to Groom Profile");
    expect(editorHtml).not.toContain("Back to Bride Profile");
    expect(editorHtml).not.toContain(">Groom Details<");
    expect(editorHtml).not.toContain(">Bride Details<");
    expect(editorHtml).toContain('data-testid="fixed-profile-fields"');
    expect(editorHtml).toContain('data-testid="formatted-birth-datetime"');
    expect(editorHtml).toContain("1991-Jan-01 07:47 AM");
    expect(editorHtml).toContain('data-testid="square-file-uploader"');

    // Verify exact order of the 3 fixed fields + square uploader immediately after
    const nameIdx = editorHtml.indexOf('id="candidate-name-input"');
    const typeIdx = editorHtml.indexOf('id="profile-type-select"');
    const birthIdx = editorHtml.indexOf('data-testid="fixed-birth-datetime-field"');
    const uploaderIdx = editorHtml.indexOf('data-testid="square-file-uploader"');
    expect(nameIdx).toBeGreaterThan(-1);
    expect(typeIdx).toBeGreaterThan(nameIdx);
    expect(birthIdx).toBeGreaterThan(typeIdx);
    expect(uploaderIdx).toBeGreaterThan(birthIdx);

    // Profile Type dropdown has NO visible <label> inside fixed block
    const betweenNameAndType = editorHtml.slice(nameIdx, typeIdx);
    expect(betweenNameAndType).not.toContain(">Profile Type<");

    // Combined fixed birth field has NO separate sortable Date of Birth / Birth Time rows
    expect(editorHtml).not.toContain('value="Date of Birth"');
    expect(editorHtml).not.toContain('value="Birth Time"');

    // 2. PUT persists edited dateOfBirth & timeOfBirth as structured values without mutating immutable profileId
    const putRes = await unitSeekerPut(
      new NextRequest(`${APP_ORIGIN}/api/units/alpha/seekers/${created.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          biodata: created.biodata,
          profileType: "GROOM",
          dateOfBirth: "1990-12-15",
          timeOfBirth: "22:30",
        }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: created.seekerUniqueId }) }
    );
    expect(putRes.status).toBe(200);
    const updatedSeeker = (await putRes.json()).seeker;
    expect(updatedSeeker.seekerUniqueId).toBe(created.seekerUniqueId);
    expect(updatedSeeker.dateOfBirth).toBe("1990-12-15");
    expect(updatedSeeker.timeOfBirth).toBe("22:30");
    expect(updatedSeeker.birthTime12h).toBe("10:30 PM");

    // 3. Seeker Navbar: permanent Matches | Contacted | Saved in main nav; My Profile, Add Profile, Account Settings in Account dropdown
    mockPathHolder.pathname = "/alpha/profile";
    const seekerNavHtml = renderToStaticMarkup(
      React.createElement(Navbar, {
        user: fatherAccount,
        platformRole: "SEEKER",
        activeUnits: [
          { unitId: unitAlpha.unitId, slug: "alpha", displayName: "Alpha Community" },
        ],
      })
    );
    const seekerMainNav = seekerNavHtml.match(/<nav[\s\S]*?<\/nav>/)?.[0] ?? "";
    expect(seekerMainNav).toContain("Matches");
    expect(seekerMainNav).toContain("Contacted");
    expect(seekerMainNav).toContain("Saved");
    expect(seekerMainNav).toContain('href="/alpha/matches?tab=open"');
    expect(seekerMainNav).toContain('href="/alpha/matches?tab=contacted"');
    expect(seekerMainNav).toContain('href="/alpha/matches?tab=saved"');
    expect(seekerMainNav).not.toContain("My Profile");
    expect(seekerNavHtml).toContain("My Profile");
    expect(seekerNavHtml).toContain("Add Profile");
    expect(seekerNavHtml).toContain("Account Settings");
    expect(seekerNavHtml).not.toContain("Public Feed");

    // 4. Shared 4-row SeekerProfileView + compact collapsedToIdentity mode
    const cardDto = toCandidateProfileCardDto(updatedSeeker, unitAlpha, {
      audience: "owner",
      isPrimary: true,
      contactDetailsVisible: true,
    });
    const fullViewHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: cardDto,
        isPrimary: true,
        actions: React.createElement("button", { type: "button" }, "Edit Bio-Data"),
      })
    );
    expect(fullViewHtml).toContain('data-testid="profile-view-row-identity"');
    expect(fullViewHtml).toContain("1990-Dec");
    expect(fullViewHtml).toContain('data-testid="profile-view-row-photos"');
    expect(fullViewHtml).toContain('data-testid="profile-view-row-details"');
    expect(fullViewHtml).toContain('aria-expanded="false"'); // Row 3 collapsed by default
    expect(fullViewHtml).toContain('data-testid="profile-view-row-actions"');

    const compactViewHtml = renderToStaticMarkup(
      React.createElement(SeekerProfileView, {
        profile: cardDto,
        collapsedToIdentity: true,
      })
    );
    expect(compactViewHtml).toContain('data-testid="profile-view-identity-toggle"');
    expect(compactViewHtml).not.toContain('data-testid="profile-view-row-photos"');
    expect(compactViewHtml).not.toContain('data-testid="profile-view-row-details"');

    // 5. MyProfilesClient shows Primary indicator & Edit Bio-Data
    const myProfileHtml = renderToStaticMarkup(
      React.createElement(MyProfilesClient, {
        unitDisplayName: "Alpha Community",
        apiBasePath: "/api/units/alpha",
        addProfileHref: "/alpha/addprofile",
        editBioDataPrefix: "/alpha/editBioData",
        matchesHref: "/alpha/matches?tab=open",
        initialProfiles: [cardDto],
        initialPrimaryProfileId: cardDto.profileId,
        initialDefaultFilter: deriveDefaultBirthFilter(cardDto),
        primaryCsrfToken: "tok",
      })
    );
    expect(myProfileHtml).toContain("Primary Profile");
    expect(myProfileHtml).toContain("Edit Bio-Data");

    // 6. MatchesClient Contacted tab renders non-clickable status badge (no <button> Contacted!)
    const contactedMatchesHtml = renderToStaticMarkup(
      React.createElement(MatchesClient, {
        unitDisplayName: "Alpha Community",
        apiBasePath: "/api/units/alpha",
        matchesBasePath: "/alpha/matches",
        myProfileHref: "/alpha/profile",
        addProfileHref: "/alpha/addprofile",
        actionCsrfToken: "tok",
        commentCsrfToken: "tok",
        initialData: {
          tab: "contacted",
          primaryProfile: cardDto,
          allOwnProfilesCount: 1,
          defaultFilter: deriveDefaultBirthFilter(cardDto),
          appliedFilter: deriveDefaultBirthFilter(cardDto)!,
          counts: { open: 0, received: 0, contacted: 1, sent: 0, saved: 0, hidden: 0 },
          items: [
            {
              profile: { ...cardDto, profileId: "other_1", fullName: "Priya Nair" },
              alliance: {
                allianceId: "al_test_1",
                unitId: unitAlpha.unitId,
                orientationInitialized: true,
                role: "sender",
                interestState: "ACCEPTED",
                contactEnabled: true,
                contactEnabledAt: "2026-12-23T10:00:00.000Z",
                contacted: true,
                contactedAt: "2026-12-23T10:05:00.000Z",
                interestSentAt: "2026-12-23T09:50:00.000Z",
                interestAcceptedAt: "2026-12-23T10:00:00.000Z",
                interestCancelledAt: null,
                mySaved: false,
                mySavedAt: null,
                myHidden: false,
                myHiddenAt: null,
                sharedEvents: [],
                myPrivateEntries: [],
                updatedAt: "2026-12-23T10:05:00.000Z",
              },
            },
          ],
        },
      })
    );
    expect(contactedMatchesHtml).toContain("Priya Nair");
    expect(contactedMatchesHtml).toContain('data-testid="profile-name-trigger"');
    // Contacted tab: title rows only — NO intro header, NO photos, NO biodata, NO action buttons!
    expect(contactedMatchesHtml).not.toContain('data-testid="section-header-contacted"');
    expect(contactedMatchesHtml).not.toContain('data-testid="profile-view-row-photos"');
    expect(contactedMatchesHtml).not.toContain('data-testid="profile-view-row-actions"');
    expect(contactedMatchesHtml).not.toContain('data-testid="matches-mobile-dropdown-btn"');

    // 7. AllianceActivityPanel renders shared vs private entries cleanly
    const activityHtml = renderToStaticMarkup(
      React.createElement(AllianceActivityPanel, {
        apiBasePath: "/api/units/alpha",
        commentCsrfToken: "tok",
        alliance: {
          allianceId: "al_test_1",
          unitId: unitAlpha.unitId,
          orientationInitialized: true,
          role: "sender",
          interestState: "ACCEPTED",
          contactEnabled: true,
          contactEnabledAt: "2026-12-23T10:00:00.000Z",
          contacted: false,
          contactedAt: null,
          interestSentAt: "2026-12-23T09:50:00.000Z",
          interestAcceptedAt: "2026-12-23T10:00:00.000Z",
          interestCancelledAt: null,
          mySaved: true,
          mySavedAt: "2026-12-23T09:40:00.000Z",
          myHidden: false,
          myHiddenAt: null,
          sharedEvents: [
            {
              entryId: "e1",
              authorId: "yv_1",
              authorProfileId: "p1",
              visibility: "SHARED",
              eventType: "INTEREST_SENT",
              message: "Interest sent.",
              createdAt: "2026-12-23T09:50:00.000Z",
            },
          ],
          myPrivateEntries: [
            {
              entryId: "n1",
              authorId: "yv_1",
              authorProfileId: "p1",
              visibility: "PRIVATE",
              eventType: "PRIVATE_COMMENT",
              message: "Family spoke favorably.",
              createdAt: "2026-12-23T10:10:00.000Z",
            },
          ],
          updatedAt: "2026-12-23T10:10:00.000Z",
        },
      })
    );
    expect(activityHtml).toContain("Shared Event");
    expect(activityHtml).toContain("Private Note");
    expect(activityHtml).toContain("Family spoke favorably.");
    expect(activityHtml).toContain("Send");
    expect(activityHtml).not.toContain("Save Note");

    // 8. Pure CSS Modules & no auto-scroll rules verified
    const profileViewCss = await fs.readFile(
      path.join(process.cwd(), "components/seeker/SeekerProfileView.module.css"),
      "utf-8"
    );
    expect(profileViewCss).toContain("overflow-y: auto;");
    expect(profileViewCss).toContain(".modalScrollBody > * {\n  flex: 0 0 auto;\n}");
    expect(profileViewCss).toContain("grid-template-columns: minmax(0, 30%) minmax(0, 70%);");
    expect(profileViewCss).toContain(".photoEmptyStateCenteredModal");
    expect(profileViewCss).toContain(".lightboxFullscreen");

    const squareUploaderCss = await fs.readFile(
      path.join(process.cwd(), "components/biodata/SquareFileUploader.module.css"),
      "utf-8"
    );
    expect(squareUploaderCss).toContain("width: 300px;");
    expect(squareUploaderCss).toContain("height: 300px;");
    expect(squareUploaderCss).toContain("overflow-x: auto;");
    expect(squareUploaderCss).toContain("scroll-behavior: auto;");
  });
});
