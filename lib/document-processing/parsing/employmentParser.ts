import { EmploymentEntry } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";

const DESIGNATION_KEYWORDS = [
  "senior software engineer",
  "software engineer",
  "senior software developer",
  "software developer",
  "full stack developer",
  "frontend developer",
  "backend developer",
  "technical lead",
  "tech lead",
  "solutions architect",
  "system architect",
  "systems engineer",
  "data scientist",
  "data analyst",
  "engineering manager",
  "product manager",
  "project manager",
  "senior consultant",
  "consultant",
  "analyst",
  "associate",
  "vice president",
  "director",
  "specialist",
  "officer",
  "executive",
  "ui/ux designer",
  "graphic designer",
  "accountant",
  "professor",
  "teacher",
  "physician",
  "doctor",
  "nurse",
];

const EMPLOYER_REGEX =
  /(?:at|for|with|,)\s*([A-Z][a-zA-Z0-9\s&.]+(?:Pvt\.?\s*Ltd\.?|Ltd\.?|Inc\.?|Corp\.?|LLC|Technologies|Solutions|Services|Consulting|Bank|Hospital)[a-zA-Z0-9\s&.]*)/i;

const EXPERIENCE_DURATION_REGEX =
  /\b(\d+(?:\.\d+)?\+?\s*(?:years?|yrs?|months?))\b/i;

/**
 * Extracts structured employment / work experience entries from document text.
 */
export function parseEmployment(text: string): EmploymentEntry[] {
  const entries: EmploymentEntry[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  let inEmploymentSection = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Detect section start
    if (
      /^(?:work\s*experience|employment\s*(?:history)?|professional\s*experience|career\s*history|experience)\s*[:\-]?$/i.test(
        line
      )
    ) {
      inEmploymentSection = true;
      continue;
    }

    // Detect section exit
    if (
      inEmploymentSection &&
      /^(?:education|qualifications|personal\s*details|family|hobbies|interests|languages)\b/i.test(line)
    ) {
      inEmploymentSection = false;
    }

    // Check for explicit labels
    const labelMatch = line.match(
      /^(?:occupation|designation|job\s*title|current\s*role|current\s*company|employer)\s*[:\-]\s*(.*)$/i
    );
    const targetText = labelMatch ? labelMatch[1] : inEmploymentSection ? line : "";

    if (!targetText) continue;

    let designation = "";
    const lower = targetText.toLowerCase();

    for (const des of DESIGNATION_KEYWORDS) {
      if (lower.includes(des)) {
        designation = des.replace(/\b\w/g, (c) => c.toUpperCase());
        break;
      }
    }

    if (!designation && labelMatch) {
      designation = labelMatch[1].split(/[,;(]/)[0].trim();
    }

    // Check for company/employer
    let employer: string | undefined;
    const empMatch = targetText.match(EMPLOYER_REGEX);
    if (empMatch) {
      employer = empMatch[1].trim();
    } else {
      // Check for Company: <Name>
      const compLabelMatch = targetText.match(/(?:company|employer|organization)\s*[:\-]\s*([^\n,;(]+)/i);
      if (compLabelMatch) {
        employer = compLabelMatch[1].trim();
      }
    }

    // Check for experience duration
    let duration: string | undefined;
    const durMatch = targetText.match(EXPERIENCE_DURATION_REGEX);
    if (durMatch) {
      duration = durMatch[1].trim();
    }

    if (designation || employer) {
      entries.push({
        id: generateUUID(),
        designation: designation || "Professional",
        employer,
        duration,
      });
    }
  }

  return entries;
}
