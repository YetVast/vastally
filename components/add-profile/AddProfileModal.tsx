"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowRight,
  ChevronRight,
  ClipboardPaste,
  FileText,
  FileUp,
  Layers,
  PenSquare,
  Trash2,
  UploadCloud,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Spinner } from "@/components/ui/Spinner";
import { apiJson } from "@/lib/client/api";
import { prepareUpload, uploadBiodataDocument } from "@/lib/client/uploads";
import { errorMessage } from "@/lib/errors";
import {
  acceptAttribute,
  formatUploadFileSize,
  isImageUpload,
} from "@/lib/seeker/file-validation";
import { generateUUID } from "@/lib/utils/uuid";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { SeekerProfileType } from "@/types/seeker";
import { BulkImportPanel } from "./BulkImportPanel";
import { ProfileTypeField } from "./ProfileTypeField";
import { StepHeader } from "./StepHeader";
import styles from "./AddProfile.module.css";

export type AddProfileModalStep = "root" | "single" | "paste" | "single-file" | "bulk";

interface AddProfileModalProps {
  open: boolean;
  onClose: () => void;
  unitSlug: string;
  initialStep?: AddProfileModalStep;
  isPrivateMode?: boolean;
  initialBrideImageUrl?: string | null;
  initialGroomImageUrl?: string | null;
  /** Shown as part of the `/addprofile` page instead of as a popup. */
  inline?: boolean;
  onSelectManual?: () => void;
}

const STEPS: Record<
  AddProfileModalStep,
  { title: string; subtitle: string; previous?: AddProfileModalStep }
> = {
  root: {
    title: "Add Profile",
    subtitle: "One profile, or many at once?",
  },
  single: {
    title: "Add Single Profile",
    subtitle: "How would you like to add the details?",
    previous: "root",
  },
  paste: {
    title: "Paste Biodata Text",
    subtitle: "We read the details from the text, and you check them afterwards.",
    previous: "single",
  },
  "single-file": {
    title: "Add by Image / PDF / Docs",
    subtitle: "We read the details from the file, and you check them afterwards.",
    previous: "single",
  },
  bulk: {
    title: "Add Multiple Profiles",
    subtitle: "Every profile starts as a draft that only shows once you have checked it.",
    previous: "root",
  },
};

interface ChoiceProps {
  icon: LucideIcon;
  title: string;
  description: string;
  testId: string;
  onClick: () => void;
}

function Choice({ icon: Icon, title, description, testId, onClick }: ChoiceProps) {
  return (
    <button type="button" className={styles.choice} data-testid={testId} onClick={onClick}>
      <span className={styles.choiceIcon}>
        <Icon size={22} aria-hidden="true" />
      </span>
      <span className={styles.choiceText}>
        <strong>{title}</strong>
        <span>{description}</span>
      </span>
      <ChevronRight size={20} className={styles.choiceArrow} aria-hidden="true" />
    </button>
  );
}

function FilePreview({ file }: { file: File }) {
  const show = useCallback(
    (image: HTMLImageElement) => {
      const url = URL.createObjectURL(file);
      image.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file]
  );
  return <img ref={show} alt={`Preview of ${file.name}`} className={styles.previewThumbImg} />;
}

/** The ways to add profiles: by hand, from pasted text, from one file, or from many. */
export function AddProfileModal(props: AddProfileModalProps) {
  // Closing the popup forgets what was typed into it.
  return props.open || props.inline ? <OpenAddProfileModal {...props} /> : null;
}

