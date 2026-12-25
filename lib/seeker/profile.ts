import crypto from "crypto";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { isDisallowedDocumentTitleOrHeading } from "@/lib/document-processing/validation/nameValidator";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { formatUnitIdTimestampUtc } from "@/lib/vmv/unit-id";
import { generateUUID } from "@/lib/utils/uuid";
import { StructuredBiodata } from "@/types/biodata";
import { ProfileDetailItem } from "@/types/profile";
import {
  CandidateGender,
  CreateSeekerRecordInput,
  SeekerProfileType,
  SeekerRecord,
} from "@/types/seeker";
import { VastSessionUser } from "@/types/user";

const TITLE_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const DEFAULT_SEEKER_DOB = "1991-01-01";
export const DEFAULT_SEEKER_TOB = "07:47";
export const MIN_SEEKER_DOB = "1947-08-15";
export const MIN_TIME_ON_MIN_DOB = "22:43"; // 10:43 PM

export interface BirthDateBounds {
  minDate: string; // "1947-08-15"
  maxDate: string; // "${currentYear - 18}-01-01"
  minTimeOnMinDate: string; // "22:43"
  maxYear: number;
}

/**
 * Computes dynamic birth-date bounds without hard-coding a maximum year:
 * - Minimum: August 15, 1947 (with minimum time 10:43 PM on that exact date)
 * - Maximum: January 1 of the year 18 years prior to the current calendar year, inclusive
 */
export function getBirthDateBounds(referenceDate: Date = new Date()): BirthDateBounds {
  const currentYear = referenceDate.getFullYear();
  const maxYear = currentYear - 18;
  return {
    minDate: MIN_SEEKER_DOB,
    maxDate: `${maxYear}-01-01`,
    minTimeOnMinDate: MIN_TIME_ON_MIN_DOB,
    maxYear,
  };
}

