"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Send } from "lucide-react";
import type { UnitApplicationRecord } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface UnitApplicationFormProps {
  initialApplications: UnitApplicationRecord[];
  applicationsOpen: boolean;
}

export function UnitApplicationForm({
  initialApplications,
  applicationsOpen,
}: UnitApplicationFormProps) {
  const [applications, setApplications] =
    useState<UnitApplicationRecord[]>(initialApplications);
  const [proposedName, setProposedName] = useState("");
  const [proposedDisplayName, setProposedDisplayName] = useState("");
  const [proposedSlug, setProposedSlug] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [communityOrRegion, setCommunityOrRegion] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");

    try {
      const res = await fetch("/api/unit-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposedName,
          proposedDisplayName: proposedDisplayName || proposedName,
          proposedSlug,
          contactPhone,
          organizationName: organizationName || undefined,
          communityOrRegion: communityOrRegion || undefined,
          notes: notes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to submit application.");

      setApplications((prev) => [data.application, ...prev]);
      setProposedName("");
      setProposedDisplayName("");
      setProposedSlug("");
      setContactPhone("");
      setOrganizationName("");
      setCommunityOrRegion("");
      setNotes("");
      setSuccess(
        `Application ${data.application.applicationId} submitted! VMVAdmin will review and allocate /${data.application.proposedSlug}.`
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.pageContainer}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Launch a Matrimony Unit</h1>
          <p className={styles.subtitle}>
            Apply to operate an isolated matrimony unit as a UnitAdmin on VastMatchesVerse.
          </p>
        </div>
        <Link href="/" className={styles.secondaryBtn}>
          ← Back to Platform
        </Link>
      </div>

      {success && (
        <div className={styles.alertSuccess}>
          <CheckCircle2 size={16} />
          <span>{success}</span>
        </div>
      )}
      {error && <div className={styles.alertError}>{error}</div>}

      {!applicationsOpen ? (
        <div className={styles.card}>
          <p className={styles.emptyText}>
            New unit applications are temporarily closed. Please check back later.
          </p>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className={styles.card}>
          <div className={styles.formGrid}>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Unit Name *</label>
              <input
                className={styles.input}
                required
                value={proposedName}
                onChange={(e) => setProposedName(e.target.value)}
                placeholder="e.g. Bhagaswami Matrimony"
              />
            </div>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Display Name</label>
              <input
                className={styles.input}
                value={proposedDisplayName}
                onChange={(e) => setProposedDisplayName(e.target.value)}
                placeholder="Shown on unit pages"
              />
            </div>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Requested URL Slug *</label>
              <input
                className={styles.input}
                required
                value={proposedSlug}
                onChange={(e) => setProposedSlug(e.target.value)}
                placeholder="e.g. bhagaswami"
              />
              <span className={styles.fieldHint}>
                Your unit URL will be vmv.yetvast.com/{proposedSlug || "your-slug"}
              </span>
            </div>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Contact Phone *</label>
              <input
                className={styles.input}
                required
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91 9876543210"
              />
            </div>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Organization / Trust Name</label>
              <input
                className={styles.input}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
              />
            </div>
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Community or Region</label>
              <input
                className={styles.input}
                value={communityOrRegion}
                onChange={(e) => setCommunityOrRegion(e.target.value)}
              />
            </div>
            <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
              <label className={styles.fieldLabel}>Additional Notes</label>
              <textarea
                className={styles.textarea}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Describe the community or unit requirements..."
              />
            </div>
          </div>

          <div className={styles.modalActions}>
            <button type="submit" className={styles.primaryBtn} disabled={busy}>
              <Send size={15} /> {busy ? "Submitting..." : "Submit Unit Application"}
            </button>
          </div>
        </form>
      )}

      {applications.length > 0 && (
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>Your Submitted Applications</h2>
          </div>
          <div className={styles.listStack}>
            {applications.map((app) => (
              <div key={app.applicationId} className={styles.listItem}>
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {app.proposedDisplayName} (/{app.allocatedSlug || app.proposedSlug})
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--muted-foreground)" }}>
                    {app.applicationId} · Submitted {new Date(app.submittedAt).toLocaleDateString()}
                    {app.rejectionReason ? ` · Reason: ${app.rejectionReason}` : ""}
                  </div>
                </div>
                <div className={styles.filterGroup}>
                  <span className={`${styles.badge} ${styles.badgeNeutral}`}>{app.status}</span>
                  {app.status === "ACTIVE" && app.allocatedSlug && (
                    <Link
                      href={`/${encodeURIComponent(app.allocatedSlug)}/admin`}
                      className={styles.primaryBtn}
                    >
                      Open UnitAdmin Dashboard
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
