"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, RefreshCw, ShieldAlert, UserPlus } from "lucide-react";
import type { UnitAdminAssignmentRecord, UnitRecord } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvUnitAdminsClientProps {
  initialAssignments: UnitAdminAssignmentRecord[];
  units: UnitRecord[];
}

export function VmvUnitAdminsClient({
  initialAssignments,
  units,
}: VmvUnitAdminsClientProps) {
  const [assignments, setAssignments] =
    useState<UnitAdminAssignmentRecord[]>(initialAssignments);
  const [unitId, setUnitId] = useState(units[0]?.unitId || "");
  const [email, setEmail] = useState("");
  const [yvUserId, setYvUserId] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [reassignTargets, setReassignTargets] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const refresh = async () => {
    const res = await fetch("/api/vmv-admin/unit-admins");
    if (res.ok) {
      const data = await res.json();
      setAssignments(data.assignments || []);
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch("/api/vmv-admin/unit-admins", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId,
          email,
          yvUserId: yvUserId || undefined,
          displayName: displayName || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to assign UnitAdmin.");
      setEmail("");
      setYvUserId("");
      setDisplayName("");
      setSuccess("UnitAdmin assignment saved.");
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleAction = async (
    assignmentId: string,
    action: "SUSPEND" | "REVOKE" | "REACTIVATE" | "REASSIGN",
    targetUnitId?: string
  ) => {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/unit-admins/${encodeURIComponent(assignmentId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, targetUnitId }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Action failed.");
      setSuccess(`Updated assignment (${action}).`);
      await refresh();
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
          <h1 className={styles.title}>UnitAdmin Management</h1>
          <p className={styles.subtitle}>
            Assign UnitAdmins to matrimony units, review account binding status, reassign units, or suspend/revoke access.
          </p>
        </div>
        <button type="button" className={styles.secondaryBtn} onClick={refresh}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {success && (
        <div className={styles.alertSuccess}>
          <CheckCircle2 size={16} />
          <span>{success}</span>
        </div>
      )}
      {error && <div className={styles.alertError}>{error}</div>}

      <section className={styles.card}>
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>
            <UserPlus size={18} color="var(--primary)" /> Assign UnitAdmin
          </h2>
        </div>

        <form onSubmit={handleAssign} className={styles.formGrid}>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Target Unit *</label>
            <select
              className={styles.select}
              required
              value={unitId}
              onChange={(e) => setUnitId(e.target.value)}
            >
              <option value="">Select unit...</option>
              {units.map((u) => (
                <option key={u.unitId} value={u.unitId}>
                  {u.displayName} (/{u.slug})
                </option>
              ))}
            </select>
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>UnitAdmin Email *</label>
            <input
              className={styles.input}
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="unitadmin@example.com"
            />
          </div>
          <div className={styles.fieldGroup}>
            <label className={styles.fieldLabel}>Yet Vast User ID (Optional)</label>
            <input
              className={styles.input}
              value={yvUserId}
              onChange={(e) => setYvUserId(e.target.value)}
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
          <div className={`${styles.fieldGroup} ${styles.fullWidth}`}>
            <button type="submit" className={styles.primaryBtn} disabled={busy || !unitId}>
              Assign UnitAdmin
            </button>
          </div>
        </form>
      </section>

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>UnitAdmin</th>
              <th>Yet Vast Identity</th>
              <th>Assigned Unit</th>
              <th>Status</th>
              <th>Assigned</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {assignments.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: "center", padding: "2rem" }}>
                  No UnitAdmin assignments exist yet.
                </td>
              </tr>
            ) : (
              assignments.map((a) => (
                <tr key={a.assignmentId}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{a.displayName}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--muted-foreground)" }}>
                      {a.email}
                    </div>
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>
                    {a.yvUserId ? (
                      <code>{a.yvUserId}</code>
                    ) : (
                      <span style={{ color: "var(--muted-foreground)" }}>Pending Google link</span>
                    )}
                  </td>
                  <td>
                    <Link
                      href={`/vmv-admin/units/${encodeURIComponent(a.unitId)}`}
                      className={styles.monoCode}
                    >
                      /{a.unitSlug}
                    </Link>
                  </td>
                  <td>
                    <span
                      className={`${styles.badge} ${
                        a.status === "ACTIVE"
                          ? styles.badgeSuccess
                          : a.status === "SUSPENDED"
                            ? styles.badgeWarning
                            : styles.badgeDanger
                      }`}
                    >
                      {a.status}
                    </span>
                  </td>
                  <td style={{ fontSize: "0.8rem" }}>
                    {new Date(a.assignedAt).toLocaleDateString()}
                  </td>
                  <td>
                    <div className={styles.filterGroup}>
                      {units.length > 1 && (
                        <>
                          <select
                            className={styles.select}
                            style={{ width: "auto" }}
                            value={reassignTargets[a.assignmentId] ?? a.unitId}
                            onChange={(e) =>
                              setReassignTargets((prev) => ({
                                ...prev,
                                [a.assignmentId]: e.target.value,
                              }))
                            }
                          >
                            {units.map((u) => (
                              <option key={u.unitId} value={u.unitId}>
                                /{u.slug}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={
                              busy ||
                              (reassignTargets[a.assignmentId] ?? a.unitId) === a.unitId
                            }
                            onClick={() =>
                              handleAction(
                                a.assignmentId,
                                "REASSIGN",
                                reassignTargets[a.assignmentId]
                              )
                            }
                          >
                            Reassign
                          </button>
                        </>
                      )}

                      {a.status === "ACTIVE" ? (
                        <>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={busy}
                            onClick={() => handleAction(a.assignmentId, "SUSPEND")}
                          >
                            Suspend
                          </button>
                          <button
                            type="button"
                            className={styles.dangerBtn}
                            disabled={busy}
                            onClick={() => handleAction(a.assignmentId, "REVOKE")}
                          >
                            <ShieldAlert size={14} /> Revoke
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={styles.primaryBtn}
                          disabled={busy}
                          onClick={() => handleAction(a.assignmentId, "REACTIVATE")}
                        >
                          Reactivate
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
    </>
  );
}
