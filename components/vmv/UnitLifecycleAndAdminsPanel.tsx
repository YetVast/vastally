"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus, Shield, Trash2, UserCheck, UserX } from "lucide-react";
import type { UnitAdminEntry, UnitRecord, UnitStatus } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface UnitLifecycleAndAdminsPanelProps {
  initialUnit: UnitRecord;
}

function statusBadgeClass(status: UnitStatus): string {
  if (status === "ACTIVE") return styles.badgeSuccess;
  if (status === "PENDING_SETUP" || status === "PENDING") return styles.badgeWarning;
  if (status === "SUSPENDED" || status === "REJECTED") return styles.badgeDanger;
  return styles.badgeNeutral;
}

function adminBadgeClass(status: UnitAdminEntry["status"]): string {
  if (status === "ACTIVE") return styles.badgeSuccess;
  if (status === "SUSPENDED") return styles.badgeWarning;
  return styles.badgeDanger;
}

export function UnitLifecycleAndAdminsPanel({
  initialUnit,
}: UnitLifecycleAndAdminsPanelProps) {
  const router = useRouter();
  const [unit, setUnit] = useState<UnitRecord>(initialUnit);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [newEmail, setNewEmail] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newYvUserId, setNewYvUserId] = useState("");

  const unitAdmins = unit.unitAdmins || [];

  const handleStatusChange = async (nextStatus: UnitStatus) => {
    if (busyAction) return;
    setBusyAction(`status:${nextStatus}`);
    setError("");
    setSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Failed to update status to ${nextStatus}.`);
      }
      if (data.unit) {
        setUnit(data.unit as UnitRecord);
      }
      setSuccess(`Unit lifecycle status updated to ${nextStatus}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status update failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busyAction) return;
    setBusyAction("add-admin");
    setError("");
    setSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/admins`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: newEmail.trim(),
            displayName: newDisplayName.trim() || undefined,
            yvUserId: newYvUserId.trim() || undefined,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to assign UnitAdmin.");
      }
      if (data.unit) {
        setUnit(data.unit as UnitRecord);
      }
      setNewEmail("");
      setNewDisplayName("");
      setNewYvUserId("");
      setSuccess("UnitAdmin assignment saved to unit document.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to assign UnitAdmin.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateAdminStatus = async (
    assignmentId: string,
    status: UnitAdminEntry["status"]
  ) => {
    if (busyAction) return;
    setBusyAction(`admin:${assignmentId}:${status}`);
    setError("");
    setSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/admins`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ assignmentId, status }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to update UnitAdmin assignment.");
      }
      if (data.unit) {
        setUnit(data.unit as UnitRecord);
      }
      setSuccess(`UnitAdmin assignment set to ${status}.`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update assignment.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemoveAdmin = async (assignmentId: string) => {
    if (busyAction) return;
    setBusyAction(`remove:${assignmentId}`);
    setError("");
    setSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unit.unitId)}/admins?assignmentId=${encodeURIComponent(assignmentId)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to remove UnitAdmin assignment.");
      }
      if (data.unit) {
        setUnit(data.unit as UnitRecord);
      }
      setSuccess("UnitAdmin removed from this unit.");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to remove assignment.");
    } finally {
      setBusyAction(null);
    }
  };

  const isPending = unit.status === "PENDING_SETUP" || unit.status === "PENDING";
  const canActivate = isPending || unit.status === "SUSPENDED" || unit.status === "REJECTED";
  const canSuspend = unit.status === "ACTIVE" || isPending;
  const canReject = isPending;
  const canArchive = unit.status !== "ARCHIVED";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", marginTop: "1.25rem" }}>
      {error && (
        <div className={styles.alertError} role="alert">
          {error}
        </div>
      )}
      {success && (
        <div className={styles.alertSuccess} role="status">
          {success}
        </div>
      )}

      <section className={styles.card} aria-label="Unit lifecycle status">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
          <div>
            <h2 className={styles.unitCardName} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
              <Shield size={16} />
              Unit Lifecycle Status
            </h2>
            <p className={styles.fieldHint} style={{ marginTop: "0.25rem" }}>
              Business lifecycle status is stored independently from technical provisioning progress.
            </p>
          </div>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <span className={`${styles.badge} ${statusBadgeClass(unit.status)}`}>
              Status: {unit.status}
            </span>
            <span className={`${styles.badge} ${styles.badgeNeutral}`}>
              Provisioning: {unit.provisioningState?.stage || unit.dataStoreConfig?.provisioningStatus || "UNKNOWN"}
            </span>
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.85rem" }}>
          {canActivate && (
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={busyAction !== null}
              onClick={() => void handleStatusChange("ACTIVE")}
            >
              {busyAction === "status:ACTIVE" && <Loader2 size={14} />}
              {unit.status === "SUSPENDED" ? "Reactivate Unit" : "Approve / Activate"}
            </button>
          )}
          {canSuspend && (
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={busyAction !== null}
              onClick={() => void handleStatusChange("SUSPENDED")}
            >
              {busyAction === "status:SUSPENDED" && <Loader2 size={14} />}
              Suspend Unit
            </button>
          )}
          {canReject && (
            <button
              type="button"
              className={styles.dangerBtn}
              disabled={busyAction !== null}
              onClick={() => void handleStatusChange("REJECTED")}
            >
              {busyAction === "status:REJECTED" && <Loader2 size={14} />}
              Reject Unit
            </button>
          )}
          {canArchive && (
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={busyAction !== null}
              onClick={() => void handleStatusChange("ARCHIVED")}
            >
              {busyAction === "status:ARCHIVED" && <Loader2 size={14} />}
              Archive Unit
            </button>
          )}
        </div>
      </section>

      <section className={styles.card} aria-label="UnitAdmin assignments">
        <h2 className={styles.unitCardName}>UnitAdmin Assignments (Embedded)</h2>
        <p className={styles.fieldHint} style={{ marginTop: "0.25rem" }}>
          Stored inside <code>vmv_units/{unit.unitId}</code>. Changes here affect only this unit.
          Yet Vast Auth does not expose a consumer-app user search API, so email invites bind to
          the verified <code>yvUserId</code> automatically on first sign-in (or enter a known verified ID).
        </p>

        <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem", marginTop: "0.85rem" }}>
          {unitAdmins.length === 0 ? (
            <p className={styles.emptyText}>No UnitAdmin entries assigned to this unit yet.</p>
          ) : (
            unitAdmins.map((entry) => (
              <div
                key={entry.assignmentId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "0.75rem",
                  flexWrap: "wrap",
                  padding: "0.65rem 0.85rem",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "0.2rem" }}>
                  <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                    <strong>{entry.displayName || entry.email}</strong>
                    <span className={`${styles.badge} ${adminBadgeClass(entry.status)}`}>
                      {entry.status}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.82rem", color: "var(--muted-foreground)" }}>
                    {entry.email || "No email"} ·{" "}
                    {entry.yvUserId ? (
                      <>
                        yvUserId: <code className={styles.monoCode}>{entry.yvUserId}</code>
                      </>
                    ) : (
                      "Awaiting first Yet Vast Auth sign-in"
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  {entry.status !== "ACTIVE" ? (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={busyAction !== null}
                      onClick={() => void handleUpdateAdminStatus(entry.assignmentId, "ACTIVE")}
                    >
                      <UserCheck size={14} />
                      Activate
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      disabled={busyAction !== null}
                      onClick={() => void handleUpdateAdminStatus(entry.assignmentId, "SUSPENDED")}
                    >
                      <UserX size={14} />
                      Suspend
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.dangerBtn}
                    disabled={busyAction !== null}
                    onClick={() => void handleRemoveAdmin(entry.assignmentId)}
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <form
          onSubmit={(e) => void handleAddAdmin(e)}
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "0.6rem",
            marginTop: "1rem",
            paddingTop: "1rem",
            borderTop: "1px solid var(--border)",
            alignItems: "end",
          }}
        >
          <div className={styles.fieldGroup}>
            <label htmlFor="assign-admin-email" className={styles.fieldLabel}>
              Email Address
            </label>
            <input
              id="assign-admin-email"
              type="email"
              className={styles.input}
              placeholder="admin@example.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label htmlFor="assign-admin-name" className={styles.fieldLabel}>
              Display Name (optional)
            </label>
            <input
              id="assign-admin-name"
              type="text"
              className={styles.input}
              placeholder="Coordinator Name"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
            />
          </div>
          <div className={styles.fieldGroup}>
            <label htmlFor="assign-admin-yvuid" className={styles.fieldLabel}>
              Verified yvUserId (optional)
            </label>
            <input
              id="assign-admin-yvuid"
              type="text"
              className={styles.input}
              placeholder="yv_..."
              value={newYvUserId}
              onChange={(e) => setNewYvUserId(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className={styles.primaryBtn}
            disabled={busyAction !== null || (!newEmail.trim() && !newYvUserId.trim())}
          >
            {busyAction === "add-admin" ? <Loader2 size={14} /> : <Plus size={14} />}
            Assign UnitAdmin
          </button>
        </form>
      </section>
    </div>
  );
}
