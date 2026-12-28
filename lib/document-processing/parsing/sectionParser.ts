import { isContactDetailLabel } from "../mapping/detailLabels";
import { normalizeLinePunctuation, stripLineDecorations } from "../normalization/textNormalizer";
import { isDocumentHeading, isDocumentTitle } from "../validation/nameValidator";

export type BiodataSectionType =
  | "header"
  | "personal"
  | "education"
  | "employment"
  | "horoscope"
  | "family"
  | "contact"
  | "about"
  | "additional"
  | "custom";

/** One statement of a document: "Height: 5 ft 4 in", or a line without a label. */
export interface DocumentItem {
  label?: string;
  /** The label in lower case; empty for a line without one. */
  key: string;
  text: string;
  section: BiodataSectionType;
  sectionTitle: string;
  /** Set by the parser that has made use of it. */
  isUsed: boolean;
}

const SECTION_HEADINGS: Array<[BiodataSectionType, RegExp]> = [
  [
    "personal",
    /^(?:personal\s*(?:details|information|info|profile|data)|basic\s*(?:details|information|info)|candidate\s*(?:details|information)|general\s*information|physical\s*attributes)$/i,
  ],
  [
    "education",
    /^(?:education(?:al)?\s*(?:details|qualifications?|background|history)?|academic\s*(?:qualifications?|background|details)|qualifications?)$/i,
  ],
  [
    "employment",
    /^(?:work\s*experience|employment\s*(?:details|history|record)?|professional\s*(?:experience|details|background)|career\s*(?:history|details)|occupation(?:\s*details)?|job\s*details|experience)$/i,
  ],
  [
    "horoscope",
    /^(?:horoscope(?:\s*details)?|astrolog(?:y|ical)\s*details|kundli\s*details|birth\s*details|rashi\s*(?:&|and)\s*star)$/i,
  ],
  ["family", /^(?:family\s*(?:background|details|information|info|members)|about\s*family)$/i],
  [
    "contact",
    /^(?:contact\s*(?:details|information|info)|communication\s*details|address\s*(?:&|and)\s*contact)$/i,
  ],
  [
    "about",
    /^(?:about\s*(?:candidate|me|myself)|personal\s*description|profile\s*summary|candidate\s*summary|introduction|summary)$/i,
  ],
  [
    "additional",
    /^(?:additional\s*(?:details|information)|other\s*(?:details|information)|hobbies\s*(?:&|and)\s*interests|interests\s*(?:&|and)\s*hobbies|lifestyle\s*(?:&|and)\s*interests)$/i,
  ],
];

/** Labels whose value fits on one line, so that the next line is something else. */
const ONE_LINE_LABELS =
  "full\\s*name|candidate\\s*name|applicant\\s*name|name|dob|date\\s*of\\s*birth|birth\\s*date(?:\\s*(?:&|and)\\s*time)?|birth\\s*time|time\\s*of\\s*birth|tob|birth\\s*place|birthplace|place\\s*of\\s*birth|pob|age|gender|sex|marital\\s*status|height|complexion|salary|annual\\s*(?:salary|income)|income|package|ctc|nationality|citizenship|religion(?:\\s*[/&]\\s*(?:caste|community|sub-?caste))?|caste|community|sub-?caste|phone(?:\\s*(?:no\\.?|number))?|mobile(?:\\s*(?:no\\.?|number))?|contact(?:\\s*(?:no\\.?|numbers?))?|tel|e-?mail|rashi|rasi|zodiac|star|nakshatra|gothram|gotra|diet|blood\\s*group|(?:father|mother|brother|sister)(?:'s)?\\s*(?:name|occupation)";
const ONE_LINE_LABEL = new RegExp(`^(?:${ONE_LINE_LABELS})$`, "i");

/** Labels that are recognised without a colon behind them, as in "Height - 5 ft 4 in". */
const KNOWN_LABEL = new RegExp(
  `^(?:${ONE_LINE_LABELS}|address|location|current\\s*location|native\\s*place|languages?(?:\\s*known)?|mother\\s*tongue|education|qualification|degree|specialization|institution|university|college|graduation\\s*year|occupation|designation|job\\s*title|company|employer|experience|duration|work\\s*location|hobbies|interests?|siblings?)$`,
  "i"
);

