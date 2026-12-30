"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { Spinner } from "@/components/ui/Spinner";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { formatProfileStatusLabel } from "@/lib/seeker/status";
import { formatDateTime } from "@/lib/ui/format-date";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { ProfileRecord } from "@/types/profile";
import lists from "./AdminLists.module.css";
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

const STATUS_TONES: Record<string, BadgeTone> = { VERIFIED: "success", IGNORED: "danger" };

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
        title={isEditing ? "Edit Profile" : profile.name}
        icon={isEditing ? <Pencil size={18} /> : <UserRound size={18} />}
        closeLabel="Close edit profile modal"
        onClose={onClose}
        isLocked={isBusy}
        isCompact
        maxWidth={620}
        testId="legacy-profile-editor"
      >
        <ErrorBanner message={isAskingToDelete ? "" : error} />

        {isEditing ? (
          <form className={lists.form} onSubmit={save}>
            <label className={lists.field}>
              Candidate Name *
              <input
                type="text"
                value={name}
                disabled={isBusy}
                onChange={(event) => setName(event.target.value)}
              />
            </label>

            <fieldset className={styles.details} disabled={isBusy}>
              <legend>Biodata Details</legend>
              {rows.map(({ id, label, value, isCustom }) => (
                <div key={id} className={styles.detail}>
                  {isCustom ? (
                    <input
                      type="text"
                      aria-label="Label"
                      placeholder="Custom label (e.g. Diet, Hobbies)"
                      value={label}
                      onChange={(event) => changeRow(id, { label: event.target.value })}
                    />
                  ) : (
                    <select
                      aria-label="Label"
                      value={label}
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
                    aria-label={label || "Value"}
                    placeholder={label ? `Enter ${label}` : "Enter value"}
                    value={value}
                    onChange={(event) => changeRow(id, { value: event.target.value })}
                  />
                  <button
                    type="button"
                    className={styles.removeButton}
                    aria-label={`Remove ${label || "this detail"}`}
                    onClick={() => setRows(rows.filter((row) => row.id !== id))}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className={styles.addButton}
                onClick={() =>
                  setRows([
                    ...rows,
                    { id: generatePrefixedId(NEW_ROW), label: "", value: "", isCustom: false },
                  ])
                }
              >
                <Plus size={16} aria-hidden="true" /> Add another detail
              </button>
            </fieldset>

            {/* The keys keep React from reusing "Edit Profile" as the submit button mid-click. */}
            <div className={lists.formActions}>
              <button
                key="cancel"
                type="button"
                className={lists.button}
                disabled={isBusy}
                onClick={cancelEditing}
              >
                Cancel
              </button>
              <button key="save" type="submit" className={lists.mainButton} disabled={isBusy}>
                {isBusy && <Spinner size={16} />}
                {isBusy ? "Saving..." : "Save Profile"}
              </button>
            </div>
          </form>
        ) : (
          <div className={lists.form}>
            <Badge tone={STATUS_TONES[profile.status] ?? "warning"}>
              {formatProfileStatusLabel(profile.status)}
            </Badge>
            <dl className={styles.facts}>
              {[
                ...profile.details.map(({ label, value }) => [label, value]),
                ["Added By", isAdminMade ? "Bureau" : "Member"],
                ["Added On", formatDateTime(profile.createdAt)],
                ["Last Changed", formatDateTime(profile.updatedAt)],
                ["Profile Number", profile.profileId],
              ].map(([label, value], index) => (
                <div key={`${index}-${label}`}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <div className={lists.formActions}>
              <button
                key="delete"
                type="button"
                className={lists.dangerButton}
                onClick={() => setIsAskingToDelete(true)}
              >
                <Trash2 size={16} aria-hidden="true" /> Delete Profile
              </button>
              <button
                key="edit"
                type="button"
                className={lists.mainButton}
                onClick={() => setIsEditing(true)}
              >
                <Pencil size={16} aria-hidden="true" /> Edit Profile
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={isAskingToDelete}
        title="Delete This Profile?"
        message={`${profile.name} will no longer appear anywhere in the bureau.`}
        confirmLabel="Delete Profile"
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
