"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Ban,
  CheckCircle2,
  Eye,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import type {
  VmvSeekerAdminDto,
  VmvSeekerRegistrationSource,
  VmvSeekerStatus,
} from "@/types/vmv-seeker";
import styles from "./RegisteredSeekersPanel.module.css";

interface RegisteredSeekersPanelProps {
  apiBasePath: string;
  unitDisplayName: string;
  onCountChange?: (count: number) => void;
}

function formatStatusLabel(status: VmvSeekerStatus): string {
  if (status === "PENDING_IDENTITY") return "Pending Identity";
  if (status === "SUSPENDED") return "Suspended";
  return "Active";
}

function formatSourceLabel(source: VmvSeekerRegistrationSource): string {
  return source === "UNIT_ADMIN_CREATED" ? "UnitAdmin-Created" : "Self-Registered";
}

export function RegisteredSeekersPanel({
  apiBasePath,
  unitDisplayName,
  onCountChange,
}: RegisteredSeekersPanelProps) {
  const [seekers, setSeekers] = useState<VmvSeekerAdminDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createEmail, setCreateEmail] = useState("");
  const [createDisplayName, setCreateDisplayName] = useState("");
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);

  // Detail modal
  const [viewingSeeker, setViewingSeeker] = useState<VmvSeekerAdminDto | null>(null);

  // Suspend / reactivate modal
  const [statusActionTarget, setStatusActionTarget] = useState<{
    seeker: VmvSeekerAdminDto;
    action: "SUSPEND" | "REACTIVATE";
  } | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [statusError, setStatusError] = useState("");
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const endpointBase = `${apiBasePath}/admin/seeker-registrations`;

  const fetchSeekers = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (sourceFilter) params.set("source", sourceFilter);
      const qs = params.toString();
      const res = await fetch(qs ? `${endpointBase}?${qs}` : endpointBase);
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        seekers?: VmvSeekerAdminDto[];
      };
      if (!res.ok) {
        throw new Error(data.error || "Failed to load registered Seekers.");
      }
      const list = data.seekers || [];
      setSeekers(list);
      if (!searchQuery.trim() && !statusFilter && !sourceFilter && onCountChange) {
        onCountChange(list.length);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load registered Seekers.");
    } finally {
      setLoading(false);
    }
  }, [endpointBase, onCountChange, searchQuery, sourceFilter, statusFilter]);

  useEffect(() => {
    fetchSeekers();
  }, [fetchSeekers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError("");
    try {
      const res = await fetch(endpointBase, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: createEmail.trim(),
          ...(createDisplayName.trim() ? { displayName: createDisplayName.trim() } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        seeker?: VmvSeekerAdminDto;
      };
      if (!res.ok) {
        setCreateError(data.error || "Failed to create Seeker registration.");
        return;
      }
      setShowCreateModal(false);
      setCreateEmail("");
      setCreateDisplayName("");
      await fetchSeekers();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Network error while creating Seeker."
      );
    } finally {
      setCreating(false);
    }
  };

  const handleStatusSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusActionTarget) return;
    setUpdatingStatus(true);
    setStatusError("");
    try {
      const res = await fetch(
        `${endpointBase}/${encodeURIComponent(statusActionTarget.seeker.seekerId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: statusActionTarget.action,
            ...(statusReason.trim() ? { reason: statusReason.trim() } : {}),
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        seeker?: VmvSeekerAdminDto;
      };
      if (!res.ok) {
        setStatusError(data.error || "Failed to update Seeker status.");
        return;
      }
      if (viewingSeeker && data.seeker && viewingSeeker.seekerId === data.seeker.seekerId) {
        setViewingSeeker(data.seeker);
      }
      setStatusActionTarget(null);
      setStatusReason("");
      await fetchSeekers();
    } catch (err) {
      setStatusError(
        err instanceof Error ? err.message : "Network error while updating status."
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className={styles.panel}>
      <div className={styles.toolbar}>
        <div className={styles.searchBox}>
          <Search size={16} color="var(--muted-foreground)" aria-hidden="true" />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search by Seeker email or name..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search registered Seekers by email or name"
          />
        </div>

        <div className={styles.filterGroup}>
          <select
            className={styles.filterSelect}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by registration status"
          >
            <option value="">All Statuses</option>
            <option value="PENDING_IDENTITY">Pending Identity</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
          </select>

          <select
            className={styles.filterSelect}
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Filter by registration source"
          >
            <option value="">All Sources</option>
            <option value="SELF_REGISTERED">Self-Registered</option>
            <option value="UNIT_ADMIN_CREATED">UnitAdmin-Created</option>
          </select>

          <button
            type="button"
            className={styles.iconBtn}
            title="Refresh registered Seekers"
            onClick={fetchSeekers}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>

          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              setCreateEmail("");
              setCreateDisplayName("");
              setCreateError("");
              setShowCreateModal(true);
            }}
          >
            <Plus size={15} aria-hidden="true" />
            Create Seeker
          </button>
        </div>
      </div>

      {error && <div className={styles.errorBanner}>{error}</div>}

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Email &amp; Name</th>
              <th>Status</th>
              <th>Source</th>
              <th>Identity Link</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={6} className={styles.emptyCell}>
                  Loading registered Seekers...
                </td>
              </tr>
            ) : seekers.length === 0 ? (
              <tr>
                <td colSpan={6} className={styles.emptyCell}>
                  No Seeker registrations found for {unitDisplayName}.
                </td>
              </tr>
            ) : (
              seekers.map((item) => (
                <tr key={item.seekerId}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.email}</div>
                    {item.displayName && (
                      <div className={styles.mutedText}>{item.displayName}</div>
                    )}
                    <div className={styles.mono}>{item.seekerId}</div>
                  </td>
                  <td>
                    <span
                      className={`${styles.badge} ${
                        item.status === "ACTIVE"
                          ? styles.badgeActive
                          : item.status === "SUSPENDED"
                            ? styles.badgeSuspended
                            : styles.badgePending
                      }`}
                    >
                      {formatStatusLabel(item.status)}
                    </span>
                  </td>
                  <td>
                    <span className={styles.sourcePill}>
                      {formatSourceLabel(item.registrationSource)}
                    </span>
                  </td>
                  <td>
                    {item.identityLinked && item.yvUserId ? (
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.8rem" }}>Linked</div>
                        <div className={styles.mono}>{item.yvUserId}</div>
                      </div>
                    ) : (
                      <span className={styles.mutedText}>Awaiting verified sign-in</span>
                    )}
                  </td>
                  <td>
                    <div>{new Date(item.createdAt).toLocaleDateString()}</div>
                    {item.lastLoginAt && (
                      <div className={styles.mutedText}>
                        Last login: {new Date(item.lastLoginAt).toLocaleDateString()}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className={styles.actionsCell}>
                      <button
                        type="button"
                        className={styles.iconBtn}
                        title="View Seeker details"
                        onClick={() => setViewingSeeker(item)}
                      >
                        <Eye size={15} aria-hidden="true" />
                      </button>
                      {item.status === "SUSPENDED" ? (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => {
                            setStatusReason("");
                            setStatusError("");
                            setStatusActionTarget({ seeker: item, action: "REACTIVATE" });
                          }}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          Reactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => {
                            setStatusReason("");
                            setStatusError("");
                            setStatusActionTarget({ seeker: item, action: "SUSPEND" });
                          }}
                        >
                          <Ban size={14} aria-hidden="true" />
                          Suspend
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showCreateModal && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} role="dialog" aria-modal="true">
            <h2 className={styles.modalTitle}>Create Seeker Registration</h2>
            <p className={styles.modalSubtitle}>
              Pre-register a Seeker for <strong>{unitDisplayName}</strong>. The record remains{" "}
              <code>PENDING_IDENTITY</code> with no authenticated identity until the user signs
              in via Yet Vast Auth using the exact verified email address.
            </p>
            <form onSubmit={handleCreate}>
              <div className={styles.formGroup}>
                <label htmlFor="create-seeker-email" className={styles.label}>
                  Seeker Email Address *
                </label>
                <input
                  id="create-seeker-email"
                  type="email"
                  required
                  className={styles.input}
                  placeholder="seeker@example.com"
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                />
              </div>
              <div className={styles.formGroup}>
                <label htmlFor="create-seeker-name" className={styles.label}>
                  Display Name (Optional)
                </label>
                <input
                  id="create-seeker-name"
                  type="text"
                  maxLength={120}
                  className={styles.input}
                  placeholder="Optional reference name"
                  value={createDisplayName}
                  onChange={(e) => setCreateDisplayName(e.target.value)}
                />
              </div>
              {createError && <div className={styles.errorBanner}>{createError}</div>}
              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={creating}
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.primaryBtn} disabled={creating}>
                  {creating ? "Creating..." : "Create Seeker"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {viewingSeeker && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} role="dialog" aria-modal="true">
            <h2 className={styles.modalTitle}>Seeker Registration Details</h2>
            <p className={styles.modalSubtitle}>
              Internal registration record for <strong>{unitDisplayName}</strong>.
            </p>
            <div className={styles.detailGrid}>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Seeker ID</span>
                <span className={`${styles.detailValue} ${styles.mono}`}>
                  {viewingSeeker.seekerId}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Status</span>
                <span className={styles.detailValue}>
                  {formatStatusLabel(viewingSeeker.status)}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Email</span>
                <span className={styles.detailValue}>{viewingSeeker.email}</span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Display Name</span>
                <span className={styles.detailValue}>{viewingSeeker.displayName || "—"}</span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Verified Yet Vast ID</span>
                <span className={`${styles.detailValue} ${styles.mono}`}>
                  {viewingSeeker.yvUserId || "Pending verification"}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Registration Source</span>
                <span className={styles.detailValue}>
                  {formatSourceLabel(viewingSeeker.registrationSource)}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Unit</span>
                <span className={styles.detailValue}>
                  {viewingSeeker.unitId} (/{viewingSeeker.unitSlug})
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Created By</span>
                <span className={`${styles.detailValue} ${styles.mono}`}>
                  {viewingSeeker.createdByYvUserId}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Created At</span>
                <span className={styles.detailValue}>
                  {new Date(viewingSeeker.createdAt).toLocaleString()}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Linked At</span>
                <span className={styles.detailValue}>
                  {viewingSeeker.linkedAt
                    ? new Date(viewingSeeker.linkedAt).toLocaleString()
                    : "Not yet linked"}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Last Login At</span>
                <span className={styles.detailValue}>
                  {viewingSeeker.lastLoginAt
                    ? new Date(viewingSeeker.lastLoginAt).toLocaleString()
                    : "Never"}
                </span>
              </div>
              <div className={styles.detailBox}>
                <span className={styles.detailLabel}>Updated At</span>
                <span className={styles.detailValue}>
                  {new Date(viewingSeeker.updatedAt).toLocaleString()}
                </span>
              </div>
            </div>
            {viewingSeeker.suspensionReason && (
              <div className={styles.detailBox} style={{ marginBottom: "1rem" }}>
                <span className={styles.detailLabel}>Suspension Reason</span>
                <span className={styles.detailValue}>{viewingSeeker.suspensionReason}</span>
              </div>
            )}
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => setViewingSeeker(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {statusActionTarget && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} role="dialog" aria-modal="true">
            <h2 className={styles.modalTitle}>
              {statusActionTarget.action === "SUSPEND"
                ? "Suspend Seeker Registration"
                : "Reactivate Seeker Registration"}
            </h2>
            <p className={styles.modalSubtitle}>
              Target: <strong>{statusActionTarget.seeker.email}</strong> (
              <code>{statusActionTarget.seeker.seekerId}</code>).{" "}
              {statusActionTarget.action === "REACTIVATE" &&
                !statusActionTarget.seeker.identityLinked &&
                "Because no Yet Vast identity is linked yet, this registration will return to Pending Identity."}
            </p>
            <form onSubmit={handleStatusSubmit}>
              <div className={styles.formGroup}>
                <label htmlFor="status-reason" className={styles.label}>
                  Reason (Optional)
                </label>
                <textarea
                  id="status-reason"
                  className={styles.textarea}
                  placeholder="Optional administrative note..."
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                />
              </div>
              {statusError && <div className={styles.errorBanner}>{statusError}</div>}
              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={updatingStatus}
                  onClick={() => setStatusActionTarget(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.primaryBtn}
                  disabled={updatingStatus}
                >
                  {updatingStatus
                    ? "Saving..."
                    : statusActionTarget.action === "SUSPEND"
                      ? "Confirm Suspend"
                      : "Confirm Reactivate"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
