import { validateName } from "../validation/nameValidator";

export interface ParsedNameResult {
  primaryName: string | null;
  candidateNames: string[];
}

const NAME_LABEL_REGEX =
  /(?:^|\n)\s*(?:full\s*name|candidate\s*name|applicant\s*name|name\s*of\s*(?:the\s*)?(?:candidate|applicant|person)|biodata\s*of|name)\s*[:\-=]\s*([^\n\r]+)/i;

/**
 * Parses candidate names using explicit labels and header line analysis.
 */
export function parseCandidateNames(text: string): ParsedNameResult {
  const candidates: string[] = [];

  // 1. Explicit label match
  const labelMatch = text.match(NAME_LABEL_REGEX);
  if (labelMatch && labelMatch[1]) {
    const rawMatch = labelMatch[1].trim();
    // In case the line has multiple items separated by commas or pipes
    const cleanMatch = rawMatch.split(/[,|;]/)[0].trim();
    const validated = validateName(cleanMatch);
    if (validated.isValid) {
      candidates.push(validated.sanitizedName);
    }
  }

  // 2. Header lines analysis (first 6 non-empty lines before section keywords)
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 10);

  for (const line of lines) {
    // Stop at obvious section headers
    if (
      /^(?:education|qualifications|experience|employment|personal\s*details|family|contact|about|summary)\b/i.test(
        line
      )
    ) {
      break;
    }

    // Skip lines with digits, colons, emails, or urls
    if (/\d/.test(line) || /[:@]/.test(line) || /https?:\/\//i.test(line)) {
      continue;
    }

    // Skip lines with typical labels
    if (/^(?:male|female|indian|unmarried|married|single|hindu|muslim|christian|sikh)\b/i.test(line)) {
      continue;
    }

    const validated = validateName(line);
    if (validated.isValid) {
      if (!candidates.includes(validated.sanitizedName)) {
        candidates.push(validated.sanitizedName);
      }
    }
  }

  const primaryName = candidates.length > 0 ? candidates[0] : null;

  return {
    primaryName,
    candidateNames: candidates,
  };
}
