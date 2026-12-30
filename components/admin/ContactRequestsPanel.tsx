"use client";

import { useEffect, useState } from "react";
import { Check, PhoneCall, RefreshCw, X } from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingOverlay } from "@/components/ui/LoadingOverlay";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { useApiData } from "@/lib/client/useApiData";
import { errorMessage } from "@/lib/errors";
import { initialsOf } from "@/lib/ui/initials";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { ContactRequestDto } from "@/services/alliance.service";
import styles from "./AdminLists.module.css";

interface ContactRequestsPanelProps {
  unitSlug: string;
  onCountChange: (waiting: number) => void;
}

function RequestPerson({ label, name }: { label: string; name: string }) {
  return (
    <div className={styles.person}>
      <span className={styles.initials} aria-hidden="true">
        {initialsOf(name)}
      </span>
      <div>
        <div className={styles.small}>{label}</div>
        <div className={styles.name}>{name}</div>
      </div>
    </div>
  );
}

/**
 * Members who want to contact a candidate the bureau added itself. Nobody of that family can
 * accept an interest here, so the bureau decides whether to share the contact details.
 */
export function ContactRequestsPanel({ unitSlug, onCountChange }: ContactRequestsPanelProps) {
  const { notify } = useNotification();
  const endpoint = `${unitPaths(unitSlug).api}/admin/contact-requests`;
  const { data, error, reload } = useApiData<{ requests: ContactRequestDto[] }>(
    endpoint,
    "Failed to load contact requests."
  );
  const requests = data?.requests;
  const [answering, setAnswering] = useState<{
    request: ContactRequestDto;
    decision: "SHARE" | "DECLINE";
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [answerError, setAnswerError] = useState("");

  useEffect(() => {
    if (requests) onCountChange(requests.length);
  }, [requests, onCountChange]);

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
      await reload();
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
        <div className={styles.toolbarEnd}>
          <button
            type="button"
            className={styles.roundButton}
            title="Refresh contact requests"
            aria-label="Refresh contact requests"
            onClick={() => void reload()}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        </div>
      </div>

      <ErrorBanner message={error} />

      <LoadingOverlay
        visible={!requests && !error}
        message="Loading contact requests..."
        mode="inline"
      />
      {requests?.length === 0 && (
        <EmptyState icon={PhoneCall} title="Nothing to Answer">
          No contact requests are waiting. A new one appears here, with a number on the tab above.
        </EmptyState>
      )}
      {requests && requests.length > 0 && (
        <ul className={styles.requests}>
          {requests.map((request) => (
            <li key={request.requestId} className={styles.request}>
              <div className={styles.requestNames}>
                <RequestPerson label="Asked By" name={request.requestedBy.fullName} />
                <RequestPerson label="Wants to Contact" name={request.candidate.fullName} />
              </div>
              <p className={styles.small}>
                Asked on{" "}
                {new Date(request.requestedAt).toLocaleDateString(undefined, {
                  dateStyle: "medium",
                })}
              </p>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={styles.button}
                  onClick={() => ask(request, "DECLINE")}
                >
                  <X size={15} aria-hidden="true" />
                  Decline
                </button>
                <button
                  type="button"
                  className={styles.mainButton}
                  onClick={() => ask(request, "SHARE")}
                >
                  <Check size={15} aria-hidden="true" />
                  Share
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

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
