import { describe, expect, it } from "vitest";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { parseCandidateNames } from "@/lib/document-processing/parsing/nameParser";
import { normalizeDate } from "@/lib/document-processing/normalization/dateNormalizer";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";

describe("Deterministic Biodata Parser & Normalizer", () => {
  describe("Name detection & validation", () => {
    it("extracts candidate name from explicit 'Name:' label", () => {
      const text = `
        BIODATA
        Name: Siddharth Ramesh Deshmukh
        DOB: 12-05-1994
      `;
      const res = parseCandidateNames(text);
      expect(res.primaryName).toBe("Siddharth Ramesh Deshmukh");
    });

    it("extracts candidate name from 'Full Name:' and 'Candidate Name:' labels", () => {
      const text1 = "Full Name: Ananya Roy\nAge: 28";
      expect(parseCandidateNames(text1).primaryName).toBe("Ananya Roy");

      const text2 = "Candidate Name: Rohan Verma\nLocation: Pune";
      expect(parseCandidateNames(text2).primaryName).toBe("Rohan Verma");
    });

    it("identifies candidate name from top header line when explicit label is absent", () => {
      const text = `
        Pooja Hemant Kulkarni
        Date of Birth: 22-11-1996
        Education: B.Com
      `;
      const res = parseCandidateNames(text);
      expect(res.primaryName).toBe("Pooja Hemant Kulkarni");
    });

    it("identifies multiple candidate names without arbitrary selection", () => {
      const text = `
        Candidate Name: Arjun Kapoor
        Father Name: Suresh Kapoor
      `;
      const res = parseCandidateNames(text);
      expect(res.candidateNames.length).toBeGreaterThanOrEqual(1);
      expect(res.candidateNames).toContain("Arjun Kapoor");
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

    it("strictly rejects empty and whitespace names", () => {
      expect(validateName("").isValid).toBe(false);
      expect(validateName("   ").isValid).toBe(false);
      expect(validateName("   ").error).toMatch(/enter your full name/i);
    });

    it("rejects document headings like 'Biodata' or 'Resume'", () => {
      expect(validateName("Biodata").isValid).toBe(false);
      expect(validateName("Curriculum Vitae").isValid).toBe(false);
      expect(validateName("Marriage Biodata").isValid).toBe(false);
    });

    it("supports non-English and international Unicode characters", () => {
      const hindiName = "ज्ञानेश पाटील";
      const res1 = validateName(hindiName);
      expect(res1.isValid).toBe(true);
      expect(res1.sanitizedName).toBe(hindiName);

      const frenchName = "François Müller";
      const res2 = validateName(frenchName);
      expect(res2.isValid).toBe(true);

      const hyphenApostropheName = "Mary-Jane O'Connor";
      const res3 = validateName(hyphenApostropheName);
      expect(res3.isValid).toBe(true);
    });
  });

  describe("Date normalization & ambiguity handling", () => {
    it("normalizes unambiguous ISO dates (YYYY-MM-DD)", () => {
      const res = normalizeDate("1994-05-12");
      expect(res.isAmbiguous).toBe(false);
      expect(res.normalized).toBe("1994-05-12");
      expect(res.computedAge).toBeGreaterThanOrEqual(29);
    });

    it("normalizes unambiguous textual dates (DD Month YYYY)", () => {
      const res = normalizeDate("15 August 1995");
      expect(res.isAmbiguous).toBe(false);
      expect(res.normalized).toBe("1995-08-15");
    });

    it("normalizes DD-MM-YYYY when day > 12", () => {
      const res = normalizeDate("25-04-1996");
      expect(res.isAmbiguous).toBe(false);
      expect(res.normalized).toBe("1996-04-25");
    });

    it("flags ambiguous numeric dates (e.g. 03/04/1995) for user confirmation", () => {
      const res = normalizeDate("03/04/1995");
      expect(res.isAmbiguous).toBe(true);
      expect(res.normalized).toBeUndefined();
    });
  });

  describe("Full structured biodata parsing", () => {
    it("parses full biodata text into structured JSON matching existing schema", () => {
      const rawText = `
        PERSONAL BIO-DATA
        Name: Neha Sanjay Mehta
        Date of Birth: 18-09-1997
        Gender: Female
        Marital Status: Never Married
        Religion: Hindu
        Caste: Vaishnav Vanik
        Phone: +91 9876543210
        Email: neha.mehta@example.com
        Location: Ahmedabad, Gujarat
        Native Place: Surat
        Languages: Gujarati, Hindi, English
        
        EDUCATION
        B.Tech in Computer Science from Nirma University (2019)
        Higher Secondary from St. Xavier's High School (2015)
        
        WORK EXPERIENCE
        Senior Software Engineer at TCS Technologies
        Experience: 4 years
        
        Height: 5 ft 4 in
        Diet: Vegetarian
        Hobbies: Classical Dancing, Reading
      `;

      const biodata = parseBiodata(rawText);

      expect(biodata.fullName).toBe("Neha Sanjay Mehta");
      expect(biodata.personalInfo.gender).toBe("Female");
      expect(biodata.personalInfo.maritalStatus).toBe("Never Married");
      expect(biodata.personalInfo.religion).toBe("Hindu");
      expect(biodata.personalInfo.community).toBe("Vaishnav Vanik");
      expect(biodata.personalInfo.phone).toBe("+919876543210");
      expect(biodata.personalInfo.email).toBe("neha.mehta@example.com");
      expect(biodata.personalInfo.location).toBe("Ahmedabad, Gujarat");
      expect(biodata.personalInfo.nativePlace).toBe("Surat");
      expect(biodata.personalInfo.languages).toContain("Gujarati");

      // Education entries
      expect(biodata.education.length).toBeGreaterThanOrEqual(1);
      expect(biodata.education[0].qualification).toMatch(/b\.?tech/i);
      expect(biodata.education[0].institution).toContain("Nirma University");

      // Employment entries
      expect(biodata.employment.length).toBeGreaterThanOrEqual(1);
      expect(biodata.employment[0].designation).toBe("Senior Software Engineer");
      expect(biodata.employment[0].employer).toContain("TCS Technologies");

      // Provenance
      expect(biodata.provenance["fullName"]?.status).toBe("extracted");
      expect(biodata.provenance["dateOfBirth"]?.status).toBe("extracted");

      // Validation
      const val = validateBiodata(biodata);
      expect(val.isValid).toBe(true);

      // Mapping to VastAlliance profile input
      const profileInput = mapBiodataToProfileInput(biodata);
      expect(profileInput.name).toBe("Neha Sanjay Mehta");
      expect(profileInput.details?.some((d) => d.label === "Occupation" && d.value === "Senior Software Engineer")).toBe(true);
      expect(profileInput.details?.some((d) => d.label === "Company" && d.value.includes("TCS"))).toBe(true);
      expect(profileInput.details?.some((d) => d.label === "Location" && d.value.includes("Ahmedabad"))).toBe(true);
      expect(profileInput.details?.some((d) => d.label === "Gender" && d.value === "Female")).toBe(true);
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
