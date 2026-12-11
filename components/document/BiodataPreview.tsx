"use client";

import { StructuredBiodata } from "@/types/biodata";
import { buildBiodataPreviewViewModel } from "@/lib/document-processing/mapping/biodataOrdering";
import { BiodataProfileView } from "./BiodataProfileView";
import styles from "./DocumentProcessing.module.css";
import { ArrowLeft, Send } from "lucide-react";

interface BiodataPreviewProps {
  biodata: StructuredBiodata;
  isSubmitting?: boolean;
  submitLabel?: string;
  onBackToEdit: () => void;
  onSubmit: () => void;
}

/**
 * Formatted matrimonial biodata preview reading directly from the authoritative
 * StructuredBiodata state, displaying all 4 sections in saved order with Phone/WhatsApp links.
 */
export function BiodataPreview({
  biodata,
  isSubmitting = false,
  submitLabel = "Submit Biodata",
  onBackToEdit,
  onSubmit,
}: BiodataPreviewProps) {
  const viewModel = buildBiodataPreviewViewModel(biodata);

  return (
    <div className={styles.editorCard} data-testid="biodata-preview">
      <div className={styles.editorHeader}>
        <div>
          <h2 className={styles.editorTitle}>Biodata Preview</h2>
          <p className={styles.editorSubtitle}>
            Review your formatted matrimonial biodata profile before submitting.
          </p>
        </div>

        <div className={styles.toolbarActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={isSubmitting}
            onClick={onBackToEdit}
          >
            <ArrowLeft size={16} /> Back to Edit
          </button>
        </div>
      </div>

      <BiodataProfileView
        name={viewModel.name}
        candidateDetails={viewModel.candidateDetails}
        employment={viewModel.employment}
        education={viewModel.education}
        familyDetails={viewModel.familyDetails}
        contactDetails={viewModel.contactDetails}
        showContactActions={true}
      />

      <div className={styles.footerActions}>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={isSubmitting}
          onClick={onBackToEdit}
        >
          <ArrowLeft size={16} /> Back to Edit
        </button>

        <button
          type="button"
          className={styles.primaryButton}
          disabled={isSubmitting || !biodata.fullName.trim()}
          onClick={onSubmit}
        >
          <Send size={16} />
          {isSubmitting ? "Submitting..." : submitLabel}
        </button>
      </div>
    </div>
  );
}
