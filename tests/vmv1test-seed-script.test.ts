import { beforeEach, describe, expect, it } from "vitest";
import {
  getUnitDataPlane,
  resetAllStoresForTesting,
  setVmvControlPlaneStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import {
  buildSyntheticBiodata,
  getExpectedBaseSeekerId,
  isOwnedByVmv1TestSeed,
  parseConfiguredTestOwners,
  SYNTHETIC_TEST_DATA_TAG,
  VMV1TEST_SEED_BATCH_TAG,
  VMV1TEST_SYNTHETIC_PROFILES,
} from "@/lib/test-data/vmv1test-synthetic-profiles";
import { seekerService } from "@/services/seeker.service";
import { allianceService } from "@/services/alliance.service";
import { runSeedCli } from "@/scripts/seed-vmv-test-data-cli";
import type { UnitRecord } from "@/types/vmv";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";

function buildTestUnit(): UnitRecord {
  const now = "2026-12-01T00:00:00.000Z";
  return {
    unitId: "vmv1test_unit2026Dec01000000",
    slug: "vmv1test",
    name: "VMV 1 Test",
    displayName: "VMV 1 Test",
    unitAdmins: [],
    unitAdminEmails: [],
    activeUnitAdminUserIds: [],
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
    createdAt: now,
    updatedAt: now,
    createdByYvUserId: "real-admin-uid",
    createdByUserId: "real-admin-uid",
  };
}

describe("vmv1test synthetic test data seed script", () => {
  beforeEach(() => {
    resetAllStoresForTesting();
    delete process.env.VMV_TEST_OWNER_ACCOUNTS;
  });

  it("defines 20 unique, valid synthetic profiles with balanced types, statuses, and completeness", () => {
    expect(VMV1TEST_SYNTHETIC_PROFILES).toHaveLength(20);

    const names = new Set<string>();
    const ids = new Set<string>();
    const idemKeys = new Set<string>();

    let brides = 0;
    let grooms = 0;
    let verified = 0;
    let pending = 0;
    let ignored = 0;
    let full = 0;
    let partial = 0;
    let minimal = 0;

    for (const fixture of VMV1TEST_SYNTHETIC_PROFILES) {
      const fullName = `${fixture.firstName} ${fixture.surname}`.toLowerCase();
      expect(names.has(fullName)).toBe(false);
      names.add(fullName);

      const baseId = getExpectedBaseSeekerId(fixture);
      expect(ids.has(baseId)).toBe(false);
      ids.add(baseId);

      expect(idemKeys.has(fixture.idempotencyKey)).toBe(false);
      idemKeys.add(fixture.idempotencyKey);

      const biodata = buildSyntheticBiodata(fixture, baseId);
      const validation = validateBiodata(biodata, { profileType: fixture.profileType });
      expect(validation.isValid).toBe(true);

      if (fixture.profileType === "BRIDE") brides += 1;
      else grooms += 1;

      if (fixture.targetStatus === "VERIFIED") verified += 1;
      else if (fixture.targetStatus === "NOT_VERIFIED") pending += 1;
      else ignored += 1;

      if (fixture.completeness === "FULL") full += 1;
      else if (fixture.completeness === "PARTIAL") partial += 1;
      else minimal += 1;
    }

    expect({ brides, grooms }).toEqual({ brides: 10, grooms: 10 });
    expect({ verified, pending, ignored }).toEqual({ verified: 10, pending: 7, ignored: 3 });
    expect({ full, partial, minimal }).toEqual({ full: 9, partial: 6, minimal: 5 });
  });

  it("parses configured test owner accounts from JSON or comma-separated pairs", () => {
    expect(parseConfiguredTestOwners(undefined)).toEqual([]);
    expect(
      parseConfiguredTestOwners("uid_a:a@example.com,uid_b:b@example.com")
    ).toEqual([
      { yvUserId: "uid_a", email: "a@example.com" },
      { yvUserId: "uid_b", email: "b@example.com" },
    ]);
    expect(
      parseConfiguredTestOwners(
        JSON.stringify([{ yvUserId: "uid_c", email: "C@Example.com", label: "Owner C" }])
      )
    ).toEqual([{ yvUserId: "uid_c", email: "c@example.com", label: "Owner C" }]);
  });

  it("seeds idempotently without modifying vmv_units, keeps real records safe on cleanup, and respects visibility rules", async () => {
    const unit = buildTestUnit();
    const controlPlane = new InMemoryVmvControlPlaneStore();
    await controlPlane.createUnitAtomic(unit);
    const unitSnapshotBefore = JSON.stringify(await controlPlane.getUnitById(unit.unitId));

    setVmvControlPlaneStoreForTesting(controlPlane);
    setVmvSeekerStoreForTesting(new InMemoryVmvSeekerStore());

    // Create a real user profile beforehand — must NEVER be modified or deleted!
    const realUser: VastSessionUser = {
      yvUserId: "real-seeker-uid-1",
      displayName: "Real Seeker",
      email: "real.seeker@example.com",
      emailVerified: true,
      role: "SEEKER",
      provider: "google",
      authenticatedAt: new Date().toISOString(),
    };
    const realProfile = await seekerService.createSeeker(
      realUser,
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Realuser",
        dateOfBirth: "1994-06-15",
        timeOfBirth: "08:30",
      },
      { unit }
    );

    // First seed run
    const exit1 = await runSeedCli(["seed", "--unit-slug=vmv1test"]);
    expect(exit1).toBe(0);

    // vmv_units must be completely untouched
    expect(JSON.stringify(await controlPlane.getUnitById(unit.unitId))).toBe(
      unitSnapshotBefore
    );

    const dataPlane = getUnitDataPlane(unit);
    const afterFirst = await dataPlane.seekers.listSeekers();
    expect(afterFirst).toHaveLength(21); // 1 real + 20 synthetic

    const seeded = afterFirst.filter((r) => isOwnedByVmv1TestSeed(r, unit.unitId, unit.slug));
    expect(seeded).toHaveLength(20);
    for (const rec of seeded) {
      expect(rec.ownerUserId).toBeNull();
      expect(rec.tags).toContain(SYNTHETIC_TEST_DATA_TAG);
      expect(rec.tags).toContain(VMV1TEST_SEED_BATCH_TAG);
      expect(rec.unitId).toBe(unit.unitId);
      expect(rec.unitSlug).toBe("vmv1test");
    }

    // Second seed run must be strictly idempotent (zero duplicates)
    const exit2 = await runSeedCli(["seed", "--unit-slug=vmv1test"]);
    expect(exit2).toBe(0);
    expect(await dataPlane.seekers.listSeekers()).toHaveLength(21);

    // Real UnitAdmin can see all 21 non-private profiles (including 3 IGNORED synthetic ones)
    const adminUser: VastSessionUser = {
      yvUserId: "real-admin-uid",
      displayName: "Unit Admin",
      email: "admin@example.com",
      emailVerified: true,
      role: "UNIT_ADMIN",
      provider: "google",
      authenticatedAt: new Date().toISOString(),
    };
    const adminVisible = await seekerService.listSeekers(adminUser, unit);
    expect(adminVisible).toHaveLength(21);

    // Real Seeker Matches view sees non-IGNORED opposite-gender profiles (BRIDE: 5 VERIFIED + 4 PENDING = 9)
    const authCtx: ServerAuthorizationContext = {
      session: { isValid: true } as ServerAuthorizationContext["session"],
      user: realUser,
      userId: realUser.yvUserId,
      platformRole: "SEEKER",
      assignedUnitIds: [],
      activeUnitId: unit.unitId,
      unitSlug: unit.slug,
      unitRole: "SEEKER",
    };
    const matches = await allianceService.listMatches(authCtx, unit, {
      tab: "open",
      filter: { mode: "all" },
    });
    expect(matches.counts.open).toBe(9);
    expect(matches.items.every((item) => item.profile.status !== "IGNORED")).toBe(true);

    // Cleanup removes ONLY the 20 synthetic records, preserving the real record
    const cleanupExit = await runSeedCli(["cleanup", "--unit-slug=vmv1test"]);
    expect(cleanupExit).toBe(0);
    const remaining = await dataPlane.seekers.listSeekers();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]!.seekerUniqueId).toBe(realProfile.seekerUniqueId);
  });

  it("supports explicit dry-run without touching any store", async () => {
    const exit = await runSeedCli(["seed", "--dry-run", "--unit-slug=vmv1test"]);
    expect(exit).toBe(0);
  });
});
