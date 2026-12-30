"use client";

import { useState, type ReactNode } from "react";
import {
  BriefcaseBusiness,
  ChevronDown,
  GraduationCap,
  ListChecks,
  UserRound,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { ContactActionLinks } from "@/components/document/ContactActionLinks";
import type { CandidateProfileCardDto } from "@/types/alliance";
import styles from "./SeekerProfileView.module.css";

interface Row {
  id: string;
  label: string;
  value: string;
}

function DetailRows({ rows, withContactLinks }: { rows: Row[]; withContactLinks?: boolean }) {
  return (
    <dl className={styles.detailsList}>
      {rows.map((row) => (
        <div key={row.id} className={styles.detailItemRow}>
          <dt className={styles.detailLabel}>{row.label}</dt>
          <dd className={styles.detailValue}>
            {withContactLinks ? <span>{row.value}</span> : row.value}
            {withContactLinks && <ContactActionLinks value={row.value} label={row.label} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** One block per job or degree, leaving out what is not known. */
function DetailCards({ entries }: { entries: Array<{ id: string; rows: Array<[string, string?]> }> }) {
  return entries.map(({ id, rows }) => (
    <div key={id} className={styles.structuredCard}>
      <DetailRows
        rows={rows.flatMap(([label, value]) => (value ? [{ id: label, label, value }] : []))}
      />
    </div>
  ));
}

export function ContactDetails({ profile }: { profile: CandidateProfileCardDto }) {
  return <DetailRows rows={profile.contactDetails} withContactLinks />;
}

interface Section {
  title: string;
  icon: LucideIcon;
  count: number;
  content: ReactNode;
}

function listSections(profile: CandidateProfileCardDto): Section[] {
  const { candidateDetails, employment, familyDetails, education } = profile;
  return [
    {
      title: "Candidate Details",
      icon: UserRound,
      count: candidateDetails.length,
      content: <DetailRows rows={candidateDetails} />,
    },
    {
      title: "Employment Details",
      icon: BriefcaseBusiness,
      count: employment.length,
      content: (
        <DetailCards
          entries={employment.map((job) => ({
            id: job.id,
            rows: [
              ["Designation", job.designation || "—"],
              ["Employer", job.employer],
              ["Location", job.location],
              ["Experience", job.duration || job.experienceYears],
            ],
          }))}
        />
      ),
    },
    {
      title: "Family Details",
      icon: UsersRound,
      count: familyDetails.length,
      content: <DetailRows rows={familyDetails} />,
    },
    {
      title: "Education Details",
      icon: GraduationCap,
      count: education.length,
      content: (
        <DetailCards
          entries={education.map((degree) => ({
            id: degree.id,
            rows: [
              [
                "Qualification",
                [degree.qualification, degree.specialization].filter(Boolean).join(" — "),
              ],
              ["Institution", degree.institution],
              ["Year", degree.graduationYear],
            ],
          }))}
        />
      ),
    },
  ].filter((section) => section.count > 0);
}

interface DisclosureProps {
  icon: LucideIcon;
  label: string;
  isOpen: boolean;
  onToggle: () => void;
  /** One of several below another one, and therefore smaller. */
  isInner?: boolean;
  testId?: string;
}

/** A row that opens and closes what is below it. */
export function DisclosureButton({
  icon: Icon,
  label,
  isOpen,
  onToggle,
  isInner = false,
  testId,
}: DisclosureProps) {
  return (
    <button
      type="button"
      className={`${styles.detailsToggle} ${isInner ? styles.detailsToggleInner : ""}`}
      aria-expanded={isOpen}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      data-testid={testId}
    >
      <Icon size={isInner ? 16 : 18} className={styles.detailsToggleIcon} aria-hidden="true" />
      <span>{label}</span>
      <ChevronDown size={18} className={styles.detailsToggleArrow} aria-hidden="true" />
    </button>
  );
}

function CollapsibleSection({ title, icon, content }: Section) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <div className={styles.detailsGroup}>
      <DisclosureButton
        icon={icon}
        label={title}
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        isInner
      />
      {isOpen && <div className={styles.detailsGroupBody}>{content}</div>}
    </div>
  );
}

/** "All Details": the biodata without the contact details, in the order a family reads it. */
export function AllDetails({ profile }: { profile: CandidateProfileCardDto }) {
  const [isOpen, setIsOpen] = useState(true);
  const sections = listSections(profile);
  return (
    <div className={styles.sectionBlock} data-testid="profile-view-row-details">
      <DisclosureButton
        icon={ListChecks}
        label="All Details"
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        testId="profile-more-details-toggle"
      />
      {isOpen && (
        <div className={styles.detailsGroups} data-testid="profile-view-details-panel">
          {sections.length === 0 && (
            <p className={styles.noDetailsNote}>There are no more details to show.</p>
          )}
          {sections.map((section) => (
            <CollapsibleSection key={section.title} {...section} />
          ))}
        </div>
      )}
    </div>
  );
}
