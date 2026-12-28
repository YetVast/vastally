"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Plus,
  Trash2,
} from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { ApiError, apiJson } from "@/lib/client/api";
import { readUnitPicture } from "@/lib/client/uploads";
import { normalizeUnitSlug, validateUnitSlug } from "@/lib/vmv/slug";
import type { SaveUnitInput, UnitRecord, UnitStatus } from "@/types/vmv";
import {
  UnitAdminsPanel,
  UnitStatusBadge,
  UnitStatusPanel,
  type UnitAdminRequest,
} from "./UnitManagementPanels";
import { UnitPictureField, type UnitPicture } from "./UnitPictureField";
import styles from "./VmvAdmin.module.css";

interface UnitEditorFormProps {
  mode: "create" | "edit";
  actorRole: "VMV_ADMIN" | "UNIT_ADMIN";
  submitApiUrl: string;
  backHref?: string;
  backLabel?: string;
  initialUnit?: UnitRecord;
  createdSuccessBanner?: boolean;
}

interface UnitDraft {
  name: string;
  slug: string;
  description: string;
  emails: string[];
  phone: string;
  bride: UnitPicture;
  groom: UnitPicture;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const emailsOf = (unit?: UnitRecord) =>
  unit?.unitAdminEmails.length ? [...unit.unitAdminEmails] : [""];

const toDraft = (unit?: UnitRecord): UnitDraft => ({
  name: unit?.name ?? "",
  slug: unit?.slug ?? "",
  description: unit?.description ?? "",
  emails: emailsOf(unit),
  phone: unit?.unitAdminPhone ?? "",
  bride: { action: "KEEP", storedUrl: unit?.brideSelectionImageUrl },
  groom: { action: "KEEP", storedUrl: unit?.groomSelectionImageUrl },
});

const slugWhileTyping = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-");

/** Returns the draft as it will be saved, or throws with what is wrong with it. */
function checkDraft(draft: UnitDraft): UnitDraft {
  const name = draft.name.trim();
  if (name.length < 2) throw new Error("Unit Name is required (at least 2 characters).");

  const slug = normalizeUnitSlug(draft.slug);
  const slugCheck = validateUnitSlug(slug);
  if (!slugCheck.valid) throw new Error(slugCheck.error || "Invalid Unit Slug.");

  const emails = draft.emails.map((email) => email.trim().toLowerCase());
  emails.forEach((email, index) => {
    if (!email) throw new Error(`UnitAdmin Email #${index + 1} cannot be empty.`);
    if (!EMAIL_PATTERN.test(email)) throw new Error(`"${email}" is not a valid email address.`);
    if (emails.indexOf(email) !== index) {
      throw new Error(`Duplicate UnitAdmin email address: ${email}.`);
    }
  });

  const phone = draft.phone.trim();
  const digits = phone.replace(/\D/g, "").length;
  if (phone && (digits < 7 || digits > 15 || phone.length > 40)) {
    throw new Error("Please enter a valid UnitAdmin contact phone number (7–15 digits).");
  }
  return { ...draft, name, slug, emails, phone, description: draft.description.trim() };
}

function toSaveInput(draft: UnitDraft, isNew: boolean): SaveUnitInput {
  const { bride, groom, description } = draft;
  return {
    name: draft.name,
    slug: draft.slug,
    ...(description || !isNew ? { description } : {}),
    unitAdminEmails: draft.emails,
    unitAdminPhone: draft.phone,
    brideImageAction: bride.action,
    brideSelectionImageBase64: bride.upload?.base64,
    brideSelectionImageMimeType: bride.upload?.mimeType,
    groomImageAction: groom.action,
    groomSelectionImageBase64: groom.upload?.base64,
    groomSelectionImageMimeType: groom.upload?.mimeType,
  };
}

type Task = "validate" | "save" | "provision" | "status" | "admins";

export function UnitEditorForm({
  mode,
  actorRole,
  submitApiUrl,
  backHref,
  backLabel = "Back",
  initialUnit,
  createdSuccessBanner = false,
}: UnitEditorFormProps) {
  const router = useRouter();
  const isNew = mode === "create";
  const isVmvAdmin = actorRole === "VMV_ADMIN";

  const [unit, setUnit] = useState(initialUnit);
  const [draft, setDraft] = useState(() => toDraft(initialUnit));
  const [slugFollowsName, setSlugFollowsName] = useState(isNew);
  const [isPreview, setIsPreview] = useState(false);
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(createdSuccessBanner ? "Unit created and saved." : "");
  /** A new unit that was stored, but whose folder could not be set up yet. */
  const [unfinishedUnitId, setUnfinishedUnitId] = useState<string | null>(null);

  const isRunning = useRef(false);
  // Lets the server recognise a repeated "Proceed" for the same content.
  const idempotencyKey = useRef("");

  const change = (patch: Partial<UnitDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setSuccess("");
    setError("");
    idempotencyKey.current = "";
  };

  /** Runs one server action at a time and shows its error. Resolves to whether it worked. */
  const run = async (name: Task, action: () => Promise<void>, failure: string) => {
    if (isRunning.current) return false;
    isRunning.current = true;
    setTask(name);
    setError("");
    setSuccess("");
    try {
      await action();
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.data.recoverable && typeof err.data.unitId === "string") {
        setUnfinishedUnitId(err.data.unitId);
      }
      setError(err instanceof Error ? err.message : failure);
      return false;
    } finally {
      isRunning.current = false;
      setTask(null);
    }
  };

