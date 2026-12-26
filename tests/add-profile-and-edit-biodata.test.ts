import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import os from "os";
import path from "path";
import fs from "fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { DEFAULT_LEGACY_UNIT_ID, DEFAULT_LEGACY_UNIT_SLUG } from "@/lib/vmv/slug";
import {
  LocalPrivateDocumentStorage,
  setDocumentStorageForTesting,
} from "@/lib/storage";
import {
  DEFAULT_SEEKER_DOB,
  DEFAULT_SEEKER_TOB,
  formatSeekerBirthTimestamp,
  generateSeekerBaseId,
  getBirthDateBounds,
  parse24HourTo12HourParts,
  to24HourFrom12HourParts,
  validateAddProfileInput,
} from "@/lib/seeker/profile";
import { seekerService, SeekerDuplicateError } from "@/services/seeker.service";
import { adminConfigService } from "@/services/admin-config.service";
import { AddProfileForm } from "@/components/add-profile/AddProfileForm";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { UnitEditorForm } from "@/components/vmv/UnitEditorForm";
import { VastSessionUser } from "@/types/user";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };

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
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  useRouter: vi.fn(() => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
  })),
  usePathname: vi.fn(() => "/addprofile"),
}));

describe("Add Profile Flow, Seeker Store, Duplicate Protection & /editBioData Access Control", () => {
  let seekerStore: InMemorySeekerStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let configStore: InMemoryConfigStore;
  let tempStorageDir: string;

  async function bindLegacySeeker(user: VastSessionUser) {
    mockSessionHolder.user = user;
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: DEFAULT_LEGACY_UNIT_ID,
      unitSlug: DEFAULT_LEGACY_UNIT_SLUG,
      email: user.email,
      emailNormalized: user.email ? user.email.trim().toLowerCase() : null,
      emailVerified: true,
      displayName: user.displayName,
      now: new Date(),
    });
    if (!res.ok) throw new Error(res.message);
    const signed = signSeekerContextToken({ seeker: res.seeker, sessionUser: user });
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signed.token;
  }

  const adminUser: VastSessionUser = {
    yvUserId: "yv_admin_1",
    role: "ADMIN",
    displayName: "Admin User",
    email: "admin@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-11T10:00:00Z",
  };

  const seekerA: VastSessionUser = {
    yvUserId: "yv_seeker_a",
    role: "MATCH_SEEKER",
    displayName: "Riya Patel",
    email: "riya@gmail.com",
    provider: "google",
    authenticatedAt: "2026-12-11T10:00:00Z",
  };

  const seekerB: VastSessionUser = {
    yvUserId: "yv_seeker_b",
    role: "MATCH_SEEKER",
    displayName: "Other Seeker",
    email: "other@gmail.com",
    provider: "google",
    authenticatedAt: "2026-12-11T10:00:00Z",
  };

  beforeEach(async () => {
    seekerStore = new InMemorySeekerStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    configStore = new InMemoryConfigStore();
    setSeekerStoreForTesting(seekerStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setConfigStoreForTesting(configStore);
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());
    setProfileStoreForTesting(new InMemoryProfileStore());

    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "vastally-addprofile-"));
    setDocumentStorageForTesting(new LocalPrivateDocumentStorage(tempStorageDir));
    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await fs.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  it("formats seeker IDs as NAME7 + YYYYmmmDDHHMMA/P without UTC time shifting", () => {
    expect(DEFAULT_SEEKER_DOB).toBe("1991-01-01");
    expect(DEFAULT_SEEKER_TOB).toBe("07:47");

    expect(formatSeekerBirthTimestamp("1991-01-01", "07:47")).toBe("1991Jan010747A");
    expect(formatSeekerBirthTimestamp("1947-08-15", "22:43")).toBe("1947Aug151043P");
    expect(formatSeekerBirthTimestamp("2000-12-31", "00:05")).toBe("2000Dec311205A");
    expect(formatSeekerBirthTimestamp("1995-05-09", "12:00")).toBe("1995May091200P");
    expect(formatSeekerBirthTimestamp("1995-05-09", "13:05")).toBe("1995May090105P");

    expect(generateSeekerBaseId("Riya", "Patel", "1991-01-01", "07:47")).toBe(
      "RIYAPAT1991Jan010747A"
    );
    expect(generateSeekerBaseId("Bo", "Li", "1991-01-01", "07:47")).toBe(
      "BOLI1991Jan010747A"
    );
    expect(generateSeekerBaseId("Mary-Jane", "O'Connor", "1991-01-01", "07:47")).toBe(
      "MARYJAN1991Jan010747A"
    );

    expect(parse24HourTo12HourParts("07:47")).toEqual({
      hour12: "07",
      minute: "47",
      meridiem: "AM",
    });
    expect(parse24HourTo12HourParts("22:43")).toEqual({
      hour12: "10",
      minute: "43",
      meridiem: "PM",
    });
    expect(to24HourFrom12HourParts("07", "47", "AM")).toBe("07:47");
    expect(to24HourFrom12HourParts("12", "00", "AM")).toBe("00:00");
    expect(to24HourFrom12HourParts("12", "00", "PM")).toBe("12:00");
    expect(to24HourFrom12HourParts("10", "43", "PM")).toBe("22:43");
  });

  it("enforces dynamic birth date bounds (Aug 15, 1947 10:43 PM through Jan 1 of currentYear - 18)", () => {
    const ref2026 = new Date(2026, 11, 11);
    const bounds2026 = getBirthDateBounds(ref2026);
    expect(bounds2026.minDate).toBe("1947-08-15");
    expect(bounds2026.maxDate).toBe("2008-01-01");

    const ref2030 = new Date(2030, 0, 1);
    expect(getBirthDateBounds(ref2030).maxDate).toBe("2012-01-01");

    // Minimum boundary: 1947-08-15 at 22:42 rejected, 22:43 accepted
    const tooEarlyTime = validateAddProfileInput(
      {
        profileType: "BRIDE",
        firstName: "Asha",
        surname: "Verma",
        dateOfBirth: "1947-08-15",
        timeOfBirth: "22:42",
      },
      { requireSeekerEmail: false, referenceDate: ref2026 }
    );
    expect(tooEarlyTime.isValid).toBe(false);
    expect(tooEarlyTime.errors.timeOfBirth).toMatch(/10:43 PM/);

    const minBoundaryOk = validateAddProfileInput(
      {
        profileType: "BRIDE",
        firstName: "Asha",
        surname: "Verma",
        dateOfBirth: "1947-08-15",
        timeOfBirth: "22:43",
      },
      { requireSeekerEmail: false, referenceDate: ref2026 }
    );
    expect(minBoundaryOk.isValid).toBe(true);

    // Date before Aug 15, 1947 rejected
    const beforeMinDate = validateAddProfileInput(
      {
        profileType: "BRIDE",
        firstName: "Asha",
        surname: "Verma",
        dateOfBirth: "1947-08-14",
        timeOfBirth: "23:59",
      },
      { requireSeekerEmail: false, referenceDate: ref2026 }
    );
    expect(beforeMinDate.isValid).toBe(false);
    expect(beforeMinDate.errors.dateOfBirth).toMatch(/August 15, 1947/);

    // Maximum boundary allows full day (00:00 and 23:59), rejects Jan 2
    const maxStartOk = validateAddProfileInput(
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Mehta",
        dateOfBirth: "2008-01-01",
        timeOfBirth: "00:00",
      },
      { requireSeekerEmail: false, referenceDate: ref2026 }
    );
    expect(maxStartOk.isValid).toBe(true);

    const maxEndOk = validateAddProfileInput(
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Mehta",
        dateOfBirth: "2008-01-01",
        timeOfBirth: "23:59",
      },
      { requireSeekerEmail: false, referenceDate: ref2026 }
    );
    expect(maxEndOk.isValid).toBe(true);

    const afterMaxDate = validateAddProfileInput(
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Mehta",
        dateOfBirth: "2008-01-02",
        timeOfBirth: "00:00",
      },
      { requireSeekerEmail: false, referenceDate: ref2026 }
    );
    expect(afterMaxDate.isValid).toBe(false);
    expect(afterMaxDate.errors.dateOfBirth).toMatch(/January 1, 2008/);

    // Missing profileType and invalid email/names
    const invalidAdmin = validateAddProfileInput(
      {
        firstName: "123",
        surname: "",
        dateOfBirth: "1991-01-01",
        timeOfBirth: "07:47",
        seekerEmail: "not-an-email",
      },
      { requireSeekerEmail: true, referenceDate: ref2026 }
    );
    expect(invalidAdmin.isValid).toBe(false);
    expect(invalidAdmin.errors.profileType).toBeDefined();
    expect(invalidAdmin.errors.firstName).toBeDefined();
    expect(invalidAdmin.errors.surname).toBeDefined();
    expect(invalidAdmin.errors.seekerEmail).toBeDefined();
  });

  it("handles ID collisions without overwriting existing records", async () => {
    // Both have first 7 letters "RIYAPAT" and identical DOB/TOB, but different surnames
    const first = await seekerService.createSeeker(adminUser, {
      profileType: "BRIDE",
      firstName: "Riya",
      surname: "Patel",
      dateOfBirth: "1991-01-01",
      timeOfBirth: "07:47",
      seekerEmail: "riya1@example.com",
    });
    const second = await seekerService.createSeeker(adminUser, {
      profileType: "BRIDE",
      firstName: "Riya",
      surname: "Patwardhan",
      dateOfBirth: "1991-01-01",
      timeOfBirth: "07:47",
      seekerEmail: "riya2@example.com",
    });

    expect(first.seekerUniqueId).toBe("RIYAPAT1991Jan010747A");
    expect(second.seekerUniqueId).toBe("RIYAPAT1991Jan010747A2");

    // Verify first record was never overwritten
    const fetchedFirst = await seekerService.getSeekerForEdit(first.seekerUniqueId, adminUser);
    expect(fetchedFirst.surname).toBe("Patel");
    expect(fetchedFirst.ownerEmail).toBe("riya1@example.com");
  });

  it("prevents duplicate normalized first+surname atomically under concurrent submissions and returns role-appropriate responses", async () => {
    await adminConfigService.updateConfig(adminUser, {
      adminContactPhone: "+91 9876543210",
    });

    // Simultaneous submissions with differing case/whitespace for same name
    const results = await Promise.allSettled([
      seekerService.createSeeker(seekerA, {
        profileType: "BRIDE",
        firstName: "  Riya  ",
        surname: "Patel ",
        dateOfBirth: "1991-01-01",
        timeOfBirth: "07:47",
      }),
      seekerService.createSeeker(seekerB, {
        profileType: "BRIDE",
        firstName: "riya",
        surname: "  PATEL",
        dateOfBirth: "1992-03-10",
        timeOfBirth: "09:15",
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const dupErr = (rejected[0] as PromiseRejectedResult).reason;
    expect(dupErr).toBeInstanceOf(SeekerDuplicateError);
    // Seeker receives admin contact phone and MUST NOT receive the existingSeekerId edit link
    expect(dupErr.payload.adminContactPhone).toBe("+91 9876543210");
    expect(dupErr.payload.existingSeekerId).toBeUndefined();

    // Admin submitting the same normalized name via POST /api/seekers gets 409 + existingSeekerId
    mockSessionHolder.user = adminUser;
    const { POST: createPost } = await import("@/app/api/seekers/route");
    const adminDupRes = await createPost(
      new NextRequest("http://localhost:3000/api/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileType: "BRIDE",
          firstName: "RIYA",
          surname: "patel",
          dateOfBirth: "1993-04-04",
          timeOfBirth: "11:00",
          seekerEmail: "another@example.com",
        }),
      })
    );
    expect(adminDupRes.status).toBe(409);
    const adminDupBody = await adminDupRes.json();
    expect(adminDupBody.code).toBe("DUPLICATE_SEEKER_NAME");
    expect(adminDupBody.existingSeekerId).toBe(
      (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof seekerService.createSeeker>>>).value.seekerUniqueId
    );
    expect(adminDupBody.adminContactPhone).toBeUndefined();
  });

  it("derives seeker ownership from verified session (ignoring spoofed role/email) and separates admin creator from seeker owner", async () => {
    const { POST: createPost } = await import("@/app/api/seekers/route");

    // Unauthenticated rejected
    mockSessionHolder.user = null;
    const unauthRes = await createPost(
      new NextRequest("http://localhost:3000/api/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileType: "BRIDE",
          firstName: "Kavya",
          surname: "Nair",
          dateOfBirth: "1991-01-01",
          timeOfBirth: "07:47",
        }),
      })
    );
    expect(unauthRes.status).toBe(401);

    // Seeker attempting to spoof role=ADMIN and claim victim@example.com
    await bindLegacySeeker(seekerA);
    const seekerRes = await createPost(
      new NextRequest("http://localhost:3000/api/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: "ADMIN",
          profileType: "BRIDE",
          firstName: "Kavya",
          surname: "Nair",
          dateOfBirth: "1991-01-01",
          timeOfBirth: "07:47",
          seekerEmail: "victim@example.com",
        }),
      })
    );
    expect(seekerRes.status).toBe(201);
    const seekerJson = await seekerRes.json();
    expect(seekerJson.seeker.creationSource).toBe("MATCH_SEEKER");
    expect(seekerJson.seeker.ownerUserId).toBe("yv_seeker_a");
    expect(seekerJson.seeker.ownerEmail).toBe("riya@gmail.com");
    expect(seekerJson.seeker.createdByUserId).toBe("yv_seeker_a");
    expect(seekerJson.seeker.tags).toEqual([]);

    // Admin creating a seeker profile stores creator and intended owner separately
    mockSessionHolder.user = adminUser;
    const adminRes = await createPost(
      new NextRequest("http://localhost:3000/api/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileType: "GROOM",
          firstName: "Vikram",
          surname: "Rao",
          dateOfBirth: "1992-06-15",
          timeOfBirth: "14:30",
          seekerEmail: "  Vikram.Rao@Gmail.com ",
        }),
      })
    );
    expect(adminRes.status).toBe(201);
    const adminJson = await adminRes.json();
    expect(adminJson.seeker.seekerUniqueId).toBe("VIKRAMR1992Jun150230P");
    expect(adminJson.seeker.creationSource).toBe("ADMIN");
    expect(adminJson.seeker.createdByUserId).toBe("yv_admin_1");
    expect(adminJson.seeker.createdByEmail).toBe("admin@yetvast.com");
    expect(adminJson.seeker.ownerUserId).toBeNull();
    expect(adminJson.seeker.ownerEmail).toBe("vikram.rao@gmail.com");
    expect(adminJson.seeker.tags).toContain("Added by Admin");
  });

  it("enforces strict UI & API access control on /editBioData/[seekerUniqueId] and /api/seekers/[id]", async () => {
    const adminCreated = await seekerService.createSeeker(adminUser, {
      profileType: "BRIDE",
      firstName: "Meera",
      surname: "Joshi",
      dateOfBirth: "1991-01-01",
      timeOfBirth: "07:47",
      seekerEmail: "riya@gmail.com",
    });

    const { GET: getSeekerRoute, PUT: putSeekerRoute } = await import(
      "@/app/api/seekers/[seekerUniqueId]/route"
    );
    const EditBioDataPage = (await import("@/app/editBioData/[seekerUniqueId]/page")).default;
    const AddProfilePage = (await import("@/app/addprofile/page")).default;

    // 1. Unauthenticated redirected on /addprofile and /editBioData
    mockSessionHolder.user = null;
    await expect(
      AddProfilePage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow(/NEXT_REDIRECT/);
    await expect(
      EditBioDataPage({
        params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }),
      })
    ).rejects.toThrow(/NEXT_REDIRECT/);

    // 2. Unrelated seeker B gets 403 on GET, PUT, and Page
    await bindLegacySeeker(seekerB);
    const forbiddenGet = await getSeekerRoute(
      new NextRequest(`http://localhost:3000/api/seekers/${adminCreated.seekerUniqueId}`),
      { params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }) }
    );
    expect(forbiddenGet.status).toBe(403);

    const forbiddenPut = await putSeekerRoute(
      new NextRequest(`http://localhost:3000/api/seekers/${adminCreated.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ biodata: adminCreated.biodata }),
      }),
      { params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }) }
    );
    expect(forbiddenPut.status).toBe(403);

    const forbiddenHtml = renderToStaticMarkup(
      await EditBioDataPage({
        params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }),
      })
    );
    expect(forbiddenHtml).toContain("403");
    expect(forbiddenHtml).toContain("Unauthorized Access");
    expect(forbiddenHtml).not.toContain("Meera Joshi");

    // 3. Linked seeker A (verified email matches ownerEmail) is authorized & binds ownerUserId
    await bindLegacySeeker(seekerA);
    const ownerHtml = renderToStaticMarkup(
      await EditBioDataPage({
        params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }),
      })
    );
    expect(ownerHtml).toContain("Save Bio-Data");
    expect(ownerHtml).not.toContain("Back to Bride Profile");
    expect(ownerHtml).toContain("Meera Joshi");
    expect(ownerHtml).toContain(adminCreated.seekerUniqueId);

    // Verify ownerUserId was bound to yv_seeker_a
    const linked = await seekerStore.getSeekerById(adminCreated.seekerUniqueId);
    expect(linked?.ownerUserId).toBe("yv_seeker_a");

    // Owner updates bio-data through PUT /api/seekers/[id]
    const updatedPayload = {
      ...adminCreated.biodata,
      contactDetails: [
        { id: "c1", label: "WhatsApp", value: "9876543210", sortOrder: 1 },
      ],
    };
    const ownerPut = await putSeekerRoute(
      new NextRequest(`http://localhost:3000/api/seekers/${adminCreated.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ biodata: updatedPayload }),
      }),
      { params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }) }
    );
    expect(ownerPut.status).toBe(200);
    const ownerPutJson = await ownerPut.json();
    expect(ownerPutJson.seeker.biodata.contactDetails).toHaveLength(1);
    expect(ownerPutJson.seeker.details.some((d: { label: string }) => d.label === "WhatsApp")).toBe(true);

    // 4. Admin can also edit any profile
    mockSessionHolder.user = adminUser;
    const adminPut = await putSeekerRoute(
      new NextRequest(`http://localhost:3000/api/seekers/${adminCreated.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ biodata: updatedPayload }),
      }),
      { params: Promise.resolve({ seekerUniqueId: adminCreated.seekerUniqueId }) }
    );
    expect(adminPut.status).toBe(200);
  });

  it("persists admin-only Bride/Groom images via IDocumentStorage fallback when GitHub is unconnected and serves via /api/config/image", async () => {
    const { POST: settingsPost } = await import("@/app/api/admin/settings/route");
    const { GET: configImgGet } = await import("@/app/api/config/image/route");

    // Seeker cannot modify config images
    await bindLegacySeeker(seekerA);
    const seekerUpload = await settingsPost(
      new NextRequest("http://localhost:3000/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brideSelectionImageBase64: Buffer.from("png-bytes").toString("base64"),
          brideSelectionImageMimeType: "image/png",
        }),
      })
    );
    expect(seekerUpload.status).toBe(403);

    // Admin uploads Bride image + sets adminContactPhone
    mockSessionHolder.user = adminUser;
    const adminUpload = await settingsPost(
      new NextRequest("http://localhost:3000/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brideSelectionImageBase64: Buffer.from("png-bytes").toString("base64"),
          brideSelectionImageMimeType: "image/png",
          adminContactPhone: "+91 9876543210",
        }),
      })
    );
    expect(adminUpload.status).toBe(200);
    const adminUploadJson = await adminUpload.json();
    expect(adminUploadJson.config.brideSelectionImageUrl).toMatch(/^\/api\/config\/image\?slot=bride/);
    expect(adminUploadJson.config.adminContactPhone).toBe("+91 9876543210");

    // Unauthenticated cannot read /api/config/image
    mockSessionHolder.user = null;
    const unauthImg = await configImgGet(
      new NextRequest("http://localhost:3000/api/config/image?slot=bride")
    );
    expect(unauthImg.status).toBe(401);

    // Seeker CAN read configured image via /api/config/image
    await bindLegacySeeker(seekerA);
    const seekerImg = await configImgGet(
      new NextRequest("http://localhost:3000/api/config/image?slot=bride")
    );
    expect(seekerImg.status).toBe(200);
    expect(seekerImg.headers.get("Content-Type")).toBe("image/png");
  });

  it("renders AdminDashboard link to /addprofile (no modal), role-specific AddProfileForm, UnitEditorForm phone input, and EditSeekerBiodataClient", async () => {
    const dashboardHtml = renderToStaticMarkup(
      React.createElement(AdminDashboard, {
        currentUser: adminUser,
        initialProfiles: [],
        initialStats: {
          totalProfiles: 0,
          pendingProfiles: 0,
          verifiedProfiles: 0,
          ignoredProfiles: 0,
          addedByAdmin: 0,
          addedBySeeker: 0,
        },
      })
    );
    expect(dashboardHtml).toContain('href="/addprofile"');
    expect(dashboardHtml).toContain("Add Profile (UnitAdmin)");
    expect(dashboardHtml).toContain('data-testid="unitadmin-unified-table"');
    expect(dashboardHtml).toContain("Total Profiles");
    expect(dashboardHtml).toContain("Not Verified");
    expect(dashboardHtml).toContain("Verified");
    expect(dashboardHtml).toContain("Ignored");
    expect(dashboardHtml).not.toContain("Seeker Profiles");
    expect(dashboardHtml).not.toContain("Seeker ID");
    expect(dashboardHtml).not.toContain("Add Profile as UnitAdmin");

    // Admin AddProfileForm with canonical Bride/Groom default images, no emojis, and ZERO upload controls
    const adminAddHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: adminUser,
        referenceYear: 2026,
      })
    );
    expect(adminAddHtml).toContain("Add Profile as UnitAdmin");
    expect(adminAddHtml).toContain("Bride&#x27;s Profile");
    expect(adminAddHtml).toContain("Groom&#x27;s Profile");
    expect(adminAddHtml).toContain("/images/defaults/bride-default.jpg");
    expect(adminAddHtml).toContain("/images/defaults/groom-default.jpg");
    expect(adminAddHtml).not.toContain("👩");
    expect(adminAddHtml).not.toContain("👨");
    expect(adminAddHtml).not.toContain('type="file"');
    expect(adminAddHtml).not.toContain("Upload Bride Image");
    expect(adminAddHtml).not.toContain("Upload Groom Image");
    expect(adminAddHtml).not.toContain(">Close<");
    expect(adminAddHtml).not.toMatch(/\b(seeker|candidate)\b/i);

    // Selected Bride collapsed compact row + combined Date & time of birth + Admin "Email address"
    const adminSelectedHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: adminUser,
        initialBrideImageUrl: "/api/config/image?slot=bride&v=1",
        initialProfileType: "BRIDE",
        referenceYear: 2026,
      })
    );
    expect(adminSelectedHtml).toContain('data-testid="selected-profile-type-bar"');
    expect(adminSelectedHtml).toContain("Bride&#x27;s Profile");
    expect(adminSelectedHtml).toContain("Change");
    expect(adminSelectedHtml).toContain("/api/config/image?slot=bride");
    expect(adminSelectedHtml).not.toContain("Groom&#x27;s Profile");
    expect(adminSelectedHtml).toContain("Date &amp; time of birth");
    expect(adminSelectedHtml).toContain('value="1991-01-01"');
    expect(adminSelectedHtml).toContain(">AM<");
    expect(adminSelectedHtml).toContain(">PM<");
    expect(adminSelectedHtml).toContain("Email address");
    expect(adminSelectedHtml).not.toContain("Seeker’s email address");
    expect(adminSelectedHtml).not.toMatch(/\b(seeker|candidate)\b/i);

    // Reopened picker allows switching back between Bride and Groom and preserves selected state
    const adminReopenedHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: adminUser,
        initialProfileType: "BRIDE",
        initialTypePickerOpen: true,
        referenceYear: 2026,
      })
    );
    expect(adminReopenedHtml).toContain("Bride&#x27;s Profile");
    expect(adminReopenedHtml).toContain("Groom&#x27;s Profile");
    expect(adminReopenedHtml).toContain('data-testid="manual-direction-BRIDE" data-selected="true"');
    expect(adminReopenedHtml).toContain('data-testid="manual-direction-GROOM" data-selected="false"');
    expect(adminReopenedHtml).toContain("Bride’s Initial Details");
    expect(adminReopenedHtml).not.toMatch(/\b(seeker|candidate)\b/i);

    // Non-admin AddProfileForm with configured custom images, NO upload controls, NO email input, NO seeker/candidate wording
    const seekerAddHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: seekerA,
        initialBrideImageUrl: "/api/config/image?slot=bride&v=1",
        initialGroomImageUrl: "/api/config/image?slot=groom&v=1",
        referenceYear: 2026,
      })
    );
    expect(seekerAddHtml).toContain("Add Profile");
    expect(seekerAddHtml).not.toContain("Add Profile as Seeker");
    expect(seekerAddHtml).toContain("/api/config/image?slot=bride");
    expect(seekerAddHtml).toContain("/api/config/image?slot=groom");
    expect(seekerAddHtml).not.toContain('type="file"');
    expect(seekerAddHtml).not.toContain("Upload Bride Image");
    expect(seekerAddHtml).not.toContain("Upload Groom Image");
    expect(seekerAddHtml).not.toContain("Seeker’s email address");
    expect(seekerAddHtml).not.toContain(">Close<");
    expect(seekerAddHtml).not.toMatch(/\b(seeker|candidate)\b/i);

    const seekerSelectedHtml = renderToStaticMarkup(
      React.createElement(AddProfileForm, {
        currentUser: seekerA,
        initialProfileType: "GROOM",
        referenceYear: 2026,
      })
    );
    expect(seekerSelectedHtml).toContain("Groom’s Initial Details");
    expect(seekerSelectedHtml).toContain("Date &amp; time of birth");
    expect(seekerSelectedHtml).not.toContain('name="email"');
    expect(seekerSelectedHtml).not.toMatch(/\b(seeker|candidate)\b/i);

    // UnitEditorForm includes UnitAdmin Phone Number & UnitAdmin Email Addresses
    const nowIso = "2026-12-11T10:00:00Z";
    const unitEditorHtml = renderToStaticMarkup(
      React.createElement(UnitEditorForm, {
        mode: "edit",
        actorRole: "UNIT_ADMIN",
        submitApiUrl: "/api/unitadmin/units/vastalliance",
        backHref: "/unitadmin",
        initialUnit: {
          unitId: "vastalliance",
          slug: "vastalliance",
          name: "VastAlliance",
          displayName: "VastAlliance",
          unitAdmins: [],
          unitAdminEmails: ["unitadmin@yetvast.com"],
          unitAdminPhone: "+91 9876543210",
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
          createdAt: nowIso,
          updatedAt: nowIso,
          createdByYvUserId: "vmv_admin",
          createdByUserId: "vmv_admin",
          isLegacyDefaultUnit: true,
        },
      })
    );
    expect(unitEditorHtml).toContain("UnitAdmin Phone Number");
    expect(unitEditorHtml).toContain("+91 9876543210");
    expect(unitEditorHtml).toContain("unitadmin@yetvast.com");

    // EditSeekerBiodataClient renders the established 5-section BiodataReviewEditor
    const sampleSeeker = await seekerService.createSeeker(adminUser, {
      profileType: "GROOM",
      firstName: "Rohan",
      surname: "Sharma",
      dateOfBirth: "1991-01-01",
      timeOfBirth: "07:47",
      seekerEmail: "rohan@example.com",
    });
    const editHtml = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: sampleSeeker,
        currentUser: adminUser,
      })
    );
    expect(editHtml).toContain("Save Bio-Data");
    expect(editHtml).not.toContain(">Groom Details<");
    expect(editHtml).not.toContain("Candidate Details");
    expect(editHtml).toContain("Upload Photos / Bio-Data");
    expect(editHtml).toContain("Groom Name");
    expect(editHtml).toContain('id="profile-type-select"');
    expect(editHtml).not.toContain('value="Gender"');
    expect(editHtml).toContain("Employment Details");
    expect(editHtml).toContain("Education Details");
    expect(editHtml).toContain("Family Details");
    expect(editHtml).toContain("Contact Details");
    expect(editHtml).toContain('value="Rohan Sharma"');
    expect(editHtml).toContain('value="1991-01-01"');
    expect(editHtml).toContain('value="07:47"');
    expect(editHtml).toContain("1991-Jan-01 07:47 AM");
  });
});
