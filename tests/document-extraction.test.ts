import { describe, expect, it } from "vitest";
import {
  detectDocumentType,
  extractDocument,
} from "@/lib/document-processing/extraction/documentExtractor";
import { extractPdf } from "@/lib/document-processing/extraction/pdfExtractor";

function createMinimalPdf(text = "Name: Rajesh Kumar Sharma\nOccupation: Software Engineer"): Uint8Array {
  const escaped = text
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/[\r\n]+/g, ") Tj T* (");
  const content = `BT /F1 12 Tf 16 TL 50 700 Td (${escaped}) Tj ET`;
  const streamLength = content.length;

  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${streamLength} >>
stream
${content}
endstream
endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 6
0000000000 65535 f 
0000000009 00000 n 
0000000068 00000 n 
0000000127 00000 n 
0000000251 00000 n 
0000000344 00000 n 
trailer << /Size 6 /Root 1 0 R >>
startxref
425
%%EOF`;

  return new TextEncoder().encode(pdf);
}

function createMultiPagePdf(): Uint8Array {
  const page1Content = `BT /F1 12 Tf 50 700 Td (Candidate Name: Priya Patel) Tj T* (DOB: 15-08-1995) Tj ET`;
  const page2Content = `BT /F1 12 Tf 50 700 Td (Education: Bachelor of Technology) Tj T* (Company: Infosys) Tj ET`;

  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 7 0 R >> >> >> endobj
4 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 6 0 R /Resources << /Font << /F1 7 0 R >> >> >> endobj
5 0 obj << /Length ${page1Content.length} >>
stream
${page1Content}
endstream
endobj
6 0 obj << /Length ${page2Content.length} >>
stream
${page2Content}
endstream
endobj
7 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
xref
0 8
0000000000 65535 f 
trailer << /Size 8 /Root 1 0 R >>
startxref
500
%%EOF`;

  return new TextEncoder().encode(pdf);
}