  const openCreatedUnit = (unitId: string) => {
    router.push(`/vmv-admin/editunit/${encodeURIComponent(unitId)}?created=1`);
    router.refresh();
  };

  const showPreview = () =>
    run(
      "validate",
      async () => {
        const checked = checkDraft(draft);
        setDraft(checked);
        const query = new URLSearchParams({ slug: checked.slug });
        if (unit) query.set("excludeUnitId", unit.unitId);
        const answer = await apiJson<{ valid?: boolean; available?: boolean; error?: string }>(
          `/api/units/validate-slug?${query}`,
          { errorMessage: "Failed to validate Unit Slug availability." }
        );
        if (!answer.valid || !answer.available) {
          throw new Error(answer.error || `Unit slug "/${checked.slug}" is already in use.`);
        }
        setIsPreview(true);
      },
      "Validation failed."
    );

  const save = () =>
    run(
      "save",
      async () => {
        idempotencyKey.current ||= crypto.randomUUID();
        const { unit: saved } = await apiJson<{ unit: UnitRecord }>(submitApiUrl, {
          method: isNew ? "POST" : "PATCH",
          body: {
            ...toSaveInput(draft, isNew),
            idempotencyKey: idempotencyKey.current,
            ...(unit ? { unitId: unit.unitId } : {}),
          },
          errorMessage: "Failed to save unit configuration.",
        });
        idempotencyKey.current = "";
        setUnfinishedUnitId(null);
        setUnit(saved);
        setDraft(toDraft(saved));
        if (isNew) return openCreatedUnit(saved.unitId);
        setIsPreview(false);
        setSuccess("Unit updated and saved.");
        router.refresh();
      },
      "Failed to save unit."
    );

  const resumeProvisioning = () => {
    const unitId = unit?.unitId ?? unfinishedUnitId;
    if (!unitId) return;
    void run(
      "provision",
      async () => {
        const { unit: ready } = await apiJson<{ unit: UnitRecord }>(
          `/api/vmv-admin/units/${encodeURIComponent(unitId)}/provision`,
          { method: "POST", errorMessage: "Failed to resume unit provisioning." }
        );
        setUnit(ready);
        setUnfinishedUnitId(null);
        if (isNew) return openCreatedUnit(ready.unitId);
        setSuccess("Unit provisioning completed and unit is now active.");
        router.refresh();
      },
      "Failed to resume unit provisioning."
    );
  };

  /** Changes something besides the form, and keeps what was typed into the form. */
  const manage = (name: "status" | "admins", request: UnitAdminRequest | StatusRequest) =>
    run(
      name,
      async () => {
        if (!unit) return;
        const { unit: changed } = await apiJson<{ unit: UnitRecord }>(
          `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/${
            name === "status" ? "status" : "unit-admins"
          }`,
          { method: request.method, body: request.body, errorMessage: request.failure }
        );
        setUnit(changed);
        setDraft((current) => ({ ...current, emails: emailsOf(changed) }));
        setSuccess(request.success);
        router.refresh();
      },
      request.failure
    );

