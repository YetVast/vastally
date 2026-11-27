import { generateUUID } from "@/lib/utils/uuid";
import { normalizeLinePunctuation } from "../normalization/textNormalizer";
import { isDisallowedDocumentTitleOrHeading, normalizeHeaderComparison } from "../validation/nameValidator";

export type BiodataSectionType =
  | "header"
  | "personal"
  | "education"
  | "employment"
  | "horoscope"
  | "family"
  | "contact"
  | "about"
  | "additional"
  | "custom";

export interface ParsedLabelValueItem {
  id: string;
  kind: "label_value";
  label: string;
  normalizedLabel: string;
  value: string;
  rawLines: string[];
  section: BiodataSectionType;
  sectionTitle: string;
  pageNumber: number;
  sourceOrder: number;
  consumed: boolean;
}

export interface ParsedTextLineItem {
  id: string;
  kind: "text_line";
  text: string;
  section: BiodataSectionType;
  sectionTitle: string;
  pageNumber: number;
  sourceOrder: number;
  consumed: boolean;
}

export type ParsedDocumentItem = ParsedLabelValueItem | ParsedTextLineItem;

export interface ParsedSectionSummary {
  type: BiodataSectionType;
  title: string;
  pageNumber: number;
  itemCount: number;
}

export interface ParsedDocumentStructure {
  items: ParsedDocumentItem[];
  sections: ParsedSectionSummary[];
}

const DOCUMENT_TITLE_PATTERNS: RegExp[] = [
  /^(?:personal\s+|marriage\s+|matrimonial\s+|candidate\s+)?bio[\s\-]*data(?:\s+(?:form|format|profile))?$/i,
  /^curriculum\s+vitae$/i,
  /^c\.?\s*v\.?$/i,
  /^resume$/i,
  /^(?:personal\s+|candidate\s+|matrimonial\s+)?profile$/i,
];

const SECTION_HEADING_SPECS: Array<{ type: BiodataSectionType; title: string; regex: RegExp }> = [
  {
    type: "personal",
    title: "Personal Details",
    regex: /^(?:personal\s*(?:details|information|info|profile|data)|basic\s*(?:details|information|info)|candidate\s*(?:details|information)|general\s*information|physical\s*attributes)$/i,
  },
  {
    type: "education",
    title: "Education",
    regex: /^(?:education(?:al)?\s*(?:details|qualifications?|background|history)?|academic\s*(?:qualifications?|background|details)|qualifications?)$/i,
  },
  {
    type: "employment",
    title: "Employment",
    regex: /^(?:work\s*experience|employment\s*(?:details|history|record)?|professional\s*(?:experience|details|background)|career\s*(?:history|details)|occupation(?:\s*details)?|job\s*details|experience)$/i,
  },
  {
    type: "horoscope",
    title: "Horoscope",
    regex: /^(?:horoscope(?:\s*details)?|astrolog(?:y|ical)\s*details|kundli\s*details|birth\s*details|rashi\s*(?:&|and)\s*star)$/i,
  },
  {
    type: "family",
    title: "Family Background",
    regex: /^(?:family\s*(?:background|details|information|info|members)|about\s*family)$/i,
  },
  {
    type: "contact",
    title: "Contact Details",
    regex: /^(?:contact\s*(?:details|information|info)|communication\s*details|address\s*(?:&|and)\s*contact)$/i,
  },
  {
    type: "about",
    title: "About Candidate",
    regex: /^(?:about\s*(?:candidate|me|myself)|personal\s*description|profile\s*summary|candidate\s*summary|introduction|summary)$/i,
  },
  {
    type: "additional",
    title: "Additional Details",
    regex: /^(?:additional\s*(?:details|information)|other\s*(?:details|information)|hobbies\s*(?:&|and)\s*interests|interests\s*(?:&|and)\s*hobbies|lifestyle\s*(?:&|and)\s*interests)$/i,
  },
];

