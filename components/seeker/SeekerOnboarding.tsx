"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import {
  AlertCircle,
  Bell,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  Heart,
  RotateCcw,
  Sparkles,
  Upload,
  UserCheck,
  X,
  Image as ImageIcon,
} from "lucide-react";
import { VastSessionUser } from "@/types/user";
import { SeekerSubmissionRecord, SeekerSelection } from "@/types/seeker";
import { UserNotification } from "@/types/notification";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { SelectionIllustration } from "./SelectionIllustration";
import styles from "./SeekerOnboarding.module.css";

type Step = "selection" | "name" | "upload" | "confirmation";

interface SeekerOnboardingProps {
  currentUser: VastSessionUser;
  existingSubmission?: SeekerSubmissionRecord | null;
  /** Config images from admin settings */
  brideImageUrl?: string | null;
  groomImageUrl?: string | null;
  /** If true, submission is flagged as test data */
  isTestMode?: boolean;
}

interface LocalFile {
  id: string;
  file: File;
  previewUrl: string;
  isPdf: boolean;
}

const MAX_FILES = 7;
const MAX_FILE_SIZE_MB = 15;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
const MAX_TOTAL_SIZE_MB = 50;
const MAX_TOTAL_SIZE_BYTES = MAX_TOTAL_SIZE_MB * 1024 * 1024;
const ALLOWED_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
];

