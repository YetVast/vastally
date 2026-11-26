import { EducationEntry } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";

const DEGREE_PATTERNS = [
  /\b(?:b\.?\s*tech|bachelor\s*of\s*technology)\b/i,
  /\b(?:m\.?\s*tech|master\s*of\s*technology)\b/i,
  /\b(?:b\.?\s*e\.?|bachelor\s*of\s*engineering)\b/i,
  /\b(?:m\.?\s*e\.?|master\s*of\s*engineering)\b/i,
  /\b(?:b\.?\s*sc|bachelor\s*of\s*science)\b/i,
  /\b(?:m\.?\s*sc|master\s*of\s*science)\b/i,
  /\b(?:b\.?\s*c\.?\s*a|bachelor\s*of\s*computer\s*applications?)\b/i,
  /\b(?:m\.?\s*c\.?\s*a|master\s*of\s*computer\s*applications?)\b/i,
  /\b(?:b\.?\s*com|bachelor\s*of\s*commerce)\b/i,
  /\b(?:m\.?\s*com|master\s*of\s*commerce)\b/i,
  /\b(?:b\.?\s*a|bachelor\s*of\s*arts)\b/i,
  /\b(?:m\.?\s*a|master\s*of\s*arts)\b/i,
  /\b(?:m\.?\s*b\.?\s*a|master\s*of\s*business\s*administration)\b/i,
  /\b(?:b\.?\s*b\.?\s*a|bachelor\s*of\s*business\s*administration)\b/i,
  /\b(?:m\.?\s*b\.?\s*b\.?\s*s|doctor\s*of\s*medicine)\b/i,
  /\b(?:ph\.?\s*d|doctorate)\b/i,
  /\b(?:diploma\s*(?:in\s*[\w\s]+)?)\b/i,
  /\b(?:high\s*school|higher\s*secondary|10th|12th|hsc|ssc)\b/i,
];

const SPECIALIZATION_KEYWORDS = [
  "computer science",
  "information technology",
  "mechanical engineering",
  "electrical engineering",
  "electronics",
  "civil engineering",
  "biotechnology",
  "data science",
  "artificial intelligence",
  "finance",
  "marketing",
  "human resources",
  "commerce",
  "economics",
  "physics",
  "mathematics",
];

const INSTITUTION_REGEX =
  /(?:at|from|in|,)?\s*([A-Z][a-zA-Z\s&.]+(?:University|College|Institute|School|Academy|IIT|NIT|BITS|IIM)[a-zA-Z\s&.]*)/i;

const YEAR_REGEX = /\b(19[7-9]\d|20[0-3]\d)\b/;

/**
 * Extracts structured education history entries from document text.
 */
export function parseEducation(text: string): EducationEntry[] {
  const entries: EducationEntry[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  let inEducationSection = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Detect section start
    if (/^(?:education|qualifications?|academic\s*qualifications?|educational\s*background)\s*[:\-]?$/i.test(line)) {
      inEducationSection = true;
      continue;
    }

    // Detect section exit
    if (
      inEducationSection &&
      /^(?:work\s*experience|employment|experience|personal\s*details|family|hobbies|interests)\b/i.test(line)
    ) {
      inEducationSection = false;
    }

    // Check line for explicit label e.g., "Education: B.Tech in CS from Delhi University (2020)"
    const labelMatch = line.match(/^(?:education|qualification|degree)\s*[:\-]\s*(.*)$/i);
    const targetText = labelMatch ? labelMatch[1] : (inEducationSection ? line : "");

    if (!targetText) continue;

    // Check for recognized degree
    let qualification = "";
    for (const pattern of DEGREE_PATTERNS) {
      const match = targetText.match(pattern);
      if (match) {
        qualification = match[0].trim();
        break;
      }
    }

    if (!qualification && !labelMatch) {
      continue;
    }

    if (!qualification && labelMatch) {
      // Split by comma / semicolon if qualification is a general phrase
      qualification = labelMatch[1].split(/[,;(]/)[0].trim();
    }

    // Extract institution
    let institution: string | undefined;
    const instMatch = targetText.match(INSTITUTION_REGEX);
    if (instMatch) {
      institution = instMatch[1].trim();
    }

    // Extract year
    let graduationYear: string | undefined;
    const yearMatch = targetText.match(YEAR_REGEX);
    if (yearMatch) {
      graduationYear = yearMatch[1];
    }

    // Extract specialization
    let specialization: string | undefined;
    const lower = targetText.toLowerCase();
    for (const spec of SPECIALIZATION_KEYWORDS) {
      if (lower.includes(spec)) {
        specialization = spec.replace(/\b\w/g, (c) => c.toUpperCase());
        break;
      }
    }

    if (qualification) {
      entries.push({
        id: generateUUID(),
        qualification,
        institution,
        graduationYear,
        specialization,
      });
    }
  }

  return entries;
}