const SEVERAL_LINES_LABEL =
  /^(?:occupation|designation|job\s*title|current\s*role|company|employer|work\s*experience|employment|education|qualification|degree|(?:(?:residential|permanent|present|current|home|full|communication)\s*)?address|about\s*(?:me|myself|candidate)|personal\s*description|profile\s*summary|summary|family\s*(?:background|details)|languages?(?:\s*known)?|hobbies|interests?)$/i;

const COMPANY_HINT =
  /\b(?:private\s+limited|pvt\.?\s*ltd\.?|limited|ltd\.?|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|plc|technologies|technology|solutions|services|consulting|consultancy|systems|software|infotech|labs|enterprises|industries|group|bank|hospital|clinic|india|global|international|networks|analytics|digital)\b/i;

const DEGREE_AT_START =
  /^(?:b\.?\s*tech|m\.?\s*tech|b\.?\s*e\.?|m\.?\s*e\.?|b\.?\s*sc|m\.?\s*sc|b\.?\s*c\.?\s*a|m\.?\s*c\.?\s*a|b\.?\s*com|m\.?\s*com|b\.?\s*a\.?|m\.?\s*a\.?|m\.?\s*b\.?\s*a|b\.?\s*b\.?\s*a|m\.?\s*b\.?\s*b\.?\s*s|ph\.?\s*d|bachelor|master|doctorate|diploma|high\s*school|higher\s*secondary|10th|12th|hsc|ssc|pgdm|b\.?\s*s\.?|m\.?\s*s\.?)\b/i;

const ROLE_HINT =
  /\b(?:engineer|developer|architect|lead|manager|director|consultant|analyst|associate|officer|executive|specialist|designer|professor|teacher|doctor|physician|nurse|intern|coordinator|administrator|scientist|accountant|vice\s+president|head\s+of)\b/i;

