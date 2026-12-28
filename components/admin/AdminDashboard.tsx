"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, Settings } from "lucide-react";
import { AddProfileModal } from "@/components/add-profile/AddProfileModal";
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

/** The bureau's workplace: its candidates, its members and their requests for contact details. */
export function AdminDashboard({ initialWaiting, ...profilesProps }: AdminDashboardProps) {
  const { unitSlug, unitDisplayName } = profilesProps;
  const paths = unitPaths(unitSlug);
  const [section, setSection] = useState<Section>("profiles");
  const [waitingMembers, setWaitingMembers] = useState(initialWaiting?.members ?? 0);
  const [waitingContacts, setWaitingContacts] = useState(initialWaiting?.contacts ?? 0);
  const [addProfileOpen, setAddProfileOpen] = useState(false);

  const sections: Array<{ id: Section; label: string; waiting: number }> = [
    { id: "profiles", label: "Profiles", waiting: 0 },
    { id: "members", label: "Members", waiting: waitingMembers },
    { id: "contacts", label: "Contact Requests", waiting: waitingContacts },
  ];

  return (
    <div className={styles.dashboardContainer}>
      <div className={styles.headerArea}>
        <div className={styles.titleArea}>
          <h1>{unitDisplayName} — UnitAdmin Dashboard</h1>
        </div>
        <div className={styles.headerActions}>
          <Link href={paths.settings} className={styles.editUnitButton}>
            <Settings size={15} aria-hidden="true" />
            Edit VMV Unit
          </Link>
          <Link
            href={paths.addProfile}
            className={styles.addProfileButton}
            onClick={(event) => {
              const opensNewTab = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
              if (opensNewTab || event.button !== 0) return;
              event.preventDefault();
              setAddProfileOpen(true);
            }}
          >
            <Plus size={16} aria-hidden="true" />
            Add Profile (UnitAdmin)
          </Link>
        </div>
      </div>

      <nav className={styles.sectionTabs} aria-label="Dashboard sections">
        {sections.map(({ id, label, waiting }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            className={`${styles.sectionTab} ${section === id ? styles.sectionTabActive : ""}`}
            data-testid={`admin-section-${id}`}
            onClick={() => setSection(id)}
          >
            {label}
            {waiting > 0 && (
              <span className={styles.waitingCount} aria-label={`${waiting} waiting`}>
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

      <AddProfileModal
        open={addProfileOpen}
        onClose={() => setAddProfileOpen(false)}
        unitSlug={unitSlug}
      />
    </div>
  );
}
