"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, Save } from "lucide-react";
import type { VmvSeekerSelfDto } from "@/types/vmv-seeker";
import styles from "./SeekerSettingsClient.module.css";

interface AvailableUnitOption {
  unitId: string;
  slug: string;
  displayName: string;
}

interface SeekerSettingsClientProps {
  unitDisplayName: string;
  unitSlug: string;
  seeker: VmvSeekerSelfDto;
  profileCsrfToken: string;
  switchCsrfToken: string;
  otherActiveUnits: AvailableUnitOption[];
}

export function SeekerSettingsClient({
  unitDisplayName,
  unitSlug,
  seeker: initialSeeker,
  profileCsrfToken,
  switchCsrfToken,
  otherActiveUnits,
}: SeekerSettingsClientProps) {
  const [seeker, setSeeker] = useState(initialSeeker);
  const [displayName, setDisplayName] = useState(initialSeeker.displayName || "");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");

  const [targetSlug, setTargetSlug] = useState(otherActiveUnits[0]?.slug || "");
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  const [clearingPrefs, setClearingPrefs] = useState(false);
  const [prefsNotice, setPrefsNotice] = useState("");

  const handleClearSharePrefs = async () => {
    setClearingPrefs(true);
    setPrefsNotice("");
    setSaveError("");
    try {
      const res = await fetch(`/api/units/${encodeURIComponent(unitSlug)}/seeker/me`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": profileCsrfToken,
        },
        body: JSON.stringify({
          shareProfilePreferences: null,
          csrfToken: profileCsrfToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        seeker?: VmvSeekerSelfDto;
      };
      if (!res.ok || !data.seeker) {
        setSaveError(data.error || "Unable to clear default share preferences.");
      } else {
        setSeeker(data.seeker);
        setPrefsNotice("Default share preferences cleared.");
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setClearingPrefs(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage("");
    setSaveError("");
    try {
      const res = await fetch(`/api/units/${encodeURIComponent(unitSlug)}/seeker/me`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": profileCsrfToken,
        },
        body: JSON.stringify({
          displayName: displayName.trim() || null,
          csrfToken: profileCsrfToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        seeker?: VmvSeekerSelfDto;
      };
      if (!res.ok || !data.seeker) {
        setSaveError(data.error || "Unable to update profile.");
      } else {
        setSeeker(data.seeker);
        setDisplayName(data.seeker.displayName || "");
        setSaveMessage("Settings updated.");
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Network error.");
    } finally {
      setSaving(false);
    }
  };

  const handleSwitchUnit = async () => {
    if (!targetSlug) return;
    setSwitching(true);
    setSwitchError("");
    try {
      const res = await fetch("/api/seeker/switch-unit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": switchCsrfToken,
        },
        body: JSON.stringify({
          targetUnitSlug: targetSlug,
          csrfToken: switchCsrfToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok) {
        setSwitchError(data.error || "Unable to switch unit.");
        setSwitching(false);
        return;
      }
      window.location.href = data.redirectTo || `/${encodeURIComponent(targetSlug)}`;
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : "Network error.");
      setSwitching(false);
    }
  };

  return (
    <div className={styles.container}>
      <section className={styles.card}>
        <h1 className={styles.heading}>{unitDisplayName} — Seeker Settings</h1>
        <p className={styles.subheading}>
          Your active unit-bound Seeker registration for <code>/{unitSlug}</code>.
        </p>

        <div className={styles.detailGrid}>
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Registration ID</span>
            <span className={`${styles.detailValue} ${styles.mono}`}>{seeker.seekerId}</span>
          </div>
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Yet Vast Identity</span>
            <span className={`${styles.detailValue} ${styles.mono}`}>{seeker.yvUserId}</span>
          </div>
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Email</span>
            <span className={styles.detailValue}>{seeker.email}</span>
          </div>
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Unit</span>
            <span className={styles.detailValue}>
              {unitDisplayName} (<code>/{seeker.unitSlug}</code>)
            </span>
          </div>
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Status</span>
            <span className={styles.detailValue}>{seeker.status}</span>
          </div>
          <div className={styles.detailItem}>
            <span className={styles.detailLabel}>Last Sign-In</span>
            <span className={styles.detailValue}>
              {seeker.lastLoginAt ? new Date(seeker.lastLoginAt).toLocaleString() : "—"}
            </span>
          </div>
        </div>
      </section>

      <section className={styles.card}>
        <h2 className={styles.heading}>Profile Preferences</h2>
        <p className={styles.subheading}>
          Update your permitted display name for this unit registration.
        </p>

        <form onSubmit={handleSave}>
          <div className={styles.formGroup}>
            <label htmlFor="seeker-display-name" className={styles.label}>
              Display Name
            </label>
            <input
              id="seeker-display-name"
              type="text"
              className={styles.input}
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Enter display name"
            />
          </div>
          <div className={styles.rowActions}>
            <button type="submit" className={styles.primaryBtn} disabled={saving}>
              <Save size={15} aria-hidden="true" />
              {saving ? "Saving..." : "Save Changes"}
            </button>
            <Link href={`/${encodeURIComponent(unitSlug)}`} className={styles.secondaryBtn}>
              ← Back to {unitDisplayName}
            </Link>
          </div>
          {saveMessage && <div className={styles.statusMessage}>{saveMessage}</div>}
          {saveError && <div className={styles.errorMessage}>{saveError}</div>}
        </form>
      </section>

      <section className={styles.card}>
        <h2 className={styles.heading}>Share Profile Preferences</h2>
        <p className={styles.subheading}>
          Default fields and photos automatically selected when you check{" "}
          <strong>Always Add These Items If Available</strong> inside Share Profile.
        </p>
        {seeker.shareProfilePreferences &&
        (seeker.shareProfilePreferences.selectedFields.length > 0 ||
          seeker.shareProfilePreferences.selectedPhotoIds.length > 0) ? (
          <>
            <p className={styles.subheading} style={{ marginBottom: "0.75rem" }}>
              {seeker.shareProfilePreferences.selectedFields.length} field
              {seeker.shareProfilePreferences.selectedFields.length === 1 ? "" : "s"} ·{" "}
              {seeker.shareProfilePreferences.selectedPhotoIds.length} photo
              {seeker.shareProfilePreferences.selectedPhotoIds.length === 1 ? "" : "s"} saved
              as default.
            </p>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={clearingPrefs}
              onClick={() => void handleClearSharePrefs()}
              data-testid="clear-share-prefs-btn"
            >
              {clearingPrefs ? "Clearing..." : "Clear Default Share Items"}
            </button>
          </>
        ) : (
          <p className={styles.subheading} style={{ marginBottom: 0 }}>
            No default share items saved yet.
          </p>
        )}
        {prefsNotice && <div className={styles.statusMessage}>{prefsNotice}</div>}
      </section>

      {otherActiveUnits.length > 0 && (
        <section className={styles.card}>
          <h2 className={styles.heading}>Switch Active Unit</h2>
          <p className={styles.subheading}>
            Each active Seeker session is strictly bound to one unit. Changing units
            requires an explicit switch and preserves your Yet Vast Auth sign-in.
          </p>
          <div className={styles.formGroup}>
            <label htmlFor="switch-unit-select" className={styles.label}>
              Target Unit
            </label>
            <select
              id="switch-unit-select"
              className={styles.select}
              value={targetSlug}
              onChange={(e) => setTargetSlug(e.target.value)}
            >
              {otherActiveUnits.map((u) => (
                <option key={u.unitId} value={u.slug}>
                  {u.displayName} (/{u.slug})
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={handleSwitchUnit}
            disabled={switching || !targetSlug}
          >
            <ArrowLeftRight size={15} aria-hidden="true" />
            {switching ? "Switching..." : "Switch Unit"}
          </button>
          {switchError && <div className={styles.errorMessage}>{switchError}</div>}
        </section>
      )}
    </div>
  );
}
