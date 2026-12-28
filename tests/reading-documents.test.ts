import { afterEach, describe, expect, it, vi } from "vitest";
import { uploadBiodataDocument, prepareUpload } from "@/lib/client/uploads";
import { readDocument } from "@/lib/document-processing/extraction/readDocument";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { splitMultipleBiodatas } from "@/lib/document-processing/parsing/multiBiodataSplitter";
import {
  acceptAttribute,
  checkUpload,
  checkUploadContent,
  type UploadKind,
} from "@/lib/seeker/file-validation";
import {
  buildMinimalDocx,
  buildMinimalPdf,
  buildMinimalXlsx,
  buildScannedPdf,
  buildZip,
} from "./helpers/documents";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

const readScan = vi.hoisted(() => vi.fn());
vi.mock("@/lib/client/scanned-pdf", () => ({ readScannedPdf: readScan }));

const OLD_OFFICE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const MB = 1024 * 1024;

const read = (kind: UploadKind, buffer: Buffer, scannedText?: string) =>
  readDocument({ buffer, kind, scannedText, fileName: `test.${kind}` });
const word = (body: string) =>
  read(
    "word",
    buildZip([{ name: "word/document.xml", content: `<w:document><w:body>${body}</w:body></w:document>` }])
  );
const paragraph = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const row = (...cells: string[]) =>
  `<w:tr>${cells.map((cell) => `<w:tc>${cell}</w:tc>`).join("")}</w:tr>`;
