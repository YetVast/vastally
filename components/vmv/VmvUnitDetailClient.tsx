"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Database, ExternalLink, Save, ShieldAlert, UserPlus } from "lucide-react";
import type {
  UnitAdminAssignmentRecord,
  UnitDataStoreMode,
  UnitOperationalMetrics,
  UnitRecord,
  UnitStatus,
  VmvAuditLogRecord,
} from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvUnitDetailClientProps {
  initialUnit: UnitRecord;
  initialMetrics: UnitOperationalMetrics;
  initialUnitAdmins: UnitAdminAssignmentRecord[];
  initialLogs: VmvAuditLogRecord[];
}

export function VmvUnitDetailClient({
  initialUnit,
  initialMetrics,
  initialUnitAdmins,
  initialLogs,
}: VmvUnitDetailClientProps) {
  const [unit, setUnit] = useState<UnitRecord>(initialUnit);
  const [unitAdmins, setUnitAdmins] = useState<UnitAdminAssignmentRecord[]>(initialUnitAdmins);

  const [name, setName] = useState(unit.name);
  const [displayName, setDisplayName] = useState(unit.displayName);
  const [slug, setSlug] = useState(unit.slug);
  const [logoUrl, setLogoUrl] = useState(unit.logoUrl || "");
  const [contactEmail, setContactEmail] = useState(unit.contactEmail || "");
  const [contactPhone, setContactPhone] = useState(unit.contactPhone || "");
  const [location, setLocation] = useState(unit.location || "");
  const [description, setDescription] = useState(unit.description || "");
  const [status, setStatus] = useState<UnitStatus>(unit.status);
  const [suspensionReason, setSuspensionReason] = useState(unit.suspensionReason || "");

  const [primaryColor, setPrimaryColor] = useState(unit.theme.primaryColor || "");
  const [accentColor, setAccentColor] = useState(unit.theme.accentColor || "");
  const [tagline, setTagline] = useState(unit.theme.tagline || "");

  const [features, setFeatures] = useState(unit.features);

  const [dataStoreMode, setDataStoreMode] = useState<UnitDataStoreMode>(unit.dataStoreConfig.mode);
  const [firebaseProjectId, setFirebaseProjectId] = useState(
    unit.dataStoreConfig.firebaseProjectId || ""
  );
  const [firebaseDatabaseId, setFirebaseDatabaseId] = useState(
    unit.dataStoreConfig.firebaseDatabaseId || ""
  );
  const [credentialsEnvKey, setCredentialsEnvKey] = useState(
    unit.dataStoreConfig.credentialsEnvKey || ""
  );
  const [storageBucket, setStorageBucket] = useState(unit.dataStoreConfig.storageBucket || "");
  const [githubRepoName, setGithubRepoName] = useState(unit.dataStoreConfig.githubRepoName || "");

  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminUserId, setNewAdminUserId] = useState("");
  const [newAdminName, setNewAdminName] = useState("");

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const saveUnit = async (overrideStatus?: UnitStatus) => {
    setBusy(true);
    setError("");
    setSuccess("");
    const targetStatus = overrideStatus ?? status;
    try {
      const res = await fetch(`/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          displayName,
          slug,
          logoUrl,
          contactEmail,
          contactPhone,
          location,
          description,
          status: targetStatus,
          suspensionReason: targetStatus === "SUSPENDED" ? suspensionReason : undefined,
          theme: {
            ...(primaryColor.trim() ? { primaryColor: primaryColor.trim() } : {}),
            ...(accentColor.trim() ? { accentColor: accentColor.trim() } : {}),
            ...(tagline.trim() ? { tagline: tagline.trim() } : {}),
          },
          features,
          dataStoreConfig: {
            mode: dataStoreMode,
            firebaseProjectId: firebaseProjectId.trim() || undefined,
            firebaseDatabaseId: firebaseDatabaseId.trim() || undefined,
            credentialsEnvKey: credentialsEnvKey.trim() || undefined,
            storageBucket: storageBucket.trim() || undefined,
            githubRepoName: githubRepoName.trim() || undefined,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update unit configuration.");

      setUnit(data.unit);
      setStatus(data.unit.status);
      setSlug(data.unit.slug);
      setSuccess("Unit configuration saved.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/vmv-admin/unit-admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: unit.unitId,
          email: newAdminEmail,
          yvUserId: newAdminUserId || undefined,
          displayName: newAdminName || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to assign UnitAdmin.");
      setUnitAdmins((prev) => {
        const filtered = prev.filter((a) => a.assignmentId !== data.assignment.assignmentId);
        return [data.assignment, ...filtered];
      });
      setNewAdminEmail("");
      setNewAdminUserId("");
      setNewAdminName("");
      setSuccess("UnitAdmin assigned successfully.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAssignmentAction = async (
    assignmentId: string,
    action: "SUSPEND" | "REVOKE" | "REACTIVATE"
  ) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        `/api/vmv-admin/unit-admins/${encodeURIComponent(assignmentId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update UnitAdmin.");
      setUnitAdmins((prev) =>
        prev.map((a) => (a.assignmentId === assignmentId ? data.assignment : a))
      );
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
          <Link
            href="/vmv-admin/units"
            className={styles.secondaryBtn}
            style={{ marginBottom: "0.75rem" }}
          >
            <ArrowLeft size={14} /> Back to Units
          </Link>
          <h1 className={styles.title}>{unit.displayName}</h1>
          <p className={styles.subtitle}>
            Unit ID: <code>{unit.unitId}</code> · Slug: <code>/{unit.slug}</code> · Status:{" "}
            <strong>{unit.status}</strong>
          </p>
        </div>

        <div className={styles.filterGroup}>
          <Link href={`/${encodeURIComponent(unit.slug)}`} className={styles.secondaryBtn}>
            Seeker View <ExternalLink size={14} />
          </Link>
          <Link href={`/${encodeURIComponent(unit.slug)}/admin`} className={styles.secondaryBtn}>
            UnitAdmin Dashboard
          </Link>
          {unit.status !== "ACTIVE" && (
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={busy}
              onClick={() => saveUnit("ACTIVE")}
            >
              Activate Unit
            </button>
          )}
          {unit.status === "ACTIVE" && (
            <button
              type="button"
              className={styles.dangerBtn}
              disabled={busy}
              onClick={() => saveUnit("SUSPENDED")}
            >
              <ShieldAlert size={14} /> Suspend Unit
            </button>
          )}
        </div>
      </div>

      {success && (
        <div className={styles.alertSuccess}>
          <CheckCircle2 size={16} />
          <span>{success}</span>
        </div>
      )}
      {error && <div className={styles.alertError}>{error}</div>}

      {/* Operational Metrics */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{initialMetrics.totalSeekers}</span>
          <span className={styles.statLabel}>Seekers</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{initialMetrics.totalProfiles}</span>
          <span className={styles.statLabel}>Candidate Profiles</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{initialMetrics.verifiedProfiles}</span>
          <span className={styles.statLabel}>Verified Profiles</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{initialMetrics.pendingSeekerSubmissions}</span>
          <span className={styles.statLabel}>Pending Submissions</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>
            {unitAdmins.filter((a) => a.status === "ACTIVE").length}
          </span>
          <span className={styles.statLabel}>Active UnitAdmins</span>
        </div>
      </div>

      {/* Unit Configuration Form */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>Unit Configuration &amp; Branding</h2>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={busy}
            onClick={() => saveUnit()}
          >
            <Save size={15} /> Save Unit Configuration
          </button>
        </div>

        <div className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Unit Name</label>
            <input className={styles.input} value={name} onChange={(e) => setName(e.target.value)} />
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
            <label className={styles.fieldLabel}>URL Slug</label>
            <input className={styles.input} value={slug} onChange={(e) => setSlug(e.target.value)} />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Status</label>
            <select
              className={styles.select}
              value={status}
              onChange={(e) => setStatus(e.target.value as UnitStatus)}
            >
              <option value="PENDING_SETUP">PENDING_SETUP</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Contact Email</label>
            <input
              className={styles.input}
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Contact Phone</label>
            <input
              className={styles.input}
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Location / Community</label>
            <input
              className={styles.input}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Logo URL (Optional)</label>
            <input
              className={styles.input}
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              placeholder="https://..."
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Theme Primary Color (Hex)</label>
            <input
              className={styles.input}
              value={primaryColor}
              onChange={(e) => setPrimaryColor(e.target.value)}
              placeholder="#4B0084"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Theme Accent Color (Hex)</label>
            <input
              className={styles.input}
              value={accentColor}
              onChange={(e) => setAccentColor(e.target.value)}
              placeholder="#FFFF11"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Tagline</label>
            <input
              className={styles.input}
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
            />
          </div>
          {status === "SUSPENDED" && (
            <div className={styles.fieldGroup}>
              <label className={styles.fieldLabel}>Suspension Reason</label>
              <input
                className={styles.input}
                value={suspensionReason}
                onChange={(e) => setSuspensionReason(e.target.value)}
              />
            </div>
          )}
          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <label className={styles.fieldLabel}>Description</label>
            <textarea
              className={styles.textarea}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <h3 style={{ margin: "0.5rem 0 0 0", fontSize: "0.95rem" }}>Enabled Features</h3>
        <div className={styles.formGrid}>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={features.publicFeedEnabled}
              onChange={(e) =>
                setFeatures((prev) => ({ ...prev, publicFeedEnabled: e.target.checked }))
              }
            />
            Public Feed Directory
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={features.seekerOnboardingEnabled}
              onChange={(e) =>
                setFeatures((prev) => ({ ...prev, seekerOnboardingEnabled: e.target.checked }))
              }
            />
            Seeker Biodata Upload Onboarding
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={features.addProfileEnabled}
              onChange={(e) =>
                setFeatures((prev) => ({ ...prev, addProfileEnabled: e.target.checked }))
              }
            />
            Add Profile &amp; Bio-Data Editor
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={features.documentSubmissionsEnabled}
              onChange={(e) =>
                setFeatures((prev) => ({
                  ...prev,
                  documentSubmissionsEnabled: e.target.checked,
                }))
              }
            />
            Document Submissions Workflow
          </label>
          <label className={styles.checkboxRow}>
            <input
              type="checkbox"
              checked={features.githubStorageEnabled}
              onChange={(e) =>
                setFeatures((prev) => ({ ...prev, githubStorageEnabled: e.target.checked }))
              }
            />
            Delegated GitHub Storage
          </label>
        </div>

        <h3
          style={{
            margin: "0.5rem 0 0 0",
            fontSize: "0.95rem",
            display: "flex",
            alignItems: "center",
            gap: "0.4rem",
          }}
        >
          <Database size={16} color="var(--primary)" /> Multi-Unit Data Store Isolation Binding
        </h3>
        <div className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Data Store Mode</label>
            <select
              className={styles.select}
              value={dataStoreMode}
              onChange={(e) => setDataStoreMode(e.target.value as UnitDataStoreMode)}
            >
              <option value="unit_scoped_firestore">
                Isolated Unit Namespace (units/&#123;unitId&#125;/...)
              </option>
              <option value="dedicated_firebase_app">
                Dedicated Firebase Project / Named Database
              </option>
            </select>
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Dedicated Firebase Project ID</label>
            <input
              className={styles.input}
              value={firebaseProjectId}
              onChange={(e) => setFirebaseProjectId(e.target.value)}
              placeholder="Optional for dedicated project mode"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Named Firestore Database ID</label>
            <input
              className={styles.input}
              value={firebaseDatabaseId}
              onChange={(e) => setFirebaseDatabaseId(e.target.value)}
              placeholder="(default) or unit database ID"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Credentials Env Key (Server-Side Ref)</label>
            <input
              className={styles.input}
              value={credentialsEnvKey}
              onChange={(e) => setCredentialsEnvKey(e.target.value)}
              placeholder="e.g. VMV_UNIT_BHAGASWAMI_SA_JSON"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Private Storage Bucket Override</label>
            <input
              className={styles.input}
              value={storageBucket}
              onChange={(e) => setStorageBucket(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>GitHub Data Repository Name</label>
            <input
              className={styles.input}
              value={githubRepoName}
              onChange={(e) => setGithubRepoName(e.target.value)}
            />
          </div>
        </div>
      </section>

      {/* UnitAdmins for this Unit */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>
            <UserPlus size={18} color="var(--primary)" /> Assigned UnitAdmins
          </h2>
        </div>

        <form onSubmit={handleAssignAdmin} className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>UnitAdmin Google Email *</label>
            <input
              className={styles.input}
              type="email"
              required
              value={newAdminEmail}
              onChange={(e) => setNewAdminEmail(e.target.value)}
              placeholder="admin@example.com"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Yet Vast User ID (Optional)</label>
            <input
              className={styles.input}
              value={newAdminUserId}
              onChange={(e) => setNewAdminUserId(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Display Name</label>
            <input
              className={styles.input}
              value={newAdminName}
              onChange={(e) => setNewAdminName(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup} style={{ justifyContent: "flex-end" }}>
            <button type="submit" className={styles.primaryBtn} disabled={busy}>
              Assign UnitAdmin
            </button>
          </div>
        </form>

        <div className={styles.listStack}>
          {unitAdmins.length === 0 ? (
            <p className={styles.emptyText}>No UnitAdmins assigned to this unit yet.</p>
          ) : (
            unitAdmins.map((a) => (
              <div key={a.assignmentId} className={styles.listItem}>
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {a.displayName} ({a.email || a.yvUserId})
                  </div>
                  <div style={{ fontSize: "0.78rem", color: "var(--muted-foreground)" }}>
                    Yet Vast ID: {a.yvUserId || "Pending first Google sign-in"} · Status:{" "}
                    <strong>{a.status}</strong>
                  </div>
                </div>
                <div className={styles.filterGroup}>
                  {a.status === "ACTIVE" ? (
                    <>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        disabled={busy}
                        onClick={() => handleAssignmentAction(a.assignmentId, "SUSPEND")}
                      >
                        Suspend
                      </button>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        disabled={busy}
                        onClick={() => handleAssignmentAction(a.assignmentId, "REVOKE")}
                      >
                        Revoke
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      disabled={busy}
                      onClick={() => handleAssignmentAction(a.assignmentId, "REACTIVATE")}
                    >
                      Reactivate
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Audit History */}
      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>Unit Activity History</h2>
        </div>
        {initialLogs.length === 0 ? (
          <p className={styles.emptyText}>No activity events recorded for this unit yet.</p>
        ) : (
          <div className={styles.listStack}>
            {initialLogs.map((log) => (
              <div key={log.id} className={styles.listItem}>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{log.summary}</div>
                  <div style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                    {log.actorName} · {new Date(log.createdAt).toLocaleString()}
                  </div>
                </div>
                <span className={`${styles.badge} ${styles.badgeNeutral}`}>{log.action}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