export function normalizeNameSegment(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export interface NormalizedSeekerNameKey {
  firstName: string;
  surname: string;
  fullName: string;
  normalizedFirstName: string;
  normalizedSurname: string;
  normalizedFullName: string;
  nameKeyHash: string;
}

export function buildNormalizedSeekerNameKey(
  firstName: string,
  surname: string
): NormalizedSeekerNameKey {
  const cleanFirst = normalizeNameSegment(firstName);
  const cleanSurname = normalizeNameSegment(surname);
  const fullName = `${cleanFirst} ${cleanSurname}`.trim();
  const normalizedFirstName = cleanFirst.toLowerCase();
  const normalizedSurname = cleanSurname.toLowerCase();
  const normalizedFullName = `${normalizedFirstName} ${normalizedSurname}`.trim();
  const nameKeyHash = crypto
    .createHash("sha256")
    .update(`${normalizedFirstName}\0${normalizedSurname}`)
    .digest("hex");

  return {
    firstName: cleanFirst,
    surname: cleanSurname,
    fullName,
    normalizedFirstName,
    normalizedSurname,
    normalizedFullName,
    nameKeyHash,
  };
}

function isValidCalendarDateParts(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export interface AddProfileValidationErrors {
  profileType?: string;
  firstName?: string;
  surname?: string;
  dateOfBirth?: string;
  timeOfBirth?: string;
  seekerEmail?: string;
}

export interface ValidatedAddProfileData {
  profileType: SeekerProfileType;
  firstName: string;
  surname: string;
  fullName: string;
  dateOfBirth: string;
  timeOfBirth: string;
  seekerEmail?: string;
}

const VALID_NAME_PART_REGEX = /^[\p{L}\p{M}\s.'\-]+$/u;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function validateNamePart(
  raw: unknown,
  label: string,
  minLength = 2
): { value: string; error?: string } {
  if (typeof raw !== "string") {
    return { value: "", error: `${label} is required.` };
  }
  const cleaned = normalizeNameSegment(raw);
  if (!cleaned) {
    return { value: "", error: `${label} is required.` };
  }
  if (cleaned.length < minLength) {
    return {
      value: cleaned,
      error: `${label} must be at least ${minLength} characters.`,
    };
  }
  if (cleaned.length > 60) {
    return { value: cleaned, error: `${label} must not exceed 60 characters.` };
  }
  if (!VALID_NAME_PART_REGEX.test(cleaned)) {
    return {
      value: cleaned,
      error: `${label} must contain only letters, spaces, apostrophes, periods, or hyphens.`,
    };
  }
  const letterCount = (cleaned.match(/\p{L}/gu) || []).length;
  if (letterCount < minLength) {
    return {
      value: cleaned,
      error: `${label} must contain at least ${minLength} alphabetical ${minLength === 1 ? "letter" : "letters"}.`,
    };
  }
  if (isDisallowedDocumentTitleOrHeading(cleaned)) {
    return {
      value: cleaned,
      error: `"${cleaned}" is not a valid ${label.toLowerCase()}.`,
    };
  }
  return { value: cleaned };
}

/**
 * Validates all fields for the shared /addprofile workflow without converting
 * entered birth date/time through UTC.
 */
export function validateAddProfileInput(
  rawInput: Partial<CreateSeekerRecordInput>,
  options: { requireSeekerEmail: boolean; referenceDate?: Date }
): {
  isValid: boolean;
  errors: AddProfileValidationErrors;
  data?: ValidatedAddProfileData;
} {
  const errors: AddProfileValidationErrors = {};

  const profileType = rawInput.profileType;
  if (profileType !== "BRIDE" && profileType !== "GROOM") {
    errors.profileType = "Please select either Bride's profile or Groom's profile.";
  }

  const firstRes = validateNamePart(rawInput.firstName, "First name", 2);
  if (firstRes.error) errors.firstName = firstRes.error;

  const surnameRes = validateNamePart(rawInput.surname, "Surname", 1);
  if (surnameRes.error) errors.surname = surnameRes.error;

  const bounds = getBirthDateBounds(options.referenceDate);
  const rawDob = typeof rawInput.dateOfBirth === "string" ? rawInput.dateOfBirth.trim() : "";
  const dobMatch = rawDob.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  let dobValid = false;

  if (!rawDob) {
    errors.dateOfBirth = "Date of birth is required.";
  } else if (!dobMatch) {
    errors.dateOfBirth = "Please enter a valid date of birth (YYYY-MM-DD).";
  } else {
    const year = parseInt(dobMatch[1], 10);
    const month = parseInt(dobMatch[2], 10);
    const day = parseInt(dobMatch[3], 10);
    if (!isValidCalendarDateParts(year, month, day)) {
      errors.dateOfBirth = "Please enter a valid calendar date.";
    } else if (rawDob < bounds.minDate) {
      errors.dateOfBirth = "Date of birth cannot be earlier than August 15, 1947.";
    } else if (rawDob > bounds.maxDate) {
      errors.dateOfBirth = `Date of birth cannot be later than January 1, ${bounds.maxYear}.`;
    } else {
      dobValid = true;
    }
  }

  const rawTob = typeof rawInput.timeOfBirth === "string" ? rawInput.timeOfBirth.trim() : "";
  const tobMatch = rawTob.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!rawTob) {
    errors.timeOfBirth = "Time of birth is required.";
  } else if (!tobMatch) {
    errors.timeOfBirth = "Please enter a valid time of birth (HH:MM).";
  } else if (dobValid && rawDob === bounds.minDate && rawTob < bounds.minTimeOnMinDate) {
    errors.timeOfBirth =
      "On August 15, 1947, time of birth cannot be earlier than 10:43 PM.";
  }

  let normalizedEmail: string | undefined;
  if (options.requireSeekerEmail) {
    const rawEmail = typeof rawInput.seekerEmail === "string" ? rawInput.seekerEmail : "";
    const cleanedEmail = normalizeEmail(rawEmail);
    if (!cleanedEmail) {
      errors.seekerEmail = "Email address is required.";
    } else if (cleanedEmail.length > 254 || !EMAIL_REGEX.test(cleanedEmail)) {
      errors.seekerEmail = "Please enter a valid email address.";
    } else {
      normalizedEmail = cleanedEmail;
    }
  }

  const isValid = Object.keys(errors).length === 0;
  if (!isValid || (profileType !== "BRIDE" && profileType !== "GROOM")) {
    return { isValid: false, errors };
  }

  return {
    isValid: true,
    errors: {},
    data: {
      profileType,
      firstName: firstRes.value,
      surname: surnameRes.value,
      fullName: `${firstRes.value} ${surnameRes.value}`,
      dateOfBirth: rawDob,
      timeOfBirth: rawTob,
      ...(normalizedEmail ? { seekerEmail: normalizedEmail } : {}),
    },
  };
}

/**
 * Normalizes the seeker full name into up to 7 uppercase letters with spaces removed,
 * matching the project's existing uppercase name-prefix convention (lib/profile-id/generator.ts).
 */
export function extractSeekerNamePrefix(firstName: string, surname: string): string {
  const combinedNoSpaces = `${firstName}${surname}`.replace(/\s+/g, "");
  const asciiLetters = combinedNoSpaces
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z]/g, "")
    .toUpperCase();

  if (asciiLetters.length === 0) {
    return "VAST";
  }
  return asciiLetters.slice(0, 7);
}

export function to24HourFrom12HourParts(
  hour12: string,
  minute: string,
  meridiem: "AM" | "PM"
): string {
  const h = parseInt(hour12, 10);
  let h24: number;
  if (meridiem === "AM") {
    h24 = h === 12 ? 0 : h;
  } else {
    h24 = h === 12 ? 12 : h + 12;
  }
  return `${String(h24).padStart(2, "0")}:${minute}`;
}

