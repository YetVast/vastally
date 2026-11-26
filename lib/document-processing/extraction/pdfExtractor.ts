import * as pdfjs from "pdfjs-dist";
import {
  DocumentExtractionResult,
  ExtractionPageResult,
  ExtractionProgressCallback,
} from "@/types/document";
import { extractScannedPdfPage } from "./scannedPdfExtractor";

// Configure workerSrc for browser environment if running in browser
if (typeof window !== "undefined" && pdfjs.GlobalWorkerOptions) {
  if (!pdfjs.GlobalWorkerOptions.workerSrc) {
    const pdfVersion = pdfjs.version || "4.10.38";
    pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfVersion}/pdf.worker.min.mjs`;
  }
}

const MEANINGFUL_TEXT_THRESHOLD_CHARS = 25;

/**
 * Reconstructs clean, layout-preserving text from a page's TextContent items.
 */
function reconstructPageText(textContent: any): string {
  if (!textContent || !Array.isArray(textContent.items)) {
    return "";
  }

  const items = textContent.items as Array<{
    str?: string;
    hasEOL?: boolean;
    transform?: number[];
  }>;

  let pageText = "";
  let lastY: number | null = null;

  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const str = item.str;

    const y = item.transform ? Math.round(item.transform[5]) : null;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 8) {
      pageText += "\n";
    } else if (pageText.length > 0 && !pageText.endsWith("\n") && !pageText.endsWith(" ")) {
      pageText += " ";
    }

    pageText += str;
    if (item.hasEOL) {
      pageText += "\n";
    }
    lastY = y;
  }

  return pageText.trim();
}

/**
 * Extracts text from a PDF document supporting digital text, multi-page PDFs,
 * scanned pages, and mixed PDFs.
 */
export async function extractPdf(
  data: ArrayBuffer | Uint8Array,
  fileName: string,
  onProgress?: ExtractionProgressCallback
): Promise<DocumentExtractionResult> {
  const errors: string[] = [];
  const pages: ExtractionPageResult[] = [];
  let combinedText = "";

  const uint8Data = data instanceof Uint8Array ? data : new Uint8Array(data);

  try {
    if (onProgress) {
      onProgress({
        stage: "EXTRACTING_CONTENT",
        percent: 10,
        message: "Loading PDF document...",
      });
    }

    const loadingTask = pdfjs.getDocument({
      data: uint8Data,
      useSystemFonts: true,
    });

    const pdfDoc = await loadingTask.promise;
    const numPages = pdfDoc.numPages;

    if (numPages === 0) {
      return {
        success: true,
        documentType: "pdf",
        fileName,
        fileSize: uint8Data.byteLength,
        extractionMethod: "embedded_text",
        extractedText: "",
        pages: [],
        errors: ["PDF document contains 0 pages."],
      };
    }

    let hasEmbeddedText = false;
    let hasOcrText = false;

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      if (onProgress) {
        const percent = 10 + Math.round((pageNum / numPages) * 70);
        onProgress({
          stage: "EXTRACTING_CONTENT",
          percent,
          message: `Extracting page ${pageNum} of ${numPages}...`,
        });
      }

      try {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();
        const rawText = reconstructPageText(textContent);

        // Count meaningful characters (letters, digits)
        const alphanumericCount = (rawText.match(/[\p{L}\p{N}]/gu) || []).length;

        if (alphanumericCount >= MEANINGFUL_TEXT_THRESHOLD_CHARS) {
          // Page has meaningful embedded digital text
          hasEmbeddedText = true;
          pages.push({
            pageNumber: pageNum,
            text: rawText,
            method: "embedded_text",
            confidence: 100,
          });
        } else {
          // Page has insufficient text; fallback to rendering + OCR
          const ocrPage = await extractScannedPdfPage(page, pageNum);
          if (ocrPage.text.trim()) {
            hasOcrText = true;
          }
          pages.push(ocrPage);
        }
      } catch (pageErr) {
        const errMsg = `Error extracting page ${pageNum}: ${(pageErr as Error).message}`;
        errors.push(errMsg);
        pages.push({
          pageNumber: pageNum,
          text: "",
          method: "embedded_text",
          error: errMsg,
        });
      }
    }

    // Combine page texts with clear page dividers
    combinedText = pages
      .map((p) => (numPages > 1 ? `--- Page ${p.pageNumber} ---\n${p.text}` : p.text))
      .filter(Boolean)
      .join("\n\n");

    const extractionMethod =
      hasEmbeddedText && hasOcrText
        ? "hybrid"
        : hasOcrText
        ? "ocr"
        : "embedded_text";

    if (onProgress) {
      onProgress({
        stage: "EXTRACTING_CONTENT",
        percent: 90,
        message: "PDF text extraction complete.",
      });
    }

    return {
      success: true,
      documentType: "pdf",
      fileName,
      fileSize: uint8Data.byteLength,
      extractionMethod,
      extractedText: combinedText,
      pages,
      errors: errors.length > 0 ? errors : undefined,
    };
  } catch (error) {
    const err = error as Error;
    let message = `Failed to parse PDF document: ${err.message}`;

    if (err.name === "PasswordException") {
      message = "This PDF document is password-protected. Please provide an unlocked document.";
    } else if (err.name === "InvalidPDFException") {
      message = "The uploaded file is corrupt or not a valid PDF document.";
    }

    return {
      success: false,
      documentType: "pdf",
      fileName,
      fileSize: uint8Data.byteLength,
      extractionMethod: "embedded_text",
      extractedText: "",
      pages: [],
      errors: [message],
    };
  }
}
