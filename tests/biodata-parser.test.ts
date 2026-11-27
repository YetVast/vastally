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
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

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

    it("strictly rejects empty and whitespace names", () => {
      expect(validateName("").isValid).toBe(false);
      expect(validateName("   ").isValid).toBe(false);
      expect(validateName("   ").error).toMatch(/enter your full name/i);
    });

    it("rejects document headings like 'Biodata', 'Bio-Data', or 'Resume'", () => {
      expect(validateName("Bio-Data").isValid).toBe(false);
      expect(validateName("Biodata").isValid).toBe(false);
      expect(validateName("Curriculum Vitae").isValid).toBe(false);
      expect(validateName("Marriage Biodata").isValid).toBe(false);
      expect(validateName("Personal Profile").isValid).toBe(false);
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

  describe("Date and time normalization & ambiguity handling", () => {
    it("normalizes unambiguous ISO dates (YYYY-MM-DD)", () => {
      const res = normalizeDate("1994-05-12");
      expect(res.isAmbiguous).toBe(false);
      expect(res.normalized).toBe("1994-05-12");
      expect(res.computedAge).toBeGreaterThanOrEqual(29);
    });

    it("normalizes unambiguous textual and ordinal dates (DD Month YYYY / 27th July 1997)", () => {
      const res1 = normalizeDate("15 August 1995");
      expect(res1.isAmbiguous).toBe(false);
      expect(res1.normalized).toBe("1995-08-15");

      const res2 = normalizeDate("27th July 1997");
      expect(res2.isAmbiguous).toBe(false);
      expect(res2.normalized).toBe("1997-07-27");

      const res3 = normalizeDate("July 27th, 1997");
      expect(res3.isAmbiguous).toBe(false);
      expect(res3.normalized).toBe("1997-07-27");
    });

    it("separates combined Birth Date and Time cleanly", () => {
      const res = extractDateAndTime("27th July 1997, 10:43pm");
      expect(res.date.normalized).toBe("1997-07-27");
      expect(res.date.isAmbiguous).toBe(false);
      expect(res.birthTime).toBe("10:43 PM");
    });

    it("preserves ambiguous date while still extracting birth time", () => {
      const res = extractDateAndTime("03/04/1995, 10:43pm");
      expect(res.date.isAmbiguous).toBe(true);
      expect(res.date.normalized).toBeUndefined();
      expect(res.date.raw).toBe("03/04/1995");
      expect(res.birthTime).toBe("10:43 PM");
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

  describe("Sample Matrimonial Biodata Regression Fixture (John Smith)", () => {
    it("accurately extracts and maps all fields without losing data or generating false positives", () => {
      const biodata = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

      // 1. Candidate Name & Title Exclusion
      expect(biodata.fullName).toBe("John Smith");
      expect(biodata.personalInfo.fullName).toBe("John Smith");
      expect(biodata.candidateNames).toEqual(["John Smith"]);
      expect(biodata.candidateNames).not.toContain("Bio-Data");

      // 2. Personal Information
      expect(biodata.personalInfo.dateOfBirth).toBe("1997-07-27");
      expect(biodata.personalInfo.dobIsAmbiguous).toBe(false);
      expect(biodata.personalInfo.birthTime).toBe("10:43 PM");
      expect(biodata.personalInfo.birthPlace).toBe("Kuala Lumpur, Malaysia");
      expect(biodata.personalInfo.height).toBe("5ft 7inch");
      expect(biodata.personalInfo.complexion).toBe("Fair");
      expect(biodata.personalInfo.salary).toBe("27 Lakh/Annum");
      expect(biodata.personalInfo.religion).toBe("Hindu");
      expect(biodata.personalInfo.community).toBe("Kapu");

      // 3. Education
      expect(biodata.education).toHaveLength(1);
      expect(biodata.education[0].qualification).toBe("BTech");
      expect(biodata.education[0].specialization).toBe("Computer Science");

      // 4. Multi-line Employment
      expect(biodata.employment).toHaveLength(1);
      expect(biodata.employment[0].designation).toBe("Software Engineer - Team Lead");
      expect(biodata.employment[0].employer).toBe("MayTech India Private Limited");
      expect(biodata.employment[0].location).toBe("Hyderabad");

      // 5. Horoscope / Custom Fields
      const customMap = new Map(
        (biodata.personalInfo.customFields || []).map((cf) => [cf.label, cf.value])
      );
      expect(customMap.get("Rashi")).toBe("Midhuna/Gemini");
      expect(customMap.get("Star")).toBe("Jaista");
      expect(customMap.get("Gothram")).toBe("Paidipalla");

      // 6. Structured Family Background (all 6 fields preserved separately)
      expect(biodata.familyDetails).toHaveLength(6);
      const familyMap = new Map((biodata.familyDetails || []).map((f) => [f.label, f.value]));
      expect(familyMap.get("Father's Name")).toBe("Jack Daniels");
      expect(familyMap.get("Father's Occupation")).toBe("Pilot");
      expect(familyMap.get("Mother's Name")).toBe("Dayana Diesel");
      expect(familyMap.get("Mother's Occupation")).toBe("Hollywood Actress");
      expect(familyMap.get("Brother's Name")).toBe("Nethan Benzhmen");
      expect(familyMap.get("Brother's Occupation")).toBe("FDI");
      expect(biodata.personalInfo.familyBackground).toBeUndefined();

      // 7. Contact Information (both numbers + address)
      expect(biodata.personalInfo.phones).toEqual(["+10911922933", "+17611711811"]);
      expect(biodata.personalInfo.phone).toBe("+10911922933, +17611711811");
      expect(biodata.personalInfo.address).toBe("Pentagon, Washington DC, USA");

      // 8. Personal Description must NOT be "Data"
      expect(biodata.personalInfo.personalDescription).toBeUndefined();

      // 9. Raw Text & Field Preservation
      expect(biodata.rawExtractedText).toBe(SAMPLE_JOHN_SMITH_BIODATA);
      expect(biodata.unclassifiedFields).toEqual([]);

      // 10. Heuristic Provenance (no arbitrary percentages)
      expect(biodata.provenance["fullName"]?.status).toBe("extracted");
      expect(biodata.provenance["fullName"]?.confidence).toBe("medium");
      expect(biodata.provenance["dateOfBirth"]?.confidence).toBe("high");
      expect(biodata.provenance["birthTime"]?.confidence).toBe("high");
      expect(biodata.provenance["phone"]?.sourceText).toBe("+10911922933, +17611711811");

      // 11. Validation & Schema Mapping
      const validation = validateBiodata(biodata);
      expect(validation.isValid).toBe(true);
      expect(validation.warnings).toHaveLength(0);

      const profileInput = mapBiodataToProfileInput(biodata);
      expect(profileInput.name).toBe("John Smith");
      const detailPairs = new Map((profileInput.details || []).map((d) => [d.label, d.value]));
      expect(detailPairs.get("Date of Birth")).toBe("1997-07-27");
      expect(detailPairs.get("Birth Time")).toBe("10:43 PM");
      expect(detailPairs.get("Birthplace")).toBe("Kuala Lumpur, Malaysia");
      expect(detailPairs.get("Height")).toBe("5ft 7inch");
      expect(detailPairs.get("Complexion")).toBe("Fair");
      expect(detailPairs.get("Qualification")).toBe("BTech");
      expect(detailPairs.get("Specialization")).toBe("Computer Science");
      expect(detailPairs.get("Occupation")).toBe("Software Engineer - Team Lead");
      expect(detailPairs.get("Company")).toBe("MayTech India Private Limited");
      expect(detailPairs.get("Work Location")).toBe("Hyderabad");
      expect(detailPairs.get("Salary")).toBe("27 Lakh/Annum");
      expect(detailPairs.get("Rashi")).toBe("Midhuna/Gemini");
      expect(detailPairs.get("Star")).toBe("Jaista");
      expect(detailPairs.get("Gothram")).toBe("Paidipalla");
      expect(detailPairs.get("Religion")).toBe("Hindu");
      expect(detailPairs.get("Community")).toBe("Kapu");
      expect(detailPairs.get("Father's Name")).toBe("Jack Daniels");
      expect(detailPairs.get("Father's Occupation")).toBe("Pilot");
      expect(detailPairs.get("Mother's Name")).toBe("Dayana Diesel");
      expect(detailPairs.get("Mother's Occupation")).toBe("Hollywood Actress");
      expect(detailPairs.get("Brother's Name")).toBe("Nethan Benzhmen");
      expect(detailPairs.get("Brother's Occupation")).toBe("FDI");
      expect(detailPairs.get("Phone")).toBe("+10911922933, +17611711811");
      expect(detailPairs.get("Address")).toBe("Pentagon, Washington DC, USA");
      expect(detailPairs.has("Personal Description")).toBe(false);
    });
  });

  describe("Education, Employment, Multi-line, Custom Fields, and Layout Edge Cases", () => {
    it("supports multiple education entries and grouped education labels", () => {
      const text = `
        Education:
        B.Tech (Computer Science) from IIT Madras (2019)
        MBA in Finance from IIM Bangalore (2021)
      `;
      const edu = parseEducation(text);
      expect(edu).toHaveLength(2);
      expect(edu[0].qualification).toBe("B.Tech");
      expect(edu[0].specialization).toBe("Computer Science");
      expect(edu[0].institution).toBe("IIT Madras");
      expect(edu[0].graduationYear).toBe("2019");
      expect(edu[1].qualification).toBe("MBA");
      expect(edu[1].specialization).toBe("Finance");
      expect(edu[1].institution).toBe("IIM Bangalore");
      expect(edu[1].graduationYear).toBe("2021");

      const grouped = parseEducation(`
        Education:
        Qualification: MTech
        Specialization: Artificial Intelligence
        University: IIIT Hyderabad
        Graduation Year: 2022
      `);
      expect(grouped).toHaveLength(1);
      expect(grouped[0].qualification).toBe("MTech");
      expect(grouped[0].specialization).toBe("Artificial Intelligence");
      expect(grouped[0].institution).toBe("IIIT Hyderabad");
      expect(grouped[0].graduationYear).toBe("2022");
    });

    it("handles multiple employment entries and preserves commas inside titles/companies", () => {
      const multiRoleText = `
        Employment History:
        Software Engineer - Team Lead,
        MayTech India Private limited, Hyderabad (2022 - Present)
        Software Engineer at Infosys Technologies, Pune (2019 - 2022)
      `;
      const roles = parseEmployment(multiRoleText);
      expect(roles).toHaveLength(2);
      expect(roles[0]).toMatchObject({
        designation: "Software Engineer - Team Lead",
        employer: "MayTech India Private Limited",
        location: "Hyderabad",
        duration: "2022 - Present",
      });
      expect(roles[1]).toMatchObject({
        designation: "Software Engineer",
        employer: "Infosys Technologies",
        location: "Pune",
        duration: "2019 - 2022",
      });

      // Do not assume every comma indicates a new employer
      const commaTitleAndInc = parseEmployment(`
        Occupation: Vice President, Engineering, Acme Technologies, Bengaluru
        Previous Role: Senior Consultant, Deloitte Consulting, Inc., Mumbai
      `);
      expect(commaTitleAndInc).toHaveLength(2);
      expect(commaTitleAndInc[0].designation).toBe("Vice President, Engineering");
      expect(commaTitleAndInc[0].employer).toBe("Acme Technologies");
      expect(commaTitleAndInc[0].location).toBe("Bengaluru");
      expect(commaTitleAndInc[1].designation).toBe("Senior Consultant");
      expect(commaTitleAndInc[1].employer).toBe("Deloitte Consulting, Inc.");
      expect(commaTitleAndInc[1].location).toBe("Mumbai");
    });

    it("extracts multiple phone numbers from various separators and multiple lines", () => {
      expect(extractAndNormalizePhones("+10911922933, +17611711811")).toEqual([
        "+10911922933",
        "+17611711811",
      ]);
      expect(extractAndNormalizePhones("+91 98765 43210 / +91 91234 56789")).toEqual([
        "+919876543210",
        "+919123456789",
      ]);

      const biodata = parseBiodata(`
        Name: Priya Nair
        Phone: +91 9876543210
        Alternate Phone: +91 9123456789
      `);
      expect(biodata.personalInfo.phones).toEqual(["+919876543210", "+919123456789"]);
      expect(biodata.personalInfo.phone).toBe("+919876543210, +919123456789");
    });

    it("handles section variations, unknown custom labels, multi-line address, and About Candidate", () => {
      const text = `
        Marriage Biodata
        Personal Information
        Full Name: Aarti Menon
        Date & Time of Birth: 03/04/1995, 6:15am
        Horoscope
        Nakshatra: Rohini
        Rashi: Vrishabha
        Gothram: Bharadwaja
        Additional Details
        Dietary Preference: Vegetarian
        Visa Status: US Permanent Resident
        Contact Information
        Address: 420 Maple Avenue,
        Suite 14B,
        Austin, Texas, USA
        About Candidate
        Warm, career-oriented software architect who enjoys classical music and hiking.
      `;

      const biodata = parseBiodata(text);
      expect(biodata.fullName).toBe("Aarti Menon");
      expect(biodata.personalInfo.dateOfBirth).toBe("03/04/1995");
      expect(biodata.personalInfo.dobIsAmbiguous).toBe(true);
      expect(biodata.personalInfo.birthTime).toBe("6:15 AM");
      expect(biodata.personalInfo.address).toBe("420 Maple Avenue, Suite 14B, Austin, Texas, USA");
      expect(biodata.personalInfo.personalDescription).toBe(
        "Warm, career-oriented software architect who enjoys classical music and hiking."
      );

      const customMap = new Map(
        (biodata.personalInfo.customFields || []).map((c) => [c.label, c.value])
      );
      expect(customMap.get("Nakshatra")).toBe("Rohini");
      expect(customMap.get("Rashi")).toBe("Vrishabha");
      expect(customMap.get("Gothram")).toBe("Bharadwaja");
      expect(customMap.get("Dietary Preference")).toBe("Vegetarian");
      expect(customMap.get("Visa Status")).toBe("US Permanent Resident");
    });

    it("handles flat documents without section headers and preserves unrecognized lines in unclassifiedFields", () => {
      const text = `
        Name: Vikram Desai
        DOB: 1993-11-08
        Willing to relocate internationally after marriage
        Holds valid US B1/B2 visa
      `;
      const biodata = parseBiodata(text);
      expect(biodata.fullName).toBe("Vikram Desai");
      expect(biodata.personalInfo.dateOfBirth).toBe("1993-11-08");
      expect(biodata.unclassifiedFields).toHaveLength(2);
      expect(biodata.unclassifiedFields?.map((u) => u.text)).toContain(
        "Willing to relocate internationally after marriage"
      );
      expect(biodata.rawExtractedText).toBe(text);

      const validation = validateBiodata(biodata);
      expect(validation.isValid).toBe(true);
      expect(validation.warnings.some((w) => w.field === "unclassifiedFields")).toBe(true);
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
      expect(biodata.personalInfo.phones).toEqual(["+919876543210"]);
      expect(biodata.personalInfo.email).toBe("neha.mehta@example.com");
      expect(biodata.personalInfo.location).toBe("Ahmedabad, Gujarat");
      expect(biodata.personalInfo.nativePlace).toBe("Surat");
      expect(biodata.personalInfo.languages).toContain("Gujarati");
      expect(biodata.personalInfo.height).toBe("5 ft 4 in");

      // Education entries
      expect(biodata.education.length).toBe(2);
      expect(biodata.education[0].qualification).toMatch(/b\.?tech/i);
      expect(biodata.education[0].institution).toBe("Nirma University");
      expect(biodata.education[0].graduationYear).toBe("2019");

      // Employment entries
      expect(biodata.employment.length).toBe(1);
      expect(biodata.employment[0].designation).toBe("Senior Software Engineer");
      expect(biodata.employment[0].employer).toBe("TCS Technologies");
      expect(biodata.employment[0].duration).toBe("4 years");

      // Provenance
      expect(biodata.provenance["fullName"]?.status).toBe("extracted");
      expect(biodata.provenance["dateOfBirth"]?.status).toBe("extracted");
      expect(typeof biodata.provenance["fullName"]?.confidence).toBe("string");

      // Validation
      const val = validateBiodata(biodata);
      expect(val.isValid).toBe(true);

      // Mapping to VastAlliance profile input
      const profileInput = mapBiodataToProfileInput(biodata);
      expect(profileInput.name).toBe("Neha Sanjay Mehta");
      expect(
        profileInput.details?.some((d) => d.label === "Occupation" && d.value === "Senior Software Engineer")
      ).toBe(true);
      expect(profileInput.details?.some((d) => d.label === "Company" && d.value.includes("TCS"))).toBe(true);
      expect(
        profileInput.details?.some((d) => d.label === "Location" && d.value.includes("Ahmedabad"))
      ).toBe(true);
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
