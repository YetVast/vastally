import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import zlib from "zlib";
import os from "os";
import path from "path";
import fs from "fs/promises";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getUnitDataPlane,
  resetAllStoresForTesting,
  setConfigStoreForTesting,
  setGitHubConnectionStoreForTesting,
  setProfileStoreForTesting,
  setSeekerStoreForTesting,
  setVmvControlPlaneStoreForTesting,
  setVmvSeekerStoreForTesting,
} from "@/lib/db";
import { InMemoryConfigStore } from "@/lib/db/in-memory-config-store";
import { InMemoryGitHubConnectionStore } from "@/lib/db/in-memory-github-connection-store";
import { InMemoryProfileStore } from "@/lib/db/in-memory-store";
import { InMemorySeekerStore } from "@/lib/db/in-memory-seeker-store";
import { InMemoryVmvControlPlaneStore } from "@/lib/db/in-memory-vmv-store";
import { InMemoryVmvSeekerStore } from "@/lib/db/in-memory-vmv-seeker-store";
import {
  SEEKER_CONTEXT_COOKIE_NAME,
  signSeekerContextToken,
} from "@/lib/auth/seeker-context";
import {
  LocalPrivateDocumentStorage,
  setDocumentStorageForTesting,
} from "@/lib/storage";
import { generateTemporaryProfileId } from "@/lib/seeker/profile";
import {
  formatProfileStatusLabel,
  normalizeProfileStatus,
} from "@/lib/seeker/status";
import { extractWordDocument } from "@/lib/document-processing/extraction/docxExtractor";
import { extractExcelWorkbook } from "@/lib/document-processing/extraction/excelExtractor";
import { splitMultipleBiodatas } from "@/lib/document-processing/parsing/multiBiodataSplitter";
import {
  profileIngestionService,
  sanitizeSeekerForClient,
} from "@/services/profile-ingestion.service";
import { seekerService } from "@/services/seeker.service";
import { adminProfilesService } from "@/services/admin-profiles.service";
import { allianceService } from "@/services/alliance.service";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { BulkImportPanel } from "@/components/add-profile/BulkImportPanel";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { DEFAULT_LEGACY_UNIT_ID, DEFAULT_LEGACY_UNIT_SLUG } from "@/lib/vmv/slug";
import type { ServerAuthorizationContext, VastSessionUser } from "@/types/user";
import type { UnitRecord } from "@/types/vmv";

(globalThis as unknown as { React: typeof React }).React = React;

const mockSessionHolder: { user: VastSessionUser | null } = { user: null };
const mockCookiesHolder: { values: Record<string, string> } = { values: {} };
const mockImageOcrFn = vi.fn(async (_buf: unknown) => ({
  text: "Candidate Name: Kavya Rao\nDate of Birth: 14-05-1996\nGender: Female\nOccupation: Architect",
  confidence: 91,
}));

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

vi.mock("@/lib/document-processing/extraction/imageExtractor", () => ({
  extractImageText: (src: unknown) => mockImageOcrFn(src),
}));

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