  const pickPicture = async (slot: "bride" | "groom", file: File) => {
    setError("");
    try {
      const upload = await readUnitPicture(file);
      change({ [slot]: { ...draft[slot], action: "UPLOAD", upload } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to read selected image.");
    }
  };

  const isLocked = isPreview || task === "save";
  const isStorageUnfinished =
    !isNew &&
    isVmvAdmin &&
    (unit?.status === "PENDING_SETUP" ||
      unit?.dataStoreConfig?.provisioningStatus === "PROVISIONING_PENDING");
  const resumeButton = (
    <button
      type="button"
      className={styles.secondaryBtn}
      disabled={task !== null}
      onClick={resumeProvisioning}
    >
      {task === "provision" && <Spinner size={14} />}
      Resume Provisioning
    </button>
  );

  return (
    <div className={styles.editorStack}>
      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>{isNew ? "Add Unit" : "Edit Unit"}</h1>
          <p className={styles.subtitle}>
            {isVmvAdmin
              ? "Manage unit identity, UnitAdmin email addresses, phone number, and optional bride/groom selection images."
              : "Update your assigned matrimony unit details. At least one valid UnitAdmin email address must always remain."}
          </p>
        </div>
        {backHref && (
          <Link href={backHref} className={styles.secondaryBtn}>
            <ArrowLeft size={15} />
            {backLabel}
          </Link>
        )}
      </header>

      {success && (
        <div className={styles.alertSuccess} role="status">
          <CheckCircle2 size={16} />
          {success}
        </div>
      )}
      {error && (
        <div className={styles.alertError} role="alert">
          <AlertCircle size={16} />
          {error}
          {unfinishedUnitId && (
            <div className={styles.statusControlsRow}>
              {resumeButton}
              <Link
                href={`/vmv-admin/editunit/${encodeURIComponent(unfinishedUnitId)}`}
                className={styles.secondaryBtn}
              >
                Open Unit Record
              </Link>
            </div>
          )}
        </div>
      )}

      {!isNew && unit && (
        <div
          className={styles.readonlyBadgeRow}
          role="region"
          aria-label="Unit identifiers and status"
        >
          <span>
            <strong>Unit ID:</strong> <code className={styles.monoCode}>{unit.unitId}</code>
          </span>
          <span>
            <strong>Lifecycle Status:</strong> <UnitStatusBadge status={unit.status} />
          </span>
          <span>
            <strong>Provisioning State:</strong>{" "}
            <code className={styles.monoCode}>
              {unit.provisioningState?.stage ||
                unit.dataStoreConfig?.provisioningStatus ||
                "UNKNOWN"}
            </code>
          </span>
        </div>
      )}

      {isStorageUnfinished && (
        <div className={styles.previewBanner} role="status">
          <AlertCircle size={18} className={styles.bannerIcon} />
          <div>
            <p>
              <strong>Provisioning Pending:</strong>{" "}
              {unit?.provisioningState?.lastError ||
                "Central storage initialization has not completed for this unit."}
            </p>
            {resumeButton}
          </div>
        </div>
      )}

      {isPreview && (
        <div className={styles.previewBanner} role="status">
          <Eye size={18} className={styles.bannerIcon} />
          <div>
            <strong>Preview — Not Yet Saved:</strong> Review all unit details, authorized UnitAdmin
            emails, and selection images below. All form controls are locked until you choose{" "}
            <strong>Back to Edit</strong> or <strong>Proceed</strong>.
          </div>
        </div>
      )}

      <form className={styles.card} onSubmit={(event) => event.preventDefault()} noValidate>
        <div className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label htmlFor="unit-name" className={styles.fieldLabel}>
              Unit Name *
            </label>
            <input
              id="unit-name"
              name="name"
              type="text"
              className={styles.input}
              value={draft.name}
              onChange={({ target }) =>
                change({
                  name: target.value,
                  ...(slugFollowsName ? { slug: normalizeUnitSlug(target.value) } : {}),
                })
              }
              placeholder="e.g., Bhagaswami Matrimony"
              required
              disabled={isLocked}
            />
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="unit-slug" className={styles.fieldLabel}>
              Unit Slug *
            </label>
            <input
              id="unit-slug"
              name="slug"
              type="text"
              className={styles.input}
              value={draft.slug}
              onChange={({ target }) => {
                setSlugFollowsName(false);
                change({ slug: slugWhileTyping(target.value) });
              }}
              onBlur={() =>
                setDraft((current) => ({
                  ...current,
                  slug: normalizeUnitSlug(current.slug.trim() || (isNew ? current.name : "")),
                }))
              }
              placeholder="e.g., bhagaswami-matrimony"
              required
              disabled={isLocked}
            />
            <span className={styles.fieldHint}>
              URL path: <code>/{normalizeUnitSlug(draft.slug) || "unit-slug"}</code>
            </span>
          </div>

          <div className={styles.fieldGroup}>
            <label htmlFor="unit-admin-phone" className={styles.fieldLabel}>
              UnitAdmin Phone Number (optional)
            </label>
            <input
              id="unit-admin-phone"
              name="unitAdminPhone"
              type="tel"
              className={styles.input}
              value={draft.phone}
              onChange={({ target }) => change({ phone: target.value })}
              placeholder="e.g., +91 98765 43210"
              disabled={isLocked}
            />
          </div>

          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <label htmlFor="unit-description" className={styles.fieldLabel}>
              Description (optional)
            </label>
            <textarea
              id="unit-description"
              name="description"
              className={styles.textarea}
              value={draft.description}
              maxLength={500}
              onChange={({ target }) => change({ description: target.value })}
              placeholder="Optional description of this unit"
              disabled={isLocked}
            />
          </div>

          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <div className={styles.emailHeader}>
              <span className={styles.fieldLabel}>UnitAdmin Email Addresses *</span>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => change({ emails: [...draft.emails, ""] })}
                disabled={isLocked}
              >
                <Plus size={14} />
                Add Email
              </button>
            </div>
            <div className={styles.emailList}>
              {draft.emails.map((email, index) => (
                <div key={index} className={styles.emailRow}>
                  <div className={styles.emailInputWrap}>
                    <input
                      type="email"
                      name={`unitAdminEmail_${index}`}
                      aria-label={`UnitAdmin Email ${index + 1}`}
                      className={styles.input}
                      value={email}
                      onChange={({ target }) =>
                        change({ emails: draft.emails.with(index, target.value) })
                      }
                      placeholder="unitadmin@example.com"
                      required
                      disabled={isLocked}
                    />
                  </div>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    onClick={() => change({ emails: draft.emails.toSpliced(index, 1) })}
                    disabled={isLocked || draft.emails.length <= 1}
                    title={
                      draft.emails.length <= 1
                        ? "At least one UnitAdmin email address must remain"
                        : "Remove this UnitAdmin email"
                    }
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <span className={styles.fieldHint}>
              {isVmvAdmin
                ? "Every listed email authorizes a Google / Yet Vast Auth user to manage this unit."
                : "All listed emails grant UnitAdmin access to this unit. The last remaining UnitAdmin email cannot be removed."}
            </span>
          </div>

          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <span className={styles.fieldLabel}>Optional Selection Images</span>
            <div className={styles.imageGrid}>
              {(["bride", "groom"] as const).map((slot) => (
                <UnitPictureField
                  key={slot}
                  slot={slot}
                  picture={draft[slot]}
                  disabled={isLocked}
                  onPick={(file) => void pickPicture(slot, file)}
                  onChange={(picture) => change({ [slot]: picture })}
                />
              ))}
            </div>
            <span className={styles.fieldHint}>
              Optional JPEG, PNG, or WebP images (max 5 MB) stored in the unit&apos;s secure central
              storage.
            </span>
          </div>
        </div>

        <div className={styles.actionBar}>
          {isPreview ? (
            <>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => {
                  setIsPreview(false);
                  setError("");
                }}
                disabled={task !== null}
              >
                <ArrowLeft size={15} />
                Back to Edit
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => void save()}
                disabled={task !== null}
              >
                {task === "save" ? <Spinner size={15} /> : <CheckCircle2 size={15} />}
                {task === "save" ? "Saving..." : "Proceed"}
              </button>
            </>
          ) : (
            <>
              {backHref && (
                <Link href={backHref} className={styles.secondaryBtn}>
                  Cancel
                </Link>
              )}
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => void showPreview()}
                disabled={task !== null}
              >
                {task === "validate" ? <Spinner size={15} /> : <Eye size={15} />}
                Preview
              </button>
            </>
          )}
        </div>
      </form>

      {!isNew && isVmvAdmin && unit && (
        <>
          <UnitStatusPanel
            status={unit.status}
            isBusy={task !== null}
            isChanging={task === "status"}
            onChange={(status) =>
              void manage("status", {
                method: "PATCH",
                body: { status },
                success: `Unit status updated to ${status}.`,
                failure: `Failed to transition status to ${status}.`,
              })
            }
          />
          <UnitAdminsPanel
            unit={unit}
            isBusy={task !== null}
            onSave={(request) => manage("admins", request)}
          />
        </>
      )}
    </div>
  );
}

interface StatusRequest extends Omit<UnitAdminRequest, "body"> {
  body: { status: UnitStatus };
}
