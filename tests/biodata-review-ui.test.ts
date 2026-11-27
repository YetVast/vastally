import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

// Vitest runs with tsconfig jsx:"preserve" -> esbuild classic runtime expects global React
(globalThis as unknown as { React: typeof React }).React = React;

describe("BiodataReviewEditor UI Rendering & Field Coverage", () => {
  it("renders all extracted fields for the John Smith sample without duplicates or false personalDescription", () => {
    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

    const html = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: parsed,
        documentFileName: "john_smith_biodata.png",
        onSubmit: () => {},
      })
    );

    // Candidate name populated, no multiple-candidates banner for "Bio-Data"
    expect(html).toContain('value="John Smith"');
    expect(html).not.toContain("Multiple Possible Names Detected");

    // Personal Information fields
    expect(html).toContain('value="1997-07-27"');
    expect(html).toContain('value="10:43 PM"');
    expect(html).toContain('value="Kuala Lumpur, Malaysia"');
    expect(html).toContain('value="5ft 7inch"');
    expect(html).toContain('value="Fair"');
    expect(html).toContain('value="Hindu"');
    expect(html).toContain('value="Kapu"');
    expect(html).toContain('value="27 Lakh/Annum"');
    expect(html).toContain('value="+10911922933"');
    expect(html).toContain('value="+17611711811"');
    expect(html).toContain('value="Pentagon, Washington DC, USA"');

    // Education & Employment fields
    expect(html).toContain('value="BTech"');
    expect(html).toContain('value="Computer Science"');
    expect(html).toContain('value="Software Engineer - Team Lead"');
    expect(html).toContain('value="MayTech India Private Limited"');
    expect(html).toContain('value="Hyderabad"');

    // Structured Family Details (all 6 fields)
    expect(html).toContain("Father&#x27;s Name");
    expect(html).toContain('value="Jack Daniels"');
    expect(html).toContain("Father&#x27;s Occupation");
    expect(html).toContain('value="Pilot"');
    expect(html).toContain("Mother&#x27;s Name");
    expect(html).toContain('value="Dayana Diesel"');
    expect(html).toContain("Mother&#x27;s Occupation");
    expect(html).toContain('value="Hollywood Actress"');
    expect(html).toContain("Brother&#x27;s Name");
    expect(html).toContain('value="Nethan Benzhmen"');
    expect(html).toContain("Brother&#x27;s Occupation");
    expect(html).toContain('value="FDI"');

    // Custom / Horoscope fields
    expect(html).toContain('value="Rashi"');
    expect(html).toContain('value="Midhuna/Gemini"');
    expect(html).toContain('value="Star"');
    expect(html).toContain('value="Jaista"');
    expect(html).toContain('value="Gothram"');
    expect(html).toContain('value="Paidipalla"');

    // Personal description textarea remains empty (not "Data")
    expect(html).not.toContain(">Data</textarea>");

    // No duplicate sections
    expect(html.match(/1\. Personal Information/g)).toHaveLength(1);
    expect(html.match(/2\. Education Qualifications/g)).toHaveLength(1);
    expect(html.match(/3\. Employment &amp; Work Experience/g)).toHaveLength(1);
    expect(html.match(/4\. Family, Horoscope &amp; Additional Details/g)).toHaveLength(1);
    expect(html).not.toContain("5. Unclassified Information");
  });

  it("renders confirmation prompt for multiple candidate names and review panel for unclassified lines", () => {
    const parsed = parseBiodata(`
      Bio-Data
      John Smith
      Jonathan Smith
      Personal Details
      DOB: 03/04/1995
      Unlabelled note about relocation flexibility
    `);

    const html = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: parsed,
        documentFileName: "ambiguous.pdf",
        onSubmit: () => {},
      })
    );

    expect(html).toContain("Confirmation Required: Multiple Possible Names Detected");
    expect(html).toContain("Format ambiguous. Please confirm your exact Date of Birth");
    expect(html).toContain("5. Unclassified Information (Review Required)");
    expect(html).toContain("Unlabelled note about relocation flexibility");
  });
});
