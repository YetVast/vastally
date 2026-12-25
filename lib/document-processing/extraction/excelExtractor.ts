import { isOle2MagicBytes, isZipMagicBytes } from "./bulkFileValidation";
import { decodeXmlEntities, listAndReadZipEntries } from "./zipReader";

export interface ExtractedExcelCandidateRecord {
  sheetName: string;
  rowNumber: number; // 1-based Excel row index
  headers: string[];
  rawValues: Record<string, string>;
  /** Synthesized Label: Value text consumed directly by existing `parseBiodata()` */
  formattedText: string;
  ambiguousStructure: boolean;
  warnings: string[];
}

export interface ExcelExtractionResult {
  success: boolean;
  fileName: string;
  fileSize: number;
  records: ExtractedExcelCandidateRecord[];
  skippedEmptyRows: number;
  warnings: string[];
  errors?: string[];
}

const KNOWN_HEADER_HINTS = [
  "name",
  "full name",
  "candidate name",
  "bride name",
  "groom name",
  "dob",
  "date of birth",
  "birth date",
  "birth time",
  "time of birth",
  "tob",
  "birth place",
  "birthplace",
  "place of birth",
  "gender",
  "sex",
  "profile type",
  "father",
  "father name",
  "father occupation",
  "mother",
  "mother name",
  "mother occupation",
  "family",
  "education",
  "qualification",
  "degree",
  "college",
  "university",
  "institution",
  "occupation",
  "designation",
  "company",
  "employer",
  "salary",
  "income",
  "ctc",
  "religion",
  "caste",
  "community",
  "gothram",
  "gotra",
  "rashi",
  "star",
  "nakshatra",
  "height",
  "complexion",
  "phone",
  "mobile",
  "contact",
  "email",
  "address",
  "location",
  "native place",
  "marital status",
];

function isRecognizedHeaderCell(raw: string): boolean {
  const norm = raw
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[:*]/g, "")
    .replace(/\s+/g, " ");
  if (!norm) return false;
  return KNOWN_HEADER_HINTS.some(
    (hint) => norm === hint || norm.startsWith(`${hint} `) || norm.includes(hint)
  );
}

/**
 * Converts Excel column letters (e.g. "A" -> 0, "AA" -> 26) to 0-based index.
 */
function columnLettersToIndex(colLetters: string): number {
  let index = 0;
  for (let i = 0; i < colLetters.length; i++) {
    index = index * 26 + (colLetters.charCodeAt(i) - 64);
  }
  return Math.max(0, index - 1);
}

/**
 * Converts an Excel serial date number (1900 date system) into `YYYY-MM-DD`
 * using pure UTC arithmetic so there is zero timezone shift.
 */
function excelSerialToIsoDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 10000 || serial > 80000) return null;
  const wholeDays = Math.floor(serial);
  // Excel 1900 leap-year bug offset: epoch is 1899-12-30 UTC
  const epochMs = Date.UTC(1899, 11, 30);
  const dt = new Date(epochMs + wholeDays * 86400000);
  const y = dt.getUTCFullYear();
  if (y < 1940 || y > 2050) return null;
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseSharedStrings(xml: string): string[] {
  const items: string[] = [];
  const siRegex = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    let text = "";
    const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let tMatch: RegExpExecArray | null;
    while ((tMatch = tRegex.exec(siMatch[1])) !== null) {
      text += decodeXmlEntities(tMatch[1]);
    }
    items.push(text);
  }
  return items;
}

