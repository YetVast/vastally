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
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { buildBiodataPreviewViewModel } from "@/lib/document-processing/mapping/biodataOrdering";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

describe("Deterministic Biodata Parser, 4-Section Model & Phone Normalization", () => {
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
        const res = parseCandidateNames(doc);
        expect(res.primaryName).toBe("John Smith");
        expect(res.candidateNames).toEqual(["John Smith"]);
      }
    });

    it("does not treat family names as candidate names", () => {
      const res = parseCandidateNames(`
        Candidate Name: Arjun Kapoor
        Father Name: Suresh Kapoor
      `);
      expect(res.candidateNames).toEqual(["Arjun Kapoor"]);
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
      expect(parsed.provenance["fullName"]?.status).toBe("uncertain");
      expect(parsed.provenance["fullName"]?.isAmbiguous).toBe(true);
      expect(validateBiodata(parsed).warnings.some((w) => w.field === "fullName")).toBe(true);
    });

    it("returns null primaryName when name cannot be identified", () => {
      const res = parseCandidateNames(`
        12345 67890
        contact@example.com
        https://example.com/profile
      `);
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
      const parsed = parseBiodata("Name: Test User\nBirth Date and Time: 03/04/1995, 10:43pm");
      const dobEntry = parsed.candidateDetails?.find((d) => d.label === "Birth Date and Time");
      expect(dobEntry?.isAmbiguous).toBe(true);
      expect(dobEntry?.dateValue).toBeUndefined();
      expect(dobEntry?.timeValue).toBe("22:43");
      expect(dobEntry?.value).toBe("03/04/1995, 10:43 PM");
      expect(validateBiodata(parsed).warnings.some((w) => w.field === "Birth Date and Time")).toBe(
        true
      );
    });
  });

  describe("Phone & WhatsApp normalization and action URL generation", () => {
    it("prepends default +91 when no international prefix is present", () => {
      expect(buildPhoneActionLinks("9876543210")).toEqual({
        displayValue: "9876543210",
        e164Number: "+919876543210",
        whatsappNumber: "919876543210",
        telHref: "tel:+919876543210",
        whatsappHref: "https://wa.me/919876543210",
      });

      expect(buildPhoneActionLinks("98765 43210")).toEqual({
        displayValue: "98765 43210",
        e164Number: "+919876543210",
        whatsappNumber: "919876543210",
        telHref: "tel:+919876543210",
        whatsappHref: "https://wa.me/919876543210",
      });
    });

    it("preserves existing international country code and does not prepend +91 twice", () => {
      expect(buildPhoneActionLinks("+919876543210")).toMatchObject({
        e164Number: "+919876543210",
        whatsappNumber: "919876543210",
        telHref: "tel:+919876543210",
        whatsappHref: "https://wa.me/919876543210",
      });

      expect(buildPhoneActionLinks("919876543210")).toMatchObject({
        e164Number: "+919876543210",
        whatsappNumber: "919876543210",
        telHref: "tel:+919876543210",
        whatsappHref: "https://wa.me/919876543210",
      });

      expect(buildPhoneActionLinks("+60123456789")).toMatchObject({
        e164Number: "+60123456789",
        whatsappNumber: "60123456789",
        telHref: "tel:+60123456789",
        whatsappHref: "https://wa.me/60123456789",
      });

      expect(buildPhoneActionLinks("+1 091-192-2933")).toMatchObject({
        e164Number: "+10911922933",
        whatsappNumber: "10911922933",
        telHref: "tel:+10911922933",
        whatsappHref: "https://wa.me/10911922933",
      });
    });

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
      expect(biodata.candidateDetails?.map((c) => [c.label, c.value, c.sourceOrder, c.sortOrder])).toEqual([
        ["Birth Date and Time", "27 July 1997, 10:43 PM", 1, 1],
        ["Birthplace", "Kuala Lumpur, Malaysia", 2, 2],
        ["Height", "5ft 7inch", 3, 3],
        ["Complexion", "Fair", 5, 4],
        ["Salary", "27 Lakh/Annum", 7, 5],
        ["Rashi", "Midhuna/Gemini", 8, 6],
        ["Star", "Jaista", 9, 7],
        ["Gothram", "Paidipalla", 10, 8],
        ["Religion/Caste", "Hindu/Kapu", 11, 9],
      ]);

      // Family Details (separated into its own section preserving source order & sortOrder)
      expect(biodata.familyDetails?.map((f) => [f.label, f.value, f.sourceOrder, f.sortOrder])).toEqual([
        ["Father's Name", "Jack Daniels", 12, 1],
        ["Father's Occupation", "Pilot", 13, 2],
        ["Mother's Name", "Dayana Diesel", 14, 3],
        ["Mother's Occupation", "Hollywood Actress", 15, 4],
        ["Brother's Name", "Nethan Benzhmen", 16, 5],
        ["Brother's Occupation", "FDI", 17, 6],
      ]);

      // Date/Time metadata
      const birthEntry = biodata.candidateDetails?.[0];
      expect(birthEntry?.fieldKind).toBe("date_time");
      expect(birthEntry?.dateValue).toBe("1997-07-27");
      expect(birthEntry?.timeValue).toBe("22:43");
      expect(birthEntry?.isAmbiguous).toBe(false);
      expect(birthEntry?.originalValue).toBe("27th July 1997, 10:43pm");

      // Section 2: Employment Details
      expect(biodata.employment).toHaveLength(1);
      expect(biodata.employment[0]).toMatchObject({
        designation: "Software Engineer - Team Lead",
        employer: "MayTech India Private Limited",
        location: "Hyderabad",
        sourceOrder: 6,
        sortOrder: 1,
      });

      // Section 3: Education Details
      expect(biodata.education).toHaveLength(1);
      expect(biodata.education[0]).toMatchObject({
        qualification: "BTech",
        specialization: "Computer Science",
        sourceOrder: 4,
        sortOrder: 1,
      });

      // Section 4: Contact Details (both phone numbers + address preserved)
      expect(biodata.contactDetails?.map((c) => [c.label, c.value, c.sourceOrder, c.sortOrder])).toEqual([
        ["Contact No", "+10911922933", 18, 1],
        ["Contact No", "+17611711811", 19, 2],
        ["Address", "Pentagon, Washington DC, USA", 20, 3],
      ]);

      // Zero duplication into legacy personalInfo
      expect(biodata.personalInfo).toEqual({ fullName: "John Smith" });
      expect(biodata.rawExtractedText).toBe(SAMPLE_JOHN_SMITH_BIODATA);
      expect(biodata.unclassifiedFields).toEqual([]);

      // 5-group Preview model
      const preview = buildBiodataPreviewViewModel(biodata);
      expect(preview.candidateDetails).toHaveLength(9);
      expect(preview.employment).toHaveLength(1);
      expect(preview.education).toHaveLength(1);
      expect(preview.familyDetails).toHaveLength(6);
      expect(preview.contactDetails).toHaveLength(3);

      // Schema mapping preserves sections and sortOrder
      const profileInput = mapBiodataToProfileInput(biodata);
      expect(profileInput.name).toBe("John Smith");
      expect(profileInput.details?.some((d) => d.section === "contact" && d.label === "Contact No" && d.value === "+10911922933")).toBe(true);
      expect(profileInput.details?.some((d) => d.section === "contact" && d.label === "Contact No" && d.value === "+17611711811")).toBe(true);
      expect(profileInput.details?.some((d) => d.section === "contact" && d.label === "Address" && d.value === "Pentagon, Washington DC, USA")).toBe(true);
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
      const edu = parseEducation(`
        Education:
        B.Tech (Computer Science) from IIT Madras (2019)
        MBA in Finance from IIM Bangalore (2021)
      `);
      expect(edu).toHaveLength(2);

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

    it("permits empty contact entries without failing validation", () => {
      const parsed = parseBiodata("Name: Priya Nair\nHeight: 5ft 5in");
      parsed.contactDetails = [
        { id: "c1", label: "WhatsApp", value: "", sortOrder: 1 },
      ];
      expect(validateBiodata(parsed).isValid).toBe(true);
    });

    it("preserves unrecognized unlabelled lines in unclassifiedFields and requires mandatory name", () => {
      const text = `
        Name: Vikram Desai
        DOB: 1993-11-08
        Willing to relocate internationally after marriage
      `;
      const biodata = parseBiodata(text);
      expect(biodata.unclassifiedFields).toHaveLength(1);
      expect(validateBiodata(biodata).warnings.some((w) => w.field === "unclassifiedFields")).toBe(
        true
      );

      const noName = parseBiodata("DOB: 1990-01-01\nGender: Male");
      expect(noName.fullName).toBe("");
      expect(validateBiodata(noName).isValid).toBe(false);
    });
  });
});
