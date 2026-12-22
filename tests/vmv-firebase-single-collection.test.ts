import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getVmvControlPlaneStore,
  isVmvControlPlanePersistenceConfigured,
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
import {
  getVmvControlPlaneApp,
  hasPartialVmvServiceAccountEnv,
  hasVmvFirebaseConfig,
} from "@/lib/db/firebase-registry";
import { FirestoreVmvControlPlaneStore } from "@/lib/db/firestore-vmv-store";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryNotificationStore } from "@/lib/db/in-memory-notification-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemorySeekerSubmissionStore } from "@/lib/db/in-memory-seeker-submission-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySubmissionStore } from "@/lib/db/in-memory-submission-store";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { resolvePlatformRoleAndUnits } from "@/lib/auth/rbac";
import {
  clearVmvAdminSessionDiscoveryCache,
  registerActiveVmvAdminSession,
} from "@/lib/auth/vmv-admin-session";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";
import { vmvPlatformService } from "@/services/vmv-platform.service";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

interface FakeFilter {
  field: string;
  op: string;
  value: unknown;
}

/**
 * Minimal Firestore emulator-like fake that records every accessed collection name
 * so tests can prove strictly ONE collection (`vmv_units`) is ever touched.
 */
function createSingleCollectionFakeFirestore() {
  const collections = new Map<string, Map<string, Record<string, unknown>>>();
  const accessedCollections = new Set<string>();
  let txChain: Promise<void> = Promise.resolve();

  const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

  const getColMap = (name: string) => {
    accessedCollections.add(name);
    let col = collections.get(name);
    if (!col) {
      col = new Map();
      collections.set(name, col);
    }
    return col;
  };

  const matchesFilter = (data: Record<string, unknown>, f: FakeFilter): boolean => {
    const val = data[f.field];
    if (f.op === "==") {
      return val === f.value;
    }
    if (f.op === "array-contains") {
      return Array.isArray(val) && val.includes(f.value);
    }
    return false;
  };

  const makeQuery = (colName: string, filters: FakeFilter[] = [], limitCount?: number) => {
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
        const col = getColMap(colName);
        let docs = Array.from(col.entries())
          .filter(([, data]) => filters.every((f) => matchesFilter(data, f)))
          .map(([id, data]) => ({
            id,
            exists: true,
            data: () => clone(data),
          }));
        if (typeof limitCount === "number") {
          docs = docs.slice(0, limitCount);
        }
        return { empty: docs.length === 0, docs };
      },
    };
    return queryObj;
  };

  const makeDocRef = (colName: string, id: string) => ({
    __kind: "doc" as const,
    colName,
    id,
    async get() {
      const col = getColMap(colName);
      const data = col.get(id);
      return {
        id,
        exists: data !== undefined,
        data: () => (data !== undefined ? clone(data) : undefined),
      };
    },
  });

  const db = {
    collection(name: string) {
      accessedCollections.add(name);
      return {
        doc: (id: string) => makeDocRef(name, id),
        where: (field: string, op: string, value: unknown) =>
          makeQuery(name, [{ field, op, value }]),
        async get() {
          const col = getColMap(name);
          const docs = Array.from(col.entries()).map(([id, data]) => ({
            id,
            exists: true,
            data: () => clone(data),
          }));
          return { empty: docs.length === 0, docs };
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      let result!: T;
      let errOut: unknown;
      let hasErr = false;
      const run = txChain.then(async () => {
        const ops: Array<() => void> = [];
        const tx = {
          async get(target: ReturnType<typeof makeDocRef> | ReturnType<typeof makeQuery>) {
            return target.get();
          },
          create(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
            ops.push(() => {
              const col = getColMap(ref.colName);
              if (col.has(ref.id)) {
                throw new Error(`Document already exists: ${ref.colName}/${ref.id}`);
              }
              col.set(ref.id, clone(data));
            });
          },
          set(ref: ReturnType<typeof makeDocRef>, data: Record<string, unknown>) {
            ops.push(() => {
              getColMap(ref.colName).set(ref.id, clone(data));
            });
          },
          update(ref: ReturnType<typeof makeDocRef>, partial: Record<string, unknown>) {
            ops.push(() => {
              const col = getColMap(ref.colName);
              const existing = col.get(ref.id) || {};
              col.set(ref.id, clone({ ...existing, ...partial }));
            });
          },
        };
        try {
          result = await fn(tx);
          for (const op of ops) op();
        } catch (err) {
          hasErr = true;
          errOut = err;
        }
      });
      txChain = run;
      await run;
      if (hasErr) throw errOut;
      return result;
    },
  };

  return {
    db: db as unknown as FirebaseFirestore.Firestore,
    collections,
    accessedCollections,
  };
}

function makeUnit(id: string, slug: string, name: string, status: UnitRecord["status"] = "PENDING"): UnitRecord {
  const now = new Date().toISOString();
  return {
    unitId: id,
    slug,
    name,
    displayName: name,
    unitAdmins: [],
    unitAdminEmails: [],
    unitAdminYvUserIds: [],
    activeUnitAdminYvUserIds: [],
    status,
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
      updatedAt: now,
    },
    createdAt: now,
    updatedAt: now,
    createdByUserId: "yv_admin_01",
    createdByYvUserId: "yv_admin_01",
  };
}

