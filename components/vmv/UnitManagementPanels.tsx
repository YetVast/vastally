"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";
import { NEXT_UNIT_STATUSES } from "@/lib/vmv/unit-status";
import type {
  AddUnitAdminInput,
  EmbeddedUnitAdminRecord,
  UnitRecord,
  UnitStatus,
  UpdateUnitAdminInput,
} from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

const STATUS_BADGES: Record<string, string> = {
  ACTIVE: styles.badgeSuccess,
  PENDING_SETUP: styles.badgeWarning,
  SUSPENDED: styles.badgeDanger,
  REJECTED: styles.badgeDanger,
};

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  return (
    <span className={`${styles.badge} ${STATUS_BADGES[status] ?? styles.badgeNeutral}`}>
      {status}
    </span>
  );
}

const STATUS_BUTTONS: Record<UnitStatus, { label: string; className: string }> = {
  ACTIVE: { label: "Reactivate Unit", className: styles.primaryBtn },
  PENDING_SETUP: { label: "Reopen Unit", className: styles.secondaryBtn },
  SUSPENDED: { label: "Suspend Unit", className: styles.secondaryBtn },
  REJECTED: { label: "Reject", className: styles.dangerBtn },
  ARCHIVED: { label: "Archive Unit", className: styles.dangerBtn },
};

