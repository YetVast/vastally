"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { VastAllianceConfig } from "@/types/seeker";
import styles from "./AdminSettings.module.css";
import { AlertCircle, CheckCircle2, ImageIcon, Loader2, Save, Settings } from "lucide-react";
import Link from "next/link";

interface AdminSettingsFormProps {
  initialConfig: VastAllianceConfig;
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

export function AdminSettingsForm({ initialConfig }: AdminSettingsFormProps) {
  const [config, setConfig] = useState<VastAllianceConfig>(initialConfig);
  const [pendingBrideImage, setPendingBrideImage] = useState<PendingImage | null>(null);
  const [pendingGroomImage, setPendingGroomImage] = useState<PendingImage | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveSuccess, setSaveSuccess] = useState("");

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
    if (!pendingBrideImage && !pendingGroomImage) {
      setSaveError("No changes to save. Upload at least one image.");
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

      const res = await fetch("/api/admin/settings", {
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
            Edit VastAlliance
          </h1>
          <p className={styles.subtitle}>Configure the VastAlliance platform settings</p>
        </div>
        <Link href="/adminDahsboard" className={styles.secondaryBtn}>
          ← Back to Dashboard
        </Link>
      </div>

      {/* Selection Images */}
      <div className={styles.card}>
        <h2 className={styles.cardTitle}>A. VastAlliance Selection Images</h2>

        <p style={{ fontSize: "0.875rem", color: "var(--muted-foreground)", margin: 0 }}>
          These images appear on the seeker onboarding screen. Replacement images are saved securely under <code>/appData/config/</code> in your configured private GitHub repository.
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
        <h2 className={styles.cardTitle}>B. VastAlliance Display Name</h2>

        <div className={styles.fieldGroup}>
          <label className={styles.fieldLabel} htmlFor="vastalliance-display-name">
            VastAlliance Display Name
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
            <span className={styles.disabledBadge}>Editing coming later</span>
          </div>
          <span className={styles.fieldHint}>
            The platform display name is locked in this phase and cannot be modified.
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
          disabled={isSaving || (!pendingBrideImage && !pendingGroomImage)}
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