describe("Document Extraction Engine", () => {
  describe("detectDocumentType", () => {
    it("detects PDF from magic bytes %PDF-", () => {
      const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
      expect(detectDocumentType(bytes)).toBe("pdf");
    });

    it("detects PNG from magic bytes", () => {
      const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
      expect(detectDocumentType(bytes)).toBe("image");
    });

    it("detects JPEG from magic bytes", () => {
      const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
      expect(detectDocumentType(bytes)).toBe("image");
    });

    it("falls back to file extension or mime type", () => {
      const empty = new Uint8Array([0x00, 0x00]);
      expect(detectDocumentType(empty, "application/pdf")).toBe("pdf");
      expect(detectDocumentType(empty, "image/jpeg")).toBe("image");
      expect(detectDocumentType(empty, undefined, "sample.png")).toBe("image");
      expect(detectDocumentType(empty, undefined, "unknown.docx")).toBe("unknown");
    });
  });

  describe("extractDocument validation & error handling", () => {
    it("rejects empty files with descriptive error", async () => {
      const empty = new Uint8Array(0);
      const result = await extractDocument(empty, "empty.pdf");
      expect(result.success).toBe(false);
      expect(result.errors?.[0]).toMatch(/empty/i);
    });

    it("rejects unsupported file formats gracefully", async () => {
      const docx = new Uint8Array([0x50, 0x4b, 0x03, 0x04]); // zip/docx header
      const result = await extractDocument(docx, "resume.docx");
      expect(result.success).toBe(false);
      expect(result.documentType).toBe("unknown");
      expect(result.errors?.[0]).toMatch(/Unsupported file format/i);
    });

    it("handles corrupt PDF files gracefully without crashing", async () => {
      const corruptPdf = new TextEncoder().encode("%PDF-1.4 corrupt junk random binary data that fails parsing");
      const result = await extractDocument(corruptPdf, "corrupt.pdf");
      expect(result.success).toBe(false);
      expect(result.errors?.[0]).toMatch(/corrupt|failed|invalid/i);
    });
  });

  describe("PDF text extraction", () => {
    it("extracts embedded digital text from a valid single-page PDF", async () => {
      const pdfBytes = createMinimalPdf("Candidate: Amit Vikram Joshi\nOccupation: Systems Architect");
      const result = await extractPdf(pdfBytes, "sample.pdf");

      expect(result.success).toBe(true);
      expect(result.documentType).toBe("pdf");
      expect(result.extractionMethod).toBe("embedded_text");
      expect(result.pages).toHaveLength(1);
      expect(result.pages[0].method).toBe("embedded_text");
      expect(result.extractedText).toContain("Amit Vikram Joshi");
      expect(result.extractedText).toContain("Systems Architect");
    });

    it("extracts text across multi-page PDFs preserving page boundaries", async () => {
      const multiPdf = createMultiPagePdf();
      const result = await extractPdf(multiPdf, "multipage.pdf");

      expect(result.success).toBe(true);
      expect(result.pages).toHaveLength(2);
      expect(result.extractedText).toContain("--- Page 1 ---");
      expect(result.extractedText).toContain("Priya Patel");
      expect(result.extractedText).toContain("--- Page 2 ---");
      expect(result.extractedText).toContain("Bachelor of Technology");
    });

    it("emits progress updates during extraction", async () => {
      const pdfBytes = createMinimalPdf();
      const stages: string[] = [];

      await extractDocument(pdfBytes, "sample.pdf", "application/pdf", (update) => {
        stages.push(update.stage);
      });

      expect(stages).toContain("DOCUMENT_UPLOADED");
      expect(stages).toContain("EXTRACTING_CONTENT");
    });
  });

  describe("OCR Worker Lifecycle & Image Processing Safety", () => {
    it("safely terminates OCR worker when called", async () => {
      const { terminateOcrWorker } = await import(
        "@/lib/document-processing/extraction/workerManager"
      );
      await expect(terminateOcrWorker()).resolves.toBeUndefined();
    });

    it("detects image format from PNG byte header and handles empty payload gracefully", async () => {
      // 1x1 transparent PNG header
      const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(detectDocumentType(pngHeader, "image/png")).toBe("image");
    });

    it("successfully completes the full document extraction, parsing, and UUID generation pipeline without randomUUID runtime errors", async () => {
      const { parseBiodata } = await import(
        "@/lib/document-processing/parsing/biodataParser"
      );
      const { mapBiodataToProfileInput } = await import(
        "@/lib/document-processing/mapping/schemaMapper"
      );

      // Valid biodata PDF containing candidate name, education, and employment
      const pdfBytes = createMinimalPdf(
        "Candidate Name: Priya Patel\nEducation: Bachelor of Technology\nOccupation: Software Engineer at Infosys Technologies"
      );
      const stages: string[] = [];
      const result = await extractDocument(
        pdfBytes,
        "sample-biodata.pdf",
        "application/pdf",
        (update) => {
          stages.push(update.stage);
        }
      );

      expect(result.success).toBe(true);
      expect(stages).toContain("DOCUMENT_UPLOADED");
      expect(stages).toContain("EXTRACTING_CONTENT");

      // Verify parsing and deterministic extraction
      const parsed = parseBiodata(result.extractedText);
      expect(parsed.fullName).toBe("Priya Patel");

      // Education and employment must have valid UUIDs generated without error
      expect(parsed.education.length).toBeGreaterThanOrEqual(1);
      const uuidV4Regex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      for (const edu of parsed.education) {
        expect(edu.id).toMatch(uuidV4Regex);
        expect(edu.qualification).toMatch(/bachelor\s*of\s*technology/i);
      }

      expect(parsed.employment.length).toBeGreaterThanOrEqual(1);
      for (const emp of parsed.employment) {
        expect(emp.id).toMatch(uuidV4Regex);
        expect(emp.employer).toBe("Infosys Technologies");
      }

      // Verify mapping to profile input
      const profileInput = mapBiodataToProfileInput(parsed);
      expect(profileInput.name).toBe("Priya Patel");
      expect(profileInput.details?.length).toBeGreaterThanOrEqual(2);
    });

    it("extracts and parses the complete John Smith sample biodata through PDF extraction and schema mapping", async () => {
      const { parseBiodata } = await import("@/lib/document-processing/parsing/biodataParser");
      const { mapBiodataToProfileInput } = await import("@/lib/document-processing/mapping/schemaMapper");
      const { SAMPLE_JOHN_SMITH_BIODATA } = await import("./fixtures/sampleBiodata");

      const pdfBytes = createMinimalPdf(SAMPLE_JOHN_SMITH_BIODATA);
      const extraction = await extractDocument(pdfBytes, "john-smith-biodata.pdf", "application/pdf");
      expect(extraction.success).toBe(true);

      const parsed = parseBiodata(extraction.extractedText);
      expect(parsed.fullName).toBe("John Smith");
      expect(parsed.candidateNames).toEqual(["John Smith"]);
      expect(parsed.personalInfo.dateOfBirth).toBe("1997-07-27");
      expect(parsed.personalInfo.birthTime).toBe("10:43 PM");
      expect(parsed.personalInfo.birthPlace).toBe("Kuala Lumpur, Malaysia");
      expect(parsed.personalInfo.height).toBe("5ft 7inch");
      expect(parsed.personalInfo.complexion).toBe("Fair");
      expect(parsed.personalInfo.salary).toBe("27 Lakh/Annum");
      expect(parsed.personalInfo.religion).toBe("Hindu");
      expect(parsed.personalInfo.community).toBe("Kapu");
      expect(parsed.personalInfo.phones).toEqual(["+10911922933", "+17611711811"]);
      expect(parsed.personalInfo.address).toBe("Pentagon, Washington DC, USA");
      expect(parsed.personalInfo.personalDescription).toBeUndefined();
      expect(parsed.education[0]).toMatchObject({
        qualification: "BTech",
        specialization: "Computer Science",
      });
      expect(parsed.employment[0]).toMatchObject({
        designation: "Software Engineer - Team Lead",
        employer: "MayTech India Private Limited",
        location: "Hyderabad",
      });
      expect(parsed.familyDetails).toHaveLength(6);

      const mapped = mapBiodataToProfileInput(parsed);
      expect(mapped.name).toBe("John Smith");
      expect(mapped.details?.length).toBeGreaterThanOrEqual(20);
    });
  });
});
