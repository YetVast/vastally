import type { UploadKind } from "@/lib/seeker/file-validation";
import { HttpError } from "@/lib/errors";
import { extractWordText } from "./docxExtractor";
import { extractExcelRecords, type ExcelContent } from "./excelExtractor";
import { readImageText } from "./imageText";
import { readPdfText } from "./pdfText";

export interface DocumentContent {
  text: string;
  /** How the text was obtained, kept with the profile. */
  method: "embedded_text" | "ocr" | "ocr_client_canvas" | "docx_xml" | "xlsx_xml";
  warnings: string[];
  /** Only for a workbook, where every row is a candidate. */
  records?: ExcelContent["records"];
}

const unreadable = (message: string) => new HttpError(422, message, "EXTRACTION_FAILED");

async function readPdf(
  buffer: Buffer,
  fileName: string,
  scannedText: string | undefined
): Promise<DocumentContent> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const { text, characters, pagesWithoutText } = await readPdfText(
    pdfjs,
    new Uint8Array(buffer),
    fileName
  );
  if (characters >= 15) {
    return {
      text,
      method: "embedded_text",
      warnings:
        pagesWithoutText.length > 0
          ? [
              `Page ${pagesWithoutText.join(", ")} of "${fileName}" has little or no text. If it is a scan, please add its details yourself.`,
            ]
          : [],
    };
  }
  if (scannedText) return { text: scannedText, method: "ocr_client_canvas", warnings: [] };
  throw new HttpError(
    422,
    `PDF "${fileName}" is a scan, so its text has to be recognised in the browser first.`,
    "NEEDS_CLIENT_OCR"
  );
}

/**
 * Reads the text of an uploaded file on the server. Recognising the text of a scanned PDF needs
 * a browser to draw its pages: the server asks for that, and gets it as `scannedText`.
 */
export async function readDocument(file: {
  buffer: Buffer;
  fileName: string;
  kind: UploadKind;
  scannedText?: string;
}): Promise<DocumentContent> {
  const { buffer, fileName, kind } = file;
  switch (kind) {
    case "pdf":
      return readPdf(buffer, fileName, file.scannedText?.trim());
    case "image": {
      const { text, confidence } = await readImageText(buffer);
      if (!text) throw unreadable(`No readable text was found in "${fileName}".`);
      return {
        text,
        method: "ocr",
        warnings:
          confidence > 0 && confidence < 50
            ? [`"${fileName}" was hard to read (${confidence}% sure). Please check every field.`]
            : [],
      };
    }
    case "word": {
      const text = extractWordText(buffer, fileName);
      if (!text) throw unreadable(`Word document "${fileName}" holds no text.`);
      return { text, method: "docx_xml", warnings: [] };
    }
    case "excel": {
      const { records, warnings } = extractExcelRecords(buffer, fileName);
      if (records.length === 0) {
        throw unreadable([`Workbook "${fileName}" holds no candidates.`, ...warnings].join(" "));
      }
      const text = records.map((record) => record.text).join("\n\n");
      return { text, method: "xlsx_xml", warnings, records };
    }
  }
}
