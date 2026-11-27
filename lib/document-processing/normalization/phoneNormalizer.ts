/**
 * Normalizes a single phone number, stripping formatting characters while preserving '+' country code.
 */
export function normalizePhone(rawPhone: string): string {
  if (!rawPhone) return "";

  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digitsOnly = trimmed.replace(/\D/g, "");

  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return trimmed; // Return original if not plausible phone
  }

  return hasPlus ? `+${digitsOnly}` : digitsOnly;
}

/**
 * Extracts and normalizes one or more phone numbers from a contact field value
 * (e.g. "+10911922933, +17611711811" or "+91 9876543210 / +91 9123456789").
 */
export function extractAndNormalizePhones(rawContact: string): string[] {
  if (!rawContact || !rawContact.trim()) return [];

  const results: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (candidate: string) => {
    const normalized = normalizePhone(candidate);
    const digits = normalized.replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15 && !seen.has(normalized)) {
      seen.add(normalized);
      results.push(normalized);
    }
  };

  // Split by explicit delimiters first: comma, semicolon, slash, pipe, newline, or "and"
  const segments = rawContact
    .split(/[,;/|\n]+|\s+\band\b\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const segmentDigits = segment.replace(/\D/g, "");
    // Check if segment contains multiple distinct phone numbers separated by whitespace (e.g. "+10911922933 +17611711811")
    const phoneTokenMatches = segment.match(/(?:\+\d[\d\s\-().]{6,18}\d|\(?\d{3,5}\)?[\s\-().]*\d{3}[\s\-().]*\d{3,5})/g);

    if (phoneTokenMatches && phoneTokenMatches.length > 1) {
      for (const token of phoneTokenMatches) {
        pushUnique(token);
      }
    } else if (segmentDigits.length >= 7 && segmentDigits.length <= 15) {
      // Strip trailing/leading label notes like "(WhatsApp)" before normalizing
      const cleaned = segment.replace(/\([^)]*[a-zA-Z][^)]*\)/g, "").trim();
      pushUnique(cleaned || segment);
    } else if (phoneTokenMatches) {
      for (const token of phoneTokenMatches) {
        pushUnique(token);
      }
    }
  }

  return results;
}

/**
 * Normalizes email address to lower case and validates basic format.
 */
export function normalizeEmail(rawEmail: string): string | null {
  if (!rawEmail) return null;
  const clean = rawEmail.trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(clean) ? clean : null;
}
