"use client";

import { useEffect, useMemo, useState } from "react";
import { Ban, Check, Plus, RefreshCw, RotateCcw, Search, X } from "lucide-react";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { useApiData } from "@/lib/client/useApiData";
import { errorMessage } from "@/lib/errors";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { VmvSeekerAdminDto, VmvSeekerStatus } from "@/types/vmv-seeker";
import styles from "./UnitAdminPanels.module.css";

interface MembersPanelProps {
  unitSlug: string;
  unitDisplayName: string;
  onWaitingCountChange: (waiting: number) => void;
}

const STATUS: Record<VmvSeekerStatus, { label: string; badge: string }> = {
  PENDING_APPROVAL: { label: "Waiting for Approval", badge: styles.badgePending },
  PENDING_IDENTITY: { label: "Invited", badge: styles.badgeNeutral },
  ACTIVE: { label: "Active", badge: styles.badgeActive },
  SUSPENDED: { label: "Suspended", badge: styles.badgeSuspended },
};

/** Waiting people come first, everybody else in the order they registered, newest on top. */
const byUrgency = (a: VmvSeekerAdminDto, b: VmvSeekerAdminDto) =>
  Number(b.status === "PENDING_APPROVAL") - Number(a.status === "PENDING_APPROVAL") ||
  b.createdAt.localeCompare(a.createdAt);

type Dialog = { kind: "INVITE" } | { kind: "SUSPEND"; member: VmvSeekerAdminDto };

