/**
 * Cleans and standardizes raw text, normalizing Unicode and whitespace.
 */
export function normalizeText(text: string): string {
  if (!text) return "";

  return text
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "") // Remove zero-width spaces
    .replace(/\u00A0/g, " ")               // Non-breaking space -> space
    .replace(/[ \t]+/g, " ")               // Collapse horizontal whitespace
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")            // Collapse excessive blank lines
    .trim();
}

/**
 * Normalizes smart quotes and typographical dashes on an individual line for
 * deterministic matching while preserving meaningful punctuation.
 */
export function normalizeLinePunctuation(line: string): string {
  return line
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Strips punctuation and returns lowercase alphanumeric tokens.
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}
