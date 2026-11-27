"use client";

import { useEffect, useState, useCallback } from "react";
import { AdminStats, CreationSource, ProfileRecord, ProfileStatus } from "@/types/profile";
import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { VastSessionUser } from "@/types/user";
import { ProfileForm } from "@/components/profile/ProfileForm";
import styles from "./AdminDashboard.module.css";
import {
  CheckCircle,
  Clock,
  Edit2,
  Eye,
  FileCheck,
  FileText,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from "lucide-react";

interface AdminDashboardProps {
  currentUser: VastSessionUser;
  initialStats?: AdminStats | null;
}

export function AdminDashboard({ currentUser, initialStats }: AdminDashboardProps) {
  const [stats, setStats] = useState<AdminStats | null>(initialStats || null);
  const [profiles, setProfiles] = useState<ProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters & Pagination State
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [sourceFilter, setSourceFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Modal States
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ProfileRecord | null>(null);
  const [viewingProfile, setViewingProfile] = useState<ProfileRecord | null>(null);
  const [moderatingProfile, setModeratingProfile] = useState<ProfileRecord | null>(null);

  // Moderation form state
  const [modTargetStatus, setModTargetStatus] = useState<ProfileStatus>("VERIFIED");
  const [modReason, setModReason] = useState("");
  const [isSubmittingMod, setIsSubmittingMod] = useState(false);

  // Active Tab: Profiles vs Submissions
  const [activeTab, setActiveTab] = useState<"profiles" | "submissions">("profiles");

  // Document Submissions State
  const [submissions, setSubmissions] = useState<DocumentSubmissionRecord[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<{ id: string; isRead: boolean }[]>([]);
  const [subStatusFilter, setSubStatusFilter] = useState<string>("");
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [reviewingSubmission, setReviewingSubmission] = useState<DocumentSubmissionRecord | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  // Fetch Dashboard Stats
  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/stats");
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch (err) {
      console.error("Failed to load admin stats:", err);
    }
  }, []);

  // Fetch Profiles with filters & pagination
  const fetchProfiles = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (sourceFilter) params.set("creationSource", sourceFilter);
      if (searchQuery.trim()) params.set("search", searchQuery.trim());
      params.set("page", page.toString());
      params.set("limit", "10");

      const res = await fetch(`/api/admin/profiles?${params.toString()}`);
      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "Failed to load profiles");
      }

      const data = await res.json();
      setProfiles(data.profiles || []);
      setTotalPages(data.totalPages || 1);
      setTotalCount(data.total || 0);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sourceFilter, searchQuery, page]);

  // Fetch Document Submissions
  const fetchSubmissions = useCallback(async () => {
    setLoadingSubmissions(true);
    try {
      const url = subStatusFilter
        ? `/api/admin/submissions?status=${subStatusFilter}`
        : "/api/admin/submissions";
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setSubmissions(data.submissions || []);
      }
    } catch (err) {
      console.error("Failed to load submissions:", err);
    } finally {
      setLoadingSubmissions(false);
    }
  }, [subStatusFilter]);

  const fetchAdminNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/notifications");
      if (res.ok) {
        const data = await res.json();
        setAdminNotifications(data.notifications || []);
      }
    } catch (err) {
      console.warn("Failed to load admin notifications:", err);
    }
  }, []);

  useEffect(() => {
    fetchStats();
    fetchProfiles();
    fetchSubmissions();
    fetchAdminNotifications();
  }, [fetchStats, fetchProfiles, fetchSubmissions, fetchAdminNotifications]);

  // Handle Review Action (Approve or Reject)
  const handleReviewAction = async (action: "APPROVE" | "REJECT") => {
    if (!reviewingSubmission) return;
    setIsSubmittingReview(true);
    try {
      const res = await fetch("/api/admin/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: reviewingSubmission.submissionId,
          action,
          remarks: reviewRemarks.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Review action failed");
      }

      setReviewingSubmission(null);
      setReviewRemarks("");
      fetchStats();
      fetchProfiles();
      fetchSubmissions();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setIsSubmittingReview(false);
    }
  };

  // Handle Quick Moderation (Verify or Ignore)
  const handleQuickModerate = async (profileId: string, action: "VERIFY" | "IGNORE") => {
    try {
      const res = await fetch("/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId, action }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Moderation action failed");
      }
      fetchStats();
      fetchProfiles();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  // Submit Detailed Moderation Modal
  const handleSubmitModeration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moderatingProfile) return;

    setIsSubmittingMod(true);
    try {
      const res = await fetch("/api/admin/moderation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileId: moderatingProfile.profileId,
          action: "STATUS_CHANGE",
          newStatus: modTargetStatus,
          reason: modReason.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Status update failed");
      }

      setModeratingProfile(null);
      setModReason("");
      fetchStats();
      fetchProfiles();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setIsSubmittingMod(false);
    }
  };

  // Handle Profile Deletion
  const handleDelete = async (profile: ProfileRecord) => {
    if (!confirm(`Are you sure you want to delete profile ${profile.profileId} (${profile.name})?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/profiles/${profile.profileId}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to delete profile");
      }
      fetchStats();
      fetchProfiles();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  return (
    <div className={styles.dashboardContainer}>
      {/* Header Area */}
      <div className={styles.headerArea}>
        <div className={styles.titleArea}>
          <h1>Admin Moderation Dashboard</h1>
          <p>Review, verify, manage, and moderate all candidate bio-data profiles across VastAlliance.</p>
        </div>

        <button
          className={styles.addProfileButton}
          onClick={() => setShowAddModal(true)}
        >
          <Plus size={18} /> Add Profile (Admin)
        </button>
      </div>

      {/* Overview Stats Cards */}
      {stats && (
        <div className={styles.statsGrid}>
          <div className={styles.statCard}>
            <span className={styles.statValue}>{stats.totalProfiles}</span>
            <span className={styles.statLabel}>Total Profiles</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue} style={{ color: "var(--warning)" }}>
              {stats.pendingProfiles}
            </span>
            <span className={styles.statLabel}>Pending Review</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue} style={{ color: "var(--success)" }}>
              {stats.verifiedProfiles}
            </span>
            <span className={styles.statLabel}>Verified</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue} style={{ color: "var(--destructive)" }}>
              {stats.ignoredProfiles}
            </span>
            <span className={styles.statLabel}>Ignored</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue} style={{ color: "var(--primary)" }}>
              {stats.addedByAdmin}
            </span>
            <span className={styles.statLabel}>Added by Admin</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {stats.addedBySeeker}
            </span>
            <span className={styles.statLabel}>Match Seekers</span>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className={styles.tabNav}>
        <button
          className={`${styles.tabBtn} ${activeTab === "profiles" ? styles.activeTabBtn : ""}`}
          onClick={() => setActiveTab("profiles")}
        >
          Candidate Profiles
          <span className={`${styles.tabBadge} ${activeTab === "profiles" ? styles.activeTabBadge : ""}`}>
            {stats?.totalProfiles || 0}
          </span>
        </button>
        <button
          className={`${styles.tabBtn} ${activeTab === "submissions" ? styles.activeTabBtn : ""}`}
          onClick={() => setActiveTab("submissions")}
        >
          Document Submissions
          <span className={`${styles.tabBadge} ${activeTab === "submissions" ? styles.activeTabBadge : ""}`}>
            {submissions.filter((s) => s.status === "PENDING_REVIEW").length} pending
          </span>
          {adminNotifications.filter((n) => !n.isRead).length > 0 && (
            <span
              style={{
                marginLeft: "0.4rem",
                padding: "0.15rem 0.45rem",
                borderRadius: "9999px",
                fontSize: "0.75rem",
                backgroundColor: "var(--destructive)",
                color: "white",
                fontWeight: 700,
              }}
            >
              {adminNotifications.filter((n) => !n.isRead).length} new
            </span>
          )}
        </button>
      </div>

      {activeTab === "profiles" && (
        <>
          {/* Filters and Search Toolbar */}
          <div className={styles.toolbar}>
        <div className={styles.searchBox}>
          <Search size={18} color="var(--muted-foreground)" />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search by candidate name or profile ID..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <div className={styles.filterGroup}>
          <select
            className={styles.filterSelect}
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="VERIFIED">Verified</option>
            <option value="IGNORED">Ignored</option>
          </select>

          <select
            className={styles.filterSelect}
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Creation Sources</option>
            <option value="ADMIN">Added by Admin</option>
            <option value="MATCH_SEEKER">Added by Match Seeker</option>
          </select>

          <button
            className={styles.iconBtn}
            title="Refresh list"
            onClick={() => {
              fetchStats();
              fetchProfiles();
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {error && (
        <div style={{ color: "var(--destructive)", padding: "1rem", marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      {/* Profiles Table */}
      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Profile ID</th>
              <th>Name</th>
              <th>Source</th>
              <th>Created</th>
              <th>Status</th>
              <th>Tags</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "2rem" }}>
                  Loading profiles...
                </td>
              </tr>
            ) : profiles.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "2.5rem" }}>
                  No profiles found matching your criteria.
                </td>
              </tr>
            ) : (
              profiles.map((p) => (
                <tr key={p.profileId}>
                  <td>
                    <span className={styles.profileIdText}>{p.profileId}</span>
                  </td>
                  <td style={{ fontWeight: 600 }}>{p.name}</td>
                  <td>
                    <span style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                      {p.creationSource === "ADMIN" ? "Admin" : "Seeker"}
                    </span>
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>
                    {new Date(p.createdAt).toLocaleDateString()}
                  </td>
                  <td>
                    <span
                      className={`${styles.badge} ${
                        p.status === "VERIFIED"
                          ? styles.badgeVerified
                          : p.status === "IGNORED"
                          ? styles.badgeIgnored
                          : styles.badgePending
                      }`}
                    >
                      {p.status}
                    </span>
                  </td>
                  <td>
                    <div className={styles.tagsCell}>
                      {p.tags.includes("Verified by Admin") && (
                        <span className={`${styles.tagPill} ${styles.tagVerified}`}>
                          Verified
                        </span>
                      )}
                      {p.tags.includes("Added by Admin") && (
                        <span className={`${styles.tagPill} ${styles.tagAdmin}`}>
                          Admin
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className={styles.actionButtons}>
                      {/* View Details */}
                      <button
                        className={styles.iconBtn}
                        title="View Full Profile"
                        onClick={() => setViewingProfile(p)}
                      >
                        <Eye size={15} />
                      </button>

                      {/* Edit Profile */}
                      <button
                        className={styles.iconBtn}
                        title="Edit Profile"
                        onClick={() => setEditingProfile(p)}
                      >
                        <Edit2 size={15} />
                      </button>

                      {/* Quick Verify */}
                      {p.status !== "VERIFIED" && (
                        <button
                          className={`${styles.iconBtn} ${styles.iconBtnVerify}`}
                          title="Verify Profile"
                          onClick={() => handleQuickModerate(p.profileId, "VERIFY")}
                        >
                          <CheckCircle size={15} />
                        </button>
                      )}

                      {/* Quick Ignore */}
                      {p.status !== "IGNORED" && (
                        <button
                          className={`${styles.iconBtn} ${styles.iconBtnIgnore}`}
                          title="Ignore Profile"
                          onClick={() => handleQuickModerate(p.profileId, "IGNORE")}
                        >
                          <XCircle size={15} />
                        </button>
                      )}

                      {/* Detailed Moderation / Change Status */}
                      <button
                        className={styles.iconBtn}
                        title="Moderation Controls & Audit History"
                        onClick={() => {
                          setModeratingProfile(p);
                          setModTargetStatus(p.status);
                          setModReason("");
                        }}
                      >
                        <SlidersHorizontal size={15} />
                      </button>

                      {/* Delete */}
                      <button
                        className={styles.iconBtn}
                        title="Delete Profile"
                        onClick={() => handleDelete(p)}
                      >
                        <Trash2 size={15} color="var(--destructive)" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Controls */}
      <div className={styles.pagination}>
        <span className={styles.pageInfo}>
          Showing {profiles.length} of {totalCount} profiles (Page {page} of {totalPages})
        </span>

        <div className={styles.pageControls}>
          <button
            className={styles.pageBtn}
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Previous
          </button>
          <button
            className={styles.pageBtn}
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </button>
        </div>
      </div>
    </>
  )}

  {/* Document Submissions View */}
  {activeTab === "submissions" && (
    <>
      <div className={styles.toolbar}>
        <div className={styles.filterGroup}>
          <select
            className={styles.filterSelect}
            value={subStatusFilter}
            onChange={(e) => setSubStatusFilter(e.target.value)}
          >
            <option value="">All Submission Statuses</option>
            <option value="PENDING_REVIEW">Pending Review</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>

          <button
            className={styles.iconBtn}
            title="Refresh submissions"
            onClick={fetchSubmissions}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Submission ID</th>
              <th>Submitted</th>
              <th>Subject Name</th>
              <th>Submitting User</th>
              <th>Source File</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loadingSubmissions ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "2rem" }}>
                  Loading submissions...
                </td>
              </tr>
            ) : submissions.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "2.5rem" }}>
                  No document submissions found.
                </td>
              </tr>
            ) : (
              submissions.map((sub) => (
                <tr key={sub.submissionId}>
                  <td>
                    <span className={styles.profileIdText}>{sub.submissionId}</span>
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>
                    {new Date(sub.submittedAt).toLocaleDateString()}
                  </td>
                  <td style={{ fontWeight: 600 }}>{sub.biodata.fullName}</td>
                  <td>
                    <span style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                      {sub.userDisplayName || sub.userId}
                    </span>
                  </td>
                  <td>
                    <span style={{ fontSize: "0.8rem" }}>
                      {sub.documentFileName} ({(sub.documentFileSize / 1024).toFixed(1)} KB)
                    </span>
                  </td>
                  <td>
                    <span
                      className={`${styles.badge} ${
                        sub.status === "APPROVED"
                          ? styles.badgeVerified
                          : sub.status === "REJECTED"
                          ? styles.badgeIgnored
                          : styles.badgePending
                      }`}
                    >
                      {sub.status === "PENDING_REVIEW" ? "Pending Review" : sub.status}
                    </span>
                  </td>
                  <td>
                    <button
                      className={styles.secondaryBtn}
                      style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }}
                      onClick={() => {
                        setReviewingSubmission(sub);
                        setReviewRemarks(sub.reviewRemarks || "");
                      }}
                    >
                      <Eye size={14} style={{ marginRight: "4px" }} /> Review
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  )}

      {/* Add Profile Modal */}
      {showAddModal && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} style={{ maxWidth: "800px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h2 className={styles.modalTitle}>Add Profile as Admin</h2>
              <button
                className={styles.secondaryBtn}
                style={{ padding: "0.3rem 0.6rem" }}
                onClick={() => setShowAddModal(false)}
              >
                Close
              </button>
            </div>
            <ProfileForm
              currentUser={currentUser}
              isAdminCreatingForOther={true}
              onSuccess={() => {
                setShowAddModal(false);
                fetchStats();
                fetchProfiles();
              }}
            />
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editingProfile && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} style={{ maxWidth: "800px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
              <h2 className={styles.modalTitle}>Edit Profile: {editingProfile.profileId}</h2>
              <button
                className={styles.secondaryBtn}
                style={{ padding: "0.3rem 0.6rem" }}
                onClick={() => setEditingProfile(null)}
              >
                Close
              </button>
            </div>
            <ProfileForm
              initialProfile={editingProfile}
              currentUser={currentUser}
              onSuccess={() => {
                setEditingProfile(null);
                fetchStats();
                fetchProfiles();
              }}
              onDeleteSuccess={() => {
                setEditingProfile(null);
                fetchStats();
                fetchProfiles();
              }}
            />
          </div>
        </div>
      )}

      {/* View Profile Read-Only Modal */}
      {viewingProfile && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <h2 className={styles.modalTitle}>{viewingProfile.name}</h2>
            <p className={styles.modalSubtitle}>Profile ID: {viewingProfile.profileId}</p>

            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
              <span
                className={`${styles.badge} ${
                  viewingProfile.status === "VERIFIED"
                    ? styles.badgeVerified
                    : viewingProfile.status === "IGNORED"
                    ? styles.badgeIgnored
                    : styles.badgePending
                }`}
              >
                {viewingProfile.status}
              </span>
              {viewingProfile.tags.map((t) => (
                <span key={t} className={`${styles.tagPill} ${styles.tagAdmin}`}>
                  {t}
                </span>
              ))}
            </div>

            <h4 style={{ margin: "1rem 0 0.5rem 0", fontSize: "0.95rem" }}>Bio-Data Details</h4>
            {viewingProfile.details.length === 0 ? (
              <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem" }}>No details entered.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginBottom: "1.5rem" }}>
                {viewingProfile.details.map((d) => (
                  <div
                    key={d.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "0.5rem 0.75rem",
                      backgroundColor: "var(--secondary)",
                      borderRadius: "var(--radius-sm)",
                    }}
                  >
                    <span style={{ fontWeight: 600, fontSize: "0.85rem" }}>{d.label}:</span>
                    <span style={{ fontSize: "0.85rem" }}>{d.value}</span>
                  </div>
                ))}
              </div>
            )}

            <div className={styles.modalActions}>
              <button className={styles.secondaryBtn} onClick={() => setViewingProfile(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Detailed Moderation / Audit Modal */}
      {moderatingProfile && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent}>
            <h2 className={styles.modalTitle}>Moderate Profile</h2>
            <p className={styles.modalSubtitle}>
              Candidate: <strong>{moderatingProfile.name}</strong> ({moderatingProfile.profileId})
            </p>

            <form onSubmit={handleSubmitModeration}>
              <div className={styles.modalFormGroup}>
                <label className={styles.modalLabel}>Change Moderation Status</label>
                <select
                  className={styles.modalSelect}
                  value={modTargetStatus}
                  onChange={(e) => setModTargetStatus(e.target.value as ProfileStatus)}
                >
                  <option value="PENDING">PENDING</option>
                  <option value="VERIFIED">VERIFIED (Sets &ldquo;Verified by Admin&rdquo; tag)</option>
                  <option value="IGNORED">IGNORED (Removes &ldquo;Verified by Admin&rdquo; tag)</option>
                </select>
              </div>

              <div className={styles.modalFormGroup}>
                <label className={styles.modalLabel}>Reason / Audit Note (Optional)</label>
                <textarea
                  className={styles.modalTextarea}
                  placeholder="Explain why this status was changed or verified..."
                  value={modReason}
                  onChange={(e) => setModReason(e.target.value)}
                />
              </div>

              {/* Moderation Audit History */}
              <div className={styles.auditHistoryArea}>
                <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Moderation Audit Trail</h4>
                {moderatingProfile.moderationHistory.length === 0 ? (
                  <p style={{ fontSize: "0.8rem", color: "var(--muted-foreground)", margin: 0 }}>
                    No prior moderation actions recorded.
                  </p>
                ) : (
                  <div>
                    {moderatingProfile.moderationHistory.map((item, idx) => (
                      <div key={idx} className={styles.auditItem}>
                        <div className={styles.auditMeta}>
                          <span>
                            {item.action}: {item.fromStatus} → {item.toStatus}
                          </span>
                          <span style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                            {new Date(item.timestamp).toLocaleString()}
                          </span>
                        </div>
                        <div>
                          by <strong>{item.actorDisplayName || item.actorId}</strong>
                        </div>
                        {item.reason && (
                          <div style={{ marginTop: "0.2rem", fontStyle: "italic" }}>
                            &ldquo;{item.reason}&rdquo;
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className={styles.modalActions}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={isSubmittingMod}
                  onClick={() => setModeratingProfile(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={styles.primaryBtn}
                  disabled={isSubmittingMod}
                >
                  {isSubmittingMod ? "Updating..." : "Save Status"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Review Submission Modal */}
      {reviewingSubmission && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} style={{ maxWidth: "800px" }}>
            <h2 className={styles.modalTitle}>Review Document Submission</h2>
            <p className={styles.modalSubtitle}>
              Submission: <strong>{reviewingSubmission.submissionId}</strong> • Candidate:{" "}
              <strong>{reviewingSubmission.biodata.fullName}</strong>
            </p>

            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
              <span
                className={`${styles.badge} ${
                  reviewingSubmission.status === "APPROVED"
                    ? styles.badgeVerified
                    : reviewingSubmission.status === "REJECTED"
                    ? styles.badgeIgnored
                    : styles.badgePending
                }`}
              >
                {reviewingSubmission.status}
              </span>
              <span style={{ fontSize: "0.8rem", color: "var(--muted-foreground)", alignSelf: "center" }}>
                Source: {reviewingSubmission.documentFileName} (Private Document)
              </span>
            </div>

            <div
              style={{
                maxHeight: "350px",
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "1rem",
                marginBottom: "1.5rem",
              }}
            >
              <div>
                <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Personal Information</h4>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "0.5rem",
                    fontSize: "0.85rem",
                  }}
                >
                  <div>
                    <strong>DOB:</strong> {reviewingSubmission.biodata.personalInfo.dateOfBirth || "N/A"}
                  </div>
                  <div>
                    <strong>Birth Time:</strong> {reviewingSubmission.biodata.personalInfo.birthTime || "N/A"}
                  </div>
                  <div>
                    <strong>Birthplace:</strong> {reviewingSubmission.biodata.personalInfo.birthPlace || "N/A"}
                  </div>
                  <div>
                    <strong>Age:</strong> {reviewingSubmission.biodata.personalInfo.age || "N/A"}
                  </div>
                  <div>
                    <strong>Gender:</strong> {reviewingSubmission.biodata.personalInfo.gender || "N/A"}
                  </div>
                  <div>
                    <strong>Height:</strong> {reviewingSubmission.biodata.personalInfo.height || "N/A"}
                  </div>
                  <div>
                    <strong>Complexion:</strong> {reviewingSubmission.biodata.personalInfo.complexion || "N/A"}
                  </div>
                  <div>
                    <strong>Marital Status:</strong>{" "}
                    {reviewingSubmission.biodata.personalInfo.maritalStatus || "N/A"}
                  </div>
                  <div>
                    <strong>Religion/Community:</strong>{" "}
                    {reviewingSubmission.biodata.personalInfo.religion || "N/A"}{" "}
                    {reviewingSubmission.biodata.personalInfo.community
                      ? `(${reviewingSubmission.biodata.personalInfo.community})`
                      : ""}
                  </div>
                  <div>
                    <strong>Nationality:</strong> {reviewingSubmission.biodata.personalInfo.nationality || "N/A"}
                  </div>
                  <div>
                    <strong>Salary:</strong> {reviewingSubmission.biodata.personalInfo.salary || "N/A"}
                  </div>
                  <div>
                    <strong>Phone:</strong>{" "}
                    {reviewingSubmission.biodata.personalInfo.phones?.length
                      ? reviewingSubmission.biodata.personalInfo.phones.join(", ")
                      : reviewingSubmission.biodata.personalInfo.phone || "N/A"}
                  </div>
                  <div>
                    <strong>Email:</strong> {reviewingSubmission.biodata.personalInfo.email || "N/A"}
                  </div>
                  <div>
                    <strong>Location:</strong> {reviewingSubmission.biodata.personalInfo.location || "N/A"}
                  </div>
                  <div>
                    <strong>Native Place:</strong>{" "}
                    {reviewingSubmission.biodata.personalInfo.nativePlace || "N/A"}
                  </div>
                  <div style={{ gridColumn: "1 / -1" }}>
                    <strong>Address:</strong> {reviewingSubmission.biodata.personalInfo.address || "N/A"}
                  </div>
                </div>

                {reviewingSubmission.documentStoragePath && (
                  <div style={{ marginTop: "0.75rem", paddingTop: "0.5rem", borderTop: "1px dashed var(--border)" }}>
                    <a
                      href={`/api/submissions/${reviewingSubmission.submissionId}/document`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.4rem",
                        fontSize: "0.85rem",
                        color: "var(--primary)",
                        textDecoration: "underline",
                        fontWeight: 600,
                      }}
                    >
                      <FileText size={15} />
                      View Stored Document ({reviewingSubmission.documentFileName})
                    </a>
                  </div>
                )}
              </div>

              {reviewingSubmission.biodata.education.length > 0 && (
                <div>
                  <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Education Qualifications</h4>
                  {reviewingSubmission.biodata.education.map((edu, idx) => (
                    <div key={idx} style={{ fontSize: "0.85rem", padding: "0.25rem 0" }}>
                      • <strong>{edu.qualification}</strong>{" "}
                      {edu.specialization ? `in ${edu.specialization}` : ""}{" "}
                      {edu.institution ? `from ${edu.institution}` : ""}{" "}
                      {edu.graduationYear ? `(${edu.graduationYear})` : ""}
                    </div>
                  ))}
                </div>
              )}

              {reviewingSubmission.biodata.employment.length > 0 && (
                <div>
                  <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Employment History</h4>
                  {reviewingSubmission.biodata.employment.map((emp, idx) => (
                    <div key={idx} style={{ fontSize: "0.85rem", padding: "0.25rem 0" }}>
                      • <strong>{emp.designation}</strong>{" "}
                      {emp.employer ? `at ${emp.employer}` : ""}{" "}
                      {emp.location ? `— ${emp.location}` : ""}{" "}
                      {emp.duration ? `(${emp.duration})` : ""}
                    </div>
                  ))}
                </div>
              )}

              {(reviewingSubmission.biodata.familyDetails?.length ||
                reviewingSubmission.biodata.personalInfo.familyBackground) && (
                <div>
                  <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Family Background</h4>
                  {reviewingSubmission.biodata.familyDetails?.map((fam, idx) => (
                    <div key={idx} style={{ fontSize: "0.85rem", padding: "0.2rem 0" }}>
                      • <strong>{fam.label}:</strong> {fam.value}
                    </div>
                  ))}
                  {reviewingSubmission.biodata.personalInfo.familyBackground && (
                    <div style={{ fontSize: "0.85rem", padding: "0.25rem 0" }}>
                      {reviewingSubmission.biodata.personalInfo.familyBackground}
                    </div>
                  )}
                </div>
              )}

              {reviewingSubmission.biodata.personalInfo.personalDescription && (
                <div>
                  <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Personal Description</h4>
                  <div style={{ fontSize: "0.85rem" }}>
                    {reviewingSubmission.biodata.personalInfo.personalDescription}
                  </div>
                </div>
              )}

              {(reviewingSubmission.biodata.personalInfo.customFields || []).length > 0 && (
                <div>
                  <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.9rem" }}>Horoscope & Custom Details</h4>
                  {reviewingSubmission.biodata.personalInfo.customFields?.map((cf, idx) => (
                    <div key={idx} style={{ fontSize: "0.85rem", padding: "0.2rem 0" }}>
                      • <strong>{cf.label}:</strong> {cf.value}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.modalFormGroup}>
              <label className={styles.modalLabel}>Administrative Remarks / Audit Notes</label>
              <textarea
                className={styles.modalTextarea}
                placeholder="Add reviewer notes or remarks..."
                value={reviewRemarks}
                onChange={(e) => setReviewRemarks(e.target.value)}
              />
            </div>

            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isSubmittingReview}
                onClick={() => setReviewingSubmission(null)}
              >
                Close
              </button>

              {reviewingSubmission.status !== "REJECTED" && (
                <button
                  type="button"
                  style={{
                    padding: "0.6rem 1.25rem",
                    backgroundColor: "rgba(198, 40, 40, 0.1)",
                    color: "var(--destructive)",
                    border: "1px solid var(--destructive)",
                    borderRadius: "var(--radius-md)",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  disabled={isSubmittingReview}
                  onClick={() => handleReviewAction("REJECT")}
                >
                  {isSubmittingReview ? "Processing..." : "Reject Submission"}
                </button>
              )}

              {reviewingSubmission.status !== "APPROVED" && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={isSubmittingReview}
                  onClick={() => handleReviewAction("APPROVE")}
                >
                  {isSubmittingReview ? "Approving..." : "Approve & Publish to Feed"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