const GOES_ON = /[,(\-&/]$/;
const PAGE_MARKER = /^---\s*Page\s*\d+\s*---$/i;

const isKnownLabel = (label: string) => KNOWN_LABEL.test(label) || isContactDetailLabel(label);
const isOneLineLabel = (label: string) =>
  ONE_LINE_LABEL.test(label) || (isContactDetailLabel(label) && !/address/i.test(label));

/** Recognises a line that is only a heading, never a "Label: value" pair. */
export function detectSectionHeading(
  line: string
): { type: BiodataSectionType; title: string } | null {
  const text = stripLineDecorations(line);
  const title = text
    .replace(/[:\-–—=]+$/g, "")
    .replace(/^\*+|\*+$/g, "")
    .trim();
  if (!title) return null;
  const known = SECTION_HEADINGS.find(([, pattern]) => pattern.test(title));
  if (known) return { type: known[0], title };

  // Up to five words with a colon and nothing behind it, as long as it is not "Phone:".
  const isOwnHeading =
    text.endsWith(":") &&
    !isKnownLabel(title) &&
    /^[\p{L}\s&/'-]{2,40}$/u.test(title) &&
    title.split(/\s+/).length <= 5;
  return isOwnHeading ? { type: "custom", title } : null;
}

function labelled(label: string, text: string) {
  const key = normalizeLinePunctuation(label).toLowerCase().replace(/\.+$/, "").trim();
  return { label: label.trim(), key, text: text.trim() };
}

/** Separates "Label: value". Without a colon, the label has to be a well-known one. */
export function tryParseLabelValue(line: string) {
  const text = stripLineDecorations(line);
  if (!text || isDocumentTitle(text) || /^https?:\/\//i.test(text)) return null;

  const [, label, value] = text.match(/^(\p{L}[\p{L}\p{N}\s'/&().-]{0,44}?)\s*:\s*(.*)$/u) ?? [];
  if (
    label &&
    label.trim().split(/\s+/).length <= 6 &&
    !/^(?:https?|mailto|ftp)$/i.test(label.trim())
  ) {
    return !value.trim() && detectSectionHeading(text) ? null : labelled(label, value);
  }

  // Reading a picture often turns a colon into a semicolon.
  for (const separator of ["\\s+[-=]\\s+", "\\s*;\\s+"]) {
    const pair = text.match(
      new RegExp(`^(\\p{L}[\\p{L}\\p{N}\\s'/&.]{1,40}?)${separator}(.+)$`, "u")
    );
    const item = pair && labelled(pair[1], pair[2]);
    if (item && isKnownLabel(item.key)) return item;
  }

  // The same with "Address H Pentagon, Washington".
  const address = text.match(/^(Address)\s+[H|!]\s+([A-Z0-9].+)$/i);
  return address ? labelled(address[1], address[2]) : null;
}

/** Some documents put two or more pairs on one line, with "|" between them. */
function splitColumns(line: string): string[] {
  const columns = line
    .split("|")
    .map((column) => column.trim())
    .filter(Boolean);
  return columns.filter(tryParseLabelValue).length >= 2 ? columns : [line];
}

function isContinuedBy(item: DocumentItem, nextLine: string, afterBlankLine: boolean): boolean {
  const { key, section } = item;
  if (!item.label) {
    if (afterBlankLine) return false;
    if (section === "about" || GOES_ON.test(item.text)) return true;
    if (section === "employment") {
      return (
        (COMPANY_HINT.test(nextLine) && !ROLE_HINT.test(nextLine)) ||
        /^(?:at|for|with|in)\b|\b(?:\d+\+?\s*(?:years?|yrs?|months?)|present)\b/i.test(nextLine)
      );
    }
    return (
      section === "education" &&
      !DEGREE_AT_START.test(nextLine) &&
      /^(?:from|at|in|\(|(?:19|20)\d{2}\b)/i.test(nextLine)
    );
  }

  if ((!item.text && !afterBlankLine) || GOES_ON.test(item.text)) return true;
  if (afterBlankLine || isOneLineLabel(key)) return false;
  if (
    (section === "education" || /^(?:education|qualification|degree)$/.test(key)) &&
    DEGREE_AT_START.test(nextLine)
  ) {
    return false;
  }
  if (
    section === "employment" ||
    /^(?:occupation|designation|job\s*title|work\s*experience|employment)$/.test(key)
  ) {
    const isRole = ROLE_HINT.test(nextLine);
    const isAnotherRole = isRole && /\bat\b|\(\s*(?:19|20)\d{2}/i.test(nextLine);
    return !isAnotherRole && (!isRole || COMPANY_HINT.test(nextLine));
  }
  return SEVERAL_LINES_LABEL.test(key);
}

/** Reads the statements of a document one after another, with the section each of them is in. */
export function readDocumentItems(text: string): DocumentItem[] {
  const items: DocumentItem[] = [];
  let section: BiodataSectionType = "header";
  let sectionTitle = "Header";
  let afterBlankLine = false;

  for (const line of text.split("\n").map((rawLine) => rawLine.trim())) {
    if (!line || PAGE_MARKER.test(line)) {
      afterBlankLine = true;
      continue;
    }
    for (const column of splitColumns(line)) {
      const statement = stripLineDecorations(column);
      if (!statement) continue;
      const isAfterBlankLine = afterBlankLine;
      afterBlankLine = false;
      const pair = tryParseLabelValue(column);
      if (!pair && isDocumentTitle(statement)) continue;
      const heading = detectSectionHeading(statement);
      if (heading) {
        section = heading.type;
        sectionTitle = heading.title;
        continue;
      }
      if (pair && !pair.text && isDocumentHeading(pair.label)) continue;

      const previous = items.at(-1);
      if (
        !pair &&
        previous?.section === section &&
        isContinuedBy(previous, statement, isAfterBlankLine)
      ) {
        previous.text = `${previous.text} ${statement}`.trim();
        continue;
      }
      items.push({
        ...(pair ?? { key: "", text: statement }),
        section,
        sectionTitle,
        isUsed: false,
      });
    }
  }
  return items;
}
