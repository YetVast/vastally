"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, Loader2, Pencil, RefreshCw, RotateCcw, Search } from "lucide-react";
import { formatProfileStatusLabel } from "@/lib/seeker/status";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { BulkImportDraftRowDto, ImportExtractionStatus } from "@/types/seeker";
import styles from "./BulkImportPanel.module.css";

export interface FailedImport {
  id: string;
  fileName: string;
  error: string;
}

interface ImportedDraftsProps {
  unitSlug: string;
  drafts: BulkImportDraftRowDto[];
  failures: FailedImport[];
  isLoading: boolean;
  error: string;
  /** While files are being imported, nothing can be retried. */
  isImporting: boolean;
  onRefresh: () => void;
  onRetry: (id: string) => void;
}

function ExtractionBadge({ status }: { status: ImportExtractionStatus }) {
  const [color, label] = {
    SUCCESS: [styles.badgeSuccess, "Success"],
    PARTIAL: [styles.badgePartial, "Partial"],
    FAILED: [styles.badgeFailed, "Failed"],
  }[status];
  return <span className={`${styles.badge} ${color}`}>{label}</span>;
}

/** Imported profiles that nobody has reviewed yet, and the files that could not be imported. */
export function ImportedDrafts({
  unitSlug,
  drafts,
  failures,
  isLoading,
  error,
  isImporting,
  onRefresh,
  onRetry,
}: ImportedDraftsProps) {
  const [query, setQuery] = useState("");
  const [extraction, setExtraction] = useState<"" | ImportExtractionStatus>("");

  const search = query.trim().toLowerCase();
  const matches = (status: ImportExtractionStatus, texts: string[]) =>
    (!extraction || extraction === status) &&
    texts.some((text) => text.toLowerCase().includes(search));
  const shownDrafts = drafts.filter((draft) =>
    matches(draft.extractionStatus, [
      draft.profileName,
      draft.profileId,
      draft.profileTypeLabel,
      draft.sourceFileName,
      draft.dateOfBirth,
    ])
  );
  const shownFailures = failures.filter((failure) =>
    matches("FAILED", [failure.fileName, failure.error])
  );

  const reviewLink = (draft: BulkImportDraftRowDto) => (
    <Link
      href={`${unitPaths(unitSlug).editBioData(draft.profileId)}?from=bulk-import`}
      className={styles.reviewLink}
    >
      <Pencil size={13} aria-hidden="true" />
      Review / Edit
    </Link>
  );
  const statusBadge = (draft: BulkImportDraftRowDto) => (
    <span className={`${styles.badge} ${styles.badgeDraft}`}>
      {formatProfileStatusLabel(draft.status)}
    </span>
  );
  const missingName = (draft: BulkImportDraftRowDto) =>
    !draft.hasActualName && <span className={styles.tempIdNote}>Name missing</span>;

  return (
    <section className={styles.resultsSection} aria-label="Imported draft profiles">
      <div className={styles.resultsHeaderRow}>
        <h3 className={styles.resultsTitle}>Draft Profiles Awaiting Review ({drafts.length})</h3>
      </div>

      <div className={styles.toolbar}>
        <div className={styles.searchInputWrap}>
          <Search size={14} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search by name, temp ID, type, DOB, or filename..."
            aria-label="Search imported draft profiles"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <select
          className={styles.filterSelect}
          aria-label="Filter by extraction status"
          value={extraction}
          onChange={(e) => setExtraction(e.target.value as "" | ImportExtractionStatus)}
        >
          <option value="">All Extraction Results</option>
          <option value="SUCCESS">Success</option>
          <option value="PARTIAL">Partial</option>
          <option value="FAILED">Failed</option>
        </select>

        <button
          type="button"
          className={styles.iconBtn}
          disabled={isLoading}
          aria-label="Refresh draft profiles"
          onClick={onRefresh}
        >
          <RefreshCw size={14} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {isLoading ? (
        <div className={styles.emptyCard}>
          <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Loading draft profiles...
        </div>
      ) : shownDrafts.length + shownFailures.length === 0 ? (
        <div className={styles.emptyCard}>
          No Draft profiles found. Upload files above to extract and create Draft profiles for
          review. Already-created Drafts stay saved here even if you close this dialog.
        </div>
      ) : (
        <>
          <div className={styles.tableContainer}>
            <table className={styles.table} data-testid="bulk-import-results-table">
              <thead>
                <tr>
                  <th>S.No</th>
                  <th>Profile Name</th>
                  <th>Profile Type</th>
                  <th>Date of Birth</th>
                  <th>Source</th>
                  <th>Extraction</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {shownDrafts.map((draft, index) => (
                  <tr key={draft.profileId}>
                    <td>{index + 1}</td>
                    <td className={styles.nameCell}>
                      <span>{draft.profileName}</span>
                      {missingName(draft)}
                    </td>
                    <td>
                      <span className={styles.typePill}>{draft.profileTypeLabel}</span>
                    </td>
                    <td className={styles.dobCell}>{draft.dateOfBirth}</td>
                    <td className={styles.sourceCell}>{draft.sourceFileName}</td>
                    <td>
                      <ExtractionBadge status={draft.extractionStatus} />
                    </td>
                    <td>{statusBadge(draft)}</td>
                    <td>{reviewLink(draft)}</td>
                  </tr>
                ))}
                {shownFailures.map((failure, index) => (
                  <tr key={failure.id}>
                    <td>{shownDrafts.length + index + 1}</td>
                    <td className={styles.nameCell} style={{ color: "var(--destructive)" }}>
                      Extraction failed
                    </td>
                    <td>
                      <span className={styles.typePill}>Unknown</span>
                    </td>
                    <td className={styles.dobCell}>Not Available</td>
                    <td className={styles.sourceCell} title={failure.error}>
                      <div>{failure.fileName}</div>
                      <div style={{ fontSize: "0.72rem", color: "var(--destructive)" }}>
                        {failure.error}
                      </div>
                    </td>
                    <td>
                      <ExtractionBadge status="FAILED" />
                    </td>
                    <td>
                      <span className={`${styles.badge} ${styles.badgeFailed}`}>Not Created</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={styles.retryBtn}
                        disabled={isImporting}
                        onClick={() => onRetry(failure.id)}
                      >
                        <RotateCcw size={12} aria-hidden="true" />
                        Retry
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* The table does not fit on a phone. Failed files are in the list of files above. */}
          <div className={styles.mobileCardList} data-testid="bulk-import-mobile-cards">
            {shownDrafts.map((draft, index) => (
              <article key={draft.profileId} className={styles.mobileCard}>
                <div className={styles.mobileCardTop}>
                  <span className={styles.nameCell}>
                    {index + 1}. {draft.profileName}
                  </span>
                  {statusBadge(draft)}
                </div>
                <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                  <span className={styles.typePill}>{draft.profileTypeLabel}</span>
                  <ExtractionBadge status={draft.extractionStatus} />
                  {missingName(draft)}
                </div>
                <div className={styles.mobileCardMeta}>
                  DOB: {draft.dateOfBirth} · Source: {draft.sourceFileName}
                </div>
                <div>{reviewLink(draft)}</div>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
