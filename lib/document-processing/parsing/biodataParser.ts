import {
  BiodataDetailEntry,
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
import { isDocumentTitle, parseSectionBlocks } from "./sectionParser";
import { isFamilyDetailLabel } from "../mapping/biodataOrdering";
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

function isPhoneOrContactLabel(normLabel: string): boolean {
  return /^(?:phone(?:\s*(?:no|number))?|mobile(?:\s*(?:no|number))?|contact(?:\s*(?:no|numbers?))?|office\s*contact|work\s*(?:phone|contact)|home\s*(?:phone|contact)|alt(?:ernate)?\s*(?:phone|mobile|contact(?:\s*no)?)|secondary\s*(?:phone|mobile|contact)|whatsapp(?:\s*(?:no|number))?|tel(?:ephone)?)$/.test(
    normLabel
  );
}

function isEmailLabel(normLabel: string): boolean {
  return /^(?:e-?mail(?:\s*(?:id|address))?)$/.test(normLabel);
}

function isAddressLabel(normLabel: string): boolean {
  return /^(?:address|residential\s*address|permanent\s*address|present\s*address|current\s*address|home\s*address|full\s*address|communication\s*address|correspondence\s*address)$/.test(
    normLabel
  );
}

function isAboutLabel(normLabel: string): boolean {
  return /^(?:about\s*(?:me|myself|candidate)|personal\s*description|profile\s*summary|candidate\s*summary|summary|bio)$/.test(
    normLabel
  );
}

/**
 * Deterministic section-aware biodata parser translating extracted document text
 * into VastAlly's 4-section StructuredBiodata model:
 * 1. Candidate Details (candidateName + dynamic candidateDetails)
 * 2. Employment Details (repeatable structured records)
 * 3. Education Details (repeatable structured records)
 * 4. Contact Details (flexible label-value entries)
 * Preserves original source labels, original sourceOrder, and initial sortOrder without duplication.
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

  const personalInfo: PersonalInfo = { fullName };
  const candidateDetails: BiodataDetailEntry[] = [];
  const familyDetails: FamilyDetailEntry[] = [];
  const contactDetails: BiodataDetailEntry[] = [];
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

  // 3. Route all remaining Label-Value pairs into Candidate Details or Contact Details
  for (const item of structure.items) {
    if (item.kind !== "label_value" || item.consumed) continue;

    const norm = item.normalizedLabel;
    const rawLabel = item.label.trim();
    const val = item.value.trim();

    if (!val) {
      item.consumed = true;
      continue;
    }

    // 3a. Contact Details: Phone / WhatsApp / Office Contact
    if (isPhoneOrContactLabel(norm)) {
      const extracted = extractAndNormalizePhones(val);
      const valuesToEmit = extracted.length > 1 ? extracted : [val];

      for (const phoneVal of valuesToEmit) {
        const entry: BiodataDetailEntry = {
          id: generateUUID(),
          label: rawLabel,
          value: phoneVal,
          sourceOrder: item.sourceOrder,
          fieldKind: "text",
          originalValue: val,
        };
        contactDetails.push(entry);
        provenance[`contact.${entry.id}`] = makeProvenance(
          `contact.${entry.id}`,
          "extracted",
          "high",
          "Explicit contact label match preserving original label and phone numbers",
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

    // 3b. Contact Details: Email
    if (isEmailLabel(norm)) {
      const emailMatch = val.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
      const serialized = emailMatch ? normalizeEmail(emailMatch[0]) || emailMatch[0] : val;
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: serialized,
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: val,
      };
      contactDetails.push(entry);
      provenance[`contact.${entry.id}`] = makeProvenance(
        `contact.${entry.id}`,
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

    // 3c. Contact Details: Address or any label inside Contact section
    if (isAddressLabel(norm) || item.section === "contact") {
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: val,
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: val,
      };
      contactDetails.push(entry);
      provenance[`contact.${entry.id}`] = makeProvenance(
        `contact.${entry.id}`,
        "extracted",
        "high",
        "Extracted from Contact section or address label preserving original label",
        {
          sourceText: item.rawLines.join(" "),
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3d. Candidate Details: Combined Date and Time / Date-only fields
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

      const entry: BiodataDetailEntry = {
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
      candidateDetails.push(entry);
      provenance[`candidate.${entry.id}`] = makeProvenance(
        `candidate.${entry.id}`,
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

    // 3e. Candidate Details: Time-only fields
    if (isTimeOnlyLabel(norm)) {
      const time24 = to24HourTime(val);
      const serialized = normalizeTime(val) || val;
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: serialized,
        sourceOrder: item.sourceOrder,
        fieldKind: time24 ? "time" : "text",
        timeValue: time24,
        originalValue: val,
      };
      candidateDetails.push(entry);
      provenance[`candidate.${entry.id}`] = makeProvenance(
        `candidate.${entry.id}`,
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

    // 3f. Candidate Details: About / Personal Description (never document titles/headings)
    if (isAboutLabel(norm)) {
      if (!isDocumentTitle(val) && !isDisallowedDocumentTitleOrHeading(val)) {
        const entry: BiodataDetailEntry = {
          id: generateUUID(),
          label: rawLabel,
          value: val,
          sourceOrder: item.sourceOrder,
          fieldKind: "text",
          originalValue: val,
        };
        candidateDetails.push(entry);
        provenance[`candidate.${entry.id}`] = makeProvenance(
          `candidate.${entry.id}`,
          "extracted",
          "high",
          "Explicit descriptive label preserved in Candidate Details",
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

    // 3g. Family Details: Family section items or explicit family labels
    if (item.section === "family" || isFamilyDetailLabel(rawLabel)) {
      const entry: FamilyDetailEntry = {
        id: generateUUID(),
        label: rawLabel,
        value: val,
        sourceOrder: item.sourceOrder,
      };
      familyDetails.push(entry);
      provenance[`family.${entry.id}`] = makeProvenance(
        `family.${entry.id}`,
        "extracted",
        "high",
        "Preserved original family label-value pair in Family Details",
        {
          sourceText: item.rawLines.join(" "),
          sourceLabel: rawLabel,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    // 3h. All other personal, physical, salary, horoscope, religion/caste, or custom pairs
    const entry: BiodataDetailEntry = {
      id: generateUUID(),
      label: rawLabel,
      value: val,
      sourceOrder: item.sourceOrder,
      fieldKind: "text",
      originalValue: val,
    };
    candidateDetails.push(entry);
    provenance[`candidate.${entry.id}`] = makeProvenance(
      `candidate.${entry.id}`,
      "extracted",
      "high",
      "Preserved original label-value pair in Candidate Details",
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

    if (item.section === "family") {
      const entry: FamilyDetailEntry = {
        id: generateUUID(),
        label: "Family Note",
        value: line,
        sourceOrder: item.sourceOrder,
      };
      familyDetails.push(entry);
      provenance[`family.${entry.id}`] = makeProvenance(
        `family.${entry.id}`,
        "extracted",
        "medium",
        "Narrative text extracted from family section",
        {
          sourceText: line,
          section: item.sectionTitle,
          pageNumber: item.pageNumber,
        }
      );
      item.consumed = true;
      continue;
    }

    if (item.section === "about") {
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: item.sectionTitle || "About Candidate",
        value: line,
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      candidateDetails.push(entry);
      provenance[`candidate.${entry.id}`] = makeProvenance(
        `candidate.${entry.id}`,
        "extracted",
        "medium",
        "Narrative text extracted from about section",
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
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: "Gender",
        value: line.replace(/\b\w/g, (c) => c.toUpperCase()),
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      candidateDetails.push(entry);
      provenance[`candidate.${entry.id}`] = makeProvenance(
        `candidate.${entry.id}`,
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

    // Standalone email fallback -> Contact Details
    const standaloneEmail = line.match(/\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/);
    if (standaloneEmail && line.trim() === standaloneEmail[1]) {
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: "Email",
        value: normalizeEmail(standaloneEmail[1]) || standaloneEmail[1],
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      contactDetails.push(entry);
      provenance[`contact.${entry.id}`] = makeProvenance(
        `contact.${entry.id}`,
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

    // Standalone phone fallback -> Contact Details
    const standalonePhone = line.match(
      /^(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3}[-.\s]?\d{3,4}$/
    );
    if (standalonePhone && standalonePhone[0].replace(/\D/g, "").length >= 10) {
      const entry: BiodataDetailEntry = {
        id: generateUUID(),
        label: "Contact No",
        value: normalizePhone(standalonePhone[0]),
        sourceOrder: item.sourceOrder,
        fieldKind: "text",
        originalValue: line,
      };
      contactDetails.push(entry);
      provenance[`contact.${entry.id}`] = makeProvenance(
        `contact.${entry.id}`,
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

  // Normalize global sourceOrder (1..N provenance) while assigning initial per-section sortOrder (1..K)
  const allBodyRefs: Array<{ sourceOrder?: number }> = [
    ...candidateDetails,
    ...employment,
    ...education,
    ...familyDetails,
    ...contactDetails,
    ...unclassifiedFields,
  ];
  allBodyRefs
    .map((ref, idx) => ({ ref, idx, order: ref.sourceOrder ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.idx - b.idx))
    .forEach((entry, seqIdx) => {
      entry.ref.sourceOrder = seqIdx + 1;
    });

  const assignInitialSortOrder = <T extends { sortOrder?: number }>(list: T[]) => {
    list.forEach((entry, idx) => {
      entry.sortOrder = idx + 1;
    });
  };

  assignInitialSortOrder(candidateDetails);
  assignInitialSortOrder(employment);
  assignInitialSortOrder(education);
  assignInitialSortOrder(familyDetails);
  assignInitialSortOrder(contactDetails);

  return {
    fullName,
    candidateNameLabel,
    candidateNames: nameResult.candidateNames,
    personalInfo,
    candidateDetails,
    employment,
    education,
    familyDetails,
    contactDetails,
    unclassifiedFields,
    provenance,
    rawExtractedText: rawText,
  };
}
