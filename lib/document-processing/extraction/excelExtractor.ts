import { HttpError } from "@/lib/errors";
import { decodeXmlEntities, xmlElements } from "./officeXml";
import { listAndReadZipEntries } from "./zipReader";

export interface ExcelContent {
  /** The filled rows, one candidate each, as the `Label: Value` lines the biodata parser reads. */
  records: Array<{ text: string; warnings: string[] }>;
  warnings: string[];
}

const MAX_COLUMNS = 200;

/** Column headings under which the biodata parser knows a value. */
const LABELS: Array<[label: string, headings: RegExp]> = [
  ["Candidate Name", /^(?:(?:full|candidate|applicant) )?name$/],
  ["Bride Name", /^bride name$/],
  ["Groom Name", /^groom name$/],
  ["Date of Birth", /^(?:dob|date of birth|birth ?date)$/],
  ["Birth Time", /^(?:tob|time of birth|birth ?time)$/],
  ["Birth Place", /^(?:pob|place of birth|birth ?place)$/],
  ["Profile Type", /^(?:profile type|looking as|category)$/],
  ["Contact No", /^(?:phone|mobile|contact)(?: (?:no|number))?$/],
  ["Email", /^e ?mail(?: (?:id|address))?$/],
  ["Father's Name", /^father name$/],
  ["Mother's Name", /^mother name$/],
  ["Education", /^(?:education|qualification|degree)$/],
  ["Occupation", /^(?:occupation|designation|job title|role)$/],
  ["Company", /^(?:company|employer|organi[sz]ation)$/],
  ["Income", /^(?:(?:annual )?(?:salary|income)|ctc|package)$/],
];

/** Words that headings consist of. "Star" is one of them, while "Star Mehta" is somebody. */
const HEADING_WORDS = new Set(
  `full candidate applicant bride groom name surname dob tob pob date time place of birth birthdate
  birthtime birthplace day age gender sex profile type looking as category id no number father
  mother brother brothers sister sisters siblings parents family details background education
  qualification highest degree college university institution school occupation designation
  profession job title role company employer organisation organization work working annual monthly
  salary income ctc package lpa religion caste sub community gothram gotra rashi rasi raasi star
  nakshatra nakshatram padam manglik dosham height weight cm ft kg complexion blood group phone
  mobile contact whatsapp e email mail address city state country location current permanent
  residence native marital status mother tongue language languages known diet food habits hobbies
  interests expectations preferences partner about remarks notes nationality citizenship visa`.split(
    /\s+/
  )
);

const plainHeading = (cell: string) =>
  cell
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const isHeading = (cell: string) =>
  plainHeading(cell)
    .split(" ")
    .every((word) => HEADING_WORDS.has(word));

/** A row with headings: many known ones, or the two that every list of biodatas has. */
function isHeadingRow(cells: string[]): boolean {
  const filled = cells.filter(Boolean);
  const known = filled.filter(isHeading);
  return (
    known.length * 2 >= filled.length ||
    known.some((cell) => /\bname$|birth|^dob$/.test(plainHeading(cell)))
  );
}

function toLabel(heading: string | undefined, column: number): string {
  const cleaned = heading?.replace(/\s+/g, " ").replace(/\s*:\s*$/, "").trim();
  if (!cleaned) return `Column ${column + 1}`;
  const plain = plainHeading(cleaned);
  return LABELS.find(([, headings]) => headings.test(plain))?.[0] ?? cleaned;
}

/** "A" is column 0 and "AA" is column 26. */
function columnOf(cellReference: string | undefined): number | null {
  const letters = cellReference?.match(/^[A-Z]+/i)?.[0].toUpperCase();
  if (!letters) return null;
  return [...letters].reduce((column, letter) => column * 26 + letter.charCodeAt(0) - 64, 0) - 1;
}

type DateStyle = "date" | "time" | null;

/** Excel counts days, and writes the time as a part of a day. */
function readSerialDate(raw: string, style: DateStyle, dayZero: number): string {
  const seconds = Math.round(Number(raw) * 86_400);
  if (!style || !Number.isFinite(seconds) || seconds < 0 || seconds > 100_000 * 86_400) return raw;
  const [date, clock] = new Date(dayZero + seconds * 1000).toISOString().split("T");
  const time = clock.slice(0, 5);
  if (seconds < 86_400) return style === "time" ? time : raw;
  if (date < "1940" || date > "2051") return raw;
  return seconds % 86_400 === 0 ? date : `${date} ${time}`;
}

const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 36, 50, 57]);
const TIME_FORMATS = new Set([18, 19, 20, 21, 45, 46, 47]);

/** Which cell styles show a number as a date or as a time. */
function readDateStyles(stylesXml: string): DateStyle[] {
  const custom = new Map<number, DateStyle>();
  for (const format of xmlElements(stylesXml, "numFmt")) {
    const code = (format.attribute("formatCode") ?? "")
      .toLowerCase()
      // Texts, colours, currencies and escaped letters are not part of the date.
      .replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    custom.set(
      Number(format.attribute("numFmtId")),
      /[yd]/.test(code) ? "date" : /[hs]/.test(code) ? "time" : null
    );
  }
  return xmlElements(xmlElements(stylesXml, "cellXfs")[0]?.content ?? "", "xf").map((style) => {
    const id = Number(style.attribute("numFmtId"));
    if (custom.has(id)) return custom.get(id) ?? null;
    return DATE_FORMATS.has(id) ? "date" : TIME_FORMATS.has(id) ? "time" : null;
  });
}

