"use client";

import { useRef, useState } from "react";
import {
  DocumentExtractionResult,
  ExtractionProgressUpdate,
  ExtractionStage,
} from "@/types/document";
import { extractDocument } from "@/lib/document-processing/extraction/documentExtractor";
import styles from "./DocumentProcessing.module.css";
import {
  AlertCircle,
  CheckCircle,
  FileText,
  Loader2,
  UploadCloud,
  X,
} from "lucide-react";

const STAGES: Array<{ key: ExtractionStage; label: string }> = [
  { key: "DOCUMENT_UPLOADED", label: "Document uploaded" },
  { key: "EXTRACTING_CONTENT", label: "Extracting content" },
  { key: "IDENTIFYING_FIELDS", label: "Identifying biodata fields" },
  { key: "STRUCTURING_JSON", label: "Generating structured JSON" },
  { key: "VALIDATING_INFO", label: "Validating information" },
  { key: "READY_FOR_REVIEW", label: "Ready for review" },
];

interface DocumentUploaderProps {
  onExtractionComplete: (result: DocumentExtractionResult, file: File) => void;
  onReset?: () => void;
}

export function DocumentUploader({ onExtractionComplete, onReset }: DocumentUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStage, setCurrentStage] = useState<ExtractionStage | null>(null);
  const [percent, setPercent] = useState<number>(0);
  const [stageMessage, setStageMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  const handleFile = async (file: File) => {
    setErrorMessage("");
    setSelectedFile(file);

    // Validate size (max 15MB)
    if (file.size > 15 * 1024 * 1024) {
      setErrorMessage("File exceeds the maximum allowable size of 15MB.");
      return;
    }

    setIsProcessing(true);
    setCurrentStage("DOCUMENT_UPLOADED");
    setPercent(10);
    setStageMessage(`Uploaded: ${file.name}`);

    try {
      const result = await extractDocument(
        file,
        file.name,
        file.type,
        (update: ExtractionProgressUpdate) => {
          setCurrentStage(update.stage);
          setPercent(update.percent);
          setStageMessage(update.message);
        }
      );

      if (!result.success) {
        throw new Error(result.errors?.join("; ") || "Failed to extract document.");
      }

      setCurrentStage("READY_FOR_REVIEW");
      setPercent(100);
      setStageMessage("Extraction complete. Ready for review.");

      onExtractionComplete(result, file);
    } catch (err) {
      setErrorMessage((err as Error).message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      handleFile(file);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleClear = () => {
    setSelectedFile(null);
    setCurrentStage(null);
    setPercent(0);
    setStageMessage("");
    setErrorMessage("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
    if (onReset) {
      onReset();
    }
  };

  const currentStageIndex = STAGES.findIndex((s) => s.key === currentStage);

  return (
    <div className={styles.container}>
      {!selectedFile ? (
        <div
          className={`${styles.uploadZone} ${isDragging ? styles.uploadZoneDragging : ""}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => fileInputRef.current?.click()}
        >
          <input
            type="file"
            ref={fileInputRef}
            className={styles.fileInput}
            accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleFile(e.target.files[0]);
              }
            }}
          />

          <UploadCloud className={styles.uploadIcon} />
          <h3 className={styles.uploadTitle}>Upload Biodata Document</h3>
          <p className={styles.uploadSubtitle}>
            Drag and drop your PDF or image (JPEG, PNG) biodata here, or click to browse.
          </p>

          <button
            type="button"
            className={styles.browseButton}
            onClick={(e) => {
              e.stopPropagation();
              fileInputRef.current?.click();
            }}
          >
            Select Document
          </button>
        </div>
      ) : (
        <div className={styles.fileCard}>
          <div className={styles.fileInfo}>
            <FileText size={28} color="var(--primary)" />
            <div>
              <div className={styles.fileName}>{selectedFile.name}</div>
              <div className={styles.fileMeta}>
                {(selectedFile.size / 1024).toFixed(1)} KB • {selectedFile.type || "Document"}
              </div>
            </div>
          </div>

          {!isProcessing && (
            <button
              type="button"
              className={styles.removeButton}
              title="Replace or remove document"
              onClick={handleClear}
            >
              <X size={20} />
            </button>
          )}
        </div>
      )}

      {errorMessage && (
        <div
          style={{
            padding: "0.85rem 1.25rem",
            backgroundColor: "rgba(198, 40, 40, 0.1)",
            border: "1px solid var(--destructive)",
            borderRadius: "var(--radius-md)",
            color: "var(--destructive)",
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            fontSize: "0.9rem",
          }}
        >
          <AlertCircle size={18} />
          <span>{errorMessage}</span>
        </div>
      )}

      {isProcessing && (
        <div className={styles.stepper}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.9rem", fontWeight: 700 }}>Processing Document</span>
            <span style={{ fontSize: "0.825rem", color: "var(--muted-foreground)" }}>
              {percent}%
            </span>
          </div>

          <div className={styles.progressBarContainer}>
            <div className={styles.progressBarFill} style={{ width: `${percent}%` }} />
          </div>

          <div className={styles.stageList}>
            {STAGES.map((stg, idx) => {
              const isPast = idx < currentStageIndex;
              const isCurrent = idx === currentStageIndex;

              return (
                <div
                  key={stg.key}
                  className={`${styles.stageItem} ${
                    isCurrent ? styles.stageActive : isPast ? styles.stageDone : ""
                  }`}
                >
                  <div className={styles.stageIcon}>
                    {isPast ? (
                      <CheckCircle size={16} />
                    ) : isCurrent ? (
                      <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
                    ) : (
                      <div
                        style={{
                          width: "8px",
                          height: "8px",
                          borderRadius: "50%",
                          backgroundColor: "var(--border)",
                        }}
                      />
                    )}
                  </div>
                  <span>{stg.label}</span>
                </div>
              );
            })}
          </div>

          {stageMessage && (
            <div style={{ fontSize: "0.8rem", color: "var(--muted-foreground)", fontStyle: "italic" }}>
              {stageMessage}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
