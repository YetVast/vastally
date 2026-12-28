import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import os from "os";
import path from "path";
import fs from "fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as draftsRoute from "@/app/api/units/[unitSlug]/profiles/bulk-import/route";
import * as pasteRoute from "@/app/api/units/[unitSlug]/profiles/paste/route";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
import { BulkImportPanel } from "@/components/add-profile/BulkImportPanel";
import { EditSeekerBiodataClient } from "@/components/biodata/EditSeekerBiodataClient";
import { resolveServerAuthContext } from "@/lib/auth/context";
import { getUnitDataPlane, resetAllStoresForTesting } from "@/lib/db";
import { extractWordDocument } from "@/lib/document-processing/extraction/docxExtractor";
import { extractExcelWorkbook } from "@/lib/document-processing/extraction/excelExtractor";
import { splitMultipleBiodatas } from "@/lib/document-processing/parsing/multiBiodataSplitter";
import { formatProfileStatusLabel, normalizeProfileStatus } from "@/lib/seeker/status";
import {
  LocalPrivateDocumentStorage,
  setDocumentStorageForTesting,
} from "@/lib/storage";
import { adminProfilesService } from "@/services/admin-profiles.service";
import { loadOwnProfiles } from "@/services/own-profiles.service";
import {
  profileIngestionService,
  sanitizeSeekerForClient,
} from "@/services/profile-ingestion.service";
import { seekerService } from "@/services/seeker.service";
import type { VastSessionUser } from "@/types/user";
import { callRoute, signIn, signOut } from "./helpers/app";
import {
  buildMinimalDocx,
  buildMinimalPdf,
  buildMinimalXlsx,
  buildScannedPdf,
} from "./helpers/documents";
import { LEGACY_UNIT, makeUnit, makeUser } from "./helpers/fixtures";

vi.stubGlobal("React", React);

const readImage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/document-processing/extraction/imageExtractor", () => ({
  extractImageText: readImage,
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/vastalliance/addprofile",
}));

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
/** How Word and Excel files from before 2007 start. */
const OLE2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]);

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  doc: "application/msword",
  xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};
const upload = (name: string, buffer: Buffer) => ({
  name,
  mimeType: MIME[name.split(".").pop()!]!,
  size: buffer.length,
  buffer,
});

const unit = LEGACY_UNIT;
const options = { unit, referenceDate: new Date("2026-12-25T09:16:45.000Z") };
const params = { unitSlug: unit.slug };