export function parse24HourTo12HourParts(time24: string): {
  hour12: string;
  minute: string;
  meridiem: "AM" | "PM";
} {
  const match = time24.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!match) {
    return { hour12: "07", minute: "47", meridiem: "AM" };
  }
  const h24 = parseInt(match[1], 10);
  const minute = match[2];
  const meridiem: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return {
    hour12: String(h12).padStart(2, "0"),
    minute,
    meridiem,
  };
}

/**
 * Formats YYYY-MM-DD and 24-hour HH:MM directly into YYYYmmmDDHHMMA/P
 * (e.g. 1991-01-01 + 07:47 -> "1991Jan010747A") without any UTC conversion.
 */
export function formatSeekerBirthTimestamp(dateOfBirth: string, timeOfBirth: string): string {
  const dobMatch = dateOfBirth.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tobMatch = timeOfBirth.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!dobMatch || !tobMatch) {
    throw new Error("Invalid birth date or time for seeker ID formatting.");
  }

  const year = dobMatch[1];
  const monthIdx = parseInt(dobMatch[2], 10) - 1;
  const day = dobMatch[3];
  const monthAbbr = TITLE_MONTHS[monthIdx];
  if (!monthAbbr) {
    throw new Error("Invalid birth month for seeker ID formatting.");
  }

  const hour24 = parseInt(tobMatch[1], 10);
  const minute = tobMatch[2];
  const meridiem = hour24 >= 12 ? "P" : "A";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  return `${year}${monthAbbr}${day}${String(hour12).padStart(2, "0")}${minute}${meridiem}`;
}

/**
 * Generates the base seekerUniqueId: {NAME7}{YYYYmmmDDHHMMA/P}.
 */
export function generateSeekerBaseId(
  firstName: string,
  surname: string,
  dateOfBirth: string,
  timeOfBirth: string
): string {
  const prefix = extractSeekerNamePrefix(firstName, surname);
  const stamp = formatSeekerBirthTimestamp(dateOfBirth, timeOfBirth);
  return `${prefix}${stamp}`;
}

export type TemporaryProfileIdPrefix = "bride" | "groom" | "biodata";

/**
 * Generates a temporary unique profile ID when candidate name and/or DOB cannot
 * both be extracted during single-profile or bulk ingestion:
 *   `<bride|groom|biodata>_<YYYYmmmDDHHmmss>P`
 * Example:
 *   `bride_2026Dec25091645P`
 *   `biodata_2026Dec25091645P`
 *
 * Uses UTC 24-hour timestamp with seconds precision from `lib/vmv/unit-id.ts`.
 * Server-side collision protection inside `createSeekerAtomic` prevents overwriting
 * existing records when multiple profiles are generated within the same second.
 */
export function generateTemporaryProfileId(
  prefix: TemporaryProfileIdPrefix,
  date: Date = new Date()
): string {
  const safePrefix: TemporaryProfileIdPrefix =
    prefix === "bride" || prefix === "groom" ? prefix : "biodata";
  const timestamp = formatUnitIdTimestampUtc(date);
  return `${safePrefix}_${timestamp}P`;
}

/**
 * Maps Bride/Groom selection to canonical candidate metadata.
 */
export function resolveProfileTypeMetadata(profileType: SeekerProfileType): {
  candidateIdentity: "Bride" | "Groom";
  candidateGender: CandidateGender;
  candidateGenderLabel: "Female" | "Male";
} {
  if (profileType === "BRIDE") {
    return {
      candidateIdentity: "Bride",
      candidateGender: "FEMALE",
      candidateGenderLabel: "Female",
    };
  }
  return {
    candidateIdentity: "Groom",
    candidateGender: "MALE",
    candidateGenderLabel: "Male",
  };
}

/**
 * Builds the initial StructuredBiodata compatible with BiodataReviewEditor,
 * BiodataPreview, and mapBiodataToProfileInput without inventing a new schema.
 */
export function buildInitialSeekerBiodata(params: {
  profileType: SeekerProfileType;
  fullName: string;
  dateOfBirth: string;
  timeOfBirth: string;
}): StructuredBiodata {
  const meta = resolveProfileTypeMetadata(params.profileType);
  const birthTime12h = format24HourTo12Hour(params.timeOfBirth);

  return {
    fullName: params.fullName,
    candidateNameLabel: `${meta.candidateIdentity} Name`,
    candidateNames: [params.fullName],
    personalInfo: {
      fullName: params.fullName,
    },
    candidateDetails: [
      {
        id: generateUUID(),
        label: "Profile Type",
        value: meta.candidateIdentity,
        sourceOrder: 1,
        sortOrder: 1,
        fieldKind: "text",
      },
      {
        id: generateUUID(),
        label: "Date of Birth",
        value: params.dateOfBirth,
        sourceOrder: 2,
        sortOrder: 2,
        fieldKind: "date",
        dateValue: params.dateOfBirth,
      },
      {
        id: generateUUID(),
        label: "Birth Time",
        value: birthTime12h,
        sourceOrder: 3,
        sortOrder: 3,
        fieldKind: "time",
        timeValue: params.timeOfBirth,
      },
    ],
    employment: [],
    education: [],
    familyDetails: [],
    contactDetails: [],
    provenance: {
      fullName: {
        field: "fullName",
        sourceText: params.fullName,
        sourceLabel: `${meta.candidateIdentity} Name`,
        status: "user_entered",
        isAmbiguous: false,
        confidence: "high",
        confidenceBasis: "Entered during initial Add Profile creation",
      },
    },
    rawExtractedText: "",
  };
}

