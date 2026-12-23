"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileText,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  formatUploadFileSize,
  getUploadFileTypeLabel,
  isImageUpload,
  isPdfUpload,
  MAX_SEEKER_UPLOAD_FILES,
  UPLOAD_ACCEPT_ATTRIBUTE,
} from "@/lib/seeker/file-validation";
import type { SeekerUploadedFileDto } from "@/types/seeker";
import styles from "./SquareFileUploader.module.css";

interface SquareFileUploaderProps {
  files: SeekerUploadedFileDto[];
  uploadCount: number;
  maxFiles?: number;
  totalBytes: number;
  isUploading: boolean;
  uploadSuccess?: string;
  uploadError?: string;
  warning?: string;
  onFilesSelected: (files: File[]) => void;
  onDeleteFile: (fileId: string) => Promise<void>;
}

/**
 * Large fixed-size square photo / bio-data uploader with horizontally scrolling
 * preview cards (strictly no automatic scrolling). Preserves private file validation
 * (7 files, 15 MB per file, 50 MB total, magic bytes, MIME & extension checks).
 */
export function SquareFileUploader({
  files,
  uploadCount,
  maxFiles = MAX_SEEKER_UPLOAD_FILES,
  totalBytes,
  isUploading,
  uploadSuccess,
  uploadError,
  warning,
  onFilesSelected,
  onDeleteFile,
}: SquareFileUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [previewFile, setPreviewFile] = useState<SeekerUploadedFileDto | null>(null);
  const [confirmDeleteFile, setConfirmDeleteFile] =
    useState<SeekerUploadedFileDto | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [failedThumbIds, setFailedThumbIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!previewFile) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPreviewFile(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [previewFile]);

  const atLimit = uploadCount >= maxFiles;

  const openPicker = () => {
    if (isUploading || atLimit) return;
    inputRef.current?.click();
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (picked.length > 0) {
      onFilesSelected(picked);
    }
  };

  const handleConfirmDelete = async (file: SeekerUploadedFileDto) => {
    if (deletingFileId) return;
    setDeleteError("");
    setDeletingFileId(file.fileId);
    try {
      await onDeleteFile(file.fileId);
      setConfirmDeleteFile(null);
      if (previewFile?.fileId === file.fileId) {
        setPreviewFile(null);
      }
    } catch (err) {
      setDeleteError(
        (err as Error).message || `Failed to delete "${file.originalFileName}".`
      );
    } finally {
      setDeletingFileId(null);
    }
  };

  return (
    <div className={styles.container} data-testid="square-file-uploader">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={UPLOAD_ACCEPT_ATTRIBUTE}
        className={styles.hiddenInput}
        data-testid="biodata-file-upload-input"
        aria-label="Upload photos or bio-data files"
        onChange={handleInputChange}
      />

      <div
        className={`${styles.squareShell} ${
          isUploading || atLimit ? styles.squareShellDisabled : ""
        }`}
        data-testid="square-upload-box"
      >
        {files.length === 0 ? (
          <button
            type="button"
            className={styles.uploadTriggerArea}
            disabled={isUploading || atLimit}
            onClick={openPicker}
          >
            <span className={styles.uploadIconCircle} aria-hidden="true">
              {isUploading ? <Loader2 size={24} /> : <Upload size={24} />}
            </span>
            <span className={styles.uploadTriggerTitle}>
              Upload Photos / Bio-Data
            </span>
            <span className={styles.uploadTriggerMeta}>
              Select one or multiple JPG, JPEG, PNG, WEBP, or PDF files
            </span>
            <span
              className={`${styles.capacityBadge} ${
                atLimit ? styles.capacityBadgeFull : ""
              }`}
              data-testid="editor-upload-capacity"
            >
              {uploadCount} / {maxFiles} files
            </span>
          </button>
        ) : (
          <>
            <div className={styles.previewHeaderBar}>
              <span
                className={styles.previewCountText}
                data-testid="editor-upload-capacity"
              >
                Uploaded: {uploadCount} / {maxFiles}
              </span>
              <button
                type="button"
                className={styles.addMoreBtn}
                disabled={isUploading || atLimit}
                onClick={openPicker}
                title={
                  atLimit
                    ? `Maximum limit of ${maxFiles} files reached`
                    : "Upload more photos or bio-data files"
                }
              >
                {isUploading ? (
                  <Loader2 size={13} aria-hidden="true" />
                ) : (
                  <Plus size={13} aria-hidden="true" />
                )}
                <span>Upload</span>
              </button>
            </div>

            <div
              className={styles.previewRail}
              role="region"
              aria-label="Uploaded file previews"
              data-testid="square-upload-preview-rail"
            >
              {files.map((file) => {
                const isPdf = isPdfUpload(file.mimeType);
                const isImg = isImageUpload(file.mimeType);
                const thumbFailed = Boolean(failedThumbIds[file.fileId]);
                const paddedIdx = String(file.fileIndex).padStart(2, "0");

                return (
                  <div
                    key={file.fileId}
                    className={styles.previewTile}
                    data-testid={`uploaded-file-tile-${paddedIdx}`}
                  >
                    <button
                      type="button"
                      className={styles.tileMediaBtn}
                      onClick={() => setPreviewFile(file)}
                      aria-label={`Preview ${file.originalFileName}`}
                    >
                      {isImg && !thumbFailed ? (
                        <img
                          src={file.previewUrl}
                          alt={file.originalFileName}
                          className={styles.tileImg}
                          loading="lazy"
                          onError={() =>
                            setFailedThumbIds((prev) => ({
                              ...prev,
                              [file.fileId]: true,
                            }))
                          }
                        />
                      ) : isPdf ? (
                        <>
                          <FileText size={32} color="var(--primary)" aria-hidden="true" />
                          <span className={styles.tilePdfLabel}>PDF Document</span>
                        </>
                      ) : (
                        <ImageIcon size={32} aria-hidden="true" />
                      )}
                    </button>

                    <div className={styles.tileFooter}>
                      <span
                        className={styles.tileName}
                        title={`${paddedIdx} — ${file.originalFileName}`}
                      >
                        {paddedIdx} — {file.originalFileName}
                      </span>
                      <button
                        type="button"
                        className={styles.tileIconBtn}
                        onClick={() => setPreviewFile(file)}
                        aria-label={`Preview ${file.originalFileName}`}
                      >
                        <Eye size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={`${styles.tileIconBtn} ${styles.tileDeleteBtn}`}
                        disabled={Boolean(deletingFileId)}
                        onClick={() => {
                          setDeleteError("");
                          setConfirmDeleteFile(file);
                        }}
                        aria-label={`Delete ${file.originalFileName}`}
                      >
                        <Trash2 size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className={styles.previewFooterMeta}>
              <span>{Math.max(0, maxFiles - uploadCount)} slots remaining</span>
              <span>{formatUploadFileSize(totalBytes)} / 50 MB</span>
            </div>
          </>
        )}
      </div>

      <div className={styles.constraintsNote}>
        <span>
          Allowed: JPG, JPEG, PNG, WEBP, PDF · Max {maxFiles} files · 15 MB/file · 50 MB total
        </span>
        <span>Original documents remain private</span>
      </div>

      {confirmDeleteFile && (
        <div
          className={styles.confirmDeleteBar}
          role="alertdialog"
          aria-label={`Confirm deletion of ${confirmDeleteFile.originalFileName}`}
        >
          <span>
            Delete{" "}
            <strong>
              {String(confirmDeleteFile.fileIndex).padStart(2, "0")} —{" "}
              {confirmDeleteFile.originalFileName}
            </strong>
            ?
          </span>
          <div className={styles.confirmActions}>
            <button
              type="button"
              className={styles.actionBtn}
              disabled={Boolean(deletingFileId)}
              onClick={() => setConfirmDeleteFile(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={styles.confirmDeleteBtn}
              disabled={Boolean(deletingFileId)}
              onClick={() => handleConfirmDelete(confirmDeleteFile)}
            >
              {deletingFileId ? (
                <Loader2 size={13} aria-hidden="true" />
              ) : (
                <Trash2 size={13} aria-hidden="true" />
              )}
              <span>{deletingFileId ? "Deleting..." : "Confirm Delete"}</span>
            </button>
          </div>
        </div>
      )}

      {isUploading && (
        <div className={`${styles.statusBanner} ${styles.statusProgress}`} role="status">
          <Loader2 size={16} aria-hidden="true" />
          <span>Uploading files to private storage...</span>
        </div>
      )}

      {warning && (
        <div className={`${styles.statusBanner} ${styles.statusWarning}`} role="status">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{warning}</span>
        </div>
      )}

      {uploadSuccess && (
        <div className={`${styles.statusBanner} ${styles.statusSuccess}`} role="status">
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{uploadSuccess}</span>
        </div>
      )}

      {(uploadError || deleteError) && (
        <div className={`${styles.statusBanner} ${styles.statusError}`} role="alert">
          <AlertCircle size={16} aria-hidden="true" />
          <span>{uploadError || deleteError}</span>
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
              <div>
                <h4 className={styles.modalTitle}>
                  {String(previewFile.fileIndex).padStart(2, "0")} —{" "}
                  {previewFile.originalFileName}
                </h4>
                <div className={styles.modalSubtitle}>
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
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>Open PDF</span>
                  </a>
                )}
                <button
                  type="button"
                  className={styles.actionBtn}
                  onClick={() => setPreviewFile(null)}
                  aria-label="Close preview"
                >
                  <X size={15} aria-hidden="true" />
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
