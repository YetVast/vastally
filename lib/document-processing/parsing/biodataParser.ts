import {
  BiodataFieldProvenance,
  FamilyDetailEntry,
  HeuristicConfidenceLevel,
  PersonalInfo,
  StructuredBiodata,
  UnclassifiedBiodataItem,
} from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";
import { parseCandidateNamesFromStructure } from "./nameParser";
import { parseEducationFromStructure } from "./educationParser";
import { parseEmploymentFromStructure } from "./employmentParser";
import {
  ParsedLabelValueItem,
  isDocumentTitle,
  parseSectionBlocks,
} from "./sectionParser";
import { extractDateAndTime, normalizeTime } from "../normalization/dateNormalizer";
import {
  extractAndNormalizePhones,
  normalizeEmail,
  normalizePhone,
} from "../normalization/phoneNormalizer";
import { normalizeText } from "../normalization/textNormalizer";
import { isDisallowedDocumentTitleOrHeading } from "../validation/nameValidator";

function titleCasePreserve(val: string): string {
  return val.replace(/\b\w/g, (c) => c.toUpperCase());
}

function makeProvenance(
  field: string,
  status: BiodataFieldProvenance["status"],
  confidence: HeuristicConfidenceLevel,
  confidenceBasis: string,
  options?: {
    sourceText?: string;
    sourceLabel?: string;
    section?: string;
    pageNumber?: number;
    isAmbiguous?: boolean;
  }
): BiodataFieldProvenance {
  return {
    field,
    status,
    confidence,
    confidenceBasis,
    sourceText: options?.sourceText,
    sourceLabel: options?.sourceLabel,
    section: options?.section,
    pageNumber: options?.pageNumber,
    isAmbiguous: options?.isAmbiguous,
  };
}

type ScalarPersonalField =
  | "birthTime"
  | "birthPlace"
  | "age"
  | "gender"
  | "maritalStatus"
  | "height"
  | "complexion"
  | "salary"
  | "nationality"
  | "community"
  | "email"
  | "address"
  | "location"
  | "nativePlace"
  | "familyBackground";

const SCALAR_PERSONAL_ROUTES: Array<{
  field: ScalarPersonalField;
  regex: RegExp;
  basis: string;
  transform?: (val: string) => string;
}> = [
  {
    field: "birthTime",
    regex: /^(?:birth\s*time|time\s*of\s*birth|tob)$/,
    basis: "Explicit birth time label match",
    transform: (val) => normalizeTime(val) || val,
  },
  {
    field: "birthPlace",
    regex: /^(?:birth\s*place|birthplace|place\s*of\s*birth|pob|born\s*(?:at|in))$/,
    basis: "Explicit birthplace label match",
  },
  {
    field: "age",
    regex: /^(?:age|years\s*old)$/,
    basis: "Explicit age label match",
    transform: (val) => {
      const m = val.match(/\b(\d{1,3})\b/);
      return m ? m[1] : val;
    },
  },
  {
    field: "gender",
    regex: /^(?:gender|sex)$/,
    basis: "Explicit gender label match",
    transform: titleCasePreserve,
  },
  {
    field: "maritalStatus",
    regex: /^(?:marital\s*status)$/,
    basis: "Explicit marital status label match",
    transform: titleCasePreserve,
  },
  {
    field: "height",
    regex: /^(?:height|ht)$/,
    basis: "Explicit height label match",
  },
  {
    field: "complexion",
    regex: /^(?:complexion|skin\s*(?:tone|color|colour))$/,
    basis: "Explicit complexion label match",
  },
  {
    field: "salary",
    regex: /^(?:salary|annual\s*(?:salary|income)|income|package|ctc|remuneration|earnings|pay)$/,
    basis: "Explicit salary/income label match",
  },
  {
    field: "nationality",
    regex: /^(?:nationality|citizenship)$/,
    basis: "Explicit nationality label match",
  },
  {
    field: "community",
    regex: /^(?:caste|community|sub-?caste|sub\s*caste|sect)$/,
    basis: "Explicit caste/community label match",
  },
  {
    field: "email",
    regex: /^(?:e-?mail(?:\s*(?:id|address))?)$/,
    basis: "Explicit email label match",
    transform: (val) => {
      const emailMatch = val.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      return emailMatch ? normalizeEmail(emailMatch[0]) || emailMatch[0] : val;
    },
  },
  {
    field: "address",
    regex: /^(?:address|residential\s*address|permanent\s*address|present\s*address|current\s*address|home\s*address|full\s*address|communication\s*address|correspondence\s*address)$/,
    basis: "Explicit address label match",
  },
  {
    field: "location",
    regex: /^(?:current\s*location|location|residence|current\s*city|city|residing\s*(?:at|in)|living\s*in)$/,
    basis: "Explicit location label match",
  },
  {
    field: "nativePlace",
    regex: /^(?:native\s*place|native|hometown|origin|ancestral\s*place)$/,
    basis: "Explicit native place label match",
  },
  {
    field: "familyBackground",
    regex: /^(?:family\s*background|family\s*details|about\s*family|family)$/,
    basis: "Explicit narrative family background label match",
  },
];

