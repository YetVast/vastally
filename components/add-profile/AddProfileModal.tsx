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
  type LucideIcon,
} from "lucide-react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileTypeSelector } from "@/components/seeker/ProfileTypeSelector";
import { apiJson } from "@/lib/client/api";
import { prepareUpload, uploadBiodataDocument } from "@/lib/client/uploads";
import { errorMessage } from "@/lib/errors";
import { PROFILE_TYPE_SELECTION_LABELS } from "@/lib/seeker/default-profile-images";
import {
  acceptAttribute,
  formatUploadFileSize,
  isImageUpload,
} from "@/lib/seeker/file-validation";
import { useEscapeKey } from "@/lib/ui/useDismiss";
import { generateUUID } from "@/lib/utils/uuid";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { SeekerProfileType } from "@/types/seeker";
import { BulkImportPanel } from "./BulkImportPanel";
import styles from "./AddProfileModal.module.css";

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
    subtitle: "Choose whether to add one profile or import multiple profiles at once.",
  },
  single: {
    title: "Add Single Profile",
    subtitle: "Select how you want to create this profile.",
    previous: "root",
  },
  paste: {
    title: "Paste Biodata Text",
    subtitle: "Paste biodata text to automatically extract details and review in Edit Bio-Data.",
    previous: "single",
  },
  "single-file": {
    title: "Add by Image / PDF / Docs",
    subtitle: "Upload one biodata image, PDF, or Word (.docx) file to extract details.",
    previous: "single",
  },
  bulk: {
    title: "Add Multiple Profiles (Bulk Import)",
    subtitle:
      "Upload Excel, PDF, Word documents, or multiple biodata images. All imported records start as Draft.",
    previous: "root",
  },
};

interface ChoiceCardProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action: string;
  testId: string;
  onClick: () => void;
}

