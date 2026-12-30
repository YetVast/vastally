"use client";

import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Lock,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { errorMessage } from "@/lib/errors";
import {
  acceptAttribute,
  formatUploadFileSize,
  getUploadFileTypeLabel,
  isPdfUpload,
  MAX_SEEKER_UPLOAD_FILES,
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
  onFilesSelected: (files: File[]) => void;
  onDeleteFile: (fileId: string) => Promise<void>;
}

/** A square to add photos and biodata files, in a row with those that are already there. */
export function SquareFileUploader({
  files,
  uploadCount,
  maxFiles = MAX_SEEKER_UPLOAD_FILES,
  totalBytes,
  isUploading,
  uploadSuccess,
  uploadError,
  onFilesSelected,
  onDeleteFile,
}: SquareFileUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDraggedOver, setIsDraggedOver] = useState(false);
  const [previewFile, setPreviewFile] = useState<SeekerUploadedFileDto | null>(null);
  const [fileToDelete, setFileToDelete] = useState<SeekerUploadedFileDto | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [brokenIds, setBrokenIds] = useState<string[]>([]);

  const isFull = uploadCount >= maxFiles;
  const isBlocked = isUploading || isFull;
  const hasFiles = files.length > 0;

  const take = (picked: FileList | null) => {
    if (picked?.length && !isBlocked) onFilesSelected(Array.from(picked));
  };

  const deleteFile = async (file: SeekerUploadedFileDto) => {
    setDeleteError("");
    setIsDeleting(true);
    try {
      await onDeleteFile(file.fileId);
      setFileToDelete(null);
    } catch (error) {
      setDeleteError(errorMessage(error, `Failed to delete "${file.originalFileName}".`));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className={styles.container} data-testid="square-file-uploader">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={acceptAttribute("attachment")}
        className={styles.hiddenInput}
        data-testid="biodata-file-upload-input"
        aria-label="Upload photos or bio-data files"
        onChange={(event) => {
          take(event.target.files);
          event.target.value = "";
        }}
      />

      <div
        className={styles.previewRail}
        role="region"
        aria-label="Uploaded files"
        data-testid="square-upload-preview-rail"
      >
        <button
          type="button"
          className={`${styles.squareShell} ${hasFiles ? styles.squareShellSmall : ""} ${
            isDraggedOver ? styles.squareShellActive : ""
          }`}
          disabled={isBlocked}
          data-testid="square-upload-box"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDraggedOver(true);
          }}
          onDragLeave={() => setIsDraggedOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDraggedOver(false);
            take(event.dataTransfer.files);
          }}
        >
          <span className={styles.uploadIcon} aria-hidden="true">
            {isUploading ? <Spinner size={24} /> : hasFiles ? <Plus size={24} /> : <Upload size={24} />}
          </span>
          <strong>
            {isUploading
              ? "Uploading..."
              : isFull
                ? "No more room"
                : hasFiles
                  ? "Add more"
                  : "Upload Photos / Bio-Data"}
          </strong>
          {!hasFiles && <span>Choose photos or PDF files, or drop them here</span>}
          <span className={styles.capacity} data-testid="editor-upload-capacity">
            {uploadCount} / {maxFiles} files
          </span>
        </button>

        {files.map((file) => {
          const name = file.originalFileName;
          return (
            <figure
              key={file.fileId}
              className={styles.tile}
              data-testid={`uploaded-file-tile-${String(file.fileIndex).padStart(2, "0")}`}
            >
              <button
                type="button"
                className={styles.tileMedia}
                onClick={() => setPreviewFile(file)}
                aria-label={`Preview ${name}`}
              >
                {isPdfUpload(file.mimeType) ? (
                  <FileText size={38} aria-hidden="true" />
                ) : brokenIds.includes(file.fileId) ? (
                  <ImageIcon size={38} aria-hidden="true" />
                ) : (
                  <img
                    src={file.previewUrl}
                    alt={name}
                    loading="lazy"
                    onError={() => setBrokenIds((ids) => [...ids, file.fileId])}
                  />
                )}
              </button>
              <figcaption title={name}>{name}</figcaption>
              <button
                type="button"
                className={styles.tileDelete}
                onClick={() => {
                  setDeleteError("");
                  setFileToDelete(file);
                }}
                aria-label={`Delete ${name}`}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </figure>
          );
        })}

        {!hasFiles && (
          <ul className={styles.rules}>
            <li>
              <ImageIcon size={18} aria-hidden="true" /> Photos (JPG, PNG or WEBP) up to 15 MB each
            </li>
            <li>
              <FileText size={18} aria-hidden="true" /> PDF files up to 4 MB each
            </li>
            <li>
              <Lock size={18} aria-hidden="true" /> PDF files stay private. Photos show in the profile.
            </li>
          </ul>
        )}
      </div>

      {hasFiles && (
        <p className={styles.note}>
          Photos up to 15 MB, PDF files up to 4 MB. {formatUploadFileSize(totalBytes)} of 50 MB used.
          PDF files stay private.
        </p>
      )}

      {uploadSuccess && (
        <div className={`${styles.statusBanner} ${styles.statusSuccess}`} role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>{uploadSuccess}</span>
        </div>
      )}

      {uploadError && (
        <div className={`${styles.statusBanner} ${styles.statusError}`} role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{uploadError}</span>
        </div>
      )}

      <ConfirmModal
        open={Boolean(fileToDelete)}
        title="Delete this file?"
        message={`“${fileToDelete?.originalFileName}” is removed from the profile. This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        busy={isDeleting}
        errorMessage={deleteError}
        onConfirm={() => fileToDelete && void deleteFile(fileToDelete)}
        onCancel={() => setFileToDelete(null)}
        testId="delete-file-modal"
      />

      {previewFile && (
        <Modal
          title={previewFile.originalFileName}
          subtitle={
            <div className={styles.previewMeta}>
              <span>
                {getUploadFileTypeLabel(previewFile.mimeType)} ·{" "}
                {formatUploadFileSize(previewFile.fileSize)}
              </span>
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
            </div>
          }
          closeLabel="Close preview"
          onClose={() => setPreviewFile(null)}
          maxWidth={820}
        >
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
        </Modal>
      )}
    </div>
  );
}
