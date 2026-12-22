import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  formatUnitIdTimestampUtc,
  generateUnitId,
  isValidGeneratedUnitId,
  normalizeUnitNameForId,
  UNIT_ID_MONTHS,
} from "@/lib/vmv/unit-id";
import {
  resetAllStoresForTesting,
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setNotificationStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setSeekerSubmissionStoreForTesting,
  setSubmissionStoreForTesting,
  setVmvControlPlaneStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { FirestoreVmvControlPlaneStore, VMV_UNITS_COLLECTION } from "@/lib/db/firestore-vmv-store";
import { hasVmvFirebaseConfig, VMV_FIREBASE_APP_NAME } from "@/lib/db/firebase-registry";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
import { evaluateSessionValidity } from "@/lib/auth/revocation";
import { signSessionToken, verifySessionToken } from "@/lib/auth/session";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const getVmvFirestoreSpy = vi.fn();

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

vi.mock("@/lib/db/firebase-registry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/firebase-registry")>();
  return {
    ...actual,
    getVmvFirestore: vi.fn(() => getVmvFirestoreSpy()),
  };
});

interface FakeDocSnapshot {
  id: string;
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
}

/**
 * Minimal realistic fake Firestore Admin SDK supporting:
 * - collection(name) tracking (proves ONLY `vmv_units` is ever accessed)
 * - atomic create() rejecting existing docs
 * - set() overwriting the targeted doc
 * - where(field, "==" | "array-contains", value) & limit(n)
 * - serialized runTransaction(fn)
 */
