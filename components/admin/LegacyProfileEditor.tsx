"use client";

import { useState } from "react";
import { Edit3, Plus, Trash2 } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { formatDateTime } from "@/lib/ui/format-date";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { ProfileRecord } from "@/types/profile";
import styles from "./LegacyProfileEditor.module.css";

const STANDARD_LABELS = [
  "Date of Birth",
  "Birth Time",
  "Birthplace",
  "Age",
  "Gender",
  "Height",
  "Complexion",
  "Marital Status",
  "Religion",
  "Community",
  "Nationality",
  "Occupation",
  "Company",
  "Work Location",
  "Salary",
  "Education",
  "Qualification",
  "Specialization",
  "College",
  "Graduation Year",
  "Phone",
  "Email",
  "Address",
  "Location",
  "Native Place",
  "Languages",
  "Interests",
  "Family Background",
  "Personal Description",
];
const CUSTOM_LABEL = "Other — Add custom label";
const NEW_ROW = "new";

interface DetailRow {
  id: string;
  label: string;
  value: string;
  /** The label is typed instead of picked from the list. */
  isCustom: boolean;
}

const toRows = (profile: ProfileRecord): DetailRow[] =>
  profile.details.map((detail) => ({
    ...detail,
    isCustom: !STANDARD_LABELS.includes(detail.label),
  }));

/** Returns what is saved, without empty rows, or throws with what is missing. */
function toDetails(rows: DetailRow[]) {
  return rows
    .map(({ id, label, value }) => ({
      id: id.startsWith(`${NEW_ROW}-`) ? undefined : id,
      label: label.trim(),
      value: value.trim(),
    }))
    .filter(({ label, value }) => label || value)
    .map((detail) => {
      if (!detail.label) {
        throw new Error("Please select or specify a label for all entered details.");
      }
      if (!detail.value) throw new Error(`Please enter a value for "${detail.label}".`);
      return detail;
    });
}

const STATUS_BADGES: Record<string, string> = {
  VERIFIED: styles.badgeVerified,
  IGNORED: styles.badgeIgnored,
};

interface LegacyProfileEditorProps {
  profile: ProfileRecord;
  unitSlug: string;
  onClose: () => void;
  /** Called after the profile was saved or deleted. */
  onChanged: () => void;
}

