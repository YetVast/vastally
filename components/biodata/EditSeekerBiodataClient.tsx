"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  User,
} from "lucide-react";
import { BiodataReviewEditor } from "@/components/document/BiodataReviewEditor";
import { SquareFileUploader } from "@/components/biodata/SquareFileUploader";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { isUnitAdminRole } from "@/lib/auth/role-utils";
import {
  MAX_SEEKER_TOTAL_BYTES,
  MAX_SEEKER_UPLOAD_FILES,
  validateSeekerUploadFileMetadata,
} from "@/lib/seeker/file-validation";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import { isDraftSeekerProfile, isPrivateSeekerProfile } from "@/lib/seeker/profile";
import { formatProfileStatusLabel } from "@/lib/seeker/status";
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
  myProfileHref?: string;
  savedProfilesHref?: string;
  bulkImportHref?: string;
  returnSource?: string | null;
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
  myProfileHref,
  savedProfilesHref,
  bulkImportHref,
  returnSource = null,
}: EditSeekerBiodataClientProps) {
  const router = useRouter();
  const { runWithLoading } = useLoadingOverlay();
  const isAdmin = isUnitAdminRole(currentUser.role);
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedDashboardHref = dashboardHref ?? "/unitadmin";
  const resolvedMyProfileHref =
    myProfileHref ?? (unitSlug ? `/${encodeURIComponent(unitSlug)}/profile` : "/profile");
  const resolvedSavedProfilesHref =
    savedProfilesHref ??
    (unitSlug ? `/${encodeURIComponent(unitSlug)}/matches?tab=saved` : "/matches?tab=saved");
  const resolvedBulkImportHref =
    bulkImportHref ??
    (unitSlug
      ? `/${encodeURIComponent(unitSlug)}/addprofile?method=bulk`
      : "/addprofile?method=bulk");
  const openedFromBulkImport = returnSource === "bulk-import";

  const [seeker, setSeeker] = useState<SeekerRecord>(initialSeeker);
  const isPrivateProfile = isPrivateSeekerProfile(seeker);
  const isDraftProfile = isDraftSeekerProfile(seeker);
  const hasTemporaryId = Boolean(seeker.importMetadata?.hasTemporaryId);
  const missingFields = seeker.importMetadata?.missingFields || [];
  const importWarnings = seeker.importMetadata?.warnings || [];
  const postSaveRedirectHref = isPrivateProfile
    ? resolvedSavedProfilesHref
    : openedFromBulkImport
      ? resolvedBulkImportHref
      : isAdmin
        ? resolvedDashboardHref
        : resolvedMyProfileHref;
  const [selectedProfileType, setSelectedProfileType] = useState<SeekerProfileType | null>(
    initialSeeker.profileTypeUnknown ? null : initialSeeker.profileType
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [successModalMessage, setSuccessModalMessage] = useState<string | null>(null);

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

  const handleCloseSuccessModal = useCallback(() => {
    setSuccessModalMessage(null);
    router.push(postSaveRedirectHref);
  }, [postSaveRedirectHref, router]);

  useEffect(() => {
    if (!successModalMessage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleCloseSuccessModal();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [handleCloseSuccessModal, successModalMessage]);

  const handleSaveBiodata = async (
    reviewedBiodata: StructuredBiodata,
    meta?: {
      profileType: SeekerProfileType | null;
      dateOfBirth?: string;
      timeOfBirth?: string;
    }
  ) => {
    if (isSaving) return;
    setIsSaving(true);
    setSaveError("");

    const nextProfileType: SeekerProfileType | null =
      meta?.profileType ?? selectedProfileType;

    if (!nextProfileType) {
      setSaveError("Please select Profile Type (Bride or Groom) before saving.");
      setIsSaving(false);
      return;
    }

    try {
      await runWithLoading(
        "Saving profile bio-data...",
        async () => {
          const res = await fetch(
            `${resolvedApiBase}/seekers/${encodeURIComponent(seeker.seekerUniqueId)}`,
            {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                biodata: reviewedBiodata,
                profileType: nextProfileType,
                ...(meta?.dateOfBirth ? { dateOfBirth: meta.dateOfBirth } : {}),
                ...(meta?.timeOfBirth ? { timeOfBirth: meta.timeOfBirth } : {}),
              }),
            }
          );

          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data?.seeker) {
            throw new Error(data?.error || `Failed to save ${terminology.biodataLabel}.`);
          }

          const wasDraftBeforeSave = isDraftSeekerProfile(seeker);
          setSeeker(data.seeker);
          if (
            !data.seeker?.profileTypeUnknown &&
            (data.seeker?.profileType === "BRIDE" ||
              data.seeker?.profileType === "GROOM")
          ) {
            setSelectedProfileType(data.seeker.profileType);
          }
          // Show success modal STRICTLY after backend confirms persistence
          const finalLabel = formatProfileStatusLabel(data.seeker.status);
          const destinationLabel = isPrivateProfile
            ? "Saved Profiles"
            : openedFromBulkImport
              ? "Bulk Import Drafts"
              : isAdmin
                ? "UnitAdmin Dashboard"
                : "My Profile";
          setSuccessModalMessage(
            isPrivateProfile
              ? `${getProfileTerminology(data.seeker?.profileType ?? nextProfileType).biodataTitle} saved privately. Closing this message will return to Saved Profiles.`
              : wasDraftBeforeSave
                ? `${getProfileTerminology(data.seeker?.profileType ?? nextProfileType).biodataTitle} reviewed and saved. Status transitioned from Draft to ${finalLabel} (existing profile ID ${data.seeker.seekerUniqueId} updated). Closing this message will take you to ${destinationLabel}.`
                : `${getProfileTerminology(data.seeker?.profileType ?? nextProfileType).biodataTitle} saved successfully. Closing this message will take you to ${destinationLabel}.`
          );
        },
        {
          errorTitle: "Save Failed",
          key: `save-biodata-${seeker.seekerUniqueId}`,
        }
      );
    } catch (err) {
      setSaveError(
        (err as Error).message || `Unable to save ${terminology.biodataLabel}.`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleFilesSelected = async (picked: File[]) => {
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
      await runWithLoading(
        `Uploading ${picked.length} file${picked.length === 1 ? "" : "s"}...`,
        async () => {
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
            `Uploaded ${addedCount} file${addedCount === 1 ? "" : "s"} (${data.uploadCount ?? uploadCount + addedCount} / ${MAX_SEEKER_UPLOAD_FILES}).`
          );
        },
        {
          errorTitle: "Upload Failed",
          key: `upload-${seeker.seekerUniqueId}`,
        }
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
    await runWithLoading(
      "Deleting document...",
      async () => {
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
      },
      {
        errorTitle: "Delete Failed",
        key: `delete-file-${fileId}`,
      }
    );
  };

  const uploadSlot = (
    <SquareFileUploader
      files={uploadedFiles}
      uploadCount={uploadCount}
      maxFiles={MAX_SEEKER_UPLOAD_FILES}
      totalBytes={totalBytes}
      isUploading={isUploadingFiles}
      uploadSuccess={uploadSuccess}
      uploadError={uploadError}
      warning={filesWarning}
      onFilesSelected={handleFilesSelected}
      onDeleteFile={handleDeleteFile}
    />
  );

  return (
    <div className={styles.pageWrapper}>
      {/* Top context bar (Back to Bride/Groom Profile button completely removed for Seekers) */}
      <div className={styles.contextBar}>
        <div className={styles.contextInfo}>
          <div className={styles.contextBadgesRow}>
            <span className={styles.profileBadge}>
              {isAdmin ? <ShieldCheck size={13} /> : <User size={13} />}
              {isPrivateProfile
                ? `Private ${terminology.profileBadge}`
                : isDraftProfile
                  ? `Draft · ${terminology.profileBadge}`
                  : terminology.profileBadge}
            </span>
            <code className={styles.profileIdCode}>{seeker.seekerUniqueId}</code>
          </div>
          <div className={styles.ownerLine}>
            Owner:{" "}
            <strong>
              {seeker.ownerEmail || seeker.ownerUserId || "Not linked"}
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

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {openedFromBulkImport && (
            <Link href={resolvedBulkImportHref} className={styles.backLink}>
              <ArrowLeft size={15} />
              Back to Bulk Import
            </Link>
          )}
          {isAdmin && (
            <Link href={resolvedDashboardHref} className={styles.backLink}>
              <ArrowLeft size={15} />
              Back to UnitAdmin Dashboard
            </Link>
          )}
        </div>
      </div>

      {(isDraftProfile || hasTemporaryId) && (
        <div
          role="status"
          className={`${styles.statusBanner} ${styles.statusWarning}`}
          data-testid="draft-review-banner"
        >
          <AlertCircle size={18} className={styles.statusIcon} />
          <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem", fontWeight: 500 }}>
            <strong>
              {isDraftProfile
                ? "Draft Profile — Review Required Before Submission"
                : "Temporary Profile ID Assigned"}
            </strong>
            <span>
              {hasTemporaryId
                ? `Temporary ID (${seeker.seekerUniqueId}) was assigned because key identity details were missing during extraction. The ID is not used as the candidate name and remains immutable. `
                : ""}
              {missingFields.length > 0
                ? `Missing or unconfirmed fields: ${missingFields.join(", ")}. `
                : ""}
              {isDraftProfile
                ? isPrivateProfile
                  ? "Saving updates this existing record privately."
                  : "Saving updates this existing record (no duplicate created) and moves status from Draft to Not Verified."
                : "Please verify all fields before saving."}
            </span>
            {importWarnings.length > 0 && (
              <span style={{ fontSize: "0.82rem" }}>{importWarnings.join(" ")}</span>
            )}
          </div>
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
        submitLabel="Save Bio-Data"
        isSubmitting={isSaving}
        profileType={selectedProfileType}
        showProfileTypeDropdown={true}
        hideGenderField={true}
        hideEditorHeader={true}
        collapsibleSections={true}
        simplifiedSeekerEditor={true}
        initialDateOfBirth={seeker.dateOfBirth}
        initialTimeOfBirth={seeker.timeOfBirth}
        allowUnselectedProfileType={Boolean(seeker.profileTypeUnknown)}
        allowEmptyInitialBirth={!seeker.dateOfBirth || isDraftProfile}
        onProfileTypeChange={(nextType) => setSelectedProfileType(nextType)}
        headerUploadSlot={uploadSlot}
        onSubmit={handleSaveBiodata}
      />

      {successModalMessage && (
        <div
          className={styles.successModalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-success-modal-title"
          data-testid="save-success-modal"
          onClick={handleCloseSuccessModal}
        >
          <div
            className={styles.successModalDialog}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.successModalIcon} aria-hidden="true">
              <CheckCircle2 size={28} />
            </div>
            <h2 id="save-success-modal-title" className={styles.successModalTitle}>
              Profile Saved
            </h2>
            <p className={styles.successModalMessage}>{successModalMessage}</p>
            <button
              type="button"
              className={styles.successModalButton}
              onClick={handleCloseSuccessModal}
            >
              {isPrivateProfile
                ? "Go to Saved Profiles"
                : openedFromBulkImport
                  ? "Back to Bulk Import"
                  : isAdmin
                    ? "Go to UnitAdmin Dashboard"
                    : "Go to My Profile"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