function isBirthDateOrCombinedLabel(normLabel: string): boolean {
  return (
    /^(?:date\s*of\s*birth|dob|birth\s*date|born\s*on)$/.test(normLabel) ||
    /^(?:(?:birth\s*date|date\s*of\s*birth|dob)\s*(?:&|and|,|\/)?\s*(?:birth\s*time|time(?:\s*of\s*birth)?|tob)|(?:birth\s*time|time\s*of\s*birth|tob)\s*(?:&|and|,|\/)?\s*(?:birth\s*date|date\s*of\s*birth|dob)|date\s*(?:&|and|,|\/)\s*time\s*of\s*birth|time\s*(?:&|and|,|\/)\s*date\s*of\s*birth)$/.test(
      normLabel
    )
  );
}

function isFamilyMemberOrAttributeLabel(normLabel: string): { isFamily: boolean; relation?: string } {
  const relationPatterns: Array<{ relation: string; regex: RegExp }> = [
    { relation: "Father", regex: /^father(?:'s)?(?:\s+(?:name|occupation|profession|job|details|status))?$/ },
    { relation: "Mother", regex: /^mother(?:'s)?(?:\s+(?:name|occupation|profession|job|details|status))?$/ },
    { relation: "Brother", regex: /^brothers?(?:'s)?(?:\s+(?:name|occupation|profession|job|details|count|married))?$/ },
    { relation: "Sister", regex: /^sisters?(?:'s)?(?:\s+(?:name|occupation|profession|job|details|count|married))?$/ },
    { relation: "Siblings", regex: /^siblings?(?:\s+(?:details|names?|occupation))?$/ },
    { relation: "Grandfather", regex: /^(?:paternal|maternal)?\s*grandfather(?:'s)?(?:\s+(?:name|occupation))?$/ },
    { relation: "Grandmother", regex: /^(?:paternal|maternal)?\s*grandmother(?:'s)?(?:\s+(?:name|occupation))?$/ },
    { relation: "Uncle", regex: /^(?:paternal|maternal)?\s*uncle(?:'s)?(?:\s+(?:name|occupation))?$/ },
    { relation: "Aunt", regex: /^(?:paternal|maternal)?\s*aunt(?:'s)?(?:\s+(?:name|occupation))?$/ },
    { relation: "Family", regex: /^family\s+(?:type|values|status|income|origin|location|native)$/ },
    { relation: "Parents", regex: /^parents(?:'s)?(?:\s+(?:occupation|location|contact))?$/ },
  ];

  for (const spec of relationPatterns) {
    if (spec.regex.test(normLabel)) {
      return { isFamily: true, relation: spec.relation };
    }
  }
  return { isFamily: false };
}

function formatCustomLabel(item: ParsedLabelValueItem): string {
  const norm = item.normalizedLabel;
  if (norm === "rashi" || norm === "rasi") return "Rashi";
  if (norm === "zodiac" || norm === "zodiac sign") return "Zodiac";
  if (norm === "star") return "Star";
  if (norm === "nakshatra") return "Nakshatra";
  if (norm === "gothram") return "Gothram";
  if (norm === "gotra") return "Gotra";
  if (norm === "diet") return "Diet";
  if (norm === "blood group") return "Blood Group";
  if (norm === "hobbies") return "Hobbies";
  if (norm === "interests" || norm === "interest") return "Interests";
  return item.label.trim();
}

/**
 * Deterministic section-aware biodata parser translating extracted document text
 * into VastAlly's StructuredBiodata schema while preserving all recognizable information
 * and full source provenance.
 */
export function parseBiodata(rawText: string): StructuredBiodata {
  const text = normalizeText(rawText);
  const structure = parseSectionBlocks(text);
  const provenance: Record<string, BiodataFieldProvenance> = {};

  // 1. Candidate Name Detection (with document-title exclusion & section awareness)
  const nameResult = parseCandidateNamesFromStructure(text, structure);
  const fullName = nameResult.primaryName || "";
  const hasMultipleCandidates = nameResult.candidateNames.length > 1;

  if (fullName) {
    provenance["fullName"] = hasMultipleCandidates
      ? makeProvenance(
          "fullName",
          "uncertain",
          "low",
          "Multiple plausible candidate names detected; user confirmation required",
          {
            sourceText: nameResult.candidateNames.join(" | "),
            section: "Header",
            pageNumber: 1,
            isAmbiguous: true,
          }
        )
      : makeProvenance(
          "fullName",
          "extracted",
          nameResult.sourceMethod === "explicit_label" ? "high" : "medium",
          nameResult.sourceMethod === "explicit_label"
            ? "Explicit candidate name label match"
            : "Header line before first section heading (document titles excluded)",
          {
            sourceText: fullName,
            section: "Header",
            pageNumber: 1,
          }
        );
  } else {
    provenance["fullName"] = makeProvenance(
      "fullName",
      "missing",
      "low",
      "No valid candidate name identified from labels or header lines"
    );
  }

  const personalInfo: PersonalInfo = {
    fullName,
    customFields: [],
  };
  const familyDetails: FamilyDetailEntry[] = [];
  const unclassifiedFields: UnclassifiedBiodataItem[] = [];

  // 2. Education & Employment Extraction (marks consumed items on structure)
  const education = parseEducationFromStructure(text, structure);
  for (const edu of education) {
    provenance[`education.${edu.id}`] = makeProvenance(
      `education.${edu.id}`,
      "extracted",
      edu.institution || edu.graduationYear ? "high" : "medium",
      "Parsed qualification/specialization from education label or Education section",
      {
        sourceText: [edu.qualification, edu.specialization, edu.institution, edu.graduationYear]
          .filter(Boolean)
          .join(" "),
      }
    );
  }

  const employment = parseEmploymentFromStructure(text, structure);
  for (const emp of employment) {
    provenance[`employment.${emp.id}`] = makeProvenance(
      `employment.${emp.id}`,
      "extracted",
      emp.employer ? "high" : "medium",
      "Parsed designation/employer/location from employment label or Employment section",
      {
        sourceText: [emp.designation, emp.employer, emp.location, emp.duration]
          .filter(Boolean)
          .join(", "),
      }
    );
  }

  const addPhoneValues = (rawPhoneValue: string, item: ParsedLabelValueItem) => {
    const extracted = extractAndNormalizePhones(rawPhoneValue);
    if (extracted.length === 0) return false;

    const existing = new Set(personalInfo.phones || []);
    const combined = [...(personalInfo.phones || [])];
    for (const p of extracted) {
      if (!existing.has(p)) {
        existing.add(p);
        combined.push(p);
      }
    }
    personalInfo.phones = combined;
    personalInfo.phone = combined.join(", ");
    provenance["phone"] = makeProvenance(
      "phone",
      "extracted",
      "high",
      "Explicit contact label match with multi-number normalization",
      {
        sourceText: rawPhoneValue,
        sourceLabel: item.label,
        section: item.sectionTitle,
        pageNumber: item.pageNumber,
      }
    );
    return true;
  };

  // 3. Process all remaining Label-Value pairs across every section
  for (const item of structure.items) {
    if (item.kind !== "label_value" || item.consumed) continue;

    const norm = item.normalizedLabel;
    const val = item.value.trim();

    if (!val) {
      item.consumed = true;
      continue;
    }

    // Birth Date & Time (combined) or Date of Birth
    if (isBirthDateOrCombinedLabel(norm)) {
      const { date, birthTime } = extractDateAndTime(val);
      personalInfo.dateOfBirth = date.normalized || date.raw;
      personalInfo.dobIsAmbiguous = date.isAmbiguous;
      if (date.computedAge !== undefined && !personalInfo.age) {
        personalInfo.age = String(date.computedAge);
      }

      provenance["dateOfBirth"] = makeProvenance(
        "dateOfBirth",
        date.isAmbiguous ? "uncertain" : "extracted",
        date.isAmbiguous ? "low" : date.normalized ? "high" : "medium",
        date.isAmbiguous
          ? "Numeric date format DD/MM vs MM/DD is ambiguous; preserved original text for user confirmation"
          : date.normalized
            ? "Explicit birth date label with unambiguous ISO-8601 normalization"
            : "Explicit birth date label; preserved original non-standard date format",
        {
          sourceText: val,
          sourceLabel: item.label,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
          isAmbiguous: date.isAmbiguous,
        }
      );

      if (birthTime && !personalInfo.birthTime) {
        personalInfo.birthTime = birthTime;
        provenance["birthTime"] = makeProvenance(
          "birthTime",
          "extracted",
          "high",
          "Extracted and normalized birth time from combined Birth Date and Time field",
          {
            sourceText: val,
            sourceLabel: item.label,
            section: item.sectionTitle,
            pageNumber: item.pageNumber,
          }
        );
      }

      item.consumed = true;
      continue;
    }

    // Combined Religion/Caste or Religion/Community
    if (
      /^(?:religion\s*[\/&]\s*(?:caste|community|sub-?caste)|religion\s+and\s+(?:caste|community)|(?:caste|community)\s*[\/&]\s*religion)$/.test(
        norm
      )
    ) {
      const parts = val
        .split(/\s*[\/,\-|]\s*/)
        .map((p) => p.trim())
        .filter(Boolean);
      const casteFirst = /^(?:caste|community)/.test(norm);

      if (parts.length >= 2) {
        personalInfo.religion = casteFirst ? parts[parts.length - 1] : parts[0];
        personalInfo.community = casteFirst ? parts.slice(0, -1).join(" / ") : parts.slice(1).join(" / ");
        provenance["community"] = makeProvenance(
          "community",
          "extracted",
          "high",
          "Extracted from combined religion/community label",
          {
            sourceText: val,
            sourceLabel: item.label,
            section: item.sectionTitle,
            pageNumber: item.pageNumber,
          }
        );
      } else {
        personalInfo.religion = val;
      }
      provenance["religion"] = makeProvenance(
        "religion",
        "extracted",
        "high",
        "Extracted from combined religion/community label",
        {
          sourceText: val,
          sourceLabel: item.label,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // Religion (supports "Religion: Hindu/Kapu")
    if (norm === "religion") {
      if (val.includes("/") && !personalInfo.community) {
        const parts = val.split(/\s*\/\s*/).map((p) => p.trim()).filter(Boolean);
        if (parts.length >= 2) {
          personalInfo.religion = parts[0];
          personalInfo.community = parts.slice(1).join(" / ");
          provenance["community"] = makeProvenance(
            "community",
            "extracted",
            "medium",
            "Split slash-delimited caste/community from Religion field",
            {
              sourceText: val,
              sourceLabel: item.label,
              section: item.sectionTitle,
              pageNumber: item.pageNumber,
            }
          );
        } else {
          personalInfo.religion = val;
        }
      } else {
        personalInfo.religion = val;
      }
      provenance["religion"] = makeProvenance(
        "religion",
        "extracted",
        "high",
        "Explicit religion label match",
        {
          sourceText: val,
          sourceLabel: item.label,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // Contact / Phone numbers
    if (
      /^(?:phone(?:\s*(?:no|number))?|mobile(?:\s*(?:no|number))?|contact(?:\s*(?:no|numbers?))?|alt(?:ernate)?\s*(?:phone|mobile|contact(?:\s*no)?)|secondary\s*(?:phone|mobile)|whatsapp(?:\s*(?:no|number))?|tel(?:ephone)?)$/.test(
        norm
      )
    ) {
      if (addPhoneValues(val, item)) {
        item.consumed = true;
        continue;
      }
    }

    // Languages
    if (/^(?:languages?(?:\s*known)?|mother\s*tongue)$/.test(norm)) {
      const langs = val.split(/[,/&]+/).map((l) => l.trim()).filter(Boolean);
      const existingLangs = new Set(personalInfo.languages || []);
      const combined = [...(personalInfo.languages || [])];
      for (const l of langs) {
        if (!existingLangs.has(l)) {
          existingLangs.add(l);
          combined.push(l);
        }
      }
      personalInfo.languages = combined;
      provenance["languages"] = makeProvenance(
        "languages",
        "extracted",
        "high",
        "Explicit languages label match",
        {
          sourceText: val,
          sourceLabel: item.label,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // Table-driven scalar PersonalInfo fields
    const scalarRoute = SCALAR_PERSONAL_ROUTES.find((r) => r.regex.test(norm));
    if (scalarRoute) {
      personalInfo[scalarRoute.field] = scalarRoute.transform ? scalarRoute.transform(val) : val;
      provenance[scalarRoute.field] = makeProvenance(
        scalarRoute.field,
        "extracted",
        "high",
        scalarRoute.basis,
        {
          sourceText: val,
          sourceLabel: item.label,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // Structured Family Details (any field inside Family section OR explicit family relation label)
    const familyCheck = isFamilyMemberOrAttributeLabel(norm);
    if (familyCheck.isFamily || item.section === "family") {
      const entry: FamilyDetailEntry = {
        id: generateUUID(),
        label: item.label.trim(),
        value: val,
        relation: familyCheck.relation,
      };
      familyDetails.push(entry);
      provenance[`family.${entry.id}`] = makeProvenance(
        `family.${entry.id}`,
        "extracted",
        "high",
        item.section === "family"
          ? "Extracted from Family section label-value pair"
          : "Explicit family relation label match",
        {
          sourceText: val,
          sourceLabel: item.label,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // Personal Description / About Me (never match document titles or headings)
    if (
      /^(?:about\s*(?:me|myself|candidate)|personal\s*description|profile\s*summary|candidate\s*summary|summary|bio)$/.test(
        norm
      )
    ) {
      if (!isDocumentTitle(val) && !isDisallowedDocumentTitleOrHeading(val)) {
        personalInfo.personalDescription = personalInfo.personalDescription
          ? `${personalInfo.personalDescription}\n${val}`
          : val;
        provenance["personalDescription"] = makeProvenance(
          "personalDescription",
          "extracted",
          "high",
          "Explicit personal description / about candidate label match",
          {
            sourceText: val,
            sourceLabel: item.label,
            section: item.sectionTitle,
            pageNumber: item.pageNumber,
          }
        );
      }
      item.consumed = true;
      continue;
    }

    // Fallback: Preserve EVERY recognizable label-value pair (horoscope, diet, blood group, hobbies, unknown custom attributes)
    const customLabel = formatCustomLabel(item);
    personalInfo.customFields?.push({
      label: customLabel,
      value: val,
    });
    const isKnownCustom = /^(?:rashi|rasi|zodiac|star|nakshatra|gothram|gotra|diet|blood\s*group|hobbies|interests?)$/i.test(
      norm
    );
    provenance[customLabel] = makeProvenance(
      customLabel,
      "extracted",
      isKnownCustom ? "high" : "medium",
      isKnownCustom
        ? "Explicit horoscope/biodata custom attribute label match"
        : "Generic recognizable label-value pair preserved in customFields",
      {
        sourceText: val,
        sourceLabel: item.label,
        section: item.sectionTitle,
        pageNumber: item.pageNumber,
      }
    );
    item.consumed = true;
  }

  // 4. Process unconsumed unlabelled text lines across sections
  for (const item of structure.items) {
    if (item.kind !== "text_line" || item.consumed) continue;
    const line = item.text.trim();
    if (!line || isDocumentTitle(line) || isDisallowedDocumentTitleOrHeading(line)) {
      item.consumed = true;
      continue;
    }

    if (item.section === "about") {
      personalInfo.personalDescription = personalInfo.personalDescription
        ? `${personalInfo.personalDescription}\n${line}`
        : line;
      provenance["personalDescription"] = makeProvenance(
        "personalDescription",
        "extracted",
        "medium",
        "Narrative text extracted from About section",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    if (item.section === "family") {
      personalInfo.familyBackground = personalInfo.familyBackground
        ? `${personalInfo.familyBackground}\n${line}`
        : line;
      provenance["familyBackground"] = makeProvenance(
        "familyBackground",
        "extracted",
        "medium",
        "Narrative text extracted from Family section",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    if (
      (item.section === "header" || item.section === "personal") &&
      !personalInfo.gender &&
      /^(?:male|female)$/i.test(line)
    ) {
      personalInfo.gender = titleCasePreserve(line);
      provenance["gender"] = makeProvenance(
        "gender",
        "extracted",
        "medium",
        "Standalone gender keyword inside header/personal section",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    if (!personalInfo.email) {
      const standaloneEmail = line.match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
      if (standaloneEmail) {
        personalInfo.email = normalizeEmail(standaloneEmail[1]) || standaloneEmail[1];
        provenance["email"] = makeProvenance(
          "email",
          "extracted",
          "medium",
          "Standalone email pattern match",
          {
            sourceText: line,
            section: item.sectionTitle,
            pageNumber: item.pageNumber,
          }
        );
        if (line.trim() === standaloneEmail[1]) {
          item.consumed = true;
          continue;
        }
      }
    }

    if (!personalInfo.phones?.length) {
      const standalonePhone = line.match(
        /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3}[-.\s]?\d{3,4}/
      );
      if (standalonePhone && standalonePhone[0].replace(/\D/g, "").length >= 10) {
        const normalized = normalizePhone(standalonePhone[0]);
        personalInfo.phones = [normalized];
        personalInfo.phone = normalized;
        provenance["phone"] = makeProvenance(
          "phone",
          "extracted",
          "medium",
          "Standalone phone number pattern match",
          {
            sourceText: line,
            section: item.sectionTitle,
            pageNumber: item.pageNumber,
          }
        );
        if (line.trim() === standalonePhone[0].trim()) {
          item.consumed = true;
          continue;
        }
      }
    }

    unclassifiedFields.push({
      id: generateUUID(),
      text: line,
      section: item.sectionTitle,
      pageNumber: item.pageNumber,
      reason: "Unlabelled text line could not be unambiguously mapped to a standard biodata field",
    });
    item.consumed = true;
  }

  return {
    fullName,
    candidateNames: nameResult.candidateNames,
    personalInfo,
    education,
    employment,
    familyDetails,
    unclassifiedFields,
    provenance,
    rawExtractedText: rawText,
  };
}
