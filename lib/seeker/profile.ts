import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { isDisallowedDocumentTitleOrHeading } from "@/lib/document-processing/validation/nameValidator";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { isSeekerOwner } from "@/lib/seeker/ownership";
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

const MIN_BIRTH_DATE = "1947-08-15";
const MIN_TIME_ON_MIN_BIRTH_DATE = "22:43"; // 10:43 PM

/** Legal minimum age for marriage in India. */
const MINIMUM_AGE = { BRIDE: 18, GROOM: 21 } as const;

export interface BirthDateBounds {
  minDate: string;
  /** 1 January of the latest birth year that is old enough, whatever today's date. */
  maxDate: string;
  minTimeOnMinDate: string;
  maxYear: number;
}

/** Without a profile type, the bounds allow everybody who could be either. */
export function getBirthDateBounds(
  referenceDate: Date = new Date(),
  profileType?: SeekerProfileType | null
): BirthDateBounds {
  const maxYear = referenceDate.getFullYear() - MINIMUM_AGE[profileType ?? "BRIDE"];
  return {
    minDate: MIN_BIRTH_DATE,
    maxDate: `${maxYear}-01-01`,
    minTimeOnMinDate: MIN_TIME_ON_MIN_BIRTH_DATE,
    maxYear,
  };
}

/**
 * Checks a date (`YYYY-MM-DD`) and time (`HH:MM`) of birth. The time may be left empty: many
 * families do not know it, and a made-up one is worse than none.
 */
export function validateBirthDateTime(
  dateOfBirth: string,
  timeOfBirth: string,
  options: { referenceDate?: Date; profileType?: SeekerProfileType | null } = {}
): { dateOfBirth?: string; timeOfBirth?: string } {
  const bounds = getBirthDateBounds(options.referenceDate, options.profileType);
  const errors: { dateOfBirth?: string; timeOfBirth?: string } = {};
  const parts = dateOfBirth.match(/^(\d{4})-(\d{2})-(\d{2})$/)?.slice(1).map(Number);

  if (!dateOfBirth) {
    errors.dateOfBirth = "Date of birth is required.";
  } else if (!parts) {
    errors.dateOfBirth = "Please enter a valid date of birth (YYYY-MM-DD).";
  } else if (!isValidCalendarDateParts(parts[0]!, parts[1]!, parts[2]!)) {
    errors.dateOfBirth = "Please enter a valid calendar date of birth.";
  } else if (dateOfBirth < bounds.minDate) {
    errors.dateOfBirth = "Date of birth cannot be earlier than August 15, 1947.";
  } else if (dateOfBirth > bounds.maxDate) {
    errors.dateOfBirth =
      options.profileType === "GROOM"
        ? `Date of birth cannot be later than January 1, ${bounds.maxYear}. A groom must be at least ${MINIMUM_AGE.GROOM}.`
        : `Date of birth cannot be later than January 1, ${bounds.maxYear}.`;
  }

  if (timeOfBirth && !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeOfBirth)) {
    errors.timeOfBirth =
      "Please choose both the hour and the minute of birth, or leave both empty.";
  } else if (
    timeOfBirth &&
    dateOfBirth === bounds.minDate &&
    timeOfBirth < bounds.minTimeOnMinDate
  ) {
    errors.timeOfBirth =
      "On August 15, 1947, time of birth cannot be earlier than 10:43 PM.";
  }
  return errors;
}

function normalizeNameSegment(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export interface NormalizedSeekerNameKey {
  firstName: string;
  surname: string;
  fullName: string;
  normalizedFirstName: string;
  normalizedSurname: string;
  normalizedFullName: string;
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

  return {
    firstName: cleanFirst,
    surname: cleanSurname,
    fullName,
    normalizedFirstName,
    normalizedSurname,
    normalizedFullName,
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

  const rawDob = typeof rawInput.dateOfBirth === "string" ? rawInput.dateOfBirth.trim() : "";
  const rawTob = typeof rawInput.timeOfBirth === "string" ? rawInput.timeOfBirth.trim() : "";
  Object.assign(
    errors,
    validateBirthDateTime(rawDob, rawTob, {
      referenceDate: options.referenceDate,
      profileType: profileType === "GROOM" ? "GROOM" : "BRIDE",
    })
  );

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

/** Empty when neither hour nor minute was chosen; not a valid time when only one was. */
export function to24HourFrom12HourParts(
  hour12: string,
  minute: string,
  meridiem: "AM" | "PM"
): string {
  if (!hour12 || !minute) return hour12 || minute ? `${hour12 || "?"}:${minute || "?"}` : "";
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
  if (!match) return { hour12: "", minute: "", meridiem: "AM" };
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

const PROFILE_ID_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * A new, random profile ID such as `VM7K2QF9T4XB0D`. IDs appear in addresses and links that get
 * passed around, so they must not reveal a name or date of birth. Letters that look like digits
 * are left out, because people read IDs aloud.
 */
export function newProfileId(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return `VM${Array.from(bytes, (byte) => PROFILE_ID_ALPHABET[byte % 32]).join("")}`;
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
      ...(params.timeOfBirth
        ? [
            {
              id: generateUUID(),
              label: "Birth Time",
              value: format24HourTo12Hour(params.timeOfBirth),
              sourceOrder: 3,
              sortOrder: 3,
              fieldKind: "time" as const,
              timeValue: params.timeOfBirth,
            },
          ]
        : []),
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
  return mapBiodataToProfileInput(biodata).details.map((detail) => ({
    id: generateUUID(),
    ...detail,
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
 * - Members may open only records linked to their account, or not linked yet but carrying
 *   their verified email.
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

  return isSeekerOwner(seeker, user);
}
