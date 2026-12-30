"use client";

import { useState } from "react";
import { Ban, Pencil, Power, RotateCcw, ShieldCheck, Trash2, UserRoundPlus } from "lucide-react";
import lists from "@/components/admin/AdminLists.module.css";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Modal } from "@/components/ui/Modal";
import { SectionCard } from "@/components/ui/SectionCard";
import { Spinner } from "@/components/ui/Spinner";
import { initialsOf } from "@/lib/ui/initials";
import { NEXT_UNIT_STATUSES } from "@/lib/vmv/unit-status";
import type {
  AddUnitAdminInput,
  EmbeddedUnitAdminRecord,
  UnitAdminAssignmentStatus,
  UnitRecord,
  UnitStatus,
  UpdateUnitAdminInput,
} from "@/types/vmv";
import styles from "./UnitEditor.module.css";

const STATUS_MEANINGS: Record<UnitStatus, string> = {
  ACTIVE: "Visitors can see this unit, and its members can use it.",
  PENDING_SETUP: "Only VMV admins can open this unit until it is activated.",
  SUSPENDED: "Nobody but VMV admins can use this unit now. Everything in it is kept.",
  REJECTED: "This unit was turned down. You can reopen it.",
  ARCHIVED: "This unit is closed for good. It cannot be opened again.",
};

interface StatusStep {
  label: string;
  /** What to ask first, for steps that take something away. */
  question?: string;
}

const STATUS_STEPS: Record<UnitStatus, StatusStep> = {
  ACTIVE: { label: "Reactivate Unit" },
  PENDING_SETUP: { label: "Reopen Unit" },
  SUSPENDED: {
    label: "Suspend Unit",
    question:
      "Its visitors, members and administrators cannot use it until you reactivate it. Nothing is deleted.",
  },
  REJECTED: { label: "Reject Unit", question: "It stays closed. You can reopen it later." },
  ARCHIVED: {
    label: "Archive Unit",
    question: "This closes the unit for good. It cannot be undone.",
  },
};

interface UnitStatusPanelProps {
  unit: UnitRecord;
  isBusy: boolean;
  /** Resolves to whether it was changed. */
  onChange: (status: UnitStatus) => Promise<boolean>;
}

/** Opens and closes a unit. */
export function UnitStatusPanel({ unit, isBusy, onChange }: UnitStatusPanelProps) {
  const [asking, setAsking] = useState<UnitStatus | null>(null);
  const nextStatuses = NEXT_UNIT_STATUSES[unit.status];
  const labelOf = (next: UnitStatus) =>
    unit.status === "PENDING_SETUP" && next === "ACTIVE"
      ? "Activate Unit"
      : STATUS_STEPS[next].label;

  return (
    <SectionCard icon={Power} title="Open or Close the Unit" hint={STATUS_MEANINGS[unit.status]}>
      {nextStatuses.length > 0 && (
        <div className={styles.statusButtons}>
          {nextStatuses.map((next) => (
            <button
              key={next}
              type="button"
              className={STATUS_STEPS[next].question ? styles.dangerButton : styles.mainButton}
              disabled={isBusy}
              onClick={() => (STATUS_STEPS[next].question ? setAsking(next) : void onChange(next))}
            >
              {labelOf(next)}
            </button>
          ))}
        </div>
      )}
      {asking && (
        <ConfirmModal
          open
          title={`${labelOf(asking)}?`}
          message={`${unit.name}: ${STATUS_STEPS[asking].question}`}
          confirmLabel={labelOf(asking)}
          variant="danger"
          busy={isBusy}
          onConfirm={async () => {
            await onChange(asking);
            setAsking(null);
          }}
          onCancel={() => setAsking(null)}
          testId="unit-status-confirm"
        />
      )}
    </SectionCard>
  );
}

const ADMIN_STATUS: Record<UnitAdminAssignmentStatus, { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: "Active", tone: "success" },
  SUSPENDED: { label: "Suspended", tone: "warning" },
  REVOKED: { label: "Removed", tone: "neutral" },
};

const adminKey = ({ yvUserId, email }: EmbeddedUnitAdminRecord) =>
  (yvUserId ? `uid:${yvUserId}` : `email:${email}`).toLowerCase();

const nameOf = (admin: EmbeddedUnitAdminRecord) => admin.displayName || admin.email;

export interface UnitAdminRequest {
  method: "POST" | "PATCH" | "DELETE";
  body: AddUnitAdminInput | UpdateUnitAdminInput;
  success: string;
  failure: string;
}

type AdminDialog =
  { kind: "ADD" } | { kind: "EDIT" | "SUSPEND" | "REMOVE"; admin: EmbeddedUnitAdminRecord };

interface UnitAdminsPanelProps {
  unit: UnitRecord;
  isBusy: boolean;
  /** Resolves to whether it was saved. */
  onSave: (request: UnitAdminRequest) => Promise<boolean>;
}

