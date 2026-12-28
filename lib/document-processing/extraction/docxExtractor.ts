import { HttpError } from "@/lib/errors";
import { decodeXmlEntities, XML_ATTRIBUTES } from "./officeXml";
import { listAndReadZipEntries } from "./zipReader";

const TOKEN = new RegExp(
  `<(/?)(w:(?:tbl|tr|tc|p|t|tab|br|cr)|mc:Fallback)(?=[\\s/>])${XML_ATTRIBUTES}(/?)>`,
  "g"
);

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();

/** The lines of one table row: `Label: Value` when it has two cells. */
function describeRow(cells: string[][]): string[] {
  const filled = cells
    // Some tables have a column that only holds the colon between label and value.
    .map((paragraphs) => paragraphs.filter((text) => !/^[:\-–]*$/.test(text)))
    .filter((paragraphs) => paragraphs.length > 0);
  // A table that is only there for the layout.
  if (filled.length === 1) return filled[0];
  const texts = filled.map((paragraphs) => paragraphs.join(", "));
  if (texts.length === 2) return [`${texts[0].replace(/\s*:$/, "")}: ${texts[1]}`];
  return texts.length > 0 ? [texts.join(" | ")] : [];
}

/** Turns WordprocessingML into lines of text, in the order in which they are read. */
function readWordXml(xml: string): string {
  const lines: string[] = [];
  /** What is open at this point, innermost last: a table can stand in the cell of another. */
  const rows: string[][][] = [];
  const paragraphs: string[] = [];
  /** Text boxes are stored a second time for programs that do not know them. */
  let fallbacks = 0;

  for (const { 0: token, 1: closing, 2: tag, 3: empty, index } of xml.matchAll(TOKEN)) {
    if (tag === "mc:Fallback") fallbacks += closing ? -1 : empty ? 0 : 1;
    if (fallbacks > 0) continue;
    if (tag === "w:tr") {
      if (closing) lines.push(...describeRow(rows.pop() ?? []));
      else if (!empty) rows.push([]);
    } else if (tag === "w:tc") {
      if (!closing) rows.at(-1)?.push([]);
    } else if (tag === "w:tbl") {
      if (closing && rows.length === 0) lines.push("");
    } else if (tag === "w:p") {
      if (!closing && !empty) {
        paragraphs.push("");
        continue;
      }
      const texts = (closing ? (paragraphs.pop() ?? "") : "").split("\n").map(tidy);
      const cell = rows.at(-1)?.at(-1);
      if (cell) cell.push(...texts.filter(Boolean));
      else lines.push(...texts);
    } else if (!closing && paragraphs.length > 0) {
      let text = tag === "w:tab" ? "\t" : "\n";
      if (tag === "w:t") {
        const start = index + token.length;
        const end = empty ? start : xml.indexOf("</w:t>", start);
        if (end < 0) break;
        text = decodeXmlEntities(xml.slice(start, end));
      }
      paragraphs[paragraphs.length - 1] += text;
    }
  }
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Reads the text of a `.docx` file: what is in the page header first, then the document. */
export function extractWordText(data: Uint8Array, fileName: string): string {
  const entries = listAndReadZipEntries(data, (name) =>
    /^word\/(?:document|header\d*)\.xml$/.test(name)
  );
  const document = entries.get("word/document.xml");
  if (!document) {
    throw new HttpError(422, `File "${fileName}" is not a Word document.`, "EXTRACTION_FAILED");
  }
  entries.delete("word/document.xml");
  const parts = [...entries.values(), document].map((part) => readWordXml(part.toString("utf8")));
  // A document often has the same header for its first page and for the others.
  return [...new Set(parts)].filter(Boolean).join("\n\n");
}
