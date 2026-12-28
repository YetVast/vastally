import type { SeekerProfileType } from "@/types/seeker";

/** Reads "BRIDE", "Bride", "GROOM" or "Groom". Anything else is `null`. */
export function normalizeProfileTypeValue(value: unknown): SeekerProfileType | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  return upper === "BRIDE" || upper === "GROOM" ? upper : null;
}

const hasLabel = (row: { label: string }, label: string) =>
  row.label.trim().toLowerCase() === label;

export const isProfileTypeEntry = (row: { label: string }) => hasLabel(row, "profile type");
export const isGenderEntry = (row: { label: string }) => hasLabel(row, "gender");

/** The profile type that is written in the rows of a biodata, if there is one. */
export function inferProfileTypeFromDetails(
  rows?: Array<{ label: string; value: string }> | null
): SeekerProfileType | null {
  return normalizeProfileTypeValue(rows?.find(isProfileTypeEntry)?.value);
}

/** What the screens say for a bride, for a groom, and for a candidate whose type is not known. */
export function getProfileTerminology(profileType?: string | null) {
  const type = normalizeProfileTypeValue(profileType);
  const subject = type === "BRIDE" ? "Bride" : type === "GROOM" ? "Groom" : "Candidate";
  const lower = subject.toLowerCase();
  return {
    subjectLabel: subject,
    subjectLower: lower,
    detailsHeading: `${subject} Details`,
    nameLabel: `${subject} Name`,
    namePlaceholder: `Enter ${lower} name`,
    profileBadge: `${subject} Profile`,
    photosLabel: `${subject} photos`,
    biodataLabel: `${subject} bio-data`,
    biodataTitle: `${subject} Bio-Data`,
    detailsEmptyHint: `No ${lower} detail rows yet. Click “Add Detail” to add personal, horoscope, or other ${lower} attributes.`,
    addUnclassifiedLabel: `Add to ${subject} Details`,
    unrecognizedLinesHeading: `Unrecognized Lines (Review or Add to ${subject} Details)`,
    noteDefaultLabel: `${subject} Note`,
    nameMissingAlert: type
      ? `Please enter the ${lower} name to continue.`
      : "We couldn't identify your name from the uploaded document. Please enter your full name to continue.",
    multipleNamesTitle: `Confirmation Required: Multiple Possible ${subject} Names Detected`,
    multipleNamesPrompt: `We identified multiple plausible ${lower} names in your document. Click the correct ${lower} name below to confirm:`,
    multipleNamesConfirmedTitle: `${subject} Name Confirmed`,
    multipleNamesError: `Multiple ${lower} names were detected. Please click or confirm the correct ${lower} name above before submitting.`,
    previewAriaLabel: `Formatted ${subject} Bio-Data Profile`,
    previewUnnamedLabel: `Unnamed ${subject}`,
    yourProfilesHeading: (count: number, unitName: string) =>
      `Your ${subject} Bio-Data Profile${count > 1 ? "s" : ""} in ${unitName}`,
  };
}