/** Views, edits and deletes one record of the older `profiles` collection. */
export function LegacyProfileEditor({
  profile,
  unitSlug,
  onClose,
  onChanged,
}: LegacyProfileEditorProps) {
  const url = `${unitPaths(unitSlug).api}/profiles/${encodeURIComponent(profile.profileId)}`;
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(profile.name);
  const [rows, setRows] = useState(() => toRows(profile));
  const [isAskingToDelete, setIsAskingToDelete] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");

  const changeRow = (id: string, change: Partial<DetailRow>) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)));

  const cancelEditing = () => {
    setName(profile.name);
    setRows(toRows(profile));
    setError("");
    setIsEditing(false);
  };

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true);
    setError("");
    try {
      await action();
      onChanged();
    } catch (problem) {
      setError(errorMessage(problem, "Something went wrong. Please try again."));
    } finally {
      setIsBusy(false);
    }
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!name.trim()) throw new Error("Name is mandatory.");
      await apiJson(url, {
        method: "PUT",
        body: { name: name.trim(), details: toDetails(rows) },
        errorMessage: "Failed to save profile",
      });
    });
  };

  const isAdminMade = profile.creationSource === "ADMIN" || profile.creationSource === "UNIT_ADMIN";
  return (
    <>
      <Modal
        title={isEditing ? "Edit Profile" : "Profile Overview"}
        subtitle={
          <div className={styles.badges}>
            <span
              className={`${styles.badge} ${STATUS_BADGES[profile.status] ?? styles.badgePending}`}
            >
              {profile.status}
            </span>
            {profile.tags.includes("Verified by Admin") && (
              <span className={styles.tagVerified}>Verified by UnitAdmin</span>
            )}
            {profile.tags.includes("Added by Admin") && (
              <span className={styles.tagAdmin}>Added by UnitAdmin</span>
            )}
          </div>
        }
        closeLabel="Close edit profile modal"
        onClose={onClose}
        isLocked={isBusy}
        isCompact
        maxWidth={640}
        testId="legacy-profile-editor"
      >
        <dl className={styles.metaInfo}>
          {[
            ["Profile ID", profile.profileId],
            ["Source", isAdminMade ? "Added by UnitAdmin" : "Seeker"],
            ["Created", formatDateTime(profile.createdAt)],
            ["Last Updated", formatDateTime(profile.updatedAt)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}:</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <ErrorBanner message={isAskingToDelete ? "" : error} />

        <form className={styles.form} onSubmit={save}>
          <label className={styles.fieldLabel} htmlFor="profile-name">
            Candidate Name *
          </label>
          <input
            id="profile-name"
            type="text"
            className={styles.input}
            value={name}
            disabled={!isEditing}
            onChange={(event) => setName(event.target.value)}
          />

          <span className={styles.fieldLabel}>Bio-Data Details</span>
          {rows.length === 0 && !isEditing && (
            <p className={styles.emptyText}>No additional bio-data details added yet.</p>
          )}
          {rows.map(({ id, label, value, isCustom }) => (
            <div key={id} className={styles.detailRow}>
              {isCustom ? (
                <input
                  type="text"
                  className={styles.input}
                  aria-label="Label"
                  placeholder="Custom label (e.g. Diet, Hobbies)"
                  value={label}
                  disabled={!isEditing}
                  onChange={(event) => changeRow(id, { label: event.target.value })}
                />
              ) : (
                <select
                  className={styles.input}
                  aria-label="Label"
                  value={label}
                  disabled={!isEditing}
                  onChange={({ target }) =>
                    changeRow(
                      id,
                      target.value === CUSTOM_LABEL
                        ? { label: "", isCustom: true }
                        : { label: target.value }
                    )
                  }
                >
                  <option value="" disabled>
                    Select a detail label...
                  </option>
                  {[...STANDARD_LABELS, CUSTOM_LABEL].map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              )}
              <input
                type="text"
                className={styles.input}
                aria-label={label || "Value"}
                placeholder={label ? `Enter ${label}` : "Enter value"}
                value={value}
                disabled={!isEditing}
                onChange={(event) => changeRow(id, { value: event.target.value })}
              />
              {isEditing && (
                <button
                  type="button"
                  className={styles.removeButton}
                  aria-label={`Remove ${label || "this detail"}`}
                  onClick={() => setRows(rows.filter((row) => row.id !== id))}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
          {isEditing && (
            <button
              type="button"
              className={styles.addDetailButton}
              onClick={() =>
                setRows([
                  ...rows,
                  { id: generatePrefixedId(NEW_ROW), label: "", value: "", isCustom: false },
                ])
              }
            >
              <Plus size={16} aria-hidden="true" /> Add another detail
            </button>
          )}

          <div className={styles.formFooter}>
            {/* The keys keep React from reusing "Edit Profile" as the submit button mid-click. */}
            {isEditing ? (
              <>
                <button key="save" type="submit" className={styles.primaryButton} disabled={isBusy}>
                  {isBusy ? "Saving..." : "Save Profile"}
                </button>
                <button
                  key="cancel"
                  type="button"
                  className={styles.secondaryButton}
                  disabled={isBusy}
                  onClick={cancelEditing}
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  key="edit"
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => setIsEditing(true)}
                >
                  <Edit3 size={16} aria-hidden="true" /> Edit Profile
                </button>
                <button
                  key="delete"
                  type="button"
                  className={styles.deleteOption}
                  onClick={() => setIsAskingToDelete(true)}
                >
                  <Trash2 size={16} aria-hidden="true" /> Delete Profile
                </button>
              </>
            )}
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={isAskingToDelete}
        title="Confirm Profile Deletion"
        message={`Are you sure you want to delete profile ${profile.profileId} (${profile.name})? This will archive the profile and mark it as deleted.`}
        confirmLabel="Confirm Delete"
        variant="danger"
        busy={isBusy}
        errorMessage={error}
        onConfirm={() =>
          void run(() =>
            apiJson(url, { method: "DELETE", errorMessage: "Failed to delete profile" })
          )
        }
        onCancel={() => {
          setError("");
          setIsAskingToDelete(false);
        }}
      />
    </>
  );
}
