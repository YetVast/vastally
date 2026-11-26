/**
 * Cleans and standardizes raw text, normalizing Unicode and whitespace.
 */
export function normalizeText(text: string): string {
  if (!text) return "";

  return text
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "") // Remove zero-width spaces
    .replace(/[ \t]+/g, " ")               // Collapse horizontal whitespace
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\n{3,}/g, "\n\n")            // Collapse excessive blank lines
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
