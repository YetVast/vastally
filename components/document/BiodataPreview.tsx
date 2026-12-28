"use client";

import type { ReactNode } from "react";
import { ArrowLeft, Send } from "lucide-react";
import { listFilledSections } from "@/lib/document-processing/mapping/biodataSections";
import { getProfileTerminology, isGenderEntry } from "@/lib/seeker/terminology";
import type { StructuredBiodata } from "@/types/biodata";
import type { SeekerProfileType } from "@/types/seeker";
import { ContactActionLinks } from "./ContactActionLinks";
import styles from "./DocumentProcessing.module.css";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.previewSectionBlock} aria-label={title}>
      <h4 className={styles.previewSectionHeading}>{title}</h4>
      {children}
    </section>
  );
}

function RowsSection(props: {
  title: string;
  rows: Array<{ id: string; label: string; value: string }>;
  withContactLinks?: boolean;
}) {
  const { title, rows, withContactLinks } = props;
  if (rows.length === 0) return null;
  return (
    <Section title={title}>
      <dl className={styles.previewRows}>
        {rows.map((row) => (
          <div key={row.id} className={styles.previewRow}>
            <dt className={styles.previewLabel}>{row.label}</dt>
            <dd className={styles.previewValue}>
              {withContactLinks ? (
                <div className={styles.contactValueWithActions}>
                  <span>{row.value}</span>
                  <ContactActionLinks value={row.value} label={row.label} />
                </div>
              ) : (
                row.value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function CardsSection(props: {
  title: string;
  cards: Array<{ id: string; title: string; lines: Array<string | undefined> }>;
}) {
  if (props.cards.length === 0) return null;
  return (
    <Section title={props.title}>
      <div className={styles.previewStructuredList}>
        {props.cards.map(({ id, title, lines }) => (
          <div key={id} className={styles.previewStructuredCard}>
            <strong>{title}</strong>
            {lines.filter(Boolean).map((line) => (
              <div key={line} className={styles.previewCardLine}>
                {line}
              </div>
            ))}
          </div>
        ))}
      </div>
    </Section>
  );
}

const joined = (parts: Array<string | undefined>, separator: string) =>
  parts.filter(Boolean).join(separator);

interface BiodataPreviewProps {
  biodata: StructuredBiodata;
  profileType: SeekerProfileType | null;
  isSubmitting: boolean;
  submitLabel: string;
  onBackToEdit: () => void;
  onSubmit: () => void;
}

/** The biodata as a finished document, to look over before it is saved. */
export function BiodataPreview({
  biodata,
  profileType,
  isSubmitting,
  submitLabel,
  onBackToEdit,
  onSubmit,
}: BiodataPreviewProps) {
  const terminology = getProfileTerminology(profileType);
  const name = biodata.fullName.trim();
  const { candidateDetails, employment, familyDetails, education, contactDetails } =
    listFilledSections(biodata);
  return (
    <div className={styles.editorCard} data-testid="biodata-preview">
      <div>
        <h2 className={styles.editorTitle}>Biodata Preview</h2>
        <p className={styles.editorSubtitle}>
          Review the formatted {terminology.biodataLabel} before submitting.
        </p>
      </div>

      <article className={styles.previewDocument} aria-label={terminology.previewAriaLabel}>
        <header className={styles.previewBanner}>
          <span className={styles.previewKicker}>{terminology.biodataTitle}</span>
          <h3 className={styles.previewCandidateName}>{name || terminology.previewUnnamedLabel}</h3>
        </header>
        <RowsSection
          title={terminology.detailsHeading}
          rows={profileType ? candidateDetails.filter((row) => !isGenderEntry(row)) : candidateDetails}
        />
        <CardsSection
          title="Employment Details"
          cards={employment.map((job) => ({
            id: job.id,
            title: job.designation,
            lines: [joined([job.employer, job.location], ", "), job.duration || job.experienceYears],
          }))}
        />
        <RowsSection title="Family Details" rows={familyDetails} />
        <CardsSection
          title="Education Details"
          cards={education.map((degree) => ({
            id: degree.id,
            title: joined([degree.qualification, degree.specialization], " — "),
            lines: [joined([degree.institution, degree.graduationYear], " • ")],
          }))}
        />
        <RowsSection title="Contact Details" rows={contactDetails} withContactLinks />
      </article>

      <div className={styles.footerActions}>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={isSubmitting}
          onClick={onBackToEdit}
        >
          <ArrowLeft size={16} /> Back to Edit
        </button>
        <button
          type="button"
          className={styles.primaryButton}
          disabled={isSubmitting || !name}
          onClick={onSubmit}
        >
          <Send size={16} />
          {isSubmitting ? "Submitting..." : submitLabel}
        </button>
      </div>
    </div>
  );
}
