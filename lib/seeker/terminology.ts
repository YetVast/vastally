import type { BiodataDetailEntry, StructuredBiodata } from "@/types/biodata";
import type { ProfileDetailItem } from "@/types/profile";
import type { SeekerProfileType } from "@/types/seeker";

export interface ProfileTerminology {
  profileType: SeekerProfileType | null;
  subjectLabel: "Bride" | "Groom" | "Candidate";
  subjectLower: "bride" | "groom" | "candidate";
  detailsHeading: string;
  nameLabel: string;
  namePlaceholder: string;
  profileLabel: string;
  profileHeading: string;
  profileBadge: string;
  photosLabel: string;
  biodataLabel: string;
  biodataTitle: string;
  verifiedProfileTitle: string;
  uploadButtonLabel: "Upload Photos / Bio-Data";
  uploadSectionTitle: string;
  detailsEmptyHint: string;
  addUnclassifiedLabel: string;
  unrecognizedLinesHeading: string;
  noteDefaultLabel: string;
  detailValueAriaLabel: string;
  detailLabelPlaceholder: string;
  nameRequiredError: string;
  nameMissingAlert: string;
  multipleNamesTitle: string;
  multipleNamesPrompt: string;
  multipleNamesConfirmedTitle: string;
  multipleNamesError: string;
  previewSubtitle: string;
  previewAriaLabel: string;
  previewUnnamedLabel: string;
  noProfileYetHint: string;
  yourProfilesHeading: (count: number, unitName: string) => string;
}

/**
 * Normalizes any presentation value ("BRIDE", "Bride", "GROOM", "Groom") into
 * the canonical `SeekerProfileType` enum, or returns null when unrecognized.
 */
export function normalizeProfileTypeValue(
  value: unknown
): SeekerProfileType | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  if (upper === "BRIDE") return "BRIDE";
  if (upper === "GROOM") return "GROOM";
  return null;
}

/**
 * Infers the profile type from a `StructuredBiodata` object by inspecting an
 * explicit `"Profile Type"` entry in `candidateDetails` (never mutating legacy data).
 */
export function inferProfileTypeFromBiodata(
  biodata?: Partial<StructuredBiodata> | null
): SeekerProfileType | null {
  if (!biodata) return null;
  const entry = (biodata.candidateDetails || []).find(
    (item) => item.label.trim().toLowerCase() === "profile type"
  );
  return entry ? normalizeProfileTypeValue(entry.value) : null;
}

/**
 * Infers the profile type from projected `ProfileDetailItem[]` records.
 */
export function inferProfileTypeFromDetails(
  details?: Array<Pick<ProfileDetailItem, "label" | "value">> | null
): SeekerProfileType | null {
  if (!details) return null;
  const entry = details.find(
    (item) => item.label.trim().toLowerCase() === "profile type"
  );
  return entry ? normalizeProfileTypeValue(entry.value) : null;
}

export function isProfileTypeEntry(entry: Pick<BiodataDetailEntry, "label">): boolean {
  return entry.label.trim().toLowerCase() === "profile type";
}

export function isGenderEntry(entry: Pick<BiodataDetailEntry, "label">): boolean {
  return entry.label.trim().toLowerCase() === "gender";
}

/**
 * Single presentation-level source of truth for dynamic Bride / Groom terminology.
 * Internal Candidate entities, collections, APIs, and TypeScript types remain unchanged.
 */
export function getProfileTerminology(
  profileType?: SeekerProfileType | "Bride" | "Groom" | string | null
): ProfileTerminology {
  const normalized = normalizeProfileTypeValue(profileType);
  const subjectLabel: "Bride" | "Groom" | "Candidate" =
    normalized === "BRIDE"
      ? "Bride"
      : normalized === "GROOM"
        ? "Groom"
        : "Candidate";
  const subjectLower: "bride" | "groom" | "candidate" =
    normalized === "BRIDE"
      ? "bride"
      : normalized === "GROOM"
        ? "groom"
        : "candidate";

  return {
    profileType: normalized,
    subjectLabel,
    subjectLower,
    detailsHeading: `${subjectLabel} Details`,
    nameLabel: `${subjectLabel} Name`,
    namePlaceholder: `Enter ${subjectLower} name`,
    profileLabel: `${subjectLabel} profile`,
    profileHeading: `${subjectLabel} Profile`,
    profileBadge: `${subjectLabel} Profile`,
    photosLabel: `${subjectLabel} photos`,
    biodataLabel: `${subjectLabel} bio-data`,
    biodataTitle: `${subjectLabel} Bio-Data`,
    verifiedProfileTitle: `Verified ${subjectLabel} Profile`,
    uploadButtonLabel: "Upload Photos / Bio-Data",
    uploadSectionTitle: `${subjectLabel} photos & bio-data`,
    detailsEmptyHint: `No ${subjectLower} detail rows yet. Click “Add Detail” to add personal, horoscope, or other ${subjectLower} attributes.`,
    addUnclassifiedLabel: `Add to ${subjectLabel} Details`,
    unrecognizedLinesHeading: `Unrecognized Lines (Review or Add to ${subjectLabel} Details)`,
    noteDefaultLabel: `${subjectLabel} Note`,
    detailValueAriaLabel: `${subjectLabel} detail value`,
    detailLabelPlaceholder: "Label (e.g. Height, Complexion, Rashi)",
    nameRequiredError: `Please enter a valid ${subjectLower} name to continue.`,
    nameMissingAlert:
      normalized === null
        ? "We couldn't identify your name from the uploaded document. Please enter your full name to continue."
        : `Please enter the ${subjectLower} name to continue.`,
    multipleNamesTitle: `Confirmation Required: Multiple Possible ${subjectLabel} Names Detected`,
    multipleNamesPrompt: `We identified multiple plausible ${subjectLower} names in your document. Click the correct ${subjectLower} name below to confirm:`,
    multipleNamesConfirmedTitle: `${subjectLabel} Name Confirmed`,
    multipleNamesError: `Multiple ${subjectLower} names were detected. Please click or confirm the correct ${subjectLower} name above before submitting.`,
    previewSubtitle: `${subjectLabel} Bio-Data`,
    previewAriaLabel: `Formatted ${subjectLabel} Bio-Data Profile`,
    previewUnnamedLabel: `Unnamed ${subjectLabel}`,
    noProfileYetHint: `No ${subjectLower} bio-data profile created yet.`,
    yourProfilesHeading: (count, unitName) =>
      `Your ${subjectLabel} Bio-Data Profile${count > 1 ? "s" : ""} in ${unitName}`,
  };
}
