const DISALLOWED_HEADER_WORDS = new Set([
  "biodata",
  "bio data",
  "personal biodata",
  "personal bio data",
  "marriage biodata",
  "marriage bio data",
  "matrimonial biodata",
  "matrimonial bio data",
  "matrimonial profile",
  "candidate biodata",
  "candidate bio data",
  "biodata form",
  "bio data form",
  "biodata format",
  "bio data format",
  "resume",
  "curriculum vitae",
  "cv",
  "profile",
  "personal profile",
  "candidate profile",
  "personal details",
  "personal information",
  "personal info",
  "basic details",
  "basic information",
  "candidate details",
  "candidate information",
  "contact details",
  "contact information",
  "contact info",
  "education",
  "education details",
  "educational details",
  "educational qualifications",
  "academic qualifications",
  "qualifications",
  "employment",
  "employment details",
  "employment history",
  "work experience",
  "professional experience",
  "occupation",
  "occupation details",
  "horoscope",
  "horoscope details",
  "astrological details",
  "family background",
  "family details",
  "family information",
  "about candidate",
  "about me",
  "about myself",
  "personal description",
  "profile summary",
  "summary",
  "confidential",
  "additional details",
  "other details",
]);

/**
 * Normalizes document titles / section headings for exclusion comparisons
 * (e.g. "Bio-Data", "Bio - Data", "BIO-DATA:" -> "bio data").
 */
export function normalizeHeaderComparison(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u2013\u2014_\-.:*=#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isDisallowedDocumentTitleOrHeading(value: string): boolean {
  const normalized = normalizeHeaderComparison(value);
  return DISALLOWED_HEADER_WORDS.has(normalized);
}

export interface NameValidationResult {
  isValid: boolean;
  sanitizedName: string;
  error?: string;
}

/**
 * Validates and sanitizes a biodata subject's full name.
 * Strictly enforces non-empty, reasonable length (2-100), Unicode support,
 * and rejection of document titles/section headings/placeholder words.
 */
export function validateName(name: string): NameValidationResult {
  if (!name || typeof name !== "string") {
    return {
      isValid: false,
      sanitizedName: "",
      error: "We couldn't identify your name from the uploaded document. Please enter your full name to continue.",
    };
  }

  // Collapse whitespace and trim
  const sanitized = name.replace(/\s+/g, " ").trim();

  if (!sanitized) {
    return {
      isValid: false,
      sanitizedName: "",
      error: "We couldn't identify your name from the uploaded document. Please enter your full name to continue.",
    };
  }

  if (sanitized.length < 2) {
    return {
      isValid: false,
      sanitizedName: sanitized,
      error: "Name is too short. Please enter a valid full name of at least 2 characters.",
    };
  }

  if (sanitized.length > 100) {
    return {
      isValid: false,
      sanitizedName: sanitized.slice(0, 100),
      error: "Name is too long. Please enter a valid full name under 100 characters.",
    };
  }

  // Reject document titles and section headings (including hyphenated forms like "Bio-Data")
  if (isDisallowedDocumentTitleOrHeading(sanitized)) {
    return {
      isValid: false,
      sanitizedName: "",
      error: `"${sanitized}" appears to be a document heading, not a candidate name. Please enter your full name.`,
    };
  }

  // Unicode check: must contain letters or marks from any language, and may contain spaces, dots, hyphens, and apostrophes
  const validNameRegex = /^[\p{L}\p{M}\s.'\-]+$/u;
  if (!validNameRegex.test(sanitized)) {
    return {
      isValid: false,
      sanitizedName: sanitized,
      error: "Name contains invalid special characters or numbers. Please provide a valid full name.",
    };
  }

  // Must contain at least one Unicode letter
  if (!/\p{L}/u.test(sanitized)) {
    return {
      isValid: false,
      sanitizedName: sanitized,
      error: "Name must contain valid alphabetical characters.",
    };
  }

  return {
    isValid: true,
    sanitizedName: sanitized,
  };
}
