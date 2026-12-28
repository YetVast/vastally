import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BiodataPreview } from "@/components/document/BiodataPreview";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import { RowMenu } from "@/components/document/SortableList";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { readBiodata } from "@/lib/seeker/biodata-input";
import type { StructuredBiodata } from "@/types/biodata";
import type { SeekerProfileType } from "@/types/seeker";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

const sample = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);
const nothing = () => {};

const editor = (
  biodata: StructuredBiodata,
  profileType: SeekerProfileType | null = "GROOM",
  [dateOfBirth, timeOfBirth] = ["", ""]
) =>
  renderToStaticMarkup(
    <BiodataReviewEditor
      initialBiodata={biodata}
      profileType={profileType}
      onProfileTypeChange={nothing}
      initialDateOfBirth={dateOfBirth}
      initialTimeOfBirth={timeOfBirth}
      isSubmitting={false}
      submitLabel="Save Bio-Data"
      onSubmit={nothing}
    />
  );
const preview = (biodata: StructuredBiodata, profileType: SeekerProfileType | null = null) =>
  renderToStaticMarkup(
    <BiodataPreview
      biodata={biodata}
      profileType={profileType}
      isSubmitting={false}
      submitLabel="Save Bio-Data"
      onBackToEdit={nothing}
      onSubmit={nothing}
    />
  );
const positions = (html: string, texts: string[]) => texts.map((text) => html.indexOf(text));
const expectInOrder = (html: string, texts: string[]) => {
  const found = positions(html, texts);
  expect(found.every((position) => position >= 0)).toBe(true);
  expect(found).toEqual([...found].sort((a, b) => a - b));
};
const inputTag = (html: string, id: string) => html.match(new RegExp(`<input[^>]*id="${id}"[^>]*>`))?.[0];

describe("Biodata review editor", () => {
  it("opens every section that has something in it, in a fixed order", () => {
    const html = editor(sample, "GROOM", ["1997-07-27", "22:43"]);
    expectInOrder(html, [
      'data-testid="fixed-profile-fields"',
      'data-testid="quick-section-actions"',
      'id="section-employment-details"',
      'id="section-family-details"',
      'id="section-education-details"',
      'id="section-contact-details"',
    ]);
    expect(html.match(/aria-expanded="true"/g)).toHaveLength(4);
    // 8 rows without the birth row, 1 job, 1 degree, 6 family rows and 3 contacts can be moved
    expect(html.match(/aria-label="Drag to reorder or click for options"/g)).toHaveLength(
      8 + 1 + 1 + 6 + 3
    );
    for (const value of ["John Smith", "Birthplace", "Father&#x27;s Name", "+17611711811", "BTech"]) {
      expect(html).toContain(`value="${value}"`);
    }
    expect(html).toContain('href="tel:+10911922933"');
    expect(html).toContain('href="https://wa.me/17611711811"');
  });

  it("shows the birth once, in fields of its own, and does not make anything up", () => {
    const known = editor(sample, "GROOM", ["1997-07-27", "22:43"]);
    expect(known).not.toContain('value="Birth Date and Time"');
    expect(inputTag(known, "fixed-birth-date")).toContain('value="1997-07-27"');
    expect(inputTag(known, "fixed-birth-time")).toContain('value="22:43"');
    expect(known).toMatch(/data-testid="formatted-birth-datetime">1997-Jul-27[^<]*10:43 PM</);

    const unclear = editor(parseBiodata("Name: Asha Rao\nDOB: 03/04/1995"), "BRIDE");
    expect(inputTag(unclear, "fixed-birth-date")).toContain('value=""');
    expect(inputTag(unclear, "fixed-birth-time")).toContain('value=""');
    expect(unclear).toContain("The document says “03/04/1995”");
    expect(unclear).not.toContain('data-testid="formatted-birth-datetime"');
  });

  it("asks for the profile type only while nobody has chosen it", () => {
    expect(editor(sample, null)).toContain("-- Select Profile Type (Required) --");
    expect(editor(sample, "BRIDE")).not.toContain("-- Select Profile Type (Required) --");
  });

  it("has the right name confirmed when a document has several", () => {
    const html = editor(parseBiodata("Bio-Data\nJohn Smith\nJonathan Smith\nHeight: 5ft 7inch"));
    expect(html).toContain("Multiple Possible Groom Names Detected");
    expect(html).toContain("Jonathan Smith");
    expect(html).toMatch(/<button type="submit"[^>]* disabled=""/);
    expect(editor(sample)).not.toMatch(/<button type="submit"[^>]* disabled=""/);
  });

  it("offers lines that could not be read, and alerts to a missing name", () => {
    const html = editor(parseBiodata("Height: 5ft 5in\nWilling to relocate after the marriage"));
    expect(html).toContain("Willing to relocate after the marriage");
    expect(html).toContain("Add to Groom Details");
    expect(html).toContain("Please enter the groom name to continue.");
  });

  it("offers to move a row only where it can go", () => {
    const disabled = (isFirst: boolean, isLast: boolean) =>
      renderToStaticMarkup(
        <RowMenu isFirst={isFirst} isLast={isLast} onMove={nothing} onDelete={nothing} />
      )
        .split("</button>")
        .filter((button) => button.includes("disabled"))
        .map((button) => button.replace(/<[^>]*>/g, "").trim());
    expect(disabled(false, false)).toEqual([]);
    expect(disabled(true, false)).toEqual(["Move Up"]);
    expect(disabled(true, true)).toEqual(["Move Up", "Move Down"]);
  });
});

