"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Info,
  Loader2,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  BULK_ACCEPT_ATTRIBUTE,
  MAX_BULK_IMPORT_FILES,
  MAX_BULK_TOTAL_BYTES,
  validateIngestionFileMetadata,
} from "@/lib/document-processing/extraction/bulkFileValidation";
import { formatUploadFileSize } from "@/lib/seeker/file-validation";
import { formatProfileStatusLabel } from "@/lib/seeker/status";
import { generateUUID } from "@/lib/utils/uuid";
import type {
  BulkImportCandidateOutcome,
  BulkImportDraftRowDto,
  BulkImportFileOutcome,
  BulkProcessingState,
  ImportExtractionStatus,
} from "@/types/seeker";
import styles from "./BulkImportPanel.module.css";

interface BulkQueueItem {
  id: string;
  file: File;
  processingState: BulkProcessingState;
  error?: string;
  createdCount: number;
  failedCount: number;
  warnings?: string[];
  candidates?: BulkImportCandidateOutcome[];
}

interface BulkImportPanelProps {
  apiBasePath: string;
  editBioDataPrefix: string;
  onBusyChange?: (busy: boolean) => void;
}

function getFileIcon(fileName: string) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return <FileSpreadsheet size={18} color="var(--primary)" aria-hidden="true" />;
  }
  if (/\.(?:jpe?g|png|webp)$/.test(lower)) {
    return <ImageIcon size={18} color="var(--primary)" aria-hidden="true" />;
  }
  return <FileText size={18} color="var(--primary)" aria-hidden="true" />;
}

function formatProcessingLabel(state: BulkProcessingState): string {
  switch (state) {
    case "QUEUED":
      return "Queued";
    case "EXTRACTING":
      return "Extracting";
    case "PARSING":
      return "Parsing";
    case "CREATING_PROFILE":
      return "Creating Profile";
    case "DRAFT_CREATED":
      return "Draft Created";
    case "FAILED":
      return "Failed";
  }
}