function OpenAddProfileModal({
  onClose,
  unitSlug,
  initialStep = "root",
  isPrivateMode = false,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  inline = false,
  onSelectManual,
}: AddProfileModalProps) {
  const router = useRouter();
  const paths = unitPaths(unitSlug);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** Stays the same while the same text or file is sent again, so it is only added once. */
  const requestIdRef = useRef<string | null>(null);

  const [step, setStep] = useState(initialStep);
  const [profileType, setProfileType] = useState<SeekerProfileType | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState("");

  const isSending = progress !== "";
  const isBusy = isSending || isImporting;

  const goTo = (next: AddProfileModalStep) => {
    requestIdRef.current = null;
    setError("");
    setStep(next);
  };
  const { title, subtitle, previous } = STEPS[step];

  const enterManually = () => {
    if (onSelectManual) return onSelectManual();
    if (!inline) onClose();
    router.push(`${paths.addProfile}?method=manual${isPrivateMode ? "&mode=private" : ""}`);
  };

  const chooseFile = async (picked: File | undefined) => {
    requestIdRef.current = null;
    setError("");
    setFile(null);
    if (!picked) return;
    try {
      setFile(await prepareUpload(picked, "single"));
    } catch (problem) {
      setError(errorMessage(problem, "This file cannot be used."));
    }
  };

  const createProfile = async () => {
    if (isSending || !profileType) return;
    const fields = {
      profileType,
      idempotencyKey: (requestIdRef.current ??= `import_${generateUUID()}`),
      ...(isPrivateMode ? { visibility: "PRIVATE" } : {}),
    };
    setError("");
    try {
      let result: { seeker: { seekerUniqueId: string } };
      if (step === "paste") {
        setProgress("Extracting biodata details and creating profile...");
        result = await apiJson(`${paths.api}/profiles/paste`, {
          body: { ...fields, text: pastedText },
          errorMessage: "Unable to extract and create profile from pasted text.",
        });
      } else {
        if (!file) return;
        setProgress("Uploading document and extracting biodata...");
        result = await uploadBiodataDocument(`${paths.api}/profiles/single-file`, file, {
          fields,
          errorMessage: "Unable to extract document and create profile.",
          onScan: () => setProgress("This PDF is a scan. Reading the text on its pages..."),
        });
      }
      if (!inline) onClose();
      const from = isPrivateMode ? "saved" : "import";
      router.push(`${paths.editBioData(result.seeker.seekerUniqueId)}?from=${from}`);
    } catch (problem) {
      setError(errorMessage(problem, "Unable to create profile."));
    } finally {
      setProgress("");
    }
  };

  const typeField = (
    <ProfileTypeField
      label="Step 1: Select Bride or Groom"
      value={profileType}
      disabled={isSending}
      brideImageUrl={initialBrideImageUrl}
      groomImageUrl={initialGroomImageUrl}
      testIdPrefix="modal-direction"
      selectedTestId="modal-selected-direction"
      onChange={(type) => {
        requestIdRef.current = null;
        setProfileType(type);
        setError("");
      }}
    />
  );

  const footer = (testId: string, label: string, isReady: boolean) => (
    <footer className={styles.footer}>
      <button
        type="button"
        className={styles.cancelBtn}
        disabled={isSending}
        onClick={inline ? () => goTo("single") : onClose}
      >
        Cancel
      </button>
      <button
        type="button"
        className={styles.primaryBtn}
        disabled={isSending || !profileType || !isReady}
        data-testid={testId}
        onClick={() => void createProfile()}
      >
        {isSending ? "Extracting..." : label}
        {isSending ? <Spinner size={16} /> : <ArrowRight size={16} aria-hidden="true" />}
      </button>
    </footer>
  );

  const content = (
    <>
      <StepHeader
        titleId="add-profile-modal-title"
        title={step === "root" && isPrivateMode ? "Add Private Profile" : title}
        subtitle={subtitle}
        isBusy={isBusy}
        onBack={previous && (() => goTo(previous))}
        onClose={inline ? undefined : onClose}
        progress={
          step === "paste" || step === "single-file"
            ? {
                parts: ["Bride or Groom", step === "paste" ? "Text" : "File", "Check"],
                current: profileType ? 1 : 0,
              }
            : undefined
        }
      />

      <div className={styles.body} key={step}>
        {step === "root" && (
          <div className={styles.choices}>
            <Choice
              icon={UserPlus}
              title="Add Single Profile"
              description="Paste a biodata, upload one file, or fill in the details yourself."
              testId="add-profile-option-single"
              onClick={() => goTo("single")}
            />
            <Choice
              icon={Layers}
              title="Add Multiple Profiles"
              description="Bring in Excel, PDF and Word files or photos together, and check each profile."
              testId="add-profile-option-bulk"
              onClick={() => goTo("bulk")}
            />
          </div>
        )}

        {step === "single" && (
          <div className={styles.choices}>
            <Choice
              icon={ClipboardPaste}
              title="Paste Text"
              description="Copy a biodata from WhatsApp, email or notes, and we fill in the details."
              testId="add-single-option-paste"
              onClick={() => goTo("paste")}
            />
            <Choice
              icon={FileUp}
              title="Add by Image/PDF/Docs"
              description="Upload one photo, PDF (scanned ones too) or Word file (.docx)."
              testId="add-single-option-file"
              onClick={() => goTo("single-file")}
            />
            <Choice
              icon={PenSquare}
              title="Add Manually"
              description="Start with the name and the date of birth, and fill in the rest yourself."
              testId="add-single-option-manual"
              onClick={enterManually}
            />
          </div>
        )}

        {step === "paste" && (
          <>
            {typeField}
            {profileType && (
              <div className={styles.stepPart}>
                <label className={styles.stepLabel} htmlFor="paste-biodata-textarea">
                  Step 2: Paste Biodata Text
                </label>
                <textarea
                  id="paste-biodata-textarea"
                  className={styles.textarea}
                  disabled={isSending}
                  data-testid="paste-biodata-textarea"
                  placeholder={`Paste ${
                    profileType === "BRIDE" ? "Bride" : "Groom"
                  } biodata here (e.g. Name, Date of Birth, Birth Time, Birth Place, Height, Education, Occupation, Family Details, Horoscope, Contact Details)...`}
                  value={pastedText}
                  onChange={(e) => {
                    requestIdRef.current = null;
                    setPastedText(e.target.value);
                    setError("");
                  }}
                />
                <p className={styles.helperText}>
                  Something missing in the text? You can add it on the next page.
                </p>
              </div>
            )}
          </>
        )}

        {step === "single-file" && (
          <>
            {typeField}
            {profileType && (
              <div className={styles.stepPart}>
                <h2 className={styles.stepLabel}>Step 2: Upload One Biodata File</h2>

                {!file ? (
                  <div
                    className={`${styles.dropZone} ${isDragging ? styles.dropZoneDragging : ""}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      if (e.dataTransfer.files.length > 1) {
                        setError(
                          "Single-profile upload accepts exactly ONE file. Use Add Multiple Profiles for bulk upload."
                        );
                      } else {
                        void chooseFile(e.dataTransfer.files[0]);
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className={styles.hiddenInput}
                      accept={acceptAttribute("single")}
                      data-testid="single-file-input"
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        void chooseFile(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <span className={styles.dropIcon}>
                      <UploadCloud size={26} aria-hidden="true" />
                    </span>
                    <button
                      type="button"
                      className={styles.dropButton}
                      onClick={(e) => {
                        e.stopPropagation();
                        fileInputRef.current?.click();
                      }}
                    >
                      Choose a file
                    </button>
                    <p className={styles.dropHint}>
                      or drop it here. Photos (JPG, PNG, WEBP) up to 15 MB, PDF and Word (.docx) up
                      to 4 MB.
                    </p>
                  </div>
                ) : (
                  <div className={styles.selectedFileCard}>
                    <div className={styles.selectedFileMeta}>
                      {isImageUpload(file.type) ? (
                        <FilePreview file={file} />
                      ) : (
                        <div className={styles.previewIconBox}>
                          <FileText size={24} aria-hidden="true" />
                        </div>
                      )}
                      <div className={styles.fileText}>
                        <strong>{file.name}</strong>
                        <span>{formatUploadFileSize(file.size)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={styles.iconActionBtn}
                      disabled={isSending}
                      aria-label="Remove selected file"
                      onClick={() => void chooseFile(undefined)}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                )}

                <p className={styles.helperText}>
                  Other families never see this file. Something missing in it? You can add it on the
                  next page.
                </p>
              </div>
            )}
          </>
        )}

        {step === "bulk" && <BulkImportPanel unitSlug={unitSlug} onBusyChange={setIsImporting} />}
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {progress && (
        <div className={styles.statusBanner} role="status">
          <Spinner size={16} />
          <span>{progress}</span>
        </div>
      )}
      {step === "paste" &&
        footer("paste-biodata-continue-btn", "Continue", pastedText.trim() !== "")}
      {step === "single-file" &&
        footer("single-file-continue-btn", "Extract & Continue", file !== null)}
    </>
  );

  if (inline) {
    return (
      <div
        className={`${styles.page} ${step === "bulk" ? styles.pageWide : ""}`}
        data-testid="add-profile-hub"
      >
        {content}
      </div>
    );
  }
  return (
    <Modal
      labelledBy="add-profile-modal-title"
      onClose={onClose}
      isLocked={isBusy}
      maxWidth={step === "bulk" ? 1060 : 580}
      testId="add-profile-modal"
    >
      {content}
    </Modal>
  );
}
