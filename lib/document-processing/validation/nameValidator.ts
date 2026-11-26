const DISALLOWED_HEADER_WORDS = new Set([
  "biodata",
  "bio data",
  "personal biodata",
  "personal bio data",
  "marriage biodata",
  "matrimonial biodata",
  "resume",
  "curriculum vitae",
  "cv",
  "profile",
  "personal profile",
  "personal details",
  "contact details",
  "education",
  "employment",
]);

export interface NameValidationResult {
  isValid: boolean;
  sanitizedName: string;
  error?: string;
}

/**
 * Validates and sanitizes a biodata subject's full name.
 * Strictly enforces non-empty, reasonable length (2-100), Unicode support,
 * and rejection of document titles/placeholder words.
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

  // Reject placeholder document titles
  if (DISALLOWED_HEADER_WORDS.has(sanitized.toLowerCase())) {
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
