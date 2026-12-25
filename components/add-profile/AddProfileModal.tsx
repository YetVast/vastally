"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ClipboardPaste,
  FileText,
  FileUp,
  Layers,
  Loader2,
  PenSquare,
  Trash2,
  UploadCloud,
  UserPlus,
  X,
} from "lucide-react";
import {
  SINGLE_FILE_ACCEPT_ATTRIBUTE,
  validateIngestionFileMetadata,
} from "@/lib/document-processing/extraction/bulkFileValidation";
import { formatUploadFileSize } from "@/lib/seeker/file-validation";
import { generateUUID } from "@/lib/utils/uuid";
import type { SeekerProfileType } from "@/types/seeker";
import { BulkImportPanel } from "./BulkImportPanel";
import styles from "./AddProfileModal.module.css";

export type AddProfileModalStep =
  | "root"
  | "single"
  | "paste"
  | "single-file"
  | "bulk";

interface AddProfileModalProps {
  open: boolean;
  onClose: () => void;
  apiBasePath: string;
  unitBasePath: string;
  addProfileHref: string;
  initialStep?: AddProfileModalStep;
  isPrivateMode?: boolean;
  initialBrideImageUrl?: string | null;
  initialGroomImageUrl?: string | null;
  /** Render inline inside `/addprofile` page instead of as a fixed overlay modal */
  inline?: boolean;
  onSelectManual?: () => void;
}

export function AddProfileModal(props: AddProfileModalProps) {
  if (!props.open && !props.inline) return null;
  return <AddProfileModalInner {...props} />;
}

