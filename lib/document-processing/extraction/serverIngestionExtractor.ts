import { extractImageText } from "./imageExtractor";
import { extractPdf } from "./pdfExtractor";
import { extractWordDocument } from "./docxExtractor";
import {
  extractExcelWorkbook,
  type ExtractedExcelCandidateRecord,
} from "./excelExtractor";
import type { IngestionFileKind } from "./bulkFileValidation";

export interface ServerExtractedDocument {
  success: boolean;
  fileKind: IngestionFileKind;
  extractionMethod: string;
  extractedText: string;
  excelRecords?: ExtractedExcelCandidateRecord[];
  skippedEmptyRows?: number;
  needsClientOcr?: boolean;
  warnings: string[];
  errors: string[];
}

/**
 * Server-side extraction dispatcher handling PDFs (digital text), images (OCR),
 * `.docx` Word documents (OOXML XML), and `.xlsx` Excel workbooks (OOXML XML).
 *
 * When a PDF contains scanned pages without embedded digital text in a Node.js runtime
 * without HTML Canvas, sets `needsClientOcr: true` so the client can safely run the
 * existing browser-side `scannedPdfExtractor` + Tesseract OCR pipeline and resubmit.
 */
export async function extractUploadedFileServerSide(params: {
  buffer: Buffer;
  fileName: string;
  fileKind: IngestionFileKind;
  clientScannedPdfText?: string;
}): Promise<ServerExtractedDocument> {
  const { buffer, fileName, fileKind, clientScannedPdfText } = params;

  if (fileKind === "pdf") {
    const pdfRes = await extractPdf(new Uint8Array(buffer), fileName);
    if (!pdfRes.success) {
      return {
        success: false,
        fileKind,
        extractionMethod: pdfRes.extractionMethod,
        extractedText: "",
        warnings: [],
        errors: pdfRes.errors || [`Failed to parse PDF "${fileName}".`],
      };
    }

    const alphaNumCount = (pdfRes.extractedText.match(/[\p{L}\p{N}]/gu) || []).length;
    const hadCanvasError = pdfRes.pages.some(
      (p) => p.error && /canvas rendering is not supported/i.test(p.error)
    );

    if (alphaNumCount >= 15) {
      return {
        success: true,
        fileKind,
        extractionMethod: pdfRes.extractionMethod,
        extractedText: pdfRes.extractedText,
        warnings: pdfRes.errors || [],
        errors: [],
      };
    }

    // Verified scanned PDF with insufficient embedded text: accept browser-side canvas OCR text if supplied
    if (clientScannedPdfText && clientScannedPdfText.trim().length > 0) {
      return {
        success: true,
        fileKind,
        extractionMethod: "ocr_client_canvas",
        extractedText: clientScannedPdfText.trim(),
        warnings: [],
        errors: [],
      };
    }

    if (hadCanvasError || pdfRes.pages.length > 0) {
      return {
        success: false,
        fileKind,
        extractionMethod: "ocr",
        extractedText: "",
        needsClientOcr: true,
        warnings: [],
        errors: [
          `PDF "${fileName}" appears to be scanned (no embedded digital text). Run browser OCR to extract its text.`,
        ],
      };
    }

    return {
      success: false,
      fileKind,
      extractionMethod: pdfRes.extractionMethod,
      extractedText: "",
      warnings: [],
      errors: [`No readable text could be extracted from PDF "${fileName}".`],
    };
  }

  if (fileKind === "image") {
    try {
      const ocrRes = await extractImageText(new Uint8Array(buffer));
      const trimmed = (ocrRes.text || "").trim();
      if (!trimmed) {
        return {
          success: false,
          fileKind,
          extractionMethod: "ocr",
          extractedText: "",
          warnings: [],
          errors: [
            `OCR completed for "${fileName}" but no readable text was detected.`,
          ],
        };
      }
      return {
        success: true,
        fileKind,
        extractionMethod: "ocr",
        extractedText: trimmed,
        warnings:
          ocrRes.confidence > 0 && ocrRes.confidence < 50
            ? [
                `OCR confidence for "${fileName}" was low (${ocrRes.confidence}%). Please verify extracted fields carefully.`,
              ]
            : [],
        errors: [],
      };
    } catch (err) {
      return {
        success: false,
        fileKind,
        extractionMethod: "ocr",
        extractedText: "",
        warnings: [],
        errors: [`OCR failed for "${fileName}": ${(err as Error).message}`],
      };
    }
  }

  if (fileKind === "docx" || fileKind === "doc") {
    const wordRes = extractWordDocument(buffer, fileName);
    if (!wordRes.success) {
      return {
        success: false,
        fileKind,
        extractionMethod: wordRes.extractionMethod,
        extractedText: "",
        warnings: [],
        errors: wordRes.errors || [`Failed to extract Word document "${fileName}".`],
      };
    }
    if (!wordRes.extractedText.trim()) {
      return {
        success: false,
        fileKind,
        extractionMethod: wordRes.extractionMethod,
        extractedText: "",
        warnings: [],
        errors: [`Word document "${fileName}" contains no readable text.`],
      };
    }
    return {
      success: true,
      fileKind,
      extractionMethod: wordRes.extractionMethod,
      extractedText: wordRes.extractedText,
      warnings: [],
      errors: [],
    };
  }

  if (fileKind === "xlsx" || fileKind === "xls") {
    const excelRes = extractExcelWorkbook(buffer, fileName);
    if (!excelRes.success) {
      return {
        success: false,
        fileKind,
        extractionMethod: "xlsx_xml",
        extractedText: "",
        warnings: excelRes.warnings,
        errors: excelRes.errors || [`Failed to extract Excel workbook "${fileName}".`],
      };
    }
    if (excelRes.records.length === 0) {
      return {
        success: false,
        fileKind,
        extractionMethod: "xlsx_xml",
        extractedText: "",
        excelRecords: [],
        skippedEmptyRows: excelRes.skippedEmptyRows,
        warnings: excelRes.warnings,
        errors: [
          `Excel workbook "${fileName}" contains no identifiable candidate rows (empty or header-only).`,
        ],
      };
    }
    return {
      success: true,
      fileKind,
      extractionMethod: "xlsx_xml",
      extractedText: excelRes.records.map((r) => r.formattedText).join("\n\n---\n\n"),
      excelRecords: excelRes.records,
      skippedEmptyRows: excelRes.skippedEmptyRows,
      warnings: excelRes.warnings,
      errors: [],
    };
  }

  return {
    success: false,
    fileKind,
    extractionMethod: "unknown",
    extractedText: "",
    warnings: [],
    errors: [`Unsupported file format for "${fileName}".`],
  };
}