/** Puts a text together that is stored in pieces, without its pronunciation (`rPh`). */
function joinTexts(xml: string): string {
  const [start, ...others] = xml.split(/<(?:\w+:)?rPh(?=[\s>])/);
  const spoken = others.map((part) => part.split(/<\/(?:\w+:)?rPh>/)[1] ?? "");
  return xmlElements([start, ...spoken].join(""), "t")
    .map((piece) => decodeXmlEntities(piece.content))
    .join("");
}

interface Workbook {
  sharedTexts: string[];
  dateStyles: DateStyle[];
  dayZero: number;
}

function readRows(sheetXml: string, { sharedTexts, dateStyles, dayZero }: Workbook) {
  return xmlElements(sheetXml, "row").map((row, index) => {
    const cells: string[] = [];
    for (const cell of xmlElements(row.content, "c")) {
      const column = columnOf(cell.attribute("r")) ?? cells.length;
      if (column >= MAX_COLUMNS) continue;
      const raw = decodeXmlEntities(xmlElements(cell.content, "v")[0]?.content ?? "").trim();
      let value = raw;
      switch (cell.attribute("t") ?? "n") {
        case "s":
          value = sharedTexts[Number(raw)] ?? "";
          break;
        case "inlineStr":
          value = joinTexts(cell.content);
          break;
        case "b":
          value = raw === "1" ? "Yes" : "No";
          break;
        case "e":
          value = "";
          break;
        case "n": {
          const style = dateStyles[Number(cell.attribute("s"))];
          // 5.6 can be stored as 5.5999999999999996, and a phone number as 9.87E9.
          if (raw) value = style ? readSerialDate(raw, style, dayZero) : String(Number(raw));
        }
      }
      while (cells.length <= column) cells.push("");
      cells[column] = value.trim().replace(/\s*[\r\n]+\s*/g, ", ");
    }
    return { rowNumber: Number(row.attribute("r")) || index + 1, cells };
  });
}

/** Reads every filled row of an `.xlsx` workbook as one candidate. No column is left out. */
export function extractExcelRecords(data: Uint8Array, fileName: string): ExcelContent {
  const entries = listAndReadZipEntries(
    data,
    (name) =>
      /^xl\/(?:workbook|sharedStrings|styles|worksheets\/[^/]+)\.xml$/.test(name) ||
      name === "xl/_rels/workbook.xml.rels"
  );
  const read = (path: string) => entries.get(path)?.toString("utf8") ?? "";
  const workbookXml = read("xl/workbook.xml");
  if (!workbookXml) {
    throw new HttpError(422, `File "${fileName}" is not an Excel workbook.`, "EXTRACTION_FAILED");
  }
  const countsFrom1904 = /^(?:1|true)$/.test(
    xmlElements(workbookXml, "workbookPr")[0]?.attribute("date1904") ?? ""
  );
  const workbook: Workbook = {
    sharedTexts: xmlElements(read("xl/sharedStrings.xml"), "si").map((item) =>
      joinTexts(item.content)
    ),
    dateStyles: readDateStyles(read("xl/styles.xml")),
    dayZero: countsFrom1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30),
  };
  const paths = new Map(
    xmlElements(read("xl/_rels/workbook.xml.rels"), "Relationship").map((relation) => {
      const target = (relation.attribute("Target") ?? "").replace(/^\/?(?:xl\/)?/, "");
      return [relation.attribute("Id"), `xl/${target}`];
    })
  );

  const result: ExcelContent = { records: [], warnings: [] };
  for (const [index, sheet] of xmlElements(workbookXml, "sheet").entries()) {
    const name = sheet.attribute("name") || `Sheet ${index + 1}`;
    const rows = readRows(read(paths.get(sheet.attribute("id")) ?? ""), workbook);
    const filled = rows.filter((row) => row.cells.some(Boolean));
    if (filled.length === 0) continue;
    if ((sheet.attribute("state") ?? "visible") !== "visible") {
      result.warnings.push(`Sheet "${name}" is hidden and was not imported.`);
      continue;
    }

    // There may be a title above the headings.
    const first = filled.findIndex((row) => row.cells.filter(Boolean).length > 1);
    const start = [0, first].find((row) => row >= 0 && isHeadingRow(filled[row].cells));
    const headings = start === undefined ? undefined : filled[start].cells;
    const candidates = start === undefined ? filled : filled.slice(start + 1);
    if (!headings) {
      result.warnings.push(
        `Sheet "${name}" has no headings that are known from biodatas. Its rows were kept with numbered columns, to be reviewed.`
      );
    } else if (candidates.length === 0) {
      result.warnings.push(`Sheet "${name}" has headings but no candidates.`);
    }
    for (const row of candidates) {
      result.records.push({
        text: row.cells
          .map((value, column) => value && `${toLabel(headings?.[column], column)}: ${value}`)
          .filter(Boolean)
          .join("\n"),
        warnings: headings
          ? []
          : [`Sheet "${name}", row ${row.rowNumber} has no headings. Please check every field.`],
      });
    }
  }
  return result;
}
