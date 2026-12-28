import type { EducationEntry } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";
import type { DocumentItem } from "./sectionParser";

const DEGREES: RegExp[] = [
  /\b(?:b\.?\s*tech|bachelor\s*of\s*technology)\b/i,
  /\b(?:m\.?\s*tech|master\s*of\s*technology)\b/i,
  /\b(?:b\.?\s*e\.?|bachelor\s*of\s*engineering)\b/i,
  /\b(?:m\.?\s*e\.?|master\s*of\s*engineering)\b/i,
  /\b(?:b\.?\s*sc\.?|bachelor\s*of\s*science)\b/i,
  /\b(?:m\.?\s*sc\.?|master\s*of\s*science)\b/i,
  /\b(?:b\.?\s*c\.?\s*a\.?|bachelor\s*of\s*computer\s*applications?)\b/i,
  /\b(?:m\.?\s*c\.?\s*a\.?|master\s*of\s*computer\s*applications?)\b/i,
  /\b(?:b\.?\s*com\.?|bachelor\s*of\s*commerce)\b/i,
  /\b(?:m\.?\s*com\.?|master\s*of\s*commerce)\b/i,
  /\b(?:m\.?\s*b\.?\s*a\.?|master\s*of\s*business\s*administration)\b/i,
  /\b(?:b\.?\s*b\.?\s*a\.?|bachelor\s*of\s*business\s*administration)\b/i,
  /\b(?:b\.?\s*arch\.?|bachelor\s*of\s*architecture)\b/i,
  /\b(?:m\.?\s*arch\.?|master\s*of\s*architecture)\b/i,
  /\b(?:b\.?\s*pharm\.?|bachelor\s*of\s*pharmacy)\b/i,
  /\b(?:m\.?\s*pharm\.?|master\s*of\s*pharmacy)\b/i,
  /\b(?:b\.?\s*ed\.?|bachelor\s*of\s*education)\b/i,
  /\b(?:m\.?\s*ed\.?|master\s*of\s*education)\b/i,
  /\b(?:m\.?\s*b\.?\s*b\.?\s*s\.?|b\.?\s*d\.?\s*s\.?|m\.?\s*d\.?\s*s\.?|doctor\s*of\s*medicine)\b/i,
  /\b(?:ph\.?\s*d\.?|doctorate)\b/i,
  /\b(?:l\.?\s*l\.?\s*b\.?|l\.?\s*l\.?\s*m\.?|pgdm|post\s*graduate\s*diploma)\b/i,
  /\b(?:bachelor\s+of\s+[a-zA-Z\s]+|master\s+of\s+[a-zA-Z\s]+)\b/i,
  // In capitals only, because "ma" and "ba" are also other words.
  /\b(?:B\.?A\.?|M\.?A\.?|B\.?S\.?|M\.?S\.?|C\.?A\.?|M\.?D\.?)\b/,
  /\b(?:diploma(?:\s+in\s+[\w\s&]+)?)\b/i,
  /\b(?:high\s*school|higher\s*secondary|senior\s*secondary|secondary\s*school|10th|12th|hsc|ssc|intermediate)\b/i,
];

const SUBJECTS = [
  "computer science and engineering",
  "computer science",
  "information technology",
  "electronics and communication",
  "mechanical engineering",
  "electrical engineering",
  "electronics",
  "civil engineering",
  "biotechnology",
  "data science",
  "artificial intelligence",
  "machine learning",
  "finance",
  "marketing",
  "human resources",
  "commerce",
  "economics",
  "physics",
  "mathematics",
  "chemistry",
];

const INSTITUTION =
  "((?:[A-Z0-9][A-Za-z0-9\\s&.'\\-]*?\\s+)?(?:University|College|Institute(?:\\s+of\\s+[A-Za-z\\s&]+)?|School|Academy|IIT|NIT|BITS|IIM|IIIT|ISB|XLRI)(?:\\s+[A-Za-z0-9.'\\-]+)*)(?=\\s*(?:,|;|\\(|\\b(?:19|20)\\d{2}\\b|$))";
