import { validateName, isDisallowedDocumentTitleOrHeading } from "../validation/nameValidator";
import {
  ParsedDocumentStructure,
  ParsedLabelValueItem,
  isDocumentTitle,
  parseSectionBlocks,
} from "./sectionParser";

export interface ParsedNameResult {
  primaryName: string | null;
  candidateNames: string[];
  sourceMethod?: "explicit_label" | "header_line";
  requiresConfirmation?: boolean;
  sourceItemIds?: string[];
}

const EXPLICIT_CANDIDATE_NAME_LABELS = new Set([
  "full name",
  "candidate name",
  "applicant name",
  "name of candidate",
  "name of the candidate",
  "name of applicant",
  "name of the applicant",
  "name of person",
  "name of the person",
  "biodata of",
  "bio data of",
  "bio-data of",
]);

const GENERIC_NAME_LABEL = "name";

const NON_NAME_HEADER_HINT_REGEX =
  /^(?:male|female|other|indian|american|british|unmarried|never\s*married|married|single|divorced|widowed|hindu|muslim|christian|sikh|jain|buddhist|b\.?\s*tech|m\.?\s*tech|b\.?\s*e\.?|m\.?\s*e\.?|b\.?\s*sc|m\.?\s*sc|m\.?\s*b\.?\s*a|b\.?\s*com|m\.?\s*com|ph\.?\s*d|software\s+engineer|senior\s+software\s+engineer|software\s+developer|team\s+lead|consultant|manager|director|architect|analyst)\b/i;

function isCandidateNameLabel(item: ParsedLabelValueItem): boolean {
  if (EXPLICIT_CANDIDATE_NAME_LABELS.has(item.normalizedLabel)) {
    return true;
  }
  // Allow generic "Name:" in header, personal, or about sections (never in family/contact/education/employment)
  if (
    item.normalizedLabel === GENERIC_NAME_LABEL &&
    (item.section === "header" || item.section === "personal" || item.section === "about")
  ) {
    return true;
  }
  return false;
}

/**
 * Parses candidate names using explicit candidate labels and structural header analysis.
 * Excludes document titles (e.g. "Bio-Data", "Resume") and section headings.
 */
export function parseCandidateNamesFromStructure(
  text: string,
  structure?: ParsedDocumentStructure
): ParsedNameResult {
  const docStructure = structure || parseSectionBlocks(text);
  const explicitCandidates: string[] = [];
  const sourceItemIds: string[] = [];

  // 1. Check inline "Bio-Data of <Name>" / "Profile of <Name>" in raw lines
  const bioOfMatch = text.match(
    /(?:^|\n)\s*(?:bio[\s\-]*data|profile|curriculum\s+vitae|resume)\s+of(?:\s*[:\-=]\s*|\s+)([^\n\r]+)/i
  );
  if (bioOfMatch && bioOfMatch[1]) {
    const clean = bioOfMatch[1].split(/[,|;]/)[0].trim();
    const validated = validateName(clean);
    if (validated.isValid && !explicitCandidates.includes(validated.sanitizedName)) {
      explicitCandidates.push(validated.sanitizedName);
    }
  }

  // 2. Explicit labeled candidate name entries
  for (const item of docStructure.items) {
    if (item.kind !== "label_value") continue;
    if (!isCandidateNameLabel(item)) continue;

    const cleanMatch = item.value.split(/[,|;]/)[0].trim();
    const validated = validateName(cleanMatch);
    if (validated.isValid) {
      item.consumed = true;
      sourceItemIds.push(item.id);
      if (!explicitCandidates.includes(validated.sanitizedName)) {
        explicitCandidates.push(validated.sanitizedName);
      }
    }
  }

  if (explicitCandidates.length > 0) {
    return {
      primaryName: explicitCandidates[0],
      candidateNames: explicitCandidates,
      sourceMethod: "explicit_label",
      requiresConfirmation: explicitCandidates.length > 1,
      sourceItemIds,
    };
  }

  // 3. Structural header-line analysis (only lines in "header" section before first section heading / labeled pair)
  const headerCandidates: string[] = [];
  const headerIds: string[] = [];

  for (const item of docStructure.items) {
    if (item.section !== "header") {
      break;
    }
    if (item.kind === "label_value") {
      // Stop header line scanning once labeled fields start
      break;
    }

    const line = item.text.trim();
    if (!line || isDocumentTitle(line) || isDisallowedDocumentTitleOrHeading(line)) {
      continue;
    }

    // Skip lines with digits, colons, emails, urls, or non-name metadata hints
    if (/\d/.test(line) || /[:@/]/.test(line) || /https?:\/\//i.test(line)) {
      continue;
    }
    if (NON_NAME_HEADER_HINT_REGEX.test(line)) {
      continue;
    }

    const validated = validateName(line);
    if (validated.isValid) {
      item.consumed = true;
      headerIds.push(item.id);
      if (!headerCandidates.includes(validated.sanitizedName)) {
        headerCandidates.push(validated.sanitizedName);
      }
    }
  }

  const primaryName = headerCandidates.length > 0 ? headerCandidates[0] : null;
  return {
    primaryName,
    candidateNames: headerCandidates,
    sourceMethod: headerCandidates.length > 0 ? "header_line" : undefined,
    requiresConfirmation: headerCandidates.length > 1,
    sourceItemIds: headerIds,
  };
}

/**
 * Parses candidate names from raw or normalized biodata text.
 */
export function parseCandidateNames(text: string): ParsedNameResult {
  return parseCandidateNamesFromStructure(text);
}
