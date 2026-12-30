"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  Check,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  UserRoundPlus,
  UsersRound,
  X,
} from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingOverlay } from "@/components/ui/LoadingOverlay";
import { Modal } from "@/components/ui/Modal";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { useApiData } from "@/lib/client/useApiData";
import { errorMessage } from "@/lib/errors";
import { initialsOf } from "@/lib/ui/initials";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { VmvSeekerAdminDto, VmvSeekerStatus } from "@/types/vmv-seeker";
import styles from "./AdminLists.module.css";

interface MembersPanelProps {
  unitSlug: string;
  unitDisplayName: string;
  onWaitingCountChange: (waiting: number) => void;
}

const STATUS: Record<VmvSeekerStatus, { label: string; tone: BadgeTone }> = {
  PENDING_APPROVAL: { label: "Waiting for Approval", tone: "warning" },
  ACTIVE: { label: "Active", tone: "success" },
  PENDING_IDENTITY: { label: "Invited", tone: "brand" },
  SUSPENDED: { label: "Suspended", tone: "danger" },
};
const FILTERS: Array<{ status: VmvSeekerStatus | ""; label: string }> = [
  { status: "", label: "Everybody" },
  ...(Object.keys(STATUS) as VmvSeekerStatus[]).map((status) => ({
    status,
    label: STATUS[status].label,
  })),
];

