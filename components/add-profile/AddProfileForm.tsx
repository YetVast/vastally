"use client";

import React, { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Phone,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  AddProfileValidationErrors,
  DEFAULT_SEEKER_DOB,
  DEFAULT_SEEKER_TOB,
  getBirthDateBounds,
  parse24HourTo12HourParts,
  to24HourFrom12HourParts,
  validateAddProfileInput,
} from "@/lib/seeker/profile";
import { isUnitAdminRole } from "@/lib/auth/role-utils";
import { generateUUID } from "@/lib/utils/uuid";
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
  initialProfileType?: SeekerProfileType | null;
  initialTypePickerOpen?: boolean;
  unitSlug?: string;
  apiBasePath?: string;
  unitBasePath?: string;
  isPrivateMode?: boolean;
}

const HOURS_12 = Array.from({ length: 12 }, (_, idx) =>
  String(idx + 1).padStart(2, "0")
);
const MINUTES_60 = Array.from({ length: 60 }, (_, idx) =>
  String(idx).padStart(2, "0")
);

export function AddProfileForm({
  currentUser,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  initialAdminContactPhone = null,
  referenceYear,
  initialProfileType = null,
  initialTypePickerOpen,
  unitSlug,
  apiBasePath,
  unitBasePath,
  isPrivateMode = false,
}: AddProfileFormProps) {
  const router = useRouter();
  const isAdmin = isUnitAdminRole(currentUser.role) && !isPrivateMode;
  const pageTitle = isPrivateMode
    ? "Add Private Profile"
    : isAdmin
      ? "Add Profile as UnitAdmin"
      : "Add Profile";
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedUnitBase = unitBasePath ?? (unitSlug ? `/${unitSlug}` : "");

  const bounds = useMemo(() => {
    const refDate =
      typeof referenceYear === "number"
        ? new Date(referenceYear, 0, 1)
        : new Date();
    return getBirthDateBounds(refDate);
  }, [referenceYear]);

  // Profile type choice (never pre-selected); collapses into compact row after selection
  const [profileType, setProfileType] = useState<SeekerProfileType | null>(
    initialProfileType
  );
  const [isTypePickerOpen, setIsTypePickerOpen] = useState(
    initialTypePickerOpen ?? !initialProfileType
  );

  const [brideImgFailed, setBrideImgFailed] = useState(false);
  const [groomImgFailed, setGroomImgFailed] = useState(false);

  // Required initial details (defaults: January 1, 1991 at 7:47 AM)
  const initialTimeParts = useMemo(
    () => parse24HourTo12HourParts(DEFAULT_SEEKER_TOB),
    []
  );
  const [firstName, setFirstName] = useState("");
  const [surname, setSurname] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState(DEFAULT_SEEKER_DOB);
  const [birthHour12, setBirthHour12] = useState(initialTimeParts.hour12);
  const [birthMinute, setBirthMinute] = useState(initialTimeParts.minute);
  const [birthMeridiem, setBirthMeridiem] = useState<"AM" | "PM">(
    initialTimeParts.meridiem
  );
  const [ownerEmailInput, setOwnerEmailInput] = useState("");

  const timeOfBirth = useMemo(
    () => to24HourFrom12HourParts(birthHour12, birthMinute, birthMeridiem),
    [birthHour12, birthMinute, birthMeridiem]
  );

  const [fieldErrors, setFieldErrors] = useState<AddProfileValidationErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [duplicateConflict, setDuplicateConflict] =
    useState<SeekerDuplicateConflict | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const resetIdempotencyKey = () => {
    idempotencyKeyRef.current = null;
  };

  const personLabel =
    profileType === "BRIDE"
      ? "Bride"
      : profileType === "GROOM"
        ? "Groom"
        : "Bride or Groom";

  const profileCards = [
    {
      type: "BRIDE" as const,
      label: "Bride",
      title: "Add Bride’s profile",
      subtitle: "Create a Bride profile and continue to edit bio-data.",
      emoji: "👩",
      emojiLabel: "Woman emoji for Bride’s profile",
      imageUrl: initialBrideImageUrl,
      imgFailed: brideImgFailed,
      onImgError: () => setBrideImgFailed(true),
    },
    {
      type: "GROOM" as const,
      label: "Groom",
      title: "Add Groom’s profile",
      subtitle: "Create a Groom profile and continue to edit bio-data.",
      emoji: "👨",
      emojiLabel: "Man emoji for Groom’s profile",
      imageUrl: initialGroomImageUrl,
      imgFailed: groomImgFailed,
      onImgError: () => setGroomImgFailed(true),
    },
  ];

  const selectedCard =
    profileCards.find((card) => card.type === profileType) ?? null;

  const clearDateTimeErrors = () => {
    if (fieldErrors.dateOfBirth || fieldErrors.timeOfBirth) {
      setFieldErrors((prev) => ({
        ...prev,
        dateOfBirth: undefined,
        timeOfBirth: undefined,
      }));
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
        seekerEmail: isAdmin ? ownerEmailInput : undefined,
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
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = generateUUID();
      }
      const payload: Record<string, string> = {
        profileType: validation.data.profileType,
        firstName: validation.data.firstName,
        surname: validation.data.surname,
        dateOfBirth: validation.data.dateOfBirth,
        timeOfBirth: validation.data.timeOfBirth,
        idempotencyKey: idempotencyKeyRef.current,
        ...(isPrivateMode ? { visibility: "PRIVATE" } : {}),
      };
      if (isAdmin && validation.data.seekerEmail) {
        payload.seekerEmail = validation.data.seekerEmail;
      }

      const res = await fetch(`${resolvedApiBase}/seekers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => null);

      if (res.status === 409 && data?.code === "DUPLICATE_SEEKER_NAME") {
        setDuplicateConflict({
          code: "DUPLICATE_SEEKER_NAME",
          error: `A ${personLabel.toLowerCase()} profile with this name already exists.`,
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
        setSubmitError(
          data?.error ||
            `Unable to create ${personLabel.toLowerCase()} profile. Please try again.`
        );
        return;
      }

      const seekerUniqueId = data?.seeker?.seekerUniqueId;
      if (!seekerUniqueId) {
        setSubmitError("Server response did not include a profile ID.");
        return;
      }

      resetIdempotencyKey();
      const targetUrl = isPrivateMode
        ? `${resolvedUnitBase}/editBioData/${encodeURIComponent(seekerUniqueId)}?from=saved`
        : `${resolvedUnitBase}/editBioData/${encodeURIComponent(seekerUniqueId)}`;
      router.push(targetUrl);
    } catch {
      setSubmitError("Network error while saving profile. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const effectiveAdminPhone =
    duplicateConflict?.adminContactPhone ?? initialAdminContactPhone ?? null;
  const hasDateTimeError = Boolean(
    fieldErrors.dateOfBirth || fieldErrors.timeOfBirth
  );

  return (
    <div className={styles.pageContainer}>
      {/* Page Title Card (No Close button; navbar handles navigation) */}
      <div className={styles.headerCard}>
        <span className={styles.rolePill}>
          {isAdmin ? <ShieldCheck size={14} /> : <User size={14} />}
          {isPrivateMode
            ? "Private Profile — Visible Only to You"
            : isAdmin
              ? "UnitAdmin Session"
              : "Personal Account"}
        </span>
        <h1 className={styles.pageTitle}>{pageTitle}</h1>
        <p className={styles.pageSubtitle}>
          {isPrivateMode
            ? "This manually entered profile is strictly private to your account inside Saved Profiles. Neither other Seekers nor UnitAdmins can see it."
            : isAdmin
              ? "Choose whether you are adding a Bride or Groom profile, enter their initial details and email address, then continue to bio-data editing."
              : "Choose whether you are adding a Bride or Groom profile, enter the initial details below, and continue to bio-data editing."}
        </p>
      </div>

      {/* Step 1: Choose Profile Type (cards collapse into compact row after selection) */}
      <section className={styles.sectionCard} aria-labelledby="profile-type-heading">
        <div className={styles.sectionHeadingRow}>
          <div>
            <h2 id="profile-type-heading" className={styles.sectionHeading}>
              Choose Profile Type <span className={styles.requiredMark}>*</span>
            </h2>
            {(!profileType || isTypePickerOpen) && (
              <p className={styles.sectionHint}>
                Select whether this profile is for a Bride or a Groom before entering details.
              </p>
            )}
          </div>
        </div>

        {selectedCard && !isTypePickerOpen ? (
          <div className={styles.compactSelectionRow} data-testid="selected-profile-type-bar">
            <div className={styles.compactSelectionInfo}>
              <div className={styles.compactThumb}>
                {selectedCard.imageUrl && !selectedCard.imgFailed ? (
                  <img
                    src={selectedCard.imageUrl}
                    alt={selectedCard.title}
                    className={styles.customImage}
                    onError={selectedCard.onImgError}
                  />
                ) : (
                  <span
                    className={styles.compactEmoji}
                    role="img"
                    aria-label={selectedCard.emojiLabel}
                  >
                    {selectedCard.emoji}
                  </span>
                )}
              </div>
              <div className={styles.compactText}>
                <span className={styles.compactSubLabel}>Selected Profile Type</span>
                <span className={styles.compactLabel}>{selectedCard.title}</span>
              </div>
            </div>

            <button
              type="button"
              className={styles.switchTypeBtn}
              disabled={isSubmitting}
              onClick={() => setIsTypePickerOpen(true)}
            >
              Change
              <ChevronDown size={15} />
            </button>
          </div>
        ) : (
          <div className={styles.typeGrid} role="group" aria-label="Profile type selection">
            {profileCards.map((card) => {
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
                      setIsTypePickerOpen(false);
                      resetIdempotencyKey();
                      setFieldErrors((prev) => ({
                        ...prev,
                        profileType: undefined,
                      }));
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
                </div>
              );
            })}
          </div>
        )}

        {fieldErrors.profileType && (
          <div className={styles.fieldError} role="alert">
            {fieldErrors.profileType}
          </div>
        )}
      </section>

      {/* Step 2: Required Initial Details (shown after Bride or Groom is selected) */}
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
                  ? "Bride’s Initial Details"
                  : "Groom’s Initial Details"}
              </h2>
              <p className={styles.sectionHint}>
                All fields below are required to generate a unique profile ID and prevent duplicates.
              </p>
            </div>
          </div>

          {/* Ownership Context (non-admin) */}
          {!isAdmin && (
            <div className={styles.ownershipSummaryBox}>
              <strong>Profile Owner (Signed-in Account):</strong>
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
                <span>{personLabel} profile already exists</span>
              </div>
              <p style={{ margin: 0, fontSize: "0.9rem" }}>
                A {personLabel.toLowerCase()} profile with this name already exists. A duplicate record was not created.
              </p>

              {isAdmin && duplicateConflict.existingSeekerId ? (
                <Link
                  href={`${resolvedUnitBase}/editBioData/${encodeURIComponent(duplicateConflict.existingSeekerId)}`}
                  className={styles.duplicateActionLink}
                >
                  Edit Existing {personLabel} Profile ({duplicateConflict.existingSeekerId})
                  <ArrowRight size={15} />
                </Link>
              ) : (
                <div className={styles.duplicateContactRow}>
                  <strong>Contact UnitAdmin:</strong>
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
                        label="UnitAdmin Contact"
                      />
                    </>
                  ) : (
                    <span style={{ color: "var(--muted-foreground)" }}>
                      Please contact the UnitAdmin (no UnitAdmin contact phone number has been configured yet).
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
                placeholder={profileType === "BRIDE" ? "e.g. Riya" : "e.g. Aarav"}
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
                  resetIdempotencyKey();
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
                placeholder={profileType === "BRIDE" ? "e.g. Patel" : "e.g. Mehta"}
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
                  resetIdempotencyKey();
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

            {/* Combined Date & time of birth component with explicit AM/PM */}
            <div className={styles.fullWidth}>
              <fieldset
                className={`${styles.dateTimeFieldset} ${
                  hasDateTimeError ? styles.dateTimeFieldsetError : ""
                }`}
                aria-describedby={
                  hasDateTimeError
                    ? "add-profile-datetime-error"
                    : "add-profile-datetime-hint"
                }
              >
                <legend className={styles.dateTimeLegend}>
                  Date &amp; time of birth <span className={styles.requiredMark}>*</span>
                </legend>

                <div className={styles.dateTimeControlsRow}>
                  <div className={styles.subControlGroup}>
                    <label
                      className={styles.subControlLabel}
                      htmlFor="add-profile-dob"
                    >
                      Date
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
                      value={dateOfBirth}
                      onChange={(e) => {
                        setDateOfBirth(e.target.value);
                        resetIdempotencyKey();
                        clearDateTimeErrors();
                      }}
                    />
                  </div>

                  <div className={styles.subControlGroup}>
                    <label
                      className={styles.subControlLabel}
                      htmlFor="add-profile-tob-hour"
                    >
                      Time (AM / PM)
                    </label>
                    <div className={styles.timePickerRow}>
                      <select
                        id="add-profile-tob-hour"
                        name="birthHour"
                        aria-label="Birth hour"
                        disabled={isSubmitting}
                        className={`${styles.timeSelect} ${
                          fieldErrors.timeOfBirth ? styles.inputErrorBorder : ""
                        }`}
                        value={birthHour12}
                        onChange={(e) => {
                          setBirthHour12(e.target.value);
                          resetIdempotencyKey();
                          clearDateTimeErrors();
                        }}
                      >
                        {HOURS_12.map((h) => (
                          <option key={h} value={h}>
                            {parseInt(h, 10)}
                          </option>
                        ))}
                      </select>

                      <span className={styles.timeColon} aria-hidden="true">
                        :
                      </span>

                      <select
                        id="add-profile-tob-minute"
                        name="birthMinute"
                        aria-label="Birth minute"
                        disabled={isSubmitting}
                        className={`${styles.timeSelect} ${
                          fieldErrors.timeOfBirth ? styles.inputErrorBorder : ""
                        }`}
                        value={birthMinute}
                        onChange={(e) => {
                          setBirthMinute(e.target.value);
                          resetIdempotencyKey();
                          clearDateTimeErrors();
                        }}
                      >
                        {MINUTES_60.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>

                      <div
                        className={styles.meridiemGroup}
                        role="group"
                        aria-label="Select AM or PM"
                      >
                        {(["AM", "PM"] as const).map((period) => (
                          <button
                            key={period}
                            type="button"
                            disabled={isSubmitting}
                            aria-pressed={birthMeridiem === period}
                            className={`${styles.meridiemBtn} ${
                              birthMeridiem === period
                                ? styles.meridiemBtnActive
                                : ""
                            }`}
                            onClick={() => {
                              setBirthMeridiem(period);
                              resetIdempotencyKey();
                              clearDateTimeErrors();
                            }}
                          >
                            {period}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <span id="add-profile-datetime-hint" className={styles.fieldHint}>
                  {dateOfBirth === bounds.minDate
                    ? "On August 15, 1947, time of birth must be 10:43 PM or later."
                    : `Allowed dates: August 15, 1947 through January 1, ${bounds.maxYear}. Default: January 1, 1991 at 7:47 AM.`}
                </span>

                {hasDateTimeError && (
                  <div
                    id="add-profile-datetime-error"
                    className={styles.fieldError}
                    role="alert"
                  >
                    {[fieldErrors.dateOfBirth, fieldErrors.timeOfBirth]
                      .filter(Boolean)
                      .join(" ")}
                  </div>
                )}
              </fieldset>
            </div>

            {/* Email Address (Admin Only) */}
            {isAdmin && (
              <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                <label className={styles.fieldLabel} htmlFor="add-profile-email">
                  Email address <span className={styles.requiredMark}>*</span>
                </label>
                <input
                  id="add-profile-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  disabled={isSubmitting}
                  placeholder="name@example.com"
                  className={`${styles.input} ${
                    fieldErrors.seekerEmail ? styles.inputErrorBorder : ""
                  }`}
                  aria-invalid={Boolean(fieldErrors.seekerEmail)}
                  aria-describedby={
                    fieldErrors.seekerEmail
                      ? "add-profile-email-error"
                      : "add-profile-email-hint"
                  }
                  value={ownerEmailInput}
                  onChange={(e) => {
                    setOwnerEmailInput(e.target.value);
                    resetIdempotencyKey();
                    if (fieldErrors.seekerEmail) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        seekerEmail: undefined,
                      }));
                    }
                  }}
                />
                <span id="add-profile-email-hint" className={styles.fieldHint}>
                  Identifies the {personLabel.toLowerCase()}’s account owner separately from your admin creator account ({currentUser.yvUserId}).
                </span>
                {fieldErrors.seekerEmail && (
                  <span
                    id="add-profile-email-error"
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
