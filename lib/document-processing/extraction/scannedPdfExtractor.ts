import { extractImageText } from "./imageExtractor";
import { ExtractionPageResult } from "@/types/document";

/**
 * Renders a scanned PDF page without usable digital text to an HTML Canvas
 * and performs OCR using the Tesseract.js worker.
 */
export async function extractScannedPdfPage(
  pdfPage: any,
  pageNumber: number,
  onProgress?: (percent: number) => void
): Promise<ExtractionPageResult> {
  // If in browser environment with Canvas support
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    try {
      const viewport = pdfPage.getViewport({ scale: 2.0 }); // 2x scale for OCR clarity
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        throw new Error("Unable to obtain 2D canvas rendering context.");
      }

      await pdfPage.render({
        canvasContext: ctx,
        viewport,
      }).promise;

      const dataUrl = canvas.toDataURL("image/png");
      const ocrResult = await extractImageText(dataUrl, onProgress);

      return {
        pageNumber,
        text: ocrResult.text,
        method: "ocr",
        confidence: ocrResult.confidence,
      };
    } catch (err) {
      console.warn(`Scanned PDF page ${pageNumber} rendering failed:`, err);
      return {
        pageNumber,
        text: "",
        method: "ocr",
        confidence: 0,
        error: (err as Error).message,
      };
    }
  }

  // In Node.js / test environment without DOM canvas, return notice
  return {
    pageNumber,
    text: "",
    method: "ocr",
    confidence: 0,
    error: "Canvas rendering is not supported in this environment.",
  };
}
