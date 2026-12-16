"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { GitHubConnectionStatusDto, VastAllianceConfig } from "@/types/seeker";
import styles from "./AdminSettings.module.css";
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  GitBranch,
  ImageIcon,
  Loader2,
  Lock,
  Phone,
  RefreshCw,
  Save,
  Settings,
  Unlink,
} from "lucide-react";
import Link from "next/link";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";

interface AdminSettingsFormProps {
  initialConfig: VastAllianceConfig;
  initialGitHubStatus?: GitHubConnectionStatusDto | null;
  oauthSuccess?: boolean;
  oauthError?: string;
  testDataEnabled?: boolean;
  unitSlug?: string;
  unitDisplayName?: string;
  apiBasePath?: string;
  dashboardHref?: string;
  testHref?: string;
}

interface PendingImage {
  base64: string;
  mimeType: string;
  previewUrl: string;
  fileName: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function AdminSettingsForm({
  initialConfig,
  initialGitHubStatus = null,
  oauthSuccess = false,
  oauthError,
  testDataEnabled = false,
  unitSlug,
  unitDisplayName,
  apiBasePath,
  dashboardHref,
  testHref,
}: AdminSettingsFormProps) {
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedDisplayName = unitDisplayName || initialConfig.displayName || "VastAlliance";
  const resolvedDashboardHref =
    dashboardHref ?? (unitSlug ? `/${unitSlug}/admin` : "/adminDahsboard");
  const resolvedTestHref =
    testHref ?? (unitSlug ? `/${unitSlug}/admin/test?module=settings` : "/admin/settings/test");
  const [config, setConfig] = useState<VastAllianceConfig>(initialConfig);
  const [githubStatus, setGithubStatus] = useState<GitHubConnectionStatusDto | null>(
    initialGitHubStatus
  );
  const [repoBusy, setRepoBusy] = useState(false);
  const [repoMessage, setRepoMessage] = useState(
    oauthSuccess ? "GitHub account connected. Verify or provision YVSApps_Data_VastAlliance below." : ""
  );
  const [repoError, setRepoError] = useState(oauthError || "");

  const [pendingBrideImage, setPendingBrideImage] = useState<PendingImage | null>(null);
  const [pendingGroomImage, setPendingGroomImage] = useState<PendingImage | null>(null);
  const [adminContactPhone, setAdminContactPhone] = useState(
    initialConfig.adminContactPhone ?? ""
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");

  const isPhoneDirty =
    adminContactPhone.trim() !== (config.adminContactPhone ?? "").trim();

  const brideInputRef = useRef<HTMLInputElement>(null);
  const groomInputRef = useRef<HTMLInputElement>(null);
  const previewUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const urls = previewUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
      urls.clear();
    };
  }, []);

  const refreshGitHubStatus = async () => {
    setRepoBusy(true);
    setRepoError("");
    try {
      const res = await fetch(`${resolvedApiBase}/github/connection`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to verify GitHub connection.");
      setGithubStatus(data);
    } catch (err) {
      setRepoError((err as Error).message);
    } finally {
      setRepoBusy(false);
    }
  };

  const handleProvisionRepository = async () => {
    setRepoBusy(true);
    setRepoError("");
    setRepoMessage("");
    try {
      const res = await fetch(`${resolvedApiBase}/github/repository/create`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Repository provisioning failed.");
      setRepoMessage(
        data.alreadyExists
          ? `Verified existing private repository ${data.repository.fullName}.`
          : `Created and verified private repository ${data.repository.fullName}.`
      );
      await refreshGitHubStatus();
    } catch (err) {
      setRepoError((err as Error).message);
    } finally {
      setRepoBusy(false);
    }
  };

  const handleDisconnectGitHub = async () => {
    if (!confirm("Disconnect the UnitAdmin GitHub storage account?")) return;
    setRepoBusy(true);
    setRepoError("");
    setRepoMessage("");
    try {
      const res = await fetch(`${resolvedApiBase}/github/connection`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to disconnect GitHub.");
      }
      setRepoMessage("GitHub storage disconnected.");
      await refreshGitHubStatus();
    } catch (err) {
      setRepoError((err as Error).message);
    } finally {
      setRepoBusy(false);
    }
  };

  const handleImageSelect = useCallback(
    async (file: File, slot: "bride" | "groom") => {
      if (!["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type)) {
        setSaveError("Please select an image file (JPG, PNG, WebP).");
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        setSaveError("Image must be under 5MB.");
        return;
      }

      setSaveError("");
      setSaveSuccess("");
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.add(previewUrl);
      const arrayBuffer = await file.arrayBuffer();
      const base64 = arrayBufferToBase64(arrayBuffer);

      const pending: PendingImage = {
        base64,
        mimeType: file.type,
        previewUrl,
        fileName: file.name,
      };

      if (slot === "bride") {
        setPendingBrideImage((prev) => {
          if (prev) {
            URL.revokeObjectURL(prev.previewUrl);
            previewUrlsRef.current.delete(prev.previewUrl);
          }
          return pending;
        });
      } else {
        setPendingGroomImage((prev) => {
          if (prev) {
            URL.revokeObjectURL(prev.previewUrl);
            previewUrlsRef.current.delete(prev.previewUrl);
          }
          return pending;
        });
      }
    },
    []
  );

  const handleSave = async () => {
    if (!pendingBrideImage && !pendingGroomImage && !isPhoneDirty) {
      setSaveError("No changes to save. Update an image or the UnitAdmin contact phone number.");
      return;
    }

    setIsSaving(true);
    setSaveError("");
    setSaveSuccess("");

    try {
      const body: Record<string, string> = {};
      if (pendingBrideImage) {
        body.brideSelectionImageBase64 = pendingBrideImage.base64;
        body.brideSelectionImageMimeType = pendingBrideImage.mimeType;
      }
      if (pendingGroomImage) {
        body.groomSelectionImageBase64 = pendingGroomImage.base64;
        body.groomSelectionImageMimeType = pendingGroomImage.mimeType;
      }
      if (isPhoneDirty) {
        body.adminContactPhone = adminContactPhone.trim();
      }

      const res = await fetch(`${resolvedApiBase}/admin/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save configuration.");
      }

      const data = await res.json();
      setConfig(data.config);
      setAdminContactPhone(data.config.adminContactPhone ?? "");
      if (pendingBrideImage) {
        URL.revokeObjectURL(pendingBrideImage.previewUrl);
        previewUrlsRef.current.delete(pendingBrideImage.previewUrl);
      }
      if (pendingGroomImage) {
        URL.revokeObjectURL(pendingGroomImage.previewUrl);
        previewUrlsRef.current.delete(pendingGroomImage.previewUrl);
      }
      setPendingBrideImage(null);
      setPendingGroomImage(null);
      setSaveSuccess("Configuration saved successfully!");
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={styles.container}>
      {/* Header */}
      <div className={styles.header}>
        <div className={styles.headerLeft}>
          <h1 className={styles.title}>
            <Settings size={22} style={{ display: "inline", marginRight: "0.5rem" }} />
            Edit {resolvedDisplayName}
          </h1>
          <p className={styles.subtitle}>
            Configure {resolvedDisplayName} selection assets and the dedicated GitHub storage
            repository
          </p>
        </div>
        <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", alignItems: "center" }}>
          {testDataEnabled && (
            <Link href={resolvedTestHref} className={styles.secondaryBtn}>
              <FlaskConical size={15} />
              Test Data
            </Link>
          )}
          <Link href={resolvedDashboardHref} className={styles.secondaryBtn}>
            ← Back to UnitAdmin Dashboard
          </Link>
        </div>
      </div>

      {/* Repository Connection (YVSApps_Data_VastAlliance) */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>
          <GitBranch size={18} style={{ display: "inline", marginRight: "0.4rem" }} />
          Repository Connection (YVSApps_Data_VastAlliance)
        </h2>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "0.75rem",
            padding: "0.9rem",
            background: "var(--muted)",
            borderRadius: "var(--radius-md)",
            fontSize: "0.85rem",
          }}
        >
          <div>
            <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Connected GitHub Account</div>
            <strong>{githubStatus?.githubLogin ? `@${githubStatus.githubLogin}` : "Not connected"}</strong>
          </div>
          <div>
            <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Repository Name</div>
            <strong>{githubStatus?.repoName || "YVSApps_Data_VastAlliance"}</strong>
          </div>
          <div>
            <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Repository Privacy</div>
            <strong style={{ display: "inline-flex", alignItems: "center", gap: "0.3rem" }}>
              <Lock size={13} />
              {githubStatus?.repoExists
                ? githubStatus.repoPrivate
                  ? "Private"
                  : "Public (Action Required)"
                : "Not provisioned"}
            </strong>
          </div>
          <div>
            <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Connection Status</div>
            <strong>{githubStatus?.connectionStatus || "NOT_CONNECTED"}</strong>
          </div>
        </div>

        {repoMessage && (
          <div className={styles.alertSuccess}>
            <CheckCircle2 size={16} />
            {repoMessage}
          </div>
        )}
        {(repoError || githubStatus?.error) && (
          <div className={styles.alertError}>
            <AlertCircle size={16} />
            {repoError || githubStatus?.error}
          </div>
        )}

        <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap" }}>
          <a href={`${resolvedApiBase}/github/connect`} className={styles.primaryBtn} style={{ textDecoration: "none" }}>
            {githubStatus?.connected ? "Reconnect GitHub Account" : "Connect GitHub Account"}
          </a>

          {githubStatus?.connected && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleProvisionRepository}
              disabled={repoBusy}
            >
              <GitBranch size={15} />
              {githubStatus.repoExists
                ? "Verify YVSApps_Data_VastAlliance"
                : "Provision Private YVSApps_Data_VastAlliance"}
            </button>
          )}

          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={refreshGitHubStatus}
            disabled={repoBusy}
          >
            <RefreshCw size={15} />
            Refresh Status
          </button>

          {githubStatus?.connected && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleDisconnectGitHub}
              disabled={repoBusy}
              style={{ color: "var(--destructive)", borderColor: "var(--destructive)" }}
            >
              <Unlink size={15} />
              Disconnect
            </button>
          )}
        </div>
      </div>

      {/* Selection Images */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>A. {resolvedDisplayName} Selection Images</h2>

        <p style={{ fontSize: "0.875rem", color: "var(--muted-foreground)", margin: 0 }}>
          These images appear on the seeker onboarding screen. Replacement images are saved securely under{" "}
          <code>appData/config/</code> inside <code>YVSApps_Data_VastAlliance</code>.
        </p>

        <div className={styles.imageRow}>
          {/* Bride Image Slot */}
          <div className={styles.imageSlot}>
            <div className={styles.imageSlotLabel}>Bride Selection Image</div>

            {pendingBrideImage ? (
              <div className={styles.pendingPreview}>
                <img
                  src={pendingBrideImage.previewUrl}
                  alt="Pending Bride Preview"
                  className={styles.imagePreview}
                />
                <span className={styles.pendingLabel}>Preview (not saved)</span>
              </div>
            ) : config.brideSelectionImageUrl ? (
              <img
                src={config.brideSelectionImageUrl}
                alt="Current Bride Image"
                className={styles.imagePreview}
              />
            ) : (
              <div
                className={styles.imagePlaceholder}
                onClick={() => brideInputRef.current?.click()}
              >
                <ImageIcon size={32} />
                <span>No image set</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => brideInputRef.current?.click()}
              className={styles.secondaryBtn}
              style={{ justifyContent: "center" }}
            >
              {pendingBrideImage ? "Change Image" : "Upload Image"}
            </button>

            <input
              ref={brideInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className={styles.uploadInput}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageSelect(file, "bride");
                e.target.value = "";
              }}
            />
          </div>

          {/* Groom Image Slot */}
          <div className={styles.imageSlot}>
            <div className={styles.imageSlotLabel}>Groom Selection Image</div>

            {pendingGroomImage ? (
              <div className={styles.pendingPreview}>
                <img
                  src={pendingGroomImage.previewUrl}
                  alt="Pending Groom Preview"
                  className={styles.imagePreview}
                />
                <span className={styles.pendingLabel}>Preview (not saved)</span>
              </div>
            ) : config.groomSelectionImageUrl ? (
              <img
                src={config.groomSelectionImageUrl}
                alt="Current Groom Image"
                className={styles.imagePreview}
              />
            ) : (
              <div
                className={styles.imagePlaceholder}
                onClick={() => groomInputRef.current?.click()}
              >
                <ImageIcon size={32} />
                <span>No image set</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => groomInputRef.current?.click()}
              className={styles.secondaryBtn}
              style={{ justifyContent: "center" }}
            >
              {pendingGroomImage ? "Change Image" : "Upload Image"}
            </button>

            <input
              ref={groomInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className={styles.uploadInput}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImageSelect(file, "groom");
                e.target.value = "";
              }}
            />
          </div>
        </div>
      </div>

      {/* Display Name – disabled field */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>B. Unit Display Name</h2>

        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="vastalliance-display-name">
            Unit Display Name
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <input
              id="vastalliance-display-name"
              type="text"
              value={config.displayName}
              disabled
              readOnly
              className={styles.disabledField}
              style={{ flex: 1, cursor: "not-allowed" }}
            />
            <span className={styles.disabledBadge}>Managed by VMVAdmin</span>
          </div>
          <span className={styles.fieldHint}>
            The unit display name is managed by VMVAdmin in the platform console and cannot be modified here.
          </span>
        </div>
      </div>

      {/* UnitAdmin Contact Phone Number */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>
          <Phone size={18} style={{ display: "inline", marginRight: "0.4rem" }} />
          C. UnitAdmin Contact Phone Number
        </h2>

        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="vastalliance-admin-contact-phone">
            UnitAdmin Contact Phone Number
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <input
              id="vastalliance-admin-contact-phone"
              type="tel"
              value={adminContactPhone}
              onChange={(e) => {
                setAdminContactPhone(e.target.value);
                setSaveError("");
                setSaveSuccess("");
              }}
              placeholder="e.g. +91 9876543210"
              className={styles.textInput}
              style={{ flex: "1 1 240px" }}
            />
            {adminContactPhone.trim() && (
              <ContactActionLinks
                value={adminContactPhone}
                label="UnitAdmin Contact"
              />
            )}
          </div>
          <span className={styles.fieldHint}>
            Shown with a &ldquo;Contact UnitAdmin&rdquo; notice when a duplicate profile is detected during Add Profile.
          </span>
        </div>
      </div>

      {/* Feedback alerts */}
      {saveSuccess && (
        <div className={styles.alertSuccess}>
          <CheckCircle2 size={16} />
          {saveSuccess}
        </div>
      )}
      {saveError && (
        <div className={styles.alertError}>
          <AlertCircle size={16} />
          {saveError}
        </div>
      )}

      {/* Save button */}
      <div className={styles.buttonRow}>
        <button
          type="button"
          className={styles.primaryBtn}
          onClick={handleSave}
          disabled={isSaving || (!pendingBrideImage && !pendingGroomImage && !isPhoneDirty)}
        >
          {isSaving ? (
            <>
              <Loader2 size={16} style={{ animation: "spin 0.7s linear infinite" }} />
              Saving...
            </>
          ) : (
            <>
              <Save size={16} />
              Save Configuration
            </>
          )}
        </button>
      </div>
    </div>
  );
}