const INSTITUTION_AFTER_FROM = new RegExp(`\\b(?:from|at)\\s+${INSTITUTION}`, "i");
const INSTITUTION_AFTER_COMMA = new RegExp(`(?:^|,)\\s*${INSTITUTION}`, "i");

const YEAR = /\b(19[6-9]\d|20[0-3]\d)\b/;

const EDUCATION_LABEL =
  /^(?:education|educational qualifications?|(?:highest )?qualification|qualifications|degree|academic qualifications?)$/;

/** Labels that add to the degree above them. */
const DETAIL_LABELS: Array<["specialization" | "institution" | "graduationYear", RegExp]> = [
  ["specialization", /^(?:specialization|major|stream|branch|field\s*of\s*study)$/],
  ["institution", /^(?:institution|university|college|school|institute)$/],
  ["graduationYear", /^(?:graduation\s*year|year\s*of\s*passing|passing\s*year|year)$/],
];

function findInstitution(text: string): string | undefined {
  const match = text.match(INSTITUTION_AFTER_FROM) ?? text.match(INSTITUTION_AFTER_COMMA);
  return match?.[1].replace(/^[,\s]+|[,\s]+$/g, "");
}

function findSpecialization(text: string, qualification: string): string | undefined {
  // "BTech (Computer Science)", but not a year or a mark between the brackets.
  for (const [, brackets] of text.matchAll(/\(([^()]{2,80})\)/g)) {
    const inner = brackets.trim();
    const isYearOrMark =
      /^\d{4}(?:\s*[-–]\s*\d{2,4})?$/.test(inner) ||
      /^(?:cgpa|gpa|percentage|grade|honou?rs|distinction|first\s*class|\d)/i.test(inner);
    if (inner && !isYearOrMark) return inner;
  }
  const subject = text
    .replace(qualification, " ")
    .match(
      /\bin\s+([A-Za-z][A-Za-z0-9\s&/-]{1,60}?)(?=\s+(?:from|at|\b(?:19|20)\d{2}\b)|[,;(]|$)/i
    )?.[1]
    .trim();
  if (subject && !findInstitution(subject)) return subject;

  const lower = text.toLowerCase();
  return SUBJECTS.find((name) => lower.includes(name))?.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Reads one degree. Behind an education label, text without a known degree counts as well. */
function parseDegree(text: string, isLabelled: boolean): EducationEntry | null {
  const degree = DEGREES.map((pattern) => text.match(pattern)?.[0]).find(Boolean);
  const qualification = (degree ?? (isLabelled ? text.split(/[,;(]/)[0] : "")).trim();
  if (!qualification) return null;
  return {
    id: generateUUID(),
    qualification,
    institution: findInstitution(text),
    graduationYear: text.match(YEAR)?.[1],
    specialization: findSpecialization(text, qualification),
  };
}

/** Collects the degrees in a document, and marks the statements that it has used. */
export function parseEducation(items: DocumentItem[]): EducationEntry[] {
  const entries: EducationEntry[] = [];
  for (const item of items) {
    const isLabelled = EDUCATION_LABEL.test(item.key);
    if (isLabelled || (!item.label && item.section === "education")) {
      const degrees = item.text
        .split(/[;|]/)
        .flatMap((part) => parseDegree(part.trim(), isLabelled) ?? []);
      entries.push(...degrees);
      if (degrees.length > 0) item.isUsed = true;
      continue;
    }
    const last = entries.at(-1);
    const field =
      item.section === "education" &&
      DETAIL_LABELS.find(([, pattern]) => pattern.test(item.key))?.[0];
    if (last && field && !last[field]) {
      last[field] = (field === "graduationYear" && item.text.match(YEAR)?.[1]) || item.text;
      item.isUsed = true;
    }
  }
  return entries;
}