describe("VMV Firebase Single-Collection (`vmv_units`) Architecture", () => {
  const savedEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  const APP_ORIGIN = "http://localhost:3000";

  const vmvAdmin: VastSessionUser = {
    yvUserId: "yv_admin_01",
    role: "VMV_ADMIN",
    displayName: "Platform Admin",
    email: "vmv-admin@example.test",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_admin_01",
  };

  const multiUnitAdmin: VastSessionUser = {
    yvUserId: "yv_multi_01",
    role: "UNIT_ADMIN",
    displayName: "Multi Unit Coord",
    email: "multi@example.test",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_multi_01",
  };

  const seekerUser: VastSessionUser = {
    yvUserId: "yv_seeker_01",
    role: "SEEKER",
    displayName: "Seeker One",
    email: "seeker@example.test",
    provider: "google",
    authenticatedAt: new Date().toISOString(),
    sessionId: "sess_seeker_01",
  };

  let fakeFs: ReturnType<typeof createSingleCollectionFakeFirestore>;
  let store: FirestoreVmvControlPlaneStore;

  beforeEach(async () => {
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      YETVAST_VMV_ADMIN_USER_ID: "yv_admin_01",
      SESSION_SECRET: "vmv-single-col-test-secret-32chars!",
      NEXT_PUBLIC_APP_ORIGIN: APP_ORIGIN,
    };

    resetAllStoresForTesting();
    fakeFs = createSingleCollectionFakeFirestore();
    store = new FirestoreVmvControlPlaneStore(fakeFs.db);
    setVmvControlPlaneStoreForTesting(store);
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
    setProfileStoreForTesting(new InMemoryProfileStore());
    setSeekerStoreForTesting(new InMemorySeekerStore());
    setSubmissionStoreForTesting(new InMemorySubmissionStore());
    setSeekerSubmissionStoreForTesting(new InMemorySeekerSubmissionStore());
    setNotificationStoreForTesting(new InMemoryNotificationStore());
    setConfigStoreForTesting(new InMemoryConfigStore());

    mockSessionHolder.user = vmvAdmin;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearVmvAdminSessionDiscoveryCache();
    process.env = { ...savedEnv };
    resetAllStoresForTesting();
    vi.restoreAllMocks();
  });

  it("isolates VMV_FIREBASE_* credentials from unrelated FIREBASE_* env vars", () => {
    resetAllStoresForTesting();
    const prevEnv = process.env.NODE_ENV;
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.VMV_FIREBASE_PROJECT_ID;
    delete process.env.VMV_FIREBASE_CLIENT_EMAIL;
    delete process.env.VMV_FIREBASE_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    // Another YVS app sets FIREBASE_* — VMV must NOT use it!
    process.env.FIREBASE_PROJECT_ID = "other-yvs-app-project";
    process.env.FIREBASE_CLIENT_EMAIL = "other@other-yvs-app-project.iam.gserviceaccount.com";
    process.env.FIREBASE_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nfake\\n-----END PRIVATE KEY-----\\n";

    try {
      expect(hasVmvFirebaseConfig()).toBe(false);
      expect(isVmvControlPlanePersistenceConfigured()).toBe(false);
      expect(() => getVmvControlPlaneStore()).toThrow(/VMV_FIREBASE_PROJECT_ID/);

      // Partial VMV_FIREBASE_* must fail closed with descriptive error
      process.env.VMV_FIREBASE_PROJECT_ID = "vmv-only-project";
      expect(hasPartialVmvServiceAccountEnv()).toBe(true);
      expect(hasVmvFirebaseConfig()).toBe(false);
      expect(() => getVmvControlPlaneApp()).toThrow(/Incomplete VMV Firebase configuration/);

      // Complete VMV_FIREBASE_* trio enables VMV persistence check
      process.env.VMV_FIREBASE_CLIENT_EMAIL = "vmv-sa@vmv-only-project.iam.gserviceaccount.com";
      process.env.VMV_FIREBASE_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\\nfake\\n-----END PRIVATE KEY-----\\n";
      expect(hasVmvFirebaseConfig()).toBe(true);
      expect(isVmvControlPlanePersistenceConfigured()).toBe(true);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });

  it("uses strictly ONE collection (`vmv_units`), one document per unit, with embedded unitAdmins[] and no recordType", async () => {
    const u1 = makeUnit("unit_alpha_1", "alpha-unit", "Alpha Unit", "PENDING");
    const u2 = makeUnit("unit_beta_2", "beta-unit", "Beta Unit", "ACTIVE");

    const r1 = await store.createUnitAtomic(u1);
    const r2 = await store.createUnitAtomic(u2);
    expect(r1.created).toBe(true);
    expect(r2.created).toBe(true);

    // Duplicate slug rejected atomically without separate slug-index collection
    const dupSlug = await store.createUnitAtomic(makeUnit("unit_alpha_dup", "alpha-unit", "Dup Unit"));
    expect(dupSlug.created).toBe(false);
    expect(dupSlug.reason).toBe("SLUG_TAKEN");

    // Assign multiple UnitAdmins to Unit 1 and same UnitAdmin to Unit 2
    const add1 = await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_alpha_1", {
      yvUserId: "yv_multi_01",
      email: "multi@example.test",
      displayName: "Multi Unit Coord",
    });
    expect(add1.assignment.assignedByUserId).toBe("yv_admin_01");

    await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_alpha_1", {
      yvUserId: "yv_co_admin_02",
      email: "co-admin@example.test",
      displayName: "Co Admin",
    });

    await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_beta_2", {
      yvUserId: "yv_multi_01",
      email: "multi@example.test",
      displayName: "Multi Unit Coord",
    });

    // Duplicate assignment inside the same unit rejected
    await expect(
      vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_alpha_1", {
        yvUserId: "yv_multi_01",
        email: "multi@example.test",
      })
    ).rejects.toMatchObject({ status: 409 });

    // Same yvUserId resolves across BOTH unit documents
    const resolvedMulti = await resolvePlatformRoleAndUnits("yv_multi_01", "multi@example.test");
    expect(resolvedMulti.platformRole).toBe("UNIT_ADMIN");
    expect(resolvedMulti.assignedUnitIds.sort()).toEqual(["unit_alpha_1", "unit_beta_2"]);

    // Verify Firestore ONLY ever touched `vmv_units`, with exactly 2 docs and no `recordType`
    expect(Array.from(fakeFs.accessedCollections)).toEqual(["vmv_units"]);
    const docs = fakeFs.collections.get("vmv_units")!;
    expect(docs.size).toBe(2);
    for (const [docId, data] of docs.entries()) {
      expect(data.unitId).toBe(docId);
      expect(Array.isArray(data.unitAdmins)).toBe(true);
      expect("recordType" in data).toBe(false);
    }
    expect((docs.get("unit_alpha_1")!.unitAdmins as unknown[]).length).toBe(2);
    expect((docs.get("unit_beta_2")!.unitAdmins as unknown[]).length).toBe(1);
  });

  it("suspending or removing a UnitAdmin in one unit does not affect other units or sibling entries", async () => {
    await store.createUnitAtomic(makeUnit("unit_one", "unit-one", "Unit One", "ACTIVE"));
    await store.createUnitAtomic(makeUnit("unit_two", "unit-two", "Unit Two", "ACTIVE"));

    const a1 = await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_one", {
      yvUserId: "yv_multi_01",
      email: "multi@example.test",
    });
    const sibling = await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_one", {
      yvUserId: "yv_sibling_02",
      email: "sibling@example.test",
    });
    await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_two", {
      yvUserId: "yv_multi_01",
      email: "multi@example.test",
    });

    // Suspend multi in unit_one only
    await vmvPlatformService.updateUnitAdminAssignment(vmvAdmin, "unit_one", {
      assignmentId: a1.assignment.assignmentId,
      status: "SUSPENDED",
    });

    // Unit two MUST remain active; unit one MUST be removed from active assignments
    const afterSuspend = await resolvePlatformRoleAndUnits("yv_multi_01", "multi@example.test");
    expect(afterSuspend.platformRole).toBe("UNIT_ADMIN");
    expect(afterSuspend.assignedUnitIds).toEqual(["unit_two"]);

    // Sibling in unit_one MUST remain active and untouched
    const unitOneAdmins = await vmvPlatformService.listUnitAdminsForUnit(vmvAdmin, "unit_one");
    expect(unitOneAdmins.find((e) => e.assignmentId === sibling.assignment.assignmentId)?.status).toBe("ACTIVE");

    // Remove multi from unit_one entirely
    await vmvPlatformService.removeUnitAdmin(vmvAdmin, "unit_one", a1.assignment.assignmentId);
    const afterRemove = await resolvePlatformRoleAndUnits("yv_multi_01", "multi@example.test");
    expect(afterRemove.assignedUnitIds).toEqual(["unit_two"]);
    expect((await store.getUnitById("unit_one"))?.unitAdmins).toHaveLength(1);
    expect((await store.getUnitById("unit_two"))?.unitAdmins).toHaveLength(1);
  });

  it("handles concurrent updates safely and keeps business status distinct from provisioningState", async () => {
    await store.createUnitAtomic(makeUnit("unit_life", "unit-life", "Lifecycle Unit", "PENDING"));

    // Concurrent UnitAdmin additions must not overwrite each other
    await Promise.all([
      vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_life", {
        yvUserId: "yv_c1",
        email: "c1@example.test",
      }),
      vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_life", {
        yvUserId: "yv_c2",
        email: "c2@example.test",
      }),
      vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_life", {
        yvUserId: "yv_c3",
        email: "c3@example.test",
      }),
    ]);

    const afterConcurrent = await store.getUnitById("unit_life");
    expect(afterConcurrent?.unitAdmins).toHaveLength(3);

    // Status transitions leave provisioningState untouched
    const active = await vmvPlatformService.transitionUnitStatus(vmvAdmin, "unit_life", {
      status: "ACTIVE",
    });
    expect(active.status).toBe("ACTIVE");
    expect(active.provisioningState?.stage).toBe("RECORD_CREATED");

    const suspended = await vmvPlatformService.transitionUnitStatus(vmvAdmin, "unit_life", {
      status: "SUSPENDED",
    });
    expect(suspended.status).toBe("SUSPENDED");
    expect(suspended.provisioningState?.stage).toBe("RECORD_CREATED");

    const archived = await vmvPlatformService.transitionUnitStatus(vmvAdmin, "unit_life", {
      status: "ARCHIVED",
    });
    expect(archived.status).toBe("ARCHIVED");

    // Invalid transition from ARCHIVED -> ACTIVE rejected with 409
    await expect(
      vmvPlatformService.transitionUnitStatus(vmvAdmin, "unit_life", { status: "ACTIVE" })
    ).rejects.toMatchObject({ status: 409 });

    // PENDING -> REJECTED works cleanly
    await store.createUnitAtomic(makeUnit("unit_rej", "unit-rej", "Rejected Unit", "PENDING"));
    const rejected = await vmvPlatformService.transitionUnitStatus(vmvAdmin, "unit_rej", {
      status: "REJECTED",
    });
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.provisioningState?.stage).toBe("RECORD_CREATED");
  });

  it("enforces strict RBAC across VMV_ADMIN, UNIT_ADMIN, and SEEKER APIs", async () => {
    process.env.YETVAST_AUTH_ORIGIN = "https://auth.yetvast.com";
    process.env.YETVAST_AUTH_CLIENT_SECRET = "vmv-single-col-client-secret-32ch";
    clearVmvAdminSessionDiscoveryCache();
    globalThis.fetch = createMockYetVastCentralStorage({
      primaryOrigin: APP_ORIGIN,
      expectedClientSecret: "vmv-single-col-client-secret-32ch",
    }).fetchImpl;
    await registerActiveVmvAdminSession({
      sessionId: vmvAdmin.sessionId!,
      yvUserId: vmvAdmin.yvUserId,
      issuedAt: vmvAdmin.authenticatedAt,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    await store.createUnitAtomic(makeUnit("unit_a", "unit-a", "Unit A", "ACTIVE"));
    await store.createUnitAtomic(makeUnit("unit_b", "unit-b", "Unit B", "ACTIVE"));
    await vmvPlatformService.addOrAssignUnitAdmin(vmvAdmin, "unit_a", {
      yvUserId: "yv_multi_01",
      email: "multi@example.test",
    });

    const { GET: listUnitsGet } = await import("@/app/api/vmv-admin/units/route");
    const { PATCH: statusPatch } = await import("@/app/api/vmv-admin/units/[unitId]/status/route");
    const { POST: adminsPost } = await import("@/app/api/vmv-admin/units/[unitId]/admins/route");
    const { GET: unitAdminGet, PATCH: unitAdminPatch } = await import(
      "@/app/api/unitadmin/units/[unitId]/route"
    );

    // VMV Admin can list & search all units
    mockSessionHolder.user = vmvAdmin;
    const allRes = await listUnitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`));
    expect(allRes.status).toBe(200);
    expect((await allRes.json()).units).toHaveLength(2);

    const searchRes = await listUnitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units?q=unit-b`));
    expect((await searchRes.json()).units).toHaveLength(1);

    // UnitAdmin cannot list all units, view unassigned unit, change status, or manage admins
    mockSessionHolder.user = multiUnitAdmin;
    expect((await listUnitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(403);
    expect(
      (
        await unitAdminGet(new NextRequest(`${APP_ORIGIN}/api/unitadmin/units/unit_b`), {
          params: Promise.resolve({ unitId: "unit_b" }),
        })
      ).status
    ).toBe(403);
    expect(
      (
        await statusPatch(
          new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units/unit_a/status`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: "SUSPENDED" }),
          }),
          { params: Promise.resolve({ unitId: "unit_a" }) }
        )
      ).status
    ).toBe(403);
    expect(
      (
        await adminsPost(
          new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units/unit_a/admins`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: "rogue@example.test" }),
          }),
          { params: Promise.resolve({ unitId: "unit_a" }) }
        )
      ).status
    ).toBe(403);

    // UnitAdmin cannot modify protected fields
    for (const protectedPayload of [
      { status: "SUSPENDED" },
      { provisioningState: { stage: "COMPLETED", attempts: 99, updatedAt: new Date().toISOString() } },
      { dataStoreConfig: { mode: "dedicated_firebase_app", provisioningStatus: "READY" } },
      { storageConfig: { bucket: "evil" } },
      { unitAdmins: [] },
    ]) {
      const res = await unitAdminPatch(
        new NextRequest(`${APP_ORIGIN}/api/unitadmin/units/unit_a`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Unit A",
            slug: "unit-a",
            unitAdminEmails: ["multi@example.test"],
            ...protectedPayload,
          }),
        }),
        { params: Promise.resolve({ unitId: "unit_a" }) }
      );
      expect(res.status).toBe(403);
    }

    // Seeker cannot access admin or unitadmin APIs
    mockSessionHolder.user = seekerUser;
    expect((await listUnitsGet(new NextRequest(`${APP_ORIGIN}/api/vmv-admin/units`))).status).toBe(403);
    expect(
      (
        await unitAdminGet(new NextRequest(`${APP_ORIGIN}/api/unitadmin/units/unit_a`), {
          params: Promise.resolve({ unitId: "unit_a" }),
        })
      ).status
    ).toBe(403);

    // Seeker resolves with zero assigned units
    const seekerCtx = await resolveServerAuthContext();
    expect(seekerCtx.context?.platformRole).toBe("SEEKER");
    expect(seekerCtx.context?.assignedUnitIds).toEqual([]);
  });
});