/** A workbook with these cells, written out as Excel does. */
const sheet = (rows: string, more: { state?: string; shared?: string; styles?: string } = {}) =>
  read(
    "excel",
    buildZip([
      {
        name: "xl/workbook.xml",
        content: `<workbook><sheets><sheet name="List" sheetId="1" ${more.state ?? ""} r:id="rId1"/><sheet name="More" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        content: `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>`,
      },
      { name: "xl/sharedStrings.xml", content: `<sst>${more.shared ?? ""}</sst>` },
      { name: "xl/styles.xml", content: `<styleSheet>${more.styles ?? ""}</styleSheet>` },
      { name: "xl/worksheets/sheet1.xml", content: `<worksheet><sheetData>${rows}</sheetData></worksheet>` },
      {
        name: "xl/worksheets/sheet2.xml",
        content: `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Extra Person</t></is></c></row></sheetData></worksheet>`,
      },
    ])
  );
const cell = (reference: string, text: string) =>
  `<c r="${reference}" t="inlineStr"><is><t>${text}</t></is></c>`;

describe("What may be uploaded", () => {
  it("goes by extension, type and size", () => {
    const check = (name: string, type: string, size = 100) =>
      checkUpload({ name, type, size }, "attachment").valid;
    expect(check("photo.JPG", "image/jpeg")).toBe(true);
    // Phones do not always know the type of a file. Its content decides later.
    expect(check("photo.jpg", "")).toBe(true);
    expect(check("script.exe", "application/octet-stream")).toBe(false);
    expect(check("anim.gif", "image/gif")).toBe(false);
    expect(check("vector.svg", "image/svg+xml")).toBe(false);
    expect(check("mismatch.jpg", "application/pdf")).toBe(false);
    expect(check("empty.png", "image/png", 0)).toBe(false);
    expect(check("huge.pdf", "application/pdf", 15 * MB + 1)).toBe(false);
    expect(check("biodata.docx", "")).toBe(false);
    expect(checkUpload({ name: "biodata.docx", type: "", size: 1 }, "single").valid).toBe(true);
    expect(checkUpload({ name: "list.xlsx", type: "", size: 1 }, "single").valid).toBe(false);
    expect(checkUpload({ name: "list.xlsx", type: "", size: 1 }, "bulk").valid).toBe(true);
    expect(acceptAttribute("single")).toContain(".docx");
    expect(acceptAttribute("single")).not.toContain(".xlsx");
  });

  it("goes by what is really in the file", () => {
    expect(checkUploadContent(Buffer.from("%PDF-1.7"), "a.pdf")).toBeNull();
    expect(checkUploadContent(Buffer.from("%PDF-1.7"), "a.jpg")).toMatch(/not really a \.jpg/);
    // A newer file with an old name can be read, a really old one cannot.
    expect(checkUploadContent(buildMinimalDocx(["Hello"]), "a.doc")).toBeNull();
    expect(checkUploadContent(OLD_OFFICE, "a.doc")).toMatch(/save it as \.docx or PDF/);
    expect(checkUploadContent(OLD_OFFICE, "a.xlsx")).toMatch(/password.*save it as \.xlsx/);
    expect(checkUploadContent(OLD_OFFICE, "a.pdf")).toMatch(/not really a \.pdf/);
  });
});

describe("Sending a document from the browser", () => {
  const answers = (...responses: Response[]) => {
    const requests: FormData[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (String(url).includes("csrf")) return Response.json({ csrfToken: "token" });
        requests.push(init!.body as FormData);
        return responses.shift()!;
      })
    );
    return requests;
  };
  const options = { fields: { batchId: "b1" }, errorMessage: "That did not work." };
  const pdf = new File([new Uint8Array(buildScannedPdf())], "scan.pdf", { type: "application/pdf" });

  afterEach(() => vi.unstubAllGlobals());

  it("refuses files that could not be read or sent anyway", async () => {
    const file = (name: string, ...parts: Buffer[]) =>
      new File(parts.map((part) => new Uint8Array(part)), name);
    await expect(prepareUpload(file("a.doc", OLD_OFFICE), "single")).rejects.toThrow(/before 2007/);
    await expect(
      prepareUpload(file("a.pdf", Buffer.from("%PDF-1.7"), Buffer.alloc(4 * MB)), "single")
    ).rejects.toThrow(/too large to send. Documents can be up to 4\.00 MB/);
    await expect(prepareUpload(pdf, "single")).resolves.toBe(pdf);
  });

  it("reads a scan in the browser when the server asks for it, and sends its text along", async () => {
    readScan.mockResolvedValue("Name: Neha");
    const requests = answers(
      Response.json({ error: "scan", code: "NEEDS_CLIENT_OCR" }, { status: 422 }),
      Response.json({ createdCount: 1 })
    );
    const onScan = vi.fn();
    const result = await uploadBiodataDocument("/api/item", pdf, { ...options, onScan });
    expect(result).toEqual({ createdCount: 1 });
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(requests.map((form) => form.get("scannedPdfOcrText"))).toEqual([null, "Name: Neha"]);
    expect(requests[1].get("batchId")).toBe("b1");
  });

  it("explains a refusal by the hosting, which sends no message of its own", async () => {
    answers(new Response("FUNCTION_PAYLOAD_TOO_LARGE", { status: 413 }));
    await expect(uploadBiodataDocument("/api/item", pdf, options)).rejects.toThrow(
      "This file is too large to send."
    );
  });
});

describe("Reading a PDF", () => {
  it("keeps lines and pages apart", async () => {
    const one = await read("pdf", buildMinimalPdf("Candidate: Amit Joshi\nOccupation: Architect"));
    expect(one).toMatchObject({ method: "embedded_text", warnings: [] });
    expect(one.text.split("\n").map((line) => line.trim())).toEqual([
      "Candidate: Amit Joshi",
      "Occupation: Architect",
    ]);
    const two = await read(
      "pdf",
      buildMinimalPdf("Candidate Name: Priya Patel", "Education: Bachelor of Technology")
    );
    expect(two.text).toBe(
      "--- Page 1 ---\nCandidate Name: Priya Patel\n\n--- Page 2 ---\nEducation: Bachelor of Technology"
    );
  });

  it("points out pages without text, and asks for help when there is no text at all", async () => {
    const mixed = await read("pdf", buildMinimalPdf("Candidate Name: Priya Patel, Pune", " ", "ok"));
    expect(mixed.text).toContain("Priya Patel");
    expect(mixed.warnings).toEqual([expect.stringMatching(/^Page 2, 3 of "test\.pdf" has little/)]);
    await expect(read("pdf", buildScannedPdf())).rejects.toMatchObject({
      status: 422,
      code: "NEEDS_CLIENT_OCR",
    });
    expect(await read("pdf", buildScannedPdf(), "Name: Neha")).toMatchObject({
      text: "Name: Neha",
      method: "ocr_client_canvas",
    });
  });

  it("refuses a damaged file with an explanation", async () => {
    await expect(read("pdf", Buffer.from("%PDF-1.4 random junk"))).rejects.toMatchObject({
      status: 422,
      code: "EXTRACTION_FAILED",
      message: expect.stringContaining("damaged"),
    });
  });

  it("leads to a complete biodata", async () => {
    const { text } = await read("pdf", buildMinimalPdf(SAMPLE_JOHN_SMITH_BIODATA));
    const parsed = parseBiodata(text);
    expect(parsed.fullName).toBe("John Smith");
    expect(parsed.education[0]).toMatchObject({
      qualification: "BTech",
      specialization: "Computer Science",
    });
    expect(parsed.employment[0]).toMatchObject({
      designation: "Software Engineer - Team Lead",
      employer: "MayTech India Private Limited",
      location: "Hyderabad",
    });
    expect(parsed.candidateDetails).toHaveLength(9);
    expect(parsed.familyDetails).toHaveLength(6);
    const contacts = parsed.contactDetails!.map((contact) => contact.value);
    expect(contacts).toEqual(
      expect.arrayContaining(["+10911922933", "+17611711811", "Pentagon, Washington DC, USA"])
    );
  });
});

describe("Reading a Word document", () => {
  it("reads paragraphs, tables and headers in order", async () => {
    const { text, method } = await read(
      "word",
      buildMinimalDocx(["Marriage Biodata"], [["Name", "Meera & Co"], ["Height:", "5 ft"]])
    );
    expect(method).toBe("docx_xml");
    expect(text).toBe("Marriage Biodata\nName: Meera & Co\nHeight: 5 ft");
  });

  it("copes with empty cells, colon columns, layout tables and tables in tables", async () => {
    const inner = `<w:tbl>${row(paragraph("Name"), paragraph(":"), paragraph("Asha"))}</w:tbl>`;
    const { text } = await word(
      `<w:tbl>${row(inner + "<w:p/>", "<w:p/>")}${row(paragraph("Religion"), "<w:p/>")}</w:tbl>` +
        `<w:p w:rsid="1"/>${paragraph("Height: 5 ft")}`
    );
    expect(text).toBe("Name: Asha\nReligion\n\nHeight: 5 ft");
  });

  it("reads a text box once, though the file holds it twice", async () => {
    const box = `<w:txbxContent>${paragraph("Contact: 98765")}</w:txbxContent>`;
    const { text } = await word(
      `<w:p><w:r><mc:AlternateContent><mc:Choice>${box}</mc:Choice><mc:Fallback>${box}</mc:Fallback></mc:AlternateContent></w:r></w:p>${paragraph("Name: Asha")}`
    );
    expect(text).toBe("Contact: 98765\n\nName: Asha");
  });

  it("refuses an archive that is no Word document, and an empty one", async () => {
    const zip = buildZip([{ name: "hello.txt", content: "hello" }]);
    await expect(read("word", zip)).rejects.toThrow("not a Word document");
    await expect(word("<w:p/>")).rejects.toThrow("holds no text");
  });
});

describe("Reading an Excel workbook", () => {
  it("makes one candidate of each filled row, with real dates and unknown columns", async () => {
    const { records } = await read(
      "excel",
      buildMinimalXlsx({
        rows: [
          ["Full Name", "Profile Type", "DOB", "Occupation", "Custom Star Note"],
          ["Aarav Joshi", "Groom", { serialDate: 34400 }, "Architect", "Rohini"],
          ["", "", "", "", ""],
          ["Divya Menon", "Bride", "1996-07-12", "Designer", "Ashwini"],
        ],
      })
    );
    expect(records!.map((record) => record.text)).toEqual([
      "Candidate Name: Aarav Joshi\nProfile Type: Groom\nDate of Birth: 1994-03-07\nOccupation: Architect\nCustom Star Note: Rohini",
      "Candidate Name: Divya Menon\nProfile Type: Bride\nDate of Birth: 1996-07-12\nOccupation: Designer\nCustom Star Note: Ashwini",
    ]);
  });

  it("does not take a candidate for headings, nor lose one below a title", async () => {
    const without = await read(
      "excel",
      buildMinimalXlsx({ rows: [["Star Mehta", "Designer", "Pune"], ["Ravi Rao", "Doctor", "Goa"]] })
    );
    expect(without.records!.map((record) => record.text)).toEqual([
      "Column 1: Star Mehta\nColumn 2: Designer\nColumn 3: Pune",
      "Column 1: Ravi Rao\nColumn 2: Doctor\nColumn 3: Goa",
    ]);
    expect(without.records![0].warnings).toHaveLength(1);
    expect(without.warnings[0]).toMatch(/no headings/);

    const titled = await read(
      "excel",
      buildMinimalXlsx({ rows: [["Brides 2026"], ["Name", "City"], ["Divya Menon", "Kochi"]] })
    );
    expect(titled.records!.map((record) => record.text)).toEqual([
      "Candidate Name: Divya Menon\nCity: Kochi",
    ]);
  });

  it("keeps values under their own heading, whatever else is in the row", async () => {
    const { records } = await sheet(
      `<row r="1">${cell("A1", "Name")}${cell("B1", "Height")}${cell("C1", "City")}${cell("D1", "TOB")}${cell("E1", "Phone")}</row>` +
        `<row r="2" spans="1:5"/>` +
        `<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" s="1"/><c r="C3" t="str"><v>Pune</v></c><c r="D3" s="1"><v>0.40625</v></c><c r="E3"><v>9.87654321E9</v></c></row>`,
      {
        shared: `<si><r><t>Asha </t></r><r><t>Rao</t></r><rPh sb="0" eb="1"><t>x</t></rPh></si>`,
        styles: `<numFmts><numFmt numFmtId="164" formatCode="hh:mm"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs>`,
      }
    );
    expect(records![0].text).toBe(
      "Candidate Name: Asha Rao\nCity: Pune\nBirth Time: 09:45\nContact No: 9876543210"
    );
    expect(records![1].text).toBe("Candidate Name: Extra Person");
  });

  it("leaves out hidden sheets, and says so", async () => {
    const { records, warnings } = await sheet(`<row r="1">${cell("A1", "Old notes")}</row>`, {
      state: `state="hidden"`,
    });
    expect(records).toHaveLength(1);
    expect(warnings).toEqual(['Sheet "List" is hidden and was not imported.']);
  });

  it("refuses a workbook without candidates", async () => {
    await expect(
      read("excel", buildMinimalXlsx({ rows: [["Name", "City"]] }))
    ).rejects.toThrow(/holds no candidates.*has headings but no candidates/);
  });
});

