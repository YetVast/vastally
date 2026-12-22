"use client";

import { useEffect, useState, useCallback } from "react";
import { AdminStats, CreationSource, ProfileRecord, ProfileStatus } from "@/types/profile";
import { DocumentSubmissionRecord, SubmissionStatus } from "@/types/submission";
import { SeekerRecord, SeekerSubmissionRecord, SeekerSubmissionStatus } from "@/types/seeker";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import { VastSessionUser } from "@/types/user";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { BiodataProfileView } from "@/components/document/BiodataProfileView";
import { RegisteredSeekersPanel } from "@/components/admin/RegisteredSeekersPanel";
import {
  buildBiodataPreviewViewModel,
  groupProfileDetailsIntoFourSections,
} from "@/lib/document-processing/mapping/biodataOrdering";
import styles from "./AdminDashboard.module.css";
import {
  CheckCircle,
  Clock,
  Edit2,
  Eye,
  FileCheck,
  FileText,
  FlaskConical,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Trash2,
  XCircle,
} from "lucide-react";
import Link from "next/link";

interface AdminDashboardProps {
  currentUser: VastSessionUser;
  initialStats?: AdminStats | null;
  testDataEnabled?: boolean;
  unitSlug?: string;
  unitDisplayName?: string;
  apiBasePath?: string;
  unitBasePath?: string;
  settingsHref?: string;
  addProfileHref?: string;
  testHrefBase?: string;
}
export function AdminDashboard({
  currentUser,
  initialStats,
  testDataEnabled = false,
  unitSlug,
  unitDisplayName,
  apiBasePath,
  unitBasePath,
  settingsHref,
  addProfileHref,
  testHrefBase,
}: AdminDashboardProps) {
  const resolvedApiBase =
    apiBasePath ?? (unitSlug ? `/api/units/${encodeURIComponent(unitSlug)}` : "/api");
  const resolvedUnitBase = unitBasePath ?? (unitSlug ? `/${unitSlug}` : "");
  const resolvedDisplayName = unitDisplayName || "VMV Unit";
  const resolvedSettingsHref =
    settingsHref ?? `/editunit/${encodeURIComponent(unitSlug || "vastalliance")}`;
  const resolvedAddProfileHref =
    addProfileHref ?? (unitSlug ? `/${unitSlug}/addprofile` : "/addprofile");
  const resolvedTestHrefBase = testHrefBase ?? "/unitadmin/test";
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
  const [editingProfile, setEditingProfile] = useState<ProfileRecord | null>(null);
  const [viewingProfile, setViewingProfile] = useState<ProfileRecord | null>(null);
  const [viewingSeeker, setViewingSeeker] = useState<SeekerRecord | null>(null);
  const [moderatingProfile, setModeratingProfile] = useState<ProfileRecord | null>(null);

  // Moderation form state
  const [modTargetStatus, setModTargetStatus] = useState<ProfileStatus>("VERIFIED");
  const [modReason, setModReason] = useState("");
  const [isSubmittingMod, setIsSubmittingMod] = useState(false);

  // Active Tab: Profiles vs Seekers vs Submissions vs Registered Seekers
  const [activeTab, setActiveTab] = useState<
    "profiles" | "seekers" | "submissions" | "seeker-submissions" | "seeker-registrations"
  >("profiles");
  const [registeredSeekersCount, setRegisteredSeekersCount] = useState<number>(0);

  // Seekers State (/addprofile -> seekers collection)
  const [seekersList, setSeekersList] = useState<SeekerRecord[]>([]);
  const [loadingSeekers, setLoadingSeekers] = useState(false);

  // Document Submissions State
  const [submissions, setSubmissions] = useState<DocumentSubmissionRecord[]>([]);
  const [adminNotifications, setAdminNotifications] = useState<{ id: string; isRead: boolean }[]>([]);
  const [subStatusFilter, setSubStatusFilter] = useState<string>("");
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [reviewingSubmission, setReviewingSubmission] = useState<DocumentSubmissionRecord | null>(null);
  const [reviewRemarks, setReviewRemarks] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);

  // Seeker Submissions State
  const [seekerSubmissions, setSeekerSubmissions] = useState<SeekerSubmissionRecord[]>([]);
  const [loadingSeeker, setLoadingSeeker] = useState(false);
  const [seekerStatusFilter, setSeekerStatusFilter] = useState<string>("");
  const [reviewingSeekerSub, setReviewingSeekerSub] = useState<SeekerSubmissionRecord | null>(null);
  const [previewDocPath, setPreviewDocPath] = useState<string | null>(null);
  const [seekerReviewRemarks, setSeekerReviewRemarks] = useState("");
  const [isSubmittingSeekerReview, setIsSubmittingSeekerReview] = useState(false);

  // Fetch Dashboard Stats
  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch(`${resolvedApiBase}/admin/stats`);
      if (res.ok) {
        const data = await res.json();
        setStats(data);
      }
    } catch (err) {
      console.error("Failed to load UnitAdmin stats:", err);
    }
  }, [resolvedApiBase]);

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

      const res = await fetch(`${resolvedApiBase}/admin/profiles?${params.toString()}`);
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
  }, [resolvedApiBase, statusFilter, sourceFilter, searchQuery, page]);

  // Fetch Document Submissions
  const fetchSubmissions = useCallback(async () => {
    setLoadingSubmissions(true);
    try {
      const url = subStatusFilter
        ? `${resolvedApiBase}/admin/submissions?status=${subStatusFilter}`
        : `${resolvedApiBase}/admin/submissions`;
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
  }, [resolvedApiBase, subStatusFilter]);

  const fetchAdminNotifications = useCallback(async () => {
    try {
      const res = await fetch(`${resolvedApiBase}/admin/notifications`);
      if (res.ok) {
        const data = await res.json();
        setAdminNotifications(data.notifications || []);
      }
    } catch (err) {
      console.warn("Failed to load UnitAdmin notifications:", err);
    }
  }, [resolvedApiBase]);

  const fetchSeekerSubmissions = useCallback(async () => {
    setLoadingSeeker(true);
    try {
      const params = new URLSearchParams();
      if (seekerStatusFilter) params.set("status", seekerStatusFilter);
      const qs = params.toString();
      const url = qs
        ? `${resolvedApiBase}/admin/seeker-submissions?${qs}`
        : `${resolvedApiBase}/admin/seeker-submissions`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setSeekerSubmissions(data.submissions || []);
      }
    } catch (err) {
      console.error("Failed to load seeker submissions:", err);
    } finally {
      setLoadingSeeker(false);
    }
  }, [resolvedApiBase, seekerStatusFilter]);

  const fetchSeekers = useCallback(async () => {
    setLoadingSeekers(true);
    try {
      const res = await fetch(`${resolvedApiBase}/admin/seekers`);
      if (res.ok) {
        const data = await res.json();
        setSeekersList(data.seekers || []);
      }
    } catch (err) {
      console.error("Failed to load seekers:", err);
    } finally {
      setLoadingSeekers(false);
    }
  }, [resolvedApiBase]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const tabParam = sp.get("tab");
      if (
        tabParam === "submissions" ||
        tabParam === "seeker-submissions" ||
        tabParam === "profiles" ||
        tabParam === "seekers" ||
        tabParam === "seeker-registrations"
      ) {
        setActiveTab(tabParam);
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && seekerSubmissions.length > 0 && !reviewingSeekerSub) {
      const sp = new URLSearchParams(window.location.search);
      const reviewId = sp.get("review");
      if (reviewId) {
        const match = seekerSubmissions.find((s) => s.submissionId === reviewId);
        if (match) {
          setReviewingSeekerSub(match);
          setPreviewDocPath(match.documentPaths[0]?.githubPath || null);
          setSeekerReviewRemarks(match.reviewRemarks || "");
        }
      }
    }
  }, [seekerSubmissions, reviewingSeekerSub]);

  useEffect(() => {
    fetchStats();
    fetchProfiles();
    fetchSeekers();
    fetchSubmissions();
    fetchAdminNotifications();
    fetchSeekerSubmissions();
  }, [fetchStats, fetchProfiles, fetchSeekers, fetchSubmissions, fetchAdminNotifications, fetchSeekerSubmissions]);

  // Handle Seeker Submission Review (Approve or Reject)
  const handleSeekerReviewAction = async (action: "APPROVE" | "REJECT") => {
    if (!reviewingSeekerSub) return;
    setIsSubmittingSeekerReview(true);
    try {
      const res = await fetch(`${resolvedApiBase}/admin/seeker-submissions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submissionId: reviewingSeekerSub.submissionId,
          action,
          remarks: seekerReviewRemarks.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Review action failed");
      }

      setReviewingSeekerSub(null);
      setPreviewDocPath(null);
      setSeekerReviewRemarks("");
      fetchStats();
      fetchProfiles();
      fetchAdminNotifications();
      fetchSeekerSubmissions();
    } catch (err) {
      alert((err as Error).message);
    } finally {
      setIsSubmittingSeekerReview(false);
    }
  };

  // Handle Review Action (Approve or Reject)
  const handleReviewAction = async (action: "APPROVE" | "REJECT") => {
    if (!reviewingSubmission) return;
    setIsSubmittingReview(true);
    try {
      const res = await fetch(`${resolvedApiBase}/admin/submissions`, {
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
      const res = await fetch(`${resolvedApiBase}/admin/moderation`, {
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
      const res = await fetch(`${resolvedApiBase}/admin/moderation`, {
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
      const res = await fetch(`${resolvedApiBase}/profiles/${profile.profileId}`, {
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

  const renderModuleTestLink = (
    moduleId: "profiles" | "seekers" | "submissions" | "seeker-submissions"
  ) => {
    if (!testDataEnabled) return null;
    return (
      <Link
        href={`${resolvedTestHrefBase}${resolvedTestHrefBase.includes("?") ? "&" : "?"}module=${moduleId}`}
        className={styles.secondaryBtn}
        style={{
          padding: "0.42rem 0.78rem",
          fontSize: "0.8rem",
          textDecoration: "none",
          display: "inline-flex",
          alignItems: "center",
          gap: "0.35rem",
        }}
      >
        <FlaskConical size={14} />
        Test Data
      </Link>
    );
  };

  return (
    <div className={styles.dashboardContainer}>
      {/* Header Area */}
      <div className={styles.headerArea}>
        <div className={styles.titleArea}>
          <h1>{resolvedDisplayName} — UnitAdmin Dashboard</h1>
          <p>
            Review, verify, manage, and moderate candidate bio-data profiles across{" "}
            {resolvedDisplayName}.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
          <Link
            href={resolvedSettingsHref}
            style={{
              padding: "0.6rem 1.1rem",
              background: "var(--secondary)",
              color: "var(--primary)",
              border: "1px solid var(--brand-border)",
              borderRadius: "var(--radius-md)",
              fontWeight: 600,
              fontSize: "0.875rem",
              textDecoration: "none",
              display: "inline-flex",
              alignItems: "center",
              gap: "0.4rem",
            }}
          >
            <Settings size={15} /> Edit {resolvedDisplayName}
          </Link>
          <Link
            href={resolvedAddProfileHref}
            className={styles.addProfileButton}
            style={{ textDecoration: "none" }}
          >
            <Plus size={18} /> Add Profile (UnitAdmin)
          </Link>
        </div>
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
            <span className={styles.statLabel}>Added by UnitAdmin</span>
          </div>
          <div className={styles.statCard}>
            <span className={styles.statValue}>
              {stats.addedBySeeker}
            </span>
            <span className={styles.statLabel}>Seekers</span>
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
          className={`${styles.tabBtn} ${activeTab === "seekers" ? styles.activeTabBtn : ""}`}
          onClick={() => setActiveTab("seekers")}
        >
          Seeker Profiles
          <span className={`${styles.tabBadge} ${activeTab === "seekers" ? styles.activeTabBadge : ""}`}>
            {seekersList.length}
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
        <button
          className={`${styles.tabBtn} ${activeTab === "seeker-submissions" ? styles.activeTabBtn : ""}`}
          onClick={() => setActiveTab("seeker-submissions")}
        >
          Seeker Biodata
          <span className={`${styles.tabBadge} ${activeTab === "seeker-submissions" ? styles.activeTabBadge : ""}`}>
            {seekerSubmissions.filter((s) => s.profileStatus === "PENDING_REVIEW").length} pending
          </span>
        </button>
        <button
          className={`${styles.tabBtn} ${activeTab === "seeker-registrations" ? styles.activeTabBtn : ""}`}
          onClick={() => setActiveTab("seeker-registrations")}
        >
          Registered Seekers
          <span className={`${styles.tabBadge} ${activeTab === "seeker-registrations" ? styles.activeTabBadge : ""}`}>
            {registeredSeekersCount}
          </span>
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
                <option value="ADMIN">Added by UnitAdmin</option>
                <option value="MATCH_SEEKER">Added by Seeker</option>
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
              {renderModuleTestLink("profiles")}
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
                          {p.creationSource === "ADMIN" || p.creationSource === "UNIT_ADMIN"
                            ? "UnitAdmin"
                            : "Seeker"}
                        </span>
                      </td>
                      <td style={{ fontSize: "0.8rem" }}>
                        {new Date(p.createdAt).toLocaleDateString()}
                      </td>
                      <td>
                        <span
                          className={`${styles.badge} ${p.status === "VERIFIED"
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
                              UnitAdmin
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
              {renderModuleTestLink("submissions")}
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
                          className={`${styles.badge} ${sub.status === "APPROVED"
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

      {/* Seeker Biodata Submissions View */}
      {activeTab === "seeker-submissions" && (
        <>
          <div className={styles.toolbar}>
            <div className={styles.filterGroup}>
              <select
                className={styles.filterSelect}
                value={seekerStatusFilter}
                onChange={(e) => setSeekerStatusFilter(e.target.value)}
              >
                <option value="">All Seeker Submission Statuses</option>
                <option value="PENDING_REVIEW">Pending Review</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
                <option value="DRAFT">Draft (Unuploaded)</option>
              </select>

              <button
                className={styles.iconBtn}
                title="Refresh seeker submissions"
                onClick={fetchSeekerSubmissions}
              >
                <RefreshCw size={16} />
              </button>
              {renderModuleTestLink("seeker-submissions")}
            </div>
          </div>

          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Submission ID</th>
                  <th>Submitted</th>
                  <th>Candidate Name</th>
                  <th>Seeker Account</th>
                  <th>Preference</th>
                  <th>Candidate Gender</th>
                  <th>Seeker Gender</th>
                  <th>Documents</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingSeeker ? (
                  <tr>
                    <td colSpan={10} style={{ textAlign: "center", padding: "2rem" }}>
                      Loading seeker submissions...
                    </td>
                  </tr>
                ) : seekerSubmissions.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ textAlign: "center", padding: "2.5rem" }}>
                      No seeker biodata submissions found.
                    </td>
                  </tr>
                ) : (
                  seekerSubmissions.map((sub) => {
                    const idInfo = resolveSeekerCandidateIdentity(sub.selection);
                    return (
                    <tr key={sub.submissionId}>
                      <td>
                        <span className={styles.profileIdText}>{sub.submissionId}</span>
                        {sub.isTestSubmission && (
                          <span
                            className={styles.tagPill}
                            style={{ marginLeft: "0.4rem", backgroundColor: "#fff3cd", color: "#7b4300" }}
                          >
                            TEST
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: "0.8rem" }}>
                        {new Date(sub.updatedAt || sub.createdAt).toLocaleDateString()}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{sub.candidateName}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                          Candidate ({idInfo.candidateIdentity})
                        </div>
                      </td>
                      <td>
                        <div style={{ fontSize: "0.85rem", fontWeight: 500 }}>
                          {sub.userDisplayName || sub.uid}
                        </div>
                        <div style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                          Seeker ({idInfo.seekerIdentity}) · {sub.userEmail || sub.uid}
                        </div>
                      </td>
                      <td style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                        {idInfo.preferenceLabel}
                      </td>
                      <td style={{ fontSize: "0.82rem" }}>
                        {idInfo.candidateGenderLabel} ({idInfo.candidateIdentity})
                      </td>
                      <td style={{ fontSize: "0.82rem" }}>
                        {idInfo.seekerGenderLabel} ({idInfo.seekerIdentity})
                      </td>
                      <td>
                        <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                          {sub.documentCount} {sub.documentCount === 1 ? "file" : "files"}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`${styles.badge} ${sub.profileStatus === "APPROVED"
                              ? styles.badgeVerified
                              : sub.profileStatus === "REJECTED"
                                ? styles.badgeIgnored
                                : styles.badgePending
                            }`}
                        >
                          {sub.profileStatus === "PENDING_REVIEW" ? "Pending Review" : sub.profileStatus}
                        </span>
                      </td>
                      <td>
                        <button
                          className={styles.secondaryBtn}
                          style={{ padding: "0.35rem 0.75rem", fontSize: "0.8rem" }}
                          onClick={() => {
                            setReviewingSeekerSub(sub);
                            setPreviewDocPath(sub.documentPaths[0]?.githubPath || null);
                            setSeekerReviewRemarks(sub.reviewRemarks || "");
                          }}
                        >
                          <Eye size={14} style={{ marginRight: "4px" }} /> Review
                        </button>
                      </td>
                    </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Seeker Profiles View (/addprofile -> seekers collection) */}
      {activeTab === "seekers" && (
        <>
          <div className={styles.toolbar}>
            <div style={{ fontSize: "0.9rem", color: "var(--muted-foreground)" }}>
              Seeker profiles created via <code>/addprofile</code> (Firestore <code>seekers</code> collection).
            </div>
            <div className={styles.filterGroup}>
              <button
                className={styles.iconBtn}
                title="Refresh seeker profiles"
                onClick={fetchSeekers}
              >
                <RefreshCw size={16} />
              </button>
              {renderModuleTestLink("seekers")}
            </div>
          </div>

          <div className={styles.tableContainer}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Seeker ID</th>
                  <th>Candidate Name</th>
                  <th>Type</th>
                  <th>Birth Date &amp; Time</th>
                  <th>Owner Identity</th>
                  <th>Created By</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loadingSeekers ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: "2rem" }}>
                      Loading seeker profiles...
                    </td>
                  </tr>
                ) : seekersList.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", padding: "2.5rem" }}>
                      No seeker profiles created yet. Use Add Profile (Admin) to create one.
                    </td>
                  </tr>
                ) : (
                  seekersList.map((s) => (
                    <tr key={s.seekerUniqueId}>
                      <td>
                        <span className={styles.profileIdText}>{s.seekerUniqueId}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{s.fullName}</td>
                      <td>
                        <span className={`${styles.tagPill} ${styles.tagAdmin}`}>
                          {s.candidateIdentity}
                        </span>
                      </td>
                      <td style={{ fontSize: "0.82rem" }}>
                        {s.dateOfBirth} · {s.birthTime12h}
                      </td>
                      <td style={{ fontSize: "0.82rem" }}>
                        {s.ownerEmail || s.ownerUserId || "Pending link"}
                      </td>
                      <td style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                        {s.creationSource === "ADMIN" || s.creationSource === "UNIT_ADMIN"
                          ? `UnitAdmin (${s.createdBy})`
                          : "Seeker"}
                      </td>
                      <td>
                        <div className={styles.actionButtons}>
                          <button
                            className={styles.iconBtn}
                            title="View Seeker Bio-Data"
                            onClick={() => setViewingSeeker(s)}
                          >
                            <Eye size={15} />
                          </button>
                          <Link
                            href={`${resolvedUnitBase}/editBioData/${encodeURIComponent(s.seekerUniqueId)}`}
                            className={styles.secondaryBtn}
                            style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem", textDecoration: "none" }}
                          >
                            <Edit2 size={13} style={{ marginRight: "4px" }} /> Edit Bio-Data
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Registered Seekers View (vmv_seekers collection) */}
      {activeTab === "seeker-registrations" && (
        <RegisteredSeekersPanel
          apiBasePath={resolvedApiBase}
          unitDisplayName={resolvedDisplayName}
          onCountChange={setRegisteredSeekersCount}
        />
      )}

      {/* View Seeker Read-Only Modal */}
      {viewingSeeker && (() => {
        const previewModel = buildBiodataPreviewViewModel(viewingSeeker.biodata);
        return (
          <div className={styles.modalOverlay}>
            <div className={styles.modalContent} style={{ maxWidth: "780px" }}>
              <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem", alignItems: "center", flexWrap: "wrap" }}>
                <span className={styles.profileIdText}>{viewingSeeker.seekerUniqueId}</span>
                <span className={`${styles.tagPill} ${styles.tagAdmin}`}>
                  {viewingSeeker.candidateIdentity}
                </span>
              </div>

              <div style={{ maxHeight: "65vh", overflowY: "auto", marginBottom: "1rem" }}>
                <BiodataProfileView
                  name={previewModel.name}
                  candidateDetails={previewModel.candidateDetails}
                  employment={previewModel.employment}
                  education={previewModel.education}
                  familyDetails={previewModel.familyDetails}
                  contactDetails={previewModel.contactDetails}
                  showContactActions={true}
                />
              </div>

              <div className={styles.modalActions}>
                <Link
                  href={`${resolvedUnitBase}/editBioData/${encodeURIComponent(viewingSeeker.seekerUniqueId)}`}
                  className={styles.primaryBtn}
                  style={{ textDecoration: "none" }}
                >
                  Edit Bio-Data
                </Link>
                <button className={styles.secondaryBtn} onClick={() => setViewingSeeker(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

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
              apiBasePath={resolvedApiBase}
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
      {viewingProfile && (() => {
        const grouped = groupProfileDetailsIntoFourSections(
          viewingProfile.name,
          viewingProfile.details || []
        );
        return (
          <div className={styles.modalOverlay}>
            <div className={styles.modalContent} style={{ maxWidth: "780px" }}>
              <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem", alignItems: "center", flexWrap: "wrap" }}>
                <span className={styles.profileIdText}>{viewingProfile.profileId}</span>
                <span
                  className={`${styles.badge} ${viewingProfile.status === "VERIFIED"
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

              <div style={{ maxHeight: "65vh", overflowY: "auto", marginBottom: "1rem" }}>
                <BiodataProfileView
                  name={grouped.name}
                  candidateDetails={grouped.candidateDetails}
                  employmentRows={grouped.employmentDetails}
                  educationRows={grouped.educationDetails}
                  familyDetails={grouped.familyDetails}
                  contactDetails={grouped.contactDetails}
                  showContactActions={true}
                />
              </div>

              <div className={styles.modalActions}>
                <button className={styles.secondaryBtn} onClick={() => setViewingProfile(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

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
                  <option value="VERIFIED">VERIFIED (Sets &ldquo;Verified by UnitAdmin&rdquo; tag)</option>
                  <option value="IGNORED">IGNORED (Removes &ldquo;Verified by UnitAdmin&rdquo; tag)</option>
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
      {reviewingSubmission && (() => {
        const previewModel = buildBiodataPreviewViewModel(reviewingSubmission.biodata);
        return (
          <div className={styles.modalOverlay}>
            <div className={styles.modalContent} style={{ maxWidth: "800px" }}>
              <h2 className={styles.modalTitle}>Review Document Submission</h2>
              <p className={styles.modalSubtitle}>
                Submission: <strong>{reviewingSubmission.submissionId}</strong> • Candidate:{" "}
                <strong>{reviewingSubmission.biodata.fullName}</strong>
              </p>

              <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}>
                <span
                  className={`${styles.badge} ${reviewingSubmission.status === "APPROVED"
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
                  maxHeight: "380px",
                  overflowY: "auto",
                  display: "flex",
                  flexDirection: "column",
                  gap: "1rem",
                  marginBottom: "1.5rem",
                }}
              >
                <BiodataProfileView
                  name={previewModel.name}
                  candidateDetails={previewModel.candidateDetails}
                  employment={previewModel.employment}
                  education={previewModel.education}
                  familyDetails={previewModel.familyDetails}
                  contactDetails={previewModel.contactDetails}
                  showContactActions={true}
                />

                {reviewingSubmission.documentStoragePath && (
                  <div style={{ paddingTop: "0.5rem", borderTop: "1px dashed var(--border)" }}>
                    <a
                      href={`${resolvedApiBase}/submissions/${reviewingSubmission.submissionId}/document`}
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
        );
      })()}

      {/* Review Seeker Biodata Submission Modal */}
      {reviewingSeekerSub && (() => {
        const modalIdInfo = resolveSeekerCandidateIdentity(reviewingSeekerSub.selection);
        return (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} style={{ maxWidth: "860px" }}>
            <h2 className={styles.modalTitle}>Review {modalIdInfo.candidateIdentity} Biodata Submission</h2>
            <p className={styles.modalSubtitle}>
              Submission: <strong>{reviewingSeekerSub.submissionId}</strong> • Candidate ({modalIdInfo.candidateIdentity}):{" "}
              <strong>{reviewingSeekerSub.candidateName}</strong>
            </p>

            <div style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem", flexWrap: "wrap", alignItems: "center" }}>
              <span
                className={`${styles.badge} ${reviewingSeekerSub.profileStatus === "APPROVED"
                    ? styles.badgeVerified
                    : reviewingSeekerSub.profileStatus === "REJECTED"
                      ? styles.badgeIgnored
                      : styles.badgePending
                  }`}
              >
                {reviewingSeekerSub.profileStatus}
              </span>
              {reviewingSeekerSub.isTestSubmission && (
                <span className={styles.tagPill} style={{ backgroundColor: "#fff3cd", color: "#7b4300" }}>
                  ISOLATED TEST DATA
                </span>
              )}
              <span style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                Created: {new Date(reviewingSeekerSub.createdAt).toLocaleString()}
              </span>
              {reviewingSeekerSub.reviewedAt && (
                <span style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                  • Reviewed: {new Date(reviewingSeekerSub.reviewedAt).toLocaleString()} by {reviewingSeekerSub.reviewedBy}
                </span>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
                gap: "0.75rem",
                padding: "1rem",
                background: "var(--muted)",
                borderRadius: "var(--radius-md)",
                marginBottom: "1rem",
                fontSize: "0.85rem",
              }}
            >
              <div>
                <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Candidate Name & Role</div>
                <strong>{reviewingSeekerSub.candidateName}</strong>
                <div style={{ fontSize: "0.75rem", color: "var(--primary)", fontWeight: 600 }}>
                  {modalIdInfo.candidateIdentity} ({modalIdInfo.candidateGenderLabel})
                </div>
              </div>
              <div>
                <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Preference</div>
                <strong>{modalIdInfo.preferenceLabel}</strong>
              </div>
              <div>
                <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Uploaded By (Seeker)</div>
                <strong>{reviewingSeekerSub.userDisplayName || reviewingSeekerSub.uid}</strong>
                <div style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                  {modalIdInfo.seekerIdentity} ({modalIdInfo.seekerGenderLabel}) · {reviewingSeekerSub.userEmail || reviewingSeekerSub.uid}
                </div>
              </div>
              {reviewingSeekerSub.githubRepository && (
                <div>
                  <div style={{ color: "var(--muted-foreground)", fontSize: "0.75rem" }}>Private Storage Folder</div>
                  <code style={{ fontSize: "0.75rem" }}>{reviewingSeekerSub.githubRepository.folderPath}</code>
                </div>
              )}
            </div>

            {/* Uploaded Documents List & Authenticated Viewer */}
            <div style={{ marginBottom: "1.25rem" }}>
              <h4 style={{ margin: "0 0 0.5rem 0", fontSize: "0.95rem" }}>
                Uploaded Documents ({reviewingSeekerSub.documentCount})
              </h4>
              {reviewingSeekerSub.documentPaths.length === 0 ? (
                <p style={{ fontSize: "0.85rem", color: "var(--muted-foreground)" }}>
                  No documents uploaded yet.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                  {reviewingSeekerSub.documentPaths.map((doc) => {
                    const proxyUrl = `${resolvedApiBase}/github-content?path=${encodeURIComponent(doc.githubPath)}`;
                    const isSelected = previewDocPath === doc.githubPath;
                    return (
                      <div
                        key={doc.githubPath}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "0.75rem",
                          padding: "0.6rem 0.85rem",
                          border: `1px solid ${isSelected ? "var(--primary)" : "var(--border)"}`,
                          borderRadius: "var(--radius-md)",
                          background: isSelected ? "var(--secondary)" : "var(--card)",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
                          <FileText size={16} color="var(--primary)" />
                          <div>
                            <div style={{ fontSize: "0.85rem", fontWeight: 600 }}>
                              {doc.fileIndex}. {doc.originalFileName}
                            </div>
                            <div style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                              Stored as {doc.storedFileName} · {doc.mimeType} · {(doc.fileSize / 1024).toFixed(1)} KB
                            </div>
                          </div>
                        </div>
                        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                            onClick={() => setPreviewDocPath(isSelected ? null : doc.githubPath)}
                          >
                            {isSelected ? "Hide Preview" : "Preview"}
                          </button>
                          <a
                            href={proxyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              fontSize: "0.78rem",
                              color: "var(--primary)",
                              textDecoration: "underline",
                              fontWeight: 600,
                            }}
                          >
                            Open in Tab
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Inline Authenticated Document Preview with Document Navigation */}
              {previewDocPath && (() => {
                const docs = reviewingSeekerSub.documentPaths;
                const activeIndex = docs.findIndex((d) => d.githubPath === previewDocPath);
                const activeDoc = activeIndex >= 0 ? docs[activeIndex] : undefined;
                const proxyUrl = `${resolvedApiBase}/github-content?path=${encodeURIComponent(previewDocPath)}`;
                const isPdf =
                  activeDoc?.mimeType === "application/pdf" ||
                  previewDocPath.toLowerCase().endsWith(".pdf");
                return (
                  <div
                    style={{
                      marginTop: "0.85rem",
                      border: "1px solid var(--border)",
                      borderRadius: "var(--radius-md)",
                      overflow: "hidden",
                      background: "var(--muted)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "0.5rem 0.75rem",
                        background: "var(--secondary)",
                        borderBottom: "1px solid var(--border)",
                        fontSize: "0.8rem",
                        fontWeight: 600,
                      }}
                    >
                      <span>
                        Document {activeIndex + 1} of {docs.length}: {activeDoc?.originalFileName || previewDocPath}
                      </span>
                      <div style={{ display: "flex", gap: "0.4rem" }}>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ padding: "0.2rem 0.55rem", fontSize: "0.75rem" }}
                          disabled={activeIndex <= 0}
                          onClick={() => setPreviewDocPath(docs[activeIndex - 1].githubPath)}
                        >
                          ← Previous
                        </button>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          style={{ padding: "0.2rem 0.55rem", fontSize: "0.75rem" }}
                          disabled={activeIndex < 0 || activeIndex >= docs.length - 1}
                          onClick={() => setPreviewDocPath(docs[activeIndex + 1].githubPath)}
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                    {isPdf ? (
                      <iframe
                        src={proxyUrl}
                        title={activeDoc?.originalFileName || "PDF Preview"}
                        style={{ width: "100%", height: "380px", border: "none" }}
                      />
                    ) : (
                      <div style={{ padding: "0.75rem", textAlign: "center" }}>
                        <img
                          src={proxyUrl}
                          alt={activeDoc?.originalFileName || "Document Preview"}
                          style={{ maxWidth: "100%", maxHeight: "380px", objectFit: "contain" }}
                        />
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className={styles.modalFormGroup}>
              <label className={styles.modalLabel}>Administrative Remarks / Audit Notes</label>
              <textarea
                className={styles.modalTextarea}
                placeholder="Add reviewer notes or remarks..."
                value={seekerReviewRemarks}
                onChange={(e) => setSeekerReviewRemarks(e.target.value)}
              />
            </div>

            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={isSubmittingSeekerReview}
                onClick={() => {
                  setReviewingSeekerSub(null);
                  setPreviewDocPath(null);
                }}
              >
                Close
              </button>

              {reviewingSeekerSub.profileStatus !== "REJECTED" && (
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
                  disabled={isSubmittingSeekerReview}
                  onClick={() => handleSeekerReviewAction("REJECT")}
                >
                  {isSubmittingSeekerReview ? "Processing..." : "Reject Submission"}
                </button>
              )}

              {reviewingSeekerSub.profileStatus !== "APPROVED" && (
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={isSubmittingSeekerReview}
                  onClick={() => handleSeekerReviewAction("APPROVE")}
                >
                  {isSubmittingSeekerReview ? "Approving..." : "Approve & Publish to Feed"}
                </button>
              )}
            </div>
          </div>
        </div>
        );
      })()}
    </div>
  );
}