function parseSheetDateStyleIndexes(stylesXml?: string): Set<number> {
  const dateStyleIndexes = new Set<number>();
  if (!stylesXml) return dateStyleIndexes;

  // Built-in Excel date numFmtIds
  const builtinDateFmtIds = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 36, 45, 46, 47, 50, 57]);
  const customDateFmtIds = new Set<number>();
  const numFmtRegex = /<numFmt\b([^>]*)\/?>/g;
  let nfMatch: RegExpExecArray | null;
  while ((nfMatch = numFmtRegex.exec(stylesXml)) !== null) {
    const idMatch = nfMatch[1].match(/\bnumFmtId="(\d+)"/);
    const codeMatch = nfMatch[1].match(/\bformatCode="([^"]*)"/);
    if (idMatch && codeMatch) {
      const code = codeMatch[1].toLowerCase().replace(/"[^"]*"/g, "");
      if (/[ymd]/.test(code) && !/^[#0.,%\s$]+$/.test(code)) {
        customDateFmtIds.add(parseInt(idMatch[1], 10));
      }
    }
  }

  const cellXfsMatch = stylesXml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
  if (!cellXfsMatch) return dateStyleIndexes;

  const xfRegex = /<xf\b([^>]*)(?:\/>|>[\s\S]*?<\/xf>)/g;
  let xfIdx = 0;
  let xfMatch: RegExpExecArray | null;
  while ((xfMatch = xfRegex.exec(cellXfsMatch[1])) !== null) {
    const fmtMatch = xfMatch[1].match(/\bnumFmtId="(\d+)"/);
    if (fmtMatch) {
      const fmtId = parseInt(fmtMatch[1], 10);
      if (builtinDateFmtIds.has(fmtId) || customDateFmtIds.has(fmtId)) {
        dateStyleIndexes.add(xfIdx);
      }
    }
    xfIdx++;
  }
  return dateStyleIndexes;
}

function parseWorksheetRows(
  sheetXml: string,
  sharedStrings: string[],
  dateStyleIndexes: Set<number>
): Array<{ rowNumber: number; cells: string[] }> {
  const rows: Array<{ rowNumber: number; cells: string[] }> = [];
  const rowRegex = /<row\b([^>]*)>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rAttr = rowMatch[1].match(/\br="(\d+)"/);
    const rowNumber = rAttr ? parseInt(rAttr[1], 10) : rows.length + 1;
    const rowBody = rowMatch[2];
    const cells: string[] = [];

    const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] || "";

      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/i);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1].toUpperCase()) : cells.length;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "n";
      const styleMatch = attrs.match(/\bs="(\d+)"/);
      const styleIdx = styleMatch ? parseInt(styleMatch[1], 10) : -1;

      let value = "";
      if (cellType === "s") {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        const idx = vMatch ? parseInt(vMatch[1].trim(), 10) : -1;
        value = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
      } else if (cellType === "inlineStr") {
        const tRegex = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(inner)) !== null) {
          value += decodeXmlEntities(tMatch[1]);
        }
      } else if (cellType === "str") {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        value = vMatch ? decodeXmlEntities(vMatch[1]) : "";
      } else if (cellType === "b") {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        value = vMatch?.[1]?.trim() === "1" ? "Yes" : "No";
      } else if (cellType === "e") {
        value = "";
      } else {
        const vMatch = inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
        const rawNum = vMatch ? vMatch[1].trim() : "";
        if (rawNum && styleIdx >= 0 && dateStyleIndexes.has(styleIdx)) {
          const serial = parseFloat(rawNum);
          const iso = excelSerialToIsoDate(serial);
          value = iso || rawNum;
        } else {
          value = rawNum;
        }
      }

      while (cells.length <= colIdx) cells.push("");
      cells[colIdx] = value.trim();
    }

    rows.push({ rowNumber, cells });
  }

  return rows;
}

