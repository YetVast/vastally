"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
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
  count: number;
  content: ReactNode;
}

function listSections(profile: CandidateProfileCardDto, withContacts: boolean): Section[] {
  const { candidateDetails, employment, familyDetails, education, contactDetails } = profile;
  return [
    {
      title: "Candidate Details",
      count: candidateDetails.length,
      content: <DetailRows rows={candidateDetails} />,
    },
    {
      title: "Employment Details",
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
      count: familyDetails.length,
      content: <DetailRows rows={familyDetails} />,
    },
    {
      title: "Education Details",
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
    {
      title: "Contact Details",
      count: withContacts && profile.contactDetailsVisible ? contactDetails.length : 0,
      content: <ContactDetails profile={profile} />,
    },
  ].filter((section) => section.count > 0);
}

interface DisclosureProps {
  label: ReactNode;
  badge?: ReactNode;
  isOpen: boolean;
  onToggle: () => void;
  className?: string;
  iconSize?: number;
  testId?: string;
}

/** A row that opens and closes what is below it. */
export function DisclosureButton({
  label,
  badge,
  isOpen,
  onToggle,
  className = styles.detailsToggle,
  iconSize = 16,
  testId,
}: DisclosureProps) {
  const Icon = isOpen ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      className={className}
      aria-expanded={isOpen}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      data-testid={testId}
    >
      <span className={styles.detailsToggleLeft}>
        <Icon size={iconSize} aria-hidden="true" />
        {label}
      </span>
      {badge !== undefined && <span className={styles.detailsCountBadge}>{badge}</span>}
    </button>
  );
}

function CollapsibleSection({ title, count, content }: Section) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <div className={styles.bioAccordion}>
      <DisclosureButton
        label={<span className={styles.detailsSectionTitle}>{title}</span>}
        badge={`${count} item${count === 1 ? "" : "s"}`}
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        className={styles.bioAccordionToggle}
        iconSize={15}
      />
      {isOpen && <div className={styles.bioAccordionBody}>{content}</div>}
    </div>
  );
}

interface AllDetailsProps {
  profile: CandidateProfileCardDto;
  /** The window shows contact details elsewhere and lets each section be closed. */
  isWindow: boolean;
  defaultOpen: boolean;
}

/** "All Details": everything in the biodata, in the order a family reads it. */
export function AllDetails({ profile, isWindow, defaultOpen }: AllDetailsProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const sections = listSections(profile, !isWindow);
  return (
    <div
      className={isWindow ? styles.sectionBlock : styles.detailsRow}
      data-testid="profile-view-row-details"
    >
      <DisclosureButton
        label={<span>All Details</span>}
        badge={sections.reduce((total, section) => total + section.count, 0)}
        isOpen={isOpen}
        onToggle={() => setIsOpen(!isOpen)}
        testId="profile-more-details-toggle"
      />
      {isOpen && (
        <div
          className={isWindow ? styles.modalBioStack : styles.detailsPanel}
          data-testid="profile-view-details-panel"
        >
          {sections.length === 0 && (
            <p className={styles.noDetailsNote}>
              No additional biodata details have been added yet.
            </p>
          )}
          {sections.map((section) =>
            isWindow ? (
              <CollapsibleSection key={section.title} {...section} />
            ) : (
              <div key={section.title} className={styles.detailsSection}>
                <h4 className={styles.detailsSectionTitle}>{section.title}</h4>
                {section.content}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
