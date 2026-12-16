"use client";

import { useState } from "react";
import { CheckCircle2, Save } from "lucide-react";
import type { VmvPlatformSettingsRecord } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvPlatformSettingsClientProps {
  initialSettings: VmvPlatformSettingsRecord;
}

export function VmvPlatformSettingsClient({
  initialSettings,
}: VmvPlatformSettingsClientProps) {
  const [platformName, setPlatformName] = useState(initialSettings.platformName);
  const [supportEmail, setSupportEmail] = useState(initialSettings.supportEmail || "");
  const [supportPhone, setSupportPhone] = useState(initialSettings.supportPhone || "");
  const [applicationsOpen, setApplicationsOpen] = useState(initialSettings.applicationsOpen);
  const [defaultFeatures, setDefaultFeatures] = useState(initialSettings.defaultFeatures);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/vmv-admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platformName,
          supportEmail,
          supportPhone,
          applicationsOpen,
          defaultFeatures,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update platform settings.");
      setSuccess("Platform settings saved.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Platform Settings</h1>
          <p className={styles.subtitle}>
            Manage global VastMatchesVerse defaults, unit application intake, and support contacts.
          </p>
        </div>
      </div>

      {success && (
        <div className={styles.alertSuccess}>
          <CheckCircle2 size={16} />
          <span>{success}</span>
        </div>
      )}
      {error && <div className={styles.alertError}>{error}</div>}

      <form onSubmit={handleSave} className={styles.card}>
        <div className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Platform Name</label>
            <input
              className={styles.input}
              value={platformName}
              onChange={(e) => setPlatformName(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Support Email</label>
            <input
              className={styles.input}
              type="email"
              value={supportEmail}
              onChange={(e) => setSupportEmail(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Support Phone</label>
            <input
              className={styles.input}
              value={supportPhone}
              onChange={(e) => setSupportPhone(e.target.value)}
            />
          </div>
          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <label className={styles.checkboxRow}>
              <input
                type="checkbox"
                checked={applicationsOpen}
                onChange={(e) => setApplicationsOpen(e.target.checked)}
              />
              Accept new matrimony unit applications on /apply
            </label>
          </div>
        </div>

        <h3 style={{ margin: 0, fontSize: "0.95rem" }}>Default Features for New Units</h3>
        <div className={styles.formGrid}>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={defaultFeatures.publicFeedEnabled}
              onChange={(e) =>
                setDefaultFeatures((prev) => ({
                  ...prev,
                  publicFeedEnabled: e.target.checked,
                }))
              }
            />
            Public Feed
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={defaultFeatures.seekerOnboardingEnabled}
              onChange={(e) =>
                setDefaultFeatures((prev) => ({
                  ...prev,
                  seekerOnboardingEnabled: e.target.checked,
                }))
              }
            />
            Seeker Onboarding
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={defaultFeatures.addProfileEnabled}
              onChange={(e) =>
                setDefaultFeatures((prev) => ({
                  ...prev,
                  addProfileEnabled: e.target.checked,
                }))
              }
            />
            Add Profile &amp; Bio-Data Editor
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={defaultFeatures.documentSubmissionsEnabled}
              onChange={(e) =>
                setDefaultFeatures((prev) => ({
                  ...prev,
                  documentSubmissionsEnabled: e.target.checked,
                }))
              }
            />
            Document Submissions
          </label>
        </div>

        <div className={styles.modalActions}>
          <button type="submit" className={styles.primaryBtn} disabled={busy}>
            <Save size={15} /> {busy ? "Saving..." : "Save Platform Settings"}
          </button>
        </div>
      </form>
    </>
  );
}
