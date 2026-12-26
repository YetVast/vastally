"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  Loader2,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { normalizeUnitSlug, validateUnitSlug } from "@/lib/vmv/slug";
import type {
  EmbeddedUnitAdminRecord,
  SaveUnitInput,
  UnitRecord,
  UnitSelectionImageAction,
  UnitStatus,
} from "@/types/vmv";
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

interface ImageSlotState {
  action: UnitSelectionImageAction;
  previewUrl?: string;
  base64?: string;
  mimeType?: string;
  fileName?: string;
  existingPath?: string;
  existingUrl?: string;
}

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function generateIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `vmv_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function buildInitialImageSlot(path?: string, url?: string): ImageSlotState {
  if (url) {
    return {
      action: "KEEP",
      previewUrl: url,
      existingPath: path,
      existingUrl: url,
    };
  }
  return {
    action: "KEEP",
    existingPath: path,
    existingUrl: url,
  };
}

function readImageFileAsBase64(file: File): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      reject(new Error("Please upload a JPEG, PNG, or WebP image file."));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      reject(new Error("Selection image must be 5 MB or smaller."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Unable to read selected image file."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIndex = result.indexOf(",");
      if (!result || commaIndex === -1) {
        reject(new Error("Invalid image data encoding."));
        return;
      }
      resolve({
        dataUrl: result,
        base64: result.slice(commaIndex + 1),
        mimeType: file.type,
      });
    };
    reader.readAsDataURL(file);
  });
}

function sanitizeTypedSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-");
}

const ALLOWED_STATUS_TRANSITIONS: Record<UnitStatus, Array<{ target: UnitStatus; label: string; variant: "primary" | "secondary" | "danger" }>> = {
  PENDING_SETUP: [
    { target: "ACTIVE", label: "Approve / Activate", variant: "primary" },
    { target: "REJECTED", label: "Reject", variant: "danger" },
    { target: "SUSPENDED", label: "Suspend", variant: "secondary" },
    { target: "ARCHIVED", label: "Archive", variant: "danger" },
  ],
  ACTIVE: [
    { target: "SUSPENDED", label: "Suspend Unit", variant: "secondary" },
    { target: "ARCHIVED", label: "Archive Unit", variant: "danger" },
  ],
  SUSPENDED: [
    { target: "ACTIVE", label: "Reactivate Unit", variant: "primary" },
    { target: "ARCHIVED", label: "Archive Unit", variant: "danger" },
  ],
  REJECTED: [
    { target: "PENDING_SETUP", label: "Reopen Unit", variant: "secondary" },
    { target: "ARCHIVED", label: "Archive Unit", variant: "danger" },
  ],
  ARCHIVED: [],
};

function statusBadgeClass(status: UnitStatus): string {
  if (status === "ACTIVE") return styles.badgeSuccess;
  if (status === "PENDING_SETUP") return styles.badgeWarning;
  if (status === "SUSPENDED" || status === "REJECTED") return styles.badgeDanger;
  return styles.badgeNeutral;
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
  const [unit, setUnit] = useState<UnitRecord | undefined>(initialUnit);
  const [step, setStep] = useState<"edit" | "preview">("edit");

  const [name, setName] = useState(initialUnit?.name ?? "");
  const [slug, setSlug] = useState(initialUnit?.slug ?? "");
  const [description, setDescription] = useState(initialUnit?.description ?? "");
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(mode === "edit");
  const [unitAdminEmails, setUnitAdminEmails] = useState<string[]>(
    initialUnit?.unitAdminEmails && initialUnit.unitAdminEmails.length > 0
      ? [...initialUnit.unitAdminEmails]
      : [""]
  );
  const [unitAdminPhone, setUnitAdminPhone] = useState(initialUnit?.unitAdminPhone ?? "");

  const [brideImage, setBrideImage] = useState<ImageSlotState>(() =>
    buildInitialImageSlot(initialUnit?.brideSelectionImagePath, initialUnit?.brideSelectionImageUrl)
  );
  const [groomImage, setGroomImage] = useState<ImageSlotState>(() =>
    buildInitialImageSlot(initialUnit?.groomSelectionImagePath, initialUnit?.groomSelectionImageUrl)
  );

  const [isValidatingPreview, setIsValidatingPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResuming, setIsResuming] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isUpdatingAdmins, setIsUpdatingAdmins] = useState(false);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminDisplayName, setNewAdminDisplayName] = useState("");
  const [newAdminYvUserId, setNewAdminYvUserId] = useState("");
  const [editingAdminKey, setEditingAdminKey] = useState<string | null>(null);
  const [editingAdminEmail, setEditingAdminEmail] = useState("");
  const [editingAdminDisplayName, setEditingAdminDisplayName] = useState("");
  const [formError, setFormError] = useState("");
  const [recoverableUnit, setRecoverableUnit] = useState<{
    unitId: string;
    detailsUrl: string;
  } | null>(null);
  const [formSuccess, setFormSuccess] = useState(
    createdSuccessBanner
      ? "Unit created and saved."
      : ""
  );

  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey());
  const brideInputRef = useRef<HTMLInputElement | null>(null);
  const groomInputRef = useRef<HTMLInputElement | null>(null);

  const rotateIdempotencyKey = () => {
    idempotencyKeyRef.current = generateIdempotencyKey();
  };

  const handleNameChange = (value: string) => {
    setName(value);
    setFormSuccess("");
    setFormError("");
    if (mode === "create" && !slugManuallyEdited) {
      setSlug(normalizeUnitSlug(value));
    }
    rotateIdempotencyKey();
  };

  const handleSlugChange = (value: string) => {
    setSlugManuallyEdited(true);
    setSlug(sanitizeTypedSlug(value));
    setFormSuccess("");
    setFormError("");
    rotateIdempotencyKey();
  };

  const handleSlugBlur = () => {
    if (!slug.trim() && mode === "create" && name.trim()) {
      setSlug(normalizeUnitSlug(name));
      return;
    }
    setSlug(normalizeUnitSlug(slug));
  };

  const handleEmailChange = (index: number, value: string) => {
    setUnitAdminEmails((prev) => prev.map((item, idx) => (idx === index ? value : item)));
    setFormSuccess("");
    setFormError("");
    rotateIdempotencyKey();
  };

  const handleAddEmail = () => {
    setUnitAdminEmails((prev) => [...prev, ""]);
    setFormSuccess("");
    setFormError("");
    rotateIdempotencyKey();
  };

  const handleRemoveEmail = (index: number) => {
    if (unitAdminEmails.length <= 1) {
      setFormError("At least one valid UnitAdmin email address must remain on this unit.");
      return;
    }
    setUnitAdminEmails((prev) => prev.filter((_, idx) => idx !== index));
    setFormSuccess("");
    setFormError("");
    rotateIdempotencyKey();
  };

  const handleImageFileSelect = async (
    target: "bride" | "groom",
    file: File | undefined
  ) => {
    if (!file) return;
    setFormError("");
    setFormSuccess("");
    try {
      const encoded = await readImageFileAsBase64(file);
      const setter = target === "bride" ? setBrideImage : setGroomImage;
      setter((prev) => ({
        ...prev,
        action: "UPLOAD",
        previewUrl: encoded.dataUrl,
        base64: encoded.base64,
        mimeType: encoded.mimeType,
        fileName: file.name,
      }));
      rotateIdempotencyKey();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to read selected image.");
    }
  };

  const handleRemoveImage = (target: "bride" | "groom") => {
    setFormError("");
    setFormSuccess("");
    if (target === "bride") {
      if (brideInputRef.current) brideInputRef.current.value = "";
      setBrideImage((prev) => ({
        action: prev.existingPath || prev.existingUrl ? "REMOVE" : "KEEP",
        existingPath: prev.existingPath,
        existingUrl: prev.existingUrl,
      }));
    } else {
      if (groomInputRef.current) groomInputRef.current.value = "";
      setGroomImage((prev) => ({
        action: prev.existingPath || prev.existingUrl ? "REMOVE" : "KEEP",
        existingPath: prev.existingPath,
        existingUrl: prev.existingUrl,
      }));
    }
    rotateIdempotencyKey();
  };

  const handleRestoreOriginalImage = (target: "bride" | "groom") => {
    setFormError("");
    if (target === "bride") {
      if (brideInputRef.current) brideInputRef.current.value = "";
      setBrideImage((prev) =>
        buildInitialImageSlot(prev.existingPath, prev.existingUrl)
      );
    } else {
      if (groomInputRef.current) groomInputRef.current.value = "";
      setGroomImage((prev) =>
        buildInitialImageSlot(prev.existingPath, prev.existingUrl)
      );
    }
    rotateIdempotencyKey();
  };

  const validateBeforePreview = async (): Promise<{
    normalizedName: string;
    normalizedSlug: string;
    normalizedEmails: string[];
    normalizedPhone: string;
  } | null> => {
    const normalizedName = name.trim();
    if (!normalizedName || normalizedName.length < 2) {
      setFormError("Unit Name is required (at least 2 characters).");
      return null;
    }

    const normalizedSlug = normalizeUnitSlug(slug);
    const slugCheck = validateUnitSlug(normalizedSlug);
    if (!slugCheck.valid) {
      setFormError(slugCheck.error || "Invalid Unit Slug.");
      return null;
    }
    setSlug(normalizedSlug);

    if (unitAdminEmails.length === 0) {
      setFormError("At least one valid UnitAdmin email address is required.");
      return null;
    }

    const normalizedEmails: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < unitAdminEmails.length; i++) {
      const email = unitAdminEmails[i].trim().toLowerCase();
      if (!email) {
        setFormError(`UnitAdmin Email #${i + 1} cannot be empty.`);
        return null;
      }
      if (!EMAIL_PATTERN.test(email)) {
        setFormError(`"${email}" is not a valid email address.`);
        return null;
      }
      if (seen.has(email)) {
        setFormError(`Duplicate UnitAdmin email address: ${email}.`);
        return null;
      }
      seen.add(email);
      normalizedEmails.push(email);
    }
    setUnitAdminEmails(normalizedEmails);

    const normalizedPhone = unitAdminPhone.trim();
    if (normalizedPhone) {
      const digitsOnly = normalizedPhone.replace(/\D/g, "");
      if (digitsOnly.length < 7 || digitsOnly.length > 15 || normalizedPhone.length > 40) {
        setFormError("Please enter a valid UnitAdmin contact phone number (7–15 digits).");
        return null;
      }
    }

    const params = new URLSearchParams({ slug: normalizedSlug });
    if (unit?.unitId) {
      params.set("excludeUnitId", unit.unitId);
    }
    const res = await fetch(`/api/units/validate-slug?${params.toString()}`);
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      setFormError(payload.error || "Failed to validate Unit Slug availability.");
      return null;
    }
    if (!payload.valid || !payload.available) {
      setFormError(payload.error || `Unit slug "/${normalizedSlug}" is already in use.`);
      return null;
    }

    return {
      normalizedName,
      normalizedSlug,
      normalizedEmails,
      normalizedPhone,
    };
  };

  const handleEnterPreview = async () => {
    if (isValidatingPreview || isSubmitting) return;
    setIsValidatingPreview(true);
    setFormError("");
    setFormSuccess("");
    try {
      const validated = await validateBeforePreview();
      if (validated) {
        setStep("preview");
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Validation failed.");
    } finally {
      setIsValidatingPreview(false);
    }
  };

  const handleBackToEdit = () => {
    if (isSubmitting) return;
    setStep("edit");
    setFormError("");
  };

  const handleProceed = async () => {
    if (submitLockRef.current || isSubmitting) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    setFormError("");
    setFormSuccess("");

    try {
      const normalizedSlug = normalizeUnitSlug(slug);
      const normalizedEmails = unitAdminEmails.map((item) => item.trim().toLowerCase());
      const payload: SaveUnitInput & { unitId?: string } = {
        name: name.trim(),
        slug: normalizedSlug,
        ...(description.trim() || mode === "edit" ? { description: description.trim() } : {}),
        unitAdminEmails: normalizedEmails,
        unitAdminPhone: unitAdminPhone.trim(),
        brideImageAction: brideImage.action,
        ...(brideImage.action === "UPLOAD"
          ? {
              brideSelectionImageBase64: brideImage.base64,
              brideSelectionImageMimeType: brideImage.mimeType,
            }
          : {}),
        groomImageAction: groomImage.action,
        ...(groomImage.action === "UPLOAD"
          ? {
              groomSelectionImageBase64: groomImage.base64,
              groomSelectionImageMimeType: groomImage.mimeType,
            }
          : {}),
        idempotencyKey: idempotencyKeyRef.current,
        ...(unit?.unitId ? { unitId: unit.unitId } : {}),
      };

      const res = await fetch(submitApiUrl, {
        method: mode === "create" ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.recoverable && data.unitId && typeof data.detailsUrl === "string") {
          setRecoverableUnit({
            unitId: data.unitId,
            detailsUrl: data.detailsUrl,
          });
        }
        throw new Error(data.error || "Failed to save unit configuration.");
      }

      const savedUnit: UnitRecord = data.unit;
      if (!savedUnit || !savedUnit.unitId) {
        throw new Error("Unit creation response did not include a persisted unit identifier.");
      }
      setRecoverableUnit(null);
      setUnit(savedUnit);
      setName(savedUnit.name);
      setSlug(savedUnit.slug);
      setDescription(savedUnit.description ?? "");
      setUnitAdminEmails(
        savedUnit.unitAdminEmails && savedUnit.unitAdminEmails.length > 0
          ? [...savedUnit.unitAdminEmails]
          : normalizedEmails
      );
      setUnitAdminPhone(savedUnit.unitAdminPhone ?? "");
      setBrideImage(
        buildInitialImageSlot(
          savedUnit.brideSelectionImagePath,
          savedUnit.brideSelectionImageUrl
        )
      );
      setGroomImage(
        buildInitialImageSlot(
          savedUnit.groomSelectionImagePath,
          savedUnit.groomSelectionImageUrl
        )
      );
      if (brideInputRef.current) brideInputRef.current.value = "";
      if (groomInputRef.current) groomInputRef.current.value = "";
      rotateIdempotencyKey();

      if (mode === "create") {
        const canonicalPath =
          typeof data.detailsUrl === "string" &&
          data.detailsUrl.startsWith("/vmv-admin/editunit/")
            ? data.detailsUrl
            : `/vmv-admin/editunit/${encodeURIComponent(savedUnit.unitId)}`;
        const separator = canonicalPath.includes("?") ? "&" : "?";
        router.push(`${canonicalPath}${separator}created=1`);
        router.refresh();
        return;
      }

      setStep("edit");
      setFormSuccess("Unit updated and saved.");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save unit.");
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleResumeProvisioning = async () => {
    const targetUnitId = unit?.unitId || recoverableUnit?.unitId;
    if (!targetUnitId || isResuming) return;
    setIsResuming(true);
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(targetUnitId)}/provision`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to resume unit provisioning.");
      }
      const provisionedUnit: UnitRecord = data.unit;
      setUnit(provisionedUnit);
      setRecoverableUnit(null);
      if (mode === "create") {
        const canonicalPath =
          typeof data.detailsUrl === "string" &&
          data.detailsUrl.startsWith("/vmv-admin/editunit/")
            ? data.detailsUrl
            : `/vmv-admin/editunit/${encodeURIComponent(provisionedUnit.unitId)}`;
        const separator = canonicalPath.includes("?") ? "&" : "?";
        router.push(`${canonicalPath}${separator}created=1`);
        router.refresh();
        return;
      }
      setFormSuccess("Unit provisioning completed and unit is now active.");
      router.refresh();
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : "Failed to resume unit provisioning."
      );
    } finally {
      setIsResuming(false);
    }
  };

  const syncUnitStateFromResponse = (nextUnit: UnitRecord) => {
    setUnit(nextUnit);
    setUnitAdminEmails(
      nextUnit.unitAdminEmails && nextUnit.unitAdminEmails.length > 0
        ? [...nextUnit.unitAdminEmails]
        : [""]
    );
  };

  const handleTransitionStatus = async (targetStatus: UnitStatus) => {
    if (!unit?.unitId || isUpdatingStatus) return;
    setIsUpdatingStatus(true);
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: targetStatus }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to transition status to ${targetStatus}.`);
      }
      if (data.unit) {
        syncUnitStateFromResponse(data.unit as UnitRecord);
      }
      setFormSuccess(`Unit status updated to ${targetStatus}.`);
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update unit status.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAddEmbeddedAdmin = async () => {
    if (!unit?.unitId || isUpdatingAdmins) return;
    setIsUpdatingAdmins(true);
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/unit-admins`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: newAdminEmail.trim(),
            displayName: newAdminDisplayName.trim() || undefined,
            yvUserId: newAdminYvUserId.trim() || null,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to add UnitAdmin.");
      }
      if (data.unit) {
        syncUnitStateFromResponse(data.unit as UnitRecord);
      }
      setNewAdminEmail("");
      setNewAdminDisplayName("");
      setNewAdminYvUserId("");
      setFormSuccess("UnitAdmin assignment added.");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to add UnitAdmin.");
    } finally {
      setIsUpdatingAdmins(false);
    }
  };

  const handleUpdateEmbeddedAdmin = async (
    entry: EmbeddedUnitAdminRecord,
    patch: { email?: string; displayName?: string; status?: EmbeddedUnitAdminRecord["status"] }
  ) => {
    if (!unit?.unitId || isUpdatingAdmins) return;
    setIsUpdatingAdmins(true);
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/unit-admins`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetYvUserId: entry.yvUserId,
            targetEmail: entry.email,
            ...patch,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update UnitAdmin assignment.");
      }
      if (data.unit) {
        syncUnitStateFromResponse(data.unit as UnitRecord);
      }
      setEditingAdminKey(null);
      setFormSuccess("UnitAdmin assignment updated.");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to update UnitAdmin.");
    } finally {
      setIsUpdatingAdmins(false);
    }
  };

  const handleRemoveEmbeddedAdmin = async (entry: EmbeddedUnitAdminRecord) => {
    if (!unit?.unitId || isUpdatingAdmins) return;
    setIsUpdatingAdmins(true);
    setFormError("");
    setFormSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/unit-admins`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            targetYvUserId: entry.yvUserId,
            targetEmail: entry.email,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove UnitAdmin assignment.");
      }
      if (data.unit) {
        syncUnitStateFromResponse(data.unit as UnitRecord);
      }
      setFormSuccess("UnitAdmin assignment removed.");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to remove UnitAdmin.");
    } finally {
      setIsUpdatingAdmins(false);
    }
  };

  const isPreview = step === "preview";
  const pageTitle = mode === "create" ? "Add Unit" : "Edit Unit";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>{pageTitle}</h1>
          <p className={styles.subtitle}>
            {actorRole === "VMV_ADMIN"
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

      {formSuccess && (
        <div className={styles.alertSuccess} role="status">
          <CheckCircle2 size={16} style={{ marginRight: "0.4rem", verticalAlign: "text-bottom" }} />
          {formSuccess}
        </div>
      )}

      {formError && (
        <div className={styles.alertError} role="alert">
          <AlertCircle size={16} style={{ marginRight: "0.4rem", verticalAlign: "text-bottom" }} />
          {formError}
          {recoverableUnit && (
            <div style={{ marginTop: "0.6rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isResuming}
                onClick={() => void handleResumeProvisioning()}
              >
                {isResuming && <Loader2 size={14} />}
                Resume Provisioning
              </button>
              <Link href={recoverableUnit.detailsUrl} className={styles.secondaryBtn}>
                Open Unit Record
              </Link>
            </div>
          )}
        </div>
      )}

      {mode === "edit" && unit && (
        <div className={styles.readonlyBadgeRow} role="region" aria-label="Unit identifiers and status">
          <span>
            <strong>Unit ID:</strong>{" "}
            <code className={styles.monoCode}>{unit.unitId}</code>
          </span>
          <span>
            <strong>Lifecycle Status:</strong>{" "}
            <span className={`${styles.badge} ${statusBadgeClass(unit.status)}`}>
              {unit.status}
            </span>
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

      {mode === "edit" &&
        actorRole === "VMV_ADMIN" &&
        unit &&
        (unit.status === "PENDING_SETUP" ||
          unit.dataStoreConfig?.provisioningStatus === "PROVISIONING_PENDING") && (
          <div className={styles.previewBanner} role="status">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: "0.1rem", color: "var(--warning)" }} />
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <div>
                <strong>Provisioning Pending:</strong>{" "}
                {unit.provisioningState?.lastError ||
                  "Central storage initialization has not completed for this unit."}
              </div>
              <div>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={isResuming}
                  onClick={() => void handleResumeProvisioning()}
                >
                  {isResuming && <Loader2 size={14} />}
                  Resume Provisioning
                </button>
              </div>
            </div>
          </div>
        )}

      {isPreview && (
        <div className={styles.previewBanner} role="status">
          <Eye size={18} style={{ flexShrink: 0, marginTop: "0.1rem", color: "var(--warning)" }} />
          <div>
            <strong>Preview — Not Yet Saved:</strong> Review all unit details, authorized
            UnitAdmin emails, and selection images below. All form controls are locked until you
            choose <strong>Back to Edit</strong> or <strong>Proceed</strong>.
          </div>
        </div>
      )}

      <form
        className={styles.card}
        onSubmit={(e) => {
          e.preventDefault();
          if (isPreview) {
            void handleProceed();
          } else {
            void handleEnterPreview();
          }
        }}
        noValidate
      >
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
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="e.g., Bhagaswami Matrimony"
              required
              disabled={isPreview || isSubmitting}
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
              value={slug}
              onChange={(e) => handleSlugChange(e.target.value)}
              onBlur={handleSlugBlur}
              placeholder="e.g., bhagaswami-matrimony"
              required
              disabled={isPreview || isSubmitting}
            />
            <span className={styles.fieldHint}>
              URL path: <code>/{normalizeUnitSlug(slug) || "unit-slug"}</code>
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
              value={unitAdminPhone}
              onChange={(e) => {
                setUnitAdminPhone(e.target.value);
                setFormSuccess("");
                setFormError("");
                rotateIdempotencyKey();
              }}
              placeholder="e.g., +91 98765 43210"
              disabled={isPreview || isSubmitting}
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
              value={description}
              maxLength={500}
              onChange={(e) => {
                setDescription(e.target.value);
                setFormSuccess("");
                setFormError("");
                rotateIdempotencyKey();
              }}
              placeholder="Optional description of this unit"
              disabled={isPreview || isSubmitting}
            />
          </div>

          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "0.75rem",
                flexWrap: "wrap",
              }}
            >
              <label className={styles.fieldLabel}>UnitAdmin Email Addresses *</label>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={handleAddEmail}
                disabled={isPreview || isSubmitting}
              >
                <Plus size={14} />
                Add Email
              </button>
            </div>

            <div className={styles.emailList}>
              {unitAdminEmails.map((email, index) => (
                <div key={index} className={styles.emailRow}>
                  <div className={styles.emailInputWrap}>
                    <input
                      type="email"
                      name={`unitAdminEmail_${index}`}
                      aria-label={`UnitAdmin Email ${index + 1}`}
                      className={styles.input}
                      value={email}
                      onChange={(e) => handleEmailChange(index, e.target.value)}
                      placeholder="unitadmin@example.com"
                      required
                      disabled={isPreview || isSubmitting}
                    />
                  </div>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    onClick={() => handleRemoveEmail(index)}
                    disabled={isPreview || isSubmitting || unitAdminEmails.length <= 1}
                    title={
                      unitAdminEmails.length <= 1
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
              {actorRole === "UNIT_ADMIN"
                ? "All listed emails grant UnitAdmin access to this unit. The last remaining UnitAdmin email cannot be removed."
                : "Every listed email authorizes a Google / Yet Vast Auth user to manage this unit."}
            </span>
          </div>

          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <span className={styles.fieldLabel}>Optional Selection Images</span>
            <div className={styles.imageGrid}>
              <div className={styles.imageCard}>
                <span className={styles.fieldLabel}>Bride Selection Image (optional)</span>
                <div className={styles.imagePreviewFrame}>
                  {brideImage.previewUrl && brideImage.action !== "REMOVE" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={brideImage.previewUrl}
                      alt="Bride selection preview"
                      className={styles.imagePreviewImg}
                    />
                  ) : (
                    <div className={styles.defaultImagePreviewStack}>
                      <DefaultProfileImage
                        profileType="BRIDE"
                        alt="Default VMV Bride image"
                        className={styles.defaultImagePreviewThumb}
                        imgClassName={styles.defaultImagePreviewImg}
                      />
                      <span className={styles.imagePlaceholder}>
                        {brideImage.action === "REMOVE"
                          ? "Scheduled for removal — reverts to default Bride image"
                          : "Using default VMV Bride image"}
                      </span>
                    </div>
                  )}
                </div>
                <input
                  ref={brideInputRef}
                  id="bride-image-upload"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className={styles.hiddenFileInput}
                  disabled={isPreview || isSubmitting}
                  onChange={(e) => void handleImageFileSelect("bride", e.target.files?.[0])}
                />
                <div className={styles.imageActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => brideInputRef.current?.click()}
                    disabled={isPreview || isSubmitting}
                  >
                    <Upload size={14} />
                    {brideImage.previewUrl && brideImage.action !== "REMOVE"
                      ? "Replace Bride Image"
                      : "Upload Bride Image"}
                  </button>
                  {brideImage.previewUrl && brideImage.action !== "REMOVE" && (
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => handleRemoveImage("bride")}
                      disabled={isPreview || isSubmitting}
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  )}
                  {brideImage.action === "REMOVE" && brideImage.existingUrl && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => handleRestoreOriginalImage("bride")}
                      disabled={isPreview || isSubmitting}
                    >
                      Keep Existing
                    </button>
                  )}
                </div>
              </div>

              <div className={styles.imageCard}>
                <span className={styles.fieldLabel}>Groom Selection Image (optional)</span>
                <div className={styles.imagePreviewFrame}>
                  {groomImage.previewUrl && groomImage.action !== "REMOVE" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={groomImage.previewUrl}
                      alt="Groom selection preview"
                      className={styles.imagePreviewImg}
                    />
                  ) : (
                    <div className={styles.defaultImagePreviewStack}>
                      <DefaultProfileImage
                        profileType="GROOM"
                        alt="Default VMV Groom image"
                        className={styles.defaultImagePreviewThumb}
                        imgClassName={styles.defaultImagePreviewImg}
                      />
                      <span className={styles.imagePlaceholder}>
                        {groomImage.action === "REMOVE"
                          ? "Scheduled for removal — reverts to default Groom image"
                          : "Using default VMV Groom image"}
                      </span>
                    </div>
                  )}
                </div>
                <input
                  ref={groomInputRef}
                  id="groom-image-upload"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className={styles.hiddenFileInput}
                  disabled={isPreview || isSubmitting}
                  onChange={(e) => void handleImageFileSelect("groom", e.target.files?.[0])}
                />
                <div className={styles.imageActions}>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => groomInputRef.current?.click()}
                    disabled={isPreview || isSubmitting}
                  >
                    <Upload size={14} />
                    {groomImage.previewUrl && groomImage.action !== "REMOVE"
                      ? "Replace Groom Image"
                      : "Upload Groom Image"}
                  </button>
                  {groomImage.previewUrl && groomImage.action !== "REMOVE" && (
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      onClick={() => handleRemoveImage("groom")}
                      disabled={isPreview || isSubmitting}
                    >
                      <Trash2 size={14} />
                      Remove
                    </button>
                  )}
                  {groomImage.action === "REMOVE" && groomImage.existingUrl && (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => handleRestoreOriginalImage("groom")}
                      disabled={isPreview || isSubmitting}
                    >
                      Keep Existing
                    </button>
                  )}
                </div>
              </div>
            </div>
            <span className={styles.fieldHint}>
              Optional JPEG, PNG, or WebP images (max 5 MB) stored in the unit&apos;s secure central storage.
            </span>
          </div>
        </div>

        <div className={styles.actionBar}>
          {!isPreview ? (
            <>
              {backHref && (
                <Link href={backHref} className={styles.secondaryBtn}>
                  Cancel
                </Link>
              )}
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => void handleEnterPreview()}
                disabled={isValidatingPreview}
              >
                {isValidatingPreview ? <Loader2 size={15} /> : <Eye size={15} />}
                Preview
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={handleBackToEdit}
                disabled={isSubmitting}
              >
                <ArrowLeft size={15} />
                Back to Edit
              </button>
              <button
                type="button"
                className={styles.primaryBtn}
                onClick={() => void handleProceed()}
                disabled={isSubmitting}
              >
                {isSubmitting ? <Loader2 size={15} /> : <CheckCircle2 size={15} />}
                {isSubmitting ? "Saving..." : "Proceed"}
              </button>
            </>
          )}
        </div>
      </form>

      {mode === "edit" && actorRole === "VMV_ADMIN" && unit && (
        <>
          <section className={styles.panelCard} aria-label="Unit lifecycle management">
            <div className={styles.panelHeader}>
              <div>
                <h2 className={styles.panelTitle}>Unit Lifecycle Status</h2>
                <p className={styles.fieldHint}>
                  Business lifecycle status is stored independently from technical provisioning state.
                </p>
              </div>
              <span className={`${styles.badge} ${statusBadgeClass(unit.status)}`}>
                {unit.status}
              </span>
            </div>

            {ALLOWED_STATUS_TRANSITIONS[unit.status].length === 0 ? (
              <p className={styles.emptyText}>
                This unit is archived and no further status transitions are permitted.
              </p>
            ) : (
              <div className={styles.statusControlsRow}>
                {ALLOWED_STATUS_TRANSITIONS[unit.status].map((action) => (
                  <button
                    key={action.target}
                    type="button"
                    className={
                      action.variant === "primary"
                        ? styles.primaryBtn
                        : action.variant === "danger"
                          ? styles.dangerBtn
                          : styles.secondaryBtn
                    }
                    disabled={isUpdatingStatus}
                    onClick={() => void handleTransitionStatus(action.target)}
                  >
                    {isUpdatingStatus && <Loader2 size={14} />}
                    {action.label}
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className={styles.panelCard} aria-label="Embedded UnitAdmin assignments">
            <div className={styles.panelHeader}>
              <div>
                <h2 className={styles.panelTitle}>UnitAdmin Assignments</h2>
                <p className={styles.fieldHint}>
                  Stored directly inside this unit document using verified Yet Vast Auth identities.
                </p>
              </div>
            </div>

            <div className={styles.listStack}>
              {(unit.unitAdmins || []).length === 0 ? (
                <p className={styles.emptyText}>No UnitAdmin assignments on this unit yet.</p>
              ) : (
                (unit.unitAdmins || []).map((entry) => {
                  const key = entry.yvUserId
                    ? `uid:${entry.yvUserId.toLowerCase()}`
                    : `email:${entry.email.toLowerCase()}`;
                  const isEditingThis = editingAdminKey === key;
                  return (
                    <div key={key} className={styles.listItem}>
                      {isEditingThis ? (
                        <div className={styles.formGrid} style={{ width: "100%" }}>
                          <input
                            type="text"
                            aria-label="Edit UnitAdmin name"
                            className={styles.input}
                            value={editingAdminDisplayName}
                            onChange={(e) => setEditingAdminDisplayName(e.target.value)}
                            disabled={isUpdatingAdmins}
                          />
                          <input
                            type="email"
                            aria-label="Edit UnitAdmin email"
                            className={styles.input}
                            value={editingAdminEmail}
                            onChange={(e) => setEditingAdminEmail(e.target.value)}
                            disabled={isUpdatingAdmins}
                          />
                          <div className={styles.adminRowActions}>
                            <button
                              type="button"
                              className={styles.primaryBtn}
                              disabled={isUpdatingAdmins}
                              onClick={() =>
                                void handleUpdateEmbeddedAdmin(entry, {
                                  displayName: editingAdminDisplayName,
                                  email: editingAdminEmail,
                                })
                              }
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              disabled={isUpdatingAdmins}
                              onClick={() => setEditingAdminKey(null)}
                            >
                              Cancel Edit
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                              <strong>{entry.displayName || entry.email}</strong>
                              <span
                                className={`${styles.badge} ${
                                  entry.status === "ACTIVE"
                                    ? styles.badgeSuccess
                                    : entry.status === "SUSPENDED"
                                      ? styles.badgeWarning
                                      : styles.badgeDanger
                                }`}
                              >
                                {entry.status}
                              </span>
                            </div>
                            <span className={styles.fieldHint}>
                              {entry.email} ·{" "}
                              {entry.yvUserId ? (
                                <>
                                  Yet Vast ID: <code className={styles.monoCode}>{entry.yvUserId}</code>
                                </>
                              ) : (
                                "Pending first Yet Vast Auth sign-in"
                              )}
                            </span>
                          </div>
                          <div className={styles.adminRowActions}>
                            <button
                              type="button"
                              className={styles.secondaryBtn}
                              disabled={isUpdatingAdmins}
                              onClick={() => {
                                setEditingAdminKey(key);
                                setEditingAdminDisplayName(entry.displayName || "");
                                setEditingAdminEmail(entry.email || "");
                              }}
                            >
                              Edit
                            </button>
                            {entry.status === "ACTIVE" ? (
                              <button
                                type="button"
                                className={styles.secondaryBtn}
                                disabled={isUpdatingAdmins}
                                onClick={() =>
                                  void handleUpdateEmbeddedAdmin(entry, { status: "SUSPENDED" })
                                }
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                className={styles.secondaryBtn}
                                disabled={isUpdatingAdmins}
                                onClick={() =>
                                  void handleUpdateEmbeddedAdmin(entry, { status: "ACTIVE" })
                                }
                              >
                                Reactivate
                              </button>
                            )}
                            <button
                              type="button"
                              className={styles.dangerBtn}
                              disabled={isUpdatingAdmins}
                              onClick={() => void handleRemoveEmbeddedAdmin(entry)}
                            >
                              Remove
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <div className={styles.formGrid} style={{ paddingTop: "0.75rem", borderTop: "1px solid var(--border)" }}>
              <div className={styles.fieldGroup}>
                <label htmlFor="new-admin-email" className={styles.fieldLabel}>
                  Add UnitAdmin Email *
                </label>
                <input
                  id="new-admin-email"
                  type="email"
                  className={styles.input}
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="coordinator@example.com"
                  disabled={isUpdatingAdmins}
                />
              </div>
              <div className={styles.fieldGroup}>
                <label htmlFor="new-admin-name" className={styles.fieldLabel}>
                  Name (optional)
                </label>
                <input
                  id="new-admin-name"
                  type="text"
                  className={styles.input}
                  value={newAdminDisplayName}
                  onChange={(e) => setNewAdminDisplayName(e.target.value)}
                  placeholder="Coordinator name"
                  disabled={isUpdatingAdmins}
                />
              </div>
              <div className={styles.fieldGroup}>
                <label htmlFor="new-admin-yvuserid" className={styles.fieldLabel}>
                  Verified Yet Vast User ID (optional)
                </label>
                <input
                  id="new-admin-yvuserid"
                  type="text"
                  className={styles.input}
                  value={newAdminYvUserId}
                  onChange={(e) => setNewAdminYvUserId(e.target.value)}
                  placeholder="Leave blank for email invite"
                  disabled={isUpdatingAdmins}
                />
              </div>
              <div className={styles.fieldGroup} style={{ justifyContent: "flex-end" }}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={isUpdatingAdmins || !newAdminEmail.trim()}
                  onClick={() => void handleAddEmbeddedAdmin()}
                >
                  <Plus size={15} />
                  Add UnitAdmin
                </button>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
