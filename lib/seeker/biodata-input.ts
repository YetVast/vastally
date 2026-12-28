import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataSections";
import { HttpError } from "@/lib/errors";
import { generateUUID } from "@/lib/utils/uuid";
import type { NameSource, StructuredBiodata } from "@/types/biodata";

/** A profile has to fit into one database document, of at most 1 MB. */
const MAX_CHARACTERS = 300_000;
const NAME_SOURCES: NameSource[] = ["extracted", "user_entered", "user_modified", "uncertain"];

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** Reads rows with the named fields. Those without any text are left out. */
function readRows<Field extends string>(
  raw: unknown,
  fields: readonly Field[]
): Array<{ id: string } & Record<Field, string>> {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((row: Record<string, unknown> | null) => {
    const values = fields.map((field) => [field, text(row?.[field])] as const);
    if (values.every(([, value]) => !value)) return [];
    const known = Object.fromEntries(values) as Record<Field, string>;
    return [{ id: text(row?.id) || generateUUID(), ...known }];
  });
}

/**
 * Reads the biodata that a browser has sent. Only what belongs into a biodata is kept, and always
 * as text, so that nothing else can get into the database this way.
 */
export function readBiodata(raw: unknown): StructuredBiodata {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpError(400, "Invalid biodata payload.");
  }
  const sent = raw as Record<string, unknown> & Partial<StructuredBiodata>;
  const fullName = text(sent.fullName);
  const candidateNames = Array.isArray(sent.candidateNames)
    ? sent.candidateNames.map(text).filter(Boolean)
    : [];
  const biodata: StructuredBiodata = {
    fullName,
    candidateNames: candidateNames.length > 0 ? candidateNames : [fullName],
    ...normalizeBiodataSections({
      candidateDetails: readRows(sent.candidateDetails, ["label", "value"]),
      employment: readRows(sent.employment, [
        "designation",
        "employer",
        "location",
        "duration",
        "experienceYears",
      ]),
      education: readRows(sent.education, [
        "qualification",
        "specialization",
        "institution",
        "graduationYear",
      ]),
      familyDetails: readRows(sent.familyDetails, ["label", "value", "relation"]),
      contactDetails: readRows(sent.contactDetails, ["label", "value"]),
    }),
    unclassifiedFields: readRows(sent.unclassifiedFields, ["text", "section"]),
    provenance: {
      fullName: {
        status:
          NAME_SOURCES.find((source) => source === sent.provenance?.fullName?.status) ??
          "user_entered",
      },
    },
    rawExtractedText: "",
  };
  if (JSON.stringify(biodata).length > MAX_CHARACTERS) {
    throw new HttpError(413, "This biodata has too much text to be saved. Please shorten it.");
  }
  return biodata;
}
