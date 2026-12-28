"use client";

import { useRef, useState, type FormEvent, type HTMLInputTypeAttribute, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ShieldCheck,
  User,
} from "lucide-react";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileTypeSelector } from "@/components/seeker/ProfileTypeSelector";
import { Spinner } from "@/components/ui/Spinner";
import { isUnitAdminRole } from "@/lib/auth/role-utils";
import { ApiError, apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { PROFILE_TYPE_SELECTION_LABELS } from "@/lib/seeker/default-profile-images";
import {
  getBirthDateBounds,
  to24HourFrom12HourParts,
  validateAddProfileInput,
  type AddProfileValidationErrors,
} from "@/lib/seeker/profile";
import { generateUUID } from "@/lib/utils/uuid";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { SeekerProfileType } from "@/types/seeker";
import type { VastSessionUser } from "@/types/user";
import styles from "./AddProfileForm.module.css";

interface AddProfileFormProps {
  currentUser: VastSessionUser;
  initialBrideImageUrl?: string | null;
  initialGroomImageUrl?: string | null;
  initialAdminContactPhone?: string | null;
  initialProfileType?: SeekerProfileType | null;
  initialTypePickerOpen?: boolean;
  unitSlug: string;
  isPrivateMode?: boolean;
}

const twoDigits = (value: number) => String(value).padStart(2, "0");
const HOURS = Array.from({ length: 12 }, (_, index) => twoDigits(index + 1));
const MINUTES = Array.from({ length: 60 }, (_, index) => twoDigits(index));

const INTRODUCTION = {
  private: {
    title: "Add Private Profile",
    badge: "Private Profile — Visible Only to You",
    text: "This manually entered profile is strictly private to your account inside Saved Profiles. Neither other Seekers nor UnitAdmins can see it.",
  },
  admin: {
    title: "Add Profile as UnitAdmin",
    badge: "UnitAdmin Session",
    text: "Choose whether you are adding a Bride or Groom profile, enter their initial details and email address, then continue to bio-data editing.",
  },
  member: {
    title: "Add Profile",
    badge: "Personal Account",
    text: "Choose whether you are adding a Bride or Groom profile, enter the initial details below, and continue to bio-data editing.",
  },
};

/** Nothing is filled in beforehand: a default date would end up saved as somebody's birthday. */
const EMPTY = {
  firstName: "",
  surname: "",
  dateOfBirth: "",
  hour: "",
  minute: "",
  meridiem: "AM" as "AM" | "PM",
  seekerEmail: "",
};

const Required = () => <span className={styles.requiredMark}>*</span>;

function TextField(props: {
  id: string;
  name: string;
  label: string;
  type?: HTMLInputTypeAttribute;
  autoComplete: string;
  placeholder: string;
  hint?: ReactNode;
  error?: string;
  disabled: boolean;
  value: string;
  onChange: (value: string) => void;
}) {
  const { id, name, label, type = "text", hint, error, value, onChange, ...input } = props;
  return (
    <div className={`${styles.fieldGroup} ${hint ? styles.fullWidth : ""}`}>
      <label className={styles.fieldLabel} htmlFor={id}>
        {label} <Required />
      </label>
      <input
        {...input}
        id={id}
        name={name}
        type={type}
        required
        className={`${styles.input} ${error ? styles.inputErrorBorder : ""}`}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hint && (
        <span id={`${id}-hint`} className={styles.fieldHint}>
          {hint}
        </span>
      )}
      {error && (
        <span id={`${id}-error`} className={styles.fieldError} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

/** Creates a profile from a name and a date of birth. The rest follows in the biodata editor. */
export function AddProfileForm({
  currentUser,
  initialBrideImageUrl = null,
  initialGroomImageUrl = null,
  initialAdminContactPhone = null,
  initialProfileType = null,
  initialTypePickerOpen,
  unitSlug,
  isPrivateMode = false,
}: AddProfileFormProps) {
  const router = useRouter();
  const paths = unitPaths(unitSlug);
  const isAdmin = isUnitAdminRole(currentUser.role) && !isPrivateMode;
  const introduction = INTRODUCTION[isPrivateMode ? "private" : isAdmin ? "admin" : "member"];

  const [profileType, setProfileType] = useState(initialProfileType);
  const [isTypePickerOpen, setIsTypePickerOpen] = useState(
    initialTypePickerOpen ?? !initialProfileType
  );
  const [fields, setFields] = useState(EMPTY);
  const [errors, setErrors] = useState<AddProfileValidationErrors>({});
  const [submitError, setSubmitError] = useState("");
  const [duplicate, setDuplicate] = useState<{ profileId?: string; adminPhone: string | null }>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  /** Sent again with an unchanged form, so that a retry does not make a second profile. */
  const idempotencyKey = useRef("");

  const person = profileType === "BRIDE" ? "Bride" : "Groom";
  const bounds = getBirthDateBounds(new Date(), profileType);
  const birthError = [errors.dateOfBirth, errors.timeOfBirth].filter(Boolean).join(" ");

  const change = (changed: Partial<typeof EMPTY>) => {
    setFields((current) => ({ ...current, ...changed }));
    const isBirth = !("firstName" in changed || "surname" in changed || "seekerEmail" in changed);
    setErrors((current) => ({
      ...current,
      ...Object.fromEntries(Object.keys(changed).map((key) => [key, undefined])),
      ...(isBirth ? { dateOfBirth: undefined, timeOfBirth: undefined } : {}),
    }));
    setDuplicate(undefined);
    idempotencyKey.current = "";
  };

  const chooseType = (type: SeekerProfileType) => {
    setProfileType(type);
    setIsTypePickerOpen(false);
    setErrors((current) => ({ ...current, profileType: undefined }));
    idempotencyKey.current = "";
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    setSubmitError("");
    setDuplicate(undefined);

    const { firstName, surname, dateOfBirth, hour, minute, meridiem, seekerEmail } = fields;
    const { data, errors: found } = validateAddProfileInput(
      {
        profileType: profileType ?? undefined,
        firstName,
        surname,
        dateOfBirth,
        timeOfBirth: to24HourFrom12HourParts(hour, minute, meridiem),
        seekerEmail: isAdmin ? seekerEmail : undefined,
      },
      { requireSeekerEmail: isAdmin }
    );
    setErrors(found);
    if (!data) return;

    setIsSubmitting(true);
    idempotencyKey.current ||= generateUUID();
    const fallback = `Unable to create ${person.toLowerCase()} profile. Please try again.`;
    try {
      const { seeker } = await apiJson<{ seeker: { seekerUniqueId: string } }>(
        `${paths.api}/seekers`,
        {
          body: {
            ...data,
            idempotencyKey: idempotencyKey.current,
            visibility: isPrivateMode ? "PRIVATE" : undefined,
          },
          errorMessage: fallback,
        }
      );
      idempotencyKey.current = "";
      router.push(
        `${paths.editBioData(seeker.seekerUniqueId)}${isPrivateMode ? "?from=saved" : ""}`
      );
    } catch (error) {
      const answer = error instanceof ApiError ? error : null;
      if (answer?.code === "DUPLICATE_SEEKER_NAME") {
        const { existingSeekerId, adminContactPhone } = answer.data as Record<string, string>;
        setDuplicate({
          profileId: existingSeekerId,
          adminPhone: adminContactPhone ?? initialAdminContactPhone,
        });
        return;
      }
      setErrors((answer?.data.fieldErrors as AddProfileValidationErrors | undefined) ?? {});
      setSubmitError(
        answer
          ? errorMessage(answer, fallback)
          : "Network error while saving profile. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const timePart = (key: "hour" | "minute", label: string, options: string[]) => (
    <select
      id={`add-profile-tob-${key}`}
      aria-label={`Birth ${key}`}
      disabled={isSubmitting}
      className={`${styles.timeSelect} ${errors.timeOfBirth ? styles.inputErrorBorder : ""}`}
      value={fields[key]}
      onChange={(event) => change({ [key]: event.target.value })}
    >
      <option value="">{label}</option>
      {options.map((option) => (
        <option key={option} value={option}>
          {key === "hour" ? Number(option) : option}
        </option>
      ))}
    </select>
  );

  return (
    <div className={styles.pageContainer}>
      <div className={styles.headerCard}>
        <span className={styles.rolePill}>
          {isAdmin ? <ShieldCheck size={14} /> : <User size={14} />}
          {introduction.badge}
        </span>
        <h1 className={styles.pageTitle}>{introduction.title}</h1>
        <p className={styles.pageSubtitle}>{introduction.text}</p>
      </div>

      <section className={styles.sectionCard} aria-labelledby="profile-type-heading">
        <div>
          <h2 id="profile-type-heading" className={styles.sectionHeading}>
            Choose Profile Type <Required />
          </h2>
          {(!profileType || isTypePickerOpen) && (
            <p className={styles.sectionHint}>
              Select whether this profile is for a Bride or a Groom before entering details.
            </p>
          )}
        </div>

        {profileType && !isTypePickerOpen ? (
          <div className={styles.compactSelectionRow} data-testid="selected-profile-type-bar">
            <div className={styles.compactSelectionInfo}>
              <DefaultProfileImage
                profileType={profileType}
                src={profileType === "BRIDE" ? initialBrideImageUrl : initialGroomImageUrl}
                alt={PROFILE_TYPE_SELECTION_LABELS[profileType]}
                className={styles.compactThumb}
                imgClassName={styles.customImage}
                fallbackLabel={PROFILE_TYPE_SELECTION_LABELS[profileType]}
              />
              <div className={styles.compactText}>
                <span className={styles.compactSubLabel}>Selected Profile Type</span>
                <span className={styles.compactLabel}>
                  {PROFILE_TYPE_SELECTION_LABELS[profileType]}
                </span>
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
          <ProfileTypeSelector
            selectedType={profileType}
            disabled={isSubmitting}
            brideImageUrl={initialBrideImageUrl}
            groomImageUrl={initialGroomImageUrl}
            ariaLabel="Profile type selection"
            testIdPrefix="manual-direction"
            onSelect={chooseType}
          />
        )}
        {errors.profileType && (
          <div className={styles.fieldError} role="alert">
            {errors.profileType}
          </div>
        )}
      </section>

      {profileType && (
        <form onSubmit={submit} noValidate className={styles.sectionCard} aria-busy={isSubmitting}>
          <div>
            <h2 className={styles.sectionHeading}>{person}’s Initial Details</h2>
            <p className={styles.sectionHint}>
              Name and date of birth are required, and help us notice duplicates.
            </p>
          </div>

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

          {duplicate && (
            <div className={styles.duplicateBox} role="alert">
              <div className={styles.duplicateHeading}>
                <AlertTriangle size={18} />
                <span>{person} profile already exists</span>
              </div>
              <p>
                A {person.toLowerCase()} profile with this name and date of birth already exists. A
                duplicate record was not created.
              </p>
              {isAdmin && duplicate.profileId ? (
                <Link
                  href={paths.editBioData(duplicate.profileId)}
                  className={styles.duplicateActionLink}
                >
                  Edit Existing {person} Profile ({duplicate.profileId})
                  <ArrowRight size={15} />
                </Link>
              ) : (
                <div className={styles.duplicateContactRow}>
                  <strong>Contact UnitAdmin:</strong>
                  {duplicate.adminPhone ? (
                    <>
                      <span>{duplicate.adminPhone}</span>
                      <ContactActionLinks value={duplicate.adminPhone} label="UnitAdmin Contact" />
                    </>
                  ) : (
                    <span>
                      Please contact the UnitAdmin (no UnitAdmin contact phone number has been
                      configured yet).
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {submitError && (
            <div className={styles.alertError} role="alert">
              <AlertCircle size={18} />
              <span>{submitError}</span>
            </div>
          )}

          <div className={styles.formGrid}>
            <TextField
              id="add-profile-first-name"
              name="firstName"
              label="First name"
              autoComplete="given-name"
              placeholder={profileType === "BRIDE" ? "e.g. Riya" : "e.g. Aarav"}
              error={errors.firstName}
              disabled={isSubmitting}
              value={fields.firstName}
              onChange={(firstName) => change({ firstName })}
            />
            <TextField
              id="add-profile-surname"
              name="surname"
              label="Surname"
              autoComplete="family-name"
              placeholder={profileType === "BRIDE" ? "e.g. Patel" : "e.g. Mehta"}
              error={errors.surname}
              disabled={isSubmitting}
              value={fields.surname}
              onChange={(surname) => change({ surname })}
            />

            <fieldset
              className={`${styles.fullWidth} ${styles.dateTimeFieldset} ${
                birthError ? styles.dateTimeFieldsetError : ""
              }`}
              aria-describedby={`add-profile-datetime-${birthError ? "error" : "hint"}`}
            >
              <legend className={styles.dateTimeLegend}>
                Date <Required /> &amp; time of birth
              </legend>
              <div className={styles.dateTimeControlsRow}>
                <div className={styles.subControlGroup}>
                  <label className={styles.subControlLabel} htmlFor="add-profile-dob">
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
                      errors.dateOfBirth ? styles.inputErrorBorder : ""
                    }`}
                    aria-invalid={Boolean(errors.dateOfBirth)}
                    value={fields.dateOfBirth}
                    onChange={(event) => change({ dateOfBirth: event.target.value })}
                  />
                </div>
                <div className={styles.subControlGroup}>
                  <label className={styles.subControlLabel} htmlFor="add-profile-tob-hour">
                    Time, if known (AM / PM)
                  </label>
                  <div className={styles.timePickerRow}>
                    {timePart("hour", "Hour", HOURS)}
                    <span className={styles.timeColon} aria-hidden="true">
                      :
                    </span>
                    {timePart("minute", "Min", MINUTES)}
                    <div className={styles.meridiemGroup} role="group" aria-label="Select AM or PM">
                      {(["AM", "PM"] as const).map((meridiem) => (
                        <button
                          key={meridiem}
                          type="button"
                          disabled={isSubmitting}
                          aria-pressed={fields.meridiem === meridiem}
                          className={`${styles.meridiemBtn} ${
                            fields.meridiem === meridiem ? styles.meridiemBtnActive : ""
                          }`}
                          onClick={() => change({ meridiem })}
                        >
                          {meridiem}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <span id="add-profile-datetime-hint" className={styles.fieldHint}>
                {fields.dateOfBirth === bounds.minDate
                  ? "On August 15, 1947, time of birth must be 10:43 PM or later."
                  : `Allowed dates: August 15, 1947 through January 1, ${bounds.maxYear}. Leave the time empty if you do not know it.`}
              </span>
              {birthError && (
                <div id="add-profile-datetime-error" className={styles.fieldError} role="alert">
                  {birthError}
                </div>
              )}
            </fieldset>

            {isAdmin && (
              <TextField
                id="add-profile-email"
                name="email"
                label="Email address"
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                hint={`Identifies the ${person.toLowerCase()}’s account owner separately from your admin creator account (${currentUser.yvUserId}).`}
                error={errors.seekerEmail}
                disabled={isSubmitting}
                value={fields.seekerEmail}
                onChange={(seekerEmail) => change({ seekerEmail })}
              />
            )}
          </div>

          <div className={styles.footerRow}>
            <button type="submit" className={styles.submitBtn} disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Spinner size={17} />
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