function createFakeFirestore() {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  const accessedCollections: string[] = [];
  let createCalls = 0;
  let txChain: Promise<void> = Promise.resolve();

  function getOrCreateCol(name: string) {
    accessedCollections.push(name);
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  }

  function makeQuery(
    colName: string,
    filters: Array<{ field: string; op: string; value: unknown }> = [],
    limitCount?: number
  ) {
    const queryObj = {
      __kind: "query" as const,
      colName,
      filters,
      limitCount,
      where(field: string, op: string, value: unknown) {
        return makeQuery(colName, [...filters, { field, op, value }], limitCount);
      },
      limit(n: number) {
        return makeQuery(colName, filters, n);
      },
      async get() {
        const col = getOrCreateCol(colName);
        let docs = Array.from(col.entries())
          .filter(([, data]) =>
            filters.every((f) => {
              const actual = data[f.field];
              if (f.op === "==") return actual === f.value;
              if (f.op === "array-contains") {
                return Array.isArray(actual) && actual.includes(f.value);
              }
              return false;
            })
          )
          .map(([id, data]) => ({
            id,
            exists: true,
            data: () => JSON.parse(JSON.stringify(data)) as Record<string, unknown>,
          }));
        if (limitCount !== undefined) {
          docs = docs.slice(0, limitCount);
        }
        return {
          empty: docs.length === 0,
          docs,
        };
      },
    };
    return queryObj;
  }

  function makeDocRef(colName: string, docId: string) {
    return {
      __kind: "doc" as const,
      colName,
      id: docId,
      async get(): Promise<FakeDocSnapshot> {
        const col = getOrCreateCol(colName);
        const found = col.get(docId);
        return {
          id: docId,
          exists: Boolean(found),
          data: () => (found ? (JSON.parse(JSON.stringify(found)) as Record<string, unknown>) : undefined),
        };
      },
    };
  }

  const fakeDb = {
    collection(name: string) {
      const col = getOrCreateCol(name);
      return {
        doc: (id: string) => makeDocRef(name, id),
        where: (field: string, op: string, value: unknown) =>
          makeQuery(name, [{ field, op, value }]),
        async get() {
          const docs = Array.from(col.entries()).map(([id, data]) => ({
            id,
            exists: true,
            data: () => JSON.parse(JSON.stringify(data)) as Record<string, unknown>,
          }));
          return { empty: docs.length === 0, docs };
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      let result!: T;
      const run = async () => {
        const stagedWrites: Array<() => void> = [];
        const tx = {
          async get(target: ReturnType<typeof makeDocRef> | ReturnType<typeof makeQuery>) {
            return target.get();
          },
          create(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
            createCalls += 1;
            const col = getOrCreateCol(ref.colName);
            if (col.has(ref.id)) {
              const err = new Error(`Document ${ref.colName}/${ref.id} already exists.`) as Error & {
                code?: string;
              };
              err.code = "ALREADY_EXISTS";
              throw err;
            }
            const cloned = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
            stagedWrites.push(() => {
              if (col.has(ref.id)) {
                throw new Error("ALREADY_EXISTS");
              }
              col.set(ref.id, cloned);
            });
          },
          set(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
            const col = getOrCreateCol(ref.colName);
            const cloned = JSON.parse(JSON.stringify(data)) as Record<string, unknown>;
            stagedWrites.push(() => {
              col.set(ref.id, cloned);
            });
          },
        };
        result = await fn(tx);
        for (const apply of stagedWrites) {
          apply();
        }
      };

      const next = txChain.then(run, run);
      txChain = next.then(
        () => undefined,
        () => undefined
      );
      await next;
      return result;
    },
  };

  return {
    fakeDb,
    collections,
    accessedCollections,
    getCreateCalls: () => createCalls,
  };
}

function makeBaseUnitRecord(overrides: Partial<UnitRecord> = {}): UnitRecord {
  const nowDate = new Date("2026-12-22T14:35:08.000Z");
  const iso = nowDate.toISOString();
  const unitId = overrides.unitId ?? generateUnitId(overrides.name ?? "Hyderabad", nowDate);
  return {
    unitId,
    slug: "hyderabad",
    name: "Hyderabad",
    displayName: "Hyderabad",
    unitAdmins: [],
    unitAdminEmails: [],
    status: "PENDING_SETUP",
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
      provisioningStatus: "PROVISIONING_PENDING",
    },
    provisioningState: {
      stage: "RECORD_CREATED",
      attempts: 1,
      updatedAt: iso,
    },
    createdAt: iso,
    updatedAt: iso,
    createdByYvUserId: "yv_admin_cfg_1",
    createdByUserId: "yv_admin_cfg_1",
    ...overrides,
  };
}

describe("VMV Firestore Persistence — Strict Auth Isolation, Unit IDs & Single-Collection Control Plane", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };
  const APP_ORIGIN = "http://localhost:3000";
  const SECRET = "vmv-firestore-test-secret-32chars";
  const ADMIN_ID = "yv_admin_cfg_1";

  const vmvAdmin: VastSessionUser = {
    yvUserId: ADMIN_ID,
    role: "VMV_ADMIN",
    displayName: "Test VMV Admin",
    email: "vmvadmin@example.test",
    provider: "google",
    authenticatedAt: "2026-12-22T14:00:00.000Z",
    sessionId: "sess_vmv_a",
  };

  let fake: ReturnType<typeof createFakeFirestore>;
  let store: FirestoreVmvControlPlaneStore;

  beforeEach(() => {
    resetAllStoresForTesting();
    getVmvFirestoreSpy.mockReset();

    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: ADMIN_ID,
      SESSION_SECRET: "vmv-firestore-session-secret-32chars",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
      YETVAST_AUTH_CLIENT_SECRET: SECRET,
      GITHUB_REPO_BRANCH: "main",
    };

    delete process.env.VMV_FIREBASE_PROJECT_ID;
    delete process.env.VMV_FIREBASE_CLIENT_EMAIL;
    delete process.env.VMV_FIREBASE_PRIVATE_KEY;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_CLIENT_EMAIL;
    delete process.env.FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    fake = createFakeFirestore();
    getVmvFirestoreSpy.mockImplementation(() => fake.fakeDb);

    // Constructing FirestoreVmvControlPlaneStore MUST be lazy (zero Firebase init!)
    store = new FirestoreVmvControlPlaneStore();
    expect(getVmvFirestoreSpy).not.toHaveBeenCalled();

    setVmvControlPlaneStoreForTesting(store);
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

    const mock = createMockYetVastCentralStorage({
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: SECRET,
      assignedOwner: "test-central-owner",
    });
    globalThis.fetch = mock.fetchImpl;
    mockSessionHolder.user = null;
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.fetch = originalFetch;
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  describe("A. Unit ID Normalization, UTC Formatting & Collision Semantics", () => {
    it("normalizes unit names according to the exact specification", () => {
      expect(normalizeUnitNameForId("Hyderabad")).toBe("hyderabad");
      expect(normalizeUnitNameForId("North Chennai")).toBe("north_chennai");
      expect(normalizeUnitNameForId("Bengaluru Central")).toBe("bengaluru_central");
      expect(normalizeUnitNameForId("  North-Chennai / East  ")).toBe("north_chennai_east");
      expect(normalizeUnitNameForId("___Sri   Sai...___")).toBe("sri_sai");
      expect(normalizeUnitNameForId("O'Brien Unit #1!")).toBe("obrien_unit_1");
      expect(normalizeUnitNameForId("   !!!   ")).toBe("");
    });

    it("formats UTC 24-hour timestamps with exact 3-letter month abbreviations and leading zeroes", () => {
      const sample = new Date("2026-12-22T14:35:08.000Z");
      expect(formatUnitIdTimestampUtc(sample)).toBe("2026Dec22143508");
      expect(generateUnitId("Hyderabad", sample)).toBe("hyderabad_unit2026Dec22143508");
      expect(isValidGeneratedUnitId("hyderabad_unit2026Dec22143508")).toBe(true);

      // Midnight & single-digit leading zeroes (24-hour format)
      expect(generateUnitId("North Chennai", new Date("2026-01-05T00:04:09.000Z"))).toBe(
        "north_chennai_unit2026Jan05000409"
      );
      expect(generateUnitId("Bengaluru Central", new Date("2026-07-09T23:59:59.000Z"))).toBe(
        "bengaluru_central_unit2026Jul09235959"
      );

      // Timezone offset converts strictly to UTC (not local time!)
      expect(generateUnitId("Hyderabad", new Date("2026-12-22T23:59:59-05:00"))).toBe(
        "hyderabad_unit2026Dec23045959"
      );

      // Every single month abbreviation Jan..Dec matches specification
      UNIT_ID_MONTHS.forEach((expectedMonth, idx) => {
        const dt = new Date(Date.UTC(2026, idx, 1, 2, 3, 4));
        const id = generateUnitId("Sample", dt);
        expect(id).toBe(`sample_unit2026${expectedMonth}01020304`);
        expect(isValidGeneratedUnitId(id)).toBe(true);
      });

      // Rejects random suffixes / malformed IDs
      expect(isValidGeneratedUnitId("hyderabad_unit2026Dec22143508_abc123")).toBe(false);
      expect(isValidGeneratedUnitId("hyderabad_unit2026dec22143508")).toBe(false);
    });

    it("uses one UTC timestamp for unitId & createdAt, ignores client unitId, preserves ID on updates, and returns 409 on same-second collision", async () => {
      vi.useFakeTimers();
      const fixedNow = new Date("2026-12-22T14:35:08.000Z");
      vi.setSystemTime(fixedNow);

      const { POST: unitsPost } = await import("@/app/api/vmv-admin/units/route");
      mockSessionHolder.user = vmvAdmin;

      const createRes = await unitsPost(
        new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unitId: "client_supplied_forbidden_id",
            name: "Hyderabad",
            slug: "hyderabad-one",
            unitAdminEmails: ["coord1@example.test"],
          }),
        })
      );
      expect(createRes.status).toBe(201);
      const first = (await createRes.json()).unit as UnitRecord;
      expect(first.unitId).toBe("hyderabad_unit2026Dec22143508");
      expect(first.createdAt).toBe(fixedNow.toISOString());

      // Same normalized name within the exact same UTC second (even different slug) -> 409 Conflict!
      const collisionRes = await unitsPost(
        new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "  hyderabad  ",
            slug: "hyderabad-two",
            unitAdminEmails: ["coord2@example.test"],
          }),
        })
      );
      expect(collisionRes.status).toBe(409);

      // Original document MUST remain completely untouched
      const persisted = await store.getUnitById("hyderabad_unit2026Dec22143508");
      expect(persisted?.slug).toBe("hyderabad-one");
      expect(persisted?.unitAdminEmails).toEqual(["coord1@example.test"]);

      // Advance clock by 1 second -> retry succeeds with a new timestamped ID
      vi.setSystemTime(new Date("2026-12-22T14:35:09.000Z"));
      const retryRes = await unitsPost(
        new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Hyderabad",
            slug: "hyderabad-two",
            unitAdminEmails: ["coord2@example.test"],
          }),
        })
      );
      expect(retryRes.status).toBe(201);
      const second = (await retryRes.json()).unit as UnitRecord;
      expect(second.unitId).toBe("hyderabad_unit2026Dec22143509");

      // Normal updates MUST NEVER regenerate unitId even when unit name changes
      const updated = await vmvPlatformService.updateUnitByVmvAdmin(vmvAdmin, first.unitId, {
        name: "Greater Hyderabad",
        slug: "hyderabad-one",
        unitAdminEmails: ["coord1@example.test"],
      });
      expect(updated.unit.unitId).toBe("hyderabad_unit2026Dec22143508");
      expect(updated.unit.name).toBe("Greater Hyderabad");
      expect(updated.unit.createdAt).toBe(fixedNow.toISOString());
    });
  });

  describe("B. Authentication Isolation & Lazy VMV Firebase Configuration", () => {
    it("ignores generic FIREBASE_* vars for VMV control-plane configuration", () => {
      process.env.FIREBASE_PROJECT_ID = "some-other-project";
      process.env.FIREBASE_CLIENT_EMAIL = "other@some-other-project.iam.gserviceaccount.com";
      process.env.FIREBASE_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----";
      expect(hasVmvFirebaseConfig()).toBe(false);

      // GOOGLE_APPLICATION_CREDENTIALS alone without explicit VMV_FIREBASE_PROJECT_ID is also ignored
      process.env.GOOGLE_APPLICATION_CREDENTIALS = "/tmp/shared-creds.json";
      expect(hasVmvFirebaseConfig()).toBe(false);

      // Explicit VMV_FIREBASE_PROJECT_ID + credentials enables VMV config
      process.env.VMV_FIREBASE_PROJECT_ID = "vmv-dedicated-test";
      process.env.VMV_FIREBASE_CLIENT_EMAIL = "sa@vmv-dedicated-test.iam.gserviceaccount.com";
      process.env.VMV_FIREBASE_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----";
      expect(hasVmvFirebaseConfig()).toBe(true);
      expect(VMV_FIREBASE_APP_NAME).toBe("vmv-control-plane");
      expect(getVmvFirestoreSpy).not.toHaveBeenCalled();
    });

    it("never invalidates a valid Yet Vast Auth session or elevates privileges during a Firestore outage", async () => {
      getVmvFirestoreSpy.mockImplementation(() => {
        const err = new Error("Firestore unreachable") as Error & { code?: string };
        err.code = "UNAVAILABLE";
        throw err;
      });

      const nonAdminUser: VastSessionUser = {
        yvUserId: "yv_regular_user_1",
        role: "UNIT_ADMIN", // Tampered/stale role claim in cookie MUST NOT elevate
        displayName: "Regular User",
        email: "regular@example.test",
        provider: "google",
        authenticatedAt: "2026-12-22T14:00:00.000Z",
        sessionId: "sess_reg_outage",
      };

      const roleRes = await resolvePlatformRoleAndUnits(nonAdminUser.yvUserId, nonAdminUser.email);
      expect(roleRes.roleLookupUnavailable).toBe(true);
      expect(roleRes.platformRole).toBe("SEEKER");
      expect(roleRes.assignedUnitIds).toEqual([]);

      mockSessionHolder.user = nonAdminUser;
      const ctxRes = await resolveServerAuthContext();
      expect(ctxRes.sessionRevoked).toBe(false);
      expect(ctxRes.roleLookupUnavailable).toBe(true);
      expect(ctxRes.context?.userId).toBe("yv_regular_user_1");
      expect(ctxRes.context?.platformRole).toBe("SEEKER");

      // Multi-session support: two simultaneous valid VMV Admin sessions remain independently valid
      const tokenA = signSessionToken({ ...vmvAdmin, sessionId: "sess_multi_a" });
      const tokenB = signSessionToken({ ...vmvAdmin, sessionId: "sess_multi_b" });
      const parsedA = verifySessionToken(tokenA);
      const parsedB = verifySessionToken(tokenB);
      expect((await evaluateSessionValidity(parsedA!)).isValid).toBe(true);
      expect((await evaluateSessionValidity(parsedB!)).isValid).toBe(true);
    });

    it("handles /api/auth/me cleanly during unit lookup outage without dropping the authenticated session", async () => {
      getVmvFirestoreSpy.mockImplementation(() => {
        const err = new Error("Firestore unreachable") as Error & { code?: string };
        err.code = "UNAVAILABLE";
        throw err;
      });
      mockSessionHolder.user = vmvAdmin;

      const { GET: meGet } = await import("@/app/api/auth/me/route");
      const res = await meGet(new NextRequest(`${APP_ORIGIN}/api/auth/me?unitSlug=hyderabad`));
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.authenticated).toBe(true);
      expect(data.user.yvUserId).toBe(ADMIN_ID);
      expect(data.persistenceUnavailable).toBe(true);
    });
  });

  describe("C. Single Collection (`vmv_units`), Embedded UnitAdmins, Lifecycle & RBAC", () => {
    it("uses EXCLUSIVELY the vmv_units collection with one document per unit and no recordType", async () => {
      mockSessionHolder.user = vmvAdmin;
      const created = await vmvPlatformService.createUnit(vmvAdmin, {
        name: "North Chennai",
        slug: "north-chennai",
        description: "Community unit",
        unitAdminEmails: ["nc@example.test"],
      });

      expect(fake.getCreateCalls()).toBe(1);
      expect(Array.from(fake.collections.keys())).toEqual([VMV_UNITS_COLLECTION]);
      expect(new Set(fake.accessedCollections)).toEqual(new Set([VMV_UNITS_COLLECTION]));

      const unitDocs = fake.collections.get(VMV_UNITS_COLLECTION)!;
      expect(unitDocs.size).toBe(1);
      const rawDoc = unitDocs.get(created.unit.unitId)!;
      expect(rawDoc.unitId).toBe(created.unit.unitId);
      expect("recordType" in rawDoc).toBe(false);
      expect(Array.isArray(rawDoc.unitAdmins)).toBe(true);
      expect((rawDoc.unitAdmins as unknown[]).length).toBe(1);
    });

    it("supports multiple UnitAdmins per unit, multi-unit UnitAdmins, duplicate prevention, concurrent updates, and isolated suspension/removal", async () => {
      const unitA = makeBaseUnitRecord({
        unitId: "alpha_unit2026Dec22143508",
        slug: "alpha",
        name: "Alpha",
        displayName: "Alpha",
        status: "ACTIVE",
        description: "Preserve me",
      });
      const unitB = makeBaseUnitRecord({
        unitId: "beta_unit2026Dec22143508",
        slug: "beta",
        name: "Beta",
        displayName: "Beta",
        status: "ACTIVE",
      });
      await store.createUnitAtomic(unitA);
      await store.createUnitAtomic(unitB);

      // Add multiple UnitAdmins concurrently on unitA without losing either write
      const [add1, add2] = await Promise.all([
        vmvPlatformService.addUnitAdmin(vmvAdmin, unitA.unitId, {
          yvUserId: "yv_uadmin_shared",
          email: "shared@example.test",
          displayName: "Shared Coordinator",
        }),
        vmvPlatformService.addUnitAdmin(vmvAdmin, unitA.unitId, {
          yvUserId: "yv_uadmin_second",
          email: "second@example.test",
          displayName: "Second Coordinator",
        }),
      ]);
      expect(add1.unit.unitId).toBe(unitA.unitId);
      expect(add2.unit.unitId).toBe(unitA.unitId);

      const loadedA = await store.getUnitById(unitA.unitId);
      expect(loadedA?.description).toBe("Preserve me");
      expect(loadedA?.unitAdmins.map((a) => a.yvUserId).sort()).toEqual([
        "yv_uadmin_second",
        "yv_uadmin_shared",
      ]);

      // Duplicate yvUserId or email within same unit MUST fail with 409
      await expect(
        vmvPlatformService.addUnitAdmin(vmvAdmin, unitA.unitId, {
          yvUserId: "YV_UADMIN_SHARED",
          email: "different@example.test",
        })
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        vmvPlatformService.addUnitAdmin(vmvAdmin, unitA.unitId, {
          yvUserId: "yv_uadmin_third",
          email: "shared@example.test",
        })
      ).rejects.toMatchObject({ status: 409 });

      // Same UnitAdmin assigned to unitB as well
      await vmvPlatformService.addUnitAdmin(vmvAdmin, unitB.unitId, {
        yvUserId: "yv_uadmin_shared",
        email: "shared@example.test",
        displayName: "Shared Coordinator",
      });

      const bothUnits = await resolvePlatformRoleAndUnits("yv_uadmin_shared", "shared@example.test");
      expect(bothUnits.platformRole).toBe("UNIT_ADMIN");
      expect(bothUnits.assignedUnitIds.sort()).toEqual([unitA.unitId, unitB.unitId].sort());

      // Suspending shared admin on unitA MUST NOT affect unitB
      await vmvPlatformService.updateUnitAdmin(vmvAdmin, unitA.unitId, {
        targetYvUserId: "yv_uadmin_shared",
        status: "SUSPENDED",
      });
      const afterSuspend = await resolvePlatformRoleAndUnits("yv_uadmin_shared", "shared@example.test");
      expect(afterSuspend.platformRole).toBe("UNIT_ADMIN");
      expect(afterSuspend.assignedUnitIds).toEqual([unitB.unitId]);

      // Removing shared admin from unitA MUST NOT affect unitB
      await vmvPlatformService.removeUnitAdmin(vmvAdmin, unitA.unitId, {
        targetYvUserId: "yv_uadmin_shared",
      });
      const afterRemove = await resolvePlatformRoleAndUnits("yv_uadmin_shared", "shared@example.test");
      expect(afterRemove.assignedUnitIds).toEqual([unitB.unitId]);
      expect(new Set(fake.accessedCollections)).toEqual(new Set([VMV_UNITS_COLLECTION]));
    });

    it("keeps unit lifecycle `status` transitions strictly independent from `provisioningState`", async () => {
      const unit = makeBaseUnitRecord({
        unitId: "lifecycle_unit2026Dec22143508",
        slug: "lifecycle-unit",
        status: "PENDING_SETUP",
        provisioningState: {
          stage: "STORAGE_FAILED",
          attempts: 2,
          updatedAt: "2026-12-22T14:35:08.000Z",
          lastError: "Simulated timeout",
        },
      });
      await store.createUnitAtomic(unit);

      // Reject -> Reopen -> Approve/Activate -> Suspend -> Reactivate -> Archive
      const rejected = await vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "REJECTED");
      expect(rejected.status).toBe("REJECTED");
      expect(rejected.provisioningState?.stage).toBe("STORAGE_FAILED");

      const reopened = await vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "PENDING_SETUP");
      expect(reopened.status).toBe("PENDING_SETUP");
      expect(reopened.provisioningState?.stage).toBe("STORAGE_FAILED");

      const active = await vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "ACTIVE");
      expect(active.status).toBe("ACTIVE");
      expect(active.provisioningState?.stage).toBe("STORAGE_FAILED");

      const suspended = await vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "SUSPENDED");
      expect(suspended.status).toBe("SUSPENDED");
      expect(suspended.provisioningState?.stage).toBe("STORAGE_FAILED");

      const reactivated = await vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "ACTIVE");
      expect(reactivated.status).toBe("ACTIVE");
      expect(reactivated.provisioningState?.stage).toBe("STORAGE_FAILED");

      const archived = await vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "ARCHIVED");
      expect(archived.status).toBe("ARCHIVED");

      // ARCHIVED is terminal
      await expect(
        vmvPlatformService.transitionUnitStatus(vmvAdmin, unit.unitId, "ACTIVE")
      ).rejects.toMatchObject({ status: 409 });
    });

    it("blocks UnitAdmin from modifying protected fields and blocks Seekers from admin endpoints", async () => {
      const unit = makeBaseUnitRecord({
        unitId: "rbac_unit2026Dec22143508",
        slug: "rbac-unit",
        status: "ACTIVE",
        unitAdmins: [
          {
            yvUserId: "yv_uadmin_only",
            email: "uadmin@example.test",
            displayName: "Unit Admin",
            status: "ACTIVE",
            assignedAt: "2026-12-22T14:35:08.000Z",
            assignedByYvUserId: ADMIN_ID,
            updatedAt: "2026-12-22T14:35:08.000Z",
          },
        ],
      });
      await store.createUnitAtomic(unit);

      const { PATCH: statusPatch } = await import("@/app/api/vmv-admin/units/[unitId]/status/route");
      const { POST: addAdminPost } = await import(
        "@/app/api/vmv-admin/units/[unitId]/unit-admins/route"
      );
      const { PATCH: unitAdminPatch } = await import("@/app/api/unitadmin/units/[unitId]/route");

      // UnitAdmin cannot modify protected fields
      mockSessionHolder.user = {
        yvUserId: "yv_uadmin_only",
        role: "UNIT_ADMIN",
        displayName: "Unit Admin",
        email: "uadmin@example.test",
        provider: "google",
        authenticatedAt: "2026-12-22T14:36:00.000Z",
        sessionId: "sess_uadmin_1",
      };
      for (const forbiddenPatch of [
        { status: "SUSPENDED" },
        { provisioningState: { stage: "COMPLETED", attempts: 1, updatedAt: new Date().toISOString() } },
        { storageConfig: { mode: "unit_scoped_firestore", provisioningStatus: "READY" } },
        { dataStoreConfig: { mode: "unit_scoped_firestore", provisioningStatus: "READY" } },
        { unitAdmins: [] },
        { createdAt: "2020-01-01T00:00:00.000Z" },
      ]) {
        const res = await unitAdminPatch(
          new NextRequest(`${APP_ORIGIN}/api/unitadmin/units/${unit.unitId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: "RBAC Unit",
              slug: "rbac-unit",
              unitAdminEmails: ["uadmin@example.test"],
              ...forbiddenPatch,
            }),
          }),
          { params: Promise.resolve({ unitId: unit.unitId }) }
        );
        expect(res.status).toBe(403);
      }

      // UnitAdmin cannot call VMVAdmin status or unit-admins APIs
      expect(
        (
          await statusPatch(
            new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units/${unit.unitId}/status`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: "SUSPENDED" }),
            }),
            { params: Promise.resolve({ unitId: unit.unitId }) }
          )
        ).status
      ).toBe(403);
      expect(
        (
          await addAdminPost(
            new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units/${unit.unitId}/unit-admins`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ email: "intruder@example.test" }),
            }),
            { params: Promise.resolve({ unitId: unit.unitId }) }
          )
        ).status
      ).toBe(403);

      // Seeker impersonating admin email MUST NEVER get VMV_ADMIN
      mockSessionHolder.user = {
        yvUserId: "yv_seeker_impostor",
        role: "VMV_ADMIN", // browser/cookie tamper attempt
        displayName: "Impostor",
        email: "vmvadmin@example.test", // same email as admin, different yvUserId
        provider: "google",
        authenticatedAt: "2026-12-22T14:36:00.000Z",
        sessionId: "sess_seeker_imp",
      };
      const resolved = await resolveServerAuthContext();
      expect(resolved.context?.platformRole).toBe("SEEKER");
      expect(
        (
          await statusPatch(
            new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units/${unit.unitId}/status`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ status: "SUSPENDED" }),
            }),
            { params: Promise.resolve({ unitId: unit.unitId }) }
          )
        ).status
      ).toBe(403);
    });
  });
});