// Known labels allowed to use spaced dash / equals / semicolon when OCR substitutes ':'
const KNOWN_NONCOLON_LABEL_REGEX =
  /^(full\s*name|candidate\s*name|applicant\s*name|name|dob|date\s*of\s*birth|birth\s*date(?:\s*(?:&|and)\s*time)?|birth\s*time|time\s*of\s*birth|tob|birth\s*place|birthplace|place\s*of\s*birth|pob|age|gender|sex|marital\s*status|height|complexion|salary|annual\s*(?:salary|income)|income|package|ctc|nationality|citizenship|religion(?:\s*[\/&]\s*(?:caste|community|sub-?caste))?|caste|community|sub-?caste|phone(?:\s*(?:no\.?|number))?|mobile(?:\s*(?:no\.?|number))?|contact(?:\s*(?:no\.?|numbers?))?|tel|e-?mail|address|location|current\s*location|native\s*place|languages?(?:\s*known)?|mother\s*tongue|education|qualification|degree|specialization|institution|university|college|graduation\s*year|occupation|designation|job\s*title|company|employer|experience|duration|work\s*location|rashi|rasi|zodiac|star|nakshatra|gothram|gotra|diet|blood\s*group|hobbies|interests?|father(?:'s)?\s*(?:name|occupation)|mother(?:'s)?\s*(?:name|occupation)|brother(?:'s)?\s*(?:name|occupation)|sister(?:'s)?\s*(?:name|occupation)|siblings?)$/i;

const KNOWN_ATOMIC_LABEL_REGEX =
  /^(?:full\s*name|candidate\s*name|applicant\s*name|name|dob|date\s*of\s*birth|birth\s*date(?:\s*(?:&|and)\s*time)?|birth\s*time|time\s*of\s*birth|tob|birth\s*place|birthplace|place\s*of\s*birth|pob|age|gender|sex|marital\s*status|height|complexion|salary|annual\s*(?:salary|income)|income|package|ctc|nationality|citizenship|religion(?:\s*[\/&]\s*(?:caste|community|sub-?caste))?|caste|community|sub-?caste|phone(?:\s*(?:no\.?|number))?|mobile(?:\s*(?:no\.?|number))?|contact(?:\s*(?:no\.?|numbers?))?|tel|e-?mail|rashi|rasi|zodiac|star|nakshatra|gothram|gotra|diet|blood\s*group|father(?:'s)?\s*(?:name|occupation)|mother(?:'s)?\s*(?:name|occupation)|brother(?:'s)?\s*(?:name|occupation)|sister(?:'s)?\s*(?:name|occupation))$/i;

const KNOWN_MULTILINE_LABEL_REGEX =
  /^(?:occupation|designation|job\s*title|current\s*role|company|employer|work\s*experience|employment|education|qualification|degree|address|residential\s*address|permanent\s*address|present\s*address|current\s*address|home\s*address|full\s*address|communication\s*address|about\s*(?:me|myself|candidate)|personal\s*description|profile\s*summary|summary|family\s*(?:background|details)|languages?(?:\s*known)?|hobbies|interests?)$/i;

const COMPANY_HINT_REGEX =
  /\b(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|plc|technologies|technology|solutions|services|consulting|consultancy|systems|software|infotech|labs|enterprises|industries|group|bank|hospital|clinic|india|global|international|networks|analytics|digital)\b/i;

const EDUCATION_ENTRY_START_REGEX =
  /^(?:b\.?\s*tech|m\.?\s*tech|b\.?\s*e\.?|m\.?\s*e\.?|b\.?\s*sc|m\.?\s*sc|b\.?\s*c\.?\s*a|m\.?\s*c\.?\s*a|b\.?\s*com|m\.?\s*com|b\.?\s*a\.?|m\.?\s*a\.?|m\.?\s*b\.?\s*a|b\.?\s*b\.?\s*a|m\.?\s*b\.?\s*b\.?\s*s|ph\.?\s*d|bachelor|master|doctorate|diploma|high\s*school|higher\s*secondary|10th|12th|hsc|ssc|pgdm|b\.?\s*s\.?|m\.?\s*s\.?)\b/i;

const EMPLOYMENT_ROLE_HINT_REGEX =
  /\b(?:engineer|developer|architect|lead|manager|director|consultant|analyst|associate|officer|executive|specialist|designer|professor|teacher|doctor|physician|nurse|intern|coordinator|administrator|scientist|accountant|vice\s+president|head\s+of)\b/i;

export function stripLineDecorations(line: string): string {
  return normalizeLinePunctuation(line)
    .replace(/^[•●▪▫◦‣⁃*]+\s*/, "")
    .replace(/^-\s+/, "")
    .replace(/^#+\s*/, "")
    .replace(/^\d+[.)]\s+(?=[A-Za-z])/, "")
    .trim();
}

/**
 * Checks whether a line represents a document title (e.g., "Bio-Data", "Resume", "CV")
 * rather than a candidate name or biodata field.
 */
