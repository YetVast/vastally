import { BiodataFieldProvenance, PersonalInfo, StructuredBiodata } from "@/types/biodata";
import { parseCandidateNames } from "./nameParser";
import { parseEducation } from "./educationParser";
import { parseEmployment } from "./employmentParser";
import { normalizeDate } from "../normalization/dateNormalizer";
import { normalizeEmail, normalizePhone } from "../normalization/phoneNormalizer";
import { normalizeText } from "../normalization/textNormalizer";

function extractPattern(text: string, regex: RegExp): string | null {
  const match = text.match(regex);
  return match && match[1] ? match[1].trim() : null;
}

/**
 * Deterministic biodata parser translating unstructured text into structured JSON.
 * Preserves source text and page references (provenance) for future AI/SLM explainability.
 */
export function parseBiodata(rawText: string): StructuredBiodata {
  const text = normalizeText(rawText);
  const provenance: Record<string, BiodataFieldProvenance> = {};

  // 1. Candidate Name Detection
  const nameResult = parseCandidateNames(text);
  const fullName = nameResult.primaryName || "";

  if (fullName) {
    provenance["fullName"] = {
      field: "fullName",
      sourceText: fullName,
      status: "extracted",
      confidence: 95,
    };
  } else {
    provenance["fullName"] = {
      field: "fullName",
      status: "missing",
    };
  }

  // 2. Personal Information Extraction
  const personalInfo: PersonalInfo = {
    fullName,
    customFields: [],
  };

  // Date of Birth
  const dobRaw = extractPattern(
    text,
    /(?:date\s*of\s*birth|dob|birth\s*date|born\s*on)\s*[:\-]\s*([^\n\r,;]+)/i
  );
  if (dobRaw) {
    const norm = normalizeDate(dobRaw);
    personalInfo.dateOfBirth = norm.normalized || norm.raw;
    personalInfo.dobIsAmbiguous = norm.isAmbiguous;
    if (norm.computedAge !== undefined) {
      personalInfo.age = String(norm.computedAge);
    }
    provenance["dateOfBirth"] = {
      field: "dateOfBirth",
      sourceText: dobRaw,
      status: norm.isAmbiguous ? "uncertain" : "extracted",
      isAmbiguous: norm.isAmbiguous,
      confidence: norm.isAmbiguous ? 60 : 95,
    };
  }

  // Age (if not already computed)
  if (!personalInfo.age) {
    const ageRaw = extractPattern(text, /\b(?:age|years\s*old)\s*[:\-]\s*(\d{1,2})\b/i);
    if (ageRaw) {
      personalInfo.age = ageRaw;
      provenance["age"] = {
        field: "age",
        sourceText: ageRaw,
        status: "extracted",
        confidence: 90,
      };
    }
  }

  // Gender
  const genderRaw = extractPattern(text, /\b(?:gender|sex)\s*[:\-]\s*(male|female|other|non-binary)\b/i);
  if (genderRaw) {
    personalInfo.gender = genderRaw.replace(/\b\w/g, (c) => c.toUpperCase());
    provenance["gender"] = {
      field: "gender",
      sourceText: genderRaw,
      status: "extracted",
      confidence: 95,
    };
  } else {
    // Check standalone mentions
    const standaloneGender = text.match(/\b(male|female)\b/i);
    if (standaloneGender) {
      personalInfo.gender = standaloneGender[1].replace(/\b\w/g, (c) => c.toUpperCase());
      provenance["gender"] = {
        field: "gender",
        sourceText: standaloneGender[1],
        status: "extracted",
        confidence: 80,
      };
    }
  }

  // Marital Status
  const maritalRaw = extractPattern(
    text,
    /(?:marital\s*status)\s*[:\-]\s*(never\s*married|unmarried|single|divorced|widowed|awaiting\s*divorce)/i
  );
  if (maritalRaw) {
    personalInfo.maritalStatus = maritalRaw.replace(/\b\w/g, (c) => c.toUpperCase());
    provenance["maritalStatus"] = {
      field: "maritalStatus",
      sourceText: maritalRaw,
      status: "extracted",
      confidence: 90,
    };
  }

  // Nationality
  const natRaw = extractPattern(text, /(?:nationality|citizenship)\s*[:\-]\s*([^\n\r,;]+)/i);
  if (natRaw) {
    personalInfo.nationality = natRaw;
    provenance["nationality"] = {
      field: "nationality",
      sourceText: natRaw,
      status: "extracted",
      confidence: 90,
    };
  }

  // Religion & Community
  const religionRaw = extractPattern(text, /(?:religion)\s*[:\-]\s*([^\n\r,;]+)/i);
  if (religionRaw) {
    personalInfo.religion = religionRaw;
    provenance["religion"] = {
      field: "religion",
      sourceText: religionRaw,
      status: "extracted",
      confidence: 90,
    };
  }

  const communityRaw = extractPattern(text, /(?:caste|community|sub-?caste)\s*[:\-]\s*([^\n\r,;]+)/i);
  if (communityRaw) {
    personalInfo.community = communityRaw;
    provenance["community"] = {
      field: "community",
      sourceText: communityRaw,
      status: "extracted",
      confidence: 90,
    };
  }

  // Contact: Phone & Email
  const phoneMatch = text.match(
    /(?:phone|mobile|contact(?:\s*no)?|tel)\s*[:\-]\s*([+]?[\d\s\-().]{8,20})/i
  );
  if (phoneMatch) {
    personalInfo.phone = normalizePhone(phoneMatch[1]);
    provenance["phone"] = {
      field: "phone",
      sourceText: phoneMatch[1],
      status: "extracted",
      confidence: 95,
    };
  } else {
    // Scan standalone international/national phone
    const standalonePhone = text.match(/\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3}[-.\s]?\d{3,4}\b/);
    if (standalonePhone && standalonePhone[0].replace(/\D/g, "").length >= 10) {
      personalInfo.phone = normalizePhone(standalonePhone[0]);
    }
  }

  const emailMatch = text.match(
    /(?:email|e-mail)\s*[:\-]\s*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/i
  );
  if (emailMatch) {
    personalInfo.email = normalizeEmail(emailMatch[1]) || emailMatch[1];
    provenance["email"] = {
      field: "email",
      sourceText: emailMatch[1],
      status: "extracted",
      confidence: 95,
    };
  } else {
    const standaloneEmail = text.match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
    if (standaloneEmail) {
      personalInfo.email = normalizeEmail(standaloneEmail[1]) || standaloneEmail[1];
    }
  }

  // Location & Native Place
  const locRaw = extractPattern(
    text,
    /(?:current\s*location|location|residence|current\s*city|city)\s*[:\-]\s*([^\n\r;]+)/i
  );
  if (locRaw) {
    personalInfo.location = locRaw;
    provenance["location"] = {
      field: "location",
      sourceText: locRaw,
      status: "extracted",
      confidence: 85,
    };
  }

  const nativeRaw = extractPattern(
    text,
    /(?:native\s*place|native|hometown|origin|place\s*of\s*birth)\s*[:\-]\s*([^\n\r;]+)/i
  );
  if (nativeRaw) {
    personalInfo.nativePlace = nativeRaw;
    provenance["nativePlace"] = {
      field: "nativePlace",
      sourceText: nativeRaw,
      status: "extracted",
      confidence: 85,
    };
  }

  // Languages Known
  const langRaw = extractPattern(
    text,
    /(?:languages?(?:\s*known)?|mother\s*tongue)\s*[:\-]\s*([^\n\r;]+)/i
  );
  if (langRaw) {
    personalInfo.languages = langRaw
      .split(/[,/&]+/)
      .map((l) => l.trim())
      .filter(Boolean);
    provenance["languages"] = {
      field: "languages",
      sourceText: langRaw,
      status: "extracted",
      confidence: 85,
    };
  }

  // Family Background
  const familyRaw = extractPattern(
    text,
    /(?:family\s*background|family\s*details|family)\s*[:\-]\s*([^\n\r]+)/i
  );
  if (familyRaw) {
    personalInfo.familyBackground = familyRaw;
    provenance["familyBackground"] = {
      field: "familyBackground",
      sourceText: familyRaw,
      status: "extracted",
      confidence: 80,
    };
  }

  // Personal Description / About Me
  const aboutRaw = extractPattern(
    text,
    /(?:about\s*me|personal\s*description|profile\s*summary|summary|bio)\s*[:\-]\s*([^\n\r]+)/i
  );
  if (aboutRaw) {
    personalInfo.personalDescription = aboutRaw;
    provenance["personalDescription"] = {
      field: "personalDescription",
      sourceText: aboutRaw,
      status: "extracted",
      confidence: 80,
    };
  }

  // Additional custom attributes (Height, Diet, Gotra, etc.)
  const customAttributes = [
    { label: "Height", regex: /(?:height)\s*[:\-]\s*([^\n\r,;]+)/i },
    { label: "Diet", regex: /(?:diet)\s*[:\-]\s*(vegetarian|non-vegetarian|eggetarian|vegan|[^\n\r,;]+)/i },
    { label: "Blood Group", regex: /(?:blood\s*group)\s*[:\-]\s*([^\n\r,;]+)/i },
    { label: "Gotra", regex: /(?:gotra)\s*[:\-]\s*([^\n\r,;]+)/i },
    { label: "Rashi", regex: /(?:rashi|zodiac)\s*[:\-]\s*([^\n\r,;]+)/i },
    { label: "Interests", regex: /(?:interests?|hobbies)\s*[:\-]\s*([^\n\r,;]+)/i },
  ];

  for (const attr of customAttributes) {
    const val = extractPattern(text, attr.regex);
    if (val) {
      personalInfo.customFields?.push({
        label: attr.label,
        value: val,
      });
      provenance[attr.label] = {
        field: attr.label,
        sourceText: val,
        status: "extracted",
        confidence: 85,
      };
    }
  }

  // 3. Education & Employment Extraction
  const education = parseEducation(text);
  const employment = parseEmployment(text);

  return {
    fullName,
    candidateNames: nameResult.candidateNames,
    personalInfo,
    education,
    employment,
    provenance,
    rawExtractedText: text,
  };
}
