import {
  AdditionalDetailEntry,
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
  isDocumentTitle,
  parseSectionBlocks,
} from "./sectionParser";
import {
  extractDateAndTime,
  formatDateAndTimeDisplay,
  normalizeTime,
  to24HourTime,
} from "../normalization/dateNormalizer";
import {
  extractAndNormalizePhones,
  normalizeEmail,
  normalizePhone,
} from "../normalization/phoneNormalizer";
import { normalizeText } from "../normalization/textNormalizer";
import { isDisallowedDocumentTitleOrHeading } from "../validation/nameValidator";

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

function isCombinedDateTimeLabel(normLabel: string): boolean {
  return /^(?:(?:birth\s*date|date\s*of\s*birth|dob)\s*(?:&|and|,|\/)\s*(?:birth\s*time|time(?:\s*of\s*birth)?|tob)|(?:birth\s*time|time(?:\s*of\s*birth)?|tob)\s*(?:&|and|,|\/)\s*(?:birth\s*date|date\s*of\s*birth|dob)|date\s*(?:&|and|,|\/)\s*time\s*of\s*birth|time\s*(?:&|and|,|\/)\s*date\s*of\s*birth)$/.test(
    normLabel
  );
}

function isDateOnlyLabel(normLabel: string): boolean {
  return /^(?:date\s*of\s*birth|dob|birth\s*date|born\s*on)$/.test(normLabel);
}

function isTimeOnlyLabel(normLabel: string): boolean {
  return /^(?:birth\s*time|time\s*of\s*birth|tob)$/.test(normLabel);
}

function isPhoneLabel(normLabel: string): boolean {
  return /^(?:phone(?:\s*(?:no|number))?|mobile(?:\s*(?:no|number))?|contact(?:\s*(?:no|numbers?))?|alt(?:ernate)?\s*(?:phone|mobile|contact(?:\s*no)?)|secondary\s*(?:phone|mobile)|whatsapp(?:\s*(?:no|number))?|tel(?:ephone)?)$/.test(
    normLabel
  );
}

function isEmailLabel(normLabel: string): boolean {
  return /^(?:e-?mail(?:\s*(?:id|address))?)$/.test(normLabel);
}