describe("Several biodatas in one document", () => {
  const split = (...lines: string[]) => splitMultipleBiodatas(lines.join("\n"));
  const firstLines = (...lines: string[]) =>
    split(...lines).map((segment) => segment.text.split("\n")[0]);

  it("separates people by name, with or without a line between them", () => {
    const rahul = ["Candidate Name: Rahul Verma", "Date of Birth: 1993-02-10"];
    const priya = ["Candidate Name: Priya Verma", "Date of Birth: 1996-04-19"];
    expect(firstLines(...rahul, "====", ...priya)).toEqual([rahul[0], priya[0]]);
    expect(firstLines(...rahul, "", ...priya)).toEqual([rahul[0], priya[0]]);
  });

  it("knows a plain name, and that a family also has names", () => {
    const asha = ["Name: Asha Rao", "DOB: 1996-04-19", "Height: 5 ft 4 in", "Religion: Hindu"];
    const ravi = ["Name: Ravi Iyer", "DOB: 1993-02-10", "Height: 5 ft 9 in", "Religion: Hindu"];
    expect(firstLines(...asha, ...ravi)).toEqual([asha[0], ravi[0]]);
    expect(split(...asha, "Father Details", "Name: Mohan Rao", "Occupation: Teacher")).toHaveLength(1);
    expect(split(...asha, "Sister", "Name: Usha Rao", "DOB: 1999-01-01")).toHaveLength(1);
  });

  it("keeps the pages and sections of one person together", () => {
    expect(
      split("--- Page 1 ---", "Candidate Name: Priya Patel", "--- Page 2 ---", "Education: B.Tech")
    ).toHaveLength(1);
    expect(
      split("BIODATA", "Name: Priya Patel", "DOB: 1995-08-15", "=====", "Family Details", "Father: Mohan", "=====", "Contact Details", "Phone: 98765")
    ).toHaveLength(1);
    // Her name again at the top of the next page.
    expect(
      split("Name: Priya Patel", "DOB: 1995-08-15", "Height: 5 ft", "Name: Priya Patel", "Religion: Hindu")
    ).toHaveLength(1);
  });

  it("puts a title with the biodata below it", () => {
    const segments = split(
      "Marriage Biodata", "Name: Asha Rao", "DOB: 1996", "Height: 5 ft",
      "Marriage Biodata", "Name: Ravi Iyer", "DOB: 1993", "Height: 6 ft"
    );
    expect(segments.map((segment) => segment.text)).toEqual([
      "Marriage Biodata\nName: Asha Rao\nDOB: 1996\nHeight: 5 ft",
      "Marriage Biodata\nName: Ravi Iyer\nDOB: 1993\nHeight: 6 ft",
    ]);
  });
});