export function BulkImportPanel({
  apiBasePath,
  editBioDataPrefix,
  onBusyChange,
}: BulkImportPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [queue, setQueue] = useState<BulkQueueItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [batchError, setBatchError] = useState("");
  const [batchNotice, setBatchNotice] = useState("");
  const [batchId, setBatchId] = useState<string>(() => `batch_${generateUUID()}`);
  const [currentProgressText, setCurrentProgressText] = useState("");
  const [processedFilesCount, setProcessedFilesCount] = useState(0);

  // Persisted Drafts table + session failures
  const [persistedDrafts, setPersistedDrafts] = useState<BulkImportDraftRowDto[]>([]);
  const [sessionFailures, setSessionFailures] = useState<
    Array<{
      key: string;
      sourceFileName: string;
      queueItemId?: string;
      error: string;
    }>
  >([]);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [draftsError, setDraftsError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [extractionFilter, setExtractionFilter] = useState<"" | ImportExtractionStatus>("");

  const notifyBusy = useCallback(
    (busy: boolean) => {
      onBusyChange?.(busy);
    },
    [onBusyChange]
  );

  const fetchPersistedDrafts = useCallback(async () => {
    setLoadingDrafts(true);
    setDraftsError("");
    try {
      const res = await fetch(`${apiBasePath}/profiles/bulk-import`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to load saved Draft profiles.");
      }
      if (Array.isArray(data.drafts)) {
        setPersistedDrafts(data.drafts);
      }
    } catch (err) {
      setDraftsError((err as Error).message || "Unable to load Draft profiles.");
    } finally {
      setLoadingDrafts(false);
    }
  }, [apiBasePath]);

  useEffect(() => {
    void fetchPersistedDrafts();
  }, [fetchPersistedDrafts]);

  const addFiles = (rawFiles: FileList | File[]) => {
    if (isProcessing) return;
    setBatchError("");
    setBatchNotice("");
    const incoming = Array.from(rawFiles);
    if (incoming.length === 0) return;

    const currentTotalBytes = queue.reduce((sum, q) => sum + q.file.size, 0);
    let runningBytes = currentTotalBytes;
    let remainingSlots = Math.max(0, MAX_BULK_IMPORT_FILES - queue.length);
    const errors: string[] = [];
    const additions: BulkQueueItem[] = [];

    for (const file of incoming) {
      if (remainingSlots <= 0) {
        errors.push(`Maximum of ${MAX_BULK_IMPORT_FILES} files per batch reached.`);
        break;
      }
      const check = validateIngestionFileMetadata(
        { name: file.name, type: file.type, size: file.size },
        "bulk"
      );
      if (!check.valid) {
        errors.push(check.error || `Unsupported file "${file.name}".`);
        continue;
      }
      if (runningBytes + file.size > MAX_BULK_TOTAL_BYTES) {
        errors.push(`Adding "${file.name}" exceeds the 50 MB batch upload limit.`);
        continue;
      }
      runningBytes += file.size;
      remainingSlots -= 1;
      additions.push({
        id: generateUUID(),
        file,
        processingState: "QUEUED",
        createdCount: 0,
        failedCount: 0,
      });
    }

    if (additions.length > 0) {
      setQueue((prev) => [...prev, ...additions]);
    }
    if (errors.length > 0) {
      setBatchError(errors.join(" "));
    }
  };

  const updateQueueItem = (id: string, patch: Partial<BulkQueueItem>) => {
    setQueue((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const runBrowserOcrForScannedPdf = async (file: File): Promise<string> => {
    const { extractPdf } = await import(
      "@/lib/document-processing/extraction/pdfExtractor"
    );
    const ocrRes = await extractPdf(await file.arrayBuffer(), file.name);
    if (!ocrRes.success || !ocrRes.extractedText.trim()) {
      throw new Error(
        ocrRes.errors?.[0] || `Unable to OCR scanned PDF "${file.name}".`
      );
    }
    return ocrRes.extractedText;
  };

  const processSingleQueueItem = async (item: BulkQueueItem): Promise<BulkImportFileOutcome> => {
    updateQueueItem(item.id, {
      processingState: "EXTRACTING",
      error: undefined,
    });

    const uploadItem = async (scannedPdfOcrText?: string): Promise<BulkImportFileOutcome> => {
      const formData = new FormData();
      formData.append("file", item.file);
      formData.append("batchId", batchId);
      if (scannedPdfOcrText) {
        formData.append("scannedPdfOcrText", scannedPdfOcrText);
      }
      updateQueueItem(item.id, { processingState: "PARSING" });

      const res = await fetch(`${apiBasePath}/profiles/bulk-import/item`, {
        method: "POST",
        body: formData,
      });

      updateQueueItem(item.id, { processingState: "CREATING_PROFILE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          fileName: item.file.name,
          mimeType: item.file.type,
          fileSize: item.file.size,
          processingState: "FAILED",
          candidates: [
            {
              recordIndex: 0,
              processingState: "FAILED",
              extractionStatus: "FAILED",
              sourceFileName: item.file.name,
              profileTypeLabel: "Unknown",
              error: data?.error || "Server rejected file during bulk import.",
            },
          ],
          createdCount: 0,
          failedCount: 1,
          error: data?.error || "Server rejected file during bulk import.",
        };
      }
      return data as BulkImportFileOutcome;
    };

    let outcome = await uploadItem();
    if (outcome.needsClientOcr) {
      updateQueueItem(item.id, { processingState: "EXTRACTING" });
      try {
        const ocrText = await runBrowserOcrForScannedPdf(item.file);
        outcome = await uploadItem(ocrText);
      } catch (ocrErr) {
        outcome = {
          fileName: item.file.name,
          mimeType: item.file.type,
          fileSize: item.file.size,
          processingState: "FAILED",
          candidates: [
            {
              recordIndex: 0,
              processingState: "FAILED",
              extractionStatus: "FAILED",
              sourceFileName: item.file.name,
              profileTypeLabel: "Unknown",
              error: (ocrErr as Error).message || "Scanned PDF OCR failed.",
            },
          ],
          createdCount: 0,
          failedCount: 1,
          error: (ocrErr as Error).message || "Scanned PDF OCR failed.",
        };
      }
    }

    if (outcome.createdCount > 0) {
      updateQueueItem(item.id, {
        processingState: "DRAFT_CREATED",
        createdCount: outcome.createdCount,
        failedCount: outcome.failedCount,
        warnings: outcome.warnings,
        candidates: outcome.candidates,
        error: outcome.failedCount > 0 ? outcome.error : undefined,
      });
      setSessionFailures((prev) => prev.filter((f) => f.queueItemId !== item.id));
    } else {
      const errText =
        outcome.error ||
        outcome.candidates.find((c) => c.error)?.error ||
        "No candidate records could be created.";
      updateQueueItem(item.id, {
        processingState: "FAILED",
        createdCount: 0,
        failedCount: Math.max(1, outcome.failedCount),
        error: errText,
      });
      setSessionFailures((prev) => [
        ...prev.filter((f) => f.queueItemId !== item.id),
        {
          key: `fail-${item.id}`,
          sourceFileName: item.file.name,
          queueItemId: item.id,
          error: errText,
        },
      ]);
    }

    return outcome;
  };

  const handleStartSequentialImport = async () => {
    if (isProcessing) return;
    const pendingItems = queue.filter((q) => q.processingState === "QUEUED");
    if (pendingItems.length === 0) return;

    setIsProcessing(true);
    notifyBusy(true);
    setBatchError("");
    setBatchNotice("");
    setProcessedFilesCount(0);

    let totalCreated = 0;
    let totalFailed = 0;

    try {
      // Strictly sequential processing: partial success is mandatory.
      for (let i = 0; i < pendingItems.length; i++) {
        const item = pendingItems[i];
        setCurrentProgressText(
          `Processing ${i + 1} of ${pendingItems.length}: ${item.file.name}...`
        );
        try {
          const outcome = await processSingleQueueItem(item);
          totalCreated += outcome.createdCount;
          totalFailed += outcome.failedCount;
        } catch (err) {
          totalFailed += 1;
          const errText = (err as Error).message || "Unexpected error processing file.";
          updateQueueItem(item.id, {
            processingState: "FAILED",
            failedCount: 1,
            error: errText,
          });
          setSessionFailures((prev) => [
            ...prev.filter((f) => f.queueItemId !== item.id),
            {
              key: `fail-${item.id}`,
              sourceFileName: item.file.name,
              queueItemId: item.id,
              error: errText,
            },
          ]);
        }
        setProcessedFilesCount(i + 1);
      }

      await fetchPersistedDrafts();
      setBatchNotice(
        `Batch complete: ${totalCreated} Draft profile${totalCreated === 1 ? "" : "s"} created${
          totalFailed > 0
            ? `, ${totalFailed} item${totalFailed === 1 ? "" : "s"} failed (you can retry failed files individually).`
            : "."
        }`
      );
      setBatchId(`batch_${generateUUID()}`);
    } finally {
      setIsProcessing(false);
      notifyBusy(false);
      setCurrentProgressText("");
    }
  };

  const handleRetrySingleItem = async (queueItemId: string) => {
    if (isProcessing) return;
    const item = queue.find((q) => q.id === queueItemId);
    if (!item) return;

    setIsProcessing(true);
    notifyBusy(true);
    setBatchError("");
    setCurrentProgressText(`Retrying ${item.file.name}...`);
    try {
      const outcome = await processSingleQueueItem(item);
      await fetchPersistedDrafts();
      if (outcome.createdCount > 0) {
        setBatchNotice(
          `Retry succeeded for "${item.file.name}": ${outcome.createdCount} Draft profile${
            outcome.createdCount === 1 ? "" : "s"
          } available.`
        );
      }
    } finally {
      setIsProcessing(false);
      notifyBusy(false);
      setCurrentProgressText("");
    }
  };

  const pendingCount = queue.filter((q) => q.processingState === "QUEUED").length;

  const combinedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const draftRows = persistedDrafts.filter((row) => {
      if (extractionFilter === "FAILED") return false;
      if (extractionFilter && row.extractionStatus !== extractionFilter) return false;
      if (q) {
        const hit =
          row.profileName.toLowerCase().includes(q) ||
          row.profileId.toLowerCase().includes(q) ||
          row.profileTypeLabel.toLowerCase().includes(q) ||
          row.sourceFileName.toLowerCase().includes(q) ||
          row.dateOfBirth.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    const failureRows = sessionFailures.filter((f) => {
      if (extractionFilter && extractionFilter !== "FAILED") return false;
      if (q) {
        return (
          f.sourceFileName.toLowerCase().includes(q) ||
          f.error.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return { draftRows, failureRows };
  }, [persistedDrafts, sessionFailures, searchQuery, extractionFilter]);

  const progressPercent = useMemo(() => {
    const total = queue.length;
    if (total === 0) return 0;
    const done = queue.filter(
      (q) => q.processingState === "DRAFT_CREATED" || q.processingState === "FAILED"
    ).length;
    return Math.round((done / total) * 100);
  }, [queue]);

  const renderProcessingBadge = (state: BulkProcessingState) => {
    if (state === "DRAFT_CREATED") {
      return (
        <span className={`${styles.badge} ${styles.badgeSuccess}`}>
          <CheckCircle2 size={12} aria-hidden="true" />
          {formatProcessingLabel(state)}
        </span>
      );
    }
    if (state === "FAILED") {
      return (
        <span className={`${styles.badge} ${styles.badgeFailed}`}>
          <AlertCircle size={12} aria-hidden="true" />
          {formatProcessingLabel(state)}
        </span>
      );
    }
    if (state === "QUEUED") {
      return (
        <span className={`${styles.badge} ${styles.badgeQueued}`}>
          {formatProcessingLabel(state)}
        </span>
      );
    }
    return (
      <span className={`${styles.badge} ${styles.badgeWorking}`}>
        <Loader2 size={12} className={styles.spin} aria-hidden="true" />
        {formatProcessingLabel(state)}
      </span>
    );
  };

  return (
    <div className={styles.container} data-testid="bulk-import-panel">
      {/* Multi-file Drop Zone */}
      <div
        className={`${styles.dropZone} ${isDragging ? styles.dropZoneDragging : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isProcessing) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            addFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => {
          if (!isProcessing) fileInputRef.current?.click();
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className={styles.hiddenInput}
          accept={BULK_ACCEPT_ATTRIBUTE}
          disabled={isProcessing}
          data-testid="bulk-file-input"
          onChange={(e) => {
            if (e.target.files?.length) {
              addFiles(e.target.files);
              e.target.value = "";
            }
          }}
        />
        <UploadCloud size={32} color="var(--primary)" aria-hidden="true" />
        <h3 className={styles.dropTitle}>Upload Multiple Biodata Files</h3>
        <p className={styles.dropSubtitle}>
          Drop Excel workbooks, PDFs, Word documents, or multiple biodata images here. Each
          identified candidate is extracted sequentially and saved as an individual Draft profile
          for your review. Bride/Groom selection is automatic where detectable.
        </p>
        <div className={styles.formatBadges} aria-label="Supported formats">
          <span className={styles.formatPill}>.xlsx</span>
          <span className={styles.formatPill}>.pdf</span>
          <span className={styles.formatPill}>.docx</span>
          <span className={styles.formatPill}>.jpg / .jpeg</span>
          <span className={styles.formatPill}>.png</span>
          <span className={styles.formatPill}>.webp</span>
        </div>
        <button
          type="button"
          className={styles.browseBtn}
          disabled={isProcessing}
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
        >
          Select Files
        </button>
      </div>

      {batchError && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{batchError}</span>
        </div>
      )}

      {batchNotice && (
        <div className={styles.noticeBanner} role="status">
          <Info size={16} color="var(--primary)" aria-hidden="true" />
          <span>{batchNotice}</span>
        </div>
      )}

      {/* Selected Files Queue & Sequential Processing Status */}
      {queue.length > 0 && (
        <section className={styles.queueSection} aria-label="Upload queue">
          <div className={styles.queueHeader}>
            <h4 className={styles.queueTitle}>
              Selected Files ({queue.length} / {MAX_BULK_IMPORT_FILES})
            </h4>
            <div className={styles.queueActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isProcessing}
                onClick={() => setQueue([])}
              >
                Clear List
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={isProcessing || pendingCount === 0}
                data-testid="bulk-start-import-btn"
                onClick={() => void handleStartSequentialImport()}
              >
                {isProcessing ? (
                  <>
                    <Loader2 size={14} className={styles.spin} aria-hidden="true" />
                    Processing...
                  </>
                ) : (
                  <>
                    Start Import ({pendingCount} queued)
                  </>
                )}
              </button>
            </div>
          </div>

          {(isProcessing || processedFilesCount > 0) && (
            <div className={styles.progressWrap}>
              <div className={styles.progressBarTrack}>
                <div
                  className={styles.progressBarFill}
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <span className={styles.progressLabel}>
                {currentProgressText || `Completed (${progressPercent}%)`}
              </span>
            </div>
          )}

          <div className={styles.queueList}>
            {queue.map((item) => (
              <div key={item.id} className={styles.queueRow} data-testid={`bulk-queue-row-${item.file.name}`}>
                <div className={styles.queueFileInfo}>
                  {getFileIcon(item.file.name)}
                  <div style={{ minWidth: 0 }}>
                    <div className={styles.queueFileName}>{item.file.name}</div>
                    <div className={styles.queueFileMeta}>
                      {formatUploadFileSize(item.file.size)}
                      {item.createdCount > 0
                        ? ` · ${item.createdCount} Draft${item.createdCount === 1 ? "" : "s"} created`
                        : ""}
                    </div>
                  </div>
                </div>

                <div className={styles.queueRowRight}>
                  {renderProcessingBadge(item.processingState)}
                  {item.processingState === "FAILED" && (
                    <button
                      type="button"
                      className={styles.retryBtn}
                      disabled={isProcessing}
                      onClick={() => void handleRetrySingleItem(item.id)}
                    >
                      <RotateCcw size={12} aria-hidden="true" />
                      Retry
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.removeIconBtn}
                    disabled={isProcessing}
                    aria-label={`Remove ${item.file.name}`}
                    onClick={() =>
                      setQueue((prev) => prev.filter((q) => q.id !== item.id))
                    }
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>

                {item.error && (
                  <div className={styles.queueErrorLine} role="alert">
                    {item.error}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Results Table matching UnitAdmin Dashboard Design */}
      <section className={styles.resultsSection} aria-label="Imported draft profiles">
        <div className={styles.resultsHeaderRow}>
          <h3 className={styles.resultsTitle}>
            Draft Profiles Awaiting Review ({persistedDrafts.length})
          </h3>
        </div>

        <div className={styles.toolbar}>
          <div className={styles.searchInputWrap}>
            <Search size={14} className={styles.searchIcon} aria-hidden="true" />
            <input
              type="search"
              className={styles.searchInput}
              placeholder="Search by name, temp ID, type, DOB, or filename..."
              aria-label="Search imported draft profiles"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className={styles.filterSelect}
            aria-label="Filter by extraction status"
            value={extractionFilter}
            onChange={(e) =>
              setExtractionFilter(e.target.value as "" | ImportExtractionStatus)
            }
          >
            <option value="">All Extraction Results</option>
            <option value="SUCCESS">Success</option>
            <option value="PARTIAL">Partial</option>
            <option value="FAILED">Failed</option>
          </select>

          <button
            type="button"
            className={styles.iconBtn}
            disabled={loadingDrafts}
            aria-label="Refresh draft profiles"
            onClick={() => void fetchPersistedDrafts()}
          >
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        </div>

        {draftsError && (
          <div className={styles.errorBanner} role="alert">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{draftsError}</span>
          </div>
        )}

        {loadingDrafts ? (
          <div className={styles.emptyCard}>
            <Loader2 size={16} className={styles.spin} aria-hidden="true" /> Loading draft
            profiles...
          </div>
        ) : combinedRows.draftRows.length === 0 && combinedRows.failureRows.length === 0 ? (
          <div className={styles.emptyCard}>
            No Draft profiles found. Upload files above to extract and create Draft profiles for
            review. Already-created Drafts stay saved here even if you close this dialog.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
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
                  {combinedRows.draftRows.map((row, idx) => (
                    <tr key={row.profileId}>
                      <td>{idx + 1}</td>
                      <td className={styles.nameCell}>
                        <span>{row.profileName}</span>
                        {row.hasTemporaryId && (
                          <span className={styles.tempIdNote}>Temp ID</span>
                        )}
                      </td>
                      <td>
                        <span className={styles.typePill}>{row.profileTypeLabel}</span>
                      </td>
                      <td className={styles.dobCell}>{row.dateOfBirth}</td>
                      <td className={styles.sourceCell}>{row.sourceFileName}</td>
                      <td>
                        <span
                          className={`${styles.badge} ${
                            row.extractionStatus === "SUCCESS"
                              ? styles.badgeSuccess
                              : styles.badgePartial
                          }`}
                        >
                          {row.extractionStatus === "SUCCESS" ? "Success" : "Partial"}
                        </span>
                      </td>
                      <td>
                        <span className={`${styles.badge} ${styles.badgeDraft}`}>
                          {formatProfileStatusLabel(row.status)}
                        </span>
                      </td>
                      <td>
                        <Link
                          href={`${editBioDataPrefix}/${encodeURIComponent(row.profileId)}?from=bulk-import`}
                          className={styles.reviewLink}
                        >
                          <Pencil size={13} aria-hidden="true" />
                          Review / Edit
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {combinedRows.failureRows.map((fail, fIdx) => (
                    <tr key={fail.key}>
                      <td>{combinedRows.draftRows.length + fIdx + 1}</td>
                      <td className={styles.nameCell} style={{ color: "var(--destructive)" }}>
                        Extraction failed
                      </td>
                      <td>
                        <span className={styles.typePill}>Unknown</span>
                      </td>
                      <td className={styles.dobCell}>Not Available</td>
                      <td className={styles.sourceCell} title={fail.error}>
                        <div>{fail.sourceFileName}</div>
                        <div style={{ fontSize: "0.72rem", color: "var(--destructive)" }}>
                          {fail.error}
                        </div>
                      </td>
                      <td>
                        <span className={`${styles.badge} ${styles.badgeFailed}`}>
                          Failed
                        </span>
                      </td>
                      <td>
                        <span className={`${styles.badge} ${styles.badgeFailed}`}>
                          Not Created
                        </span>
                      </td>
                      <td>
                        {fail.queueItemId ? (
                          <button
                            type="button"
                            className={styles.retryBtn}
                            disabled={isProcessing}
                            onClick={() => void handleRetrySingleItem(fail.queueItemId!)}
                          >
                            <RotateCcw size={12} aria-hidden="true" />
                            Retry
                          </button>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className={styles.mobileCardList} data-testid="bulk-import-mobile-cards">
              {combinedRows.draftRows.map((row, idx) => (
                <article key={row.profileId} className={styles.mobileCard}>
                  <div className={styles.mobileCardTop}>
                    <span className={styles.nameCell}>
                      {idx + 1}. {row.profileName}
                    </span>
                    <span className={`${styles.badge} ${styles.badgeDraft}`}>
                      {formatProfileStatusLabel(row.status)}
                    </span>
                  </div>
                  <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                    <span className={styles.typePill}>{row.profileTypeLabel}</span>
                    <span
                      className={`${styles.badge} ${
                        row.extractionStatus === "SUCCESS"
                          ? styles.badgeSuccess
                          : styles.badgePartial
                      }`}
                    >
                      {row.extractionStatus === "SUCCESS" ? "Success" : "Partial"}
                    </span>
                    {row.hasTemporaryId && (
                      <span className={styles.tempIdNote}>Temp ID</span>
                    )}
                  </div>
                  <div className={styles.mobileCardMeta}>
                    DOB: {row.dateOfBirth} · Source: {row.sourceFileName}
                  </div>
                  <div>
                    <Link
                      href={`${editBioDataPrefix}/${encodeURIComponent(row.profileId)}?from=bulk-import`}
                      className={styles.reviewLink}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      Review / Edit
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
