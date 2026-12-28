import { describe, expect, it } from "vitest";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { parseCandidateNames } from "@/lib/document-processing/parsing/nameParser";
import { parseEducation } from "@/lib/document-processing/parsing/educationParser";
import { parseEmployment } from "@/lib/document-processing/parsing/employmentParser";
import { extractDateAndTime, normalizeDate } from "@/lib/document-processing/normalization/dateNormalizer";
import {
  buildPhoneActionLinks,
  extractAndNormalizePhones,
  extractPhoneActionLinks,
} from "@/lib/document-processing/normalization/phoneNormalizer";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { listFilledSections, normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataSections";
import {
  birthLabelKind,
  isContactDetail,
  isContactDetailLabel,
  isFamilyDetailLabel,
  revealsBirth,
} from "@/lib/document-processing/mapping/detailLabels";
import { readDocumentItems } from "@/lib/document-processing/parsing/sectionParser";
import { findBirth } from "@/lib/seeker/import-helpers";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

const namesIn = (text: string) => parseCandidateNames(text, readDocumentItems(text));
const pairs = (rows: Array<{ label: string; value: string }>) =>
  rows.map((row) => [row.label, row.value]);

describe("Deterministic Biodata Parser, 4-Section Model & Phone Normalization", () => {
  describe("Name detection & source label preservation", () => {
    it("extracts candidate name and preserves explicit source label", () => {
      const text = `
        BIODATA
        Name: Siddharth Ramesh Deshmukh
        DOB: 12-05-1994
      `;
      const res = namesIn(text);
      expect(res.names).toEqual(["Siddharth Ramesh Deshmukh"]);
      expect(res.label).toBe("Name");
    });

    it("preserves 'Full Name' and 'Candidate Name' source labels without forcing Full Name", () => {
      const parsed1 = parseBiodata("Full Name: Ananya Roy\nAge: 28");
      expect(parsed1.fullName).toBe("Ananya Roy");
      expect(parsed1.candidateNameLabel).toBe("Full Name");

      const parsed2 = parseBiodata("Candidate Name: Rohan Verma\nLocation: Pune");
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
        expect(namesIn(doc).names).toEqual(["John Smith"]);
      }
    });

    it("does not treat family names as candidate names", () => {
      const res = namesIn(`
        Candidate Name: Arjun Kapoor
        Father Name: Suresh Kapoor
      `);
      expect(res.names).toEqual(["Arjun Kapoor"]);
    });

    it("flags multiple genuinely plausible candidate names for user confirmation", () => {
      const parsed = parseBiodata(`
        Bio-Data
        John Smith
        Jonathan Smith
        Personal Details
        Height: 5ft 7inch
      `);
      expect(parsed.candidateNames).toEqual(["John Smith", "Jonathan Smith"]);
      expect(parsed.provenance.fullName?.status).toBe("uncertain");
    });

    it("finds no name where there is none", () => {
      const res = namesIn(`
        12345 67890
        contact@example.com
        https://example.com/profile
      `);
      expect(res.names).toEqual([]);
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
      expect(res.time24).toBe("22:43");
    });

    it("preserves ambiguous numeric dates without silently normalizing", () => {
      const parsed = parseBiodata("Name: Test User\nBirth Date and Time: 03/04/1995, 10:43pm");
      const dobEntry = parsed.candidateDetails?.find((d) => d.label === "Birth Date and Time");
      expect(dobEntry?.isAmbiguous).toBe(true);
      expect(dobEntry?.dateValue).toBeUndefined();
      expect(dobEntry?.timeValue).toBe("22:43");
      expect(dobEntry?.value).toBe("03/04/1995, 10:43 PM");
      expect(findBirth(parsed)).toEqual({
        dateOfBirth: "",
        timeOfBirth: "22:43",
        warnings: ['Date of birth "03/04/1995, 10:43 PM" is ambiguous and needs confirmation.'],
      });
    });
  });

  describe("Phone & WhatsApp normalization and action URL generation", () => {
    const link = (digits: string) => ({
      number: `+${digits}`,
      telHref: `tel:+${digits}`,
      whatsappHref: `https://wa.me/${digits}`,
    });

    it.each([
      ["9876543210", "919876543210"],
      ["98765 43210", "919876543210"],
      ["098765 43210", "919876543210"],
      ["919876543210", "919876543210"],
      ["+919876543210", "919876543210"],
      ["+60123456789", "60123456789"],
      ["+1 091-192-2933", "10911922933"],
    ])("links %s to the right country", (typed, digits) => {
      expect(buildPhoneActionLinks(typed)).toEqual(link(digits));
    });

    it.each(["040-23456789", "2025550143", "0044 20 7946 0958"])(
      "lets people call %s, but does not guess its country for WhatsApp",
      (typed) => {
        const links = buildPhoneActionLinks(typed);
        expect(links?.telHref).toMatch(/^tel:\+?\d+$/);
        expect(links?.telHref).not.toContain("+91");
        expect(links?.whatsappHref).toBeUndefined();
      }
    );

    it("suppresses phone and WhatsApp actions for empty, invalid, email, or address values", () => {
      expect(buildPhoneActionLinks("")).toBeNull();
      expect(buildPhoneActionLinks("   ")).toBeNull();
      expect(buildPhoneActionLinks("12345")).toBeNull();
      expect(buildPhoneActionLinks("abc")).toBeNull();
      expect(buildPhoneActionLinks("candidate@example.com")).toBeNull();
      expect(buildPhoneActionLinks("Pentagon, Washington DC, USA")).toBeNull();
      expect(buildPhoneActionLinks("Flat 402, Road 123456")).toBeNull();
      expect(extractPhoneActionLinks("Pentagon, Washington DC, USA")).toEqual([]);
    });
  });

  describe("Sample Matrimonial Biodata Regression Fixture (John Smith)", () => {
    it("routes all personal & family attributes to Candidate Details, contacts to Contact Details, and preserves ordering", () => {
      const biodata = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

      expect(biodata.fullName).toBe("John Smith");
      expect(biodata.candidateNameLabel).toBeUndefined();
      expect(biodata.candidateNames).toEqual(["John Smith"]);

      // Candidate Details (personal + horoscope in exact source order, without duplicating family fields)
      expect(pairs(biodata.candidateDetails)).toEqual([
        ["Birth Date and Time", "27 July 1997, 10:43 PM"],
        ["Birthplace", "Kuala Lumpur, Malaysia"],
        ["Height", "5ft 7inch"],
        ["Complexion", "Fair"],
        ["Salary", "27 Lakh/Annum"],
        ["Rashi", "Midhuna/Gemini"],
        ["Star", "Jaista"],
        ["Gothram", "Paidipalla"],
        ["Religion/Caste", "Hindu/Kapu"],
      ]);

      // Family Details (separated into its own section preserving source order & sortOrder)
      expect(pairs(biodata.familyDetails)).toEqual([
        ["Father's Name", "Jack Daniels"],
        ["Father's Occupation", "Pilot"],
        ["Mother's Name", "Dayana Diesel"],
        ["Mother's Occupation", "Hollywood Actress"],
        ["Brother's Name", "Nethan Benzhmen"],
        ["Brother's Occupation", "FDI"],
      ]);

      // Date/Time metadata
      const birthEntry = biodata.candidateDetails?.[0];
      expect(birthEntry?.dateValue).toBe("1997-07-27");
      expect(birthEntry?.timeValue).toBe("22:43");
      expect(birthEntry?.isAmbiguous).toBe(false);

      // Section 2: Employment Details
      expect(biodata.employment).toHaveLength(1);
      expect(biodata.employment[0]).toMatchObject({
        designation: "Software Engineer - Team Lead",
        employer: "MayTech India Private Limited",
        location: "Hyderabad",
      });

      // Section 3: Education Details
      expect(biodata.education).toHaveLength(1);
      expect(biodata.education[0]).toMatchObject({
        qualification: "BTech",
        specialization: "Computer Science",
      });

      // Section 4: Contact Details (both phone numbers + address preserved)
      expect(pairs(biodata.contactDetails)).toEqual([
        ["Contact No", "+10911922933"],
        ["Contact No", "+17611711811"],
        ["Address", "Pentagon, Washington DC, USA"],
      ]);

      expect(biodata.rawExtractedText).toBe(SAMPLE_JOHN_SMITH_BIODATA);
      expect(biodata.unclassifiedFields).toEqual([]);

      const preview = listFilledSections(biodata);
      expect(preview.candidateDetails).toHaveLength(9);
      expect(preview.employment).toHaveLength(1);
      expect(preview.education).toHaveLength(1);
      expect(preview.familyDetails).toHaveLength(6);
      expect(preview.contactDetails).toHaveLength(3);
    });

    it("fixes OCR 'Address H Pentagon' separator without altering the address value", () => {
      const ocrVariant = SAMPLE_JOHN_SMITH_BIODATA.replace(
        "Address: Pentagon, Washington DC, USA",
        "Address H Pentagon, Washington DC, USA"
      );
      const parsed = parseBiodata(ocrVariant);
      const addressEntry = parsed.contactDetails?.find((d) => d.label === "Address");
      expect(addressEntry?.value).toBe("Pentagon, Washington DC, USA");
      expect(parsed.unclassifiedFields).toEqual([]);
    });
  });

  describe("Education, Employment, Multi-phone, Unknown Labels, and Unrecognized Layouts", () => {
    it("supports multiple education and employment entries", () => {
      const edu = parseEducation(readDocumentItems(`
        Education:
        B.Tech (Computer Science) from IIT Madras (2019)
        MBA in Finance from IIM Bangalore (2021)
      `));
      expect(edu).toHaveLength(2);

      const roles = parseEmployment(readDocumentItems(`
        Occupation: Vice President, Engineering, Acme Technologies, Bengaluru
        Previous Role: Senior Consultant, Deloitte Consulting, Inc., Mumbai
      `));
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

    it("preserves multiple phone numbers, custom contact labels, and unknown candidate labels", () => {
      expect(extractAndNormalizePhones("+10911922933, +17611711811")).toEqual([
        "+10911922933",
        "+17611711811",
      ]);

      const parsed = parseBiodata(`
        Name: Neha Sanjay Mehta
        Date of Birth: 18-09-1997
        Visa Status: US Green Card
        Contact Details:
        WhatsApp: +91 9876543210
        Office Contact: 9876543211
      `);

      expect(parsed.candidateDetails?.map((d) => [d.label, d.value])).toEqual([
        ["Date of Birth", "1997-09-18"],
        ["Visa Status", "US Green Card"],
      ]);
      expect(parsed.contactDetails?.map((d) => [d.label, d.value])).toEqual([
        ["WhatsApp", "+91 9876543210"],
        ["Office Contact", "9876543211"],
      ]);
    });

    it("preserves unrecognized unlabelled lines in unclassifiedFields and requires mandatory name", () => {
      const text = `
        Name: Vikram Desai
        DOB: 1993-11-08
        Willing to relocate internationally after marriage
      `;
      const biodata = parseBiodata(text);
      expect(biodata.unclassifiedFields).toHaveLength(1);
      expect(biodata.unclassifiedFields[0].text).toBe(
        "Willing to relocate internationally after marriage"
      );

      const noName = parseBiodata("DOB: 1990-01-01\nGender: Male");
      expect(noName.fullName).toBe("");
      expect(validateName(noName.fullName).isValid).toBe(false);
    });
  });

  describe("Which section a row belongs to", () => {
    it("treats the numbers and addresses of relatives as contact details", () => {
      const parsed = parseBiodata(`
        Name: Asha Rao
        Family Details:
        Father's Name: Suresh Rao
        Father's Mobile: 9876543210
        Mother's Contact No - 9876500000
        Parents Address: Banjara Hills, Hyderabad
        Uncle: 9123456789
        Number of Sisters: 1
      `);
      expect(pairs(parsed.familyDetails)).toEqual([
        ["Father's Name", "Suresh Rao"],
        ["Number of Sisters", "1"],
      ]);
      expect(pairs(parsed.contactDetails)).toEqual([
        ["Father's Mobile", "9876543210"],
        ["Mother's Contact No", "9876500000"],
        ["Parents Address", "Banjara Hills, Hyderabad"],
        ["Uncle", "9123456789"],
      ]);
    });

    it("moves such rows also in biodatas that were saved before", () => {
      const row = (id: string, label: string, value: string) => ({ id, label, value });
      const sections = normalizeBiodataSections({
        candidateDetails: [
          row("1", "Height", "5 ft"),
          row("2", "Father's Phone", "98765 43210"),
          row("3", "Mother", "Latha"),
        ],
        familyDetails: [row("4", "Brother", "asha@example.com")],
        contactDetails: [row("5", "Father's Phone", "98765 43210")],
      });
      expect(pairs(sections.candidateDetails)).toEqual([["Height", "5 ft"]]);
      expect(pairs(sections.familyDetails)).toEqual([["Mother", "Latha"]]);
      expect(pairs(sections.contactDetails)).toEqual([
        ["Father's Phone", "98765 43210"],
        ["Brother", "asha@example.com"],
      ]);
    });

    it.each(["Father's Mobile", "Alternate WhatsApp No.", "E-mail ID", "Permanent Address"])(
      "knows that %s is a contact detail",
      (label) => expect(isContactDetailLabel(label)).toBe(true)
    );
    it.each(["Mobile Developer", "Father's Occupation", "Mother Tongue", "Contact Lenses", "Height"])(
      "knows that %s is none",
      (label) => {
        expect(isContactDetailLabel(label)).toBe(false);
        expect(isContactDetail({ label, value: "Yes" })).toBe(false);
      }
    );
    it("does not take the mother tongue for a relative", () => {
      expect(isFamilyDetailLabel("Mother Tongue")).toBe(false);
      expect(isFamilyDetailLabel("Mother")).toBe(true);
    });

    it.each([
      ["DOB", "date"],
      ["D.O.B.", "date"],
      ["Date of Birth (DD/MM/YYYY)", "date"],
      ["Birthday", "date"],
      ["Time of Birth", "time"],
      ["Birth Date and Time", "date_time"],
      ["Date & Time of Birth", "date_time"],
      ["DOB / TOB", "date_time"],
      ["Birth Place", null],
      ["Date, Time & Place of Birth", null],
    ])("reads the label %s as %s", (label, kind) => expect(birthLabelKind(label)).toBe(kind));

    it("notices every label that gives away the day of birth", () => {
      for (const label of ["DOB", "Date, Time & Place of Birth", "Born", "D.O.B & Place"]) {
        expect(revealsBirth(label)).toBe(true);
      }
      for (const label of ["Birth Place", "Birth Star", "Place of Birth", "Height"]) {
        expect(revealsBirth(label)).toBe(false);
      }
    });
  });
});