export function UnitStatusPanel({
  status,
  isBusy,
  isChanging,
  onChange,
}: {
  status: UnitStatus;
  isBusy: boolean;
  isChanging: boolean;
  onChange: (status: UnitStatus) => void;
}) {
  const nextStatuses = NEXT_UNIT_STATUSES[status];
  return (
    <section className={styles.panelCard} aria-label="Unit lifecycle management">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>Unit Lifecycle Status</h2>
          <p className={styles.fieldHint}>
            Business lifecycle status is stored independently from technical provisioning state.
          </p>
        </div>
        <UnitStatusBadge status={status} />
      </div>
      {nextStatuses.length === 0 ? (
        <p className={styles.emptyText}>
          This unit is archived and no further status transitions are permitted.
        </p>
      ) : (
        <div className={styles.statusControlsRow}>
          {nextStatuses.map((next) => (
            <button
              key={next}
              type="button"
              className={STATUS_BUTTONS[next].className}
              disabled={isBusy}
              onClick={() => onChange(next)}
            >
              {isChanging && <Spinner />}
              {status === "PENDING_SETUP" && next === "ACTIVE"
                ? "Approve / Activate"
                : STATUS_BUTTONS[next].label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const ADMIN_STATUS_BADGES: Record<string, string> = {
  ACTIVE: styles.badgeSuccess,
  SUSPENDED: styles.badgeWarning,
};

const adminKey = ({ yvUserId, email }: EmbeddedUnitAdminRecord) =>
  (yvUserId ? `uid:${yvUserId}` : `email:${email}`).toLowerCase();

interface AdminRowProps {
  admin: EmbeddedUnitAdminRecord;
  isBusy: boolean;
  onUpdate: (change: Pick<UpdateUnitAdminInput, "email" | "displayName" | "status">) => Promise<boolean>;
  onRemove: () => void;
}

function AdminRow({ admin, isBusy, onUpdate, onRemove }: AdminRowProps) {
  const [draft, setDraft] = useState<{ displayName: string; email: string } | null>(null);

  if (draft) {
    return (
      <div className={styles.listItem}>
        <div className={styles.formGrid} style={{ width: "100%" }}>
          <input
            type="text"
            aria-label="Edit UnitAdmin name"
            className={styles.input}
            value={draft.displayName}
            onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
            disabled={isBusy}
          />
          <input
            type="email"
            aria-label="Edit UnitAdmin email"
            className={styles.input}
            value={draft.email}
            onChange={(event) => setDraft({ ...draft, email: event.target.value })}
            disabled={isBusy}
          />
          <div className={styles.adminRowActions}>
            <button
              type="button"
              className={styles.primaryBtn}
              disabled={isBusy}
              onClick={async () => {
                if (await onUpdate(draft)) setDraft(null);
              }}
            >
              Save
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={isBusy}
              onClick={() => setDraft(null)}
            >
              Cancel Edit
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isActive = admin.status === "ACTIVE";
  return (
    <div className={styles.listItem}>
      <div className={styles.adminSummary}>
        <div className={styles.adminNameRow}>
          <strong>{admin.displayName || admin.email}</strong>
          <span
            className={`${styles.badge} ${ADMIN_STATUS_BADGES[admin.status] ?? styles.badgeDanger}`}
          >
            {admin.status}
          </span>
        </div>
        <span className={styles.fieldHint}>
          {admin.email} ·{" "}
          {admin.yvUserId ? (
            <>
              Yet Vast ID: <code className={styles.monoCode}>{admin.yvUserId}</code>
            </>
          ) : (
            "Pending first Yet Vast Auth sign-in"
          )}
        </span>
      </div>
      <div className={styles.adminRowActions}>
        <button
          type="button"
          className={styles.secondaryBtn}
          disabled={isBusy}
          onClick={() => setDraft({ displayName: admin.displayName || "", email: admin.email })}
        >
          Edit
        </button>
        <button
          type="button"
          className={styles.secondaryBtn}
          disabled={isBusy}
          onClick={() => void onUpdate({ status: isActive ? "SUSPENDED" : "ACTIVE" })}
        >
          {isActive ? "Suspend" : "Reactivate"}
        </button>
        <button type="button" className={styles.dangerBtn} disabled={isBusy} onClick={onRemove}>
          Remove
        </button>
      </div>
    </div>
  );
}

export interface UnitAdminRequest {
  method: "POST" | "PATCH" | "DELETE";
  body: AddUnitAdminInput | UpdateUnitAdminInput;
  success: string;
  failure: string;
}

const NEW_ADMIN = { email: "", displayName: "", yvUserId: "" };
const NEW_ADMIN_FIELDS = [
  { name: "email", type: "email", label: "Add UnitAdmin Email *", placeholder: "coordinator@example.com" },
  { name: "displayName", type: "text", label: "Name (optional)", placeholder: "Coordinator name" },
  {
    name: "yvUserId",
    type: "text",
    label: "Verified Yet Vast User ID (optional)",
    placeholder: "Leave blank for email invite",
  },
] as const;

export function UnitAdminsPanel({
  unit,
  isBusy,
  onSave,
}: {
  unit: UnitRecord;
  isBusy: boolean;
  /** Resolves to whether it was saved. */
  onSave: (request: UnitAdminRequest) => Promise<boolean>;
}) {
  const [newAdmin, setNewAdmin] = useState(NEW_ADMIN);

  const add = async () => {
    const added = await onSave({
      method: "POST",
      body: {
        email: newAdmin.email.trim(),
        displayName: newAdmin.displayName.trim() || undefined,
        yvUserId: newAdmin.yvUserId.trim() || null,
      },
      success: "UnitAdmin assignment added.",
      failure: "Failed to add UnitAdmin.",
    });
    if (added) setNewAdmin(NEW_ADMIN);
  };

  return (
    <section className={styles.panelCard} aria-label="Embedded UnitAdmin assignments">
      <div className={styles.panelHeader}>
        <div>
          <h2 className={styles.panelTitle}>UnitAdmin Assignments</h2>
          <p className={styles.fieldHint}>
            Stored directly inside this unit document using verified Yet Vast Auth identities.
          </p>
        </div>
      </div>

      <div className={styles.listStack}>
        {unit.unitAdmins.length === 0 && (
          <p className={styles.emptyText}>No UnitAdmin assignments on this unit yet.</p>
        )}
        {unit.unitAdmins.map((admin) => {
          const target = { targetYvUserId: admin.yvUserId, targetEmail: admin.email };
          return (
            <AdminRow
              key={adminKey(admin)}
              admin={admin}
              isBusy={isBusy}
              onUpdate={(change) =>
                onSave({
                  method: "PATCH",
                  body: { ...target, ...change },
                  success: "UnitAdmin assignment updated.",
                  failure: "Failed to update UnitAdmin assignment.",
                })
              }
              onRemove={() =>
                void onSave({
                  method: "DELETE",
                  body: target,
                  success: "UnitAdmin assignment removed.",
                  failure: "Failed to remove UnitAdmin assignment.",
                })
              }
            />
          );
        })}
      </div>

      <div className={`${styles.formGrid} ${styles.newAdminForm}`}>
        {NEW_ADMIN_FIELDS.map(({ name, type, label, placeholder }) => (
          <div key={name} className={styles.fieldGroup}>
            <label htmlFor={`new-admin-${name}`} className={styles.fieldLabel}>
              {label}
            </label>
            <input
              id={`new-admin-${name}`}
              type={type}
              className={styles.input}
              value={newAdmin[name]}
              onChange={(event) => setNewAdmin({ ...newAdmin, [name]: event.target.value })}
              placeholder={placeholder}
              disabled={isBusy}
            />
          </div>
        ))}
        <div className={styles.fieldGroup} style={{ justifyContent: "flex-end" }}>
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={isBusy || !newAdmin.email.trim()}
            onClick={() => void add()}
          >
            <Plus size={15} />
            Add UnitAdmin
          </button>
        </div>
      </div>
    </section>
  );
}
