import { isUnitAdminRole } from "@/lib/auth/role-utils";
import type { UnitDataScope } from "@/lib/db";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import {
  newProfileId,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
} from "@/lib/seeker/profile";
import type { StructuredBiodata } from "@/types/biodata";
import type { SeekerImportMetadata, SeekerProfileType, SeekerRecord } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";

const IDEMPOTENCY_KEY = /^[a-zA-Z0-9_-]{8,128}$/;

/** The key a client repeats when it retries; anything that does not look like one is ignored. */
export function cleanIdempotencyKey(raw: unknown): string | undefined {
  const key = typeof raw === "string" ? raw.trim().replace(/:/g, "_") : "";
  return IDEMPOTENCY_KEY.test(key) ? key : undefined;
}

export interface NewSeekerInput {
  user: VastSessionUser;
  unit: UnitDataScope;
  isPrivate: boolean;
  /** `DRAFT` until somebody has checked what was read from a document. */
  isDraft?: boolean;
  /** `null` when an import could not tell; stored as a bride until the review settles it. */
  profileType: SeekerProfileType | null;
  name: Pick<
    SeekerRecord,
    | "firstName"
    | "surname"
    | "fullName"
    | "normalizedFirstName"
    | "normalizedSurname"
    | "normalizedFullName"
  >;
  dateOfBirth: string;
  timeOfBirth: string;
  /** The family's address, given when the bureau adds somebody. */
  familyEmail?: string | null;
  biodata: StructuredBiodata;
  importMetadata?: SeekerImportMetadata;
  idempotencyKey?: string;
  nowIso: string;
}

/**
 * Builds a new candidate. Who owns it follows only from who is signed in: members own what they
 * add, private profiles belong to their author, and the bureau adds candidates for others.
 */
export function buildNewSeekerRecord(input: NewSeekerInput): SeekerRecord {
  const { user, unit, isPrivate, name, nowIso } = input;
  const isForOthers = isUnitAdminRole(user.role) && !isPrivate;
  const profileId = newProfileId();
  const profileType = input.profileType ?? "BRIDE";
  const { candidateIdentity, candidateGender } = resolveProfileTypeMetadata(profileType);
  const userEmail = user.email?.trim().toLowerCase() || null;
  return {
    seekerUniqueId: profileId,
    profileId,
    profileType,
    ...(input.profileType ? {} : { profileTypeUnknown: true }),
    candidateIdentity,
    candidateGender,
    firstName: name.firstName,
    surname: name.surname,
    fullName: name.fullName,
    name: name.fullName,
    normalizedFirstName: name.normalizedFirstName,
    normalizedSurname: name.normalizedSurname,
    normalizedFullName: name.normalizedFullName,
    dateOfBirth: input.dateOfBirth,
    timeOfBirth: input.timeOfBirth,
    birthTime12h: format24HourTo12Hour(input.timeOfBirth),
    ownerUserId: isForOthers ? null : user.yvUserId,
    ownerEmail: isForOthers ? (input.familyEmail ?? null) : userEmail,
    unitId: unit.unitId,
    ...(unit.slug ? { unitSlug: unit.slug } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    createdBy: user.displayName || user.email || user.yvUserId,
    createdByUserId: user.yvUserId,
    createdByEmail: userEmail,
    createdByRole: user.role,
    creationSource: isPrivate
      ? "PRIVATE_PROFILE_BY_USER"
      : isForOthers
        ? "ADMIN"
        : "MATCH_SEEKER",
    visibility: isPrivate ? "PRIVATE" : "PUBLIC",
    ...(input.importMetadata ? { importMetadata: input.importMetadata } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
    status: isPrivate ? "PRIVATE" : input.isDraft ? "DRAFT" : "NOT_VERIFIED",
    tags: isForOthers ? ["Added by Admin"] : [],
    moderationHistory: [],
    details: projectDetailsFromBiodata(input.biodata),
    biodata: input.biodata,
    isDeleted: false,
  };
}