export function projectDetailsFromBiodata(biodata: StructuredBiodata): ProfileDetailItem[] {
  const mapped = mapBiodataToProfileInput(biodata);
  return (mapped.details || []).map((d, idx) => ({
    id: generateUUID(),
    label: d.label,
    value: d.value,
    ...(d.section ? { section: d.section } : {}),
    sortOrder: d.sortOrder ?? idx + 1,
  }));
}

/**
 * Single authoritative check determining whether a candidate profile is strictly private
 * (`PRIVATE_PROFILE_BY_USER`). Private profiles are visible only to their creator account
 * and are excluded from public matching, My Profile primary context, and UnitAdmin views.
 */
export function isPrivateSeekerProfile(
  seeker:
    | (Pick<SeekerRecord, "visibility" | "creationSource"> & {
        status?: SeekerRecord["status"];
      })
    | null
    | undefined
): boolean {
  if (!seeker) return false;
  return (
    seeker.visibility === "PRIVATE" ||
    seeker.creationSource === "PRIVATE_PROFILE_BY_USER" ||
    seeker.status === "PRIVATE"
  );
}

/**
 * Single authoritative check determining whether a candidate profile is a persisted DRAFT
 * (imported profile awaiting user review and save in `editBioData`).
 */
export function isDraftSeekerProfile(
  seeker: { status?: SeekerRecord["status"] | string } | null | undefined
): boolean {
  if (!seeker) return false;
  return seeker.status === "DRAFT";
}

/**
 * Checks whether an authenticated user is authorized to view or edit a seeker record.
 * - Strictly PRIVATE profiles (`PRIVATE_PROFILE_BY_USER`) are accessible ONLY to their
 *   verified creator (`ownerUserId === user.yvUserId`) — even ADMIN / UNIT_ADMIN / VMV_ADMIN
 *   are denied access!
 * - DRAFT profiles (imported, awaiting review):
 *   - Seeker-created Drafts are strictly accessible only to their verified owner (`ownerUserId`).
 *   - UnitAdmin-created Drafts are accessible to unit-scoped admins or the creator.
 * - For non-private, non-draft records, authenticated ADMIN/UNIT_ADMIN/VMV_ADMIN users may access
 *   active records inside their unit scope.
 * - Match Seekers may access only records linked to their current authenticated UID
 *   (`ownerUserId === user.yvUserId`), or (when not yet bound to another UID) matching
 *   their verified session email (`ownerEmail === user.email.toLowerCase()`).
 */
export function canUserAccessSeeker(
  user: VastSessionUser | null | undefined,
  seeker: SeekerRecord
): boolean {
  if (!user || !user.yvUserId) return false;
  if (seeker.isDeleted) return false;

  if (isPrivateSeekerProfile(seeker)) {
    return Boolean(seeker.ownerUserId && seeker.ownerUserId === user.yvUserId);
  }

  if (isDraftSeekerProfile(seeker)) {
    const isAdminCreated =
      seeker.creationSource === "ADMIN" || seeker.creationSource === "UNIT_ADMIN";
    if (isAdminCreated) {
      if (seeker.createdByUserId === user.yvUserId) return true;
      if (user.role === "ADMIN" || user.role === "UNIT_ADMIN" || user.role === "VMV_ADMIN") {
        return true;
      }
      return Boolean(seeker.ownerUserId && seeker.ownerUserId === user.yvUserId);
    }
    return Boolean(
      (seeker.ownerUserId && seeker.ownerUserId === user.yvUserId) ||
        (!seeker.ownerUserId && seeker.createdByUserId === user.yvUserId)
    );
  }

  if (user.role === "ADMIN" || user.role === "UNIT_ADMIN" || user.role === "VMV_ADMIN") {
    return true;
  }

  if (seeker.ownerUserId) {
    return seeker.ownerUserId === user.yvUserId;
  }

  if (seeker.ownerEmail && user.email) {
    return seeker.ownerEmail.trim().toLowerCase() === user.email.trim().toLowerCase();
  }

  return false;
}