function AddProfileModalInner({
  open,
  onClose,
  apiBasePath,
  unitBasePath,
  addProfileHref,
  initialStep = "root",
  isPrivateMode = false,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  inline = false,
  onSelectManual,
}: AddProfileModalProps) {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pasteIdemRef = useRef<string | null>(null);
  const singleFileIdemRef = useRef<string | null>(null);

  const [step, setStep] = useState<AddProfileModalStep>(initialStep);
  const [direction, setDirection] = useState<SeekerProfileType | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [isBusy, setIsBusy] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [progressMessage, setProgressMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const [brideImgFailed, setBrideImgFailed] = useState(false);
  const [groomImgFailed, setGroomImgFailed] = useState(false);

  const activeBusy = isBusy || bulkBusy;

  useEffect(() => {
    if (open) {
      setStep(initialStep);
      setErrorMessage("");
      setProgressMessage("");
    }
  }, [open, initialStep]);

  useEffect(() => {
    if (!selectedFile || !selectedFile.type.startsWith("image/")) {
      setFilePreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setFilePreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [selectedFile]);

  useEffect(() => {
    if (!open || inline) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !activeBusy) {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, inline, activeBusy, onClose]);

  if (!open && !inline) return null;

  const editBioDataPrefix = `${unitBasePath}/editBioData`;
  const manualHref = (() => {
    const sep = addProfileHref.includes("?") ? "&" : "?";
    const base = `${addProfileHref}${sep}method=manual`;
    return isPrivateMode && !base.includes("mode=private") ? `${base}&mode=private` : base;
  })();

  const navigateToEditor = (seekerUniqueId: string) => {
    const query = isPrivateMode ? "?from=saved" : "?from=import";
    if (!inline) onClose();
    router.push(`${editBioDataPrefix}/${encodeURIComponent(seekerUniqueId)}${query}`);
  };

  const handleBack = () => {
    if (activeBusy) return;
    setErrorMessage("");
    setProgressMessage("");
    if (step === "paste" || step === "single-file") {
      setStep("single");
    } else if (step === "single" || step === "bulk") {
      setStep("root");
    }
  };

  const handleManualClick = () => {
    if (onSelectManual) {
      onSelectManual();
      return;
    }
    if (!inline) onClose();
    router.push(manualHref);
  };

  const handlePasteSubmit = async () => {
    if (isBusy) return;
    setErrorMessage("");

    if (!direction) {
      setErrorMessage("Please select Bride or Groom before continuing.");
      return;
    }
    if (!pastedText.trim()) {
      setErrorMessage("Please paste biodata text before continuing.");
      return;
    }

    setIsBusy(true);
    setProgressMessage("Extracting biodata details and creating profile...");

    try {
      if (!pasteIdemRef.current) {
        pasteIdemRef.current = `paste_${generateUUID()}`;
      }
      const res = await fetch(`${apiBasePath}/profiles/paste`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileType: direction,
          text: pastedText,
          ...(isPrivateMode ? { visibility: "PRIVATE" } : {}),
          idempotencyKey: pasteIdemRef.current,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.seeker?.seekerUniqueId) {
        throw new Error(data?.error || "Unable to extract and create profile from pasted text.");
      }
      pasteIdemRef.current = null;
      navigateToEditor(data.seeker.seekerUniqueId);
    } catch (err) {
      setErrorMessage((err as Error).message || "Unable to create profile.");
    } finally {
      setIsBusy(false);
      setProgressMessage("");
    }
  };

  const handleSingleFileSelect = (file: File | null) => {
    setErrorMessage("");
    singleFileIdemRef.current = null;
    if (!file) {
      setSelectedFile(null);
      return;
    }
    const check = validateIngestionFileMetadata(
      { name: file.name, type: file.type, size: file.size },
      "single"
    );
    if (!check.valid) {
      setSelectedFile(null);
      setErrorMessage(check.error || "Unsupported file format.");
      return;
    }
    setSelectedFile(file);
  };

  const handleSingleFileSubmit = async () => {
    if (isBusy) return;
    setErrorMessage("");

    if (!direction) {
      setErrorMessage("Please select Bride or Groom before uploading.");
      return;
    }
    if (!selectedFile) {
      setErrorMessage("Please select one image, PDF, or Word document to upload.");
      return;
    }

    setIsBusy(true);
    setProgressMessage("Uploading document and extracting biodata...");

    const uploadOnce = async (scannedPdfOcrText?: string) => {
      if (!singleFileIdemRef.current) {
        singleFileIdemRef.current = `single_${generateUUID()}`;
      }
      const formData = new FormData();
      formData.append("file", selectedFile);
      formData.append("profileType", direction);
      formData.append("idempotencyKey", singleFileIdemRef.current);
      if (isPrivateMode) formData.append("visibility", "PRIVATE");
      if (scannedPdfOcrText) formData.append("scannedPdfOcrText", scannedPdfOcrText);

      const res = await fetch(`${apiBasePath}/profiles/single-file`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      return { res, data };
    };

    try {
      let { res, data } = await uploadOnce();

      // If PDF is scanned (no embedded digital text), run browser-side canvas OCR via existing pdfExtractor
      if (res.status === 422 && data?.needsClientOcr) {
        setProgressMessage("Scanned PDF detected — running browser OCR...");
        const { extractPdf } = await import(
          "@/lib/document-processing/extraction/pdfExtractor"
        );
        const ocrRes = await extractPdf(
          await selectedFile.arrayBuffer(),
          selectedFile.name
        );
        if (!ocrRes.success || !ocrRes.extractedText.trim()) {
          throw new Error(
            ocrRes.errors?.[0] || "Could not extract text from scanned PDF."
          );
        }
        setProgressMessage("Creating profile from extracted OCR text...");
        ({ res, data } = await uploadOnce(ocrRes.extractedText));
      }

      if (!res.ok || !data?.seeker?.seekerUniqueId) {
        throw new Error(data?.error || "Unable to extract document and create profile.");
      }

      singleFileIdemRef.current = null;
      navigateToEditor(data.seeker.seekerUniqueId);
    } catch (err) {
      setErrorMessage((err as Error).message || "Document extraction failed.");
    } finally {
      setIsBusy(false);
      setProgressMessage("");
    }
  };

  const renderDirectionSelector = () => {
    const cards = [
      {
        type: "BRIDE" as const,
        title: "Bride’s Profile",
        subtitle: "Adding a Bride biodata",
        emoji: "👩",
        imageUrl: initialBrideImageUrl,
        failed: brideImgFailed,
        onError: () => setBrideImgFailed(true),
      },
      {
        type: "GROOM" as const,
        title: "Groom’s Profile",
        subtitle: "Adding a Groom biodata",
        emoji: "👨",
        imageUrl: initialGroomImageUrl,
        failed: groomImgFailed,
        onError: () => setGroomImgFailed(true),
      },
    ];

    const selected = cards.find((c) => c.type === direction) ?? null;

    if (selected) {
      return (
        <div className={styles.selectedDirectionBar} data-testid="modal-selected-direction">
          <div style={{ display: "flex", alignItems: "center", gap: "0.7rem" }}>
            <div className={styles.directionThumb} style={{ width: 40, height: 40 }}>
              {selected.imageUrl && !selected.failed ? (
                <img
                  src={selected.imageUrl}
                  alt={selected.title}
                  className={styles.directionImg}
                  onError={selected.onError}
                />
              ) : (
                <span role="img" aria-label={selected.title}>
                  {selected.emoji}
                </span>
              )}
            </div>
            <div className={styles.directionTextWrap}>
              <span className={styles.directionTitle}>{selected.title}</span>
              <span className={styles.directionSub}>Selected Profile Type</span>
            </div>
          </div>
          <button
            type="button"
            className={styles.changeBtn}
            disabled={isBusy}
            onClick={() => {
              setDirection(null);
              pasteIdemRef.current = null;
              singleFileIdemRef.current = null;
            }}
          >
            Change
          </button>
        </div>
      );
    }

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
        <div className={styles.stepLabel}>
          <span>
            Step 1: Select Bride or Groom <span style={{ color: "var(--destructive)" }}>*</span>
          </span>
        </div>
        <div className={styles.directionGrid} role="group" aria-label="Select Bride or Groom">
          {cards.map((card) => (
            <button
              key={card.type}
              type="button"
              className={styles.directionBtn}
              disabled={isBusy}
              data-testid={`modal-direction-${card.type}`}
              onClick={() => {
                setDirection(card.type);
                setErrorMessage("");
                pasteIdemRef.current = null;
                singleFileIdemRef.current = null;
              }}
            >
              <div className={styles.directionThumb}>
                {card.imageUrl && !card.failed ? (
                  <img
                    src={card.imageUrl}
                    alt={card.title}
                    className={styles.directionImg}
                    onError={card.onError}
                  />
                ) : (
                  <span role="img" aria-label={card.title}>
                    {card.emoji}
                  </span>
                )}
              </div>
              <div className={styles.directionTextWrap}>
                <span className={styles.directionTitle}>{card.title}</span>
                <span className={styles.directionSub}>{card.subtitle}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const titleMeta = (() => {
    switch (step) {
      case "root":
        return {
          title: isPrivateMode ? "Add Private Profile" : "Add Profile",
          subtitle: "Choose whether to add one profile or import multiple profiles at once.",
        };
      case "single":
        return {
          title: "Add Single Profile",
          subtitle: "Select how you want to create this profile.",
        };
      case "paste":
        return {
          title: "Paste Biodata Text",
          subtitle: "Paste biodata text to automatically extract details and review in Edit Bio-Data.",
        };
      case "single-file":
        return {
          title: "Add by Image / PDF / Docs",
          subtitle: "Upload one biodata image, PDF, or Word (.docx) file to extract details.",
        };
      case "bulk":
        return {
          title: "Add Multiple Profiles (Bulk Import)",
          subtitle: "Upload Excel, PDF, Word documents, or multiple biodata images. All imported records start as Draft.",
        };
    }
  })();

  const content = (
    <>
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          {step !== "root" && (
            <button
              type="button"
              className={styles.iconActionBtn}
              disabled={activeBusy}
              aria-label="Go back"
              data-testid="add-profile-modal-back"
              onClick={handleBack}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <div className={styles.headerTitleGroup}>
            <h2 className={styles.title} id="add-profile-modal-title">
              {titleMeta.title}
            </h2>
            <p className={styles.subtitle}>{titleMeta.subtitle}</p>
          </div>
        </div>
        {!inline && (
          <button
            type="button"
            className={styles.iconActionBtn}
            disabled={activeBusy}
            aria-label="Close Add Profile popup"
            data-testid="add-profile-modal-close"
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className={styles.body}>
        {errorMessage && (
          <div className={styles.errorBanner} role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {progressMessage && (
          <div className={styles.statusBanner} role="status">
            <Loader2 size={16} className={styles.spin} aria-hidden="true" />
            <span>{progressMessage}</span>
          </div>
        )}

        {step === "root" && (
          <div className={styles.choiceGridTwo}>
            <button
              type="button"
              className={styles.choiceCard}
              data-testid="add-profile-option-single"
              onClick={() => {
                setErrorMessage("");
                setStep("single");
              }}
            >
              <div className={styles.choiceIconBox}>
                <UserPlus size={22} aria-hidden="true" />
              </div>
              <div className={styles.choiceTitle}>Add Single Profile</div>
              <div className={styles.choiceDescription}>
                Add one Bride or Groom profile by pasting biodata text, uploading a single
                file, or entering details manually.
              </div>
              <span className={styles.choiceMeta}>
                Continue <ArrowRight size={13} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              className={styles.choiceCard}
              data-testid="add-profile-option-bulk"
              onClick={() => {
                setErrorMessage("");
                setStep("bulk");
              }}
            >
              <div className={styles.choiceIconBox}>
                <Layers size={22} aria-hidden="true" />
              </div>
              <div className={styles.choiceTitle}>Add Multiple Profiles</div>
              <div className={styles.choiceDescription}>
                Bulk import Excel, PDF, Word documents, or multiple biodata images. Profiles
                are created sequentially as Drafts for review.
              </div>
              <span className={styles.choiceMeta}>
                Open Bulk Import <ArrowRight size={13} aria-hidden="true" />
              </span>
            </button>
          </div>
        )}

        {step === "single" && (
          <div className={styles.choiceGridThree}>
            <button
              type="button"
              className={styles.choiceCard}
              data-testid="add-single-option-paste"
              onClick={() => {
                setErrorMessage("");
                setStep("paste");
              }}
            >
              <div className={styles.choiceIconBox}>
                <ClipboardPaste size={20} aria-hidden="true" />
              </div>
              <div className={styles.choiceTitle}>Paste Text</div>
              <div className={styles.choiceDescription}>
                Paste biodata text from WhatsApp, email, or notes to extract details automatically.
              </div>
              <span className={styles.choiceMeta}>
                Paste Biodata <ArrowRight size={13} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              className={styles.choiceCard}
              data-testid="add-single-option-file"
              onClick={() => {
                setErrorMessage("");
                setStep("single-file");
              }}
            >
              <div className={styles.choiceIconBox}>
                <FileUp size={20} aria-hidden="true" />
              </div>
              <div className={styles.choiceTitle}>Add by Image/PDF/Docs</div>
              <div className={styles.choiceDescription}>
                Upload one image (JPG/PNG/WEBP), PDF (digital or scanned), or Word (.docx) file.
              </div>
              <span className={styles.choiceMeta}>
                Upload File <ArrowRight size={13} aria-hidden="true" />
              </span>
            </button>

            <button
              type="button"
              className={styles.choiceCard}
              data-testid="add-single-option-manual"
              onClick={handleManualClick}
            >
              <div className={styles.choiceIconBox}>
                <PenSquare size={20} aria-hidden="true" />
              </div>
              <div className={styles.choiceTitle}>Add Manually</div>
              <div className={styles.choiceDescription}>
                Use the existing manual Add Profile form to enter Bride or Groom details directly.
              </div>
              <span className={styles.choiceMeta}>
                Enter Manually <ArrowRight size={13} aria-hidden="true" />
              </span>
            </button>
          </div>
        )}

        {step === "paste" && (
          <>
            {renderDirectionSelector()}
            {direction && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <label className={styles.stepLabel} htmlFor="paste-biodata-textarea">
                  <span>Step 2: Paste Biodata Text</span>
                </label>
                <textarea
                  id="paste-biodata-textarea"
                  className={styles.textarea}
                  disabled={isBusy}
                  data-testid="paste-biodata-textarea"
                  placeholder={`Paste ${
                    direction === "BRIDE" ? "Bride" : "Groom"
                  } biodata here (e.g. Name, Date of Birth, Birth Time, Birth Place, Height, Education, Occupation, Family Details, Horoscope, Contact Details)...`}
                  value={pastedText}
                  onChange={(e) => {
                    setPastedText(e.target.value);
                    pasteIdemRef.current = null;
                    if (errorMessage) setErrorMessage("");
                  }}
                />
                <p className={styles.helperText}>
                  If name and date of birth cannot both be extracted, a unique temporary ID
                  (e.g. <code>{direction === "BRIDE" ? "bride" : "groom"}_2026Dec25091645P</code>)
                  is generated so you can review and complete the profile in Edit Bio-Data.
                </p>
              </div>
            )}

            <div className={styles.footer}>
              <button
                type="button"
                className={styles.cancelBtn}
                disabled={isBusy}
                onClick={inline ? handleBack : onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={isBusy || !direction || !pastedText.trim()}
                data-testid="paste-biodata-continue-btn"
                onClick={() => void handlePasteSubmit()}
              >
                {isBusy ? (
                  <>
                    <Loader2 size={15} className={styles.spin} aria-hidden="true" />
                    Extracting...
                  </>
                ) : (
                  <>
                    Continue
                    <ArrowRight size={15} aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {step === "single-file" && (
          <>
            {renderDirectionSelector()}
            {direction && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                <div className={styles.stepLabel}>
                  <span>Step 2: Upload One Biodata File</span>
                </div>

                {!selectedFile ? (
                  <div
                    className={`${styles.dropZone} ${
                      isDragging ? styles.dropZoneDragging : ""
                    }`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isBusy) setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files?.length > 1) {
                        setErrorMessage(
                          "Single-profile upload accepts exactly ONE file. Use Add Multiple Profiles for bulk upload."
                        );
                        return;
                      }
                      if (e.dataTransfer.files?.length === 1) {
                        handleSingleFileSelect(e.dataTransfer.files[0]);
                      }
                    }}
                    onClick={() => {
                      if (!isBusy) fileInputRef.current?.click();
                    }}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className={styles.hiddenInput}
                      accept={SINGLE_FILE_ACCEPT_ATTRIBUTE}
                      disabled={isBusy}
                      data-testid="single-file-input"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        handleSingleFileSelect(file);
                        e.target.value = "";
                      }}
                    />
                    <UploadCloud size={30} color="var(--primary)" aria-hidden="true" />
                    <h4 className={styles.dropTitle}>Drop a single biodata file here</h4>
                    <p className={styles.dropHint}>
                      Supports JPG, JPEG, PNG, WEBP, PDF (digital or scanned), and Word (.docx).
                      Maximum size 15 MB.
                    </p>
                  </div>
                ) : (
                  <div className={styles.selectedFileCard}>
                    <div className={styles.selectedFileMeta}>
                      {filePreviewUrl ? (
                        <img
                          src={filePreviewUrl}
                          alt={`Preview of ${selectedFile.name}`}
                          className={styles.previewThumbImg}
                        />
                      ) : (
                        <div className={styles.previewIconBox}>
                          <FileText size={24} aria-hidden="true" />
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div className={styles.fileNameText}>{selectedFile.name}</div>
                        <div className={styles.fileSubText}>
                          {formatUploadFileSize(selectedFile.size)} ·{" "}
                          {selectedFile.type || "Document"}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      disabled={isBusy}
                      aria-label="Remove selected file"
                      onClick={() => handleSingleFileSelect(null)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <p className={styles.helperText}>
                  Uploaded source files are stored privately and never exposed in public profile
                  feeds. Missing identity details receive a temporary ID so you can complete them in
                  Edit Bio-Data.
                </p>
              </div>
            )}

            <div className={styles.footer}>
              <button
                type="button"
                className={styles.cancelBtn}
                disabled={isBusy}
                onClick={inline ? handleBack : onClose}
              >
                Cancel
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                disabled={isBusy || !direction || !selectedFile}
                data-testid="single-file-continue-btn"
                onClick={() => void handleSingleFileSubmit()}
              >
                {isBusy ? (
                  <>
                    <Loader2 size={15} className={styles.spin} aria-hidden="true" />
                    Extracting...
                  </>
                ) : (
                  <>
                    Extract &amp; Continue
                    <ArrowRight size={15} aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {step === "bulk" && (
          <BulkImportPanel
            apiBasePath={apiBasePath}
            editBioDataPrefix={editBioDataPrefix}
            onBusyChange={setBulkBusy}
          />
        )}
      </div>
    </>
  );

  if (inline) {
    return (
      <div className={styles.inlineShell} data-testid="add-profile-hub">
        {content}
      </div>
    );
  }

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-profile-modal-title"
      data-testid="add-profile-modal"
      onClick={() => {
        if (!activeBusy) onClose();
      }}
    >
      <div
        className={`${styles.dialog} ${step === "bulk" ? styles.dialogWide : ""}`}
        onClick={(e) => e.stopPropagation()}
      >
        {content}
      </div>
    </div>
  );
}
