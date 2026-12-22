"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  User,
} from "lucide-react";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { UploadedFilesSection } from "@/components/biodata/UploadedFilesSection";
import { isUnitAdminRole } from "@/lib/auth/role-utils";
import {
  MAX_SEEKER_TOTAL_BYTES,
  MAX_SEEKER_UPLOAD_FILES,
  UPLOAD_ACCEPT_ATTRIBUTE,
  validateSeekerUploadFileMetadata,
} from "@/lib/seeker/file-validation";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import type { StructuredBiodata } from "@/types/biodata";
import type {
  SeekerProfileType,
  SeekerRecord,
  SeekerUploadedFileDto,
} from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";
import styles from "./EditSeekerBiodata.module.css";

interface EditSeekerBiodataClientProps {
  initialSeeker: SeekerRecord;
  currentUser: VastSessionUser;
  unitSlug?: string;
  apiBasePath?: string;
  dashboardHref?: string;
  homeHref?: string;
}

function seedFilesFromSeeker(
  seeker: SeekerRecord,
  apiBasePath: string
): SeekerUploadedFileDto[] {
  return [...(seeker.uploadedFiles || [])]
    .sort((a, b) => a.fileIndex - b.fileIndex)
    .map((f) => ({
      fileId: f.fileId,
      seekerId: f.seekerId,
      unitId: f.unitId,
      candidateProfileId: f.candidateProfileId,
      fileIndex: f.fileIndex,
      originalFileName: f.originalFileName,
      storedFileName: f.storedFileName,
      mimeType: f.mimeType,
      fileSize: f.fileSize,
      uploadedAt: f.uploadedAt,
      uploadTimestamp: f.uploadTimestamp,
      previewUrl: `${apiBasePath}/seekers/${encodeURIComponent(seeker.seekerUniqueId)}/files/${encodeURIComponent(f.fileId)}`,
    }));
}

