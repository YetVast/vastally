"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import {
  formatUploadFileSize,
  getUploadFileTypeLabel,
  isImageUpload,
  isPdfUpload,
  MAX_SEEKER_UPLOAD_FILES,
} from "@/lib/seeker/file-validation";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import type { SeekerProfileType, SeekerUploadedFileDto } from "@/types/seeker";
import styles from "./UploadedFilesSection.module.css";

interface UploadedFilesSectionProps {
  files: SeekerUploadedFileDto[];
  uploadCount: number;
  maxFiles?: number;
  profileType?: SeekerProfileType | null;
  totalBytes?: number;
  warning?: string;
  defaultExpanded?: boolean;
  onDeleteFile: (fileId: string) => Promise<void>;
}

function formatUploadedTimestamp(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-IN", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(dt);
  } catch {
    return dt.toISOString();
  }
}

export function UploadedFilesSection({
  files,
  uploadCount,
  maxFiles = MAX_SEEKER_UPLOAD_FILES,
  profileType,
  totalBytes,
  warning,
  defaultExpanded = false,
  onDeleteFile,
}: UploadedFilesSectionProps) {
  // Collapsed by default; preserved across ordinary UI updates (uploads, deletes, saves).
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [previewFile, setPreviewFile] = useState<SeekerUploadedFileDto | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  const terminology = getProfileTerminology(profileType);

  useEffect(() => {
    if (!previewFile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPreviewFile(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [previewFile]);

  // Display dropdown only after at least one file has been uploaded.
  if (files.length === 0) {
    return null;
  }

  const isAtLimit = uploadCount >= maxFiles;

  const handleConfirmDelete = async (file: SeekerUploadedFileDto) => {
    if (deletingFileId) return;
    setDeleteError("");
    setDeletingFileId(file.fileId);
    try {
      await onDeleteFile(file.fileId);
      setConfirmDeleteId(null);
      if (previewFile?.fileId === file.fileId) {
        setPreviewFile(null);
      }
    } catch (err) {
      setDeleteError(
        (err as Error).message ||
          `Failed to delete "${file.originalFileName}". Please try again.`
      );
    } finally {
      setDeletingFileId(null);
    }
  };

  return (
    <div className={styles.wrapper} data-testid="uploaded-files-dropdown">
      <button
        type="button"
        className={styles.dropdownToggle}
        aria-expanded={isExpanded}
        aria-controls="uploaded-files-panel"
        onClick={() => setIsExpanded((prev) => !prev)}
      >
        <span className={styles.toggleLeft}>
          {isExpanded ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
          <span className={styles.toggleTitle}>
            Uploaded Files ({files.length})
          </span>
        </span>

        <span className={styles.toggleRight}>
          <span
            className={`${styles.capacityPill} ${isAtLimit ? styles.capacityPillFull : ""}`}
            data-testid="upload-count-badge"
          >
            Uploaded Files: {uploadCount} / {maxFiles}
          </span>
        </span>
      </button>

      {isExpanded && (
        <div id="uploaded-files-panel" className={styles.listContainer}>
          {warning && (
            <div className={styles.syncWarning} role="status">
              <AlertCircle size={14} />
              <span>{warning}</span>
            </div>
          )}

          {deleteError && (
            <div className={styles.errorBanner} role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{deleteError}</span>
            </div>
          )}

          {files.map((file) => {
            const paddedIdx = String(file.fileIndex).padStart(2, "0");
            const isPdf = isPdfUpload(file.mimeType);
            const isImg = isImageUpload(file.mimeType);
            const isConfirming = confirmDeleteId === file.fileId;
            const isDeleting = deletingFileId === file.fileId;
            const thumbFailed = Boolean(failedThumbIds[file.fileId]);

            return (
              <div
                key={file.fileId}
                className={styles.fileRow}
                data-testid={`uploaded-file-row-${paddedIdx}`}
              >
                <div className={styles.fileRowMain}>
                  <span className={styles.indexBadge} title={`File index ${paddedIdx}`}>
                    {paddedIdx}
                  </span>

                  <button
                    type="button"
                    className={styles.fileThumbBtn}
                    onClick={() => setPreviewFile(file)}
                    aria-label={`Preview ${file.originalFileName}`}
                    title={`Preview ${file.originalFileName}`}
                  >
                    {isImg && !thumbFailed ? (
                      <img
                        src={file.previewUrl}
                        alt={file.originalFileName}
                        className={styles.fileThumbImg}
                        loading="lazy"
                        onError={() =>
                          setFailedThumbIds((prev) => ({ ...prev, [file.fileId]: true }))
                        }
                      />
                    ) : isPdf ? (
                      <FileText size={20} />
                    ) : (
                      <ImageIcon size={20} />
                    )}
                  </button>

                  <div className={styles.fileMetaBlock}>
                    <button
                      type="button"
                      className={styles.fileNameButton}
                      onClick={() => setPreviewFile(file)}
                      title={`${paddedIdx} — ${file.originalFileName}`}
                    >
                      {paddedIdx} — {file.originalFileName}
                    </button>
                    <div className={styles.fileMetaLine}>
                      <span>{getUploadFileTypeLabel(file.mimeType, file.originalFileName)}</span>
                      <span>·</span>
                      <span>{formatUploadFileSize(file.fileSize)}</span>
                      <span>·</span>
                      <span>{formatUploadedTimestamp(file.uploadedAt)}</span>
                    </div>
                  </div>

                  <div className={styles.rowActions}>
                    <button
                      type="button"
                      className={styles.actionBtn}
                      onClick={() => setPreviewFile(file)}
                      aria-label={`Preview ${file.originalFileName}`}
                    >
                      <Eye size={14} />
                      <span>Preview</span>
                    </button>

                    <button
                      type="button"
                      className={`${styles.actionBtn} ${styles.deleteBtn}`}
                      disabled={isDeleting || Boolean(deletingFileId && !isDeleting)}
                      onClick={() => {
                        setDeleteError("");
                        setConfirmDeleteId(isConfirming ? null : file.fileId);
                      }}
                      aria-label={`Delete ${file.originalFileName}`}
                    >
                      {isDeleting ? (
                        <Loader2 size={14} className={styles.spinner} />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      <span>Delete</span>
                    </button>
                  </div>
                </div>

                {isConfirming && (
                  <div
                    className={styles.confirmPanel}
                    role="alertdialog"
                    aria-label={`Confirm deletion of ${file.originalFileName}`}
                  >
                    <span className={styles.confirmText}>
                      Delete <strong>{paddedIdx} — {file.originalFileName}</strong> from{" "}
                      {terminology.photosLabel} &amp; {terminology.biodataLabel}? This removes it from storage and frees 1 upload slot.
                    </span>
                    <div className={styles.confirmActions}>
                      <button
                        type="button"
                        className={styles.actionBtn}
                        disabled={isDeleting}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        className={styles.confirmDeleteBtn}
                        disabled={isDeleting}
                        onClick={() => handleConfirmDelete(file)}
                      >
                        {isDeleting ? (
                          <>
                            <Loader2 size={13} className={styles.spinner} />
                            Deleting...
                          </>
                        ) : (
                          <>
                            <Trash2 size={13} />
                            Confirm Delete
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          <div className={styles.listFooterNote}>
            <span>
              {Math.max(0, maxFiles - uploadCount)} of {maxFiles} upload slot
              {maxFiles - uploadCount === 1 ? "" : "s"} remaining
            </span>
            {typeof totalBytes === "number" && (
              <span>Total used: {formatUploadFileSize(totalBytes)} / 50 MB</span>
            )}
          </div>
        </div>
      )}

      {previewFile && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={`Preview of ${previewFile.originalFileName}`}
          onClick={() => setPreviewFile(null)}
        >
          <div className={styles.modalDialog} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <div className={styles.modalTitleBlock}>
                <h4 className={styles.modalTitle}>
                  {String(previewFile.fileIndex).padStart(2, "0")} —{" "}
                  {previewFile.originalFileName}
                </h4>
                <div className={styles.modalSubtitle}>
                  {terminology.profileHeading} ·{" "}
                  {getUploadFileTypeLabel(previewFile.mimeType, previewFile.originalFileName)} ·{" "}
                  {formatUploadFileSize(previewFile.fileSize)}
                </div>
              </div>

              <div className={styles.modalHeaderActions}>
                {isPdfUpload(previewFile.mimeType) && (
                  <a
                    href={previewFile.previewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={styles.actionBtn}
                  >
                    <ExternalLink size={14} />
                    <span>Open PDF</span>
                  </a>
                )}

                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() => setPreviewFile(null)}
                  aria-label="Close preview"
                >
                  <X size={16} />
                  <span>Close</span>
                </button>
              </div>
            </div>

            <div
              className={`${styles.modalBody} ${
                isPdfUpload(previewFile.mimeType) ? styles.modalBodyPdf : ""
              }`}
            >
              {isPdfUpload(previewFile.mimeType) ? (
                <iframe
                  src={previewFile.previewUrl}
                  title={`PDF preview — ${previewFile.originalFileName}`}
                  className={styles.previewPdfFrame}
                />
              ) : (
                <img
                  src={previewFile.previewUrl}
                  alt={previewFile.originalFileName}
                  className={styles.previewImageLarge}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
