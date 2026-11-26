export type DocumentType = "pdf" | "image" | "unknown";
export type ExtractionMethod = "embedded_text" | "ocr" | "hybrid";

export type ExtractionStage =
  | "DOCUMENT_UPLOADED"
  | "EXTRACTING_CONTENT"
  | "IDENTIFYING_FIELDS"
  | "STRUCTURING_JSON"
  | "VALIDATING_INFO"
  | "READY_FOR_REVIEW";

export interface ExtractionPageResult {
  pageNumber: number;
  text: string;
  method: "embedded_text" | "ocr";
  confidence?: number;
  error?: string;
}

export interface DocumentExtractionResult {
  success: boolean;
  documentType: DocumentType;
  fileName: string;
  fileSize: number;
  extractionMethod: ExtractionMethod;
  extractedText: string;
  pages: ExtractionPageResult[];
  errors?: string[];
  confidence?: number;
}

export interface ExtractionProgressUpdate {
  stage: ExtractionStage;
  percent: number;
  message: string;
}

export type ExtractionProgressCallback = (update: ExtractionProgressUpdate) => void;
