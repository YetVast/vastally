"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Check,
  Eye,
  Images,
  Plus,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { useNotification } from "@/components/ui/NotificationToast";
import { useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { SaveBar } from "@/components/ui/SaveBar";
import { SectionCard } from "@/components/ui/SectionCard";
import { Spinner } from "@/components/ui/Spinner";
import { ApiError, apiJson } from "@/lib/client/api";
import { showField } from "@/lib/client/show-field";
import { readUnitPicture } from "@/lib/client/uploads";
import { errorMessage } from "@/lib/errors";
import { normalizeUnitSlug, validateUnitSlug } from "@/lib/vmv/slug";
import { needsSetup, UNIT_STATUS_LABELS } from "@/lib/vmv/unit-status";
import type { SaveUnitInput, UnitRecord, UnitStatus } from "@/types/vmv";
import { UnitAdminsPanel, UnitStatusPanel, type UnitAdminRequest } from "./UnitManagementPanels";
import { UnitPictureField, type UnitPicture } from "./UnitPictureField";
import { UnitPreview } from "./UnitPreview";
import { UnitStatusBadge } from "./UnitStatusBadge";
import styles from "./UnitEditor.module.css";

interface UnitEditorFormProps {
  mode: "create" | "edit";
  actorRole: "VMV_ADMIN" | "UNIT_ADMIN";
  submitApiUrl: string;
  backHref?: string;
  backLabel?: string;
  initialUnit?: UnitRecord;
  createdSuccessBanner?: boolean;
}

export interface UnitDraft {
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

/** Something that has to be corrected in one field. */
class FieldProblem extends Error {
  constructor(
    readonly fieldId: string,
    message: string
  ) {
    super(message);
  }
}

const emailFieldId = (index: number) => `unit-admin-email-${index}`;

/** Returns the draft as it will be saved, or throws with what is wrong with it. */
function checkDraft(draft: UnitDraft): UnitDraft {
  const name = draft.name.trim();
  if (name.length < 2) {
    throw new FieldProblem("unit-name", "Please enter the name of the unit (at least 2 letters).");
  }

  const slug = normalizeUnitSlug(draft.slug);
  const slugCheck = validateUnitSlug(slug);
  if (!slugCheck.valid) {
    throw new FieldProblem("unit-slug", slugCheck.error || "This address cannot be used.");
  }

  const phone = draft.phone.trim();
  const digits = phone.replace(/\D/g, "").length;
  if (phone && (digits < 7 || digits > 15 || phone.length > 40)) {
    throw new FieldProblem("unit-admin-phone", "Please enter a phone number with 7 to 15 digits.");
  }

  const emails = draft.emails.map((email) => email.trim().toLowerCase());
  emails.forEach((email, index) => {
    const id = emailFieldId(index);
    if (!email) throw new FieldProblem(id, "Please enter an email address.");
    if (!EMAIL_PATTERN.test(email)) {
      throw new FieldProblem(id, `"${email}" is not a valid email address.`);
    }
    if (emails.indexOf(email) !== index) {
      throw new FieldProblem(id, `${email} is in the list twice.`);
    }
  });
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

type Task = "preview" | "save" | "provision" | "status" | "admins";

interface FieldProps {
  id: string;
  label: string;
  hint?: ReactNode;
  problem: FieldProblem | null;
  isWide?: boolean;
  children: ReactNode;
}

function Field({ id, label, hint, problem, isWide, children }: FieldProps) {
  return (
    <div className={`${styles.field} ${isWide ? styles.wide : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {problem?.fieldId === id ? (
        <p className={styles.problem} role="alert">
          {problem.message}
        </p>
      ) : (
        hint && <p className={styles.hint}>{hint}</p>
      )}
    </div>
  );
}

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
  const [isChanged, setIsChanged] = useState(false);
  const [slugFollowsName, setSlugFollowsName] = useState(isNew);
  const [isPreview, setIsPreview] = useState(false);
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState("");
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  /** A new unit that was stored, but whose folder could not be set up yet. */
  const [unfinishedUnitId, setUnfinishedUnitId] = useState<string | null>(null);
  const { notify } = useNotification();
  const { showError } = useLoadingOverlay();

  const isRunning = useRef(false);
  // Lets the server recognise a repeated save of the same content.
  const idempotencyKey = useRef("");

  useEffect(() => {
    if (problem) showField(problem.fieldId);
  }, [problem]);

  // The buttons stay in view while the form scrolls, so the message can be far from them.
  const errorBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);

  const change = (patch: Partial<UnitDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setIsChanged(true);
    setError("");
    setProblem(null);
    idempotencyKey.current = "";
  };

  /** Runs one server action at a time and shows its error. Resolves to whether it worked. */
  const run = async (name: Task, action: () => Promise<void>, failure: string) => {
    if (isRunning.current) return false;
    isRunning.current = true;
    setTask(name);
    setError("");
    setProblem(null);
    try {
      await action();
      return true;
    } catch (err) {
      if (err instanceof FieldProblem) {
        setIsPreview(false);
        setProblem(err);
        return false;
      }
      if (err instanceof ApiError && err.data.recoverable && typeof err.data.unitId === "string") {
        setUnfinishedUnitId(err.data.unitId);
      }
      // The form shows its own errors next to its buttons; the panels below it are elsewhere.
      if (name === "status" || name === "admins") showError(errorMessage(err, failure), failure);
      else setError(errorMessage(err, failure));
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

  /** Checks what was typed, and that no other unit has the address. */
  const prepare = async () => {
    if (!isNew && isVmvAdmin && !unit?.unitAdminEmails.length) {
      throw new Error("This unit needs an active administrator first. You can add one below.");
    }
    const checked = checkDraft(draft);
    setDraft(checked);
    const query = new URLSearchParams({ slug: checked.slug });
    if (unit) query.set("excludeUnitId", unit.unitId);
    const answer = await apiJson<{ valid?: boolean; available?: boolean; error?: string }>(
      `/api/units/validate-slug?${query}`,
      { errorMessage: "Failed to check the address of the unit." }
    );
    if (!answer.valid || !answer.available) {
      throw new FieldProblem(
        "unit-slug",
        answer.error || `Another unit already has the address "/${checked.slug}".`
      );
    }
    return checked;
  };

  const showPreview = () =>
    run(
      "preview",
      async () => {
        await prepare();
        setIsPreview(true);
        window.scrollTo({ top: 0 });
      },
      "The preview could not be shown."
    );

  const save = () =>
    run(
      "save",
      async () => {
        const checked = await prepare();
        idempotencyKey.current ||= crypto.randomUUID();
        const { unit: saved } = await apiJson<{ unit: UnitRecord }>(submitApiUrl, {
          method: isNew ? "POST" : "PATCH",
          body: {
            ...toSaveInput(checked, isNew),
            idempotencyKey: idempotencyKey.current,
            ...(unit ? { unitId: unit.unitId } : {}),
          },
          errorMessage: "Failed to save the unit.",
        });
        idempotencyKey.current = "";
        setUnfinishedUnitId(null);
        setUnit(saved);
        setDraft(toDraft(saved));
        setIsChanged(false);
        if (isNew) return openCreatedUnit(saved.unitId);
        setIsPreview(false);
        notify({ type: "success", message: "Unit updated and saved." });
        router.refresh();
      },
      "Failed to save the unit."
    );

  const finishSetup = () => {
    const unitId = unit?.unitId ?? unfinishedUnitId;
    if (!unitId) return;
    void run(
      "provision",
      async () => {
        const { unit: ready } = await apiJson<{ unit: UnitRecord }>(
          `/api/vmv-admin/units/${encodeURIComponent(unitId)}/provision`,
          { method: "POST", errorMessage: "Failed to finish the setup of the unit." }
        );
        setUnit(ready);
        setUnfinishedUnitId(null);
        if (isNew) return openCreatedUnit(ready.unitId);
        notify({ type: "success", message: "The setup of the unit is finished." });
        router.refresh();
      },
      "Failed to finish the setup of the unit."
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
        notify({ type: "success", message: request.success });
        router.refresh();
      },
      request.failure
    );

  const pickPicture = async (slot: "bride" | "groom", file: File) => {
    try {
      const upload = await readUnitPicture(file);
      change({ [slot]: { ...draft[slot], action: "UPLOAD", upload } });
    } catch (err) {
      showError(errorMessage(err, "The picture could not be read."), "Picture Not Added");
    }
  };

  const isSaving = task === "save";
  const finishButton = (
    <button type="button" className={styles.button} disabled={task !== null} onClick={finishSetup}>
      {task === "provision" && <Spinner size={14} />}
      Finish Setup
    </button>
  );
  const saveButton = (
    <button
      type="submit"
      className={styles.mainButton}
      disabled={task !== null || (!isNew && !isChanged)}
    >
      {isSaving ? <Spinner size={17} /> : <Check size={17} aria-hidden="true" />}
      {isSaving ? "Saving..." : isNew ? "Create Unit" : "Save Changes"}
    </button>
  );
  const invalid = (id: string) => problem?.fieldId === id || undefined;

  return (
    <div className={styles.page}>
      {backHref && (
        <Link href={backHref} className={styles.back}>
          <ArrowLeft size={16} aria-hidden="true" />
          {backLabel}
        </Link>
      )}
      <header className={styles.header}>
        <div>
          <h1>{isNew ? "Add Unit" : "Unit Settings"}</h1>
          <p>
            {isNew
              ? "A unit is one matrimony bureau, with its own address, members and profiles."
              : `${unit?.name} · /${unit?.slug}`}
          </p>
        </div>
        {unit && <UnitStatusBadge status={unit.status} />}
      </header>

      {createdSuccessBanner && !isChanged && (
        <p className={styles.created} role="status">
          <Check size={18} aria-hidden="true" />
          Unit created and saved.
        </p>
      )}

      {isVmvAdmin && unit && needsSetup(unit) && (
        <div className={styles.unfinished} role="status">
          <TriangleAlert size={18} aria-hidden="true" />
          <p>
            <strong>The setup of this unit is not finished.</strong>{" "}
            {unit.provisioningState?.lastError ?? "Its folder for files is not ready yet."}
          </p>
          {finishButton}
        </div>
      )}

      <form
        className={styles.sections}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {isPreview ? (
          <UnitPreview draft={draft} />
        ) : (
          <>
            <SectionCard icon={Building2} title="About the Unit">
              <div className={styles.fields}>
                <Field id="unit-name" label="Unit Name *" problem={problem}>
                  <input
                    id="unit-name"
                    name="name"
                    type="text"
                    value={draft.name}
                    onChange={({ target }) =>
                      change({
                        name: target.value,
                        ...(slugFollowsName ? { slug: normalizeUnitSlug(target.value) } : {}),
                      })
                    }
                    placeholder="e.g., Bhagaswami Matrimony"
                    required
                    aria-invalid={invalid("unit-name")}
                    disabled={isSaving}
                  />
                </Field>
                <Field
                  id="unit-slug"
                  label="Unit Slug *"
                  problem={problem}
                  hint={
                    <>
                      The address of the unit:{" "}
                      <strong>/{normalizeUnitSlug(draft.slug) || "unit-name"}</strong>
                      {!isNew && ". Links with the old address stop working when you change it."}
                    </>
                  }
                >
                  <input
                    id="unit-slug"
                    name="slug"
                    type="text"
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
                    aria-invalid={invalid("unit-slug")}
                    disabled={isSaving}
                  />
                </Field>
                <Field
                  id="unit-description"
                  label="Description (optional)"
                  problem={problem}
                  isWide
                >
                  <textarea
                    id="unit-description"
                    name="description"
                    value={draft.description}
                    maxLength={500}
                    onChange={({ target }) => change({ description: target.value })}
                    placeholder="What families should know about this bureau"
                    disabled={isSaving}
                  />
                </Field>
                <Field
                  id="unit-admin-phone"
                  label="UnitAdmin Phone Number (optional)"
                  problem={problem}
                >
                  <input
                    id="unit-admin-phone"
                    name="unitAdminPhone"
                    type="tel"
                    value={draft.phone}
                    onChange={({ target }) => change({ phone: target.value })}
                    placeholder="e.g., +91 98765 43210"
                    aria-invalid={invalid("unit-admin-phone")}
                    disabled={isSaving}
                  />
                </Field>
              </div>
            </SectionCard>

            {/* The VMV admin manages those of a saved unit in a section of its own, below. */}
            {(isNew || !isVmvAdmin) && (
              <SectionCard
                icon={ShieldCheck}
                title="UnitAdmin Email Addresses"
                hint="Everybody who signs in with one of these addresses can manage this unit. One must always remain."
              >
                <ul className={styles.emails}>
                  {draft.emails.map((email, index) => (
                    <li key={index}>
                      <div>
                        <input
                          id={emailFieldId(index)}
                          type="email"
                          name={`unitAdminEmail_${index}`}
                          aria-label={`UnitAdmin Email ${index + 1}`}
                          value={email}
                          onChange={({ target }) =>
                            change({ emails: draft.emails.with(index, target.value) })
                          }
                          placeholder="unitadmin@example.com"
                          required
                          aria-invalid={invalid(emailFieldId(index))}
                          disabled={isSaving}
                        />
                        {draft.emails.length > 1 && (
                          <button
                            type="button"
                            className={styles.removeButton}
                            title="Remove this email address"
                            aria-label={`Remove ${email || `email ${index + 1}`}`}
                            onClick={() => change({ emails: draft.emails.toSpliced(index, 1) })}
                            disabled={isSaving}
                          >
                            <Trash2 size={17} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {problem?.fieldId === emailFieldId(index) && (
                        <p className={styles.problem} role="alert">
                          {problem.message}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className={styles.addButton}
                  onClick={() => change({ emails: [...draft.emails, ""] })}
                  disabled={isSaving}
                >
                  <Plus size={16} aria-hidden="true" />
                  Add Email
                </button>
              </SectionCard>
            )}

            <SectionCard
              icon={Images}
              title="Pictures"
              hint="Shown where people choose between bride and groom. JPEG, PNG or WebP, up to 5 MB."
            >
              <div className={styles.pictures}>
                {(["bride", "groom"] as const).map((slot) => (
                  <UnitPictureField
                    key={slot}
                    slot={slot}
                    picture={draft[slot]}
                    disabled={isSaving}
                    onPick={(file) => void pickPicture(slot, file)}
                    onChange={(picture) => change({ [slot]: picture })}
                  />
                ))}
              </div>
            </SectionCard>
          </>
        )}

        {error && (
          <div ref={errorBox} className={styles.error}>
            <ErrorBanner message={error}>
              {unfinishedUnitId && (
                <div className={styles.errorActions}>
                  {finishButton}
                  <Link
                    href={`/vmv-admin/editunit/${encodeURIComponent(unfinishedUnitId)}`}
                    className={styles.button}
                  >
                    Open the Unit
                  </Link>
                </div>
              )}
            </ErrorBanner>
          </div>
        )}

        {isPreview ? (
          <SaveBar hint="This is what will be saved.">
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setIsPreview(false);
                setError("");
              }}
              disabled={task !== null}
            >
              <ArrowLeft size={17} aria-hidden="true" />
              Back to Edit
            </button>
            {saveButton}
          </SaveBar>
        ) : (
          <SaveBar
            hint={
              isNew
                ? "Fields with a * are needed."
                : isChanged
                  ? "You have changes that are not saved yet."
                  : "Everything is saved."
            }
          >
            <button
              type="button"
              className={styles.button}
              onClick={() => void showPreview()}
              disabled={task !== null}
            >
              {task === "preview" ? <Spinner size={17} /> : <Eye size={17} aria-hidden="true" />}
              Preview
            </button>
            {saveButton}
          </SaveBar>
        )}
      </form>

      {!isNew && isVmvAdmin && unit && (
        <>
          <UnitAdminsPanel
            unit={unit}
            isBusy={task !== null}
            onSave={(request) => manage("admins", request)}
          />
          <UnitStatusPanel
            unit={unit}
            isBusy={task !== null}
            onChange={(status) =>
              manage("status", {
                method: "PATCH",
                body: { status },
                success: `${unit.name} is now ${UNIT_STATUS_LABELS[status].toLowerCase()}.`,
                failure: "The status could not be changed.",
              })
            }
          />
        </>
      )}

      {unit && (
        <details className={styles.technical}>
          <summary>For support</summary>
          <dl>
            <dt>Unit number</dt>
            <dd>{unit.unitId}</dd>
            <dt>Setup</dt>
            <dd>
              {unit.provisioningState?.stage ??
                unit.dataStoreConfig?.provisioningStatus ??
                "Unknown"}
            </dd>
          </dl>
        </details>
      )}
    </div>
  );
}

interface StatusRequest extends Omit<UnitAdminRequest, "body"> {
  body: { status: UnitStatus };
}