function normalizeHeaderToLabel(rawHeader: string, colIdx: number): string {
  const cleaned = rawHeader.replace(/\s+/g, " ").replace(/:\s*$/, "").trim();
  if (!cleaned) return `Column ${colIdx + 1}`;
  const lower = cleaned.toLowerCase();

  if (/^(?:full\s*name|candidate\s*name|name)$/.test(lower)) return "Candidate Name";
  if (/^(?:bride(?:'s)?\s*name)$/.test(lower)) return "Bride Name";
  if (/^(?:groom(?:'s)?\s*name)$/.test(lower)) return "Groom Name";
  if (/^(?:dob|date\s*of\s*birth|birth\s*date)$/.test(lower)) return "Date of Birth";
  if (/^(?:tob|time\s*of\s*birth|birth\s*time)$/.test(lower)) return "Birth Time";
  if (/^(?:pob|place\s*of\s*birth|birth\s*place|birthplace)$/.test(lower)) return "Birth Place";
  if (/^(?:profile\s*type|looking\s*as|category)$/.test(lower)) return "Profile Type";
  if (/^(?:phone|mobile|phone\s*no\.?|mobile\s*no\.?|phone\s*number|mobile\s*number|contact\s*no\.?|contact\s*number)$/.test(lower)) {
    return "Contact No";
  }
  if (/^(?:e-?mail|email\s*id|email\s*address)$/.test(lower)) return "Email";
  if (/^(?:father(?:'s)?\s*name)$/.test(lower)) return "Father's Name";
  if (/^(?:mother(?:'s)?\s*name)$/.test(lower)) return "Mother's Name";
  if (/^(?:education|qualification|degree)$/.test(lower)) return "Education";
  if (/^(?:occupation|designation|job\s*title|role)$/.test(lower)) return "Occupation";
  if (/^(?:company|employer|organization)$/.test(lower)) return "Company";
  if (/^(?:salary|income|annual\s*income|annual\s*salary|ctc|package)$/.test(lower)) return "Income";
  return cleaned;
}

/**
 * Extracts multiple candidate biodata records from an `.xlsx` workbook server-side
 * with zero external npm dependencies.
 * - Skips completely empty rows and header-only rows.
 * - Preserves ALL extra/unmapped columns cleanly so nothing is discarded.
 * - Flags ambiguous workbook structures clearly for manual review.
 */
export function extractExcelWorkbook(
  data: Uint8Array | Buffer,
  fileName: string
): ExcelExtractionResult {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);

  if (uint8.byteLength === 0) {
    return {
      success: false,
      fileName,
      fileSize: 0,
      records: [],
      skippedEmptyRows: 0,
      warnings: [],
      errors: [`Excel file "${fileName}" is empty (0 bytes).`],
    };
  }

  if (isOle2MagicBytes(uint8)) {
    return {
      success: false,
      fileName,
      fileSize: uint8.byteLength,
      records: [],
      skippedEmptyRows: 0,
      warnings: [],
      errors: [
        `Legacy binary Excel format (.xls) for "${fileName}" is not supported by the built-in XML parser. Please save the workbook as .xlsx and retry.`,
      ],
    };
  }

  if (!isZipMagicBytes(uint8)) {
    return {
      success: false,
      fileName,
      fileSize: uint8.byteLength,
      records: [],
      skippedEmptyRows: 0,
      warnings: [],
      errors: [`File "${fileName}" is corrupted or not a valid .xlsx workbook.`],
    };
  }

  try {
    const entries = listAndReadZipEntries(
      uint8,
      (name) =>
        name === "xl/workbook.xml" ||
        name === "xl/_rels/workbook.xml.rels" ||
        name === "xl/sharedStrings.xml" ||
        name === "xl/styles.xml" ||
        /^xl\/worksheets\/sheet\d+\.xml$/i.test(name)
    );

    const workbookBuf = entries.get("xl/workbook.xml");
    if (!workbookBuf) {
      return {
        success: false,
        fileName,
        fileSize: uint8.byteLength,
        records: [],
        skippedEmptyRows: 0,
        warnings: [],
        errors: [`File "${fileName}" is missing xl/workbook.xml and is not a valid .xlsx workbook.`],
      };
    }

    const sharedStringsBuf = entries.get("xl/sharedStrings.xml");
    const sharedStrings = sharedStringsBuf
      ? parseSharedStrings(sharedStringsBuf.toString("utf8"))
      : [];
    const stylesBuf = entries.get("xl/styles.xml");
    const dateStyleIndexes = parseSheetDateStyleIndexes(stylesBuf?.toString("utf8"));

    // Resolve sheet names -> target xml paths
    const relTargets = new Map<string, string>();
    const relsBuf = entries.get("xl/_rels/workbook.xml.rels");
    if (relsBuf) {
      const relRegex = /<Relationship\b([^>]*)\/?>/g;
      let m: RegExpExecArray | null;
      const relsXml = relsBuf.toString("utf8");
      while ((m = relRegex.exec(relsXml)) !== null) {
        const idM = m[1].match(/\bId="([^"]+)"/);
        const tgtM = m[1].match(/\bTarget="([^"]+)"/);
        if (idM && tgtM) {
          const cleanTarget = tgtM[1].replace(/^\/+/, "");
          const normalized = cleanTarget.startsWith("xl/")
            ? cleanTarget
            : `xl/${cleanTarget}`;
          relTargets.set(idM[1], normalized);
        }
      }
    }

    const sheets: Array<{ name: string; path: string }> = [];
    const wbXml = workbookBuf.toString("utf8");
    const sheetTagRegex = /<sheet\b([^>]*)\/?>/g;
    let sMatch: RegExpExecArray | null;
    while ((sMatch = sheetTagRegex.exec(wbXml)) !== null) {
      const nameM = sMatch[1].match(/\bname="([^"]*)"/);
      const ridM = sMatch[1].match(/\br:id="([^"]+)"/);
      const sheetName = nameM ? decodeXmlEntities(nameM[1]) : `Sheet ${sheets.length + 1}`;
      const path = ridM ? relTargets.get(ridM[1]) : undefined;
      if (path && entries.has(path)) {
        sheets.push({ name: sheetName, path });
      }
    }

    if (sheets.length === 0) {
      for (const name of Array.from(entries.keys()).sort()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) {
          sheets.push({ name: name.split("/").pop() || "Sheet1", path: name });
        }
      }
    }

    const records: ExtractedExcelCandidateRecord[] = [];
    const workbookWarnings: string[] = [];
    let skippedEmptyRows = 0;

    for (const sheet of sheets) {
      const sheetBuf = entries.get(sheet.path);
      if (!sheetBuf) continue;
      const rows = parseWorksheetRows(
        sheetBuf.toString("utf8"),
        sharedStrings,
        dateStyleIndexes
      );

      const nonEmptyRows = rows.filter((r) => r.cells.some((c) => c.trim().length > 0));
      skippedEmptyRows += Math.max(0, rows.length - nonEmptyRows.length);

      if (nonEmptyRows.length === 0) {
        continue;
      }

      const headerRow = nonEmptyRows[0];
      const recognizedCount = headerRow.cells.filter(isRecognizedHeaderCell).length;
      const hasLikelyHeader = recognizedCount >= 1;
      const headers = hasLikelyHeader
        ? headerRow.cells.map((c, idx) => normalizeHeaderToLabel(c, idx))
        : headerRow.cells.map((_c, idx) => `Column ${idx + 1}`);

      const dataRows = hasLikelyHeader ? nonEmptyRows.slice(1) : nonEmptyRows;
      if (hasLikelyHeader && dataRows.length === 0) {
        workbookWarnings.push(
          `Sheet "${sheet.name}" contains only a header row and no candidate records.`
        );
        continue;
      }

      const sheetAmbiguous = !hasLikelyHeader;
      if (sheetAmbiguous) {
        workbookWarnings.push(
          `Sheet "${sheet.name}" has no clearly recognizable biodata headers; extracted rows were preserved as custom columns for manual review.`
        );
      }

      for (const row of dataRows) {
        const hasValue = row.cells.some((c) => c.trim().length > 0);
        if (!hasValue) {
          skippedEmptyRows++;
          continue;
        }

        const rawValues: Record<string, string> = {};
        const lines: string[] = [];
        const maxCols = Math.max(headers.length, row.cells.length);
        for (let c = 0; c < maxCols; c++) {
          const val = (row.cells[c] || "").trim();
          if (!val) continue;
          const label = headers[c] || `Column ${c + 1}`;
          rawValues[label] = val;
          lines.push(`${label}: ${val}`);
        }

        if (lines.length === 0) {
          skippedEmptyRows++;
          continue;
        }

        const rowWarnings: string[] = [];
        if (sheetAmbiguous) {
          rowWarnings.push(
            `Ambiguous Excel header layout in sheet "${sheet.name}" row ${row.rowNumber}. Please verify mapped fields.`
          );
        }

        records.push({
          sheetName: sheet.name,
          rowNumber: row.rowNumber,
          headers,
          rawValues,
          formattedText: lines.join("\n"),
          ambiguousStructure: sheetAmbiguous,
          warnings: rowWarnings,
        });
      }
    }

    return {
      success: true,
      fileName,
      fileSize: uint8.byteLength,
      records,
      skippedEmptyRows,
      warnings: workbookWarnings,
    };
  } catch (err) {
    return {
      success: false,
      fileName,
      fileSize: uint8.byteLength,
      records: [],
      skippedEmptyRows: 0,
      warnings: [],
      errors: [`Failed to parse Excel workbook "${fileName}": ${(err as Error).message}`],
    };
  }
}
