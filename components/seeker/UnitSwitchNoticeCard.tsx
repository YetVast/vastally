"use client";

import { useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { ErrorBanner, NoticeButton, NoticeCard, NoticeLink } from "@/components/ui/NoticeCard";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { unitPaths } from "@/lib/vmv/unit-paths";

interface UnitSwitchNoticeCardProps {
  activeUnitSlug: string;
  requestedUnitSlug: string;
  requestedUnitName: string;
}

/** Members use one bureau at a time, and only change it knowingly. */
export function UnitSwitchNoticeCard({
  activeUnitSlug,
  requestedUnitSlug,
  requestedUnitName,
}: UnitSwitchNoticeCardProps) {
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");

  const handleSwitch = async () => {
    setSwitching(true);
    setError("");
    try {
      const data = await apiJson<{ redirectTo?: string }>("/api/seeker/switch-unit", {
        body: { targetUnitSlug: requestedUnitSlug },
        errorMessage: "Unable to switch to this bureau.",
      });
      window.location.href = data.redirectTo || unitPaths(requestedUnitSlug).home;
    } catch (problem) {
      setError(errorMessage(problem, "Unable to switch to this bureau."));
      setSwitching(false);
    }
  };

  return (
    <NoticeCard
      title={`Switch to ${requestedUnitName}?`}
      icon={<ArrowLeftRight aria-hidden="true" />}
      testId="unit-switch-notice"
      actions={
        <>
          <NoticeButton onClick={handleSwitch} disabled={switching}>
            {switching ? "Switching..." : `Switch to ${requestedUnitName}`}
          </NoticeButton>
          <NoticeLink href={unitPaths(activeUnitSlug).home} variant="secondary">
            Stay with /{activeUnitSlug}
          </NoticeLink>
        </>
      }
    >
      <ErrorBanner message={error} />
      <p>
        You are using the bureau <strong>/{activeUnitSlug}</strong> right now, and can use one
        bureau at a time. Your profiles there stay as they are.
      </p>
    </NoticeCard>
  );
}
