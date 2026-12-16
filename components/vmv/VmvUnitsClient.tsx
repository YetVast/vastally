"use client";

import { useState } from "react";
import Link from "next/link";
import { Building2, ExternalLink, Plus, RefreshCw, Settings } from "lucide-react";
import type {
  UnitAdminAssignmentRecord,
  UnitDataStoreMode,
  UnitOperationalMetrics,
  UnitRecord,
  UnitStatus,
} from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface UnitWithStats {
  unit: UnitRecord;
  metrics: UnitOperationalMetrics;
  unitAdmins: UnitAdminAssignmentRecord[];
}

interface VmvUnitsClientProps {
  initialUnits: UnitWithStats[];
}

function unitStatusBadge(status: UnitStatus): string {
  if (status === "ACTIVE") return styles.badgeSuccess;
  if (status === "SUSPENDED" || status === "ARCHIVED") return styles.badgeDanger;
  return styles.badgeWarning;
}

export function VmvUnitsClient({ initialUnits }: VmvUnitsClientProps) {
  const [units, setUnits] = useState<UnitWithStats[]>(initialUnits);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [slug, setSlug] = useState("");
  const [location, setLocation] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [unitAdminEmail, setUnitAdminEmail] = useState("");
  const [unitAdminUserId, setUnitAdminUserId] = useState("");
  const [dataStoreMode, setDataStoreMode] = useState<UnitDataStoreMode>("unit_scoped_firestore");
  const [firebaseProjectId, setFirebaseProjectId] = useState("");
  const [firebaseDatabaseId, setFirebaseDatabaseId] = useState("");
  const [activateImmediately, setActivateImmediately] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refreshUnits = async () => {
    const res = await fetch("/api/vmv-admin/units");
    if (res.ok) {
      const data = await res.json();
      setUnits(data.units || []);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");

    try {
      const res = await fetch("/api/vmv-admin/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          displayName: displayName || name,
          slug,
          location: location || undefined,
          contactEmail: contactEmail || undefined,
          contactPhone: contactPhone || undefined,
          initialUnitAdminEmail: unitAdminEmail || undefined,
          initialUnitAdminUserId: unitAdminUserId || undefined,
          activateImmediately,
          dataStoreConfig: {
            mode: dataStoreMode,
            ...(firebaseProjectId.trim() ? { firebaseProjectId: firebaseProjectId.trim() } : {}),
            ...(firebaseDatabaseId.trim() ? { firebaseDatabaseId: firebaseDatabaseId.trim() } : {}),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to create unit.");
      }

      setShowCreateModal(false);
      setName("");
      setDisplayName("");
      setSlug("");
      setLocation("");
      setContactEmail("");
      setContactPhone("");
      setUnitAdminEmail("");
      setUnitAdminUserId("");
      setFirebaseProjectId("");
      setFirebaseDatabaseId("");
      await refreshUnits();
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
          <h1 className={styles.title}>Matrimony Units</h1>
          <p className={styles.subtitle}>
            Create, configure, activate, suspend, and inspect isolated matrimony units on VastMatchesVerse.
          </p>
        </div>

        <div className={styles.filterGroup}>
          <button type="button" className={styles.secondaryBtn} onClick={refreshUnits}>
            <RefreshCw size={15} /> Refresh
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => {
              setError("");
              setShowCreateModal(true);
            }}
          >
            <Plus size={16} /> Create Unit
          </button>
        </div>
      </div>

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Unit</th>
              <th>Slug / URL</th>
              <th>UnitAdmins</th>
              <th>Status</th>
              <th>Operational Metrics</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {units.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center", padding: "2.25rem" }}>
                  No units provisioned yet. Click &ldquo;Create Unit&rdquo; or approve an application.
                </td>
              </tr>
            ) : (
              units.map(({ unit, metrics, unitAdmins }) => {
                const activeAdmins = unitAdmins.filter((a) => a.status === "ACTIVE");
                return (
                  <tr key={unit.unitId}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{unit.displayName}</div>
                      <div style={{ fontSize: "0.76rem", color: "var(--muted-foreground)" }}>
                        {unit.name} · <code>{unit.unitId}</code>
                      </div>
                    </td>
                    <td>
                      <div className={styles.monoCode}>/{unit.slug}</div>
                      <Link
                        href={`/${encodeURIComponent(unit.slug)}`}
                        style={{
                          fontSize: "0.76rem",
                          color: "var(--primary)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "0.25rem",
                        }}
                      >
                        Open Unit <ExternalLink size={12} />
                      </Link>
                    </td>
                    <td>
                      {activeAdmins.length === 0 ? (
                        <span style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                          Unassigned
                        </span>
                      ) : (
                        activeAdmins.map((a) => (
                          <div key={a.assignmentId} style={{ fontSize: "0.8rem" }}>
                            {a.email || a.yvUserId}
                          </div>
                        ))
                      )}
                    </td>
                    <td>
                      <span className={`${styles.badge} ${unitStatusBadge(unit.status)}`}>
                        {unit.status}
                      </span>
                    </td>
                    <td style={{ fontSize: "0.8rem" }}>
                      <div>Seekers: <strong>{metrics.totalSeekers}</strong></div>
                      <div>
                        Profiles: <strong>{metrics.totalProfiles}</strong> ({metrics.verifiedProfiles} verified)
                      </div>
                    </td>
                    <td style={{ fontSize: "0.8rem" }}>
                      {new Date(unit.createdAt).toLocaleDateString()}
                    </td>
                    <td>
                      <div className={styles.filterGroup}>
                        <Link
                          href={`/vmv-admin/units/${encodeURIComponent(unit.unitId)}`}
                          className={styles.secondaryBtn}
                        >
                          <Settings size={14} /> Configure
                        </Link>
                        <Link
                          href={`/${encodeURIComponent(unit.slug)}/admin`}
                          className={styles.secondaryBtn}
                        >
                          <Building2 size={14} /> UnitAdmin View
                        </Link>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {showCreateModal && (
        <div className={styles.modalOverlay}>
          <div className={styles.modalContent} role="dialog" aria-modal="true">
            <h2 style={{ margin: 0, fontSize: "1.25rem" }}>Provision New Matrimony Unit</h2>

            {error && <div className={styles.alertError}>{error}</div>}

            <form onSubmit={handleCreateUnit} className={styles.formGrid}>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Unit Name *</label>
                <input
                  className={styles.input}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Bhagaswami Matrimony"
                />
              </div>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Display Name</label>
                <input
                  className={styles.input}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Shown in unit header"
                />
              </div>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Unique Slug *</label>
                <input
                  className={styles.input}
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder="e.g. bhagaswami"
                />
                <span className={styles.fieldHint}>URL: /{slug || "slug"}</span>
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
                <label className={styles.fieldLabel}>Contact Email</label>
                <input
                  className={styles.input}
                  type="email"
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
                <label className={styles.fieldLabel}>Initial UnitAdmin Email</label>
                <input
                  className={styles.input}
                  type="email"
                  value={unitAdminEmail}
                  onChange={(e) => setUnitAdminEmail(e.target.value)}
                  placeholder="unitadmin@example.com"
                />
              </div>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Initial UnitAdmin Yet Vast ID (Optional)</label>
                <input
                  className={styles.input}
                  value={unitAdminUserId}
                  onChange={(e) => setUnitAdminUserId(e.target.value)}
                />
              </div>
              <div className={styles.fieldGroup}>
                <label className={styles.fieldLabel}>Data Store Isolation Mode</label>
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
              {dataStoreMode === "dedicated_firebase_app" && (
                <>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Firebase Project ID</label>
                    <input
                      className={styles.input}
                      value={firebaseProjectId}
                      onChange={(e) => setFirebaseProjectId(e.target.value)}
                    />
                  </div>
                  <div className={styles.fieldGroup}>
                    <label className={styles.fieldLabel}>Firestore Database ID</label>
                    <input
                      className={styles.input}
                      value={firebaseDatabaseId}
                      onChange={(e) => setFirebaseDatabaseId(e.target.value)}
                    />
                  </div>
                </>
              )}
              <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
                <label className={styles.checkboxRow}>
                  <input
                    type="checkbox"
                    checked={activateImmediately}
                    onChange={(e) => setActivateImmediately(e.target.checked)}
                  />
                  Activate unit immediately (status = ACTIVE)
                </label>
              </div>

              <div className={`${styles.modalActions} ${styles.fullWidth}`}>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setShowCreateModal(false)}
                  disabled={busy}
                >
                  Cancel
                </button>
                <button type="submit" className={styles.primaryBtn} disabled={busy}>
                  {busy ? "Creating..." : "Create Unit"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
