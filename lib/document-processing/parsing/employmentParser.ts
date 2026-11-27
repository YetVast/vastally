import { EmploymentEntry } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";
import { ParsedDocumentStructure, parseSectionBlocks } from "./sectionParser";

const COMPANY_INDICATOR_REGEX =
  /\b(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|plc|technologies|technology|solutions|services|consulting|consultancy|systems|software|infotech|labs|studio|studios|enterprises|industries|group|bank|hospital|clinic|university|college|institute|school|foundation|associates|partners|ventures|india|global|international|networks|media|analytics|digital)\b/i;

const LEGAL_SUFFIX_ONLY_REGEX =
  /^(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|plc|co\.?)$/i;

const DEPARTMENT_OR_FUNCTION_REGEX =
  /^(?:engineering|sales(?:\s*(?:&|and)\s*marketing)?|marketing|operations|finance|human\s*resources|hr|product(?:\s*management)?|design|analytics|technology|it|support|research|administration|admin|consulting)$/i;

const EXPERIENCE_DURATION_REGEX =
  /\b(\d+(?:\.\d+)?\+?\s*(?:years?|yrs?|months?)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)?\.?\s*(?:19|20)\d{2}\s*[-–to]+\s*(?:present|current|till\s*date|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)?\.?\s*(?:19|20)\d{2}))\b/i;

const PRIMARY_EMPLOYMENT_LABELS = new Set([
  "occupation",
  "designation",
  "job title",
  "role",
  "current role",
  "position",
  "profession",
  "work",
  "job",
  "previous role",
  "past role",
  "employment",
  "work experience",
]);

const EMPLOYER_LABELS = new Set([
  "company",
  "employer",
  "organization",
  "organisation",
  "current company",
  "current employer",
  "previous company",
  "previous employer",
  "firm",
  "workplace",
]);

const WORK_LOCATION_LABELS = new Set([
  "work location",
  "office location",
  "job location",
  "posting location",
]);

const DURATION_LABELS = new Set([
  "experience",
  "work experience",
  "total experience",
  "duration",
  "tenure",
]);

function normalizeCompanyCasing(company: string): string {
  return company
    .replace(/\bprivate\b/g, "Private")
    .replace(/\blimited\b/g, "Limited")
    .replace(/\bpvt\b/g, "Pvt")
    .replace(/\bltd\b/g, "Ltd")
    .replace(/\binc\b/g, "Inc")
    .replace(/\bcorp\b/g, "Corp")
    .replace(/\bllc\b/g, "LLC")
    .replace(/\bllp\b/g, "LLP")
    .replace(/\btechnologies\b/g, "Technologies")
    .replace(/\bsolutions\b/g, "Solutions")
    .replace(/\bservices\b/g, "Services")
    .trim();
}

function stripDurationFromText(input: string): { cleaned: string; duration?: string } {
  // Check parenthetical duration first e.g. "(2022 - Present)" or "(4 years)"
  const parenDurMatch = input.match(/\(([^)]+)\)\s*$/);
  if (parenDurMatch && EXPERIENCE_DURATION_REGEX.test(parenDurMatch[1])) {
    return {
      cleaned: input.slice(0, parenDurMatch.index).replace(/[,\s]+$/g, "").trim(),
      duration: parenDurMatch[1].trim(),
    };
  }

  const durMatch = input.match(EXPERIENCE_DURATION_REGEX);
  if (durMatch && durMatch[1]) {
    const cleaned = input
      .replace(durMatch[0], "")
      .replace(/\(\s*\)/g, "")
      .replace(/[,\s]+$/g, "")
      .trim();
    return {
      cleaned,
      duration: durMatch[1].trim(),
    };
  }

  return { cleaned: input.trim() };
}

function splitCompanyAndLocation(companyAndRest: string): { employer?: string; location?: string } {
  const parts = companyAndRest
    .split(/\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) return {};
  if (parts.length === 1) {
    return { employer: normalizeCompanyCasing(parts[0]) };
  }

  // Combine legal suffix split across a comma (e.g., "Acme Corp, Inc., New York")
  let companyParts = [parts[0]];
  let locationStartIndex = 1;

  if (parts[1] && LEGAL_SUFFIX_ONLY_REGEX.test(parts[1])) {
    companyParts.push(parts[1]);
    locationStartIndex = 2;
  }

  const employer = normalizeCompanyCasing(companyParts.join(", "));
  const remaining = parts.slice(locationStartIndex);
  const location = remaining.length > 0 ? remaining.join(", ") : undefined;

  return { employer, location };
}

/**
 * Parses a single employment string (which may contain designation, employer, location, duration)
 * without truncating job titles or misinterpreting commas.
 */
