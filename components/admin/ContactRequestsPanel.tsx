"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { ContactRequestDto } from "@/services/alliance.service";
import styles from "./UnitAdminPanels.module.css";

interface ContactRequestsPanelProps {
  unitSlug: string;
  onCountChange: (waiting: number) => void;
}

/**
 * Members who want to contact a candidate the bureau added itself. Nobody of that family can
 * accept an interest here, so the bureau decides whether to share the contact details.
 */
export function ContactRequestsPanel({ unitSlug, onCountChange }: ContactRequestsPanelProps) {
  const { notify } = useNotification();
  const endpoint = `${unitPaths(unitSlug).api}/admin/contact-requests`;
  const [requests, setRequests] = useState<ContactRequestDto[] | null>(null);
  const [error, setError] = useState("");
  const [answering, setAnswering] = useState<{
    request: ContactRequestDto;
    decision: "SHARE" | "DECLINE";
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [answerError, setAnswerError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const data = await apiJson<{ requests: ContactRequestDto[] }>(endpoint);
      setRequests(data.requests);
      onCountChange(data.requests.length);
    } catch (err) {
      setError(errorMessage(err, "Failed to load contact requests."));
    }
  }, [endpoint, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const answer = async () => {
    if (!answering) return;
    setBusy(true);
    setAnswerError("");
    try {
      await apiJson(`${endpoint}/${encodeURIComponent(answering.request.requestId)}`, {
        method: "PATCH",
        body: { decision: answering.decision },
      });
      notify({
        type: "success",
        message:
          answering.decision === "SHARE" ? "Contact details shared." : "Contact request declined.",
      });
      setAnswering(null);
      await load();
    } catch (err) {
      setAnswerError(errorMessage(err, "Failed to answer the contact request."));
    } finally {
      setBusy(false);
    }
  };

  const ask = (request: ContactRequestDto, decision: "SHARE" | "DECLINE") => {
    setAnswerError("");
    setAnswering({ request, decision });
  };
  const sharing = answering?.decision === "SHARE";

  return (
    <section className={styles.panel} aria-label="Contact requests" data-testid="contact-requests">
      <div className={styles.toolbar}>
        <p className={styles.intro}>
          Members asking for the contact details of candidates your bureau added. The family has no
          account here, so please check with them before you share.
        </p>
        <button
          type="button"
          className={styles.iconBtn}
          aria-label="Refresh contact requests"
          onClick={load}
        >
          <RefreshCw size={15} aria-hidden="true" />
        </button>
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
              <th>Asked By</th>
              <th>Wants to Contact</th>
              <th>Asked On</th>
              <th>Answer</th>
            </tr>
          </thead>
          <tbody>
            {!requests?.length ? (
              <tr>
                <td colSpan={4} className={styles.emptyCell}>
                  {requests ? "No contact requests are waiting." : "Loading contact requests..."}
                </td>
              </tr>
            ) : (
              requests.map((request) => (
                <tr key={request.requestId}>
                  <td className={styles.strong}>{request.requestedBy.fullName}</td>
                  <td className={styles.strong}>{request.candidate.fullName}</td>
                  <td>{new Date(request.requestedAt).toLocaleDateString()}</td>
                  <td>
                    <div className={styles.actionsCell}>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => ask(request, "SHARE")}
                      >
                        <Check size={14} aria-hidden="true" />
                        Share
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => ask(request, "DECLINE")}
                      >
                        <X size={14} aria-hidden="true" />
                        Decline
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {answering && (
        <ConfirmModal
          open
          title={sharing ? "Share Contact Details?" : "Decline Request?"}
          message={
            sharing
              ? `${answering.request.requestedBy.fullName} will see the contact details of ${answering.request.candidate.fullName}.`
              : `${answering.request.requestedBy.fullName} will be told that the contact details of ${answering.request.candidate.fullName} could not be shared.`
          }
          confirmLabel={sharing ? "Share" : "Decline"}
          variant={sharing ? "primary" : "danger"}
          busy={busy}
          errorMessage={answerError}
          onConfirm={answer}
          onCancel={() => setAnswering(null)}
          testId="contact-request-confirm"
        />
      )}
    </section>
  );
}
