import { isCandidateNameLabel } from "../mapping/detailLabels";

export interface BiodataSegment {
  text: string;
  warnings: string[];
}

const DIVIDER = /^(?:[=\-*_]{4,}|#{3,})$/;
const PAGE_MARKER = /^---\s*Page\s*\d+\s*---$/i;
const TITLE =
  /^(?:(?:personal|marriage|matrimonial|candidate|bride(?:'s)?|groom(?:'s)?)\s+)?bio[\s-]*data(?:\s+(?:form|format|profile))?$/i;
const LABELLED_LINE = /^(\p{L}[\p{L}\p{N} '/&().-]{0,44}?)\s*(?::|=|\s-\s)\s*(\S.*)$/u;
/** What a biodata says about the candidate, and not about a father, sister or reference. */
const CANDIDATE_ONLY_LABEL =
  /^(?:dob|date of birth|birth ?date.*|birth ?time|time of birth|birth ?place|place of birth|height|complexion|religion.*|(?:sub-? ?)?caste|community|goth?ram?|rashi|rasi|star|nakshatra|gender|sex)$/;

/** Part of a document that may be a biodata of its own, or go on with the one before. */
class Part {
  readonly lines: string[] = [];
  readonly labels = new Set<string>();
  readonly names = new Set<string>();
  hasTitle = false;
  /** A plain "Name:" can also be somebody in the family. */
  private hasNameLabel = false;
  private contentLines = 0;

  add(line: string): void {
    this.lines.push(line);
    const text = line.trim();
    if (!/[\p{L}\p{N}]/u.test(text) || PAGE_MARKER.test(text)) return;
    this.contentLines++;
    if (isTitle(text)) this.hasTitle = true;
    const [, label, value] = text.match(LABELLED_LINE) ?? [];
    if (!label) return;
    const key = label.toLowerCase().replace(/\s+/g, " ");
    this.labels.add(key);
    if (isCandidateNameLabel(key) || (key === "name" && this.names.size === 0)) {
      this.names.add(value.toLowerCase().replace(/\s+/g, " ").trim());
      if (key !== "name") this.hasNameLabel = true;
    }
  }

  append(other: Part): void {
    other.lines.forEach((line) => this.add(line));
  }

  /** A title or a name by itself belongs to what comes after it. */
  get isHeading(): boolean {
    return this.contentLines < 2;
  }

  /** Whether `next` is about somebody else. */
  isFollowedByAnotherPerson(next: Part): boolean {
    const repeated = [...next.labels].filter((label) => this.labels.has(label));
    const isAnotherCandidate =
      repeated.filter((label) => CANDIDATE_ONLY_LABEL.test(label)).length >= 2;
    if (this.names.size > 0 && next.names.size > 0) {
      if ([...next.names].some((name) => this.names.has(name))) return false;
      return isAnotherCandidate || (this.hasNameLabel && next.hasNameLabel);
    }
    if (isAnotherCandidate) return true;
    const haveNoLabels = this.labels.size + next.labels.size === 0;
    return next.hasTitle && (repeated.length >= 2 || (this.hasTitle && haveNoLabels));
  }
}

function isTitle(line: string): boolean {
  return TITLE.test(line.replace(/^[*=\-~_|:\s]+|[*=\-~_|:\s]+$/g, ""));
}

function startsPart(line: string): boolean {
  const label = line.match(LABELLED_LINE)?.[1].toLowerCase().replace(/\s+/g, " ");
  return isTitle(line) || label === "name" || (!!label && isCandidateNameLabel(label));
}

/**
 * Separates the biodatas in one document. A document is only cut where somebody else's biodata
 * begins: the pages, sections and family members of one candidate stay together.
 */
export function splitMultipleBiodatas(rawText: string): BiodataSegment[] {
  const parts = [new Part()];
  for (const line of rawText.trim().split(/\r\n|\r|\n/)) {
    const text = line.trim();
    const isDivider = DIVIDER.test(text);
    if (isDivider || startsPart(text)) parts.push(new Part());
    if (!isDivider) parts[parts.length - 1].add(line);
  }

  const people: Part[] = [];
  let heading: Part | null = null;
  for (const [index, part] of parts.entries()) {
    const next: Part = heading ?? new Part();
    next.append(part);
    heading = null;
    const current = people.at(-1);
    if (next.isHeading && index < parts.length - 1) heading = next;
    else if (current && (next.isHeading || !current.isFollowedByAnotherPerson(next))) {
      current.append(next);
    } else people.push(next);
  }

  return people
    .map((person) => ({
      text: person.lines.join("\n").trim(),
      warnings:
        person.names.size > 1
          ? ["More than one candidate name was found here. Please check whose biodata this is."]
          : [],
    }))
    .filter((segment) => segment.text);
}
