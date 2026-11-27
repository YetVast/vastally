import { EducationEntry } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";
import { ParsedDocumentStructure, parseSectionBlocks } from "./sectionParser";

const DEGREE_PATTERNS: RegExp[] = [
  /\b(?:b\.?\s*tech|bachelor\s*of\s*technology)\b/i,
  /\b(?:m\.?\s*tech|master\s*of\s*technology)\b/i,
  /\b(?:b\.?\s*e\.?|bachelor\s*of\s*engineering)\b/i,
  /\b(?:m\.?\s*e\.?|master\s*of\s*engineering)\b/i,
  /\b(?:b\.?\s*sc\.?|bachelor\s*of\s*science)\b/i,
  /\b(?:m\.?\s*sc\.?|master\s*of\s*science)\b/i,
  /\b(?:b\.?\s*c\.?\s*a\.?|bachelor\s*of\s*computer\s*applications?)\b/i,
  /\b(?:m\.?\s*c\.?\s*a\.?|master\s*of\s*computer\s*applications?)\b/i,
  /\b(?:b\.?\s*com\.?|bachelor\s*of\s*commerce)\b/i,
  /\b(?:m\.?\s*com\.?|master\s*of\s*commerce)\b/i,
  /\b(?:m\.?\s*b\.?\s*a\.?|master\s*of\s*business\s*administration)\b/i,
  /\b(?:b\.?\s*b\.?\s*a\.?|bachelor\s*of\s*business\s*administration)\b/i,
  /\b(?:b\.?\s*arch\.?|bachelor\s*of\s*architecture)\b/i,
  /\b(?:m\.?\s*arch\.?|master\s*of\s*architecture)\b/i,
  /\b(?:b\.?\s*pharm\.?|bachelor\s*of\s*pharmacy)\b/i,
  /\b(?:m\.?\s*pharm\.?|master\s*of\s*pharmacy)\b/i,
  /\b(?:b\.?\s*ed\.?|bachelor\s*of\s*education)\b/i,
  /\b(?:m\.?\s*ed\.?|master\s*of\s*education)\b/i,
  /\b(?:m\.?\s*b\.?\s*b\.?\s*s\.?|b\.?\s*d\.?\s*s\.?|m\.?\s*d\.?\s*s\.?|doctor\s*of\s*medicine)\b/i,
  /\b(?:ph\.?\s*d\.?|doctorate)\b/i,
  /\b(?:l\.?\s*l\.?\s*b\.?|l\.?\s*l\.?\s*m\.?|pgdm|post\s*graduate\s*diploma)\b/i,
  /\b(?:bachelor\s+of\s+[a-zA-Z\s]+|master\s+of\s+[a-zA-Z\s]+)\b/i,
  /\b(?:B\.?A\.?|M\.?A\.?|B\.?S\.?|M\.?S\.?|C\.?A\.?|M\.?D\.?)\b/,
  /\b(?:diploma(?:\s+in\s+[\w\s&]+)?)\b/i,
  /\b(?:high\s*school|higher\s*secondary|senior\s*secondary|secondary\s*school|10th|12th|hsc|ssc|intermediate)\b/i,
];

const SPECIALIZATION_KEYWORDS = [
  "computer science and engineering",
  "computer science",
  "information technology",
  "electronics and communication",
  "mechanical engineering",
  "electrical engineering",
  "electronics",
  "civil engineering",
  "biotechnology",
  "data science",
  "artificial intelligence",
  "machine learning",
  "finance",
  "marketing",
  "human resources",
  "commerce",
  "economics",
  "physics",
  "mathematics",
  "chemistry",
];

const INSTITUTION_KEYWORD =
  "(?:University|College|Institute(?:\\s+of\\s+[A-Za-z\\s&]+)?|School|Academy|IIT|NIT|BITS|IIM|IIIT|ISB|XLRI)";

const INSTITUTION_FROM_AT_REGEX = new RegExp(
  `\\b(?:from|at)\\s+((?:[A-Z0-9][A-Za-z0-9\\s&.'\\-]*?\\s+)?${INSTITUTION_KEYWORD}(?:\\s+[A-Za-z0-9.'\\-]+)*)(?=\\s*(?:,|;|\\(|\\b(?:19|20)\\d{2}\\b|$))`,
  "i"
);

const INSTITUTION_GENERAL_REGEX = new RegExp(
  `(?:^|,)\\s*((?:[A-Z0-9][A-Za-z0-9\\s&.'\\-]*?\\s+)?${INSTITUTION_KEYWORD}(?:\\s+[A-Za-z0-9.'\\-]+)*)(?=\\s*(?:,|;|\\(|\\b(?:19|20)\\d{2}\\b|$))`,
  "i"
);

function extractInstitution(segment: string): string | undefined {
  const fromAtMatch = segment.match(INSTITUTION_FROM_AT_REGEX);
  if (fromAtMatch && fromAtMatch[1]) {
    return fromAtMatch[1].replace(/^[,\s]+|[,\s]+$/g, "").trim();
  }
  const generalMatch = segment.match(INSTITUTION_GENERAL_REGEX);
  if (generalMatch && generalMatch[1]) {
    return generalMatch[1].replace(/^[,\s]+|[,\s]+$/g, "").trim();
  }
  return undefined;
}

const YEAR_REGEX = /\b(19[6-9]\d|20[0-3]\d)\b/;

