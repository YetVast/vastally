import {
  DocumentExtractionResult,
  DocumentType,
  ExtractionProgressCallback,
} from "@/types/document";
import { extractPdf } from "./pdfExtractor";
import { extractImageText } from "./imageExtractor";

/**
 * Inspects binary data magic bytes to determine the true document format.
 */
export function detectDocumentType(buffer: Uint8Array, mimeType?: string, fileName?: string): DocumentType {
  // Check PDF signature: %PDF- (0x25, 0x50, 0x44, 0x46)
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return "pdf";
  }

  // Check PNG signature: 0x89, 0x50, 0x4E, 0x47
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image";
  }

  // Check JPEG signature: 0xFF, 0xD8, 0xFF
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return "image";
  }

  // Check WEBP signature: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return "image";
  }

  // Fallback to MIME or extension if buffer is small
  if (mimeType) {
    if (mimeType.includes("pdf")) return "pdf";
    if (mimeType.includes("image") || mimeType.includes("jpeg") || mimeType.includes("png") || mimeType.includes("webp")) return "image";
  }

  if (fileName) {
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".pdf")) return "pdf";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png") || lower.endsWith(".webp")) return "image";
  }

  return "unknown";
}

/**
 * Universal document extraction entry point supporting PDF, JPEG, and PNG.
 */
export async function extractDocument(
  source: File | Blob | ArrayBuffer | Uint8Array,
  fileName: string,
  mimeType?: string,
  onProgress?: ExtractionProgressCallback
): Promise<DocumentExtractionResult> {
  let uint8Data: Uint8Array;

  // Convert source to Uint8Array
  if (source instanceof Uint8Array) {
    uint8Data = source;
  } else if (source instanceof ArrayBuffer) {
    uint8Data = new Uint8Array(source);
  } else if (typeof (source as Blob).arrayBuffer === "function") {
    const ab = await (source as Blob).arrayBuffer();
    uint8Data = new Uint8Array(ab);
  } else {
    return {
      success: false,
      documentType: "unknown",
      fileName,
      fileSize: 0,
      extractionMethod: "embedded_text",
      extractedText: "",
      pages: [],
      errors: ["Unsupported file source provided."],
    };
  }

  if (uint8Data.byteLength === 0) {
    return {
      success: false,
      documentType: "unknown",
      fileName,
      fileSize: 0,
      extractionMethod: "embedded_text",
      extractedText: "",
      pages: [],
      errors: ["Uploaded file is empty (0 bytes)."],
    };
  }

  if (onProgress) {
    onProgress({
      stage: "DOCUMENT_UPLOADED",
      percent: 5,
      message: `Analyzing file ${fileName}...`,
    });
  }

  const docType = detectDocumentType(uint8Data, mimeType, fileName);

  if (docType === "pdf") {
    return extractPdf(uint8Data, fileName, onProgress);
  }

  if (docType === "image") {
    try {
      if (onProgress) {
        onProgress({
          stage: "EXTRACTING_CONTENT",
          percent: 25,
          message: "Running OCR on image...",
        });
      }

      const ocrResult = await extractImageText(uint8Data, (percent) => {
        if (onProgress) {
          onProgress({
            stage: "EXTRACTING_CONTENT",
            percent: 25 + Math.round((percent / 100) * 60),
            message: `Running OCR on image (${percent}%)...`,
          });
        }
      });

      return {
        success: true,
        documentType: "image",
        fileName,
        fileSize: uint8Data.byteLength,
        extractionMethod: "ocr",
        extractedText: ocrResult.text,
        confidence: ocrResult.confidence,
        pages: [
          {
            pageNumber: 1,
            text: ocrResult.text,
            method: "ocr",
            confidence: ocrResult.confidence,
          },
        ],
      };
    } catch (err) {
      return {
        success: false,
        documentType: "image",
        fileName,
        fileSize: uint8Data.byteLength,
        extractionMethod: "ocr",
        extractedText: "",
        pages: [],
        errors: [(err as Error).message],
      };
    }
  }

  return {
    success: false,
    documentType: "unknown",
    fileName,
    fileSize: uint8Data.byteLength,
    extractionMethod: "embedded_text",
    extractedText: "",
    pages: [],
    errors: [
      `Unsupported file format for "${fileName}". Only PDF, JPEG, and PNG documents are supported.`,
    ],
  };
}
