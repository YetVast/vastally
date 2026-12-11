"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Phone,
  RotateCcw,
  ShieldCheck,
  Upload,
  User,
} from "lucide-react";
import {
  AddProfileValidationErrors,
  DEFAULT_SEEKER_DOB,
  DEFAULT_SEEKER_TOB,
  getBirthDateBounds,
  validateAddProfileInput,
} from "@/lib/seeker/profile";
import { SeekerDuplicateConflict, SeekerProfileType } from "@/types/seeker";
import { VastSessionUser } from "@/types/user";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import styles from "./AddProfileForm.module.css";

interface AddProfileFormProps {
  currentUser: VastSessionUser;
  initialBrideImageUrl?: string | null;
  initialGroomImageUrl?: string | null;
  initialAdminContactPhone?: string | null;
  referenceYear?: number;
}

const ALLOWED_IMAGE_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function AddProfileForm({
  currentUser,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  initialAdminContactPhone = null,
  referenceYear,
}: AddProfileFormProps) {
  const router = useRouter();
  const isAdmin = currentUser.role === "ADMIN";
  const pageTitle = isAdmin ? "Add Profile as Admin" : "Add Profile as Seeker";

  const bounds = useMemo(() => {
    const refDate =
      typeof referenceYear === "number"
        ? new Date(referenceYear, 0, 1)
        : new Date();
    return getBirthDateBounds(refDate);
  }, [referenceYear]);

  // Step 1: Profile type choice (never pre-selected)
  const [profileType, setProfileType] = useState<SeekerProfileType | null>(null);

  // Admin-managed selection images (fallback to woman/man emoji)
  const [brideImageUrl, setBrideImageUrl] = useState<string | null>(
    initialBrideImageUrl
  );
  const [groomImageUrl, setGroomImageUrl] = useState<string | null>(
    initialGroomImageUrl
  );
  const [brideImgFailed, setBrideImgFailed] = useState(false);
  const [groomImgFailed, setGroomImgFailed] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<"bride" | "groom" | null>(null);
  const [imageMsg, setImageMsg] = useState("");
  const [imageError, setImageError] = useState("");

  const brideInputRef = useRef<HTMLInputElement>(null);
  const groomInputRef = useRef<HTMLInputElement>(null);

  // Step 2: Initial required details (defaults: January 1, 1991 at 7:47 AM)
  const [firstName, setFirstName] = useState("");
  const [surname, setSurname] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState(DEFAULT_SEEKER_DOB);
  const [timeOfBirth, setTimeOfBirth] = useState(DEFAULT_SEEKER_TOB);
  const [seekerEmail, setSeekerEmail] = useState("");

  const [fieldErrors, setFieldErrors] = useState<AddProfileValidationErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [duplicateConflict, setDuplicateConflict] =
    useState<SeekerDuplicateConflict | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleAdminImageUpload = async (
    file: File,
    slot: "bride" | "groom"
  ) => {
    if (!isAdmin || uploadingSlot) return;
    setImageError("");
    setImageMsg("");

    if (!ALLOWED_IMAGE_MIME.has(file.type)) {
      setImageError("Please choose a JPG, PNG, or WebP image.");
      return;
    }
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      setImageError("Image must be between 1 byte and 5MB.");
      return;
    }

    setUploadingSlot(slot);
    try {
      const base64 = arrayBufferToBase64(await file.arrayBuffer());
      const body =
        slot === "bride"
          ? {
              brideSelectionImageBase64: base64,
              brideSelectionImageMimeType: file.type,
            }
          : {
              groomSelectionImageBase64: base64,
              groomSelectionImageMimeType: file.type,
            };

      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to update image.");
      }

      if (slot === "bride") {
        setBrideImageUrl(data.config?.brideSelectionImageUrl || null);
        setBrideImgFailed(false);
        setImageMsg("Bride choice image updated.");
      } else {
        setGroomImageUrl(data.config?.groomSelectionImageUrl || null);
        setGroomImgFailed(false);
        setImageMsg("Groom choice image updated.");
      }
    } catch (err) {
      setImageError((err as Error).message || "Failed to upload image.");
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleResetToEmoji = async (slot: "bride" | "groom") => {
    if (!isAdmin || uploadingSlot) return;
    setImageError("");
    setImageMsg("");
    setUploadingSlot(slot);
    try {
      const body =
        slot === "bride"
          ? { removeBrideSelectionImage: true }
          : { removeGroomSelectionImage: true };
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to reset image.");
      }
      if (slot === "bride") {
        setBrideImageUrl(null);
        setBrideImgFailed(false);
        setImageMsg("Bride choice reset to default emoji.");
      } else {
        setGroomImageUrl(null);
        setGroomImgFailed(false);
        setImageMsg("Groom choice reset to default emoji.");
      }
    } catch (err) {
      setImageError((err as Error).message || "Failed to reset image.");
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setSubmitError("");
    setDuplicateConflict(null);

    const validation = validateAddProfileInput(
      {
        profileType: profileType ?? undefined,
        firstName,
        surname,
        dateOfBirth,
        timeOfBirth,
        seekerEmail: isAdmin ? seekerEmail : undefined,
      },
      {
        requireSeekerEmail: isAdmin,
        referenceDate:
          typeof referenceYear === "number"
            ? new Date(referenceYear, 0, 1)
            : new Date(),
      }
    );

    if (!validation.isValid || !validation.data) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const payload: Record<string, string> = {
        profileType: validation.data.profileType,
        firstName: validation.data.firstName,
        surname: validation.data.surname,
        dateOfBirth: validation.data.dateOfBirth,
        timeOfBirth: validation.data.timeOfBirth,
      };
      if (isAdmin && validation.data.seekerEmail) {
        payload.seekerEmail = validation.data.seekerEmail;
      }

      const res = await fetch("/api/seekers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (res.status === 409 && data?.code === "DUPLICATE_SEEKER_NAME") {
        setDuplicateConflict({
          code: "DUPLICATE_SEEKER_NAME",
          error: data.error || "A seeker profile with this name already exists.",
          existingSeekerId: data.existingSeekerId,
          adminContactPhone:
            data.adminContactPhone ?? initialAdminContactPhone ?? null,
        });
        return;
      }

      if (!res.ok) {
        if (data?.fieldErrors) {
          setFieldErrors(data.fieldErrors);
        }
        setSubmitError(data?.error || "Unable to create seeker profile. Please try again.");
        return;
      }

      const seekerUniqueId = data?.seeker?.seekerUniqueId;
      if (!seekerUniqueId) {
        setSubmitError("Server response did not include a seeker profile ID.");
        return;
      }

      router.push(`/editBioData/${encodeURIComponent(seekerUniqueId)}`);
    } catch {
      setSubmitError("Network error while saving seeker profile. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const effectiveAdminPhone =
    duplicateConflict?.adminContactPhone ?? initialAdminContactPhone ?? null;

  return (
    <div className={styles.pageContainer}>
      {/* Page Title Card (No Close button; navbar handles navigation) */}
      <div className={styles.headerCard}>
        <span className={styles.rolePill}>
          {isAdmin ? <ShieldCheck size={14} /> : <User size={14} />}
          {isAdmin ? "Administrator Session" : "Match Seeker Session"}
        </span>
        <h1 className={styles.pageTitle}>{pageTitle}</h1>
        <p className={styles.pageSubtitle}>
          {isAdmin
            ? "Select whether you are adding a Bride or Groom profile, enter the seeker's initial details and email, then continue to bio-data editing."
            : "Select whether you are adding a Bride or Groom profile, enter the initial details below, and continue to bio-data editing."}
        </p>
      </div>

      {/* Step 1: Choose Profile Type */}
      <section className={styles.sectionCard} aria-labelledby="profile-type-heading">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 id="profile-type-heading" className={styles.sectionHeading}>
              Choose Profile Type <span className={styles.requiredMark}>*</span>
            </h2>
            <p className={styles.sectionHint}>
              Select whether this profile is for a Bride or a Groom before entering details.
            </p>
          </div>
        </div>

        {imageMsg && (
          <div className={styles.alertSuccess} role="status">
            <CheckCircle2 size={16} />
            <span>{imageMsg}</span>
          </div>
        )}

        {imageError && (
          <div className={styles.alertError} role="alert">
            <AlertCircle size={16} />
            <span>{imageError}</span>
          </div>
        )}

        <div className={styles.typeGrid} role="group" aria-label="Profile type selection">
          {(
            [
              {
                type: "BRIDE" as const,
                slot: "bride" as const,
                title: "Add Bride’s profile",
                subtitle: "Create a female candidate profile and proceed to edit bio-data.",
                emoji: "👩",
                emojiLabel: "Woman emoji for Bride's profile",
                uploadLabel: "Upload Bride Image",
                replaceLabel: "Replace Bride Image",
                uploadAriaLabel: "Upload Bride choice image",
                resetTitle: "Reset to default woman emoji",
                imageUrl: brideImageUrl,
                imgFailed: brideImgFailed,
                onImgError: () => setBrideImgFailed(true),
                inputRef: brideInputRef,
              },
              {
                type: "GROOM" as const,
                slot: "groom" as const,
                title: "Add Groom’s profile",
                subtitle: "Create a male candidate profile and proceed to edit bio-data.",
                emoji: "👨",
                emojiLabel: "Man emoji for Groom's profile",
                uploadLabel: "Upload Groom Image",
                replaceLabel: "Replace Groom Image",
                uploadAriaLabel: "Upload Groom choice image",
                resetTitle: "Reset to default man emoji",
                imageUrl: groomImageUrl,
                imgFailed: groomImgFailed,
                onImgError: () => setGroomImgFailed(true),
                inputRef: groomInputRef,
              },
            ]
          ).map((card) => {
            const isSelected = profileType === card.type;
            const hasCustomImage = Boolean(card.imageUrl && !card.imgFailed);
            return (
              <div
                key={card.type}
                className={`${styles.typeCardShell} ${
                  isSelected ? styles.typeCardShellSelected : ""
                }`}
              >
                <button
                  type="button"
                  className={styles.typeSelectButton}
                  aria-pressed={isSelected}
                  disabled={isSubmitting}
                  onClick={() => {
                    setProfileType(card.type);
                    setFieldErrors((prev) => ({ ...prev, profileType: undefined }));
                  }}
                >
                  <div className={styles.visualContainer}>
                    {hasCustomImage ? (
                      <img
                        src={card.imageUrl!}
                        alt={card.title}
                        className={styles.customImage}
                        onError={card.onImgError}
                      />
                    ) : (
                      <span
                        className={styles.emojiVisual}
                        role="img"
                        aria-label={card.emojiLabel}
                      >
                        {card.emoji}
                      </span>
                    )}
                  </div>

                  <div className={styles.typeTitle}>{card.title}</div>
                  <div className={styles.typeSubtitle}>{card.subtitle}</div>

                  {isSelected ? (
                    <span className={styles.selectedBadge}>
                      <CheckCircle2 size={13} /> Selected
                    </span>
                  ) : (
                    <span className={styles.unselectedHint}>Click to select</span>
                  )}
                </button>

                {isAdmin && (
                  <div className={styles.adminImageToolbar}>
                    <button
                      type="button"
                      className={styles.imageActionBtn}
                      disabled={uploadingSlot !== null || isSubmitting}
                      onClick={() => card.inputRef.current?.click()}
                    >
                      <Upload size={13} />
                      {uploadingSlot === card.slot
                        ? "Uploading..."
                        : hasCustomImage
                          ? card.replaceLabel
                          : card.uploadLabel}
                    </button>
                    {hasCustomImage && (
                      <button
                        type="button"
                        className={styles.imageActionBtn}
                        disabled={uploadingSlot !== null || isSubmitting}
                        onClick={() => handleResetToEmoji(card.slot)}
                        title={card.resetTitle}
                      >
                        <RotateCcw size={13} /> Use Emoji
                      </button>
                    )}
                    <input
                      ref={card.inputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className={styles.hiddenFileInput}
                      aria-label={card.uploadAriaLabel}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleAdminImageUpload(file, card.slot);
                        e.target.value = "";
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {fieldErrors.profileType && (
          <div className={styles.fieldError} role="alert">
            {fieldErrors.profileType}
          </div>
        )}
      </section>

      {/* Step 2: Required Initial Details (shown after profile type is selected) */}
      {profileType && (
        <form
          onSubmit={handleSubmit}
          noValidate
          className={styles.sectionCard}
          aria-busy={isSubmitting}
        >
          <div className={styles.sectionHeadingRow}>
            <div>
              <h2 className={styles.sectionHeading}>
                {profileType === "BRIDE"
                  ? "Bride's Initial Details"
                  : "Groom's Initial Details"}
              </h2>
              <p className={styles.sectionHint}>
                All fields below are required to generate a unique profile ID and prevent duplicates.
              </p>
            </div>
          </div>

          {/* Ownership Context */}
          {!isAdmin && (
            <div className={styles.ownershipSummaryBox}>
              <strong>Profile Owner (Authenticated Session):</strong>
              <span>
                {currentUser.displayName || currentUser.yvUserId}
                {currentUser.email ? ` (${currentUser.email})` : ""} · Account ID:{" "}
                <code>{currentUser.yvUserId}</code>
              </span>
            </div>
          )}

          {/* Duplicate Profile Conflict Alert */}
          {duplicateConflict && (
            <div className={styles.duplicateBox} role="alert">
              <div className={styles.duplicateHeading}>
                <AlertTriangle size={18} />
                <span>Seeker profile already exists</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.9rem" }}>
                {duplicateConflict.error} A duplicate record was not created.
              </p>

              {isAdmin && duplicateConflict.existingSeekerId ? (
                <Link
                  href={`/editBioData/${encodeURIComponent(duplicateConflict.existingSeekerId)}`}
                  className={styles.duplicateActionLink}
                >
                  Edit Existing Profile ({duplicateConflict.existingSeekerId})
                  <ArrowRight size={15} />
                </Link>
              ) : (
                <div className={styles.duplicateContactRow}>
                  <strong>Contact admin:</strong>
                  {effectiveAdminPhone ? (
                    <>
                      <a
                        href={`tel:${effectiveAdminPhone.replace(/[^\d+]/g, "")}`}
                        className={styles.phonePillLink}
                      >
                        <Phone size={14} />
                        {effectiveAdminPhone}
                      </a>
                      <ContactActionLinks
                        value={effectiveAdminPhone}
                        label="Admin Contact"
                      />
                    </>
                  ) : (
                    <span style={{ color: "var(--muted-foreground)" }}>
                      Please contact the administrator (no admin contact phone number has been configured yet).
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Recoverable General Error Alert */}
          {submitError && (
            <div className={styles.alertError} role="alert">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{submitError}</span>
            </div>
          )}

          <div className={styles.formGrid}>
            {/* First Name */}
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor="add-profile-first-name">
                First name <span className={styles.requiredMark}>*</span>
              </label>
              <input
                id="add-profile-first-name"
                name="firstName"
                type="text"
                autoComplete="given-name"
                required
                disabled={isSubmitting}
                placeholder="e.g. Riya"
                className={`${styles.input} ${
                  fieldErrors.firstName ? styles.inputErrorBorder : ""
                }`}
                aria-invalid={Boolean(fieldErrors.firstName)}
                aria-describedby={
                  fieldErrors.firstName ? "add-profile-first-name-error" : undefined
                }
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value);
                  if (fieldErrors.firstName) {
                    setFieldErrors((prev) => ({ ...prev, firstName: undefined }));
                  }
                  if (duplicateConflict) setDuplicateConflict(null);
                }}
              />
              {fieldErrors.firstName && (
                <span
                  id="add-profile-first-name-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {fieldErrors.firstName}
                </span>
              )}
            </div>

            {/* Surname */}
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor="add-profile-surname">
                Surname <span className={styles.requiredMark}>*</span>
              </label>
              <input
                id="add-profile-surname"
                name="surname"
                type="text"
                autoComplete="family-name"
                required
                disabled={isSubmitting}
                placeholder="e.g. Patel"
                className={`${styles.input} ${
                  fieldErrors.surname ? styles.inputErrorBorder : ""
                }`}
                aria-invalid={Boolean(fieldErrors.surname)}
                aria-describedby={
                  fieldErrors.surname ? "add-profile-surname-error" : undefined
                }
                value={surname}
                onChange={(e) => {
                  setSurname(e.target.value);
                  if (fieldErrors.surname) {
                    setFieldErrors((prev) => ({ ...prev, surname: undefined }));
                  }
                  if (duplicateConflict) setDuplicateConflict(null);
                }}
              />
              {fieldErrors.surname && (
                <span
                  id="add-profile-surname-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {fieldErrors.surname}
                </span>
              )}
            </div>

            {/* Date of Birth */}
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor="add-profile-dob">
                Date of birth <span className={styles.requiredMark}>*</span>
              </label>
              <input
                id="add-profile-dob"
                name="dateOfBirth"
                type="date"
                required
                disabled={isSubmitting}
                min={bounds.minDate}
                max={bounds.maxDate}
                className={`${styles.input} ${
                  fieldErrors.dateOfBirth ? styles.inputErrorBorder : ""
                }`}
                aria-invalid={Boolean(fieldErrors.dateOfBirth)}
                aria-describedby={
                  fieldErrors.dateOfBirth
                    ? "add-profile-dob-error"
                    : "add-profile-dob-hint"
                }
                value={dateOfBirth}
                onChange={(e) => {
                  setDateOfBirth(e.target.value);
                  if (fieldErrors.dateOfBirth || fieldErrors.timeOfBirth) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      dateOfBirth: undefined,
                      timeOfBirth: undefined,
                    }));
                  }
                }}
              />
              <span id="add-profile-dob-hint" className={styles.fieldHint}>
                Allowed range: August 15, 1947 through January 1, {bounds.maxYear}.
              </span>
              {fieldErrors.dateOfBirth && (
                <span
                  id="add-profile-dob-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {fieldErrors.dateOfBirth}
                </span>
              )}
            </div>

            {/* Time of Birth */}
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel} htmlFor="add-profile-tob">
                Time of birth <span className={styles.requiredMark}>*</span>
              </label>
              <input
                id="add-profile-tob"
                name="timeOfBirth"
                type="time"
                required
                disabled={isSubmitting}
                min={
                  dateOfBirth === bounds.minDate
                    ? bounds.minTimeOnMinDate
                    : undefined
                }
                className={`${styles.input} ${
                  fieldErrors.timeOfBirth ? styles.inputErrorBorder : ""
                }`}
                aria-invalid={Boolean(fieldErrors.timeOfBirth)}
                aria-describedby={
                  fieldErrors.timeOfBirth
                    ? "add-profile-tob-error"
                    : "add-profile-tob-hint"
                }
                value={timeOfBirth}
                onChange={(e) => {
                  setTimeOfBirth(e.target.value);
                  if (fieldErrors.timeOfBirth) {
                    setFieldErrors((prev) => ({ ...prev, timeOfBirth: undefined }));
                  }
                }}
              />
              <span id="add-profile-tob-hint" className={styles.fieldHint}>
                {dateOfBirth === bounds.minDate
                  ? "On August 15, 1947, time must be 10:43 PM or later."
                  : "Default is 7:47 AM. Stored without UTC timezone shifting."}
              </span>
              {fieldErrors.timeOfBirth && (
                <span
                  id="add-profile-tob-error"
                  className={styles.fieldError}
                  role="alert"
                >
                  {fieldErrors.timeOfBirth}
                </span>
              )}
            </div>

            {/* Seeker Email (Admin Only) */}
            {isAdmin && (
              <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                <label className={styles.fieldLabel} htmlFor="add-profile-seeker-email">
                  Seeker’s email address <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  id="add-profile-seeker-email"
                  name="seekerEmail"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={isSubmitting}
                  placeholder="seeker@example.com"
                  className={`${styles.input} ${
                    fieldErrors.seekerEmail ? styles.inputErrorBorder : ""
                  }`}
                  aria-invalid={Boolean(fieldErrors.seekerEmail)}
                  aria-describedby={
                    fieldErrors.seekerEmail
                      ? "add-profile-seeker-email-error"
                      : "add-profile-seeker-email-hint"
                  }
                  value={seekerEmail}
                  onChange={(e) => {
                    setSeekerEmail(e.target.value);
                    if (fieldErrors.seekerEmail) {
                      setFieldErrors((prev) => ({ ...prev, seekerEmail: undefined }));
                    }
                  }}
                />
                <span id="add-profile-seeker-email-hint" className={styles.fieldHint}>
                  Identifies the intended seeker profile owner separately from your admin creator account ({currentUser.yvUserId}).
                </span>
                {fieldErrors.seekerEmail && (
                  <span
                    id="add-profile-seeker-email-error"
                    className={styles.fieldError}
                    role="alert"
                  >
                    {fieldErrors.seekerEmail}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className={styles.footerRow}>
            <button
              type="submit"
              className={styles.submitBtn}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={17} className={styles.spinner} />
                  Creating Profile...
                </>
              ) : (
                <>
                  Create &amp; Continue to Edit Bio-Data
                  <ArrowRight size={17} />
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
