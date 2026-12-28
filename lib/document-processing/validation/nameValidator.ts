import { stripLineDecorations } from "../normalization/textNormalizer";

const DOCUMENT_TITLE =
  /^(?:(?:(?:personal|marriage|matrimonial|candidate)\s+)?bio[\s-]*data(?:\s+(?:form|format|profile))?|curriculum\s+vitae|c\.?\s*v\.?|resume|(?:(?:personal|candidate|matrimonial)\s+)?profile)$/i;

const HEADINGS = new Set([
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

/** "BIO-DATA:" and "Bio - Data" are both "bio data". */
const comparable = (value: string) =>
  value
    .toLowerCase()
    .replace(/[\u2013\u2014_\-.:*=#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Whether a line is the title of the document, such as "Bio-Data" or "Resume". */
export function isDocumentTitle(line: string): boolean {
  const text = stripLineDecorations(line).replace(/^[*=\-~_|:\s]+|[*=\-~_|:\s]+$/g, "");
  return DOCUMENT_TITLE.test(text) || DOCUMENT_TITLE.test(comparable(text));
}

/** Whether a text is a title or heading, and so cannot be anybody's name. */
export function isDocumentHeading(value: string): boolean {
  return isDocumentTitle(value) || HEADINGS.has(comparable(value));
}

export interface NameValidationResult {
  isValid: boolean;
  sanitizedName: string;
  error?: string;
}

/** Checks a person's full name, in any script. */
export function validateName(name: unknown): NameValidationResult {
  const sanitizedName = typeof name === "string" ? name.replace(/\s+/g, " ").trim() : "";
  const refuse = (error: string, rest = sanitizedName) => ({
    isValid: false,
    sanitizedName: rest,
    error,
  });
  if (!sanitizedName) {
    return refuse(
      "We couldn't identify your name from the uploaded document. Please enter your full name to continue."
    );
  }
  if (sanitizedName.length < 2) {
    return refuse("Name is too short. Please enter a valid full name of at least 2 characters.");
  }
  if (sanitizedName.length > 100) {
    return refuse(
      "Name is too long. Please enter a valid full name under 100 characters.",
      sanitizedName.slice(0, 100)
    );
  }
  if (isDocumentHeading(sanitizedName)) {
    return refuse(
      `"${sanitizedName}" appears to be a document heading, not a candidate name. Please enter your full name.`,
      ""
    );
  }
  if (!/^[\p{L}\p{M}\s.'-]+$/u.test(sanitizedName)) {
    return refuse(
      "Name contains invalid special characters or numbers. Please provide a valid full name."
    );
  }
  if (!/\p{L}/u.test(sanitizedName)) {
    return refuse("Name must contain valid alphabetical characters.");
  }
  return { isValid: true, sanitizedName };
}