const nameOf = (member: VmvSeekerAdminDto) => member.displayName || member.email;
const dateOf = (moment: string) =>
  new Date(moment).toLocaleDateString(undefined, { dateStyle: "medium" });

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
  const {
    data,
    error: loadError,
    reload,
  } = useApiData<{ seekers: VmvSeekerAdminDto[] }>(endpoint, "Failed to load members.");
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
    const done = {
      APPROVE: "can now sign in",
      SUSPEND: "no longer has access",
      REACTIVATE: "has access again",
    };
    notify({ type: "success", message: `${nameOf(member)} ${done[action]}.` });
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
        <label className={styles.search}>
          <input
            type="search"
            placeholder="Search by name or email..."
            aria-label="Search members by name or email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Search size={17} aria-hidden="true" />
        </label>
        <div className={styles.toolbarEnd}>
          <button
            type="button"
            className={styles.roundButton}
            title="Refresh members"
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
            className={styles.mainButton}
            onClick={() => openDialog({ kind: "INVITE" })}
          >
            <UserRoundPlus size={16} aria-hidden="true" />
            Invite Member
          </button>
        </div>
      </div>

      <div className={styles.chips} role="group" aria-label="Filter members by status">
        {FILTERS.map((filter) => (
          <button
            key={filter.label}
            type="button"
            className={styles.chip}
            aria-pressed={status === filter.status}
            onClick={() => setStatus(filter.status)}
          >
            {filter.label}
            {members && (
              <span>
                {members.filter((item) => !filter.status || item.status === filter.status).length}
              </span>
            )}
          </button>
        ))}
      </div>

      <ErrorBanner message={error} />

      <LoadingOverlay visible={!members && !error} message="Loading members..." mode="inline" />
      {members?.length === 0 && (
        <EmptyState icon={UsersRound} title="No Members Yet">
          People who ask to join {unitDisplayName} appear here, and so does everybody you invite.
        </EmptyState>
      )}
      {members && members.length > 0 && visible?.length === 0 && (
        <EmptyState
          icon={SearchX}
          title="Nobody Fits"
          actions={
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                setSearch("");
                setStatus("");
              }}
            >
              Show Everybody
            </button>
          }
        >
          No member of {unitDisplayName} matches the search and the filter.
        </EmptyState>
      )}
      {visible && visible.length > 0 && (
        <div className={styles.list}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Member</th>
                <th>Status</th>
                <th>Joined Through</th>
                <th>Since</th>
                <th className={styles.end}>Access</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((member) => (
                <tr
                  key={member.seekerId}
                  className={`${styles.member} ${
                    member.status === "PENDING_APPROVAL" ? styles.waits : ""
                  }`}
                >
                  <td>
                    <div className={styles.person}>
                      <span className={styles.initials} aria-hidden="true">
                        {initialsOf(nameOf(member))}
                      </span>
                      <div>
                        <div className={styles.name}>{nameOf(member)}</div>
                        {member.displayName && <div className={styles.small}>{member.email}</div>}
                        {member.emailVerified === false && (
                          <div className={styles.warning}>Email not verified</div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>
                    <Badge tone={STATUS[member.status].tone}>{STATUS[member.status].label}</Badge>
                    {member.status === "SUSPENDED" && member.suspensionReason && (
                      <div className={styles.small}>{member.suspensionReason}</div>
                    )}
                  </td>
                  <td>
                    {member.registrationSource === "UNIT_ADMIN_CREATED"
                      ? "Invitation"
                      : "Own request"}
                  </td>
                  <td>
                    {dateOf(member.createdAt)}
                    {member.lastLoginAt && (
                      <div className={styles.small}>Last visit: {dateOf(member.lastLoginAt)}</div>
                    )}
                  </td>
                  <td>
                    <div className={styles.actions}>
                      {member.status !== "SUSPENDED" && (
                        <button
                          type="button"
                          className={styles.button}
                          disabled={busy}
                          onClick={() => openDialog({ kind: "SUSPEND", member })}
                        >
                          {member.status === "PENDING_APPROVAL" ? (
                            <>
                              <X size={15} aria-hidden="true" />
                              Decline
                            </>
                          ) : (
                            <>
                              <Ban size={15} aria-hidden="true" />
                              Suspend
                            </>
                          )}
                        </button>
                      )}
                      {member.status === "SUSPENDED" && (
                        <button
                          type="button"
                          className={styles.button}
                          disabled={busy}
                          onClick={() => letIn(member)}
                        >
                          <RotateCcw size={15} aria-hidden="true" />
                          Reactivate
                        </button>
                      )}
                      {member.status === "PENDING_APPROVAL" && (
                        <button
                          type="button"
                          className={styles.mainButton}
                          disabled={busy}
                          onClick={() => letIn(member)}
                        >
                          <Check size={15} aria-hidden="true" />
                          Approve
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialog && (
        <Modal
          title={
            dialog.kind === "INVITE"
              ? "Invite Member"
              : declining
                ? "Decline Request to Join"
                : "Suspend Member"
          }
          icon={dialog.kind === "INVITE" ? <UserRoundPlus size={18} /> : <Ban size={18} />}
          subtitle={
            dialog.kind === "INVITE"
              ? `Somebody who signs in with this verified email address joins ${unitDisplayName} without waiting for approval. No email is sent, so please tell them yourself.`
              : `${nameOf(dialog.member)} will not be able to use ${unitDisplayName}. You can reactivate them later.`
          }
          onClose={() => setDialog(null)}
          isLocked={busy}
          isCompact
          maxWidth={540}
          testId="member-dialog"
        >
          <form className={styles.form} onSubmit={submitDialog}>
            {dialog.kind === "INVITE" ? (
              <>
                <label className={styles.field}>
                  Email Address *
                  <input name="email" type="email" required autoFocus />
                </label>
                <label className={styles.field}>
                  Name (Optional)
                  <input name="displayName" type="text" maxLength={120} />
                </label>
              </>
            ) : (
              <label className={styles.field}>
                Reason (Optional, for the bureau only)
                <textarea name="reason" />
              </label>
            )}
            <ErrorBanner message={dialogError} />
            <div className={styles.formActions}>
              <button
                type="button"
                className={styles.button}
                disabled={busy}
                onClick={() => setDialog(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={dialog.kind === "INVITE" ? styles.mainButton : styles.dangerButton}
                disabled={busy}
              >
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
        </Modal>
      )}
    </section>
  );
}
