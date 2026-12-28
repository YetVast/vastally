export interface PhoneActionLinks {
  /** The number to show and to call: with its country code whenever that is known. */
  number: string;
  telHref: string;
  /** Only for a number whose country is known, because WhatsApp needs that. */
  whatsappHref?: string;
}

/** Removes spaces and punctuation from a phone number. Anything else is returned as it is. */
export function normalizePhone(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return trimmed;
  return trimmed.startsWith("+") ? `+${digits}` : digits;
}

/** The number with its country code, if it has one or is an Indian mobile number. */
function toInternationalNumber(phone: string): string | null {
  if (phone.startsWith("+")) return phone;
  const indianMobile = phone.match(/^(?:0091|91|0)?([6-9]\d{9})$/);
  return indianMobile ? `+91${indianMobile[1]}` : null;
}

/** Links to call and message a phone number, or `null` when the text is anything else. */
export function buildPhoneActionLinks(rawValue: string): PhoneActionLinks | null {
  if (!/^\s*\+?[\d\s\-().]+$/.test(rawValue)) return null;
  const phone = normalizePhone(rawValue);
  if (!/^\+?\d{7,15}$/.test(phone)) return null;
  const international = toInternationalNumber(phone);
  const number = international ?? phone;
  return {
    number,
    telHref: `tel:${number}`,
    ...(international ? { whatsappHref: `https://wa.me/${international.slice(1)}` } : {}),
  };
}

/** Links for each of the phone numbers in a contact detail that holds nothing else. */
export function extractPhoneActionLinks(rawValue: string): PhoneActionLinks[] {
  const links = new Map<string, PhoneActionLinks>();
  for (const part of rawValue.split(/[,;/|\n]+/).filter((text) => text.trim())) {
    const link = buildPhoneActionLinks(part);
    if (!link) return [];
    links.set(link.number, link);
  }
  return [...links.values()];
}

const PHONE_IN_TEXT =
  /(?:\+\d[\d\s\-().]{6,18}\d|\(?\d{3,5}\)?[\s\-().]*\d{3}[\s\-().]*\d{3,5})/g;

/** Every phone number in a contact detail, such as "+91 98765 43210 / 91234 56789 (father)". */
export function extractAndNormalizePhones(rawContact: string): string[] {
  const phones = new Set<string>();
  for (const segment of rawContact.split(/[,;/|\n]+|\s+\band\b\s+/i)) {
    const digitCount = segment.replace(/\D/g, "").length;
    const found = segment.match(PHONE_IN_TEXT) ?? [];
    const candidates =
      found.length <= 1 && digitCount >= 7 && digitCount <= 15
        ? [segment.replace(/\([^)]*[a-zA-Z][^)]*\)/g, "").trim() || segment]
        : found;
    for (const candidate of candidates) {
      const phone = normalizePhone(candidate);
      const length = phone.replace(/\D/g, "").length;
      if (length >= 7 && length <= 15) phones.add(phone);
    }
  }
  return [...phones];
}

/** The email address in lower case, or `null` when the text is not one. */
export function normalizeEmail(rawEmail: string): string | null {
  const email = rawEmail.trim().toLowerCase();
  return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email) ? email : null;
}
