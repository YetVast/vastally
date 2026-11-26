import { getOcrWorker } from "./workerManager";

export interface ImageOcrResult {
  text: string;
  confidence: number;
}

/**
 * Performs OCR on an image file, blob, buffer, or data URL using Tesseract.js.
 */
export async function extractImageText(
  imageSource: Blob | File | ArrayBuffer | Uint8Array | string,
  onProgress?: (percent: number) => void
): Promise<ImageOcrResult> {
  try {
    const worker = await getOcrWorker();

    let inputData: any = imageSource;
    if (imageSource instanceof ArrayBuffer) {
      inputData = Buffer.from(imageSource);
    } else if (imageSource instanceof Uint8Array) {
      inputData = Buffer.from(imageSource.buffer, imageSource.byteOffset, imageSource.byteLength);
    }

    const { data } = await worker.recognize(inputData);
    const confidence = typeof data.confidence === "number" ? Math.round(data.confidence) : 0;
    const text = (data.text || "").trim();

    if (onProgress) {
      onProgress(100);
    }

    return {
      text,
      confidence,
    };
  } catch (error) {
    console.error("Image OCR failed:", error);
    throw new Error(`Failed to extract text from image: ${(error as Error).message}`);
  }
}