export function SeekerOnboarding({
  currentUser,
  existingSubmission,
  brideImageUrl,
  groomImageUrl,
  isTestMode = false,
}: SeekerOnboardingProps) {
  const [step, setStep] = useState<Step>(() => {
    if (existingSubmission) {
      if (existingSubmission.profileStatus === "DRAFT") return "upload";
      return "confirmation";
    }
    return "selection";
  });

  const [selection, setSelection] = useState<SeekerSelection | null>(
    existingSubmission?.selection ?? null
  );
  const [candidateName, setCandidateName] = useState(
    existingSubmission?.candidateName ?? ""
  );
  const [nameError, setNameError] = useState("");
  const [isCreatingProfile, setIsCreatingProfile] = useState(false);
  const [submissionId, setSubmissionId] = useState<string | null>(
    existingSubmission?.submissionId ?? null
  );
  const [submissionRecord, setSubmissionRecord] = useState<SeekerSubmissionRecord | null>(
    existingSubmission ?? null
  );

  const [brideImgFailed, setBrideImgFailed] = useState(false);
  const [groomImgFailed, setGroomImgFailed] = useState(false);

  const [localFiles, setLocalFiles] = useState<LocalFile[]>([]);
  const [inspectingFile, setInspectingFile] = useState<LocalFile | null>(null);
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeUrlsRef = useRef<Set<string>>(new Set());

  // Revoke all created object URLs strictly on component unmount
  useEffect(() => {
    const urls = activeUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  // Load seeker notifications
  useEffect(() => {
    if (isTestMode) return;
    async function loadNotifications() {
      try {
        const res = await fetch("/api/notifications");
        if (res.ok) {
          const data = await res.json();
          setNotifications(data.notifications || []);
        }
      } catch {
        // Non-blocking
      }
    }
    loadNotifications();
  }, [isTestMode]);

  const activeSelection = selection ?? submissionRecord?.selection ?? null;
  const identity = activeSelection ? resolveSeekerCandidateIdentity(activeSelection) : null;
  const brideIdentity = resolveSeekerCandidateIdentity("LOOKING_FOR_BRIDE");
  const groomIdentity = resolveSeekerCandidateIdentity("LOOKING_FOR_GROOM");
  const seekerDisplayName = currentUser.displayName || currentUser.email || currentUser.yvUserId;

  /* ── Step 1: Selection ── */
  const handleSelection = (sel: SeekerSelection) => {
    setSelection(sel);
    setNameError("");
    setStep("name");
  };

  /* ── Step 2: Name Entry ── */
  const validateName = (value: string): string => {
    const trimmed = value.trim();
    if (!trimmed) return "Candidate name is required.";
    if (trimmed.length < 2) return "Candidate name must be at least 2 characters.";
    if (trimmed.length > 120) return "Candidate name must not exceed 120 characters.";
    return "";
  };

  const handleNameSubmit = async () => {
    if (isCreatingProfile || !selection) return;
    const error = validateName(candidateName);
    if (error) {
      setNameError(error);
      return;
    }
    setNameError("");
    setIsCreatingProfile(true);

    try {
      const res = await fetch("/api/seeker/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selection,
          candidateName: candidateName.trim(),
          isTestSubmission: isTestMode,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setNameError(data.error || "Failed to create submission.");
        return;
      }

      const data = await res.json();
      setSubmissionId(data.submission.submissionId);
      setSubmissionRecord(data.submission);
      setStep("upload");
    } catch {
      setNameError("Network error. Please try again.");
    } finally {
      setIsCreatingProfile(false);
    }
  };

  /* ── Step 3: File selection, local preview & upload ── */
  const addFiles = useCallback((newFiles: File[]) => {
    setFileErrors([]);
    const errors: string[] = [];
    const toAdd: LocalFile[] = [];

    for (const file of newFiles) {
      if (!ALLOWED_TYPES.includes(file.type)) {
        errors.push(
          `"${file.name}" is not a supported format (PDF, JPG, JPEG, PNG, WebP allowed).`
        );
        continue;
      }
      if (file.size > MAX_FILE_SIZE_BYTES) {
        errors.push(`"${file.name}" exceeds the ${MAX_FILE_SIZE_MB}MB limit.`);
        continue;
      }
      if (file.size === 0) {
        errors.push(`"${file.name}" is empty.`);
        continue;
      }

      const isPdf = file.type === "application/pdf";
      const previewUrl = URL.createObjectURL(file);
      activeUrlsRef.current.add(previewUrl);

      toAdd.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random()}`,
        file,
        previewUrl,
        isPdf,
      });
    }

    setLocalFiles((prev) => {
      const remainingSlots = MAX_FILES - prev.length;
      const kept = toAdd.slice(0, Math.max(0, remainingSlots));
      if (toAdd.length > remainingSlots) {
        errors.push(
          `Maximum ${MAX_FILES} files allowed. ${toAdd.length - remainingSlots} extra file(s) were not added.`
        );
        toAdd.slice(Math.max(0, remainingSlots)).forEach((extra) => {
          URL.revokeObjectURL(extra.previewUrl);
          activeUrlsRef.current.delete(extra.previewUrl);
        });
      }

      const existingTotalBytes = prev.reduce((acc, item) => acc + item.file.size, 0);
      let runningTotal = existingTotalBytes;
      const sizeAccepted: LocalFile[] = [];
      for (const item of kept) {
        if (runningTotal + item.file.size > MAX_TOTAL_SIZE_BYTES) {
          errors.push(
            `Adding "${item.file.name}" exceeds the ${MAX_TOTAL_SIZE_MB}MB total upload limit.`
          );
          URL.revokeObjectURL(item.previewUrl);
          activeUrlsRef.current.delete(item.previewUrl);
        } else {
          runningTotal += item.file.size;
          sizeAccepted.push(item);
        }
      }

      return [...prev, ...sizeAccepted];
    });

    if (errors.length) setFileErrors(errors);
  }, []);

  const removeFile = (id: string) => {
    setLocalFiles((prev) => {
      const removed = prev.find((f) => f.id === id);
      if (removed) {
        URL.revokeObjectURL(removed.previewUrl);
        activeUrlsRef.current.delete(removed.previewUrl);
      }
      return prev.filter((f) => f.id !== id);
    });
    if (inspectingFile?.id === id) {
      setInspectingFile(null);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    addFiles(Array.from(e.dataTransfer.files));
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      addFiles(Array.from(e.target.files));
      e.target.value = "";
    }
  };

  const handleSubmitUpload = async () => {
    if (!submissionId || isUploading) return;
    if (localFiles.length === 0) {
      setFileErrors(["Please select at least one file."]);
      return;
    }
    if (localFiles.length > MAX_FILES) {
      setFileErrors([`Maximum ${MAX_FILES} files allowed.`]);
      return;
    }

    setIsUploading(true);
    setUploadError("");
    setUploadProgress(15);

    try {
      const formData = new FormData();
      formData.append("submissionId", submissionId);
      for (const lf of localFiles) {
        formData.append("files[]", lf.file);
      }

      setUploadProgress(35);

      const res = await fetch("/api/seeker/upload", {
        method: "POST",
        body: formData,
      });

      setUploadProgress(85);

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Upload failed.");
      }

      const data = await res.json();
      setSubmissionRecord(data.submission);
      setUploadProgress(100);

      localFiles.forEach((f) => {
        URL.revokeObjectURL(f.previewUrl);
        activeUrlsRef.current.delete(f.previewUrl);
      });
      setLocalFiles([]);
      setInspectingFile(null);

      setStep("confirmation");
    } catch (err) {
      setUploadError((err as Error).message);
    } finally {
      setIsUploading(false);
    }
  };

  const handleResetTestFlow = () => {
    localFiles.forEach((f) => {
      URL.revokeObjectURL(f.previewUrl);
      activeUrlsRef.current.delete(f.previewUrl);
    });
    setLocalFiles([]);
    setInspectingFile(null);
    setSelection(null);
    setCandidateName("");
    setNameError("");
    setSubmissionId(null);
    setSubmissionRecord(null);
    setFileErrors([]);
    setUploadError("");
    setUploadProgress(0);
    setStep("selection");
  };

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const currentStepIndex =
    step === "selection" ? 0 : step === "name" ? 1 : step === "upload" ? 2 : 3;

  const renderIdentitySummary = (displayCandidateName?: string) => {
    if (!identity) return null;
    return (
      <div
        data-testid="seeker-candidate-summary"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
          gap: "0.75rem",
          padding: "0.9rem 1rem",
          background: "var(--secondary)",
          border: "1px solid var(--brand-border)",
          borderRadius: "var(--radius-md)",
          fontSize: "0.84rem",
        }}
      >
        <div>
          <div style={{ color: "var(--muted-foreground)", fontSize: "0.74rem", fontWeight: 600 }}>
            Uploaded By (Seeker Account — Locked)
          </div>
          <div style={{ fontWeight: 700, color: "var(--foreground)", marginTop: "0.15rem" }}>
            {seekerDisplayName}
          </div>
          <div style={{ color: "var(--primary)", fontWeight: 600, fontSize: "0.78rem" }}>
            Seeker Identity: {identity.seekerIdentity} ({identity.seekerGenderLabel})
          </div>
        </div>

        <div>
          <div style={{ color: "var(--muted-foreground)", fontSize: "0.74rem", fontWeight: 600 }}>
            Candidate Profile (Biodata Subject)
          </div>
          <div style={{ fontWeight: 700, color: "var(--foreground)", marginTop: "0.15rem" }}>
            {displayCandidateName?.trim() || `${identity.candidateIdentity} Candidate`}
          </div>
          <div style={{ color: "var(--primary)", fontWeight: 600, fontSize: "0.78rem" }}>
            Candidate Identity: {identity.candidateIdentity} ({identity.candidateGenderLabel}) · {identity.preferenceLabel}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className={styles.container}>
      {isTestMode && (
        <div
          style={{
            background: "rgba(255, 196, 0, 0.14)",
            border: "2px solid #b06000",
            borderRadius: "var(--radius-md)",
            padding: "0.65rem 1rem",
            fontSize: "0.825rem",
            fontWeight: 700,
            color: "#7b4300",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          <span>
            TEST SEEKER ROUTE (/testasseeker) — Isolated test mode. Submissions will not appear in the real public feed or notify real admins.
          </span>
          <button
            type="button"
            className={styles.secondaryBtn}
            style={{ padding: "0.3rem 0.7rem", fontSize: "0.78rem" }}
            onClick={handleResetTestFlow}
          >
            <RotateCcw size={13} style={{ display: "inline", marginRight: 4 }} />
            Reset Simulation
          </button>
        </div>
      )}

      {/* User Status Notifications */}
      {notifications
        .filter((n) => !n.isRead)
        .map((notif) => (
          <div
            key={notif.id}
            style={{
              backgroundColor:
                notif.status === "APPROVED"
                  ? "rgba(52, 168, 83, 0.12)"
                  : "rgba(198, 40, 40, 0.1)",
              border: `1px solid ${
                notif.status === "APPROVED" ? "#1e8e3e" : "var(--destructive)"
              }`,
              borderRadius: "var(--radius-md)",
              padding: "1rem 1.25rem",
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "0.75rem",
              color: notif.status === "APPROVED" ? "#1e8e3e" : "var(--destructive)",
              fontSize: "0.9rem",
            }}
          >
            <div style={{ display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
              <Bell size={18} style={{ marginTop: "2px", flexShrink: 0 }} />
              <div>
                <strong>{notif.title}</strong>
                <div>{notif.message}</div>
                {notif.remarks && (
                  <div style={{ marginTop: "0.25rem", fontSize: "0.85rem", fontStyle: "italic" }}>
                    Review Remarks: {notif.remarks}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await fetch("/api/notifications", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ notificationId: notif.id }),
                  });
                } finally {
                  setNotifications((prev) =>
                    prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
                  );
                }
              }}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "inherit",
                fontSize: "0.8rem",
                textDecoration: "underline",
                flexShrink: 0,
              }}
            >
              Dismiss
            </button>
          </div>
        ))}

      {/* Step Indicator */}
      {step !== "confirmation" && (
        <div className={styles.stepIndicator}>
          {["Preference", "Candidate Name", "Upload Biodata"].map((label, idx) => (
            <div key={label} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <div
                className={`${styles.stepDot} ${
                  currentStepIndex > idx
                    ? styles.stepDotCompleted
                    : currentStepIndex === idx
                    ? styles.stepDotActive
                    : ""
                }`}
                title={label}
              >
                {currentStepIndex > idx ? "✓" : idx + 1}
              </div>
              {idx < 2 && (
                <div
                  className={`${styles.stepLine} ${currentStepIndex > idx ? styles.stepLineCompleted : ""}`}
                />
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── Step 1: Selection ── */}
      {step === "selection" && (
        <div className={styles.selectionScreen}>
          <div
            style={{
              width: 56,
              height: 56,
              background: "var(--secondary)",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--primary)",
            }}
          >
            <Heart size={28} />
          </div>
          <h1 className={styles.selectionTitle}>Welcome to VastAlliance</h1>
          <p className={styles.selectionSubtitle}>
            Signed in as <strong>{seekerDisplayName}</strong>. Choose who you are looking for so we can set up the candidate biodata submission.
          </p>

          <div className={styles.selectionCards}>
            <button
              className={styles.selectionCard}
              onClick={() => handleSelection("LOOKING_FOR_BRIDE")}
              type="button"
            >
              {brideImageUrl && !brideImgFailed ? (
                <img
                  src={brideImageUrl}
                  alt="Looking for Bride"
                  className={styles.selectionCardImage}
                  onError={() => setBrideImgFailed(true)}
                />
              ) : (
                <SelectionIllustration variant="bride" />
              )}
              <div className={styles.selectionCardLabel}>{brideIdentity.preferenceLabel}</div>
              <div className={styles.selectionCardDesc}>{brideIdentity.selectionDescription}</div>
            </button>

            <button
              className={styles.selectionCard}
              onClick={() => handleSelection("LOOKING_FOR_GROOM")}
              type="button"
            >
              {groomImageUrl && !groomImgFailed ? (
                <img
                  src={groomImageUrl}
                  alt="Looking for Groom"
                  className={styles.selectionCardImage}
                  onError={() => setGroomImgFailed(true)}
                />
              ) : (
                <SelectionIllustration variant="groom" />
              )}
              <div className={styles.selectionCardLabel}>{groomIdentity.preferenceLabel}</div>
              <div className={styles.selectionCardDesc}>{groomIdentity.selectionDescription}</div>
            </button>
          </div>
        </div>
      )}

      {/* ── Step 2: Candidate Name Entry ── */}
      {step === "name" && selection && identity && (
        <div className={styles.nameStep}>
          <div className={styles.stepHeader}>
            <div className={styles.genderBadge} data-testid="assigned-seeker-gender">
              <UserCheck size={14} />
              {identity.preferenceLabel} · Seeker: {identity.seekerIdentity} ({identity.seekerGenderLabel}) · Candidate: {identity.candidateIdentity} ({identity.candidateGenderLabel})
            </div>
            <h2 className={styles.stepTitle}>{identity.namePromptLabel}</h2>
            <p className={styles.stepSubtitle}>
              Enter the full name of the <strong>{identity.candidateIdentity}</strong> candidate ({identity.candidateGenderLabel}) whose biodata will be uploaded and published upon approval.
            </p>
          </div>

          {renderIdentitySummary(candidateName)}

          <div className={styles.inputGroup}>
            <label className={styles.inputLabel} htmlFor="candidateName">
              {identity.namePromptLabel} <span style={{ color: "var(--destructive)" }}>*</span>
            </label>
            <input
              id="candidateName"
              type="text"
              className={styles.textInput}
              placeholder={identity.namePlaceholder}
              value={candidateName}
              onChange={(e) => {
                setCandidateName(e.target.value);
                if (nameError) setNameError(validateName(e.target.value));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleNameSubmit();
              }}
              autoFocus
              maxLength={120}
              disabled={isCreatingProfile}
            />
            {nameError && <p className={styles.inputError}>{nameError}</p>}
          </div>

          <div className={styles.buttonRow}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={isCreatingProfile}
              onClick={() => {
                setStep("selection");
                setSelection(null);
                setCandidateName("");
                setNameError("");
              }}
            >
              ← Back
            </button>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={handleNameSubmit}
              disabled={isCreatingProfile || !candidateName.trim()}
            >
              {isCreatingProfile ? "Creating Submission..." : "Continue →"}
            </button>
          </div>
        </div>
      )}

      {/* ── Step 3: Candidate Biodata Upload & Local Inspection ── */}
      {step === "upload" && submissionRecord && identity && (
        <div className={styles.uploadStep}>
          <div className={styles.nameStep}>
            <div className={styles.stepHeader}>
              <div className={styles.genderBadge}>
                <UserCheck size={14} />
                {identity.preferenceLabel} · Candidate: {identity.candidateIdentity} ({identity.candidateGenderLabel})
              </div>
              <h2 className={styles.stepTitle}>{identity.uploadHeading}</h2>
              <p className={styles.stepSubtitle}>
                {identity.uploadInstructions} Submitting biodata for{" "}
                <strong>{submissionRecord.candidateName}</strong> ({identity.candidateIdentity}, {identity.candidateGenderLabel}) · Submission ID:{" "}
                <code>{submissionRecord.submissionId}</code>.
              </p>
            </div>

            {renderIdentitySummary(submissionRecord.candidateName)}

            <div className={styles.infoCard}>
              <Sparkles size={18} color="var(--primary)" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                <strong>Files stay local in your browser</strong> until you click Submit Biodata. Add up to {MAX_FILES} files (max {MAX_FILE_SIZE_MB}MB each, {MAX_TOTAL_SIZE_MB}MB total), inspect every image or PDF below, and remove any file before submitting.
              </span>
            </div>

            {/* Drop zone */}
            <div
              className={`${styles.dropzone} ${isDragOver ? styles.dropzoneActive : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              onClick={() => !isUploading && fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && !isUploading) {
                  fileInputRef.current?.click();
                }
              }}
            >
              <Upload size={32} className={styles.dropzoneIcon} />
              <div className={styles.dropzoneLabel}>
                Drop {identity.candidateIdentity.toLowerCase()} biodata files here or click to browse
              </div>
              <div className={styles.dropzoneSubLabel}>
                PDF, JPG, JPEG, PNG, WebP • Max {MAX_FILE_SIZE_MB}MB per file • Up to {MAX_FILES} files
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,.webp,.gif"
                style={{ display: "none" }}
                onChange={handleFileInputChange}
                disabled={isUploading}
              />
            </div>

            {/* File validation errors */}
            {fileErrors.length > 0 && (
              <div className={styles.alertError}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <div>
                  {fileErrors.map((e, i) => (
                    <div key={i}>{e}</div>
                  ))}
                </div>
              </div>
            )}

            {/* File list */}
            {localFiles.length > 0 && (
              <div className={styles.fileList}>
                <div
                  className={
                    localFiles.length >= MAX_FILES ? styles.fileCountWarning : styles.fileCountInfo
                  }
                >
                  {localFiles.length} / {MAX_FILES} files selected for {submissionRecord.candidateName} ({identity.candidateIdentity})
                </div>
                {localFiles.map((lf, idx) => (
                  <div key={lf.id} className={styles.fileItem}>
                    <div className={styles.fileIcon}>
                      {lf.isPdf ? <FileText size={22} /> : <ImageIcon size={22} />}
                    </div>

                    <div className={styles.fileInfo}>
                      <div className={styles.fileName}>
                        {idx + 1}. {lf.file.name}
                      </div>
                      <div className={styles.fileMeta}>
                        {lf.file.type || "unknown"} · {formatFileSize(lf.file.size)}
                      </div>
                      <div style={{ display: "flex", gap: "0.6rem", marginTop: "0.25rem", alignItems: "center" }}>
                        <button
                          type="button"
                          className={styles.pdfViewLink}
                          style={{ background: "none", border: "none", padding: 0 }}
                          onClick={() =>
                            setInspectingFile(inspectingFile?.id === lf.id ? null : lf)
                          }
                        >
                          <Eye size={13} />
                          {inspectingFile?.id === lf.id ? "Hide Preview" : lf.isPdf ? "Preview PDF" : "Inspect Image"}
                        </button>
                      </div>
                    </div>

                    {!lf.isPdf && (
                      <img
                        src={lf.previewUrl}
                        alt={lf.file.name}
                        className={styles.filePreviewImage}
                        onClick={() => setInspectingFile(lf)}
                        style={{ cursor: "pointer" }}
                      />
                    )}

                    <button
                      type="button"
                      className={styles.fileRemoveBtn}
                      onClick={() => removeFile(lf.id)}
                      title="Remove file"
                      aria-label={`Remove ${lf.file.name}`}
                      disabled={isUploading}
                    >
                      <X size={16} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Local Document Inspector (Image & PDF Viewer) */}
            {inspectingFile && (
              <div
                style={{
                  border: "1px solid var(--brand-border)",
                  borderRadius: "var(--radius-md)",
                  overflow: "hidden",
                  background: "var(--card)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "0.6rem 0.9rem",
                    background: "var(--secondary)",
                    borderBottom: "1px solid var(--border)",
                    fontSize: "0.85rem",
                    fontWeight: 600,
                  }}
                >
                  <span>
                    Inspecting {identity.candidateIdentity} Biodata ({submissionRecord.candidateName}): {inspectingFile.file.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setInspectingFile(null)}
                    style={{
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: "var(--foreground)",
                      display: "flex",
                      alignItems: "center",
                    }}
                    aria-label="Close document preview"
                  >
                    <X size={16} />
                  </button>
                </div>
                {inspectingFile.isPdf ? (
                  <iframe
                    src={inspectingFile.previewUrl}
                    title={`PDF Preview - ${inspectingFile.file.name}`}
                    style={{ width: "100%", height: "420px", border: "none", display: "block" }}
                  />
                ) : (
                  <div style={{ padding: "1rem", textAlign: "center", background: "var(--muted)" }}>
                    <img
                      src={inspectingFile.previewUrl}
                      alt={inspectingFile.file.name}
                      style={{ maxWidth: "100%", maxHeight: "420px", objectFit: "contain" }}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Upload error */}
            {uploadError && (
              <div className={styles.alertError}>
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>{uploadError}</span>
              </div>
            )}

            {/* Progress bar during upload */}
            {isUploading && (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                <div className={styles.progressBar}>
                  <div
                    className={styles.progressFill}
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <div className={styles.statusMessage}>
                  <span className={styles.spinner} />
                  <span>Uploading {identity.candidateIdentity.toLowerCase()} biodata securely... {uploadProgress}%</span>
                </div>
              </div>
            )}

            <div className={styles.buttonRow}>
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={handleSubmitUpload}
                disabled={isUploading || localFiles.length === 0}
              >
                {isUploading ? (
                  <>
                    <span className={styles.spinner} />
                    Uploading...
                  </>
                ) : (
                  <>
                    <Upload size={16} />
                    Submit Biodata
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Confirmation Screen ── */}
      {step === "confirmation" && submissionRecord && (
        <div className={styles.confirmationScreen}>
          <div className={styles.confirmationIcon}>
            <CheckCircle2 size={36} />
          </div>
          <h2 className={styles.confirmationTitle}>
            {submissionRecord.profileStatus === "APPROVED"
              ? "Candidate Submission Approved!"
              : "Candidate Biodata Submitted!"}
          </h2>
          <p className={styles.confirmationText}>
            The {identity?.candidateIdentity.toLowerCase() || "candidate"} biodata for{" "}
            <strong>{submissionRecord.candidateName}</strong>{" "}
            {identity ? `(${identity.candidateGenderLabel})` : ""}{" "}
            {submissionRecord.profileStatus === "APPROVED"
              ? "has been verified by an administrator and published to the Public Feed."
              : "has been submitted for administrative review. An administrator has been notified. Upon approval, the candidate profile will be published to the public directory."}
          </p>

          <div style={{ width: "100%", textAlign: "left" }}>
            {renderIdentitySummary(submissionRecord.candidateName)}
          </div>

          {submissionRecord.documentCount > 0 && (
            <div
              style={{
                fontSize: "0.85rem",
                color: "var(--muted-foreground)",
                background: "var(--muted)",
                padding: "0.6rem 1rem",
                borderRadius: "var(--radius-md)",
              }}
            >
              {submissionRecord.documentCount} document{submissionRecord.documentCount !== 1 ? "s" : ""} uploaded · Submission ID:{" "}
              {submissionRecord.submissionId}
            </div>
          )}
          <div className={styles.alertPending}>
            <Clock size={16} style={{ flexShrink: 0 }} />
            <span>
              Current Status: <strong>{submissionRecord.profileStatus}</strong>
            </span>
          </div>
          {isTestMode && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleResetTestFlow}
            >
              Run Another Seeker Test
            </button>
          )}
        </div>
      )}
    </div>
  );
}
