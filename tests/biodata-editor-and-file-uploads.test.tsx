import fs from "fs/promises";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearApplicationDiscoveryCache } from "@yetvast/auth/server";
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
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import {
  buildStoredSeekerFileName,
  MAX_SEEKER_FILE_BYTES,
  MAX_SEEKER_TOTAL_BYTES,
  validateSeekerUploadFileMetadata,
} from "@/lib/seeker/file-validation";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { UploadedFilesSection } from "@/components/biodata/UploadedFilesSection";
import { BiodataPreview } from "@/components/document/BiodataPreview";
import { BiodataProfileView } from "@/components/document/BiodataProfileView";
import { SeekerOnboarding } from "@/components/seeker/SeekerOnboarding";
import { seekerService } from "@/services/seeker.service";
import { seekerFileService } from "@/services/seeker-file.service";
import {
  GET as unitFilesGet,
  POST as unitFilesPost,
} from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/route";
import {
  DELETE as unitFileDelete,
  GET as unitFileGet,
} from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/files/[fileId]/route";
import { PUT as unitSeekerPut } from "@/app/api/units/[unitSlug]/seekers/[seekerUniqueId]/route";
import type { SeekerUploadedFileDto } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";
import { createMockYetVastCentralStorage } from "./helpers/mock-yetvast-central-storage";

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/alpha/editBioData/mock",
}));

vi.mock("@/lib/auth/session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/session")>();
  return {
    ...actual,
    getSessionUser: vi.fn(async () => mockSessionHolder.user),
  };
});

// Valid minimal magic-byte payloads (unique per index to avoid SHA-256 dedup collisions)
function makeJpgBytes(tag = 1): Buffer {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, tag & 0xff, (tag >> 8) & 0xff]);
}

function makePngBytes(tag = 1): Buffer {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, tag & 0xff, (tag >> 8) & 0xff,
  ]);
}

function makeWebpBytes(tag = 1): Buffer {
  return Buffer.from([
    0x52, 0x49, 0x46, 0x46,
    0x24, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
    0x56, 0x50, 0x38, tag & 0xff,
  ]);
}

function makePdfBytes(tag = 1): Buffer {
  return Buffer.from(`%PDF-1.4\n% sample biodata document #${tag}\n%%EOF\n`, "utf-8");
}

