"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardList, RefreshCw, XCircle } from "lucide-react";
import type { UnitApplicationRecord, UnitApplicationStatus } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvApplicationsClientProps {
  initialApplications: UnitApplicationRecord[];
}

function badgeClassForStatus(status: UnitApplicationStatus): string {
  if (status === "ACTIVE" || status === "APPROVED") return styles.badgeSuccess;
  if (status === "REJECTED") return styles.badgeDanger;
  if (status === "UNDER_REVIEW") return styles.badgeWarning;
  return styles.badgeNeutral;
}

export function VmvApplicationsClient({
  initialApplications,
}: VmvApplicationsClientProps) {
  const [applications, setApplications] =
    useState<UnitApplicationRecord[]>(initialApplications);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [reviewing, setReviewing] = useState<UnitApplicationRecord | null>(null);
  const [slug, setSlug] = useState("");
  const [unitName, setUnitName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [unitAdminEmail, setUnitAdminEmail] = useState("");
  const [unitAdminName, setUnitAdminName] = useState("");
  const [activateUnit, setActivateUnit] = useState(true);
  const [reviewNotes, setReviewNotes] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const refreshList = async (filter = statusFilter) => {
    setError("");
    const qs = filter ? `?status=${encodeURIComponent(filter)}` : "";
    const res = await fetch(`/api/vmv-admin/applications${qs}`);
    if (res.ok) {
      const data = await res.json();
      setApplications(data.applications || []);
    }
  };

  const openReviewModal = (app: UnitApplicationRecord) => {
    setReviewing(app);
    setSlug(app.allocatedSlug || app.proposedSlug);
    setUnitName(app.proposedName);
    setDisplayName(app.proposedDisplayName);
    setUnitAdminEmail(app.assignedUnitAdminEmail || app.applicantEmail);
    setUnitAdminName(app.applicantName);
    setActivateUnit(true);
    setReviewNotes(app.reviewNotes || "");
    setRejectionReason(app.rejectionReason || "");
    setError("");
    setSuccess("");
  };

  const submitReviewAction = async (
    action: "MARK_UNDER_REVIEW" | "APPROVE" | "REJECT" | "ACTIVATE"
  ) => {
    if (!reviewing || busy) return;
    setBusy(true);
    setError("");
    setSuccess("");

    try {
      const res = await fetch(
        `/api/vmv-admin/applications/${encodeURIComponent(reviewing.applicationId)}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            slug,
            name: unitName,
            displayName,
            unitAdminEmail,
            unitAdminName,
            activateUnit,
            reviewNotes,
            rejectionReason,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Application review action failed.");
      }

      setSuccess(`Updated application ${reviewing.applicationId} (${data.application.status}).`);
      setReviewing(null);
      await refreshList();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const visibleApps = statusFilter
    ? applications.filter((a) => a.status === statusFilter)
    : applications;

  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Unit Applications</h1>
          <p className={styles.subtitle}>
            Review submitted applications, allocate unique slugs, provision UnitAdmins, and activate units.
          </p>
        </div>
        <button
          type="button"
          className={styles.secondaryBtn}
          onClick={() => refreshList()}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {success && (
        <div className={styles.alertSuccess}>
          <CheckCircle2 size={16} />
          <span>{success}</span>
        </div>
      )}

      <div className={styles.toolbar}>
        <div className={styles.filterGroup}>
          <label htmlFor="vmv-app-status-filter" className={styles.fieldLabel}>
            Status:
          </label>
          <select
            id="vmv-app-status-filter"
            className={styles.select}
            style={{ width: "auto" }}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses ({applications.length})</option>
            <option value="SUBMITTED">SUBMITTED</option>
            <option value="UNDER_REVIEW">UNDER_REVIEW</option>
            <option value="APPROVED">APPROVED</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="REJECTED">REJECTED</option>
          </select>
        </div>
      </div>

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Application</th>
              <th>Proposed Unit &amp; Slug</th>
              <th>Applicant / Contact</th>
              <th>Status</th>
              <th>Submitted</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {visibleApps.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "2rem" }}>
                  No unit applications match the selected filter.
                </td>
              </tr>
            ) : (
              visibleApps.map((app) => (
                <tr key={app.applicationId}>
                  <td>
                    <div className={styles.monoCode}>{app.applicationId}</div>
                    {app.organizationName && (
                      <div style={{ fontSize: "0.76rem", color: "var(--muted-foreground)" }}>
                        {app.organizationName}
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{app.proposedDisplayName}</div>
                    <div className={styles.monoCode}>
                      /{app.allocatedSlug || app.proposedSlug}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 500 }}>{app.applicantName}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--muted-foreground)" }}>
                      {app.applicantEmail} · {app.contactPhone}
                    </div>
                  </td>
                  <td>
                    <span className={`${styles.badge} ${badgeClassForStatus(app.status)}`}>
                      {app.status}
                    </span>
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>
                    {new Date(app.submittedAt).toLocaleDateString()}
                  </td>
                  <td>
                    <div className={styles.filterGroup}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => openReviewModal(app)}
                      >
                        <ClipboardList size={14} /> Review
                      </button>
                      {app.allocatedUnitId && (
                        <Link
                          href={`/vmv-admin/units/${encodeURIComponent(app.allocatedUnitId)}`}
                          className={styles.secondaryBtn}
                        >
                          Manage Unit
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {reviewing && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} role="dialog" aria-modal="true">
            <div>
              <h2 style={{ margin: "0 0 0.25rem 0", fontSize: "1.25rem" }}>
                Review Unit Application
              </h2>
              <p className={styles.subtitle}>
                {reviewing.applicationId} · Status: <strong>{reviewing.status}</strong>
              </p>
            </div>

            {error && (
              <div className={styles.alertError}>
                <XCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            <div
              style={{
                padding: "0.85rem 1rem",
                background: "var(--muted)",
                borderRadius: "var(--radius-md)",
                fontSize: "0.85rem",
              }}
            >
              <div>
                <strong>Applicant:</strong> {reviewing.applicantName} ({reviewing.applicantEmail}, {reviewing.contactPhone})
              </div>
              {reviewing.communityOrRegion && (
                <div>
                  <strong>Community / Region:</strong> {reviewing.communityOrRegion}
                </div>
              )}
              {reviewing.notes && (
                <div style={{ marginTop: "0.35rem" }}>
                  <strong>Notes:</strong> {reviewing.notes}
                </div>
              )}
            </div>

            {(reviewing.status === "SUBMITTED" || reviewing.status === "UNDER_REVIEW") && (
              <div className={styles.formGrid}>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Unit Name</label>
                  <input
                    className={styles.input}
                    value={unitName}
                    onChange={(e) => setUnitName(e.target.value)}
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Display Name</label>
                  <input
                    className={styles.input}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Allocated Unit Slug</label>
                  <input
                    className={styles.input}
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                  />
                  <span className={styles.fieldHint}>URL: /{slug || "..."}</span>
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>Assigned UnitAdmin Email</label>
                  <input
                    className={styles.input}
                    type="email"
                    value={unitAdminEmail}
                    onChange={(e) => setUnitAdminEmail(e.target.value)}
                  />
                </div>
                <div className={styles.fieldGroup}>
                  <label className={styles.fieldLabel}>UnitAdmin Display Name</label>
                  <input
                    className={styles.input}
                    value={unitAdminName}
                    onChange={(e) => setUnitAdminName(e.target.value)}
                  />
                </div>
                <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                  <label className={styles.checkboxRow}>
                    <input
                      type="checkbox"
                      checked={activateUnit}
                      onChange={(e) => setActivateUnit(e.target.checked)}
                    />
                    Activate unit immediately upon approval (APPROVED → ACTIVE)
                  </label>
                </div>
                <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                  <label className={styles.fieldLabel}>Review Notes (Optional)</label>
                  <textarea
                    className={styles.textarea}
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                  />
                </div>
                <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                  <label className={styles.fieldLabel}>Rejection Reason (Required if rejecting)</label>
                  <input
                    className={styles.input}
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="Reason for rejecting this application..."
                  />
                </div>
              </div>
            )}

            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setReviewing(null)}
                disabled={busy}
              >
                Close
              </button>

              {reviewing.status === "SUBMITTED" && (
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => submitReviewAction("MARK_UNDER_REVIEW")}
                  disabled={busy}
                >
                  Mark Under Review
                </button>
              )}

              {(reviewing.status === "SUBMITTED" || reviewing.status === "UNDER_REVIEW") && (
                <>
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    onClick={() => submitReviewAction("REJECT")}
                    disabled={busy}
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => submitReviewAction("APPROVE")}
                    disabled={busy}
                  >
                    {activateUnit ? "Approve & Activate Unit" : "Approve Unit"}
                  </button>
                </>
              )}

              {reviewing.status === "APPROVED" && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => submitReviewAction("ACTIVATE")}
                  disabled={busy}
                >
                  Activate Unit
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
