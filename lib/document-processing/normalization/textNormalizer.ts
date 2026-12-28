/** Makes the characters, spaces and line breaks of a text uniform. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[ \t\u00A0]+/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Turns typographic quotes and dashes into plain ones, so that a line can be compared. */
export function normalizeLinePunctuation(line: string): string {
  return line
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

/** Removes the bullet, dash or number in front of a line in a list. */
export function stripLineDecorations(line: string): string {
  return normalizeLinePunctuation(line)
    .replace(/^[•●▪▫◦‣⁃*]+\s*/, "")
    .replace(/^-\s+/, "")
    .replace(/^#+\s*/, "")
    .replace(/^\d+[.)]\s+(?=[A-Za-z])/, "")
    .trim();
}