describe("Importing biodata from text and files", () => {
  const admin = makeUser("yv_admin_a", { role: "UNIT_ADMIN" });
  const memberA = makeUser("yv_seeker_a");
  const memberB = makeUser("yv_seeker_b");
  const seekers = () => getUnitDataPlane(unit).seekers;
  let folder: string;

  const paste = (
    user: VastSessionUser,
    text: string,
    more: { profileType?: "BRIDE" | "GROOM"; visibility?: "PRIVATE" } = {}
  ) =>
    profileIngestionService.createProfileFromPasteText(
      user,
      { profileType: "BRIDE", text, ...more },
      options
    );
  const importOne = (
    name: string,
    buffer: Buffer,
    more: { profileType?: "BRIDE" | "GROOM"; clientScannedPdfText?: string } = {}
  ) =>
    profileIngestionService.createProfileFromSingleFile(
      memberA,
      { profileType: "BRIDE", file: upload(name, buffer), ...more },
      options
    );
  const importBulk = (name: string, buffer: Buffer) =>
    profileIngestionService.processBulkImportFile(admin, { file: upload(name, buffer) }, options);
  const listDrafts = () => profileIngestionService.listAccessibleDraftProfiles(admin, unit);

  beforeEach(async () => {
    resetAllStoresForTesting();
    folder = await fs.mkdtemp(path.join(os.tmpdir(), "vmv-ingestion-"));
    setDocumentStorageForTesting(new LocalPrivateDocumentStorage(folder));
    readImage.mockReset().mockResolvedValue({
      text: "Candidate Name: Kavya Rao\nDate of Birth: 14-05-1996\nGender: Female\nOccupation: Architect",
      confidence: 91,
    });
  });

  afterEach(async () => {
    signOut();
    setDocumentStorageForTesting(null);
    await fs.rm(folder, { recursive: true, force: true });
  });

  it("knows the draft status", () => {
    expect(normalizeProfileStatus("DRAFT")).toBe("DRAFT");
    expect(formatProfileStatusLabel("DRAFT")).toBe("Draft");
  });

  it("turns pasted biodata into a draft and keeps everything it says", async () => {
    const { seeker, extractionStatus } = await paste(
      memberA,
      [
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
      ].join("\n")
    );

    expect(seeker).toMatchObject({
      status: "DRAFT",
      fullName: "Ananya Reddy",
      dateOfBirth: "1996-08-15",
      timeOfBirth: "08:30",
    });
    expect(seeker.seekerUniqueId).toMatch(/^VM[0-9A-Z]{12}$/);
    expect(extractionStatus).toBe("SUCCESS");
    const { education, employment, familyDetails, contactDetails, candidateDetails, unclassifiedFields } =
      seeker.biodata;
    expect(education.length).toBeGreaterThanOrEqual(1);
    expect(employment.length).toBeGreaterThanOrEqual(1);
    expect(familyDetails!.length).toBeGreaterThanOrEqual(2);
    expect(contactDetails!.length).toBeGreaterThanOrEqual(1);
    expect(candidateDetails!.some((row) => row.value.includes("Carnatic Music"))).toBe(true);
    expect(unclassifiedFields!.some((row) => row.text.includes("custom remark"))).toBe(true);
  });

  it("accepts biodata without a name or birth date, says so, and never mixes up two of them", async () => {
    const noName = await paste(memberA, "Date of Birth: 15-08-1996\nHeight: 5 ft 4 in");
    expect(noName.seeker.fullName).toBe("");
    expect(noName.missingFields).toContain("Candidate Name");

    const noBirth = await paste(memberA, "Candidate Name: Rohan Verma\nOccupation: Doctor", {
      profileType: "GROOM",
    });
    expect(noBirth.seeker).toMatchObject({ fullName: "Rohan Verma", dateOfBirth: "" });
    expect(noBirth.missingFields).toContain("Date of Birth");

    const [first, second] = await Promise.all([
      paste(memberA, "Height: 5 ft 3 in"),
      paste(memberA, "Height: 5 ft 6 in"),
    ]);
    expect(first.missingFields).toEqual(
      expect.arrayContaining(["Candidate Name", "Date of Birth"])
    );
    for (const [{ seeker }, height] of [[first, "5 ft 3 in"], [second, "5 ft 6 in"]] as const) {
      const saved = await seekers().getSeekerById(seeker.seekerUniqueId);
      expect(saved!.biodata.candidateDetails!.some((row) => row.value.includes(height))).toBe(true);
    }
  });

  it("reads pictures, PDFs, scans and Word files, and keeps the original out of reach", async () => {
    const picture = await importOne("kavya.png", PNG);
    expect(readImage).toHaveBeenCalledTimes(1);
    expect(picture.seeker).toMatchObject({ fullName: "Kavya Rao", dateOfBirth: "1996-05-14" });
    expect(picture.seeker.importMetadata?.sourceStoragePath).toBeUndefined();
    const saved = await seekers().getSeekerById(picture.seeker.seekerUniqueId);
    expect(saved?.importMetadata?.sourceStoragePath).toBeTruthy();

    const pdf = await importOne(
      "siddharth.pdf",
      buildMinimalPdf("Candidate Name: Siddharth Nair\nDOB: 20-03-1994\nOccupation: Product Manager"),
      { profileType: "GROOM" }
    );
    expect(pdf.seeker).toMatchObject({ fullName: "Siddharth Nair", dateOfBirth: "1994-03-20" });

    // The browser is asked to read a scan, and sends the text along the second time.
    await expect(importOne("scan.pdf", buildScannedPdf())).rejects.toMatchObject({
      code: "NEEDS_CLIENT_OCR",
      details: { needsClientOcr: true },
    });
    const scan = await importOne("scan.pdf", buildScannedPdf(), {
      clientScannedPdfText: "Candidate Name: Neha Kulkarni\nHeight: 5 ft 5 in",
    });
    expect(scan.seeker.fullName).toBe("Neha Kulkarni");

    const word = await importOne(
      "meera.docx",
      buildMinimalDocx(
        ["Marriage Biodata"],
        [
          ["Candidate Name", "Meera Iyer"],
          ["Date of Birth", "1995-11-22"],
          ["Birth Place", "Chennai"],
          ["Education", "M.Sc Data Science"],
        ]
      )
    );
    expect(word.seeker).toMatchObject({ fullName: "Meera Iyer", dateOfBirth: "1995-11-22" });
    expect(word.seeker.biodata.education.length).toBeGreaterThanOrEqual(1);

    await expect(importOne("old.doc", OLE2)).rejects.toThrow(/legacy binary word/i);
  });

  it("says so when the original document could not be kept", async () => {
    const broken = new LocalPrivateDocumentStorage(folder);
    vi.spyOn(broken, "saveDocument").mockRejectedValue(new Error("bucket is gone"));
    setDocumentStorageForTesting(broken);
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { seeker, warnings } = await importOne("kavya.png", PNG);
    expect(seeker.fullName).toBe("Kavya Rao");
    expect(warnings).toContainEqual(expect.stringMatching(/"kavya\.png" could not be stored/));
  });

  it("reads one candidate per filled row of an Excel file, with real dates and unknown columns", () => {
    const result = extractExcelWorkbook(
      buildMinimalXlsx({
        rows: [
          ["Candidate Name", "Profile Type", "Date of Birth", "Occupation", "Custom Star Note"],
          ["Aarav Joshi", "Groom", { serialDate: 34400 }, "Architect", "Rohini"],
          ["", "", "", "", ""],
          ["Divya Menon", "Bride", "1996-07-12", "Designer", "Ashwini"],
        ],
      }),
      "candidates.xlsx"
    );
    expect(result).toMatchObject({ success: true, skippedEmptyRows: 1 });
    expect(result.records).toHaveLength(2);
    for (const line of ["Candidate Name: Aarav Joshi", "Date of Birth: 1994-03-07", "Custom Star Note: Rohini"]) {
      expect(result.records[0].formattedText).toContain(line);
    }
    expect(result.records[1].formattedText).toContain("Candidate Name: Divya Menon");
  });

  it("separates several biodatas in one document, but not the pages of one", () => {
    const several = splitMultipleBiodatas(
      [
        "Candidate Name: Rahul Verma",
        "Gender: Male",
        "Date of Birth: 1993-02-10",
        "====",
        "Candidate Name: Priya Verma",
        "Gender: Female",
        "Date of Birth: 1996-04-19",
      ].join("\n")
    );
    expect(several.segments).toHaveLength(2);
    expect(several.segments[0].text).toContain("Rahul Verma");
    expect(several.segments[1].text).toContain("Priya Verma");

    const onePerson = [
      "--- Page 1 ---",
      "Candidate Name: Priya Patel",
      "Date of Birth: 1995-08-15",
      "--- Page 2 ---",
      "Education: B.Tech",
      "Company: Infosys",
    ].join("\n");
    expect(splitMultipleBiodatas(onePerson).segments).toHaveLength(1);

    const word = extractWordDocument(buildMinimalDocx(["Hello Biodata"]), "hello.docx");
    expect(word.success).toBe(true);
    expect(word.extractedText).toContain("Hello Biodata");
  });

  it("imports what it can from many files, and makes nothing twice when one is sent again", async () => {
    const kiran = buildMinimalPdf(
      "Candidate Name: Kiran Kumar\nGender: Male\nDOB: 1991-06-25\nOccupation: Lead Dev"
    );
    const files: Array<[string, Buffer]> = [
      ["photo1.jpg", JPEG],
      ["bad.pdf", Buffer.from("%PDF-1.4 broken corrupt payload")],
      ["kiran.pdf", kiran],
      [
        "two.docx",
        buildMinimalDocx([
          "Candidate Name: Tanvi Deshmukh",
          "Gender: Female",
          "Date of Birth: 1997-01-10",
          "====",
          "Candidate Name: Consultant's son",
          "Height: 5 ft 10 in",
        ]),
      ],
      [
        "list.xlsx",
        buildMinimalXlsx({
          rows: [
            ["Candidate Name", "Profile Type", "DOB", "Income"],
            ["Vikram Sethi", "Groom", "1992-09-04", "28 LPA"],
            ["", "", "", ""],
            ["Sneha Rao", "Bride", "1995-03-18", "22 LPA"],
          ],
        }),
      ],
      ["legacy.xls", OLE2],
    ];
    const outcomes = [];
    for (const [name, buffer] of files) outcomes.push(await importBulk(name, buffer));

    expect(outcomes.map((outcome) => outcome.createdCount)).toEqual([1, 0, 1, 2, 2, 0]);
    expect(outcomes.map((outcome) => outcome.failedCount)).toEqual([0, 1, 0, 0, 0, 1]);
    const drafts = await listDrafts();
    expect(drafts).toHaveLength(6);
    expect(new Set(drafts.map((draft) => draft.profileId)).size).toBe(6);
    expect(drafts.every((draft) => draft.status === "DRAFT")).toBe(true);
    expect(drafts.find((draft) => draft.missingFields.includes("Date of Birth"))).toMatchObject({
      profileTypeLabel: "Unknown",
    });

    const again = await importBulk("kiran.pdf", kiran);
    expect(again.candidates[0].deduplicated).toBe(true);
    expect(await listDrafts()).toHaveLength(6);
  });

  it("keeps a draft to its author until it has been reviewed, and never verifies it by itself", async () => {
    const mine = await paste(memberA, "Height: 5 ft 4 in\nReligion: Hindu");
    const other = await paste(memberA, "Candidate Name: Maya Nair\nDOB: 1996-09-09");
    const byAdmin = await paste(admin, "Candidate Name: Arjun Kapoor\nDOB: 1993-04-12", {
      profileType: "GROOM",
    });
    const { seekerUniqueId } = mine.seeker;

    expect((await getUnitDataPlane(unit).profiles.listPublicProfiles({})).total).toBe(0);
    expect((await adminProfilesService.listUnifiedProfiles(admin, unit)).counts.totalProfiles).toBe(0);
    await signIn(memberA, unit);
    const { context } = await resolveServerAuthContext(params);
    expect((await loadOwnProfiles(context!, unit)).profiles).toEqual([]);

    const unitB = makeUnit("unitb");
    const adminB = makeUser("yv_admin_b", { role: "UNIT_ADMIN" });
    for (const [id, user, where] of [
      [seekerUniqueId, memberB, unit],
      [seekerUniqueId, admin, unit],
      [byAdmin.seeker.seekerUniqueId, adminB, unitB],
    ] as const) {
      await expect(seekerService.getSeekerForEdit(id, user, where)).rejects.toMatchObject({
        status: 404,
      });
    }
    await expect(
      seekerService.updateSeekerModerationStatus(
        byAdmin.seeker.seekerUniqueId,
        admin,
        "VERIFIED",
        "Trying to skip the review",
        unit
      )
    ).rejects.toMatchObject({ status: 400, code: "DRAFT_REVIEW_REQUIRED" });

    const saved = await seekerService.updateSeekerBiodata(
      seekerUniqueId,
      memberA,
      { ...mine.seeker.biodata, fullName: "Asha Iyer" },
      unit,
      { profileType: "BRIDE", dateOfBirth: "1996-05-10", timeOfBirth: "09:15" }
    );
    expect(saved).toMatchObject({ seekerUniqueId, status: "NOT_VERIFIED", fullName: "Asha Iyer" });
    expect(saved.importMetadata?.draftReviewedByUserId).toBe(memberA.yvUserId);
    expect((await seekers().getSeekerById(other.seeker.seekerUniqueId))?.status).toBe("DRAFT");
    expect((await adminProfilesService.listUnifiedProfiles(admin, unit)).counts).toMatchObject({
      totalProfiles: 1,
      pendingProfiles: 1,
      verifiedProfiles: 0,
    });
  });

  it("keeps a private import private, and hides where originals are stored", async () => {
    const { seeker } = await paste(memberA, "Candidate Name: Secret Note\nDOB: 1995-02-02", {
      visibility: "PRIVATE",
    });
    expect(seeker).toMatchObject({ status: "PRIVATE", visibility: "PRIVATE" });
    const sent = sanitizeSeekerForClient({
      ...seeker,
      importMetadata: { ...seeker.importMetadata!, sourceStoragePath: "private/secret/file.pdf" },
    });
    expect(JSON.stringify(sent)).not.toContain("private/secret");
  });

  it("takes the owner of pasted biodata from the session, whatever the request claims", async () => {
    const pasteUrl = "/api/units/vastalliance/profiles/paste";
    const body = {
      profileType: "BRIDE",
      text: "Candidate Name: Leela Devi\nDOB: 1996-10-02",
      ownerUserId: "spoofed_victim",
      status: "VERIFIED",
      role: "UNIT_ADMIN",
    };
    expect((await callRoute(pasteRoute.POST, pasteUrl, params, { body })).status).toBe(401);

    await signIn(memberA, unit);
    const created = await callRoute(pasteRoute.POST, pasteUrl, params, { body });
    expect(created.status).toBe(201);
    expect(created.body.seeker).toMatchObject({
      ownerUserId: memberA.yvUserId,
      status: "DRAFT",
      creationSource: "MATCH_SEEKER",
    });

    const drafts = await callRoute(
      draftsRoute.GET,
      "/api/units/vastalliance/profiles/bulk-import",
      params
    );
    expect(drafts.status).toBe(200);
    expect(drafts.body.drafts).toMatchObject([{ profileName: "Leela Devi" }]);
  });

  it("offers every way of adding profiles, and explains what a draft still misses", async () => {
    const modal = (initialStep?: "single") =>
      renderToStaticMarkup(
        React.createElement(AddProfileModal, {
          open: true,
          onClose: () => {},
          unitSlug: unit.slug,
          initialStep,
          isPrivateMode: false,
        })
      );
    const { seeker } = await paste(memberA, "Candidate Name: Leela Devi");
    const draft = renderToStaticMarkup(
      React.createElement(EditSeekerBiodataClient, {
        initialSeeker: {
          ...seeker,
          profileTypeUnknown: true,
          importMetadata: {
            ...seeker.importMetadata!,
            missingFields: ["Date of Birth", "Profile Type"],
          },
        },
        currentUser: memberA,
        unitSlug: unit.slug,
        returnSource: "bulk-import",
      })
    );
    const bulk = renderToStaticMarkup(
      React.createElement(BulkImportPanel, { unitSlug: unit.slug, onBusyChange: () => {} })
    );
    for (const [html, texts] of [
      [modal(), ["Add Single Profile", "Add Multiple Profiles"]],
      [modal("single"), ["Paste Text", "Add by Image/PDF/Docs", "Add Manually"]],
      [bulk, ["Upload Multiple Biodata Files", ".xlsx", ".pdf", ".docx"]],
      [
        draft,
        [
          'data-testid="draft-review-banner"',
          "Back to Bulk Import",
          "-- Select Profile Type (Required) --",
          "Date of Birth, Profile Type",
        ],
      ],
    ] as const) {
      for (const text of texts) expect(html).toContain(text);
    }
  });
});