export function isDocumentTitle(line: string): boolean {
  const cleaned = stripLineDecorations(line)
    .replace(/^[*=\-~_|:\s]+|[*=\-~_|:\s]+$/g, "")
    .trim();
  if (!cleaned) return false;
  if (DOCUMENT_TITLE_PATTERNS.some((re) => re.test(cleaned))) {
    return true;
  }
  const norm = normalizeHeaderComparison(cleaned);
  return (
    norm === "bio data" ||
    norm === "biodata" ||
    norm === "marriage biodata" ||
    norm === "marriage bio data" ||
    norm === "matrimonial biodata" ||
    norm === "matrimonial bio data" ||
    norm === "personal biodata" ||
    norm === "personal bio data" ||
    norm === "resume" ||
    norm === "cv" ||
    norm === "curriculum vitae" ||
    norm === "personal profile" ||
    norm === "profile"
  );
}

/**
 * Detects whether a line is a standalone section heading (never an inline Label: Value pair with text).
 */
export function detectSectionHeading(
  line: string
): { type: BiodataSectionType; title: string } | null {
  const cleaned = stripLineDecorations(line);
  if (!cleaned) return null;

  const endsWithColon = /:\s*$/.test(cleaned);
  const candidateHeading = cleaned
    .replace(/[:\-–—=]+$/g, "")
    .replace(/^\*+|\*+$/g, "")
    .trim();

  if (!candidateHeading) return null;

  for (const spec of SECTION_HEADING_SPECS) {
    if (spec.regex.test(candidateHeading)) {
      return { type: spec.type, title: candidateHeading };
    }
  }

  // Generic section heading ending with ":" (no value after colon), 1-5 words,
  // provided it is NOT a known single-field label like "Name:" or "Phone:"
  if (
    endsWithColon &&
    !KNOWN_NONCOLON_LABEL_REGEX.test(candidateHeading) &&
    !/\d/.test(candidateHeading) &&
    /^[\p{L}\s&\/'-]{2,40}$/u.test(candidateHeading)
  ) {
    const words = candidateHeading.split(/\s+/).filter(Boolean);
    if (words.length >= 1 && words.length <= 5) {
      return { type: "custom", title: candidateHeading };
    }
  }

  return null;
}

export function normalizeLabelKey(label: string): string {
  return normalizeLinePunctuation(label)
    .toLowerCase()
    .replace(/\.+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function tryParseLabelValue(
  rawLine: string
): { label: string; normalizedLabel: string; value: string } | null {
  const cleaned = stripLineDecorations(rawLine);
  if (!cleaned || isDocumentTitle(cleaned)) return null;
  if (/^https?:\/\//i.test(cleaned)) return null;

  // 1. Colon-separated label: value
  const colonMatch = cleaned.match(/^([\p{L}][\p{L}\p{N}\s'\/&().-]{0,44}?)\s*:\s*(.*)$/u);
  if (colonMatch) {
    const rawLabel = colonMatch[1].trim();
    const rawValue = colonMatch[2].trim();
    const words = rawLabel.split(/\s+/).filter(Boolean);
    const hasInvalidPunct = /[,;?!]/.test(rawLabel);

    if (
      words.length >= 1 &&
      words.length <= 6 &&
      !hasInvalidPunct &&
      !/^(?:https?|mailto|ftp)$/i.test(rawLabel)
    ) {
      // If value is empty, let section heading detection handle section headings;
      // only emit empty label_value if it's a known non-section field label awaiting continuation.
      if (!rawValue && detectSectionHeading(cleaned)) {
        return null;
      }
      return {
        label: rawLabel,
        normalizedLabel: normalizeLabelKey(rawLabel),
        value: rawValue,
      };
    }
  }

  // 2. Spaced dash / equals separator for known biodata labels
  const dashMatch = cleaned.match(/^([\p{L}][\p{L}\p{N}\s'\/&.]{1,40}?)\s+(?:-|=)\s+(.+)$/u);
  if (dashMatch) {
    const rawLabel = dashMatch[1].trim();
    const rawValue = dashMatch[2].trim();
    if (KNOWN_NONCOLON_LABEL_REGEX.test(normalizeLabelKey(rawLabel))) {
      return {
        label: rawLabel,
        normalizedLabel: normalizeLabelKey(rawLabel),
        value: rawValue,
      };
    }
  }

  // 3. OCR colon->semicolon fallback for known biodata labels
  const semiMatch = cleaned.match(/^([\p{L}][\p{L}\p{N}\s'\/&.]{1,40}?)\s*;\s+(.+)$/u);
  if (semiMatch) {
    const rawLabel = semiMatch[1].trim();
    const rawValue = semiMatch[2].trim();
    if (KNOWN_NONCOLON_LABEL_REGEX.test(normalizeLabelKey(rawLabel))) {
      return {
        label: rawLabel,
        normalizedLabel: normalizeLabelKey(rawLabel),
        value: rawValue,
      };
    }
  }

  // 4. Known OCR separator corruption around "Address" (e.g. "Address H Pentagon, Washington DC, USA")
  const ocrAddressMatch = cleaned.match(/^(Address)\s+[H|!]\s+([A-Z0-9].+)$/i);
  if (ocrAddressMatch) {
    return {
      label: ocrAddressMatch[1].trim(),
      normalizedLabel: "address",
      value: ocrAddressMatch[2].trim(),
    };
  }

  return null;
}

function splitPipeSeparatedPairs(line: string): string[] {
  if (!line.includes("|")) return [line];
  const segments = line.split("|").map((s) => s.trim()).filter(Boolean);
  if (segments.length <= 1) return [line];

  // Only split on "|" if at least two segments look like distinct Label: Value pairs
  const labelPairCount = segments.filter((seg) => Boolean(tryParseLabelValue(seg))).length;
  if (labelPairCount >= 2) {
    return segments;
  }
  return [line];
}

function shouldMergeLabelContinuation(
  prev: ParsedLabelValueItem,
  nextLine: string,
  hadBlankLine: boolean
): boolean {
  const prevVal = prev.value.trim();
  const prevEndsWithContinuation = /[,(\-&/]$/.test(prevVal);

  // If the label had no inline value (e.g. "Address:\nPentagon..."), accept first non-blank line
  if (!prevVal && !hadBlankLine) {
    return true;
  }

  // Explicitly open punctuation always continues onto next line (even after OCR blank line)
  if (prevEndsWithContinuation) {
    return true;
  }

  if (hadBlankLine) {
    return false;
  }

  // Do not merge unlabelled lines into single-value atomic fields unless punctuation demanded it
  if (KNOWN_ATOMIC_LABEL_REGEX.test(prev.normalizedLabel)) {
    return false;
  }

  // In education/employment, don't merge if the next line looks like a brand-new standalone degree/job entry
  if (prev.section === "education" || /^(?:education|qualification|degree)$/i.test(prev.normalizedLabel)) {
    if (EDUCATION_ENTRY_START_REGEX.test(nextLine)) {
      return false;
    }
  }

  if (
    prev.section === "employment" ||
    /^(?:occupation|designation|job\s*title|work\s*experience|employment)$/i.test(prev.normalizedLabel)
  ) {
    const nextLooksLikeNewRole =
      EMPLOYMENT_ROLE_HINT_REGEX.test(nextLine) &&
      (/\bat\b/i.test(nextLine) || /\(\s*(?:19|20)\d{2}/.test(nextLine));
    if (nextLooksLikeNewRole) {
      return false;
    }
    if (COMPANY_HINT_REGEX.test(nextLine) || !EMPLOYMENT_ROLE_HINT_REGEX.test(nextLine)) {
      return true;
    }
    return false;
  }

  if (KNOWN_MULTILINE_LABEL_REGEX.test(prev.normalizedLabel)) {
    return true;
  }

  return false;
}

function shouldMergeTextLineContinuation(
  prev: ParsedTextLineItem,
  nextLine: string,
  hadBlankLine: boolean
): boolean {
  if (hadBlankLine) return false;
  const prevText = prev.text.trim();

  if (prev.section === "about") {
    return true;
  }

  if (/[,(\-&/]$/.test(prevText)) {
    return true;
  }

  if (prev.section === "employment") {
    // Merge company/location/duration line if previous line didn't already have company
    // and next line lacks a role title or starts with company/duration/at
    const nextHasRole = EMPLOYMENT_ROLE_HINT_REGEX.test(nextLine);
    const nextIsCompanyOnly = COMPANY_HINT_REGEX.test(nextLine) && !nextHasRole;
    const nextIsDurationOrAt = /^(?:at|for|with|in)\b|\b(?:\d+\+?\s*(?:years?|yrs?|months?)|present)\b/i.test(
      nextLine
    );
    return nextIsCompanyOnly || nextIsDurationOrAt;
  }

  if (prev.section === "education") {
    if (EDUCATION_ENTRY_START_REGEX.test(nextLine)) {
      return false;
    }
    return /^(?:from|at|in|\(|(?:19|20)\d{2}\b)/i.test(nextLine);
  }

  return false;
}

/**
 * Segments normalized document text into sections and extracts label-value pairs
 * as well as unlabelled text lines while tracking page numbers and multi-line continuations.
 */
export function parseSectionBlocks(text: string): ParsedDocumentStructure {
  const rawLines = text.split("\n");
  const items: ParsedDocumentItem[] = [];
  const sections: ParsedSectionSummary[] = [];

  let currentSection: BiodataSectionType = "header";
  let currentSectionTitle = "Header";
  let currentPageNumber = 1;
  let hadBlankLine = false;
  let nextSourceOrder = 1;

  const ensureSectionEntry = (type: BiodataSectionType, title: string, pageNumber: number) => {
    const last = sections[sections.length - 1];
    if (!last || last.type !== type || last.title !== title) {
      sections.push({ type, title, pageNumber, itemCount: 0 });
    }
  };

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) {
      hadBlankLine = true;
      continue;
    }

    // Check multi-page marker emitted by pdfExtractor
    const pageMatch = trimmed.match(/^---\s*Page\s*(\d+)\s*---$/i);
    if (pageMatch) {
      currentPageNumber = parseInt(pageMatch[1], 10) || currentPageNumber;
      hadBlankLine = true;
      continue;
    }

    // Split pipe-delimited multi-column lines when each side is a label-value pair
    const subLines = splitPipeSeparatedPairs(trimmed);

    for (const subRaw of subLines) {
      const cleaned = stripLineDecorations(subRaw);
      if (!cleaned) continue;

      // Skip document titles (Bio-Data, Resume, CV, etc.)
      if (isDocumentTitle(cleaned) && !tryParseLabelValue(subRaw)) {
        hadBlankLine = false;
        continue;
      }

      // Check for section heading (standalone without inline value)
      const heading = detectSectionHeading(cleaned);
      if (heading) {
        currentSection = heading.type;
        currentSectionTitle = heading.title;
        ensureSectionEntry(currentSection, currentSectionTitle, currentPageNumber);
        hadBlankLine = false;
        continue;
      }

      // Check for Label: Value pair
      const parsedPair = tryParseLabelValue(subRaw);
      if (parsedPair) {
        if (isDisallowedDocumentTitleOrHeading(parsedPair.label) && !parsedPair.value) {
          hadBlankLine = false;
          continue;
        }
        ensureSectionEntry(currentSection, currentSectionTitle, currentPageNumber);
        const item: ParsedLabelValueItem = {
          id: generateUUID(),
          kind: "label_value",
          label: parsedPair.label,
          normalizedLabel: parsedPair.normalizedLabel,
          value: parsedPair.value,
          rawLines: [cleaned],
          section: currentSection,
          sectionTitle: currentSectionTitle,
          pageNumber: currentPageNumber,
          sourceOrder: nextSourceOrder++,
          consumed: false,
        };
        items.push(item);
        sections[sections.length - 1].itemCount += 1;
        hadBlankLine = false;
        continue;
      }

      // Unlabelled text line: check if it continues the preceding item in the same section
      const prev = items[items.length - 1];
      if (prev && prev.section === currentSection) {
        if (prev.kind === "label_value" && shouldMergeLabelContinuation(prev, cleaned, hadBlankLine)) {
          prev.value = prev.value ? `${prev.value} ${cleaned}`.replace(/\s+/g, " ").trim() : cleaned;
          prev.rawLines.push(cleaned);
          hadBlankLine = false;
          continue;
        }
        if (prev.kind === "text_line" && shouldMergeTextLineContinuation(prev, cleaned, hadBlankLine)) {
          prev.text = `${prev.text} ${cleaned}`.replace(/\s+/g, " ").trim();
          hadBlankLine = false;
          continue;
        }
      }

      // Otherwise record as standalone text line within the current section
      ensureSectionEntry(currentSection, currentSectionTitle, currentPageNumber);
      const textItem: ParsedTextLineItem = {
        id: generateUUID(),
        kind: "text_line",
        text: cleaned,
        section: currentSection,
        sectionTitle: currentSectionTitle,
        pageNumber: currentPageNumber,
        sourceOrder: nextSourceOrder++,
        consumed: false,
      };
      items.push(textItem);
      sections[sections.length - 1].itemCount += 1;
      hadBlankLine = false;
    }
  }

  return { items, sections };
}