describe("Biodata preview", () => {
  it("shows the filled sections in order, without anything internal", () => {
    const html = preview(sample);
    expectInOrder(html, [
      "John Smith",
      "Candidate Details",
      "Employment Details",
      "Family Details",
      "Education Details",
      "Contact Details",
      "Back to Edit",
      "Save Bio-Data",
    ]);
    expect(html).toContain('href="tel:+10911922933"');
    expect(html).not.toContain(sample.employment[0].id);
    expect(preview({ ...sample, employment: [], education: [] })).not.toContain("Employment Details");
  });

  it("keeps the order of the rows, and shows family rows only under family", () => {
    const [first, ...others] = sample.candidateDetails;
    const html = preview({
      ...sample,
      candidateDetails: [...others, first, { id: "x", label: "Father's Name", value: "Jack Daniels" }],
    });
    expectInOrder(html, ["Birthplace", "Gothram", "Birth Date and Time", "Family Details", "Jack Daniels"]);
    expect(html.match(/Jack Daniels/g)).toHaveLength(1);
  });
});

describe("Contact links", () => {
  const links = (value: string, label: string) =>
    renderToStaticMarkup(<ContactActionLinks value={value} label={label} />);

  it("offers a call and WhatsApp for phone numbers", () => {
    expect(links("98765 43210", "WhatsApp")).toContain('href="tel:+919876543210"');
    expect(links("98765 43210", "WhatsApp")).toContain('href="https://wa.me/919876543210"');
    expect(links("+60123456789", "Contact No")).toContain('href="https://wa.me/60123456789"');
  });

  it("offers only a call where the country of a number is not known", () => {
    const html = links("2025550143", "Phone");
    expect(html).toContain('href="tel:2025550143"');
    expect(html).not.toContain("wa.me");
  });

  it("offers an email for an address, and nothing for other text", () => {
    expect(links("candidate@example.com", "Email")).toMatch(/^<[^>]+><a [^>]*href="mailto:/);
    expect(links("Bengaluru, Karnataka", "Address")).toBe("");
    expect(links("", "Phone")).toBe("");
  });
});

describe("Biodata that a browser sends", () => {
  it("keeps only the known fields, as text, and drops empty rows", () => {
    const read = readBiodata({
      fullName: " Asha Rao ",
      isAdmin: true,
      candidateDetails: [
        { id: "1", label: "Height", value: "5 ft", script: "x" },
        { id: "2", label: " ", value: "" },
        { id: "3", label: "Weight", value: { $ne: 1 } },
        null,
      ],
      employment: "none",
      provenance: { fullName: { status: "hacked" } },
      rawExtractedText: "secret",
    });
    expect(read).toMatchObject({
      fullName: "Asha Rao",
      candidateDetails: [
        { id: "1", label: "Height", value: "5 ft" },
        { id: "3", label: "Weight", value: "" },
      ],
      employment: [],
      provenance: { fullName: { status: "user_entered" } },
      rawExtractedText: "",
    });
    expect(read).not.toHaveProperty("isAdmin");
    expect(read.candidateDetails[0]).not.toHaveProperty("script");
  });

  it("moves phone numbers out of the sections that every member can see", () => {
    const read = readBiodata({
      fullName: "Asha Rao",
      familyDetails: [{ id: "1", label: "Father's Mobile", value: "9876543210" }],
      candidateDetails: [{ id: "2", label: "Reach us on", value: "asha@example.com" }],
    });
    expect(read.familyDetails).toEqual([]);
    expect(read.candidateDetails).toEqual([]);
    expect(read.contactDetails.map(({ id }) => id).sort()).toEqual(["1", "2"]);
  });

  it("refuses what is no biodata, or too long to be saved", () => {
    for (const raw of [null, "text", [], 5]) {
      expect(() => readBiodata(raw)).toThrow("Invalid biodata payload.");
    }
    const value = "x".repeat(300_001);
    expect(() => readBiodata({ candidateDetails: [{ id: "1", label: "About", value }] })).toThrow(
      "too much text"
    );
  });
});
