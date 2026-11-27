import { CandidateGender, SeekerGender, SeekerSelection } from "@/types/seeker";

export interface SeekerCandidateIdentity {
  selection: SeekerSelection;
  preferenceLabel: "Looking for Bride" | "Looking for Groom";
  seekerGender: SeekerGender;
  seekerGenderLabel: "Male" | "Female";
  seekerIdentity: "Groom" | "Bride";
  candidateGender: CandidateGender;
  candidateGenderLabel: "Female" | "Male";
  candidateIdentity: "Bride" | "Groom";
  namePromptLabel: "Enter Bride's Name" | "Enter Groom's Name";
  namePlaceholder: string;
  uploadHeading: "Upload Bride's Biodata" | "Upload Groom's Biodata";
  uploadInstructions: string;
  selectionDescription: string;
}

/**
 * Canonical mapping between the authenticated Seeker's preference and the
 * opposite-gender Candidate whose biodata is being submitted.
 *
 * - Looking for Bride: Seeker is Male (Groom); Candidate is Female (Bride).
 * - Looking for Groom: Seeker is Female (Bride); Candidate is Male (Groom).
 */
export function resolveSeekerCandidateIdentity(
  selection: SeekerSelection
): SeekerCandidateIdentity {
  if (selection === "LOOKING_FOR_BRIDE") {
    return {
      selection: "LOOKING_FOR_BRIDE",
      preferenceLabel: "Looking for Bride",
      seekerGender: "MALE",
      seekerGenderLabel: "Male",
      seekerIdentity: "Groom",
      candidateGender: "FEMALE",
      candidateGenderLabel: "Female",
      candidateIdentity: "Bride",
      namePromptLabel: "Enter Bride's Name",
      namePlaceholder: "Enter bride candidate's full name...",
      uploadHeading: "Upload Bride's Biodata",
      uploadInstructions: "Upload the bride candidate's biodata (PDF or images).",
      selectionDescription:
        "You are the Groom (Male). Enter the Bride's name and upload the bride candidate's biodata.",
    };
  }

  return {
    selection: "LOOKING_FOR_GROOM",
    preferenceLabel: "Looking for Groom",
    seekerGender: "FEMALE",
    seekerGenderLabel: "Female",
    seekerIdentity: "Bride",
    candidateGender: "MALE",
    candidateGenderLabel: "Male",
    candidateIdentity: "Groom",
    namePromptLabel: "Enter Groom's Name",
    namePlaceholder: "Enter groom candidate's full name...",
    uploadHeading: "Upload Groom's Biodata",
    uploadInstructions: "Upload the groom candidate's biodata (PDF or images).",
    selectionDescription:
      "You are the Bride (Female). Enter the Groom's name and upload the groom candidate's biodata.",
  };
}
