import { describe, expect, it } from "vitest";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { parseCandidateNames } from "@/lib/document-processing/parsing/nameParser";
import { parseEducation } from "@/lib/document-processing/parsing/educationParser";
import { parseEmployment } from "@/lib/document-processing/parsing/employmentParser";
import { extractDateAndTime, normalizeDate } from "@/lib/document-processing/normalization/dateNormalizer";
import { extractAndNormalizePhones } from "@/lib/document-processing/normalization/phoneNormalizer";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { buildOrderedPreviewItems } from "@/lib/document-processing/mapping/biodataOrdering";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

describe("Deterministic Biodata Parser, Label Preservation & Source Ordering", () => {
  describe("Name detection & source label preservation", () => {
    it("extracts candidate name and preserves explicit source label", () => {
      const text = `
        BIODATA
        Name: Siddharth Ramesh Deshmukh
        DOB: 12-05-1994
      `;
      const res = parseCandidateNames(text);
      expect(res.primaryName).toBe("Siddharth Ramesh Deshmukh");
      expect(res.primaryLabel).toBe("Name");
    });

    it("preserves 'Full Name' and 'Candidate Name' source labels without forcing Full Name", () => {
      const text1 = "Full Name: Ananya Roy\nAge: 28";
      const parsed1 = parseBiodata(text1);
      expect(parsed1.fullName).toBe("Ananya Roy");
      expect(parsed1.candidateNameLabel).toBe("Full Name");

      const text2 = "Candidate Name: Rohan Verma\nLocation: Pune";
      const parsed2 = parseBiodata(text2);
      expect(parsed2.fullName).toBe("Rohan Verma");
      expect(parsed2.candidateNameLabel).toBe("Candidate Name");
    });

    it("leaves candidateNameLabel undefined when candidate name is unlabeled", () => {
      const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);
      expect(parsed.fullName).toBe("John Smith");
      expect(parsed.candidateNameLabel).toBeUndefined();
    });

    it("excludes document titles and section headings while identifying John Smith", () => {
      const titles = [
        "Bio-Data",
        "Biodata",
        "Marriage Biodata",
        "Resume",
        "CV",
        "Curriculum Vitae",
        "Personal Profile",
        "Profile",
      ];

      for (const title of titles) {
        expect(validateName(title).isValid).toBe(false);
        const doc = `${title}\nJohn Smith\nPersonal Details\nHeight: 5ft 7inch`;
        const res = parseCandidateNames(doc);
        expect(res.primaryName).toBe("John Smith");
        expect(res.candidateNames).toEqual(["John Smith"]);
      }
    });

    it("does not treat family names as candidate names", () => {
      const text = `
        Candidate Name: Arjun Kapoor
        Father Name: Suresh Kapoor
      `;
      const res = parseCandidateNames(text);
      expect(res.candidateNames).toEqual(["Arjun Kapoor"]);
    });

    it("flags multiple genuinely plausible candidate names for user confirmation", () => {
      const text = `
        Bio-Data
        John Smith
        Jonathan Smith
        Personal Details
        Height: 5ft 7inch
      `;
      const parsed = parseBiodata(text);
      expect(parsed.candidateNames).toEqual(["John Smith", "Jonathan Smith"]);
      expect(parsed.provenance["fullName"]?.status).toBe("uncertain");
      expect(parsed.provenance["fullName"]?.isAmbiguous).toBe(true);

      const validation = validateBiodata(parsed);
      expect(validation.warnings.some((w) => w.field === "fullName")).toBe(true);
    });

    it("returns null primaryName when name cannot be identified", () => {
      const text = `
        12345 67890
        contact@example.com
        https://example.com/profile
      `;
      const res = parseCandidateNames(text);
      expect(res.primaryName).toBeNull();
      expect(res.candidateNames).toHaveLength(0);
    });

    it("rejects empty, whitespace, and document heading names while supporting Unicode", () => {
      expect(validateName("").isValid).toBe(false);
      expect(validateName("   ").isValid).toBe(false);
      expect(validateName("Bio-Data").isValid).toBe(false);
      expect(validateName("Curriculum Vitae").isValid).toBe(false);
      expect(validateName("ज्ञानेश पाटील").isValid).toBe(true);
      expect(validateName("François Müller").isValid).toBe(true);
      expect(validateName("Mary-Jane O'Connor").isValid).toBe(true);
    });
  });

  describe("Date and time normalization & ambiguity handling", () => {
    it("normalizes unambiguous ISO, textual, and ordinal dates", () => {
      expect(normalizeDate("1994-05-12").normalized).toBe("1994-05-12");
      expect(normalizeDate("15 August 1995").normalized).toBe("1995-08-15");
      expect(normalizeDate("27th July 1997").normalized).toBe("1997-07-27");
      expect(normalizeDate("July 27th, 1997").normalized).toBe("1997-07-27");
      expect(normalizeDate("25-04-1996").normalized).toBe("1996-04-25");
    });

    it("separates combined Birth Date and Time cleanly with 24h picker value", () => {
      const res = extractDateAndTime("27th July 1997, 10:43pm");
      expect(res.date.normalized).toBe("1997-07-27");
      expect(res.date.isAmbiguous).toBe(false);
      expect(res.birthTime).toBe("10:43 PM");
      expect(res.time24).toBe("22:43");
    });

    it("preserves ambiguous numeric dates without silently normalizing", () => {
      const res = extractDateAndTime("03/04/1995, 10:43pm");
      expect(res.date.isAmbiguous).toBe(true);
      expect(res.date.normalized).toBeUndefined();
      expect(res.date.raw).toBe("03/04/1995");
      expect(res.time24).toBe("22:43");

      const parsed = parseBiodata("Name: Test User\nBirth Date and Time: 03/04/1995, 10:43pm");
      const dobEntry = parsed.additionalDetails?.find((d) => d.label === "Birth Date and Time");
      expect(dobEntry?.isAmbiguous).toBe(true);
      expect(dobEntry?.dateValue).toBeUndefined();
      expect(dobEntry?.timeValue).toBe("22:43");
      expect(dobEntry?.value).toBe("03/04/1995, 10:43 PM");
      expect(validateBiodata(parsed).warnings.some((w) => w.field === "Birth Date and Time")).toBe(true);
    });
  });

  describe("Sample Matrimonial Biodata Regression Fixture (John Smith)", () => {
    it("preserves exact source labels, source order (1..19), and avoids data duplication", () => {
      const biodata = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

      // Candidate identity
      expect(biodata.fullName).toBe("John Smith");
      expect(biodata.candidateNameLabel).toBeUndefined();
      expect(biodata.candidateNames).toEqual(["John Smith"]);

      // Education
      expect(biodata.education).toHaveLength(1);
      expect(biodata.education[0].qualification).toBe("BTech");
      expect(biodata.education[0].specialization).toBe("Computer Science");
      expect(biodata.education[0].sourceOrder).toBe(4);

      // Employment
      expect(biodata.employment).toHaveLength(1);
      expect(biodata.employment[0].designation).toBe("Software Engineer - Team Lead");
      expect(biodata.employment[0].employer).toBe("MayTech India Private Limited");
      expect(biodata.employment[0].location).toBe("Hyderabad");
      expect(biodata.employment[0].sourceOrder).toBe(6);

      // Family Details (all 6 in original source order 12..17)
      expect(biodata.familyDetails).toHaveLength(6);
      expect(biodata.familyDetails?.map((f) => [f.label, f.value, f.sourceOrder])).toEqual([
        ["Father's Name", "Jack Daniels", 12],
        ["Father's Occupation", "Pilot", 13],
        ["Mother's Name", "Dayana Diesel", 14],
        ["Mother's Occupation", "Hollywood Actress", 15],
        ["Brother's Name", "Nethan Benzhmen", 16],
        ["Brother's Occupation", "FDI", 17],
      ]);

      // Additional Details (original source labels, values, and relative order)
      expect(biodata.additionalDetails?.map((a) => [a.label, a.value, a.sourceOrder])).toEqual([
        ["Birth Date and Time", "27 July 1997, 10:43 PM", 1],
        ["Birthplace", "Kuala Lumpur, Malaysia", 2],
        ["Height", "5ft 7inch", 3],
        ["Complexion", "Fair", 5],
        ["Salary", "27 Lakh/Annum", 7],
        ["Rashi", "Midhuna/Gemini", 8],
        ["Star", "Jaista", 9],
        ["Gothram", "Paidipalla", 10],
        ["Religion/Caste", "Hindu/Kapu", 11],
        ["Contact No", "+10911922933, +17611711811", 18],
        ["Address", "Pentagon, Washington DC, USA", 19],
      ]);

      // Date/Time picker metadata on Birth Date and Time
      const birthEntry = biodata.additionalDetails?.[0];
      expect(birthEntry?.fieldKind).toBe("date_time");
      expect(birthEntry?.dateValue).toBe("1997-07-27");
      expect(birthEntry?.timeValue).toBe("22:43");
      expect(birthEntry?.isAmbiguous).toBe(false);
      expect(birthEntry?.originalValue).toBe("27th July 1997, 10:43pm");

      // No duplication onto legacy personalInfo fields
      expect(biodata.personalInfo.personalDescription).toBeUndefined();
      expect(biodata.personalInfo.familyBackground).toBeUndefined();
      expect(biodata.personalInfo.height).toBeUndefined();
      expect(biodata.personalInfo.customFields).toBeUndefined();

      // Raw text & unclassified
      expect(biodata.rawExtractedText).toBe(SAMPLE_JOHN_SMITH_BIODATA);
      expect(biodata.unclassifiedFields).toEqual([]);

      // Ordered Preview reproduces exact 1..19 document sequence
      const previewItems = buildOrderedPreviewItems(biodata);
      expect(previewItems.map((i) => i.sourceOrder)).toEqual([
        1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
      ]);
      expect(previewItems.map((i) => i.label)).toEqual([
        "Birth Date and Time",
        "Birthplace",
        "Height",
        "Education",
        "Complexion",
        "Occupation",
        "Salary",
        "Rashi",
        "Star",
        "Gothram",
        "Religion/Caste",
        "Father's Name",
        "Father's Occupation",
        "Mother's Name",
        "Mother's Occupation",
        "Brother's Name",
        "Brother's Occupation",
        "Contact No",
        "Address",
      ]);

      // Schema mapping preserves original labels and source order
      const profileInput = mapBiodataToProfileInput(biodata);
      expect(profileInput.name).toBe("John Smith");
      const detailPairs = new Map((profileInput.details || []).map((d) => [d.label, d.value]));
      expect(detailPairs.get("Birth Date and Time")).toBe("27 July 1997, 10:43 PM");
      expect(detailPairs.get("Birthplace")).toBe("Kuala Lumpur, Malaysia");
      expect(detailPairs.get("Religion/Caste")).toBe("Hindu/Kapu");
      expect(detailPairs.get("Contact No")).toBe("+10911922933, +17611711811");
      expect(detailPairs.get("Address")).toBe("Pentagon, Washington DC, USA");
      expect(detailPairs.get("Father's Name")).toBe("Jack Daniels");
    });

    it("fixes OCR 'Address H Pentagon' separator without altering the address value", () => {
      const ocrVariant = SAMPLE_JOHN_SMITH_BIODATA.replace(
        "Address: Pentagon, Washington DC, USA",
        "Address H Pentagon, Washington DC, USA"
      );
      const parsed = parseBiodata(ocrVariant);
      const addressEntry = parsed.additionalDetails?.find((d) => d.label === "Address");
      expect(addressEntry?.value).toBe("Pentagon, Washington DC, USA");
      expect(parsed.unclassifiedFields).toEqual([]);
    });
  });

  describe("Education, Employment, Multi-phone, Unknown Labels, and Unrecognized Layouts", () => {
    it("supports multiple education entries and grouped education labels", () => {
      const edu = parseEducation(`
        Education:
        B.Tech (Computer Science) from IIT Madras (2019)
        MBA in Finance from IIM Bangalore (2021)
      `);
      expect(edu).toHaveLength(2);
      expect(edu[0]).toMatchObject({
        qualification: "B.Tech",
        specialization: "Computer Science",
        institution: "IIT Madras",
        graduationYear: "2019",
      });
      expect(edu[1]).toMatchObject({
        qualification: "MBA",
        specialization: "Finance",
        institution: "IIM Bangalore",
        graduationYear: "2021",
      });
    });

    it("handles multiple employment entries and preserves commas inside titles/companies", () => {
      const roles = parseEmployment(`
        Occupation: Vice President, Engineering, Acme Technologies, Bengaluru
        Previous Role: Senior Consultant, Deloitte Consulting, Inc., Mumbai
      `);
      expect(roles).toHaveLength(2);
      expect(roles[0]).toMatchObject({
        designation: "Vice President, Engineering",
        employer: "Acme Technologies",
        location: "Bengaluru",
      });
      expect(roles[1]).toMatchObject({
        designation: "Senior Consultant",
        employer: "Deloitte Consulting, Inc.",
        location: "Mumbai",
      });
    });

    it("preserves multiple phone numbers and unknown custom labels in source order", () => {
      expect(extractAndNormalizePhones("+10911922933, +17611711811")).toEqual([
        "+10911922933",
        "+17611711811",
      ]);

      const parsed = parseBiodata(`
        Name: Neha Sanjay Mehta
        Date of Birth: 18-09-1997
        Visa Status: US Green Card
        Dietary Preference: Vegetarian
        Contact No: +91 98765 43210 / +91 91234 56789
      `);

      expect(parsed.additionalDetails?.map((d) => [d.label, d.value])).toEqual([
        ["Date of Birth", "1997-09-18"],
        ["Visa Status", "US Green Card"],
        ["Dietary Preference", "Vegetarian"],
        ["Contact No", "+919876543210, +919123456789"],
      ]);
      expect(parsed.additionalDetails?.[0].fieldKind).toBe("date");
      expect(parsed.additionalDetails?.[0].dateValue).toBe("1997-09-18");
    });

    it("preserves unrecognized unlabelled text lines in unclassifiedFields without silent loss", () => {
      const text = `
        Name: Vikram Desai
        DOB: 1993-11-08
        Willing to relocate internationally after marriage
      `;
      const biodata = parseBiodata(text);
      expect(biodata.fullName).toBe("Vikram Desai");
      expect(biodata.unclassifiedFields).toHaveLength(1);
      expect(biodata.unclassifiedFields?.[0].text).toBe(
        "Willing to relocate internationally after marriage"
      );
      expect(validateBiodata(biodata).warnings.some((w) => w.field === "unclassifiedFields")).toBe(
        true
      );
    });

    it("flags missing name and validates that submission requires name entry", () => {
      const noNameDoc = `
        DOB: 1990-01-01
        Gender: Male
        Education: MBA
        Occupation: Consultant
      `;
      const biodata = parseBiodata(noNameDoc);
      expect(biodata.fullName).toBe("");
      expect(biodata.provenance["fullName"]?.status).toBe("missing");

      const validation = validateBiodata(biodata);
      expect(validation.isValid).toBe(false);
      expect(validation.errors[0].field).toBe("fullName");
      expect(validation.errors[0].message).toMatch(/identify your name/i);
    });
  });
});
