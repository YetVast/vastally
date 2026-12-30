"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, FileSearch, Pencil, RefreshCw, Search } from "lucide-react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { EmptyState } from "@/components/ui/EmptyState";
import { Spinner } from "@/components/ui/Spinner";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { BulkImportDraftRowDto, ImportExtractionStatus } from "@/types/seeker";
import frame from "./AddProfile.module.css";
import styles from "./BulkImportPanel.module.css";

interface ImportedDraftsProps {
  unitSlug: string;
  drafts: BulkImportDraftRowDto[];
  isLoading: boolean;
  error: string;
  onRefresh: () => void;
}

const EXTRACTION: Record<ImportExtractionStatus, { label: string; color: string }> = {
  SUCCESS: { label: "Details found", color: styles.badgeSuccess },
  PARTIAL: { label: "Some details missing", color: styles.badgePartial },
  FAILED: { label: "No details found", color: styles.badgeFailed },
};

/** Imported profiles that nobody has checked yet. Files that failed stay in the list of files. */
export function ImportedDrafts({
  unitSlug,
  drafts,
  isLoading,
  error,
  onRefresh,
}: ImportedDraftsProps) {
  const [query, setQuery] = useState("");
  const [extraction, setExtraction] = useState<"" | ImportExtractionStatus>("");

  const search = query.trim().toLowerCase();
  const shown = drafts.filter(
    (draft) =>
      (!extraction || extraction === draft.extractionStatus) &&
      [
        draft.profileName,
        draft.profileId,
        draft.profileTypeLabel,
        draft.sourceFileName,
        draft.dateOfBirth,
      ].some((text) => text.toLowerCase().includes(search))
  );

  return (
    <section className={styles.drafts} aria-label="Imported draft profiles">
      <div className={styles.queueHeader}>
        <h3 className={frame.stepLabel}>
          Draft Profiles Awaiting Review <span className={styles.quietCount}>{drafts.length}</span>
        </h3>
        <button
          type="button"
          className={styles.refreshBtn}
          disabled={isLoading}
          aria-label="Refresh draft profiles"
          onClick={onRefresh}
        >
          <RefreshCw size={15} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {drafts.length > 0 && (
        <div className={styles.toolbar}>
          <label className={styles.search}>
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              placeholder="Name, date of birth or file"
              aria-label="Search imported draft profiles"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            className={styles.filterSelect}
            aria-label="Filter by extraction status"
            value={extraction}
            onChange={(e) => setExtraction(e.target.value as "" | ImportExtractionStatus)}
          >
            <option value="">All drafts</option>
            {Object.entries(EXTRACTION).map(([status, { label }]) => (
              <option key={status} value={status}>
                {label}
              </option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {isLoading ? (
        <p className={styles.loading}>
          <Spinner size={18} /> Loading draft profiles...
        </p>
      ) : shown.length === 0 ? (
        <EmptyState
          icon={FileSearch}
          title={drafts.length > 0 ? "No draft matches your search" : "No drafts yet"}
        >
          {drafts.length > 0
            ? "Try another name, or show all drafts."
            : "Profiles from your files appear here and wait until you have checked them."}
        </EmptyState>
      ) : (
        <ul className={styles.rows} data-testid="bulk-import-drafts">
          {shown.map((draft) => {
            const { label, color } = EXTRACTION[draft.extractionStatus];
            return (
              <li key={draft.profileId} className={styles.row}>
                <DefaultProfileImage
                  profileType={draft.profileTypeLabel}
                  alt=""
                  className={styles.draftPicture}
                  fallbackLabel="?"
                  loading="lazy"
                />
                <div className={frame.fileText}>
                  <strong>{draft.profileName}</strong>
                  <span>
                    {[draft.profileTypeLabel, draft.dateOfBirth, draft.sourceFileName].join(" · ")}
                  </span>
                </div>
                <div className={styles.rowRight}>
                  {!draft.hasActualName && (
                    <span className={`${styles.badge} ${styles.badgePartial}`}>Name missing</span>
                  )}
                  <span className={`${styles.badge} ${color}`}>{label}</span>
                  <Link
                    href={`${unitPaths(unitSlug).editBioData(draft.profileId)}?from=bulk-import`}
                    className={styles.reviewLink}
                  >
                    <Pencil size={14} aria-hidden="true" />
                    Review / Edit
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
