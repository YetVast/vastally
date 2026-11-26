/**
 * Normalizes phone numbers, stripping unwanted characters while preserving country code.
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
 * Normalizes email address to lower case and validates basic format.
 */
export function normalizeEmail(rawEmail: string): string | null {
  if (!rawEmail) return null;
  const clean = rawEmail.trim().toLowerCase();
  const emailRegex = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  return emailRegex.test(clean) ? clean : null;
}