function makeUnit(params: {
  unitId: string;
  slug: string;
  name: string;
  adminUserId: string;
  adminEmail: string;
}): UnitRecord {
  const now = "2026-12-22T15:30:00.000Z";
  return {
    unitId: params.unitId,
    slug: params.slug,
    name: params.name,
    displayName: params.name,
    unitAdmins: [
      {
        yvUserId: params.adminUserId,
        email: params.adminEmail,
        displayName: `${params.name} Admin`,
        status: "ACTIVE",
        assignedAt: now,
        assignedByYvUserId: "vmv_admin_root",
        updatedAt: now,
      },
    ],
    unitAdminEmails: [params.adminEmail],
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

function buildFormData(files: Array<{ name: string; type: string; bytes: Buffer }>, extras?: Record<string, string>) {
  const fd = new FormData();
  if (extras) {
    for (const [k, v] of Object.entries(extras)) {
      fd.append(k, v);
    }
  }
  for (const f of files) {
    fd.append("files[]", new File([new Uint8Array(f.bytes)], f.name, { type: f.type }));
  }
  return fd;
}

describe("VMV Biodata Editor UI, Bride/Groom Terminology & GitHub File Uploads", () => {
  const originalFetch = globalThis.fetch;
  const savedEnv = { ...process.env };

  let vmvStore: InMemoryVmvControlPlaneStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let unitA: UnitRecord;
  let unitB: UnitRecord;
  let mockCentral: ReturnType<typeof createMockYetVastCentralStorage>;

  const unitAAdmin: VastSessionUser = {
    yvUserId: "unitadmin_alpha",
    role: "UNIT_ADMIN",
    displayName: "Alpha Admin",
    email: "admin@alpha.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T15:30:00.000Z",
    sessionId: "sess_admin_alpha",
  };

  const unitBAdmin: VastSessionUser = {
    yvUserId: "unitadmin_beta",
    role: "UNIT_ADMIN",
    displayName: "Beta Admin",
    email: "admin@beta.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T15:30:00.000Z",
    sessionId: "sess_admin_beta",
  };

  const seekerOwner: VastSessionUser = {
    yvUserId: "yv_seeker_bride_01",
    role: "SEEKER",
    displayName: "Riya Patel",
    email: "riya@example.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T15:30:00.000Z",
    sessionId: "sess_seeker_bride_01",
  };

  const otherSeeker: VastSessionUser = {
    yvUserId: "yv_seeker_other_02",
    role: "SEEKER",
    displayName: "Other User",
    email: "other@example.test",
    emailVerified: true,
    provider: "google",
    authenticatedAt: "2026-12-22T15:30:00.000Z",
    sessionId: "sess_seeker_other_02",
  };

  async function bindSeekerSession(user: VastSessionUser, unit: UnitRecord) {
    mockSessionHolder.user = user;
    const res = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: user.yvUserId,
      unitId: unit.unitId,
      unitSlug: unit.slug,
      email: user.email,
      emailNormalized: user.email ? user.email.trim().toLowerCase() : null,
      emailVerified: true,
      displayName: user.displayName,
      now: new Date("2026-12-22T15:30:00.000Z"),
    });
    if (!res.ok) throw new Error(res.message);
    const signed = signSeekerContextToken({ seeker: res.seeker, sessionUser: user });
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signed.token;
    return res.seeker;
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    process.env = {
      ...savedEnv,
      NODE_ENV: "test",
      SESSION_SECRET: "vmv-biodata-upload-test-secret-32chars!",
      YETVAST_VMV_ADMIN_USER_ID: "vmv_admin_root",
      YETVAST_AUTH_ORIGIN: "https://auth.yetvast.com",
      NEXT_PUBLIC_APP_ORIGIN: "http://localhost:3000",
      YETVAST_AUTH_CLIENT_SECRET: "vmv-central-test-secret-999",
      GITHUB_REPO_BRANCH: "main",
    };
    clearApplicationDiscoveryCache();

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

    unitA = makeUnit({
      unitId: "alpha_unit2026Dec22153000",
      slug: "alpha",
      name: "Alpha Unit",
      adminUserId: unitAAdmin.yvUserId,
      adminEmail: unitAAdmin.email!,
    });
    unitB = makeUnit({
      unitId: "beta_unit2026Dec22153000",
      slug: "beta",
      name: "Beta Unit",
      adminUserId: unitBAdmin.yvUserId,
      adminEmail: unitBAdmin.email!,
    });
    await vmvStore.createUnitAtomic(unitA);
    await vmvStore.createUnitAtomic(unitB);

    mockCentral = createMockYetVastCentralStorage({
      expectedClientSecret: "vmv-central-test-secret-999",
      assignedOwner: "yetvast-central-org",
      primaryOrigin: "http://localhost:3000",
    });
    globalThis.fetch = mockCentral.fetchImpl;
    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env = savedEnv;
    vi.restoreAllMocks();
  });

  it("enforces CSS Modules alignment, box-sizing, responsive breakpoints, and zero Tailwind utilities", async () => {
    const editorCss = await fs.readFile(
      path.join(process.cwd(), "components/document/DocumentProcessing.module.css"),
      "utf-8"
    );
    const editWrapperCss = await fs.readFile(
      path.join(process.cwd(), "components/biodata/EditSeekerBiodata.module.css"),
      "utf-8"
    );
    const uploadsCss = await fs.readFile(
      path.join(process.cwd(), "components/biodata/UploadedFilesSection.module.css"),
      "utf-8"
    );

    // Overflow and alignment protections
    expect(editorCss).toContain("box-sizing: border-box;");
    expect(editorCss).toContain("min-width: 0;");
    expect(editorCss).toContain(".identityFieldsGrid");
    expect(editorCss).toContain(".fieldPairGrid");
    expect(editorCss).toContain("@media (max-width: 900px)");
    expect(editorCss).toContain("@media (max-width: 640px)");
    // Purple theme tokens preserved; no stale Google-blue inline tint
    expect(editorCss).toContain("var(--brand-border)");
    expect(editorCss).toContain("var(--primary)");
    expect(editorCss).not.toContain("66, 133, 244");
    expect(editorCss).not.toContain("#1a73e8");

    expect(editWrapperCss).toContain("box-sizing: border-box;");
    expect(editWrapperCss).toContain("@media (max-width: 640px)");
    expect(uploadsCss).toContain("object-fit: contain;");
    expect(uploadsCss).toContain("@media (max-width: 640px)");

    // Ensure EditSeekerBiodataClient uses CSS Modules, not Tailwind
    const editClientTsx = await fs.readFile(
      path.join(process.cwd(), "components/biodata/EditSeekerBiodataClient.tsx"),
      "utf-8"
    );
    expect(editClientTsx).toContain("./EditSeekerBiodata.module.css");
    expect(editClientTsx).not.toMatch(/className="[^"]*\b(flex|grid|px-|py-|bg-|text-)/);
  });

  it("renders Profile Type dropdown (exactly Bride & Groom), removes Gender field, replaces header Add Detail with Upload Photos / Bio-Data, keeps bottom Add Detail, and applies dynamic Bride/Groom terminology", async () => {
    const bride = await seekerService.createSeeker(
      unitAAdmin,
      {
        profileType: "BRIDE",
        firstName: "Riya",
        surname: "Patel",
        dateOfBirth: "1995-04-12",
        timeOfBirth: "08:30",
        seekerEmail: "riya@example.test",
      },
      { unit: unitA }
    );

    // Inject a legacy Gender row to verify backward-compatible hiding without destructive migration
    const legacyBride = {
      ...bride,
      biodata: {
        ...bride.biodata,
        candidateDetails: [
          ...(bride.biodata.candidateDetails || []),
          { id: "legacy-gender", label: "Gender", value: "Female", sortOrder: 99 },
        ],
      },
    };

    const brideHtml = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: legacyBride,
        currentUser: unitAAdmin,
        unitSlug: unitA.slug,
      })
    );

    // Exactly two options: Bride & Groom
    const selectStart = brideHtml.indexOf('id="profile-type-select"');
    const selectEnd = brideHtml.indexOf("</select>", selectStart);
    expect(selectStart).toBeGreaterThan(-1);
    const selectMarkup = brideHtml.slice(selectStart, selectEnd);
    expect(selectMarkup).toContain('<option value="BRIDE" selected="">Bride</option>');
    expect(selectMarkup).toContain('<option value="GROOM">Groom</option>');
    expect(selectMarkup.match(/<option /g)?.length).toBe(2);

    // No free-text Profile Type input or Gender field in editor UI
    expect(brideHtml).not.toContain('value="Profile Type"');
    expect(brideHtml).not.toContain('value="Gender"');
    expect(brideHtml).not.toContain('aria-label="Gender"');

    // Dynamic Bride terminology & simplified fixed editor layout (no Bride Details heading)
    expect(brideHtml).not.toContain(">Bride Details<");
    expect(brideHtml).not.toContain("Back to Bride Profile");
    expect(brideHtml).toContain("Bride Name");
    expect(brideHtml).toContain("Bride Profile");
    expect(brideHtml).toContain("Upload Photos / Bio-Data");
    expect(brideHtml).not.toContain("Candidate Details");
    expect(brideHtml).not.toContain("Candidate Name");
    // Uploaded Files dropdown hidden before any upload
    expect(brideHtml).not.toContain('data-testid="uploaded-files-dropdown"');

    // Redundant top Edit Bio-Data header row removed; profile identification banner kept
    const fixedFieldsIdx = brideHtml.indexOf('data-testid="fixed-profile-fields"');
    expect(fixedFieldsIdx).toBeGreaterThan(-1);
    expect(brideHtml).toContain(legacyBride.seekerUniqueId);
    expect(brideHtml).not.toContain(">Edit Bio-Data<");
    expect(brideHtml).not.toContain("Long-press drag handles to reorder");

    // 3 fixed fields ordered Name -> Profile Type -> combined Date & Time of Birth, then Square Uploader, then 5-button action bar
    const actionsRowIdx = brideHtml.indexOf('data-testid="quick-section-actions"');
    expect(actionsRowIdx).toBeGreaterThan(fixedFieldsIdx);
    const uploaderIdx = brideHtml.indexOf('data-testid="square-file-uploader"', fixedFieldsIdx);
    const birthIdx = brideHtml.indexOf('data-testid="fixed-birth-datetime-field"', fixedFieldsIdx);
    expect(birthIdx).toBeGreaterThan(fixedFieldsIdx);
    expect(uploaderIdx).toBeGreaterThan(birthIdx);
    expect(actionsRowIdx).toBeGreaterThan(uploaderIdx);
    expect(brideHtml).not.toContain('value="Date of Birth"');
    expect(brideHtml).not.toContain('value="Birth Time"');

    const actionsEndIdx = brideHtml.indexOf("</div>", actionsRowIdx);
    const actionsMarkup = brideHtml.slice(actionsRowIdx, actionsEndIdx);
    expect(actionsMarkup).toContain("Add Detail<");
    expect(actionsMarkup).toContain("Employment Details<");
    expect(actionsMarkup).toContain("Education Details<");
    expect(actionsMarkup).toContain("Family Details<");
    expect(actionsMarkup).toContain("Contact Details<");

    // All four expandable sections are initially collapsed
    expect(actionsMarkup.match(/aria-expanded="false"/g)?.length).toBe(4);
    expect(brideHtml).not.toContain('id="section-employment-details"');
    expect(brideHtml).not.toContain('id="section-education-details"');
    expect(brideHtml).not.toContain('id="section-family-details"');
    expect(brideHtml).not.toContain('id="section-contact-details"');

    // Preview, Inspect JSON, and Save Bio-Data preserved in compact footer
    const saveIdx = brideHtml.indexOf("Save Bio-Data<");
    const previewIdx = brideHtml.indexOf("Preview<");
    const inspectJsonIdx = brideHtml.indexOf("Inspect JSON<");
    expect(saveIdx).toBeGreaterThan(actionsRowIdx);
    expect(previewIdx).toBeGreaterThan(actionsRowIdx);
    expect(inspectJsonIdx).toBeGreaterThan(actionsRowIdx);

    // Groom terminology check + Preview + ProfileView + Validation messages
    const groom = await seekerService.createSeeker(
      unitAAdmin,
      {
        profileType: "GROOM",
        firstName: "Aarav",
        surname: "Mehta",
        dateOfBirth: "1993-02-18",
        timeOfBirth: "10:15",
        seekerEmail: "aarav@example.test",
      },
      { unit: unitA }
    );
    const groomHtml = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: groom,
        currentUser: unitAAdmin,
        unitSlug: unitA.slug,
      })
    );
    expect(groomHtml).not.toContain(">Groom Details<");
    expect(groomHtml).toContain("Groom Name");
    expect(groomHtml).toContain("Groom Profile");
    expect(groomHtml).toContain("Upload Photos / Bio-Data");
    expect(groomHtml).toContain('<option value="GROOM" selected="">Groom</option>');
    expect(groomHtml).not.toContain("Candidate Details");

    // BiodataPreview & BiodataProfileView omit legacy Gender row and display Bride/Groom headings
    const previewHtml = renderToStaticMarkup(
      React.createElement(BiodataPreview, {
        biodata: legacyBride.biodata,
        profileType: "BRIDE",
        onBackToEdit: () => {},
        onSubmit: () => {},
      })
    );
    expect(previewHtml).toContain("Bride Bio-Data");
    expect(previewHtml).toContain("Bride Details");
    expect(previewHtml).toContain("Bride bio-data");
    expect(previewHtml).not.toContain(">Gender<");

    const profileViewHtml = renderToStaticMarkup(
      React.createElement(BiodataProfileView, {
        name: "Aarav Mehta",
        profileType: "GROOM",
        candidateDetails: [
          { id: "1", label: "Profile Type", value: "Groom" },
          { id: "2", label: "Gender", value: "Male" },
        ],
        contactDetails: [],
      })
    );
    expect(profileViewHtml).toContain("Groom Details");
    expect(profileViewHtml).toContain("Groom Bio-Data");
    expect(profileViewHtml).not.toContain(">Gender<");

    // Validation messages adapt dynamically
    const brideValidation = validateBiodata(
      { ...bride.biodata, fullName: "", candidateNames: ["A", "B"], provenance: { fullName: { field: "fullName", status: "uncertain" } } },
      { profileType: "BRIDE" }
    );
    expect(brideValidation.isValid).toBe(false);
    expect(brideValidation.warnings[0]?.message).toContain("bride names");

    const groomTerms = getProfileTerminology("GROOM");
    expect(groomTerms.photosLabel).toBe("Groom photos");
    expect(groomTerms.biodataLabel).toBe("Groom bio-data");
    expect(groomTerms.uploadButtonLabel).toBe("Upload Photos / Bio-Data");

    // SeekerOnboarding uses dynamic Bride/Groom copy
    const onboardingHtml = renderToStaticMarkup(
      React.createElement(SeekerOnboarding, {
        currentUser: seekerOwner,
        existingSubmission: {
          submissionId: "sub_1",
          uid: seekerOwner.yvUserId,
          userDisplayName: "Riya",
          userEmail: "riya@example.test",
          selection: "LOOKING_FOR_BRIDE",
          seekerGender: "MALE",
          candidateGender: "FEMALE",
          lookingFor: "FEMALE",
          candidateName: "Meera Nair",
          isTestSubmission: false,
          profileStatus: "PENDING_REVIEW",
          documentPaths: [],
          documentCount: 0,
          createdAt: "2026-12-22T15:30:00.000Z",
          updatedAt: "2026-12-22T15:30:00.000Z",
        },
      })
    );
    expect(onboardingHtml).toContain("Bride Bio-Data Submitted!");
    expect(onboardingHtml).toContain("Bride Profile");
  });

  it("persists Profile Type changes via PUT and rejects invalid Profile Type server-side", async () => {
    const profile = await seekerService.createSeeker(
      unitAAdmin,
      {
        profileType: "BRIDE",
        firstName: "Ananya",
        surname: "Rao",
        dateOfBirth: "1996-03-10",
        timeOfBirth: "06:45",
        seekerEmail: "ananya@example.test",
      },
      { unit: unitA }
    );

    mockSessionHolder.user = unitAAdmin;

    // Invalid Profile Type rejected with 400
    const badRes = await unitSeekerPut(
      new NextRequest(`http://localhost:3000/api/units/alpha/seekers/${profile.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ biodata: profile.biodata, profileType: "OTHER" }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: profile.seekerUniqueId }) }
    );
    expect(badRes.status).toBe(400);

    // Valid switch BRIDE -> GROOM persists and updates derived fields
    const okRes = await unitSeekerPut(
      new NextRequest(`http://localhost:3000/api/units/alpha/seekers/${profile.seekerUniqueId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ biodata: profile.biodata, profileType: "GROOM" }),
      }),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: profile.seekerUniqueId }) }
    );
    expect(okRes.status).toBe(200);
    const updated = (await okRes.json()).seeker;
    expect(updated.profileType).toBe("GROOM");
    expect(updated.candidateIdentity).toBe("Groom");
    expect(updated.candidateGender).toBe("MALE");
    expect(updated.biodata.candidateNameLabel).toBe("Groom Name");
    expect(
      updated.biodata.candidateDetails.find((d: { label: string }) => d.label === "Profile Type")?.value
    ).toBe("Groom");
  });

  it("uploads JPG, JPEG, PNG, WEBP, and PDF into the Seeker's central GitHub folder, tracks manifest metadata, previews inline, deletes individually, and never reuses file indexes", async () => {
    // 1. UnitAdmin creates a pending Seeker registration first (no yvUserId yet)
    const pendingReg = await vmvSeekerStore.createPendingSeekerAtomic({
      unitId: unitA.unitId,
      unitSlug: unitA.slug,
      email: "riya@example.test",
      emailNormalized: "riya@example.test",
      displayName: "Riya Patel",
      createdByYvUserId: unitAAdmin.yvUserId,
      now: new Date("2026-12-22T15:00:00.000Z"),
    });
    if (!pendingReg.ok) throw new Error(pendingReg.message);
    const pendingSeekerId = pendingReg.seeker.seekerId;
    expect(pendingSeekerId.startsWith("pending_")).toBe(true);

    // 2. UnitAdmin creates Candidate profile linked by email
    const candidate = await seekerService.createSeeker(
      unitAAdmin,
      {
        profileType: "BRIDE",
        firstName: "Riya",
        surname: "Patel",
        dateOfBirth: "1995-04-12",
        timeOfBirth: "08:30",
        seekerEmail: "riya@example.test",
      },
      { unit: unitA }
    );

    mockSessionHolder.user = unitAAdmin;

    // 3. Upload 5 valid files (JPG, JPEG, PNG, WEBP, PDF) while spoofing seekerId/repo in FormData
    const uploadReq = new NextRequest(
      `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
      {
        method: "POST",
        body: buildFormData(
          [
            { name: "Bride Photo.jpg", type: "image/jpeg", bytes: makeJpgBytes(1) },
            { name: "Portrait.jpeg", type: "image/jpeg", bytes: makeJpgBytes(2) },
            { name: "Family.png", type: "image/png", bytes: makePngBytes(3) },
            { name: "Horoscope.webp", type: "image/webp", bytes: makeWebpBytes(4) },
            { name: "Bride Biodata.pdf", type: "application/pdf", bytes: makePdfBytes(5) },
          ],
          {
            seekerId: "spoofed_attacker_id",
            unitId: unitB.unitId,
            githubPath: "appData/units/evil/hacked.pdf",
          }
        ),
      }
    );

    const uploadRes = await unitFilesPost(uploadReq, {
      params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }),
    });
    expect(uploadRes.status).toBe(201);
    const uploadJson = await uploadRes.json();

    expect(uploadJson.uploadCount).toBe(5);
    expect(uploadJson.remainingSlots).toBe(2);
    expect(uploadJson.maxFiles).toBe(7);
    // Uses pending Seeker registration ID, NEVER UnitAdmin ID and NEVER spoofed ID
    expect(uploadJson.storageSeekerId).toBe(pendingSeekerId);
    expect(uploadJson.storageSeekerId).not.toBe(unitAAdmin.yvUserId);
    expect(uploadJson.storageSeekerId).not.toBe("spoofed_attacker_id");

    // Never leaks GitHub credentials, owner, or raw GitHub URLs
    const serializedResponse = JSON.stringify(uploadJson);
    expect(serializedResponse).not.toContain("vmv-central-test-secret-999");
    expect(serializedResponse).not.toContain("github.com");
    expect(serializedResponse).not.toContain("yetvast-central-org");

    // Verify exact GitHub folder structure & filenames
    const repoPaths = Array.from(mockCentral.repoFiles.keys());
    const expectedPrefix = `appData/units/${unitA.unitId}/seekers/${pendingSeekerId}/biodata/`;
    expect(repoPaths.every((p) => p.startsWith(expectedPrefix))).toBe(true);
    expect(repoPaths.some((p) => p.endsWith("/manifest.json"))).toBe(true);
    expect(repoPaths.some((p) => new RegExp(`/${candidate.seekerUniqueId}_photo1\\.jpg$`).test(p))).toBe(true);
    expect(repoPaths.some((p) => /\/05_\d{4}[A-Z][a-z]{2}\d{8}_bride-biodata\.pdf$/.test(p))).toBe(true);

    // 4. Subsequent identity linking promotes vmv_seekers doc ID, while storage ownership stays pinned!
    const linkedSeeker = await bindSeekerSession(seekerOwner, unitA);
    expect(linkedSeeker.seekerId).not.toBe(pendingSeekerId);
    expect(linkedSeeker.previousPendingSeekerId).toBe(pendingSeekerId);

    const listAfterLinkRes = await unitFilesGet(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(listAfterLinkRes.status).toBe(200);
    const listAfterLink = await listAfterLinkRes.json();
    expect(listAfterLink.source).toBe("github_manifest");
    expect(listAfterLink.storageSeekerId).toBe(pendingSeekerId);
    expect(listAfterLink.files).toHaveLength(5);

    // 5. Image preview & PDF preview via authorized server proxy
    const jpgFile = listAfterLink.files[0] as SeekerUploadedFileDto;
    const pdfFile = listAfterLink.files[4] as SeekerUploadedFileDto;

    const imgPreviewRes = await unitFileGet(
      new NextRequest(`http://localhost:3000${jpgFile.previewUrl}`),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          seekerUniqueId: candidate.seekerUniqueId,
          fileId: jpgFile.fileId,
        }),
      }
    );
    expect(imgPreviewRes.status).toBe(200);
    expect(imgPreviewRes.headers.get("Content-Type")).toBe("image/jpeg");
    expect(imgPreviewRes.headers.get("Content-Disposition")).toContain("inline");
    expect(imgPreviewRes.headers.get("X-Content-Type-Options")).toBe("nosniff");

    const pdfPreviewRes = await unitFileGet(
      new NextRequest(`http://localhost:3000${pdfFile.previewUrl}`),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          seekerUniqueId: candidate.seekerUniqueId,
          fileId: pdfFile.fileId,
        }),
      }
    );
    expect(pdfPreviewRes.status).toBe(200);
    expect(pdfPreviewRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfPreviewRes.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(pdfPreviewRes.headers.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");

    // 6. Individual file deletion frees capacity without affecting other files
    const deleteRes = await unitFileDelete(
      new NextRequest(`http://localhost:3000${jpgFile.previewUrl}`, { method: "DELETE" }),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          seekerUniqueId: candidate.seekerUniqueId,
          fileId: jpgFile.fileId,
        }),
      }
    );
    expect(deleteRes.status).toBe(200);
    const deleteJson = await deleteRes.json();
    expect(deleteJson.deleted).toBe(true);
    expect(deleteJson.uploadCount).toBe(4);
    expect(deleteJson.remainingSlots).toBe(3);
    expect(deleteJson.files.some((f: SeekerUploadedFileDto) => f.fileId === jpgFile.fileId)).toBe(false);
    expect(deleteJson.files.some((f: SeekerUploadedFileDto) => f.fileId === pdfFile.fileId)).toBe(true);

    // 7. Re-uploading uses next unique monotonic index (06), NOT reusing deleted index (01)
    const reUploadRes = await unitFilesPost(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
        {
          method: "POST",
          body: buildFormData([
            { name: "New Photo.jpg", type: "image/jpeg", bytes: makeJpgBytes(99) },
          ]),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(reUploadRes.status).toBe(201);
    const reUploadJson = await reUploadRes.json();
    expect(reUploadJson.uploaded[0].fileIndex).toBe(6);
    expect(reUploadJson.uploaded[0].storedFileName).toBe(`${candidate.seekerUniqueId}_photo5.jpg`);
    expect(reUploadJson.uploadCount).toBe(5);

    // 8. UploadedFilesSection renders collapsed by default, and renders previews only when expanded
    const collapsedHtml = renderToStaticMarkup(
      React.createElement(UploadedFilesSection, {
        files: reUploadJson.files,
        uploadCount: reUploadJson.uploadCount,
        profileType: "BRIDE",
        onDeleteFile: async () => {},
      })
    );
    expect(collapsedHtml).toContain("Uploaded Files (5)");
    expect(collapsedHtml).toContain("Uploaded Files: 5 / 7");
    expect(collapsedHtml).toContain('aria-expanded="false"');
    expect(collapsedHtml).not.toContain("Bride Biodata.pdf");
    expect(collapsedHtml).not.toContain("<img");

    const expandedHtml = renderToStaticMarkup(
      React.createElement(UploadedFilesSection, {
        files: reUploadJson.files,
        uploadCount: reUploadJson.uploadCount,
        profileType: "BRIDE",
        defaultExpanded: true,
        onDeleteFile: async () => {},
      })
    );
    expect(expandedHtml).toContain('aria-expanded="true"');
    expect(expandedHtml).toContain("05 — Bride Biodata.pdf");
    expect(expandedHtml).toContain("06 — New Photo.jpg");
    expect(expandedHtml).toContain("<img");
    expect(expandedHtml).toContain("Delete");
  });

  it("rejects unsupported files, spoofed magic bytes, duplicates, oversized files, and aggregate >50MB", async () => {
    const candidate = await seekerService.createSeeker(
      unitAAdmin,
      {
        profileType: "GROOM",
        firstName: "Vikram",
        surname: "Shah",
        dateOfBirth: "1992-05-05",
        timeOfBirth: "11:00",
        seekerEmail: "vikram@example.test",
      },
      { unit: unitA }
    );
    mockSessionHolder.user = unitAAdmin;

    // Extension & MIME validation helper checks
    expect(
      validateSeekerUploadFileMetadata({ name: "script.exe", type: "application/octet-stream", size: 100 }).valid
    ).toBe(false);
    expect(
      validateSeekerUploadFileMetadata({ name: "anim.gif", type: "image/gif", size: 100 }).valid
    ).toBe(false);
    expect(
      validateSeekerUploadFileMetadata({ name: "vector.svg", type: "image/svg+xml", size: 100 }).valid
    ).toBe(false);
    expect(
      validateSeekerUploadFileMetadata({ name: "mismatch.jpg", type: "application/pdf", size: 100 }).valid
    ).toBe(false);
    expect(
      validateSeekerUploadFileMetadata({ name: "empty.png", type: "image/png", size: 0 }).valid
    ).toBe(false);
    expect(
      validateSeekerUploadFileMetadata({
        name: "huge.pdf",
        type: "application/pdf",
        size: MAX_SEEKER_FILE_BYTES + 1,
      }).valid
    ).toBe(false);

    // Server rejects spoofed magic bytes (text bytes disguised as PNG)
    const spoofRes = await unitFilesPost(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
        {
          method: "POST",
          body: buildFormData([
            { name: "fake.png", type: "image/png", bytes: Buffer.from("not actually a png file") },
          ]),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(spoofRes.status).toBe(400);

    // Server rejects duplicate content inside same batch
    const dupBatchRes = await unitFilesPost(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
        {
          method: "POST",
          body: buildFormData([
            { name: "a.jpg", type: "image/jpeg", bytes: makeJpgBytes(42) },
            { name: "b.jpg", type: "image/jpeg", bytes: makeJpgBytes(42) },
          ]),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(dupBatchRes.status).toBe(409);

    // Server rejects aggregate size > 50 MB via seekerFileService
    const big1 = Buffer.alloc(14 * 1024 * 1024);
    makePdfBytes(1).copy(big1);
    const big2 = Buffer.alloc(14 * 1024 * 1024);
    makePdfBytes(2).copy(big2);
    const big3 = Buffer.alloc(14 * 1024 * 1024);
    makePdfBytes(3).copy(big3);
    const big4 = Buffer.alloc(9 * 1024 * 1024);
    makePdfBytes(4).copy(big4);
    expect(big1.byteLength + big2.byteLength + big3.byteLength + big4.byteLength).toBeGreaterThan(
      MAX_SEEKER_TOTAL_BYTES
    );

    const adminCtx = {
      session: {
        isValid: true,
        sessionId: "s",
        issuedAt: "2026-12-22T15:30:00.000Z",
        expiresAt: "2026-12-29T15:30:00.000Z",
        revoked: false,
      },
      user: unitAAdmin,
      userId: unitAAdmin.yvUserId,
      platformRole: "UNIT_ADMIN" as const,
      unitRole: "UNIT_ADMIN" as const,
      assignedUnitIds: [unitA.unitId],
      activeUnitId: unitA.unitId,
      unitSlug: unitA.slug,
    };

    await expect(
      seekerFileService.uploadFiles(
        candidate.seekerUniqueId,
        [
          { name: "p1.pdf", mimeType: "application/pdf", size: big1.byteLength, buffer: big1 },
          { name: "p2.pdf", mimeType: "application/pdf", size: big2.byteLength, buffer: big2 },
          { name: "p3.pdf", mimeType: "application/pdf", size: big3.byteLength, buffer: big3 },
          { name: "p4.pdf", mimeType: "application/pdf", size: big4.byteLength, buffer: big4 },
        ],
        adminCtx,
        unitA
      )
    ).rejects.toThrow(/50 MB/);
  });

  it("enforces the 7-file limit under concurrent uploads, blocks cross-unit and unauthorized access, and rolls back / preserves state on GitHub failures", async () => {
    const candidate = await seekerService.createSeeker(
      unitAAdmin,
      {
        profileType: "BRIDE",
        firstName: "Diya",
        surname: "Kulkarni",
        dateOfBirth: "1994-09-20",
        timeOfBirth: "14:05",
        seekerEmail: "riya@example.test",
      },
      { unit: unitA }
    );

    mockSessionHolder.user = unitAAdmin;

    // Upload 6 files first
    const sixRes = await unitFilesPost(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
        {
          method: "POST",
          body: buildFormData(
            Array.from({ length: 6 }, (_, i) => ({
              name: `photo-${i + 1}.jpg`,
              type: "image/jpeg",
              bytes: makeJpgBytes(i + 10),
            }))
          ),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(sixRes.status).toBe(201);

    // Concurrent race: 2 simultaneous uploads vying for the single remaining 7th slot
    const [race1, race2] = await Promise.all([
      unitFilesPost(
        new NextRequest(
          `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
          {
            method: "POST",
            body: buildFormData([
              { name: "race-a.png", type: "image/png", bytes: makePngBytes(101) },
            ]),
          }
        ),
        { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
      ),
      unitFilesPost(
        new NextRequest(
          `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
          {
            method: "POST",
            body: buildFormData([
              { name: "race-b.png", type: "image/png", bytes: makePngBytes(102) },
            ]),
          }
        ),
        { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
      ),
    ]);
    const statuses = [race1.status, race2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const afterRace = await getUnitDataPlane(unitA).seekers.getSeekerById(candidate.seekerUniqueId);
    expect(afterRace?.uploadedFiles).toHaveLength(7);
    const winningFile = afterRace!.uploadedFiles![0]!;

    // GitHub API failure on DELETE preserves metadata (never silently drops file)
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if (bodyStr.includes('"operation":"delete_file"')) {
        return new Response(
          JSON.stringify({ error: "PROVIDER_UNAVAILABLE", message: "GitHub outage" }),
          { status: 503, headers: { "Content-Type": "application/json" } }
        );
      }
      return origFetch(input, init);
    };

    const failDelRes = await unitFileDelete(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files/${winningFile.fileId}`,
        { method: "DELETE" }
      ),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          seekerUniqueId: candidate.seekerUniqueId,
          fileId: winningFile.fileId,
        }),
      }
    );
    expect(failDelRes.status).toBe(503);
    const stillPresent = await getUnitDataPlane(unitA).seekers.getSeekerById(
      candidate.seekerUniqueId
    );
    expect(stillPresent?.uploadedFiles).toHaveLength(7);

    // GitHub API failure on UPLOAD releases reservation cleanly
    globalThis.fetch = origFetch;
    await unitFileDelete(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files/${winningFile.fileId}`,
        { method: "DELETE" }
      ),
      {
        params: Promise.resolve({
          unitSlug: "alpha",
          seekerUniqueId: candidate.seekerUniqueId,
          fileId: winningFile.fileId,
        }),
      }
    );

    mockCentral.setState({
      failOnPathSubstring: "_photo",
      failStatus: 502,
      failMessage: "Simulated GitHub failure",
    });
    const failUploadRes = await unitFilesPost(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`,
        {
          method: "POST",
          body: buildFormData([
            { name: "fail-this.webp", type: "image/webp", bytes: makeWebpBytes(200) },
          ]),
        }
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(failUploadRes.status).toBe(502);
    const afterFailedUpload = await getUnitDataPlane(unitA).seekers.getSeekerById(
      candidate.seekerUniqueId
    );
    expect(afterFailedUpload?.pendingUploadReservations || []).toHaveLength(0);
    expect(afterFailedUpload?.uploadedFiles).toHaveLength(6);

    // Unauthorized checks: unauthenticated -> 401
    mockSessionHolder.user = null;
    const unauthRes = await unitFilesGet(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(unauthRes.status).toBe(401);

    // Unrelated Seeker -> 403
    await bindSeekerSession(otherSeeker, unitA);
    const otherRes = await unitFilesGet(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(otherRes.status).toBe(403);

    // Cross-unit UnitAdmin (Beta Admin accessing Alpha Unit) -> 403
    mockSessionHolder.user = unitBAdmin;
    mockCookiesHolder.values = {};
    const crossAdminRes = await unitFilesGet(
      new NextRequest(
        `http://localhost:3000/api/units/alpha/seekers/${candidate.seekerUniqueId}/files`
      ),
      { params: Promise.resolve({ unitSlug: "alpha", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(crossAdminRes.status).toBe(403);

    // Cross-unit access via Beta route slug for Alpha candidate -> 404
    const crossRouteRes = await unitFilesGet(
      new NextRequest(
        `http://localhost:3000/api/units/beta/seekers/${candidate.seekerUniqueId}/files`
      ),
      { params: Promise.resolve({ unitSlug: "beta", seekerUniqueId: candidate.seekerUniqueId }) }
    );
    expect(crossRouteRes.status).toBe(404);
  });
});
