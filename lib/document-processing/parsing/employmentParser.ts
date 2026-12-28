import type { EmploymentEntry } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";
import type { DocumentItem } from "./sectionParser";

const COMPANY_HINT =
  /\b(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|plc|technologies|technology|solutions|services|consulting|consultancy|systems|software|infotech|labs|studio|studios|enterprises|industries|group|bank|hospital|clinic|university|college|institute|school|foundation|associates|partners|ventures|india|global|international|networks|media|analytics|digital)\b/i;

const LEGAL_SUFFIX =
  /^(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|plc|co\.?)$/i;

/** "Vice President, Engineering, Acme": the middle part is not the company. */
const DEPARTMENT =
  /^(?:engineering|sales(?:\s*(?:&|and)\s*marketing)?|marketing|operations|finance|human\s*resources|hr|product(?:\s*management)?|design|analytics|technology|it|support|research|administration|admin|consulting)$/i;

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)?\\.?\\s*(?:19|20)\\d{2}";
const DURATION = new RegExp(
  `\\b(\\d+(?:\\.\\d+)?\\+?\\s*(?:years?|yrs?|months?)|${MONTH}\\s*[-–to]+\\s*(?:present|current|till\\s*date|${MONTH}))\\b`,
  "i"
);

const ROLE_LABEL =
  /^(?:occupation|designation|job title|role|current role|position|profession|work|job|previous role|past role|employment|work experience)$/;
const EMPLOYER_LABEL =
  /^(?:(?:(?:current|previous) )?(?:company|employer)|organi[sz]ation|firm|workplace)$/;
const WORK_LOCATION_LABEL = /^(?:work|office|job|posting) location$/;
const DURATION_LABEL = /^(?:(?:total )?experience|duration|tenure)$/;

const COMPANY_WORDS =
  /\b(?:private|limited|pvt|ltd|inc|corp|llc|llp|technologies|solutions|services)\b/g;

function tidyCompany(name: string): string {
  return name
    .replace(COMPANY_WORDS, (word) =>
      word.startsWith("ll") ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)
    )
    .trim();
}

const splitAtCommas = (text: string): string[] =>
  text
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

function splitDuration(text: string): { rest: string; duration?: string } {
  const atEnd = text.match(/\(([^)]+)\)\s*$/);
  const brackets = atEnd && DURATION.test(atEnd[1]) ? atEnd : null;
  const match = brackets ?? text.match(DURATION);
  if (!match) return { rest: text };
  const rest = brackets
    ? text.slice(0, brackets.index)
    : text.replace(match[0], "").replace(/\(\s*\)/g, "");
  return { rest: rest.replace(/[,\s]+$/, "").trim() || text, duration: match[1].trim() };
}

function splitCompanyAndLocation(parts: string[]): Pick<EmploymentEntry, "employer" | "location"> {
  if (parts.length === 0) return {};
  // The comma in "Acme Corp, Inc., New York" does not separate the place yet.
  const companyParts = parts[1] && LEGAL_SUFFIX.test(parts[1]) ? 2 : 1;
  return {
    employer: tidyCompany(parts.slice(0, companyParts).join(", ")),
    location: parts.slice(companyParts).join(", ") || undefined,
  };
}

/** Reads a text such as "Senior Engineer, Acme Technologies, Pune (2019 - Present)". */
function parseJob(raw: string): EmploymentEntry | null {
  if (!raw) return null;
  const { rest: text, duration } = splitDuration(raw);
  const entry = (job: Omit<EmploymentEntry, "id" | "duration">): EmploymentEntry => ({
    id: generateUUID(),
    ...job,
    duration,
  });

  const role = text.match(/(?:designation|role|title)\s*[:-]\s*([^,;]+)/i)?.[1];
  const company = text.match(/(?:company|employer|organi[sz]ation)\s*[:-]\s*([^,;]+)/i)?.[1];
  if (role || company) {
    return entry({
      designation: role?.trim() ?? "Professional",
      employer: company && tidyCompany(company),
      location: text.match(/(?:location|city)\s*[:-]\s*([^;]+)/i)?.[1].trim(),
    });
  }

  const connected = text.match(/^(.+?)\s+(?:at|with|for)\s+(.+)$/i);
  if (connected) {
    return entry({
      designation: connected[1].replace(/[,\s]+$/, ""),
      ...splitCompanyAndLocation(splitAtCommas(connected[2])),
    });
  }

  const parts = splitAtCommas(text);
  if (parts.length === 0) return null;
  if (parts.length <= 2) {
    const location = parts[1]?.match(/^in\s+(.+)$/i)?.[1];
    return entry({
      designation: parts[0],
      ...(location ? { location } : { employer: parts[1] && tidyCompany(parts[1]) }),
    });
  }

  let companyIndex = 1;
  if (!COMPANY_HINT.test(parts[1])) {
    const hinted = parts.findIndex((part, index) => index > 1 && COMPANY_HINT.test(part));
    if (DEPARTMENT.test(parts[1])) companyIndex = 2;
    else if (hinted > 1 && parts[1].split(/\s+/).length <= 3) companyIndex = hinted;
  }
  return entry({
    designation: parts.slice(0, companyIndex).join(", "),
    ...splitCompanyAndLocation(parts.slice(companyIndex)),
  });
}

/** Collects the jobs in a document, and marks the statements that it has used. */
export function parseEmployment(items: DocumentItem[]): EmploymentEntry[] {
  const jobs: EmploymentEntry[] = [];
  for (const item of items) {
    const { key, text, section } = item;
    const last = jobs.at(-1);
    if (ROLE_LABEL.test(key) || (!item.label && section === "employment")) {
      const found = text.split(/[;|]/).flatMap((part) => parseJob(part.trim()) ?? []);
      jobs.push(...found);
      if (found.length > 0) item.isUsed = true;
    } else if (EMPLOYER_LABEL.test(key)) {
      const { employer, location } = splitCompanyAndLocation(splitAtCommas(text));
      if (last && !last.employer) {
        last.employer = employer;
        last.location ||= location;
      } else if (employer) {
        jobs.push({ id: generateUUID(), designation: "Professional", employer, location });
      }
      item.isUsed = true;
    } else if (
      WORK_LOCATION_LABEL.test(key) ||
      (section === "employment" && key === "location")
    ) {
      if (!last || last.location) continue;
      last.location = text;
      item.isUsed = true;
    } else if (DURATION_LABEL.test(key)) {
      if (last && !last.duration) {
        last.duration = text;
        item.isUsed = true;
      } else if (section === "employment") {
        const job = parseJob(text);
        if (!job || job.designation === text) continue;
        jobs.push(job);
        item.isUsed = true;
      }
    }
  }
  return jobs;
}
