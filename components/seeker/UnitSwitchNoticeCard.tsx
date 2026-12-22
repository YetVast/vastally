"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeftRight, ShieldAlert } from "lucide-react";
import styles from "./UnitSwitchNoticeCard.module.css";

interface UnitSwitchNoticeCardProps {
  activeUnitSlug: string;
  requestedUnitSlug: string;
  requestedUnitName: string;
  csrfToken: string;
}

export function UnitSwitchNoticeCard({
  activeUnitSlug,
  requestedUnitSlug,
  requestedUnitName,
  csrfToken,
}: UnitSwitchNoticeCardProps) {
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");

  const handleSwitch = async () => {
    setSwitching(true);
    setError("");
    try {
      const res = await fetch("/api/seeker/switch-unit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-csrf-token": csrfToken,
        },
        body: JSON.stringify({
          targetUnitSlug: requestedUnitSlug,
          csrfToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok) {
        setError(data.error || "Unable to switch unit.");
        setSwitching(false);
        return;
      }
      window.location.href = data.redirectTo || `/${encodeURIComponent(requestedUnitSlug)}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error while switching unit.");
      setSwitching(false);
    }
  };

  return (
    <div className={styles.card}>
      <div className={styles.iconWrap} aria-hidden="true">
        <ShieldAlert size={28} />
      </div>
      <h1 className={styles.title}>Active Unit Context Bound</h1>
      <p className={styles.description}>
        Your current Seeker session is bound to unit <code>/{activeUnitSlug}</code>.
        To protect unit isolation, you cannot access <strong>{requestedUnitName}</strong> (
        <code>/{requestedUnitSlug}</code>) without explicitly switching your active unit.
      </p>

      {error && <div className={styles.errorBanner}>{error}</div>}

      <div className={styles.actions}>
        <Link
          href={`/${encodeURIComponent(activeUnitSlug)}`}
          className={styles.primaryLink}
        >
          ← Return to /{activeUnitSlug}
        </Link>
        <button
          type="button"
          className={styles.switchButton}
          onClick={handleSwitch}
          disabled={switching}
        >
          <ArrowLeftRight size={15} aria-hidden="true" />
          {switching ? "Switching..." : `Switch to ${requestedUnitName}`}
        </button>
      </div>
    </div>
  );
}
