"use client";

import { useState, type ReactNode } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  Save,
  Share2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { LocalTime } from "@/components/ui/LocalTime";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import { initialsOf } from "@/lib/ui/initials";
import { unitPaths } from "@/lib/vmv/unit-paths";
import type { VmvSeekerSelfDto } from "@/types/vmv-seeker";
import styles from "./SeekerSettingsClient.module.css";

interface AvailableUnitOption {
  unitId: string;
  slug: string;
  displayName: string;
}

interface SeekerSettingsClientProps {
  unitDisplayName: string;
  unitSlug: string;
  seeker: VmvSeekerSelfDto;
  otherActiveUnits: AvailableUnitOption[];
}

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function Section({
  icon: Icon,
  title,
  text,
  testId,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section className={styles.card} data-testid={testId}>
      <span className={styles.icon} aria-hidden="true">
        <Icon size={20} />
      </span>
      <div className={styles.content}>
        <h2>{title}</h2>
        <p>{text}</p>
        {children}
      </div>
    </section>
  );
}

export function SeekerSettingsClient({
  unitDisplayName,
  unitSlug,
  seeker: initialSeeker,
  otherActiveUnits,
}: SeekerSettingsClientProps) {
  const { notify } = useNotification();
  const [seeker, setSeeker] = useState(initialSeeker);
  const [displayName, setDisplayName] = useState(initialSeeker.displayName || "");
  const [targetSlug, setTargetSlug] = useState(otherActiveUnits[0]?.slug || "");
  const [busy, setBusy] = useState<"name" | "sharing" | "unit" | null>(null);

  const shared = seeker.shareProfilePreferences;
  const fieldCount = shared?.selectedFields.length ?? 0;
  const photoCount = shared?.selectedPhotoIds.length ?? 0;
  const nameToSave = displayName.trim() || null;

  /** Runs one change at a time and says how it ended, unless another page is on its way. */
  const run = async (task: NonNullable<typeof busy>, change: () => Promise<string | null>) => {
    setBusy(task);
    try {
      const done = await change();
      if (done === null) return;
      notify({ type: "success", message: done });
    } catch (error) {
      notify({ type: "error", message: errorMessage(error, "This did not work. Please try again.") });
    }
    setBusy(null);
  };

  const saveRegistration = async (
    changes: { displayName: string | null } | { shareProfilePreferences: null }
  ) => {
    const data = await apiJson<{ seeker: VmvSeekerSelfDto }>(
      `${unitPaths(unitSlug).api}/seeker/me`,
      { method: "PATCH", body: changes, errorMessage: "Unable to save your settings." }
    );
    setSeeker(data.seeker);
    return data.seeker;
  };

  const saveName = (event: React.FormEvent) => {
    event.preventDefault();
    void run("name", async () => {
      const updated = await saveRegistration({ displayName: nameToSave });
      setDisplayName(updated.displayName || "");
      return "Your name is saved.";
    });
  };

  const forgetSharing = () =>
    run("sharing", async () => {
      await saveRegistration({ shareProfilePreferences: null });
      return "Your usual selection for sharing is cleared.";
    });

  const switchUnit = () =>
    run("unit", async () => {
      const data = await apiJson<{ redirectTo?: string }>("/api/seeker/switch-unit", {
        body: { targetUnitSlug: targetSlug },
        errorMessage: "Unable to change the bureau.",
      });
      window.location.href = data.redirectTo || `/${encodeURIComponent(targetSlug)}`;
      return null;
    });

  return (
    <div className={styles.container} data-testid="member-settings">
      <header className={styles.account}>
        <span className={styles.avatar} aria-hidden="true">
          {initialsOf(seeker.displayName || seeker.email)}
        </span>
        <div>
          <h1>{seeker.displayName || "Your account"}</h1>
          <p>{seeker.email}</p>
          <p className={styles.membership}>Member of {unitDisplayName}</p>
        </div>
      </header>

      <Section
        icon={UserRound}
        title="Your name"
        text={`This is how ${unitDisplayName} knows you. The names on your profiles stay as they are.`}
        testId="settings-name"
      >
        <form className={styles.line} onSubmit={saveName}>
          <input
            type="text"
            className={styles.input}
            maxLength={120}
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="Enter your name"
            aria-label="Your name"
            autoComplete="name"
          />
          <button
            type="submit"
            className={styles.primaryBtn}
            disabled={busy !== null || nameToSave === (seeker.displayName || null)}
          >
            <Save size={16} aria-hidden="true" />
            {busy === "name" ? "Saving..." : "Save"}
          </button>
        </form>
      </Section>

      <Section
        icon={Share2}
        title="Sharing a profile"
        text={
          fieldCount + photoCount > 0 ? (
            <>
              When you share a profile, {counted(fieldCount, "detail")} and{" "}
              {counted(photoCount, "photo")} are chosen for you, because you ticked{" "}
              <strong>Always Add These Items If Available</strong>.
            </>
          ) : (
            <>
              You choose each time what a link shows. Tick{" "}
              <strong>Always Add These Items If Available</strong> while sharing, and your choice is
              remembered here.
            </>
          )
        }
        testId="settings-sharing"
      >
        {fieldCount + photoCount > 0 && (
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={busy !== null}
            onClick={forgetSharing}
            data-testid="clear-share-prefs-btn"
          >
            {busy === "sharing" ? "Clearing..." : "Choose again each time"}
          </button>
        )}
      </Section>

      {otherActiveUnits.length > 0 && (
        <Section
          icon={ArrowLeftRight}
          title="Change bureau"
          text="You use one bureau at a time. Everything you have in this one stays, and you can come back."
          testId="settings-switch-unit"
        >
          <div className={styles.line}>
            <select
              className={styles.input}
              value={targetSlug}
              onChange={(event) => setTargetSlug(event.target.value)}
              aria-label="Bureau to change to"
            >
              {otherActiveUnits.map((unit) => (
                <option key={unit.unitId} value={unit.slug}>
                  {unit.displayName}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={switchUnit}
              disabled={busy !== null || !targetSlug}
            >
              {busy === "unit" ? "Changing..." : "Change"}
            </button>
          </div>
        </Section>
      )}

      <details className={styles.more}>
        <summary>
          Details for the bureau&apos;s help desk
          <ChevronDown size={17} aria-hidden="true" />
        </summary>
        <dl>
          <dt>Member number</dt>
          <dd>{seeker.seekerId}</dd>
          <dt>Yet Vast account</dt>
          <dd>{seeker.yvUserId}</dd>
          <dt>Address of the bureau</dt>
          <dd>/{seeker.unitSlug}</dd>
          <dt>Last sign-in</dt>
          <dd>{seeker.lastLoginAt ? <LocalTime value={seeker.lastLoginAt} /> : "—"}</dd>
        </dl>
      </details>
    </div>
  );
}
