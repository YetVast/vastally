import type { BiodataDetailEntry, StructuredBiodata } from "@/types/biodata";
import { generateUUID } from "@/lib/utils/uuid";
import {
  birthLabelKind,
  isContactDetail,
  isContactDetailLabel,
  isFamilyDetailLabel,
} from "../mapping/detailLabels";
import {
  extractDateAndTime,
  formatDateAndTimeDisplay,
  normalizeTime,
  to24HourTime,
} from "../normalization/dateNormalizer";
import {
  extractAndNormalizePhones,
  normalizeEmail,
  normalizePhone,
} from "../normalization/phoneNormalizer";
import { normalizeText } from "../normalization/textNormalizer";
import { isDocumentHeading } from "../validation/nameValidator";
import { parseEducation } from "./educationParser";
import { parseEmployment } from "./employmentParser";
import { parseCandidateNames } from "./nameParser";
import { readDocumentItems, type DocumentItem } from "./sectionParser";

const EMAIL = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_LINE = /^(?:\+?\d{1,3}[-.\s]?)?\(?\d{3,5}\)?[-.\s]?\d{3}[-.\s]?\d{3,4}$/;
const ABOUT_LABEL =
  /^(?:about\s*(?:me|myself|candidate)|personal\s*description|profile\s*summary|candidate\s*summary|summary|bio)$/;

const row = (
  label: string,
  value: string,
  extra: Partial<BiodataDetailEntry> = {}
): BiodataDetailEntry => ({ id: generateUUID(), label, value, ...extra });

/** Several numbers behind one label become one row each. */
function contactRows(label: string, text: string): BiodataDetailEntry[] {
  if (/mail|address/i.test(label)) {
    const email = /mail/i.test(label) && text.match(EMAIL)?.[0];
    return [row(label, email ? email.toLowerCase() : text)];
  }
  const phones = extractAndNormalizePhones(text);
  return (phones.length > 1 ? phones : [text]).map((value) => row(label, value));
}

function birthRow(label: string, text: string, kind: "date" | "time" | "date_time") {
  if (kind === "time") {
    return row(label, normalizeTime(text) ?? text, { timeValue: to24HourTime(text) });
  }
  const { date, time24 } = extractDateAndTime(text);
  const { normalized, isAmbiguous, raw } = date;
  if (!normalized && !isAmbiguous && !time24) return row(label, text);
  const value =
    kind === "date_time" || time24
      ? formatDateAndTimeDisplay(normalized, time24, raw)
      : (normalized ?? raw);
  return row(label, value, { dateValue: normalized, timeValue: time24, isAmbiguous });
}

/** Reads the text of a biodata into the sections of a profile. Nothing in it gets lost. */
export function parseBiodata(rawText: string): StructuredBiodata {
  const text = normalizeText(rawText);
  const items = readDocumentItems(text);
  const { names, label: candidateNameLabel } = parseCandidateNames(text, items);
  const biodata: StructuredBiodata = {
    fullName: names[0] ?? "",
    candidateNameLabel,
    candidateNames: names,
    candidateDetails: [],
    education: parseEducation(items),
    employment: parseEmployment(items),
    familyDetails: [],
    contactDetails: [],
    unclassifiedFields: [],
    provenance: {
      fullName: {
        status: names.length > 1 ? "uncertain" : names.length === 1 ? "extracted" : "missing",
      },
    },
    rawExtractedText: rawText,
  };
  const rest = items.filter((item) => !item.isUsed && item.text);
  rest.filter((item) => item.label).forEach((item) => addPair(biodata, item, item.label!));
  rest.filter((item) => !item.label).forEach((item) => addLine(biodata, item));
  return biodata;
}

function addPair(biodata: StructuredBiodata, item: DocumentItem, label: string): void {
  const { key, text, section } = item;
  const birthKind = birthLabelKind(key);
  if (isContactDetailLabel(label)) biodata.contactDetails.push(...contactRows(label, text));
  else if (section === "contact" || isContactDetail({ label, value: text })) {
    biodata.contactDetails.push(row(label, text));
  } else if (birthKind) biodata.candidateDetails.push(birthRow(label, text, birthKind));
  else if (ABOUT_LABEL.test(key) && isDocumentHeading(text)) return;
  else if (!ABOUT_LABEL.test(key) && (section === "family" || isFamilyDetailLabel(label))) {
    biodata.familyDetails.push(row(label, text));
  } else biodata.candidateDetails.push(row(label, text));
}

function addLine(biodata: StructuredBiodata, { text, section, sectionTitle }: DocumentItem): void {
  if (isDocumentHeading(text)) return;
  const email = normalizeEmail(text);
  if (email) biodata.contactDetails.push(row("Email", email));
  else if (PHONE_LINE.test(text) && text.replace(/\D/g, "").length >= 10) {
    biodata.contactDetails.push(row("Contact No", normalizePhone(text)));
  } else if (section === "family") biodata.familyDetails.push(row("Family Note", text));
  else if (section === "about") biodata.candidateDetails.push(row(sectionTitle, text));
  else if ((section === "header" || section === "personal") && /^(?:male|female)$/i.test(text)) {
    biodata.candidateDetails.push(row("Gender", text[0].toUpperCase() + text.slice(1)));
  } else biodata.unclassifiedFields.push({ id: generateUUID(), text, section: sectionTitle });
}