function ChoiceCard({ icon: Icon, title, description, action, testId, onClick }: ChoiceCardProps) {
  return (
    <button type="button" className={styles.choiceCard} data-testid={testId} onClick={onClick}>
      <div className={styles.choiceIconBox}>
        <Icon size={21} aria-hidden="true" />
      </div>
      <div className={styles.choiceTitle}>{title}</div>
      <div className={styles.choiceDescription}>{description}</div>
      <span className={styles.choiceMeta}>
        {action} <ArrowRight size={13} aria-hidden="true" />
      </span>
    </button>
  );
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
  const [isPickingType, setIsPickingType] = useState(true);
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [progress, setProgress] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [error, setError] = useState("");

  const isSending = progress !== "";
  const isBusy = isSending || isImporting;

  useEffect(() => {
    if (!file || !isImageUpload(file.type)) return;
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      setPreviewUrl(null);
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const close = () => {
    if (!isBusy) onClose();
  };
  useEscapeKey(!inline, close);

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

  const typeSelection =
    profileType && !isPickingType ? (
      <div className={styles.selectedDirectionBar} data-testid="modal-selected-direction">
        <div className={styles.selectedDirectionMeta}>
          <DefaultProfileImage
            profileType={profileType}
            src={profileType === "BRIDE" ? initialBrideImageUrl : initialGroomImageUrl}
            alt={PROFILE_TYPE_SELECTION_LABELS[profileType]}
            className={styles.directionThumb}
            imgClassName={styles.directionImg}
            fallbackLabel={PROFILE_TYPE_SELECTION_LABELS[profileType]}
          />
          <div className={styles.directionTextWrap}>
            <span className={styles.directionTitle}>
              {PROFILE_TYPE_SELECTION_LABELS[profileType]}
            </span>
            <span className={styles.directionSub}>Selected Profile Type</span>
          </div>
        </div>
        <button
          type="button"
          className={styles.changeBtn}
          disabled={isSending}
          onClick={() => setIsPickingType(true)}
        >
          Change
        </button>
      </div>
    ) : (
      <div className={styles.directionSection}>
        <div className={styles.stepLabel}>
          <span>
            Step 1: Select Bride or Groom <span style={{ color: "var(--destructive)" }}>*</span>
          </span>
        </div>
        <ProfileTypeSelector
          selectedType={profileType}
          disabled={isSending}
          brideImageUrl={initialBrideImageUrl}
          groomImageUrl={initialGroomImageUrl}
          testIdPrefix="modal-direction"
          onSelect={(type) => {
            requestIdRef.current = null;
            setProfileType(type);
            setIsPickingType(false);
            setError("");
          }}
        />
      </div>
    );

  const footer = (testId: string, label: string, isReady: boolean) => (
    <div className={styles.footer}>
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
        {isSending ? (
          <>
            <Loader2 size={15} className={styles.spin} aria-hidden="true" />
            Extracting...
          </>
        ) : (
          <>
            {label}
            <ArrowRight size={15} aria-hidden="true" />
          </>
        )}
      </button>
    </div>
  );

  const content = (
    <>
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          {previous && (
            <button
              type="button"
              className={styles.iconActionBtn}
              disabled={isBusy}
              aria-label="Go back"
              data-testid="add-profile-modal-back"
              onClick={() => goTo(previous)}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <div className={styles.headerTitleGroup}>
            <h2 className={styles.title} id="add-profile-modal-title">
              {step === "root" && isPrivateMode ? "Add Private Profile" : title}
            </h2>
            <p className={styles.subtitle}>{subtitle}</p>
          </div>
        </div>
        {!inline && (
          <button
            type="button"
            className={styles.iconActionBtn}
            disabled={isBusy}
            aria-label="Close Add Profile popup"
            data-testid="add-profile-modal-close"
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className={styles.body}>
        {error && (
          <div className={styles.errorBanner} role="alert">
            <AlertCircle size={17} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {progress && (
          <div className={styles.statusBanner} role="status">
            <Loader2 size={16} className={styles.spin} aria-hidden="true" />
            <span>{progress}</span>
          </div>
        )}

        {step === "root" && (
          <div className={styles.choiceGridTwo}>
            <ChoiceCard
              icon={UserPlus}
              title="Add Single Profile"
              description="Add one Bride or Groom profile by pasting biodata text, uploading a single file, or entering details manually."
              action="Continue"
              testId="add-profile-option-single"
              onClick={() => goTo("single")}
            />
            <ChoiceCard
              icon={Layers}
              title="Add Multiple Profiles"
              description="Bulk import Excel, PDF, Word documents, or multiple biodata images. Profiles are created sequentially as Drafts for review."
              action="Open Bulk Import"
              testId="add-profile-option-bulk"
              onClick={() => goTo("bulk")}
            />
          </div>
        )}

        {step === "single" && (
          <div className={styles.choiceGridThree}>
            <ChoiceCard
              icon={ClipboardPaste}
              title="Paste Text"
              description="Paste biodata text from WhatsApp, email, or notes to extract details automatically."
              action="Paste Biodata"
              testId="add-single-option-paste"
              onClick={() => goTo("paste")}
            />
            <ChoiceCard
              icon={FileUp}
              title="Add by Image/PDF/Docs"
              description="Upload one image (JPG/PNG/WEBP), PDF (digital or scanned), or Word (.docx) file."
              action="Upload File"
              testId="add-single-option-file"
              onClick={() => goTo("single-file")}
            />
            <ChoiceCard
              icon={PenSquare}
              title="Add Manually"
              description="Use the existing manual Add Profile form to enter Bride or Groom details directly."
              action="Enter Manually"
              testId="add-single-option-manual"
              onClick={enterManually}
            />
          </div>
        )}

        {step === "paste" && (
          <>
            {typeSelection}
            {profileType && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <label className={styles.stepLabel} htmlFor="paste-biodata-textarea">
                  <span>Step 2: Paste Biodata Text</span>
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
                  A name or date of birth that cannot be found in the text can be added in Edit
                  Bio-Data, where you review the profile next.
                </p>
              </div>
            )}
            {footer("paste-biodata-continue-btn", "Continue", pastedText.trim() !== "")}
          </>
        )}

        {step === "single-file" && (
          <>
            {typeSelection}
            {profileType && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
                <div className={styles.stepLabel}>
                  <span>Step 2: Upload One Biodata File</span>
                </div>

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
                    <UploadCloud size={30} color="var(--primary)" aria-hidden="true" />
                    <h4 className={styles.dropTitle}>Drop a single biodata file here</h4>
                    <p className={styles.dropHint}>
                      Supports JPG, JPEG, PNG, WEBP, PDF (digital or scanned), and Word (.docx).
                      Photos can be up to 15 MB, and documents up to 4 MB.
                    </p>
                  </div>
                ) : (
                  <div className={styles.selectedFileCard}>
                    <div className={styles.selectedFileMeta}>
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt={`Preview of ${file.name}`}
                          className={styles.previewThumbImg}
                        />
                      ) : (
                        <div className={styles.previewIconBox}>
                          <FileText size={24} aria-hidden="true" />
                        </div>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div className={styles.fileNameText}>{file.name}</div>
                        <div className={styles.fileSubText}>
                          {formatUploadFileSize(file.size)} · {file.type || "Document"}
                        </div>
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
                  Uploaded source files are stored privately and never exposed in public profile
                  feeds. Details that cannot be found in the file can be added in Edit Bio-Data.
                </p>
              </div>
            )}
            {footer("single-file-continue-btn", "Extract & Continue", file !== null)}
          </>
        )}

        {step === "bulk" && <BulkImportPanel unitSlug={unitSlug} onBusyChange={setIsImporting} />}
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
      onClick={close}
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
