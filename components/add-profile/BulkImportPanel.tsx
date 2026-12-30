"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  RotateCcw,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { useApiData } from "@/lib/client/useApiData";
import { prepareUpload, uploadBiodataDocument } from "@/lib/client/uploads";
import { errorMessage } from "@/lib/errors";
import {
  acceptAttribute,
  checkUpload,
  formatUploadFileSize,
  MAX_BULK_IMPORT_FILES,
  MAX_BULK_TOTAL_BYTES,
  type UploadKind,
} from "@/lib/seeker/file-validation";
import { generateUUID } from "@/lib/utils/uuid";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type {
  BulkImportDraftRowDto,
  BulkImportFileOutcome,
  BulkProcessingState,
} from "@/types/seeker";
import frame from "./AddProfile.module.css";
import styles from "./BulkImportPanel.module.css";
import { ImportedDrafts } from "./ImportedDrafts";

interface QueuedFile {
  id: string;
  file: File;
  kind: UploadKind;
  state: BulkProcessingState;
  createdCount: number;
  error?: string;
  warnings?: string[];
}

interface BulkImportPanelProps {
  unitSlug: string;
  onBusyChange?: (busy: boolean) => void;
}

const KIND_ICONS = { image: ImageIcon, pdf: FileText, word: FileText, excel: FileSpreadsheet };

const STATE_BADGES = {
  QUEUED: { label: "Queued", color: styles.badgeQueued, icon: null },
  EXTRACTING: {
    label: "Extracting",
    color: styles.badgeWorking,
    icon: <Spinner size={14} />,
  },
  DRAFT_CREATED: {
    label: "Draft Created",
    color: styles.badgeSuccess,
    icon: <CheckCircle2 size={14} aria-hidden="true" />,
  },
  FAILED: {
    label: "Failed",
    color: styles.badgeFailed,
    icon: <AlertCircle size={14} aria-hidden="true" />,
  },
};

const count = (number: number, noun: string) => `${number} ${noun}${number === 1 ? "" : "s"}`;

