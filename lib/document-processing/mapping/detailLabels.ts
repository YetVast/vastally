import { extractPhoneActionLinks, normalizeEmail } from "../normalization/phoneNormalizer";

const CONTACT_WORDS = new Set(
  "phone phones mobile mobiles contact contacts cell cellphone whatsapp tel telephone landline email emails mail address addresses".split(
    " "
  )
);

/** Words that say whose contact detail something is, or of which kind. "Mobile" with any other
 * word, as in "Mobile Developer", is something else. */
const WORDS_AROUND_CONTACT = new Set(
  `no nos num number numbers id ids e detail details info information person s of the for or and his her my
  alt alternate alternative secondary primary second other another additional emergency office work business
  home house personal permanent present current residential residence full postal mailing communication
  correspondence native local family candidate bride groom father mother parent parents brother sister sibling
  guardian uncle aunt grandfather grandmother cousin relative reference elder younger`.split(/\s+/)
);

const FAMILY_LABEL =
  /^(?:(?:father|mother|parents?|(?:elder\s+|younger\s+)?(?:brother|sister)s?|siblings?)(?:'s)?(?:\s+[\w\s]+)?|(?:paternal|maternal)(?:\s+[\w\s]+)?|family\s*(?:background|details|type|status|values|members?|structure|note|info)?|(?:no\.?|number)\s*of\s*(?:brothers|sisters|siblings))$/i;

/**
 * Whether this is the label of a contact detail, also of somebody in the family. Other members
 * only see those after both families have agreed, so "Father's Mobile" has to be one of them.
 */
export function isContactDetailLabel(label: string): boolean {
  const words = label
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  return (
    words.some((word) => CONTACT_WORDS.has(word)) &&
    words.every((word) => CONTACT_WORDS.has(word) || WORDS_AROUND_CONTACT.has(word))
  );
}

/** Whether a row is a contact detail by its label, or because it only holds a number or email. */
export function isContactDetail(row: { label: string; value: string }): boolean {
  return (
    isContactDetailLabel(row.label) ||
    normalizeEmail(row.value) !== null ||
    extractPhoneActionLinks(row.value).some((link) => link.whatsappHref)
  );
}

export function isFamilyDetailLabel(label: string): boolean {
  const trimmed = label.trim();
  return (
    FAMILY_LABEL.test(trimmed) && !isContactDetailLabel(trimmed) && !/^mother\s*tongue$/i.test(trimmed)
  );
}

const BIRTH_DATE = "(?:date\\s*of\\s*birth|dob|birth\\s*da(?:te|y)|born\\s*on)";
const BIRTH_TIME = "(?:birth\\s*time|time\\s*of\\s*birth|tob)";
const AND = "\\s*(?:&|and|,|\\/)\\s*";
const BIRTH_LABELS = {
  date: new RegExp(`^${BIRTH_DATE}$`),
  time: new RegExp(`^${BIRTH_TIME}$`),
  date_time: new RegExp(
    `^(?:${BIRTH_DATE}${AND}(?:time|${BIRTH_TIME})|${BIRTH_TIME}${AND}${BIRTH_DATE}` +
      `|date${AND}time\\s*of\\s*birth|time${AND}date\\s*of\\s*birth)$`
  ),
};

/** Whether a row holds the date of birth, the time, or both, and nothing else. */
export function birthLabelKind(label: string): "date" | "time" | "date_time" | null {
  const text = label.toLowerCase().replace(/\([^)]*\)|\./g, "").trim();
  const kinds = ["date", "time", "date_time"] as const;
  return kinds.find((kind) => BIRTH_LABELS[kind].test(text)) ?? null;
}

/** Whether a row tells the day or time of birth, of which other members only see the month. */
export function revealsBirth(label: string): boolean {
  return (
    birthLabelKind(label) !== null ||
    /\b(?:d\.?o\.?b|t\.?o\.?b|born)\b|\b(?:date|time)\b.*\bbirth|\bbirth.*\b(?:date|time)/i.test(label)
  );
}

/** Whether a label can only mean the candidate's own name. */
export function isCandidateNameLabel(label: string): boolean {
  return /^(?:(?:full|candidate(?:'s)?|applicant(?:'s)?|bride(?:'s)?|groom(?:'s)?) name|name of (?:the )?(?:candidate|applicant|person|bride|groom)|bio[ -]?data of)$/.test(
    label.trim().toLowerCase().replace(/\s+/g, " ")
  );
}
