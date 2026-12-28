import type { PDFPageProxy } from "pdfjs-dist";
import { HttpError } from "@/lib/errors";

const MAX_PAGES = 300;
/** A page with fewer letters and digits than this is most likely a scan or a photo. */
const MIN_PAGE_CHARACTERS = 25;

export interface PdfText {
  /** The text of all pages, with a `--- Page 2 ---` line before each when there are several. */
  text: string;
  /** How many letters and digits the pages hold together. */
  characters: number;
  /** Numbers of the pages that hold little or no text of their own. */
  pagesWithoutText: number[];
}

const countCharacters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** Puts the pieces of text on a page back into lines. */
async function readPage(page: PDFPageProxy): Promise<string> {
  const { items } = await page.getTextContent();
  let text = "";
  let previousY: number | null = null;
  for (const item of items) {
    if (!("str" in item)) continue;
    const y = Math.round(item.transform[5]);
    if (text && !text.endsWith("\n")) {
      if (previousY !== null && Math.abs(y - previousY) > 8) text += "\n";
      else if (!text.endsWith(" ")) text += " ";
    }
    text += item.str;
    if (item.hasEOL && !text.endsWith("\n")) text += "\n";
    previousY = y;
  }
  return text.trim();
}

/**
 * Reads the text of a PDF. The browser and the server each bring the version of PDF.js that is
 * made for them. `readScan` is asked for the text of pages that hold none, and needs the
 * decoders that `BinaryDataFactory` loads for the kinds of pictures that scanners make.
 */
export async function readPdfText(
  pdfjs: Pick<typeof import("pdfjs-dist"), "getDocument" | "VerbosityLevel">,
  data: Uint8Array,
  fileName: string,
  scans: { readScan?: (page: PDFPageProxy) => Promise<string>; BinaryDataFactory?: object } = {}
): Promise<PdfText> {
  const { readScan, BinaryDataFactory } = scans;
  const loading = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    ...(BinaryDataFactory ? { BinaryDataFactory } : {}),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  });
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > MAX_PAGES) {
      throw new HttpError(
        422,
        `PDF "${fileName}" has ${pdf.numPages} pages. Please split it into files of at most ${MAX_PAGES} pages.`,
        "EXTRACTION_FAILED"
      );
    }
    const pages: string[] = [];
    const pagesWithoutText: number[] = [];
    let characters = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      let text = await readPage(page);
      if (countCharacters(text) < MIN_PAGE_CHARACTERS) {
        pagesWithoutText.push(number);
        if (readScan) text = (await readScan(page)) || text;
      }
      characters += countCharacters(text);
      pages.push(pdf.numPages > 1 ? `--- Page ${number} ---\n${text}` : text);
      page.cleanup();
    }
    return { text: pages.join("\n\n"), characters, pagesWithoutText };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const name = (error as Error).name;
    throw new HttpError(
      422,
      name === "PasswordException"
        ? `PDF "${fileName}" is protected with a password. Please upload a copy without one.`
        : `PDF "${fileName}" is damaged and could not be read.`,
      "EXTRACTION_FAILED"
    );
  } finally {
    await loading.destroy();
  }
}
