"use client";

import { StructuredBiodata } from "@/types/biodata";
import { buildOrderedPreviewItems } from "@/lib/document-processing/mapping/biodataOrdering";
import styles from "./DocumentProcessing.module.css";
import { ArrowLeft, Send } from "lucide-react";

interface BiodataPreviewProps {
  biodata: StructuredBiodata;
  isSubmitting?: boolean;
  onBackToEdit: () => void;
  onSubmit: () => void;
}

/**
 * Clean, document-style preview of the edited biodata in original source order.
 * Exposes only populated user-facing fields without internal IDs, provenance, or diagnostics.
 */
export function BiodataPreview({
  biodata,
  isSubmitting = false,
  onBackToEdit,
  onSubmit,
}: BiodataPreviewProps) {
  const orderedItems = buildOrderedPreviewItems(biodata);

  return (
    <div className={styles.editorCard} data-testid="biodata-preview">
      <div className={styles.editorHeader}>
        <div>
          <h2 className={styles.editorTitle}>Biodata Preview</h2>
          <p className={styles.editorSubtitle}>
            Review your formatted biodata profile before submitting.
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

      <article className={styles.previewDocument} aria-label="Formatted Biodata Preview">
        <header className={styles.previewBanner}>
          <span className={styles.previewKicker}>Candidate Bio-Data</span>
          <h3 className={styles.previewCandidateName}>
            {biodata.fullName.trim() || "Unnamed Candidate"}
          </h3>
        </header>

        {orderedItems.length === 0 ? (
          <p style={{ color: "var(--muted-foreground)", fontSize: "0.9rem", margin: 0 }}>
            No additional details entered yet.
          </p>
        ) : (
          <dl className={styles.previewRows} style={{ margin: 0 }}>
            {orderedItems.map((item) => (
              <div key={item.key} className={styles.previewRow}>
                <dt className={styles.previewLabel}>{item.label}</dt>
                <dd className={styles.previewValue} style={{ margin: 0 }}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </article>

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
          {isSubmitting ? "Submitting..." : "Submit Biodata"}
        </button>
      </div>
    </div>
  );
}