// ---- Synthetic Binary Builders (ZIP/DOCX/XLSX, PDF, PNG, JPEG, OLE2) ----

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let j = 0; j < 8; j++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(files: Array<{ name: string; content: string | Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, "utf8");
    const raw = Buffer.isBuffer(file.content)
      ? file.content
      : Buffer.from(file.content, "utf8");
    const deflated = zlib.deflateRawSync(raw);
    const checksum = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(deflated.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, deflated);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(deflated.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + deflated.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function buildMinimalDocx(paragraphs: string[], tableRows?: Array<[string, string]>): Buffer {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const pXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${esc(p)}</w:t></w:r></w:p>`)
    .join("");

  const tblXml = tableRows
    ? `<w:tbl>${tableRows
        .map(
          ([k, v]) =>
            `<w:tr><w:tc><w:p><w:r><w:t>${esc(k)}</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>${esc(v)}</w:t></w:r></w:p></w:tc></w:tr>`
        )
        .join("")}</w:tbl>`
    : "";

  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${pXml}${tblXml}</w:body></w:document>`;
  return buildZip([{ name: "word/document.xml", content: docXml }]);
}

function buildMinimalXlsx(params: {
  sheetName?: string;
  rows: Array<Array<string | { serialDate: number }>>;
}): Buffer {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const sharedStrings: string[] = [];
  const strIndex = new Map<string, number>();
  const intern = (val: string) => {
    if (!strIndex.has(val)) {
      strIndex.set(val, sharedStrings.length);
      sharedStrings.push(val);
    }
    return strIndex.get(val)!;
  };

  const colLetter = (idx: number) => String.fromCharCode(65 + idx);
  const rowsXml = params.rows
    .map((row, rIdx) => {
      const cellsXml = row
        .map((cell, cIdx) => {
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          if (typeof cell === "object" && "serialDate" in cell) {
            return `<c r="${ref}" s="1"><v>${cell.serialDate}</v></c>`;
          }
          if (!cell) return "";
          const si = intern(cell);
          return `<c r="${ref}" t="s"><v>${si}</v></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join("");

  const sheetName = params.sheetName || "Candidates";
  const workbookXml = `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const relsXml = `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`;
  const sharedXml = `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sharedStrings
    .map((s) => `<si><t>${esc(s)}</t></si>`)
    .join("")}</sst>`;
  const stylesXml = `<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`;
  const sheetXml = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`;

  return buildZip([
    { name: "xl/workbook.xml", content: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", content: relsXml },
    { name: "xl/sharedStrings.xml", content: sharedXml },
    { name: "xl/styles.xml", content: stylesXml },
    { name: "xl/worksheets/sheet1.xml", content: sheetXml },
  ]);
}

function buildMinimalPdf(text: string): Buffer {
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[\r\n]+/g, ") Tj T* (");
  const content = `BT /F1 12 Tf 16 TL 50 700 Td (${escaped}) Tj ET`;
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${content.length} >>
stream
${content}
endstream
endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000068 00000 n 
0000000127 00000 n 
0000000251 00000 n 
0000000344 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
425
%%EOF`;
  return Buffer.from(pdf, "utf8");
}

function buildScannedEmptyPdf(): Buffer {
  const content = "BT /F1 12 Tf 50 700 Td ( ) Tj ET";
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${content.length} >>
stream
${content}
endstream
endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000068 00000 n 
0000000127 00000 n 
0000000251 00000 n 
0000000344 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
425
%%EOF`;
  return Buffer.from(pdf, "utf8");
}

const VALID_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const VALID_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const OLE2_BINARY = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);

const FIXED_DATE = new Date("2026-12-25T09:16:45.000Z");

describe("Add Profile Single & Bulk Ingestion, Draft Lifecycle & Security", () => {
  let tempStorageDir: string;
  let seekerStore: InMemorySeekerStore;
  let profileStore: InMemoryProfileStore;
  let vmvSeekerStore: InMemoryVmvSeekerStore;
  let vmvControlStore: InMemoryVmvControlPlaneStore;

  const unitA: UnitRecord = {
    unitId: DEFAULT_LEGACY_UNIT_ID,
    slug: DEFAULT_LEGACY_UNIT_SLUG,
    name: "VastAlliance",
    displayName: "VastAlliance",
    unitAdmins: [
      {
        yvUserId: "yv_admin_a",
        email: "admin-a@yetvast.com",
        displayName: "Admin A",
        status: "ACTIVE",
        assignedAt: "2026-01-01T00:00:00.000Z",
        assignedByYvUserId: "yv_vmv_admin",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    unitAdminEmails: ["admin-a@yetvast.com"],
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
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    createdByYvUserId: "yv_vmv_admin",
    createdByUserId: "yv_vmv_admin",
    isLegacyDefaultUnit: true,
  };

  const unitB: UnitRecord = {
    ...unitA,
    unitId: "unit_b_2026",
    slug: "unitb",
    name: "Unit B",
    displayName: "Unit B",
    unitAdmins: [
      {
        yvUserId: "yv_admin_b",
        email: "admin-b@yetvast.com",
        displayName: "Admin B",
        status: "ACTIVE",
        assignedAt: "2026-01-01T00:00:00.000Z",
        assignedByYvUserId: "yv_vmv_admin",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    unitAdminEmails: ["admin-b@yetvast.com"],
    isLegacyDefaultUnit: false,
  };

  const adminA: VastSessionUser = {
    yvUserId: "yv_admin_a",
    role: "UNIT_ADMIN",
    displayName: "Admin A",
    email: "admin-a@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-25T09:00:00Z",
  };

  const adminB: VastSessionUser = {
    yvUserId: "yv_admin_b",
    role: "UNIT_ADMIN",
    displayName: "Admin B",
    email: "admin-b@yetvast.com",
    provider: "google",
    authenticatedAt: "2026-12-25T09:00:00Z",
  };

  const seekerA: VastSessionUser = {
    yvUserId: "yv_seeker_a",
    role: "MATCH_SEEKER",
    displayName: "Seeker A",
    email: "seeker-a@example.com",
    provider: "google",
    authenticatedAt: "2026-12-25T09:00:00Z",
  };

  const seekerB: VastSessionUser = {
    yvUserId: "yv_seeker_b",
    role: "MATCH_SEEKER",
    displayName: "Seeker B",
    email: "seeker-b@example.com",
    provider: "google",
    authenticatedAt: "2026-12-25T09:00:00Z",
  };

  function makeAuthCtx(user: VastSessionUser, unit: UnitRecord): ServerAuthorizationContext {
    return {
      session: {
        isValid: true,
        sessionId: "sess_test_a",
        issuedAt: "2026-12-25T09:00:00.000Z",
        expiresAt: "2026-12-26T09:00:00.000Z",
        revoked: false,
      },
      user,
      userId: user.yvUserId,
      platformRole: user.role === "UNIT_ADMIN" ? "UNIT_ADMIN" : "SEEKER",
      unitRole:
        user.role === "UNIT_ADMIN" &&
        unit.unitAdmins.some((a) => a.yvUserId === user.yvUserId)
          ? "UNIT_ADMIN"
          : "SEEKER",
      assignedUnitIds: user.role === "UNIT_ADMIN" ? [unit.unitId] : [],
      activeUnitId: unit.unitId,
      unitSlug: unit.slug,
    };
  }

  beforeEach(async () => {
    resetAllStoresForTesting();
    seekerStore = new InMemorySeekerStore();
    profileStore = new InMemoryProfileStore();
    vmvSeekerStore = new InMemoryVmvSeekerStore();
    vmvControlStore = new InMemoryVmvControlPlaneStore();
    setSeekerStoreForTesting(seekerStore);
    setProfileStoreForTesting(profileStore);
    setVmvSeekerStoreForTesting(vmvSeekerStore);
    setVmvControlPlaneStoreForTesting(vmvControlStore);
    setConfigStoreForTesting(new InMemoryConfigStore());
    setGitHubConnectionStoreForTesting(new InMemoryGitHubConnectionStore());

    tempStorageDir = await fs.mkdtemp(path.join(os.tmpdir(), "vmv-ingestion-"));
    setDocumentStorageForTesting(new LocalPrivateDocumentStorage(tempStorageDir));
    mockSessionHolder.user = null;
    mockCookiesHolder.values = {};
    mockImageOcrFn.mockClear();
  });

  afterEach(async () => {
    vi.clearAllMocks();
    await fs.rm(tempStorageDir, { recursive: true, force: true }).catch(() => {});
  });

  // ---- Temporary ID & Status Helpers ----

  it("formats temporary IDs as <bride|groom|biodata>_YYYYMMMDDHHmmssP and preserves DRAFT status", () => {
    expect(generateTemporaryProfileId("bride", FIXED_DATE)).toBe("bride_2026Dec25091645P");
    expect(generateTemporaryProfileId("groom", FIXED_DATE)).toBe("groom_2026Dec25091645P");
    expect(generateTemporaryProfileId("biodata", FIXED_DATE)).toBe("biodata_2026Dec25091645P");
    expect(normalizeProfileStatus("DRAFT")).toBe("DRAFT");
    expect(formatProfileStatusLabel("DRAFT")).toBe("Draft");
  });

  // ---- Single Profile: Paste Text ----

  it("creates profile from pasted biodata text with extracted fields and Draft status", async () => {
    const pasted = [
      "Candidate Name: Ananya Reddy",
      "Date of Birth: 15-08-1996",
      "Birth Time: 08:30 AM",
      "Birth Place: Hyderabad",
      "Height: 5 ft 4 in",
      "Religion: Hindu",
      "Rashi: Vrishabha",
      "Education: B.Tech Computer Science from IIT Hyderabad (2018)",
      "Occupation: Senior Engineer at Acme Systems, Bengaluru",
      "Father's Name: Ramesh Reddy",
      "Mother's Name: Lakshmi Reddy",
      "Phone: +91 9876543210",
      "Favorite Hobby: Carnatic Music",
      "Unlabelled custom remark worth keeping",
    ].join("\n");

    const res = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      { profileType: "BRIDE", text: pasted },
      { unit: unitA, referenceDate: FIXED_DATE }
    );

    expect(res.seeker.status).toBe("DRAFT");
    expect(res.seeker.fullName).toBe("Ananya Reddy");
    expect(res.seeker.dateOfBirth).toBe("1996-08-15");
    expect(res.seeker.timeOfBirth).toBe("08:30");
    expect(res.hasTemporaryId).toBe(false);
    expect(res.extractionStatus).toBe("SUCCESS");
    expect(res.seeker.biodata.education.length).toBeGreaterThanOrEqual(1);
    expect(res.seeker.biodata.employment.length).toBeGreaterThanOrEqual(1);
    expect(res.seeker.biodata.familyDetails?.length).toBeGreaterThanOrEqual(2);
    expect(res.seeker.biodata.contactDetails?.length).toBeGreaterThanOrEqual(1);
    expect(
      res.seeker.biodata.candidateDetails?.some((d) =>
        d.value.includes("Carnatic Music")
      )
    ).toBe(true);
    expect(
      res.seeker.biodata.unclassifiedFields?.some((u) =>
        u.text.includes("Unlabelled custom remark")
      )
    ).toBe(true);
  });

  it("generates bride_/groom_ temporary IDs when name, DOB, or both are missing from pasted text without rejecting", async () => {
    const missingName = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      { profileType: "BRIDE", text: "Date of Birth: 15-08-1996\nHeight: 5 ft 4 in" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(missingName.hasTemporaryId).toBe(true);
    expect(missingName.seeker.seekerUniqueId).toBe("bride_2026Dec25091645P");
    expect(missingName.seeker.fullName).toBe(""); // temp ID never becomes candidate name
    expect(missingName.missingFields).toContain("Candidate Name");

    const missingDob = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      { profileType: "GROOM", text: "Candidate Name: Rohan Verma\nOccupation: Doctor" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(missingDob.hasTemporaryId).toBe(true);
    expect(missingDob.seeker.seekerUniqueId).toBe("groom_2026Dec25091645P");
    expect(missingDob.seeker.fullName).toBe("Rohan Verma");
    expect(missingDob.seeker.dateOfBirth).toBe("");
    expect(missingDob.missingFields).toContain("Date of Birth");

    const missingBoth = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      { profileType: "BRIDE", text: "Complexion: Fair\nHobbies: Painting" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(missingBoth.hasTemporaryId).toBe(true);
    expect(missingBoth.seeker.seekerUniqueId).toBe("bride_2026Dec25091645P2");
    expect(missingBoth.seeker.fullName).toBe("");
    expect(missingBoth.seeker.dateOfBirth).toBe("");
    expect(missingBoth.missingFields).toEqual(
      expect.arrayContaining(["Candidate Name", "Date of Birth"])
    );
  });

  // ---- Single Profile: File Upload (Image, Digital PDF, Scanned PDF, DOCX, Legacy DOC) ----

  it("supports single image OCR, digital PDF, scanned PDF fallback, and DOCX while storing source docs privately", async () => {
    // 1. Image upload (PNG)
    const imgRes = await profileIngestionService.createProfileFromSingleFile(
      seekerA,
      {
        profileType: "BRIDE",
        file: { name: "kavya.png", mimeType: "image/png", size: VALID_PNG.length, buffer: VALID_PNG },
      },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(mockImageOcrFn).toHaveBeenCalledTimes(1);
    expect(imgRes.seeker.fullName).toBe("Kavya Rao");
    expect(imgRes.seeker.dateOfBirth).toBe("1996-05-14");
    expect(imgRes.seeker.importMetadata?.sourceStoragePath).toBeUndefined(); // sanitized!
    const storedImg = await seekerStore.getSeekerById(imgRes.seeker.seekerUniqueId);
    expect(storedImg?.importMetadata?.sourceStoragePath).toBeTruthy();

    // 2. Digital PDF
    const pdfBuf = buildMinimalPdf(
      "Candidate Name: Siddharth Nair\nDOB: 20-03-1994\nOccupation: Product Manager"
    );
    const pdfRes = await profileIngestionService.createProfileFromSingleFile(
      seekerA,
      {
        profileType: "GROOM",
        file: { name: "siddharth.pdf", mimeType: "application/pdf", size: pdfBuf.length, buffer: pdfBuf },
      },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(pdfRes.seeker.fullName).toBe("Siddharth Nair");
    expect(pdfRes.seeker.dateOfBirth).toBe("1994-03-20");

    // 3. Scanned PDF (first signals needsClientOcr, then succeeds with client OCR text)
    const scannedBuf = buildScannedEmptyPdf();
    await expect(
      profileIngestionService.createProfileFromSingleFile(
        seekerA,
        {
          profileType: "BRIDE",
          file: { name: "scan.pdf", mimeType: "application/pdf", size: scannedBuf.length, buffer: scannedBuf },
        },
        { unit: unitA, referenceDate: FIXED_DATE }
      )
    ).rejects.toMatchObject({ needsClientOcr: true });

    const scannedOk = await profileIngestionService.createProfileFromSingleFile(
      seekerA,
      {
        profileType: "BRIDE",
        file: { name: "scan.pdf", mimeType: "application/pdf", size: scannedBuf.length, buffer: scannedBuf },
        clientScannedPdfText: "Candidate Name: Neha Kulkarni\nHeight: 5 ft 5 in",
      },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(scannedOk.seeker.fullName).toBe("Neha Kulkarni");
    expect(scannedOk.hasTemporaryId).toBe(true);

    // 4. Word .docx with paragraphs + 2-column table
    const docxBuf = buildMinimalDocx(
      ["Marriage Biodata"],
      [
        ["Candidate Name", "Meera Iyer"],
        ["Date of Birth", "1995-11-22"],
        ["Birth Place", "Chennai"],
        ["Education", "M.Sc Data Science"],
      ]
    );
    const docxRes = await profileIngestionService.createProfileFromSingleFile(
      seekerA,
      {
        profileType: "BRIDE",
        file: {
          name: "meera.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: docxBuf.length,
          buffer: docxBuf,
        },
      },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(docxRes.seeker.fullName).toBe("Meera Iyer");
    expect(docxRes.seeker.dateOfBirth).toBe("1995-11-22");
    expect(docxRes.seeker.biodata.education.length).toBeGreaterThanOrEqual(1);

    // 5. Legacy binary .doc fails clearly with actionable guidance
    await expect(
      profileIngestionService.createProfileFromSingleFile(
        seekerA,
        {
          profileType: "GROOM",
          file: { name: "old.doc", mimeType: "application/msword", size: OLE2_BINARY.length, buffer: OLE2_BINARY },
        },
        { unit: unitA, referenceDate: FIXED_DATE }
      )
    ).rejects.toThrow(/legacy binary word/i);
  });

  // ---- DOCX / Excel / Multi-profile splitter direct tests ----

  it("extracts multi-row Excel workbooks skipping empty rows, parsing Excel date serials, and keeping custom columns", () => {
    const xlsxBuf = buildMinimalXlsx({
      rows: [
        ["Candidate Name", "Profile Type", "Date of Birth", "Occupation", "Custom Star Note"],
        ["Aarav Joshi", "Groom", { serialDate: 34400 }, "Architect", "Rohini"],
        ["", "", "", "", ""], // empty row must be skipped
        ["Divya Menon", "Bride", "1996-07-12", "Designer", "Ashwini"],
      ],
    });
    const res = extractExcelWorkbook(xlsxBuf, "candidates.xlsx");
    expect(res.success).toBe(true);
    expect(res.skippedEmptyRows).toBe(1);
    expect(res.records).toHaveLength(2);
    expect(res.records[0].formattedText).toContain("Candidate Name: Aarav Joshi");
    expect(res.records[0].formattedText).toContain("Date of Birth: 1994-03-07");
    expect(res.records[0].formattedText).toContain("Custom Star Note: Rohini");
    expect(res.records[1].formattedText).toContain("Candidate Name: Divya Menon");
  });

  it("splits multi-profile Word/PDF documents while keeping single multi-page biodata intact", () => {
    const multiDoc = [
      "Candidate Name: Rahul Verma",
      "Gender: Male",
      "Date of Birth: 1993-02-10",
      "Occupation: Engineer",
      "====",
      "Candidate Name: Priya Verma",
      "Gender: Female",
      "Date of Birth: 1996-04-19",
      "Occupation: Teacher",
    ].join("\n");
    const split = splitMultipleBiodatas(multiDoc);
    expect(split.segments).toHaveLength(2);
    expect(split.segments[0].text).toContain("Rahul Verma");
    expect(split.segments[1].text).toContain("Priya Verma");

    const singleMultiPage = [
      "--- Page 1 ---",
      "Candidate Name: Priya Patel",
      "Date of Birth: 1995-08-15",
      "--- Page 2 ---",
      "Education: B.Tech",
      "Company: Infosys",
    ].join("\n");
    expect(splitMultipleBiodatas(singleMultiPage).segments).toHaveLength(1);

    const wordDoc = extractWordDocument(buildMinimalDocx(["Hello Biodata"]), "hello.docx");
    expect(wordDoc.success).toBe(true);
    expect(wordDoc.extractedText).toContain("Hello Biodata");
  });

  // ---- Bulk Import: Sequential, Partial Success, Idempotency, Temp ID Collisions ----

  it("processes bulk batches sequentially across images, PDFs, Excel, and Word with partial success and retry idempotency", async () => {
    const multiDocx = buildMinimalDocx([
      "Candidate Name: Tanvi Deshmukh",
      "Gender: Female",
      "Date of Birth: 1997-01-10",
      "====",
      "Height: 5 ft 10 in",
      "Occupation: Consultant",
    ]);
    const xlsxBuf = buildMinimalXlsx({
      rows: [
        ["Candidate Name", "Profile Type", "DOB", "Income"],
        ["Vikram Sethi", "Groom", "1992-09-04", "28 LPA"],
        ["", "", "", ""],
        ["Sneha Rao", "Bride", "1995-03-18", "22 LPA"],
      ],
    });
    const pdfBuf = buildMinimalPdf(
      "Candidate Name: Kiran Kumar\nGender: Male\nDOB: 1991-06-25\nOccupation: Lead Dev"
    );
    const corruptPdf = Buffer.from("%PDF-1.4 broken corrupt payload", "utf8");

    const batch = await profileIngestionService.processBulkImportBatch(
      adminA,
      [
        { name: "photo1.jpg", mimeType: "image/jpeg", size: VALID_JPEG.length, buffer: VALID_JPEG },
        { name: "bad.pdf", mimeType: "application/pdf", size: corruptPdf.length, buffer: corruptPdf },
        { name: "kiran.pdf", mimeType: "application/pdf", size: pdfBuf.length, buffer: pdfBuf },
        {
          name: "two.docx",
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          size: multiDocx.length,
          buffer: multiDocx,
        },
        {
          name: "list.xlsx",
          mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          size: xlsxBuf.length,
          buffer: xlsxBuf,
        },
        { name: "legacy.xls", mimeType: "application/vnd.ms-excel", size: OLE2_BINARY.length, buffer: OLE2_BINARY },
      ],
      { unit: unitA, referenceDate: FIXED_DATE }
    );

    // photo1 (1) + kiran (1) + two.docx (2: Tanvi + incomplete temp ID) + list.xlsx (2) = 6 Drafts
    // bad.pdf (1 fail) + legacy.xls (1 fail) = 2 Failed
    expect(batch.totalCreated).toBe(6);
    expect(batch.totalFailed).toBe(2);

    const drafts = await profileIngestionService.listAccessibleDraftProfiles(adminA, unitA);
    expect(drafts).toHaveLength(6);
    expect(drafts.every((d) => d.status === "DRAFT")).toBe(true);

    // Incomplete candidate from multiDocx gets generic biodata_ temp ID & Unknown type
    const incomplete = drafts.find((d) => d.hasTemporaryId);
    expect(incomplete?.profileId).toMatch(/^biodata_2026Dec25091645P/);
    expect(incomplete?.profileTypeLabel).toBe("Unknown");
    expect(incomplete?.hasActualName).toBe(false);

    // Retry exact same file -> strictly deduplicated (zero new records!)
    const retryOutcome = await profileIngestionService.processBulkImportFile(
      adminA,
      {
        file: { name: "kiran.pdf", mimeType: "application/pdf", size: pdfBuf.length, buffer: pdfBuf },
      },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(retryOutcome.candidates[0]?.deduplicated).toBe(true);
    const draftsAfterRetry = await profileIngestionService.listAccessibleDraftProfiles(adminA, unitA);
    expect(draftsAfterRetry).toHaveLength(6);
  });

  it("handles same-second temporary ID collisions cleanly without overwriting existing records", async () => {
    const r1 = await profileIngestionService.createProfileFromPasteText(
      adminA,
      { profileType: "BRIDE", text: "Height: 5 ft 3 in" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    const r2 = await profileIngestionService.createProfileFromPasteText(
      adminA,
      { profileType: "BRIDE", text: "Height: 5 ft 6 in" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(r1.seeker.seekerUniqueId).toBe("bride_2026Dec25091645P");
    expect(r2.seeker.seekerUniqueId).toBe("bride_2026Dec25091645P2");
    expect(r1.seeker.seekerUniqueId).not.toBe(r2.seeker.seekerUniqueId);

    const check1 = await seekerStore.getSeekerById(r1.seeker.seekerUniqueId);
    const check2 = await seekerStore.getSeekerById(r2.seeker.seekerUniqueId);
    expect(check1?.biodata.candidateDetails?.some((d) => d.value.includes("5 ft 3 in"))).toBe(true);
    expect(check2?.biodata.candidateDetails?.some((d) => d.value.includes("5 ft 6 in"))).toBe(true);
  });

  // ---- Draft Lifecycle, Review Save Transitions & Security Isolation ----

  it("quarantines DRAFT records from public feed, UnitAdmin dashboard, and Matches; enforces ownership & unit scope; transitions DRAFT -> NOT_VERIFIED without bypassing verification", async () => {
    // Seeker A imports a Draft with missing details
    const seekerDraft = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      { profileType: "BRIDE", text: "Height: 5 ft 4 in\nReligion: Hindu" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    // Admin A imports a Draft inside Unit A
    const adminDraftA = await profileIngestionService.createProfileFromPasteText(
      adminA,
      { profileType: "GROOM", text: "Candidate Name: Arjun Kapoor\nDOB: 1993-04-12" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    // Another Draft left unsaved to verify saving one Draft doesn't affect others
    const untouchedDraft = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      { profileType: "BRIDE", text: "Candidate Name: Maya Nair\nDOB: 1996-09-09" },
      { unit: unitA, referenceDate: FIXED_DATE }
    );

    // 1. Public feed strictly excludes DRAFT
    const publicFeed = await profileStore.listPublicProfiles({});
    expect(publicFeed.profiles).toHaveLength(0);

    // 2. UnitAdmin unified dashboard & counts exclude DRAFT
    const unified = await adminProfilesService.listUnifiedProfiles(adminA, unitA);
    expect(unified.counts.totalProfiles).toBe(0);
    expect(unified.profiles).toHaveLength(0);

    // 3. Matches & My Profile exclude DRAFT
    const ownInMatching = await allianceService.getOwnProfilesWithPrimary(
      makeAuthCtx(seekerA, unitA),
      unitA
    );
    expect(ownInMatching.profiles).toHaveLength(0);

    // 4. Unauthorized Seeker B cannot access Seeker A's Draft (404)
    await expect(
      seekerService.getSeekerForEdit(seekerDraft.seeker.seekerUniqueId, seekerB, unitA)
    ).rejects.toMatchObject({ status: 404 });

    // 5. UnitAdmin A cannot access Seeker A's unreviewed Draft (404)
    await expect(
      seekerService.getSeekerForEdit(seekerDraft.seeker.seekerUniqueId, adminA, unitA)
    ).rejects.toMatchObject({ status: 404 });

    // 6. Cross-unit UnitAdmin B cannot access Unit A's admin Draft (404)
    await expect(
      seekerService.getSeekerForEdit(adminDraftA.seeker.seekerUniqueId, adminB, unitB)
    ).rejects.toMatchObject({ status: 404 });

    // 7. Direct verification / moderation status change on DRAFT is blocked
    await expect(
      seekerService.updateSeekerModerationStatus(
        adminDraftA.seeker.seekerUniqueId,
        adminA,
        "VERIFIED",
        "Trying to bypass review",
        unitA
      )
    ).rejects.toMatchObject({ status: 400, code: "DRAFT_REVIEW_REQUIRED" });

    // 8. Saving Seeker A's Draft updates the SAME ID, transitions DRAFT -> NOT_VERIFIED (NOT VERIFIED!), leaves untouched Draft intact
    const editedBiodata = {
      ...seekerDraft.seeker.biodata,
      fullName: "Asha Iyer",
    };
    const saved = await seekerService.updateSeekerBiodata(
      seekerDraft.seeker.seekerUniqueId,
      seekerA,
      editedBiodata,
      unitA,
      {
        profileType: "BRIDE",
        dateOfBirth: "1996-05-10",
        timeOfBirth: "09:15",
      }
    );
    expect(saved.seekerUniqueId).toBe(seekerDraft.seeker.seekerUniqueId);
    expect(saved.status).toBe("NOT_VERIFIED");
    expect(saved.fullName).toBe("Asha Iyer");
    expect(saved.importMetadata?.draftReviewedByUserId).toBe(seekerA.yvUserId);

    const stillDraft = await seekerStore.getSeekerById(untouchedDraft.seeker.seekerUniqueId);
    expect(stillDraft?.status).toBe("DRAFT");

    // 9. UnitAdmin A now sees Asha Iyer in UnitAdmin dashboard as NOT_VERIFIED (still NOT auto-verified!)
    const afterUnified = await adminProfilesService.listUnifiedProfiles(adminA, unitA);
    expect(afterUnified.counts.totalProfiles).toBe(1);
    expect(afterUnified.counts.pendingProfiles).toBe(1);
    expect(afterUnified.counts.verifiedProfiles).toBe(0);

    // 10. Private single-profile paste strictly stays PRIVATE
    const privPaste = await profileIngestionService.createProfileFromPasteText(
      seekerA,
      {
        profileType: "BRIDE",
        text: "Candidate Name: Secret Note\nDOB: 1995-02-02",
        visibility: "PRIVATE",
      },
      { unit: unitA, referenceDate: FIXED_DATE }
    );
    expect(privPaste.seeker.status).toBe("PRIVATE");
    expect(privPaste.seeker.visibility).toBe("PRIVATE");

    // Sanitizer strips private storage paths
    const leaked = {
      ...privPaste.seeker,
      importMetadata: {
        ...privPaste.seeker.importMetadata!,
        sourceStoragePath: "private/secret/file.pdf",
      },
    };
    expect(sanitizeSeekerForClient(leaked).importMetadata?.sourceStoragePath).toBeUndefined();
  });

  // ---- API Route Authorization & UI Rendering Tests ----

  it("enforces authentication and server-derived ownership on /api/profiles/paste and renders modal, bulk panel, and editBioData draft banner", async () => {
    const { POST: pastePost } = await import("@/app/api/profiles/paste/route");
    const { GET: bulkGet } = await import("@/app/api/profiles/bulk-import/route");

    // Unauthenticated rejected
    mockSessionHolder.user = null;
    const unauthPaste = await pastePost(
      new NextRequest("http://localhost:3000/api/profiles/paste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileType: "BRIDE", text: "Name: Test User" }),
      })
    );
    expect(unauthPaste.status).toBe(401);

    // Authenticated Seeker spoofing ownerUserId/role/status is ignored server-side
    const reg = await vmvSeekerStore.resolveOrLinkOrCreateAtomic({
      yvUserId: seekerA.yvUserId,
      unitId: DEFAULT_LEGACY_UNIT_ID,
      unitSlug: DEFAULT_LEGACY_UNIT_SLUG,
      email: seekerA.email,
      emailNormalized: seekerA.email!.toLowerCase(),
      emailVerified: true,
      displayName: seekerA.displayName,
      now: new Date(),
    });
    if (!reg.ok) throw new Error(reg.message);
    mockSessionHolder.user = seekerA;
    mockCookiesHolder.values[SEEKER_CONTEXT_COOKIE_NAME] = signSeekerContextToken({
      seeker: reg.seeker,
      sessionUser: seekerA,
    }).token;

    const okPaste = await pastePost(
      new NextRequest("http://localhost:3000/api/profiles/paste", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "http://localhost:3000",
        },
        body: JSON.stringify({
          profileType: "BRIDE",
          text: "Candidate Name: Leela Devi\nDOB: 1996-10-02",
          ownerUserId: "spoofed_victim",
          status: "VERIFIED",
          role: "UNIT_ADMIN",
        }),
      })
    );
    expect(okPaste.status).toBe(201);
    const pasteJson = await okPaste.json();
    expect(pasteJson.seeker.ownerUserId).toBe(seekerA.yvUserId);
    expect(pasteJson.seeker.status).toBe("DRAFT");
    expect(pasteJson.seeker.creationSource).toBe("MATCH_SEEKER");

    const bulkListRes = await bulkGet();
    expect(bulkListRes.status).toBe(200);
    const bulkListJson = await bulkListRes.json();
    expect(bulkListJson.drafts).toHaveLength(1);
    expect(bulkListJson.drafts[0].profileName).toBe("Leela Devi");

    // UI SSR renders
    const modalRootHtml = renderToStaticMarkup(
      React.createElement(AddProfileModal, {
        open: true,
        onClose: () => {},
        apiBasePath: "/api",
        unitBasePath: "",
        addProfileHref: "/addprofile",
      })
    );
    expect(modalRootHtml).toContain("Add Single Profile");
    expect(modalRootHtml).toContain("Add Multiple Profiles");

    const modalSingleHtml = renderToStaticMarkup(
      React.createElement(AddProfileModal, {
        open: true,
        onClose: () => {},
        apiBasePath: "/api",
        unitBasePath: "",
        addProfileHref: "/addprofile",
        initialStep: "single",
      })
    );
    expect(modalSingleHtml).toContain("Paste Text");
    expect(modalSingleHtml).toContain("Add by Image/PDF/Docs");
    expect(modalSingleHtml).toContain("Add Manually");

    const bulkHtml = renderToStaticMarkup(
      React.createElement(BulkImportPanel, {
        apiBasePath: "/api",
        editBioDataPrefix: "/editBioData",
      })
    );
    expect(bulkHtml).toContain("Upload Multiple Biodata Files");
    expect(bulkHtml).toContain(".xlsx");
    expect(bulkHtml).toContain(".pdf");
    expect(bulkHtml).toContain(".docx");

    const draftEditHtml = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: {
          ...pasteJson.seeker,
          profileTypeUnknown: true,
          dateOfBirth: "",
          importMetadata: {
            ...pasteJson.seeker.importMetadata,
            hasTemporaryId: true,
            missingFields: ["Date of Birth", "Profile Type"],
          },
        },
        currentUser: seekerA,
        returnSource: "bulk-import",
      })
    );
    expect(draftEditHtml).toContain('data-testid="draft-review-banner"');
    expect(draftEditHtml).toContain("Back to Bulk Import");
    expect(draftEditHtml).toContain("-- Select Profile Type (Required) --");
    expect(draftEditHtml).toContain("Date of Birth, Profile Type");
    expect(getUnitDataPlane(unitA).seekers).toBeTruthy();
  });
});
