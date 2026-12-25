import { isOle2MagicBytes, isZipMagicBytes } from "./bulkFileValidation";
import { decodeXmlEntities, listAndReadZipEntries } from "./zipReader";

export interface WordExtractionResult {
  success: boolean;
  fileName: string;
  fileSize: number;
  extractionMethod: "docx_xml";
  extractedText: string;
  errors?: string[];
}

function extractInlineXmlText(xmlFragment: string): string {
  const tokenRegex =
    /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab(?:\s[^>]*)?\/>|<w:br(?:\s[^>]*)?\/>|<w:cr(?:\s[^>]*)?\/>/g;
  let out = "";
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(xmlFragment)) !== null) {
    if (match[1] !== undefined) {
      out += decodeXmlEntities(match[1]);
    } else if (match[0].startsWith("<w:tab")) {
      out += "\t";
    } else {
      out += "\n";
    }
  }
  return out;
}

/**
 * Converts WordprocessingML (`word/document.xml`) into structured, line-preserving text,
 * formatting 2-column biodata tables as `Label: Value` lines so the existing parser maps
 * every row accurately.
 */
function parseWordDocumentXml(xml: string): string {
  const bodyMatch = xml.match(/<w:body(?:\s[^>]*)?>([\s\S]*)<\/w:body>/);
  const bodyXml = bodyMatch ? bodyMatch[1] : xml;
  const lines: string[] = [];

  // Process top-level tables and paragraphs in document order
  const blockRegex = /<w:tbl(?:\s[^>]*)?>[\s\S]*?<\/w:tbl>|<w:p(?:\s[^>]*)?>[\s\S]*?<\/w:p>|<w:p(?:\s[^>]*)?\/>/g;
  let blockMatch: RegExpExecArray | null;

  while ((blockMatch = blockRegex.exec(bodyXml)) !== null) {
    const block = blockMatch[0];
    if (block.startsWith("<w:tbl")) {
      const rowRegex = /<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/g;
      let rowMatch: RegExpExecArray | null;
      while ((rowMatch = rowRegex.exec(block)) !== null) {
        const rowXml = rowMatch[1];
        const cellTexts: string[] = [];
        const cellRegex = /<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/g;
        let cellMatch: RegExpExecArray | null;
        while ((cellMatch = cellRegex.exec(rowXml)) !== null) {
          const paraParts: string[] = [];
          const pRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
          let pMatch: RegExpExecArray | null;
          while ((pMatch = pRegex.exec(cellMatch[1])) !== null) {
            const text = extractInlineXmlText(pMatch[1]).replace(/\s+/g, " ").trim();
            if (text) paraParts.push(text);
          }
          const cellVal = paraParts.join(", ").trim();
          cellTexts.push(cellVal);
        }

        const nonEmpty = cellTexts.filter((c) => c.length > 0);
        if (nonEmpty.length === 0) continue;

        if (cellTexts.length === 2 && cellTexts[0] && cellTexts[1]) {
          const label = cellTexts[0].replace(/:\s*$/, "").trim();
          lines.push(`${label}: ${cellTexts[1]}`);
        } else {
          lines.push(nonEmpty.join(" | "));
        }
      }
      lines.push("");
    } else {
      const rawText = extractInlineXmlText(block);
      const splitLines = rawText.split("\n");
      for (const ln of splitLines) {
        const cleaned = ln.replace(/\t+/g, " ").replace(/ {2,}/g, " ").trim();
        lines.push(cleaned);
      }
    }
  }

  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts text from a `.docx` Word document server-side without external npm dependencies.
 * Legacy binary `.doc` (OLE2) files return a clear, actionable conversion message.
 */
export function extractWordDocument(
  data: Uint8Array | Buffer,
  fileName: string
): WordExtractionResult {
  const uint8 = data instanceof Uint8Array ? data : new Uint8Array(data);

  if (uint8.byteLength === 0) {
    return {
      success: false,
      fileName,
      fileSize: 0,
      extractionMethod: "docx_xml",
      extractedText: "",
      errors: [`Word document "${fileName}" is empty (0 bytes).`],
    };
  }

  if (isOle2MagicBytes(uint8)) {
    return {
      success: false,
      fileName,
      fileSize: uint8.byteLength,
      extractionMethod: "docx_xml",
      extractedText: "",
      errors: [
        `Legacy binary Word format (.doc) for "${fileName}" is not supported by the built-in XML extractor. Please save or export it as .docx or .pdf and retry.`,
      ],
    };
  }

  if (!isZipMagicBytes(uint8)) {
    return {
      success: false,
      fileName,
      fileSize: uint8.byteLength,
      extractionMethod: "docx_xml",
      extractedText: "",
      errors: [`File "${fileName}" is corrupted or not a valid .docx document.`],
    };
  }

  try {
    const entries = listAndReadZipEntries(uint8, (name) =>
      name === "word/document.xml" || /^word\/header\d*\.xml$/.test(name)
    );
    const docXmlBuf = entries.get("word/document.xml");
    if (!docXmlBuf) {
      return {
        success: false,
        fileName,
        fileSize: uint8.byteLength,
        extractionMethod: "docx_xml",
        extractedText: "",
        errors: [
          `File "${fileName}" does not contain word/document.xml and may not be a valid .docx file.`,
        ],
      };
    }

    const parts: string[] = [];
    for (const [name, buf] of entries.entries()) {
      if (/^word\/header\d*\.xml$/.test(name)) {
        const hdr = parseWordDocumentXml(buf.toString("utf8"));
        if (hdr) parts.push(hdr);
      }
    }
    const bodyText = parseWordDocumentXml(docXmlBuf.toString("utf8"));
    if (bodyText) parts.push(bodyText);

    const extractedText = parts.join("\n\n").trim();
    return {
      success: true,
      fileName,
      fileSize: uint8.byteLength,
      extractionMethod: "docx_xml",
      extractedText,
    };
  } catch (err) {
    return {
      success: false,
      fileName,
      fileSize: uint8.byteLength,
      extractionMethod: "docx_xml",
      extractedText: "",
      errors: [`Failed to parse Word document "${fileName}": ${(err as Error).message}`],
    };
  }
}
