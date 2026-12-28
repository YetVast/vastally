import { isCandidateNameLabel } from "../mapping/detailLabels";
import { isDocumentHeading, validateName } from "../validation/nameValidator";
import type { DocumentItem } from "./sectionParser";

const TITLE_WITH_NAME =
  /(?:^|\n)\s*(?:bio[\s-]*data|profile|curriculum\s+vitae|resume)\s+of(?:\s*[:\-=]\s*|\s+)([^\n]+)/i;

/** Things that stand by themselves above the first heading, and look like a name but are none. */
const NOT_A_NAME =
  /^(?:male|female|other|indian|american|british|unmarried|never\s*married|married|single|divorced|widowed|hindu|muslim|christian|sikh|jain|buddhist|b\.?\s*tech|m\.?\s*tech|b\.?\s*e\.?|m\.?\s*e\.?|b\.?\s*sc|m\.?\s*sc|m\.?\s*b\.?\s*a|b\.?\s*com|m\.?\s*com|ph\.?\s*d|software\s+engineer|senior\s+software\s+engineer|software\s+developer|team\s+lead|consultant|manager|director|architect|analyst)\b/i;

function isNameLabel({ key, section }: DocumentItem): boolean {
  // A plain "Name" in the part about the family is somebody else's.
  return (
    isCandidateNameLabel(key) ||
    (key === "name" && ["header", "personal", "about"].includes(section))
  );
}

/** Every name that can be the candidate's, the likeliest first, and what the document calls it. */
export function parseCandidateNames(
  text: string,
  items: DocumentItem[]
): { names: string[]; label?: string } {
  const names = new Set<string>();
  const addName = (raw: string): boolean => {
    const { isValid, sanitizedName } = validateName(raw);
    if (isValid) names.add(sanitizedName);
    return isValid;
  };
  const firstPart = (value: string) => value.split(/[,|;]/)[0];

  let label: string | undefined;
  addName(firstPart(text.match(TITLE_WITH_NAME)?.[1] ?? ""));
  for (const item of items) {
    if (!item.label || !isNameLabel(item) || !addName(firstPart(item.text))) continue;
    item.isUsed = true;
    label ??= item.label;
  }
  if (names.size > 0) return { names: [...names], label };

  // Otherwise a line above the first heading or label.
  for (const item of items) {
    if (item.section !== "header" || item.label) break;
    const line = item.text;
    if (isDocumentHeading(line) || /[\d:@/]/.test(line) || NOT_A_NAME.test(line)) continue;
    item.isUsed = addName(line);
  }
  return { names: [...names] };
}
