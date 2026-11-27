import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { BiodataPreview } from "@/components/document/BiodataPreview";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import {
  prepareBiodataSubmissionPayload,
  updateAdditionalDateEntry,
  updateAdditionalTimeEntry,
} from "@/lib/document-processing/mapping/biodataEditorState";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

// Vitest runs with tsconfig jsx:"preserve" -> esbuild classic runtime expects global React
(globalThis as unknown as { React: typeof React }).React = React;

describe("Simplified Biodata Review Editor, Date/Time Pickers & Preview", () => {
  it("renders exactly the 5 simplified sections without removed sections or renamed labels", () => {
    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

    const html = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: parsed,
        documentFileName: "john_smith_biodata.png",
        onSubmit: () => { },
      })
    );

    // 5 main sections only
    expect(html.match(/1\. Candidate Details/g)).toHaveLength(1);
    expect(html.match(/2\. Education/g)).toHaveLength(1);
    expect(html.match(/3\. Employment/g)).toHaveLength(1);
    expect(html.match(/4\. Family Details/g)).toHaveLength(1);
    expect(html.match(/5\. Additional Details/g)).toHaveLength(1);

    // Removed sections & fields must NOT exist
    expect(html).not.toContain("Personal Information");
    expect(html).not.toContain("Contact Details");
    expect(html).not.toContain("Horoscope &amp; Custom Details");
    expect(html).not.toContain("Family Background (Summary)");
    expect(html).not.toContain("Personal Description / About Candidate");
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("Multiple Possible Names Detected");

    // Candidate Name input (not forced to Full Name)
    expect(html).toContain(">Candidate Name ");
    expect(html).toContain('value="John Smith"');

    // Top and bottom Preview buttons
    expect(html.match(/Preview</g)?.length).toBeGreaterThanOrEqual(2);

    // Preserved original labels in Additional Details & Family Details
    expect(html).toContain('value="Birth Date and Time"');
    expect(html).toContain('value="Birthplace"');
    expect(html).toContain('value="Religion/Caste"');
    expect(html).toContain('value="Contact No"');
    expect(html).not.toContain('value="Birth Place"');
    expect(html).not.toContain('value="Phone"');

    // Native date & time pickers for Birth Date and Time
    expect(html).toContain('type="date"');
    expect(html).toContain('value="1997-07-27"');
    expect(html).toContain('type="time"');
    expect(html).toContain('value="22:43"');
    expect(html).toContain("27 July 1997, 10:43 PM");

    // Multiple phone numbers preserved
    expect(html).toContain('value="+10911922933, +17611711811"');
    expect(html).toContain('value="Pentagon, Washington DC, USA"');

    // Family Details in source order
    const fatherIdx = html.indexOf("Father&#x27;s Name");
    const motherIdx = html.indexOf("Mother&#x27;s Name");
    const brotherIdx = html.indexOf("Brother&#x27;s Name");
    expect(fatherIdx).toBeGreaterThan(-1);
    expect(motherIdx).toBeGreaterThan(fatherIdx);
    expect(brotherIdx).toBeGreaterThan(motherIdx);
  });

  it("preserves explicit candidate source label when present (e.g. 'Full Name:' or 'Name:')", () => {
    const parsed = parseBiodata("Candidate Name: Ananya Roy\nHeight: 5ft 5in");
    const html = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: parsed,
        documentFileName: "ananya.pdf",
        onSubmit: () => { },
      })
    );
    expect(html).toContain("Candidate Name");
    expect(html).toContain('value="Ananya Roy"');
  });

  it("renders clean formatted Preview in original document source order without internal IDs or provenance", () => {
    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

    const previewHtml = renderToStaticMarkup(
      React.createElement(BiodataPreview, {
        biodata: parsed,
        onBackToEdit: () => { },
        onSubmit: () => { },
      })
    );

    expect(previewHtml).toContain("Biodata Preview");
    expect(previewHtml).toContain("John Smith");
    expect(previewHtml).toContain("Back to Edit");
    expect(previewHtml).toContain("Submit Biodata");

    // Source order check inside Preview
    const orderedLabels = [
      "Birth Date and Time",
      "Birthplace",
      "Height",
      "Education",
      "Complexion",
      "Occupation",
      "Salary",
      "Rashi",
      "Star",
      "Gothram",
      "Religion/Caste",
      "Father&#x27;s Name",
      "Father&#x27;s Occupation",
      "Mother&#x27;s Name",
      "Mother&#x27;s Occupation",
      "Brother&#x27;s Name",
      "Brother&#x27;s Occupation",
      "Contact No",
      "Address",
    ];
    let lastIndex = -1;
    for (const label of orderedLabels) {
      const idx = previewHtml.indexOf(label);
      expect(idx).toBeGreaterThan(lastIndex);
      lastIndex = idx;
    }

    // No internal provenance or diagnostics exposed in Preview
    expect(previewHtml).not.toContain("Extracted");
    expect(previewHtml).not.toContain("confidenceBasis");
    expect(previewHtml).not.toContain("sourceOrder");
    expect(previewHtml).not.toContain(parsed.education[0].id);
    expect(previewHtml).not.toContain(parsed.employment[0].id);
  });

  it("synchronizes date picker, time picker, family edits, and additional edits into Preview and submission payload", () => {
    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

    // Simulate user editing Birth Date and Time via native date and time pickers
    const birthIdx = parsed.additionalDetails!.findIndex((d) => d.label === "Birth Date and Time");
    let updatedBirth = updateAdditionalDateEntry(parsed.additionalDetails![birthIdx], "1998-08-15");
    updatedBirth = updateAdditionalTimeEntry(updatedBirth, "09:05");

    const updatedAdditional = [...parsed.additionalDetails!];
    updatedAdditional[birthIdx] = updatedBirth;

    // Simulate user editing a Family Detail and an Additional Detail label & value
    const updatedFamily = [...parsed.familyDetails!];
    updatedFamily[1] = { ...updatedFamily[1], value: "Senior Commercial Pilot" };

    const heightIdx = updatedAdditional.findIndex((d) => d.label === "Height");
    updatedAdditional[heightIdx] = { ...updatedAdditional[heightIdx], value: "5ft 8inch" };

    const editedBiodata = {
      ...parsed,
      familyDetails: updatedFamily,
      additionalDetails: updatedAdditional,
    };

    // Preview reflects all latest edits immediately
    const previewHtml = renderToStaticMarkup(
      React.createElement(BiodataPreview, {
        biodata: editedBiodata,
        onBackToEdit: () => { },
        onSubmit: () => { },
      })
    );
    expect(previewHtml).toContain("15 August 1998, 9:05 AM");
    expect(previewHtml).toContain("Senior Commercial Pilot");
    expect(previewHtml).toContain("5ft 8inch");

    // Returning to Edit retains all edited values
    const editHtml = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: editedBiodata,
        documentFileName: "john_smith_biodata.png",
        onSubmit: () => { },
      })
    );
    expect(editHtml).toContain('value="1998-08-15"');
    expect(editHtml).toContain('value="09:05"');
    expect(editHtml).toContain('value="Senior Commercial Pilot"');
    expect(editHtml).toContain('value="5ft 8inch"');

    // Submission payload uses the exact same edited JSON
    const payload = prepareBiodataSubmissionPayload(editedBiodata);
    expect(payload.additionalDetails?.[birthIdx].value).toBe("15 August 1998, 9:05 AM");
    expect(payload.additionalDetails?.[birthIdx].label).toBe("Birth Date and Time");
    expect(payload.familyDetails?.[1].value).toBe("Senior Commercial Pilot");
  });

  it("renders confirmation prompt for multiple candidate names and ambiguous date warning", () => {
    const parsed = parseBiodata(`
      Bio-Data
      John Smith
      Jonathan Smith
      Personal Details
      Birth Date and Time: 03/04/1995, 10:43pm
      Unlabelled relocation note
    `);

    const html = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: parsed,
        documentFileName: "ambiguous.pdf",
        onSubmit: () => { },
      })
    );

    expect(html).toContain("Confirmation Required: Multiple Possible Names Detected");
    expect(html).toContain("Ambiguous date format (03/04/1995, 10:43pm)");
    expect(html).toContain("Unlabelled relocation note");
  });
});