const EDUCATION_LABELS = new Set([
  "education",
  "educational qualification",
  "educational qualifications",
  "qualification",
  "qualifications",
  "highest qualification",
  "degree",
  "academic qualification",
  "academic qualifications",
]);

function extractSpecialization(targetText: string, qualification: string): string | undefined {
  // 1. Parenthetical specialization, e.g. "BTech (Computer Science)" - exclude pure years/GPAs
  const parenMatches = targetText.match(/\(([^()]{2,80})\)/g);
  if (parenMatches) {
    for (const rawParen of parenMatches) {
      const inner = rawParen.slice(1, -1).trim();
      if (
        inner &&
        !/^\d{4}(?:\s*[-–]\s*\d{2,4})?$/.test(inner) &&
        !/^(?:cgpa|gpa|percentage|grade|honors|honours|distinction|first\s*class|\d+(?:\.\d+)?%?)/i.test(
          inner
        )
      ) {
        return inner;
      }
    }
  }

  // 2. "in <Specialization>" before "from"/"at"/comma/paren/year
  const remainder = qualification ? targetText.replace(qualification, " ").trim() : targetText;
  const inMatch = remainder.match(
    /\bin\s+([A-Za-z][A-Za-z0-9\s&\/-]{1,60}?)(?=\s+(?:from|at|\b(?:19|20)\d{2}\b)|[,;(]|$)/i
  );
  if (inMatch && inMatch[1]) {
    const candidate = inMatch[1].trim();
    if (!extractInstitution(candidate)) {
      return candidate;
    }
  }

  // 3. Fallback keyword search
  const lower = targetText.toLowerCase();
  for (const spec of SPECIALIZATION_KEYWORDS) {
    if (lower.includes(spec)) {
      return spec.replace(/\b\w/g, (c) => c.toUpperCase());
    }
  }

  return undefined;
}

function parseSingleEducationSegment(
  segmentText: string,
  hasExplicitLabel: boolean
): EducationEntry | null {
  const cleaned = segmentText.trim();
  if (!cleaned) return null;

  let qualification = "";
  for (const pattern of DEGREE_PATTERNS) {
    const match = cleaned.match(pattern);
    if (match) {
      qualification = match[0].trim();
      break;
    }
  }

  if (!qualification && !hasExplicitLabel) {
    return null;
  }

  if (!qualification && hasExplicitLabel) {
    qualification = cleaned.split(/[,;(]/)[0].trim();
  }

  if (!qualification) {
    return null;
  }

  const institution = extractInstitution(cleaned);

  let graduationYear: string | undefined;
  const yearMatch = cleaned.match(YEAR_REGEX);
  if (yearMatch) {
    graduationYear = yearMatch[1];
  }

  const specialization = extractSpecialization(cleaned, qualification);

  return {
    id: generateUUID(),
    qualification,
    institution,
    graduationYear,
    specialization,
  };
}

/**
 * Extracts structured education history entries from document text using section awareness
 * and explicit label matching. Preserves partial entries even when institution or year is omitted.
 */
export function parseEducationFromStructure(
  text: string,
  structure?: ParsedDocumentStructure
): EducationEntry[] {
  const docStructure = structure || parseSectionBlocks(text);
  const entries: EducationEntry[] = [];

  for (const item of docStructure.items) {
    if (item.kind === "label_value") {
      // Explicit Education / Qualification label anywhere
      if (EDUCATION_LABELS.has(item.normalizedLabel)) {
        const subSegments = item.value
          .split(/\s*[;|]\s*/)
          .map((s) => s.trim())
          .filter(Boolean);

        let parsedAny = false;
        for (const seg of subSegments) {
          const entry = parseSingleEducationSegment(seg, true);
          if (entry) {
            entries.push(entry);
            parsedAny = true;
          }
        }
        if (parsedAny) {
          item.consumed = true;
        }
        continue;
      }

      // Grouped education subfields inside an Education section
      if (item.section === "education") {
        const last = entries[entries.length - 1];
        if (
          /^(?:specialization|major|stream|branch|field\s*of\s*study)$/i.test(item.normalizedLabel) &&
          last &&
          !last.specialization
        ) {
          last.specialization = item.value.trim();
          item.consumed = true;
          continue;
        }
        if (
          /^(?:institution|university|college|school|institute)$/i.test(item.normalizedLabel) &&
          last &&
          !last.institution
        ) {
          last.institution = item.value.trim();
          item.consumed = true;
          continue;
        }
        if (
          /^(?:graduation\s*year|year\s*of\s*passing|passing\s*year|year)$/i.test(item.normalizedLabel) &&
          last &&
          !last.graduationYear
        ) {
          const ym = item.value.match(YEAR_REGEX);
          last.graduationYear = ym ? ym[1] : item.value.trim();
          item.consumed = true;
          continue;
        }
      }
      continue;
    }

    // Unlabelled lines inside the Education section
    if (item.kind === "text_line" && item.section === "education") {
      const subSegments = item.text
        .split(/\s*[;|]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);

      for (const seg of subSegments) {
        const entry = parseSingleEducationSegment(seg, false);
        if (entry) {
          entries.push(entry);
          item.consumed = true;
        }
      }
    }
  }

  return entries;
}

/**
 * Extracts structured education history entries from raw document text.
 */
export function parseEducation(text: string): EducationEntry[] {
  return parseEducationFromStructure(text);
}
