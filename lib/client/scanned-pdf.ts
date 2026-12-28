import type { PDFPageProxy } from "pdfjs-dist";
import { readImageText } from "@/lib/document-processing/extraction/imageText";
import { readPdfText } from "@/lib/document-processing/extraction/pdfText";

/** Browsers refuse, or run out of memory on, much larger drawings. */
const MAX_CANVAS_PIXELS = 12_000_000;

async function recognisePage(page: PDFPageProxy): Promise<string> {
  const size = page.getViewport({ scale: 1 });
  // Twice the normal size reads best.
  const scale = Math.min(2, Math.sqrt(MAX_CANVAS_PIXELS / (size.width * size.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  try {
    await page.render({ canvas, viewport }).promise;
    return (await readImageText(canvas)).text;
  } finally {
    canvas.width = canvas.height = 0;
  }
}

/** Recognises the text of a scanned PDF. Drawing its pages is something only a browser can do. */
export async function readScannedPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  // The condition keeps the browser's worker out of the version of this file for the server.
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc ||= new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();
  }
  const data = new Uint8Array(await file.arrayBuffer());
  const { text, characters } = await readPdfText(pdfjs, data, file.name, recognisePage);
  if (!characters) throw new Error(`No readable text was found in "${file.name}".`);
  return text;
}
