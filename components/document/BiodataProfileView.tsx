"use client";

import { EducationEntry, EmploymentEntry } from "@/types/biodata";
import { getProfileTerminology } from "@/lib/seeker/terminology";
import type { SeekerProfileType } from "@/types/seeker";
import { ContactActionLinks } from "./ContactActionLinks";
import styles from "./DocumentProcessing.module.css";

export interface ProfileViewRow {
  id: string;
  label: string;
  value: string;
}

interface BiodataProfileViewProps {
  name: string;
  subtitle?: string;
  profileType?: SeekerProfileType | "Bride" | "Groom" | null;
  candidateDetails: ProfileViewRow[];
  employment?: EmploymentEntry[];
  employmentRows?: ProfileViewRow[];
  education?: EducationEntry[];
  educationRows?: ProfileViewRow[];
  familyDetails?: ProfileViewRow[];
  contactDetails: ProfileViewRow[];
  showContactActions?: boolean;
}

/**
 * Shared 5-group matrimonial biodata profile presentation used by BiodataPreview,
 * Approved Public Profiles, and Admin/User Profile Detail views.
 * Renders only populated data without internal IDs, provenance, or diagnostics.
 */
export function BiodataProfileView({
  name,
  subtitle,
  profileType,
  candidateDetails,
  employment = [],
  employmentRows = [],
  education = [],
  educationRows = [],
  familyDetails = [],
  contactDetails,
  showContactActions = true,
}: BiodataProfileViewProps) {
  const terminology = getProfileTerminology(profileType ?? null);
  const resolvedSubtitle = subtitle ?? terminology.previewSubtitle;
  const visibleDetails = terminology.profileType
    ? candidateDetails.filter((row) => row.label.trim().toLowerCase() !== "gender")
    : candidateDetails;
  const hasEmployment = employment.length > 0 || employmentRows.length > 0;
  const hasEducation = education.length > 0 || educationRows.length > 0;

  return (
    <article
      className={styles.previewDocument}
      aria-label={terminology.previewAriaLabel}
    >
      <header className={styles.previewBanner}>
        <span className={styles.previewKicker}>{resolvedSubtitle}</span>
        <h3 className={styles.previewCandidateName}>
          {name || terminology.previewUnnamedLabel}
        </h3>
      </header>

      {/* 1. Bride / Groom / Candidate Details */}
      {visibleDetails.length > 0 && (
        <section
          className={styles.previewSectionBlock}
          aria-label={terminology.detailsHeading}
        >
          <h4 className={styles.previewSectionHeading}>
            {terminology.detailsHeading}
          </h4>
          <dl className={styles.previewRows} style={{ margin: 0 }}>
            {visibleDetails.map((item) => (
              <div key={item.id} className={styles.previewRow}>
                <dt className={styles.previewLabel}>{item.label}</dt>
                <dd className={styles.previewValue} style={{ margin: 0 }}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* 2. Employment Details */}
      {hasEmployment && (
        <section className={styles.previewSectionBlock} aria-label="Employment Details">
          <h4 className={styles.previewSectionHeading}>Employment Details</h4>
          {employment.length > 0 ? (
            <div className={styles.previewStructuredList}>
              {employment.map((emp) => (
                <div key={emp.id} className={styles.previewStructuredCard}>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>{emp.designation}</div>
                  {(emp.employer || emp.location) && (
                    <div style={{ fontSize: "0.875rem", color: "var(--foreground)" }}>
                      {[emp.employer, emp.location].filter(Boolean).join(", ")}
                    </div>
                  )}
                  {(emp.duration || emp.experienceYears) && (
                    <div style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
                      {emp.duration || emp.experienceYears}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <dl className={styles.previewRows} style={{ margin: 0 }}>
              {employmentRows.map((item) => (
                <div key={item.id} className={styles.previewRow}>
                  <dt className={styles.previewLabel}>{item.label}</dt>
                  <dd className={styles.previewValue} style={{ margin: 0 }}>
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {/* 3. Family Details */}
      {familyDetails.length > 0 && (
        <section className={styles.previewSectionBlock} aria-label="Family Details">
          <h4 className={styles.previewSectionHeading}>Family Details</h4>
          <dl className={styles.previewRows} style={{ margin: 0 }}>
            {familyDetails.map((item) => (
              <div key={item.id} className={styles.previewRow}>
                <dt className={styles.previewLabel}>{item.label}</dt>
                <dd className={styles.previewValue} style={{ margin: 0 }}>
                  {item.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {/* 4. Education Details */}
      {hasEducation && (
        <section className={styles.previewSectionBlock} aria-label="Education Details">
          <h4 className={styles.previewSectionHeading}>Education Details</h4>
          {education.length > 0 ? (
            <div className={styles.previewStructuredList}>
              {education.map((edu) => (
                <div key={edu.id} className={styles.previewStructuredCard}>
                  <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                    {edu.qualification}
                    {edu.specialization ? ` — ${edu.specialization}` : ""}
                  </div>
                  {(edu.institution || edu.graduationYear) && (
                    <div style={{ fontSize: "0.875rem", color: "var(--muted-foreground)" }}>
                      {[edu.institution, edu.graduationYear].filter(Boolean).join(" • ")}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <dl className={styles.previewRows} style={{ margin: 0 }}>
              {educationRows.map((item) => (
                <div key={item.id} className={styles.previewRow}>
                  <dt className={styles.previewLabel}>{item.label}</dt>
                  <dd className={styles.previewValue} style={{ margin: 0 }}>
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      {/* 5. Contact Details (with working Phone & WhatsApp links for valid numbers) */}
      {contactDetails.length > 0 && (
        <section className={styles.previewSectionBlock} aria-label="Contact Details">
          <h4 className={styles.previewSectionHeading}>Contact Details</h4>
          <dl className={styles.previewRows} style={{ margin: 0 }}>
            {contactDetails.map((item) => (
              <div key={item.id} className={styles.previewRow}>
                <dt className={styles.previewLabel}>{item.label}</dt>
                <dd className={styles.previewValue} style={{ margin: 0 }}>
                  <div className={styles.contactValueWithActions}>
                    <span>{item.value}</span>
                    {showContactActions && (
                      <ContactActionLinks value={item.value} label={item.label} />
                    )}
                  </div>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}