/** Who may manage a unit. Every change here is saved at once. */
export function UnitAdminsPanel({ unit, isBusy, onSave }: UnitAdminsPanelProps) {
  const [dialog, setDialog] = useState<AdminDialog | null>(null);
  const close = () => setDialog(null);

  const update = (
    admin: EmbeddedUnitAdminRecord,
    change: Pick<UpdateUnitAdminInput, "email" | "displayName" | "status">,
    success: string
  ) =>
    onSave({
      method: "PATCH",
      body: { targetYvUserId: admin.yvUserId, targetEmail: admin.email, ...change },
      success,
      failure: "The administrator could not be changed.",
    });

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    const email = field("email");
    const displayName = field("displayName");
    const isDone =
      dialog?.kind === "EDIT"
        ? await update(dialog.admin, { email, displayName }, "The administrator was changed.")
        : await onSave({
            method: "POST",
            body: {
              email,
              displayName: displayName || undefined,
              yvUserId: field("yvUserId") || null,
            },
            success: `${displayName || email} can now manage ${unit.name}.`,
            failure: "The administrator could not be added.",
          });
    if (isDone) close();
  };

  const takeAway = async () => {
    if (dialog?.kind === "SUSPEND") {
      await update(
        dialog.admin,
        { status: "SUSPENDED" },
        `${nameOf(dialog.admin)} can no longer manage ${unit.name}.`
      );
    } else if (dialog?.kind === "REMOVE") {
      await onSave({
        method: "DELETE",
        body: { targetYvUserId: dialog.admin.yvUserId, targetEmail: dialog.admin.email },
        success: `${nameOf(dialog.admin)} was removed.`,
        failure: "The administrator could not be removed.",
      });
    }
    close();
  };

  const edited = dialog?.kind === "EDIT" ? dialog.admin : null;
  return (
    <SectionCard
      icon={ShieldCheck}
      title="Administrators"
      hint="Who can manage this unit. Every change here is saved at once."
      action={
        <button
          type="button"
          className={styles.smallButton}
          disabled={isBusy}
          onClick={() => setDialog({ kind: "ADD" })}
        >
          <UserRoundPlus size={15} aria-hidden="true" />
          Add
        </button>
      }
    >
      {unit.unitAdmins.length === 0 && (
        <p className={styles.hint}>Nobody manages this unit yet. Add the first administrator.</p>
      )}
      <ul className={styles.admins}>
        {unit.unitAdmins.map((admin) => (
          <li key={adminKey(admin)}>
            <div className={lists.person}>
              <span className={lists.initials} aria-hidden="true">
                {initialsOf(nameOf(admin))}
              </span>
              <div>
                <div className={styles.adminName}>
                  <strong>{nameOf(admin)}</strong>
                  <Badge tone={ADMIN_STATUS[admin.status].tone}>
                    {ADMIN_STATUS[admin.status].label}
                  </Badge>
                </div>
                {admin.displayName !== admin.email && <p className={lists.small}>{admin.email}</p>}
                {!admin.yvUserId && <p className={lists.small}>Has not signed in yet</p>}
              </div>
            </div>
            <div className={styles.adminActions}>
              <button
                type="button"
                className={styles.smallButton}
                disabled={isBusy}
                onClick={() => setDialog({ kind: "EDIT", admin })}
              >
                <Pencil size={14} aria-hidden="true" />
                Edit
              </button>
              {admin.status === "ACTIVE" ? (
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={isBusy}
                  onClick={() => setDialog({ kind: "SUSPEND", admin })}
                >
                  <Ban size={14} aria-hidden="true" />
                  Suspend
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.smallButton}
                  disabled={isBusy}
                  onClick={() =>
                    void update(
                      admin,
                      { status: "ACTIVE" },
                      `${nameOf(admin)} can manage ${unit.name} again.`
                    )
                  }
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  Reactivate
                </button>
              )}
              <button
                type="button"
                className={styles.smallDangerButton}
                disabled={isBusy}
                onClick={() => setDialog({ kind: "REMOVE", admin })}
              >
                <Trash2 size={14} aria-hidden="true" />
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>

      {(dialog?.kind === "ADD" || edited) && (
        <Modal
          title={edited ? "Edit Administrator" : "Add Administrator"}
          icon={edited ? <Pencil size={18} /> : <UserRoundPlus size={18} />}
          subtitle={
            edited
              ? edited.yvUserId && `Yet Vast ID: ${edited.yvUserId}`
              : `Somebody who signs in with this email address can manage ${unit.name}. No email is sent, so please tell them yourself.`
          }
          onClose={close}
          isLocked={isBusy}
          isCompact
          maxWidth={540}
          testId="unit-admin-dialog"
        >
          <form className={lists.form} onSubmit={submit}>
            <label className={lists.field}>
              Email Address *
              <input name="email" type="email" required autoFocus defaultValue={edited?.email} />
            </label>
            <label className={lists.field}>
              Name (Optional)
              <input name="displayName" type="text" defaultValue={edited?.displayName} />
            </label>
            {!edited && (
              <label className={lists.field}>
                Yet Vast ID (Optional, only if you know it)
                <input name="yvUserId" type="text" />
              </label>
            )}
            <div className={lists.formActions}>
              <button type="button" className={lists.button} disabled={isBusy} onClick={close}>
                Cancel
              </button>
              <button type="submit" className={lists.mainButton} disabled={isBusy}>
                {isBusy && <Spinner size={16} />}
                {isBusy ? "Saving..." : edited ? "Save" : "Add"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {(dialog?.kind === "SUSPEND" || dialog?.kind === "REMOVE") && (
        <ConfirmModal
          open
          title={dialog.kind === "SUSPEND" ? "Suspend Administrator?" : "Remove Administrator?"}
          message={
            dialog.kind === "SUSPEND"
              ? `${nameOf(dialog.admin)} will not be able to manage ${unit.name} until you reactivate them.`
              : `${nameOf(dialog.admin)} will leave the list and can no longer manage ${unit.name}.`
          }
          confirmLabel={dialog.kind === "SUSPEND" ? "Suspend" : "Remove"}
          variant="danger"
          busy={isBusy}
          onConfirm={() => void takeAway()}
          onCancel={close}
          testId="unit-admin-confirm"
        />
      )}
    </SectionCard>
  );
}
