"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Settings } from "lucide-react";
import { AddProfileLink } from "@/components/add-profile/AddProfileLink";
import { ContactRequestsPanel } from "@/components/admin/ContactRequestsPanel";
import { MembersPanel } from "@/components/admin/MembersPanel";
import {
  UnitProfilesPanel,
  type UnitProfilesPanelProps,
} from "@/components/admin/UnitProfilesPanel";
import { unitPaths } from "@/lib/vmv/unit-paths";
import styles from "./AdminDashboard.module.css";

interface AdminDashboardProps extends UnitProfilesPanelProps {
  /** People waiting to join, and members waiting for contact details. */
  initialWaiting?: { members: number; contacts: number };
}

type Section = "profiles" | "members" | "contacts";

function describeWaiting(count: number): string {
  if (count === 0) return "Nobody is waiting for an answer.";
  return count === 1
    ? "1 person is waiting for an answer."
    : `${count} people are waiting for an answer.`;
}

/** The bureau's workplace: its candidates, its members and their requests for contact details. */
export function AdminDashboard({ initialWaiting, ...profilesProps }: AdminDashboardProps) {
  const { unitSlug, unitDisplayName } = profilesProps;
  const paths = unitPaths(unitSlug);
  const [section, setSection] = useState<Section>("profiles");
  const [waitingMembers, setWaitingMembers] = useState(initialWaiting?.members ?? 0);
  const [waitingContacts, setWaitingContacts] = useState(initialWaiting?.contacts ?? 0);

  const sections: Array<{ id: Section; label: string; waiting: number }> = [
    { id: "profiles", label: "Profiles", waiting: 0 },
    { id: "members", label: "Members", waiting: waitingMembers },
    { id: "contacts", label: "Contact Requests", waiting: waitingContacts },
  ];

  return (
    <div className={styles.dashboard}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h1>{unitDisplayName}</h1>
          <p>{describeWaiting(waitingMembers + waitingContacts)}</p>
        </div>
        <div className={styles.headerActions}>
          <Link href={paths.settings} className={styles.settingsLink}>
            <Settings size={16} aria-hidden="true" />
            Unit Settings
          </Link>
          <AddProfileLink unitSlug={unitSlug} className={styles.addLink}>
            <Plus size={17} aria-hidden="true" />
            Add Profile
          </AddProfileLink>
        </div>
      </header>

      <nav className={styles.sections} aria-label="Dashboard sections">
        {sections.map(({ id, label, waiting }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            className={styles.section}
            data-testid={`admin-section-${id}`}
            onClick={() => setSection(id)}
          >
            {label}
            {waiting > 0 && (
              <span className={styles.waiting} aria-label={`${waiting} waiting`}>
                {waiting}
              </span>
            )}
          </button>
        ))}
      </nav>

      {section === "profiles" && <UnitProfilesPanel {...profilesProps} />}
      {section === "members" && (
        <MembersPanel
          unitSlug={unitSlug}
          unitDisplayName={unitDisplayName}
          onWaitingCountChange={setWaitingMembers}
        />
      )}
      {section === "contacts" && (
        <ContactRequestsPanel unitSlug={unitSlug} onCountChange={setWaitingContacts} />
      )}
    </div>
  );
}