function isAboutLabel(normLabel: string): boolean {
  return /^(?:about\s*(?:me|myself|candidate)|personal\s*description|profile\s*summary|candidate\s*summary|summary|bio)$/.test(
    normLabel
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
    { relation: "Family", regex: /^family\s+(?:background|details|type|values|status|income|origin|location|native)$/ },
    { relation: "Parents", regex: /^parents(?:'s)?(?:\s+(?:occupation|location|contact))?$/ },
  ];

  for (const spec of relationPatterns) {
    if (spec.regex.test(normLabel)) {
      return { isFamily: true, relation: spec.relation };
    }
  }
  return { isFamily: false };
}

/**
 * Deterministic section-aware biodata parser translating extracted document text
 * into VastAlly's StructuredBiodata schema while preserving original source labels,
 * relative source ordering, and full extraction provenance without duplicating data.
 */
export function parseBiodata(rawText: string): StructuredBiodata {
  const text = normalizeText(rawText);
  const structure = parseSectionBlocks(text);
  const provenance: Record<string, BiodataFieldProvenance> = {};

  // 1. Candidate Name Detection (preserving source label if explicitly labeled)
  const nameResult = parseCandidateNamesFromStructure(text, structure);
  const fullName = nameResult.primaryName || "";
  const candidateNameLabel = nameResult.primaryLabel;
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
            sourceLabel: candidateNameLabel,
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
            sourceLabel: candidateNameLabel,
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

  // Keep personalInfo minimal without duplicating fields stored in additionalDetails
  const personalInfo: PersonalInfo = {
    fullName,
  };
  const familyDetails: FamilyDetailEntry[] = [];
  const additionalDetails: AdditionalDetailEntry[] = [];
  const unclassifiedFields: UnclassifiedBiodataItem[] = [];

  // 2. Education & Employment Extraction (preserving sourceOrder)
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

  // 3. Process all remaining Label-Value pairs in original source order
  for (const item of structure.items) {
    if (item.kind !== "label_value" || item.consumed) continue;

    const norm = item.normalizedLabel;
    const rawLabel = item.label.trim();
    const val = item.value.trim();

    if (!val) {
      item.consumed = true;
      continue;
    }

    // 3a. Family Details (any field inside Family section or matching family relation label)
    const familyCheck = isFamilyMemberOrAttributeLabel(norm);
    if (familyCheck.isFamily || item.section === "family") {
      const entry: FamilyDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: val,
        relation: familyCheck.relation,
        sourceOrder: item.sourceOrder,
      };
      familyDetails.push(entry);
      provenance[`family.${entry.id}`] = makeProvenance(
        `family.${entry.id}`,
        "extracted",
        "high",
        item.section === "family"
          ? "Extracted from Family section preserving original label and order"
          : "Explicit family relation label match",
        {
          sourceText: val,
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3b. Combined Date and Time / Date-only fields (preserving exact original label)
    if (isCombinedDateTimeLabel(norm) || isDateOnlyLabel(norm)) {
      const { date, time24 } = extractDateAndTime(val);
      const isDateTime = isCombinedDateTimeLabel(norm) || Boolean(time24);
      const fieldKind =
        date.normalized || date.isAmbiguous || time24
          ? isDateTime
            ? "date_time"
            : "date"
          : "text";

      let serializedValue = val;
      if (fieldKind === "date_time") {
        serializedValue = formatDateAndTimeDisplay(
          date.isAmbiguous ? undefined : date.normalized,
          time24,
          date.isAmbiguous ? date.raw : date.normalized ? undefined : date.raw
        );
      } else if (fieldKind === "date") {
        serializedValue = date.isAmbiguous ? date.raw : date.normalized || date.raw;
      }

      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: serializedValue,
        sourceOrder: item.sourceOrder,
        fieldKind,
        dateValue: date.isAmbiguous ? undefined : date.normalized,
        timeValue: time24,
        isAmbiguous: date.isAmbiguous,
        originalValue: val,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
        date.isAmbiguous ? "uncertain" : "extracted",
        date.isAmbiguous ? "low" : date.normalized ? "high" : "medium",
        date.isAmbiguous
          ? "Numeric date format DD/MM vs MM/DD is ambiguous; preserved original text for user confirmation"
          : date.normalized
            ? "Explicit date label normalized unambiguously while preserving original source label"
            : "Explicit date label; preserved original non-standard date text",
        {
          sourceText: val,
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
          isAmbiguous: date.isAmbiguous,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3c. Time-only fields (e.g. Birth Time / Time of Birth)
    if (isTimeOnlyLabel(norm)) {
      const time24 = to24HourTime(val);
      const serialized = normalizeTime(val) || val;
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: serialized,
        sourceOrder: item.sourceOrder,
        fieldKind: time24 ? "time" : "text",
        timeValue: time24,
        originalValue: val,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
        "extracted",
        "high",
        "Explicit time label match",
        {
          sourceText: val,
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3d. About / Personal Description label (never populate from document titles/headings)
    if (isAboutLabel(norm)) {
      if (!isDocumentTitle(val) && !isDisallowedDocumentTitleOrHeading(val)) {
        const entry: AdditionalDetailEntry = {
          id: generateUUID(),
          label: rawLabel,
          value: val,
          sourceOrder: item.sourceOrder,
          fieldKind: "text",
          originalValue: val,
        };
        additionalDetails.push(entry);
        provenance[`additional.${entry.id}`] = makeProvenance(
          `additional.${entry.id}`,
          "extracted",
          "high",
          "Explicit descriptive label preserved in additionalDetails",
          {
            sourceText: val,
            sourceLabel: rawLabel,
            section: item.sectionTitle,
            pageNumber: item.pageNumber,
          }
        );
      }
      item.consumed = true;
      continue;
    }

    // 3e. Phone / Contact labels (preserve all numbers and original label)
    if (isPhoneLabel(norm)) {
      const extracted = extractAndNormalizePhones(val);
      const serialized = extracted.length > 0 ? extracted.join(", ") : val;
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: serialized,
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: val,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
        "extracted",
        "high",
        "Explicit contact label match preserving original label and all phone numbers",
        {
          sourceText: val,
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3f. Email labels (preserve original label)
    if (isEmailLabel(norm)) {
      const emailMatch = val.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const serialized = emailMatch ? normalizeEmail(emailMatch[0]) || emailMatch[0] : val;
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: serialized,
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: val,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
        "extracted",
        "high",
        "Explicit email label match preserving original label",
        {
          sourceText: val,
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3g. All other label-value pairs (Birthplace, Height, Complexion, Salary, Rashi, Star,
    //     Gothram, Religion/Caste, Address, Gender, Marital Status, Languages, unknown custom labels)
    const entry: AdditionalDetailEntry = {
      id: generateUUID(),
      label: rawLabel,
      value: val,
      sourceOrder: item.sourceOrder,
      fieldKind: "text",
      originalValue: val,
    };
    additionalDetails.push(entry);
    provenance[`additional.${entry.id}`] = makeProvenance(
      `additional.${entry.id}`,
      "extracted",
      "high",
      "Preserved original label-value pair in source order",
      {
        sourceText: item.rawLines.join(" "),
        sourceLabel: rawLabel,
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
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: item.sectionTitle || "About Candidate",
        value: line,
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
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
      const entry: FamilyDetailEntry = {
        id: generateUUID(),
        label: "Family Note",
        value: line,
        relation: "Family",
        sourceOrder: item.sourceOrder,
      };
      familyDetails.push(entry);
      provenance[`family.${entry.id}`] = makeProvenance(
        `family.${entry.id}`,
        "extracted",
        "medium",
        "Unlabelled narrative line inside Family section",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    if ((item.section === "header" || item.section === "personal") && /^(?:male|female)$/i.test(line)) {
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: "Gender",
        value: line.replace(/\b\w/g, (c) => c.toUpperCase()),
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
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

    // Standalone email fallback
    const standaloneEmail = line.match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
    if (standaloneEmail && line.trim() === standaloneEmail[1]) {
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: "Email",
        value: normalizeEmail(standaloneEmail[1]) || standaloneEmail[1],
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
        "extracted",
        "medium",
        "Standalone email pattern match",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // Standalone phone fallback
    const standalonePhone = line.match(
      /^(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3}[-.\s]?\d{3,4}$/
    );
    if (standalonePhone && standalonePhone[0].replace(/\D/g, "").length >= 10) {
      const entry: AdditionalDetailEntry = {
        id: generateUUID(),
        label: "Contact No",
        value: normalizePhone(standalonePhone[0]),
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      additionalDetails.push(entry);
      provenance[`additional.${entry.id}`] = makeProvenance(
        `additional.${entry.id}`,
        "extracted",
        "medium",
        "Standalone phone number pattern match",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    unclassifiedFields.push({
      id: generateUUID(),
      text: line,
      section: item.sectionTitle,
      pageNumber: item.pageNumber,
      sourceOrder: item.sourceOrder,
      reason: "Unlabelled text line could not be unambiguously mapped to a biodata field",
    });
    item.consumed = true;
  }

  // Normalize sourceOrder to contiguous 1..N across extracted body items (preserving relative order)
  const orderedRefs: Array<{ sourceOrder?: number }> = [
    ...education,
    ...employment,
    ...familyDetails,
    ...additionalDetails,
    ...unclassifiedFields,
  ];
  orderedRefs
    .map((ref, idx) => ({ ref, idx, order: ref.sourceOrder ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.idx - b.idx))
    .forEach((entry, seqIdx) => {
      entry.ref.sourceOrder = seqIdx + 1;
    });

  return {
    fullName,
    candidateNameLabel,
    candidateNames: nameResult.candidateNames,
    personalInfo,
    education,
    employment,
    familyDetails,
    additionalDetails,
    unclassifiedFields,
    provenance,
    rawExtractedText: rawText,
  };
}