export function EditSeekerBiodataClient({
  initialSeeker,
  currentUser,
  unitSlug,
  apiBasePath,
  dashboardHref,
  homeHref,
}: EditSeekerBiodataClientProps) {
  const isAdmin = isUnitAdminRole(currentUser.role);
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedDashboardHref = dashboardHref ?? "/unitadmin";
  const resolvedHomeHref = homeHref ?? (unitSlug ? `/${unitSlug}` : "/");

  const [seeker, setSeeker] = useState<SeekerRecord>(initialSeeker);
  const [selectedProfileType, setSelectedProfileType] = useState<SeekerProfileType>(
    initialSeeker.profileType
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState("");
  const [saveError, setSaveError] = useState("");

  // Persisted GitHub storage file metadata (never temporary client state)
  const initialSeeded = seedFilesFromSeeker(initialSeeker, resolvedApiBase);
  const [uploadedFiles, setUploadedFiles] =
    useState<SeekerUploadedFileDto[]>(initialSeeded);
  const [uploadCount, setUploadCount] = useState<number>(initialSeeded.length);
  const [totalBytes, setTotalBytes] = useState<number>(() =>
    initialSeeded.reduce((sum, f) => sum + f.fileSize, 0)
  );
  const [filesWarning, setFilesWarning] = useState<string | undefined>(undefined);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState("");
  const [uploadError, setUploadError] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const terminology = getProfileTerminology(selectedProfileType);
  const filesEndpoint = `${resolvedApiBase}/seekers/${encodeURIComponent(seeker.seekerUniqueId)}/files`;

  const applyServerFileSummary = useCallback(
    (data: {
      files?: SeekerUploadedFileDto[];
      uploadCount?: number;
      totalBytes?: number;
      warning?: string;
    }) => {
      if (Array.isArray(data.files)) {
        setUploadedFiles(data.files);
      }
      if (typeof data.uploadCount === "number") {
        setUploadCount(data.uploadCount);
      }
      if (typeof data.totalBytes === "number") {
        setTotalBytes(data.totalBytes);
      }
      setFilesWarning(data.warning);
    },
    []
  );

  // Hydrate persisted metadata directly from the server/GitHub manifest when opening the editor
  useEffect(() => {
    let active = true;
    async function loadPersistedFiles() {
      try {
        const res = await fetch(filesEndpoint, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (active) {
          applyServerFileSummary(data);
        }
      } catch {
        // Non-blocking: retains SSR-seeded persisted metadata
      }
    }
    loadPersistedFiles();
    return () => {
      active = false;
    };
  }, [applyServerFileSummary, filesEndpoint]);

  const handleSaveBiodata = async (
    reviewedBiodata: StructuredBiodata,
    meta?: { profileType: SeekerProfileType | null }
  ) => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError("");
    setSaveSuccess("");

    const nextProfileType: SeekerProfileType =
      meta?.profileType ?? selectedProfileType;

    try {
      const res = await fetch(
        `${resolvedApiBase}/seekers/${encodeURIComponent(seeker.seekerUniqueId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            biodata: reviewedBiodata,
            profileType: nextProfileType,
          }),
        }
      );

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Failed to save ${terminology.biodataLabel}.`);
      }

      setSeeker(data.seeker);
      if (
        data.seeker?.profileType === "BRIDE" ||
        data.seeker?.profileType === "GROOM"
      ) {
        setSelectedProfileType(data.seeker.profileType);
      }
      setSaveSuccess(
        `${getProfileTerminology(data.seeker?.profileType ?? nextProfileType).biodataTitle} saved successfully.`
      );
    } catch (err) {
      setSaveError(
        (err as Error).message || `Unable to save ${terminology.biodataLabel}.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleTriggerUpload = () => {
    if (isUploadingFiles || uploadCount >= MAX_SEEKER_UPLOAD_FILES) return;
    setUploadError("");
    setUploadSuccess("");
    fileInputRef.current?.click();
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (picked.length === 0 || isUploadingFiles) return;

    setUploadError("");
    setUploadSuccess("");

    const remainingSlots = Math.max(0, MAX_SEEKER_UPLOAD_FILES - uploadCount);
    if (picked.length > remainingSlots) {
      setUploadError(
        remainingSlots === 0
          ? `Maximum limit of ${MAX_SEEKER_UPLOAD_FILES} files reached. Delete an existing file before uploading more.`
          : `You selected ${picked.length} file(s), but only ${remainingSlots} upload slot${remainingSlots === 1 ? "" : "s"} remain (${uploadCount} / ${MAX_SEEKER_UPLOAD_FILES} used).`
      );
      return;
    }

    let runningTotal = totalBytes;
    const errors: string[] = [];
    for (const file of picked) {
      const check = validateSeekerUploadFileMetadata({
        name: file.name,
        type: file.type,
        size: file.size,
      });
      if (!check.valid) {
        errors.push(check.error || `Invalid file "${file.name}".`);
        continue;
      }
      runningTotal += file.size;
      if (runningTotal > MAX_SEEKER_TOTAL_BYTES) {
        errors.push("Total upload size across all files exceeds the 50 MB limit.");
        break;
      }
    }

    if (errors.length > 0) {
      setUploadError(errors.join(" "));
      return;
    }

    setIsUploadingFiles(true);
    try {
      const formData = new FormData();
      for (const file of picked) {
        formData.append("files[]", file);
      }

      const res = await fetch(filesEndpoint, {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error ||
            `Failed to upload ${terminology.photosLabel} / ${terminology.biodataLabel}.`
        );
      }

      applyServerFileSummary(data);
      const addedCount = Array.isArray(data.uploaded) ? data.uploaded.length : picked.length;
      setUploadSuccess(
        `Uploaded ${addedCount} file${addedCount === 1 ? "" : "s"} to ${terminology.profileLabel} (${data.uploadCount ?? uploadCount + addedCount} / ${MAX_SEEKER_UPLOAD_FILES}).`
      );
    } catch (err) {
      setUploadError(
        (err as Error).message ||
          `Unable to upload ${terminology.photosLabel} / ${terminology.biodataLabel}.`
      );
    } finally {
      setIsUploadingFiles(false);
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    setUploadError("");
    setUploadSuccess("");
    const res = await fetch(`${filesEndpoint}/${encodeURIComponent(fileId)}`, {
      method: "DELETE",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || "Failed to delete file from central storage.");
    }
    applyServerFileSummary(data);
    setUploadSuccess(
      `File deleted. Upload capacity updated (${data.uploadCount} / ${MAX_SEEKER_UPLOAD_FILES}).`
    );
  };

  const atLimit = uploadCount >= MAX_SEEKER_UPLOAD_FILES;

  const uploadSlot = (
    <div className={styles.uploadFeedbackStack}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={UPLOAD_ACCEPT_ATTRIBUTE}
        className={styles.hiddenFileInput}
        data-testid="biodata-file-upload-input"
        aria-label={`Select ${terminology.photosLabel} or ${terminology.biodataLabel} files`}
        onChange={handleFilesSelected}
      />

      <div className={styles.uploadMetaRow}>
        <span>
          Allowed: JPG, JPEG, PNG, WEBP, PDF · Max 15 MB per file · Max 50 MB total
        </span>
        <strong data-testid="editor-upload-capacity">
          Uploaded Files: {uploadCount} / {MAX_SEEKER_UPLOAD_FILES}
        </strong>
      </div>

      {isUploadingFiles && (
        <div className={styles.uploadProgressRow} role="status">
          <Loader2 size={16} className={styles.spinner} />
          <span>
            Uploading {terminology.photosLabel} / {terminology.biodataLabel} to central storage...
          </span>
        </div>
      )}

      {uploadSuccess && (
        <div
          className={`${styles.statusBanner} ${styles.statusSuccess}`}
          role="status"
        >
          <CheckCircle2 size={17} className={styles.statusIcon} />
          <span>{uploadSuccess}</span>
        </div>
      )}

      {uploadError && (
        <div
          className={`${styles.statusBanner} ${styles.statusError}`}
          role="alert"
        >
          <AlertCircle size={17} className={styles.statusIcon} />
          <span>{uploadError}</span>
        </div>
      )}

      <UploadedFilesSection
        files={uploadedFiles}
        uploadCount={uploadCount}
        maxFiles={MAX_SEEKER_UPLOAD_FILES}
        profileType={selectedProfileType}
        totalBytes={totalBytes}
        warning={filesWarning}
        onDeleteFile={handleDeleteFile}
      />
    </div>
  );

  return (
    <div className={styles.pageWrapper}>
      {/* Top context bar */}
      <div className={styles.contextBar}>
        <div className={styles.contextInfo}>
          <div className={styles.contextBadgesRow}>
            <span className={styles.profileBadge}>
              {isAdmin ? <ShieldCheck size={13} /> : <User size={13} />}
              {terminology.profileBadge}
            </span>
            <code className={styles.profileIdCode}>{seeker.seekerUniqueId}</code>
          </div>
          <div className={styles.ownerLine}>
            Owner:{" "}
            <strong>
              {seeker.ownerEmail || seeker.ownerUserId || "Pending link"}
            </strong>
            {(seeker.creationSource === "ADMIN" ||
              seeker.creationSource === "UNIT_ADMIN") && (
              <>
                {" "}
                · Added by UnitAdmin (<strong>{seeker.createdBy}</strong>)
              </>
            )}
          </div>
        </div>

        <Link
          href={isAdmin ? resolvedDashboardHref : resolvedHomeHref}
          className={styles.backLink}
        >
          <ArrowLeft size={15} />
          {isAdmin ? "Back to UnitAdmin Dashboard" : `Back to ${terminology.profileHeading}`}
        </Link>
      </div>

      {saveSuccess && (
        <div
          role="status"
          className={`${styles.statusBanner} ${styles.statusSuccess}`}
        >
          <CheckCircle2 size={18} className={styles.statusIcon} />
          <span>{saveSuccess}</span>
        </div>
      )}

      {saveError && (
        <div
          role="alert"
          className={`${styles.statusBanner} ${styles.statusError}`}
        >
          <AlertCircle size={18} className={styles.statusIcon} />
          <span>{saveError}</span>
        </div>
      )}

      <BiodataReviewEditor
        initialBiodata={seeker.biodata}
        documentFileName={seeker.seekerUniqueId}
        editorTitle="Edit Bio-Data"
        editorSubtitle={`Profile ID: ${seeker.seekerUniqueId} (${terminology.subjectLabel}) • Long-press drag handles to reorder, or click a handle to delete.`}
        submitLabel="Save Bio-Data"
        isSubmitting={isSaving}
        profileType={selectedProfileType}
        showProfileTypeDropdown={true}
        hideGenderField={true}
        onProfileTypeChange={(nextType) => setSelectedProfileType(nextType)}
        onUploadClick={handleTriggerUpload}
        uploadDisabled={isUploadingFiles || atLimit}
        uploadDisabledReason={
          atLimit
            ? `Maximum limit of ${MAX_SEEKER_UPLOAD_FILES} uploaded files reached.`
            : "Upload in progress..."
        }
        headerUploadSlot={uploadSlot}
        onSubmit={handleSaveBiodata}
      />
    </div>
  );
}