/** Imports many biodata files, one after another, and lists the drafts that came out of them. */
export function BulkImportPanel({ unitSlug, onBusyChange }: BulkImportPanelProps) {
  const { api } = unitPaths(unitSlug);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<QueuedFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [progress, setProgress] = useState("");
  const [batchError, setBatchError] = useState("");
  const [batchNotice, setBatchNotice] = useState("");
  const drafts = useApiData<{ drafts: BulkImportDraftRowDto[] }>(
    `${api}/profiles/bulk-import`,
    "Unable to load saved Draft profiles."
  );

  const addFiles = (picked: File[]) => {
    if (isImporting) return;
    setBatchNotice("");
    const errors: string[] = [];
    const added: QueuedFile[] = [];
    let totalBytes = queue.reduce((sum, item) => sum + item.file.size, 0);
    for (const file of picked) {
      if (queue.length + added.length >= MAX_BULK_IMPORT_FILES) {
        errors.push(`Maximum of ${MAX_BULK_IMPORT_FILES} files per batch reached.`);
        break;
      }
      const check = checkUpload(file, "bulk");
      if (!check.valid) {
        errors.push(check.error);
      } else if (totalBytes + file.size > MAX_BULK_TOTAL_BYTES) {
        errors.push(`Adding "${file.name}" exceeds the 50 MB batch upload limit.`);
      } else {
        totalBytes += file.size;
        added.push({
          id: generateUUID(),
          file,
          kind: check.kind,
          state: "QUEUED",
          createdCount: 0,
        });
      }
    }
    setQueue((current) => [...current, ...added]);
    setBatchError(errors.join(" "));
  };

  const importFile = async (item: QueuedFile, batchId: string) => {
    const update = (changes: Partial<QueuedFile>) =>
      setQueue((current) =>
        current.map((other) => (other.id === item.id ? { ...other, ...changes } : other))
      );
    update({ state: "EXTRACTING", error: undefined, warnings: undefined });
    try {
      const outcome = await uploadBiodataDocument<BulkImportFileOutcome>(
        `${api}/profiles/bulk-import/item`,
        await prepareUpload(item.file, "bulk"),
        {
          fields: { batchId },
          errorMessage: "Server rejected file during bulk import.",
          onScan: () => setProgress(`Reading the scanned pages of ${item.file.name}...`),
        }
      );
      const { createdCount, failedCount, error, warnings } = outcome;
      const someFailed = `${count(failedCount, "candidate")} could not be saved: ${error}`;
      update({
        state: createdCount > 0 ? "DRAFT_CREATED" : "FAILED",
        createdCount,
        warnings,
        error: createdCount > 0 && failedCount > 0 ? someFailed : error,
      });
      return outcome;
    } catch (error) {
      update({ state: "FAILED", error: errorMessage(error, "This file could not be imported.") });
      return { createdCount: 0, failedCount: 1 };
    }
  };

  const importFiles = async (items: QueuedFile[]) => {
    if (isImporting || items.length === 0) return;
    setIsImporting(true);
    onBusyChange?.(true);
    setBatchError("");
    setBatchNotice("");
    let created = 0;
    let failed = 0;
    try {
      const batchId = `batch_${generateUUID()}`;
      // One at a time, so that a file that fails never stops the others.
      for (const [index, item] of items.entries()) {
        setProgress(`Processing ${index + 1} of ${items.length}: ${item.file.name}...`);
        const outcome = await importFile(item, batchId);
        created += outcome.createdCount;
        failed += outcome.failedCount;
      }
      await drafts.reload();
      setBatchNotice(
        `Import complete: ${count(created, "Draft profile")} created${
          failed > 0
            ? `, ${count(failed, "item")} failed (you can retry failed files individually).`
            : "."
        }`
      );
    } finally {
      setIsImporting(false);
      onBusyChange?.(false);
      setProgress("");
    }
  };

  const queued = queue.filter((item) => item.state === "QUEUED");
  const finishedCount = queue.filter(
    (item) => item.state === "FAILED" || item.state === "DRAFT_CREATED"
  ).length;
  const progressPercent = queue.length ? Math.round((finishedCount / queue.length) * 100) : 0;
  const retry = (id: string) => importFiles(queue.filter((item) => item.id === id));

  return (
    <div className={styles.container} data-testid="bulk-import-panel">
      <div
        className={`${frame.dropZone} ${isDragging ? frame.dropZoneDragging : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isImporting) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          addFiles(Array.from(e.dataTransfer.files));
        }}
        onClick={() => fileInputRef.current?.click()}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className={frame.hiddenInput}
          accept={acceptAttribute("bulk")}
          disabled={isImporting}
          data-testid="bulk-file-input"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <span className={frame.dropIcon}>
          <UploadCloud size={26} aria-hidden="true" />
        </span>
        <h2 className={frame.stepLabel}>Upload Multiple Biodata Files</h2>
        <p className={frame.dropHint}>
          Drop them here or choose them. We find every Bride and Groom in them. Excel, PDF and Word
          files can be up to 4 MB each, and photos up to 15 MB.
        </p>
        <button
          type="button"
          className={styles.primaryBtn}
          disabled={isImporting}
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
        >
          Select Files
        </button>
        <ul className={styles.formats} aria-label="Supported formats">
          {[".xlsx", ".pdf", ".docx", ".jpg", ".png", ".webp"].map((format) => (
            <li key={format}>{format}</li>
          ))}
        </ul>
      </div>

      {batchError && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{batchError}</span>
        </div>
      )}

      {batchNotice && (
        <div className={styles.noticeBanner} role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>{batchNotice}</span>
        </div>
      )}

      {queue.length > 0 && (
        <section className={styles.queueSection} aria-label="Upload queue">
          <div className={styles.queueHeader}>
            <h2 className={frame.stepLabel}>
              Selected Files{" "}
              <span className={styles.quietCount}>
                {queue.length} of at most {MAX_BULK_IMPORT_FILES}
              </span>
            </h2>
            <div className={styles.queueActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isImporting}
                onClick={() => setQueue([])}
              >
                Clear List
              </button>
              {(isImporting || queued.length > 0) && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={isImporting}
                  data-testid="bulk-start-import-btn"
                  onClick={() => void importFiles(queued)}
                >
                  {isImporting ? (
                    <>
                      <Spinner size={16} />
                      Processing...
                    </>
                  ) : (
                    `Start Import (${queued.length})`
                  )}
                </button>
              )}
            </div>
          </div>

          {(isImporting || finishedCount > 0) && (
            <div className={styles.progressWrap}>
              <div className={styles.progressBarTrack}>
                <div className={styles.progressBarFill} style={{ width: `${progressPercent}%` }} />
              </div>
              <span className={styles.progressLabel}>
                {progress || `Completed (${progressPercent}%)`}
              </span>
            </div>
          )}

          <ul className={styles.rows}>
            {queue.map(({ id, file, kind, state, createdCount, error, warnings }) => {
              const Icon = KIND_ICONS[kind];
              const badge = STATE_BADGES[state];
              return (
                <li key={id} className={styles.row} data-testid={`bulk-queue-row-${file.name}`}>
                  <span className={styles.rowIcon}>
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <div className={frame.fileText}>
                    <strong>{file.name}</strong>
                    <span>
                      {formatUploadFileSize(file.size)}
                      {createdCount > 0 && ` · ${count(createdCount, "Draft")} created`}
                    </span>
                  </div>

                  <div className={styles.rowRight}>
                    <span className={`${styles.badge} ${badge.color}`}>
                      {badge.icon}
                      {badge.label}
                    </span>
                    {state === "FAILED" && (
                      <button
                        type="button"
                        className={styles.retryBtn}
                        disabled={isImporting}
                        onClick={() => void retry(id)}
                      >
                        <RotateCcw size={14} aria-hidden="true" />
                        Retry
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.removeIconBtn}
                      disabled={isImporting}
                      aria-label={`Remove ${file.name}`}
                      onClick={() =>
                        setQueue((current) => current.filter((other) => other.id !== id))
                      }
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>

                  {error && (
                    <div className={styles.queueErrorLine} role="alert">
                      {error}
                    </div>
                  )}
                  {warnings?.map((warning) => (
                    <div key={warning} className={styles.queueWarningLine}>
                      {warning}
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <ImportedDrafts
        unitSlug={unitSlug}
        drafts={drafts.data?.drafts ?? []}
        isLoading={drafts.isLoading}
        error={drafts.error}
        onRefresh={() => void drafts.reload()}
      />
    </div>
  );
}
