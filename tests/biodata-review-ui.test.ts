import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { BiodataPreview } from "@/components/document/BiodataPreview";
import { BiodataProfileView } from "@/components/document/BiodataProfileView";
import { SortableRowWithMenu } from "@/components/document/SortableRowWithMenu";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import { parseBiodata } from "@/lib/document-processing/parsing/biodataParser";
import {
  prepareBiodataSubmissionPayload,
  removeEntryAndReindex,
  reorderEntries,
  updateAdditionalDateEntry,
  updateAdditionalTimeEntry,
} from "@/lib/document-processing/mapping/biodataEditorState";
import { groupProfileDetailsIntoFourSections } from "@/lib/document-processing/mapping/biodataOrdering";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { SAMPLE_JOHN_SMITH_BIODATA } from "./fixtures/sampleBiodata";

// Vitest runs with tsconfig jsx:"preserve" -> esbuild classic runtime expects global React
(globalThis as unknown as { React: typeof React }).React = React;

describe("Final Biodata Editor, Separated Family Details, DnD Ordering, Contact Actions & Preview", () => {
  it("renders unnumbered sections in exact order with Family Details, Add Detail buttons, and drag handles", () => {
    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

    const html = renderToStaticMarkup(
      React.createElement(BiodataReviewEditor, {
        initialBiodata: parsed,
        documentFileName: "john_smith_biodata.png",
        onSubmit: () => {},
        onCancel: () => {},
      })
    );

    // Unnumbered primary sections in exact standardized priority order
    const sCandidate = html.indexOf(">Candidate Details<");
    const sEmployment = html.indexOf(">Employment Details<");
    const sFamily = html.indexOf(">Family Details<");
    const sEducation = html.indexOf(">Education Details<");
    const sContact = html.indexOf(">Contact Details<");
    expect(sCandidate).toBeGreaterThan(-1);
    expect(sEmployment).toBeGreaterThan(sCandidate);
    expect(sFamily).toBeGreaterThan(sEmployment);
    expect(sEducation).toBeGreaterThan(sFamily);
    expect(sContact).toBeGreaterThan(sEducation);

    // No numbered headings or legacy Add Field label
    expect(html).not.toContain("1. Candidate Details");
    expect(html).not.toContain("2. Employment Details");
    expect(html).not.toContain("3. Education Details");
    expect(html).not.toContain("4. Family Details");
    expect(html).not.toContain("4. Contact Details");
    expect(html).not.toContain("5. Additional Details");
    expect(html).not.toContain("Add Field");
    expect(html).not.toContain("Personal Information");
    expect(html).not.toContain("Family Background (Summary)");
    expect(html).not.toContain("Personal Description / About Candidate");
    expect(html).not.toContain("<textarea");

    // Multiple "+ Add Detail" buttons: top & bottom of Candidate Details, Family Details header, and footer before Cancel
    expect(html.match(/Add Detail</g)?.length).toBeGreaterThanOrEqual(4);

    // Additional "+ Add Detail" sits at the bottom of Candidate Details before Employment Details
    const firstAddDetail = html.indexOf("Add Detail<", sCandidate);
    const secondAddDetail = html.indexOf("Add Detail<", firstAddDetail + 10);
    expect(secondAddDetail).toBeGreaterThan(firstAddDetail);
    expect(secondAddDetail).toBeLessThan(sEmployment);

    // Final form action area places "+ Add Detail" immediately to the left of "Cancel"
    const cancelIdx = html.lastIndexOf(">Cancel<");
    const footerAddDetailIdx = html.lastIndexOf("Add Detail<", cancelIdx);
    expect(cancelIdx).toBeGreaterThan(-1);
    expect(footerAddDetailIdx).toBeGreaterThan(sContact);
    expect(footerAddDetailIdx).toBeLessThan(cancelIdx);
    expect(html.slice(footerAddDetailIdx, cancelIdx)).not.toContain("Preview");

    // Drag handles present on Candidate Details, Employment, Education, Family Details, and Contact Details
    expect(html.match(/aria-label="Drag to reorder or click for options"/g)?.length).toBe(
      9 + 1 + 1 + 6 + 3
    );

    // Candidate name & preserved source labels
    expect(html).toContain('value="John Smith"');
    expect(html).toContain('value="Birth Date and Time"');
    expect(html).toContain('value="Birthplace"');
    expect(html).toContain('value="Father&#x27;s Name"');
    expect(html).toContain('value="Contact No"');
    expect(html).toContain('value="+10911922933"');
    expect(html).toContain('value="+17611711811"');
    expect(html).toContain('value="Pentagon, Washington DC, USA"');

    // Date & Time native pickers
    expect(html).toContain('type="date"');
    expect(html).toContain('value="1997-07-27"');
    expect(html).toContain('type="time"');
    expect(html).toContain('value="22:43"');

    // Working tel: and WhatsApp links in Contact Details for valid phone numbers
    expect(html).toContain('href="tel:+10911922933"');
    expect(html).toContain('href="https://wa.me/10911922933"');
    expect(html).toContain('href="tel:+17611711811"');
    expect(html).toContain('href="https://wa.me/17611711811"');

    // Top & bottom Preview buttons
    expect(html.match(/Preview</g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("renders left-side drag handle context menu with Delete option without deleting on click", () => {
    const closedHtml = renderToStaticMarkup(
      React.createElement(SortableRowWithMenu, {
        id: "row-1",
        index: 0,
        total: 2,
        isMenuOpen: false,
        onToggleMenu: () => {},
        onCloseMenu: () => {},
        onDelete: () => {},
        wasDraggingRef: { current: false },
        children: React.createElement("span", null, "Row Content"),
      })
    );
    expect(closedHtml).not.toContain('role="menu"');
    expect(closedHtml).toContain('aria-expanded="false"');

    const openHtml = renderToStaticMarkup(
      React.createElement(SortableRowWithMenu, {
        id: "row-1",
        index: 0,
        total: 2,
        isMenuOpen: true,
        onToggleMenu: () => {},
        onCloseMenu: () => {},
        onDelete: () => {},
        onMoveUp: () => {},
        onMoveDown: () => {},
        wasDraggingRef: { current: false },
        children: React.createElement("span", null, "Row Content"),
      })
    );
    expect(openHtml).toContain('role="menu"');
    expect(openHtml).toContain('aria-expanded="true"');
    expect(openHtml).toContain("Delete");
    expect(openHtml).toContain("Move Up");
    expect(openHtml).toContain("Move Down");
  });

  it("renders Phone and WhatsApp icons only for valid phone numbers (supporting +91 default and international)", () => {
    const localIndianHtml = renderToStaticMarkup(
      React.createElement(ContactActionLinks, { value: "98765 43210", label: "WhatsApp" })
    );
    expect(localIndianHtml).toContain('href="tel:+919876543210"');
    expect(localIndianHtml).toContain('href="https://wa.me/919876543210"');

    const malaysianHtml = renderToStaticMarkup(
      React.createElement(ContactActionLinks, { value: "+60123456789", label: "Contact No" })
    );
    expect(malaysianHtml).toContain('href="tel:+60123456789"');
    expect(malaysianHtml).toContain('href="https://wa.me/60123456789"');

    const emailHtml = renderToStaticMarkup(
      React.createElement(ContactActionLinks, { value: "candidate@example.com", label: "Email" })
    );
    expect(emailHtml).toContain('href="mailto:candidate%40example.com"');
    expect(emailHtml).not.toContain("tel:");
    expect(emailHtml).not.toContain("wa.me");

    const nonContactHtml = renderToStaticMarkup(
      React.createElement(ContactActionLinks, { value: "Bengaluru, Karnataka", label: "Address" })
    );
    expect(nonContactHtml).toBe("");

    const emptyHtml = renderToStaticMarkup(
      React.createElement(ContactActionLinks, { value: "", label: "Phone" })
    );
    expect(emptyHtml).toBe("");
  });

  it("renders 5-section Preview in saved order with Family Details before Contact Details, Phone/WhatsApp actions, and zero internal diagnostics", () => {
    const parsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);

    const previewHtml = renderToStaticMarkup(
      React.createElement(BiodataPreview, {
        biodata: parsed,
        onBackToEdit: () => {},
        onSubmit: () => {},
      })
    );

    const g1 = previewHtml.indexOf("Candidate Details");
    const g2 = previewHtml.indexOf("Employment Details");
    const g3 = previewHtml.indexOf("Family Details");
    const g4 = previewHtml.indexOf("Education Details");
    const g5 = previewHtml.indexOf("Contact Details");
    expect(g1).toBeGreaterThan(-1);
    expect(g2).toBeGreaterThan(g1);
    expect(g3).toBeGreaterThan(g2);
    expect(g4).toBeGreaterThan(g3);
    expect(g5).toBeGreaterThan(g4);

    expect(previewHtml).toContain("John Smith");
    expect(previewHtml).toContain("Back to Edit");
    expect(previewHtml).toContain("Submit Biodata");
    expect(previewHtml).toContain('href="tel:+10911922933"');
    expect(previewHtml).toContain('href="https://wa.me/10911922933"');
    expect(previewHtml).not.toContain("confidenceBasis");
    expect(previewHtml).not.toContain("sourceOrder");
    expect(previewHtml).not.toContain(parsed.employment[0].id);
  });

  it("reorders Candidate, Contact, Employment, and Education lists and persists sortOrder into Preview and Public Profile", () => {
    const parsed = parseBiodata(`
      Name: Priya Nair
      Birthplace: Kochi
      Height: 5ft 5in
      Rashi: Mesha
      Occupation: Lead Engineer, Acme Technologies, Bengaluru
      Previous Role: Software Engineer, Beta Corp, Pune
      Education: MTech (AI) from IIIT Hyderabad (2021)
      Education: BTech (CSE) from NIT Calicut (2019)
      Contact No: 9876543210
      WhatsApp: +91 9876500000
      Email: priya@example.com
    `);

    // 1. Drag-reorder Candidate Details (move Rashi from index 2 to index 0)
    const reorderedCandidate = reorderEntries(parsed.candidateDetails!, 2, 0);
    expect(reorderedCandidate.map((c) => c.label)).toEqual(["Rashi", "Birthplace", "Height"]);
    expect(reorderedCandidate.map((c) => c.sortOrder)).toEqual([1, 2, 3]);
    // Original sourceOrder provenance remains untouched
    expect(reorderedCandidate[0].sourceOrder).toBe(3);

    // 2. Drag-reorder Contact Details (move WhatsApp above Contact No) & delete Email via context menu
    let reorderedContacts = reorderEntries(parsed.contactDetails!, 1, 0);
    reorderedContacts = removeEntryAndReindex(reorderedContacts, reorderedContacts[2].id);
    expect(reorderedContacts.map((c) => [c.label, c.sortOrder])).toEqual([
      ["WhatsApp", 1],
      ["Contact No", 2],
    ]);

    // 3. Reorder Employment & Education
    const reorderedEmp = reorderEntries(parsed.employment, 1, 0);
    expect(reorderedEmp[0].designation).toBe("Software Engineer");
    expect(reorderedEmp.map((e) => e.sortOrder)).toEqual([1, 2]);

    const reorderedEdu = reorderEntries(parsed.education, 1, 0);
    expect(reorderedEdu[0].qualification).toBe("BTech");
    expect(reorderedEdu.map((e) => e.sortOrder)).toEqual([1, 2]);

    // 4. Date/time edit synchronization
    const dateParsed = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);
    const updatedBirth = updateAdditionalTimeEntry(
      updateAdditionalDateEntry(dateParsed.candidateDetails![0], "1998-08-15"),
      "09:05"
    );
    expect(updatedBirth.value).toBe("15 August 1998, 9:05 AM");

    // 5. Payload -> ProfileInput -> Public Profile View preserves exact customized order
    const editedBiodata = prepareBiodataSubmissionPayload({
      ...parsed,
      candidateDetails: reorderedCandidate,
      employment: reorderedEmp,
      education: reorderedEdu,
      contactDetails: reorderedContacts,
    });

    const previewHtml = renderToStaticMarkup(
      React.createElement(BiodataPreview, {
        biodata: editedBiodata,
        onBackToEdit: () => {},
        onSubmit: () => {},
      })
    );
    expect(previewHtml.indexOf("Rashi")).toBeLessThan(previewHtml.indexOf("Birthplace"));
    expect(previewHtml.indexOf("WhatsApp")).toBeLessThan(previewHtml.indexOf("Contact No"));
    expect(previewHtml).toContain('href="tel:+919876543210"');
    expect(previewHtml).toContain('href="https://wa.me/919876500000"');

    const profileInput = mapBiodataToProfileInput(editedBiodata);
    const grouped = groupProfileDetailsIntoFourSections(
      profileInput.name,
      (profileInput.details || []).map((d, idx) => ({ id: `d-${idx}`, ...d }))
    );
    expect(grouped.candidateDetails.map((d) => d.label)).toEqual(["Rashi", "Birthplace", "Height"]);
    expect(grouped.contactDetails.map((d) => d.label)).toEqual(["WhatsApp", "Contact No"]);

    const profileViewHtml = renderToStaticMarkup(
      React.createElement(BiodataProfileView, {
        name: grouped.name,
        candidateDetails: grouped.candidateDetails,
        employmentRows: grouped.employmentDetails,
        educationRows: grouped.educationDetails,
        familyDetails: grouped.familyDetails,
        contactDetails: grouped.contactDetails,
        showContactActions: true,
      })
    );
    expect(profileViewHtml.indexOf("Rashi")).toBeLessThan(profileViewHtml.indexOf("Birthplace"));
    expect(profileViewHtml).toContain('href="tel:+919876543210"');
    expect(profileViewHtml).toContain('href="https://wa.me/919876500000"');
  });

  it("reorders Family Details rows cleanly and migrates legacy 4-section payloads without duplication", () => {
    const sample = parseBiodata(SAMPLE_JOHN_SMITH_BIODATA);
    const reorderedFam = reorderEntries(sample.familyDetails || [], 5, 0);
    expect(reorderedFam[0].label).toBe("Brother's Occupation");
    expect(reorderedFam[0].sortOrder).toBe(1);

    const legacyFourSectionPayload = {
      ...sample,
      candidateDetails: [
        ...(sample.candidateDetails || []),
        { id: "leg-f1", label: "Father's Name", value: "Jack Daniels", sortOrder: 99 },
      ],
      familyDetails: undefined,
    };
    const groupedLegacyPreview = renderToStaticMarkup(
      React.createElement(BiodataPreview, {
        biodata: legacyFourSectionPayload,
        onBackToEdit: () => {},
        onSubmit: () => {},
      })
    );
    expect(groupedLegacyPreview).toContain("Family Details");
    expect(groupedLegacyPreview).toContain("Jack Daniels");
    expect(groupedLegacyPreview.match(/Jack Daniels/g)?.length).toBe(1);
  });
});
