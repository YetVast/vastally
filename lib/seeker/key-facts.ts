import type { CandidateProfileCardDto } from "@/types/alliance";

export interface KeyFact {
  kind: "job" | "education" | "place" | "background";
  text: string;
}

/** Full years since a birth month such as "1991-12", or `null` when the month is not known. */
export function getAge(birthYearMonthKey: string, now = new Date()): number | null {
  const [year, month] = birthYearMonthKey.split("-").map(Number);
  if (!year || !month) return null;
  // In world time, so that the server and the browser agree.
  const age = now.getUTCFullYear() - year - (now.getUTCMonth() + 1 < month ? 1 : 0);
  return age >= 0 && age < 120 ? age : null;
}

const join = (parts: Array<string | undefined>, separator: string) =>
  parts
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(separator);

/** What a family wants to know first about a candidate, in one short line each. */
export function listKeyFacts(profile: CandidateProfileCardDto): KeyFact[] {
  const find = (label: RegExp) =>
    profile.candidateDetails.find((row) => row.value.trim() && label.test(row.label.trim()))?.value;
  const job = profile.employment.find((entry) => entry.designation || entry.employer);
  const degree = profile.education.find((entry) => entry.qualification || entry.institution);
  const facts: KeyFact[] = [
    {
      kind: "job",
      text: join([job?.designation, job?.employer], ", ") || find(/^(occupation|profession)/i) || "",
    },
    {
      kind: "education",
      text:
        join([degree?.qualification, degree?.specialization], ", ") ||
        degree?.institution ||
        find(/^(education|qualification)/i) ||
        "",
    },
    {
      kind: "place",
      text:
        find(/^((current|present) )?(city|location|residence)|^(living|residing|settled) in/i) ||
        job?.location ||
        find(/^native/i) ||
        "",
    },
    {
      kind: "background",
      text: join([find(/^height/i), find(/^religion/i), find(/^(caste|community)/i)], " · "),
    },
  ];
  return facts.filter((fact) => fact.text.trim());
}