/** Who may use this bureau: requests to join, invitations and suspensions. */
export function MembersPanel({
  unitSlug,
  unitDisplayName,
  onWaitingCountChange,
}: MembersPanelProps) {
  const { notify } = useNotification();
  const endpoint = `${unitPaths(unitSlug).api}/admin/seeker-registrations`;
  const { data, error: loadError, reload } = useApiData<{ seekers: VmvSeekerAdminDto[] }>(
    endpoint,
    "Failed to load members."
  );
  const members = useMemo(() => data && [...data.seekers].sort(byUrgency), [data]);
  const [actionError, setActionError] = useState("");
  const error = actionError || loadError;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<VmvSeekerStatus | "">("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dialogError, setDialogError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!members) return;
    onWaitingCountChange(members.filter((item) => item.status === "PENDING_APPROVAL").length);
  }, [members, onWaitingCountChange]);

  const changeStatus = async (
    member: VmvSeekerAdminDto,
    action: "APPROVE" | "SUSPEND" | "REACTIVATE",
    reason?: string
  ) => {
    await apiJson(`${endpoint}/${encodeURIComponent(member.seekerId)}`, {
      method: "PATCH",
      body: { action, ...(reason ? { reason } : {}) },
      errorMessage: "Failed to update the member.",
    });
    const done = { APPROVE: "can now sign in", SUSPEND: "no longer has access", REACTIVATE: "has access again" };
    notify({ type: "success", message: `${member.displayName || member.email} ${done[action]}.` });
    await reload();
  };

  const letIn = async (member: VmvSeekerAdminDto) => {
    setBusy(true);
    setActionError("");
    try {
      await changeStatus(member, member.status === "SUSPENDED" ? "REACTIVATE" : "APPROVE");
    } catch (err) {
      setActionError(errorMessage(err, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const openDialog = (next: Dialog) => {
    setDialogError("");
    setDialog(next);
  };

  const submitDialog = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!dialog) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    setBusy(true);
    setDialogError("");
    try {
      if (dialog.kind === "SUSPEND") {
        await changeStatus(dialog.member, "SUSPEND", field("reason"));
      } else {
        await apiJson(endpoint, {
          body: { email: field("email"), displayName: field("displayName") || undefined },
          errorMessage: "Failed to invite the member.",
        });
        notify({ type: "success", message: `${field("email")} can now join.` });
        await reload();
      }
      setDialog(null);
    } catch (err) {
      setDialogError(errorMessage(err, "Something went wrong. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const wanted = search.trim().toLowerCase();
  const visible = members?.filter(
    (member) =>
      (!status || member.status === status) &&
      `${member.displayName ?? ""} ${member.email}`.toLowerCase().includes(wanted)
  );
  const declining = dialog?.kind === "SUSPEND" && dialog.member.status === "PENDING_APPROVAL";

  return (
    <section className={styles.panel} aria-label="Members" data-testid="members-panel">
      <div className={styles.toolbar}>
        <label className={styles.searchBox}>
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search by name or email..."
            aria-label="Search members by name or email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className={styles.actionsCell}>
          <select
            className={styles.filterSelect}
            aria-label="Filter members by status"
            value={status}
            onChange={(event) => setStatus(event.target.value as VmvSeekerStatus | "")}
          >
            <option value="">All Statuses</option>
            {Object.entries(STATUS).map(([value, { label }]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="Refresh members"
            onClick={() => {
              setActionError("");
              void reload();
            }}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => openDialog({ kind: "INVITE" })}
          >
            <Plus size={15} aria-hidden="true" />
            Invite Member
          </button>
        </div>
      </div>

      {error && (
        <div className={styles.errorBanner} role="alert">
          {error}
        </div>
      )}

      <div className={styles.tableContainer}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Member</th>
              <th>Status</th>
              <th>Joined Through</th>
              <th>Since</th>
              <th>Access</th>
            </tr>
          </thead>
          <tbody>
            {!visible?.length ? (
              <tr>
                <td colSpan={5} className={styles.emptyCell}>
                  {visible ? `No members found for ${unitDisplayName}.` : "Loading members..."}
                </td>
              </tr>
            ) : (
              visible.map((member) => (
                <tr key={member.seekerId}>
                  <td>
                    <div className={styles.strong}>{member.displayName || member.email}</div>
                    {member.displayName && <div className={styles.mutedText}>{member.email}</div>}
                    {member.emailVerified === false && (
                      <div className={styles.warningText}>Email not verified</div>
                    )}
                  </td>
                  <td>
                    <span className={`${styles.badge} ${STATUS[member.status].badge}`}>
                      {STATUS[member.status].label}
                    </span>
                    {member.status === "SUSPENDED" && member.suspensionReason && (
                      <div className={styles.mutedText}>{member.suspensionReason}</div>
                    )}
                  </td>
                  <td>
                    {member.registrationSource === "UNIT_ADMIN_CREATED"
                      ? "Invitation"
                      : "Own request"}
                  </td>
                  <td>
                    {new Date(member.createdAt).toLocaleDateString()}
                    {member.lastLoginAt && (
                      <div className={styles.mutedText}>
                        Last visit: {new Date(member.lastLoginAt).toLocaleDateString()}
                      </div>
                    )}
                  </td>
                  <td>
                    <div className={styles.actionsCell}>
                      {(member.status === "PENDING_APPROVAL" || member.status === "SUSPENDED") && (
                        <button
                          type="button"
                          className={
                            member.status === "SUSPENDED" ? styles.secondaryBtn : styles.primaryBtn
                          }
                          disabled={busy}
                          onClick={() => letIn(member)}
                        >
                          {member.status === "SUSPENDED" ? (
                            <>
                              <RotateCcw size={14} aria-hidden="true" />
                              Reactivate
                            </>
                          ) : (
                            <>
                              <Check size={14} aria-hidden="true" />
                              Approve
                            </>
                          )}
                        </button>
                      )}
                      {member.status !== "SUSPENDED" && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={busy}
                          onClick={() => openDialog({ kind: "SUSPEND", member })}
                        >
                          {member.status === "PENDING_APPROVAL" ? (
                            <>
                              <X size={14} aria-hidden="true" />
                              Decline
                            </>
                          ) : (
                            <>
                              <Ban size={14} aria-hidden="true" />
                              Suspend
                            </>
                          )}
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

      {dialog && (
        <div className={styles.modalOverlay}>
          <form
            className={styles.modalContent}
            role="dialog"
            aria-modal="true"
            aria-labelledby="member-dialog-title"
            onSubmit={submitDialog}
          >
            <h2 id="member-dialog-title" className={styles.modalTitle}>
              {dialog.kind === "INVITE"
                ? "Invite Member"
                : declining
                  ? "Decline Request to Join"
                  : "Suspend Member"}
            </h2>
            {dialog.kind === "INVITE" ? (
              <>
                <p className={styles.modalSubtitle}>
                  Somebody who signs in with this verified email address joins {unitDisplayName}{" "}
                  without waiting for approval. No email is sent, so please tell them yourself.
                </p>
                <label className={styles.field}>
                  Email Address *
                  <input name="email" type="email" required className={styles.input} autoFocus />
                </label>
                <label className={styles.field}>
                  Name (Optional)
                  <input name="displayName" type="text" maxLength={120} className={styles.input} />
                </label>
              </>
            ) : (
              <>
                <p className={styles.modalSubtitle}>
                  {dialog.member.displayName || dialog.member.email} will not be able to use{" "}
                  {unitDisplayName}. You can reactivate them later.
                </p>
                <label className={styles.field}>
                  Reason (Optional, for the bureau only)
                  <textarea name="reason" className={styles.textarea} />
                </label>
              </>
            )}
            {dialogError && (
              <div className={styles.errorBanner} role="alert">
                {dialogError}
              </div>
            )}
            <div className={styles.modalActions}>
              <button
                type="button"
                className={styles.secondaryBtn}
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                Cancel
              </button>
              <button type="submit" className={styles.primaryBtn} disabled={busy}>
                {busy
                  ? "Saving..."
                  : dialog.kind === "INVITE"
                    ? "Invite"
                    : declining
                      ? "Decline"
                      : "Suspend"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