export function parseSingleEmploymentSegment(
  rawSegment: string,
  sourceOrder?: number
): EmploymentEntry | null {
  const trimmed = rawSegment.trim();
  if (!trimmed) return null;

  const { cleaned: withoutDuration, duration } = stripDurationFromText(trimmed);
  const text = withoutDuration || trimmed;

  // 1. Explicit inline sub-labels: "Designation: X, Company: Y, Location: Z"
  const inlineDes = text.match(/(?:designation|role|title)\s*[:\-]\s*([^,;\n]+)/i);
  const inlineComp = text.match(/(?:company|employer|organization|organisation)\s*[:\-]\s*([^,;\n]+)/i);
  const inlineLoc = text.match(/(?:location|city)\s*[:\-]\s*([^\n;]+)/i);
  if (inlineDes || inlineComp) {
    return {
      id: generateUUID(),
      designation: inlineDes ? inlineDes[1].trim() : "Professional",
      employer: inlineComp ? normalizeCompanyCasing(inlineComp[1].trim()) : undefined,
      location: inlineLoc ? inlineLoc[1].trim() : undefined,
      duration,
      sourceOrder,
    };
  }

  // 2. Explicit connector: "<Full Designation> at/with/for <Company[, Location]>"
  const connectorMatch = text.match(/^(.+?)\s+(?:at|with|for)\s+(.+)$/i);
  if (connectorMatch && connectorMatch[1] && connectorMatch[2]) {
    const designation = connectorMatch[1].replace(/[,\s]+$/g, "").trim();
    const { employer, location } = splitCompanyAndLocation(connectorMatch[2].trim());
    return {
      id: generateUUID(),
      designation,
      employer,
      location,
      duration,
      sourceOrder,
    };
  }

  // 3. Comma-separated structure
  const parts = text
    .split(/\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 1) {
    return {
      id: generateUUID(),
      designation: parts[0],
      duration,
      sourceOrder,
    };
  }

  if (parts.length === 2) {
    const second = parts[1];
    const inLocationMatch = second.match(/^in\s+(.+)$/i);
    if (inLocationMatch) {
      return {
        id: generateUUID(),
        designation: parts[0],
        location: inLocationMatch[1].trim(),
        duration,
        sourceOrder,
      };
    }
    return {
      id: generateUUID(),
      designation: parts[0],
      employer: normalizeCompanyCasing(second),
      duration,
      sourceOrder,
    };
  }

  let companyIndex = 1;
  if (
    parts.length >= 3 &&
    DEPARTMENT_OR_FUNCTION_REGEX.test(parts[1]) &&
    !COMPANY_INDICATOR_REGEX.test(parts[1])
  ) {
    companyIndex = 2;
  } else {
    const explicitCompanyIdx = parts.findIndex(
      (p, idx) => idx >= 1 && COMPANY_INDICATOR_REGEX.test(p)
    );
    if (explicitCompanyIdx > 1 && !COMPANY_INDICATOR_REGEX.test(parts[1])) {
      if (parts[1].split(/\s+/).length <= 3) {
        companyIndex = explicitCompanyIdx;
      }
    }
  }

  const designation = parts.slice(0, companyIndex).join(", ");
  const { employer, location } = splitCompanyAndLocation(parts.slice(companyIndex).join(", "));

  return {
    id: generateUUID(),
    designation,
    employer,
    location,
    duration,
    sourceOrder,
  };
}

/**
 * Extracts structured employment / work experience entries from parsed document sections.
 */
export function parseEmploymentFromStructure(
  text: string,
  structure?: ParsedDocumentStructure
): EmploymentEntry[] {
  const docStructure = structure || parseSectionBlocks(text);
  const entries: EmploymentEntry[] = [];

  for (const item of docStructure.items) {
    if (item.kind === "label_value") {
      if (PRIMARY_EMPLOYMENT_LABELS.has(item.normalizedLabel)) {
        const segments = item.value
          .split(/\s*[;|]\s*/)
          .map((s) => s.trim())
          .filter(Boolean);

        let parsedAny = false;
        for (const seg of segments) {
          const entry = parseSingleEmploymentSegment(seg, item.sourceOrder);
          if (entry) {
            entries.push(entry);
            parsedAny = true;
          }
        }
        if (parsedAny) {
          item.consumed = true;
        }
        continue;
      }

      if (EMPLOYER_LABELS.has(item.normalizedLabel)) {
        const { employer, location } = splitCompanyAndLocation(item.value);
        const last = entries[entries.length - 1];
        if (last && !last.employer) {
          last.employer = employer;
          if (location && !last.location) {
            last.location = location;
          }
        } else if (employer) {
          entries.push({
            id: generateUUID(),
            designation: "Professional",
            employer,
            location,
            sourceOrder: item.sourceOrder,
          });
        }
        item.consumed = true;
        continue;
      }

      if (
        WORK_LOCATION_LABELS.has(item.normalizedLabel) ||
        (item.section === "employment" && item.normalizedLabel === "location")
      ) {
        const last = entries[entries.length - 1];
        if (last && !last.location) {
          last.location = item.value.trim();
          item.consumed = true;
          continue;
        }
      }

      if (DURATION_LABELS.has(item.normalizedLabel)) {
        const last = entries[entries.length - 1];
        const val = item.value.trim();
        if (last && !last.duration) {
          last.duration = val;
          item.consumed = true;
          continue;
        }
        if (item.section === "employment" && val) {
          const parsed = parseSingleEmploymentSegment(val, item.sourceOrder);
          if (parsed && parsed.designation !== val) {
            entries.push(parsed);
            item.consumed = true;
            continue;
          }
        }
      }

      continue;
    }

    if (item.kind === "text_line" && item.section === "employment") {
      const segments = item.text
        .split(/\s*[;|]\s*/)
        .map((s) => s.trim())
        .filter(Boolean);

      for (const seg of segments) {
        const entry = parseSingleEmploymentSegment(seg, item.sourceOrder);
        if (entry) {
          entries.push(entry);
          item.consumed = true;
        }
      }
    }
  }

  return entries;
}

/**
 * Extracts structured employment / work experience entries from raw document text.
 */
export function parseEmployment(text: string): EmploymentEntry[] {
  return parseEmploymentFromStructure(text);
}
