export interface PhoneActionLinks {
  displayValue: string;
  e164Number: string;       // e.g. "+919876543210" or "+60123456789"
  whatsappNumber: string;   // digits without "+", e.g. "919876543210" or "60123456789"
  telHref: string;          // e.g. "tel:+919876543210"
  whatsappHref: string;     // e.g. "https://wa.me/919876543210"
}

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
 * Validates whether a contact value represents a usable phone number and constructs
 * `tel:` and `https://wa.me/<phone_number>` URLs using India (+91) as default country code
 * when no international `+` prefix is present, without double-prepending `91`.
 * Returns null for empty, non-numeric, address, email, or invalid values.
 */
export function buildPhoneActionLinks(rawValue: string): PhoneActionLinks | null {
  if (!rawValue || typeof rawValue !== "string") return null;

  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  // Reject emails, URLs, or text containing letters (e.g., street addresses)
  if (/[@a-zA-Z]/.test(trimmed)) return null;

  // Allow only +, digits, whitespace, hyphens, parentheses, and dots
  if (!/^\+?[\d\s\-().]+$/.test(trimmed)) return null;

  // "+" may appear only at the very start
  if (trimmed.indexOf("+", 1) !== -1) return null;

  const hasPlus = trimmed.startsWith("+");
  const digitsOnly = trimmed.replace(/\D/g, "");

  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return null;
  }

  let e164Number: string;
  let whatsappNumber: string;

  if (hasPlus) {
    // Preserve explicit international country code
    e164Number = `+${digitsOnly}`;
    whatsappNumber = digitsOnly;
  } else if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
    // Already carries India 91 prefix without '+' -> do not prepend +91 twice
    e164Number = `+${digitsOnly}`;
    whatsappNumber = digitsOnly;
  } else if (digitsOnly.length === 11 && digitsOnly.startsWith("0")) {
    // Domestic trunk '0' prefix (e.g. 09876543210) -> normalize to +91
    const subscriber = digitsOnly.slice(1);
    if (subscriber.length < 7) return null;
    e164Number = `+91${subscriber}`;
    whatsappNumber = `91${subscriber}`;
  } else {
    // Default country India (+91)
    if (digitsOnly.length > 13) return null; // E.164 max 15 digits including 91
    e164Number = `+91${digitsOnly}`;
    whatsappNumber = `91${digitsOnly}`;
  }

  return {
    displayValue: trimmed,
    e164Number,
    whatsappNumber,
    telHref: `tel:${e164Number}`,
    whatsappHref: `https://wa.me/${whatsappNumber}`,
  };
}

/**
 * Extracts PhoneActionLinks for single or delimiter-separated phone values within a contact row.
 * Returns empty array if the value is empty or invalid.
 */
export function extractPhoneActionLinks(rawValue: string): PhoneActionLinks[] {
  if (!rawValue || !rawValue.trim()) return [];

  const single = buildPhoneActionLinks(rawValue);
  if (single) return [single];

  // Check if user manually typed comma/slash/semicolon-separated phone numbers in one field
  const parts = rawValue
    .split(/[,;/|\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return [];

  const results: PhoneActionLinks[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    const parsed = buildPhoneActionLinks(part);
    if (parsed && !seen.has(parsed.e164Number)) {
      seen.add(parsed.e164Number);
      results.push(parsed);
    }
  }
  // Only treat multi-part row as phone actions if ALL segments are valid phone numbers
  return results.length === parts.length ? results : [];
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

  const segments = rawContact
    .split(/[,;/|\n]+|\s+\band\b\s+/i)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const segment of segments) {
    const segmentDigits = segment.replace(/\D/g, "");
    const phoneTokenMatches = segment.match(
      /(?:\+\d[\d\s\-().]{6,18}\d|\(?\d{3,5}\)?[\s\-().]*\d{3}[\s\-().]*\d{3,5})/g
    );

    if (phoneTokenMatches && phoneTokenMatches.length > 1) {
      for (const token of phoneTokenMatches) {
        pushUnique(token);
      }
    } else if (segmentDigits.length >= 7 && segmentDigits.length <= 15) {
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
