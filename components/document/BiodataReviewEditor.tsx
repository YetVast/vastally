"use client";

import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowRightCircle,
  Code,
  Copy,
  Eye,
  Plus,
  Send,
  Trash2,
  UserCheck,
} from "lucide-react";
import { normalizeBiodataSections } from "@/lib/document-processing/mapping/biodataSections";
import { birthLabelKind } from "@/lib/document-processing/mapping/detailLabels";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { formatBirthDateTimeDisplay } from "@/lib/seeker/match-filters";
import {
  birthRow,
  getBirthDateBounds,
  profileTypeRow,
  validateBirthDateTime,
} from "@/lib/seeker/profile";
import {
  getProfileTerminology,
  isGenderEntry,
  isProfileTypeEntry,
  normalizeProfileTypeValue,
} from "@/lib/seeker/terminology";
import { generateUUID } from "@/lib/utils/uuid";
import type {
  BiodataDetailEntry,
  BiodataSections,
  EducationEntry,
  EmploymentEntry,
  NameSource,
  StructuredBiodata,
  UnclassifiedBiodataItem,
} from "@/types/biodata";
import type { SeekerProfileType } from "@/types/seeker";
import { BiodataPreview } from "./BiodataPreview";
import { ContactActionLinks } from "./ContactActionLinks";
import { SortableList } from "./SortableList";
import styles from "./DocumentProcessing.module.css";

type FoldedSection = Exclude<keyof BiodataSections, "candidateDetails">;
type SectionChange<Row> = (change: (rows: Row[]) => Row[]) => void;

/** These have a field of their own above the rows, or follow from one. */
const isFixedRow = (row: BiodataDetailEntry) =>
  isProfileTypeEntry(row) || isGenderEntry(row) || birthLabelKind(row.label) !== null;

const NAME_BADGES: Partial<Record<NameSource, [text: string, className: string]>> = {
  extracted: ["Extracted", styles.provenanceExtracted],
  user_entered: ["Entered", styles.provenanceEntered],
  user_modified: ["Modified", styles.provenanceModified],
  uncertain: ["Needs Review", styles.provenanceUncertain],
};

type RecordField<Entry> = [
  key: Exclude<keyof Entry, "id"> & string,
  label: string,
  placeholder: string,
];

const JOB_FIELDS: RecordField<EmploymentEntry>[] = [
  ["designation", "Designation / Job Title", "e.g. Software Engineer - Team Lead"],
  ["employer", "Company / Employer", "e.g. MayTech India Private Limited"],
  ["location", "Work Location", "e.g. Hyderabad"],
  ["duration", "Experience Duration", "e.g. 3 years, 2021 - Present"],
];
const DEGREE_FIELDS: RecordField<EducationEntry>[] = [
  ["qualification", "Qualification / Degree", "e.g. BTech, MBA, MCA"],
  ["specialization", "Specialization / Major", "e.g. Computer Science"],
  ["institution", "University / Institution", "e.g. Delhi University"],
  ["graduationYear", "Graduation Year", "e.g. 2020"],
];

const SECTIONS: Array<{
  key: FoldedSection;
  title: string;
  htmlId: string;
  addLabel: string;
  emptyHint: string;
}> = [
  {
    key: "employment",
    title: "Employment Details",
    htmlId: "section-employment-details",
    addLabel: "Add Role",
    emptyHint: "No employment records identified. Click “Add Role” to add employment details.",
  },
  {
    key: "familyDetails",
    title: "Family Details",
    htmlId: "section-family-details",
    addLabel: "Add Detail",
    emptyHint:
      "No family detail rows yet. Click “Add Detail” to add parents, siblings, or family background details.",
  },
  {
    key: "education",
    title: "Education Details",
    htmlId: "section-education-details",
    addLabel: "Add Education",
    emptyHint: "No education records identified. Click “Add Education” to add qualifications.",
  },
  {
    key: "contactDetails",
    title: "Contact Details",
    htmlId: "section-contact-details",
    addLabel: "Add Contact",
    emptyHint:
      "No contact entries added. Click “Add Contact” to add phone, WhatsApp, email, or address entries.",
  },
];

const newRow = (key: keyof BiodataSections) => {
  const id = generateUUID();
  if (key === "employment") return { id, designation: "" };
  if (key === "education") return { id, qualification: "" };
  return { id, label: "", value: "" };
};

interface LabelledRowsProps<Row> {
  rows: Row[];
  onChange: SectionChange<Row>;
  /** The row that was just added, to go on typing in. */
  newRowId: string | null;
  /** What a row without a label is called. */
  rowName: string;
  labelPrefix?: string;
  labelPlaceholder: string;
  valuePlaceholder?: string;
  withContactLinks?: boolean;
}

function LabelledRows<Row extends { id: string; label: string; value: string }>({
  rows,
  onChange,
  newRowId,
  rowName,
  labelPrefix = "Label",
  labelPlaceholder,
  valuePlaceholder = "Value",
  withContactLinks,
}: LabelledRowsProps<Row>) {
  const update = (id: string, fields: { label?: string; value?: string }) =>
    onChange((current) => current.map((row) => (row.id === id ? { ...row, ...fields } : row)));
  return (
    <SortableList
      items={rows}
      className={styles.dynamicRowList}
      describe={(row) => `${row.label || rowName}: ${row.value}`}
      onChange={onChange}
    >
      {(row) => (
        <div className={styles.fieldPairGrid}>
          <input
            type="text"
            className={styles.input}
            aria-label={`${labelPrefix} for ${row.label || rowName}`}
            placeholder={labelPlaceholder}
            value={row.label}
            autoFocus={row.id === newRowId}
            onChange={(event) => update(row.id, { label: event.target.value })}
          />
          <div className={styles.contactValueWithActions}>
            <input
              type="text"
              className={styles.input}
              aria-label={row.label || `${rowName} value`}
              placeholder={valuePlaceholder}
              value={row.value}
              onChange={(event) => update(row.id, { value: event.target.value })}
            />
            {withContactLinks && <ContactActionLinks value={row.value} label={row.label} />}
          </div>
        </div>
      )}
    </SortableList>
  );
}

/** Jobs or degrees, which have the same few fields each. */
function RecordCards<Entry extends { id: string }>(props: {
  rows: Entry[];
  onChange: SectionChange<Entry>;
  newRowId: string | null;
  recordName: string;
  fields: RecordField<Entry>[];
}) {
  const { rows, onChange, newRowId, recordName, fields } = props;
  const valueOf = (row: Entry, key: RecordField<Entry>[0]) => String(row[key] ?? "");
  return (
    <SortableList
      items={rows}
      className={styles.repeatableList}
      describe={(row) => valueOf(row, fields[0][0]) || recordName}
      onChange={onChange}
    >
      {(row, index) => (
        <div className={styles.repeatableCardInner}>
          <span className={styles.repeatableIndex}>
            {recordName} #{index + 1}
          </span>
          <div className={styles.formGrid}>
            {fields.map(([key, label, placeholder], fieldIndex) => (
              <label key={key} className={styles.formGroup}>
                <span className={styles.fieldLabel}>{label}</span>
                <input
                  type="text"
                  className={styles.input}
                  placeholder={placeholder}
                  value={valueOf(row, key)}
                  autoFocus={fieldIndex === 0 && row.id === newRowId}
                  onChange={(event) => {
                    const { value } = event.target;
                    onChange((current) =>
                      current.map((other) => (other.id === row.id ? { ...other, [key]: value } : other))
                    );
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      )}
    </SortableList>
  );
}

const Required = () => <span className={styles.requiredMark}>*</span>;

interface BiodataReviewEditorProps {
  initialBiodata: StructuredBiodata;
  /** `null` until somebody has chosen it, when an import could not tell. */
  profileType: SeekerProfileType | null;
  onProfileTypeChange: (profileType: SeekerProfileType) => void;
  initialDateOfBirth: string;
  initialTimeOfBirth: string;
  isSubmitting: boolean;
  submitLabel: string;
  /** Shown below the name, type and birth. */
  uploadSlot?: ReactNode;
  onSubmit: (
    biodata: StructuredBiodata,
    fields: { profileType: SeekerProfileType; dateOfBirth: string; timeOfBirth: string }
  ) => void;
}

/** Lets a family or the bureau check and correct a biodata before it is saved. */
export function BiodataReviewEditor({
  initialBiodata,
  profileType,
  onProfileTypeChange,
  initialDateOfBirth,
  initialTimeOfBirth,
  isSubmitting,
  submitLabel,
  uploadSlot,
  onSubmit,
}: BiodataReviewEditorProps) {
  const [fullName, setFullName] = useState(initialBiodata.fullName ?? "");
  const [nameSource, setNameSource] = useState<NameSource>(
    initialBiodata.provenance?.fullName?.status ?? "user_entered"
  );
  const [dateOfBirth, setDateOfBirth] = useState(initialDateOfBirth);
  const [timeOfBirth, setTimeOfBirth] = useState(initialTimeOfBirth);
  const [initialSections] = useState(() => normalizeBiodataSections(initialBiodata));
  const [sections, setSections] = useState<BiodataSections>(() => ({
    ...initialSections,
    candidateDetails: initialSections.candidateDetails.filter((row) => !isFixedRow(row)),
  }));
  const [unclassifiedFields, setUnclassifiedFields] = useState(
    initialBiodata.unclassifiedFields ?? []
  );
  const [openSections, setOpenSections] = useState<FoldedSection[]>(() =>
    SECTIONS.map((section) => section.key).filter((key) => initialSections[key].length > 0)
  );
  const [newRowId, setNewRowId] = useState<string | null>(null);
  const [errors, setErrors] = useState<{ name?: string; profileType?: string; birth?: string }>({});
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isJsonShown, setIsJsonShown] = useState(false);
  const [isJsonCopied, setIsJsonCopied] = useState(false);

  const terminology = getProfileTerminology(profileType);
  const candidateNames = initialBiodata.candidateNames ?? [];
  const hasSeveralNames = candidateNames.length > 1;
  const mustConfirmName = hasSeveralNames && nameSource === "uncertain";
  const birthBounds = getBirthDateBounds(new Date(), profileType);
  const birthInDocument = initialSections.candidateDetails
    .filter((row) => birthLabelKind(row.label) && row.value)
    .map((row) => row.value)
    .join(", ");

  const changeSection =
    <Key extends keyof BiodataSections>(key: Key) =>
    (change: (rows: BiodataSections[Key]) => BiodataSections[Key]) =>
      setSections((current) => ({ ...current, [key]: change(current[key]) }));

  const addRow = (key: keyof BiodataSections) => {
    const row = newRow(key);
    setSections((current) => ({ ...current, [key]: [...current[key], row] }));
    setNewRowId(row.id);
  };

  const changeName = (name: string) => {
    setFullName(name);
    setNameSource(
      nameSource === "missing" || nameSource === "user_entered" ? "user_entered" : "user_modified"
    );
    if (validateName(name).isValid) setErrors((current) => ({ ...current, name: undefined }));
  };

  const changeBirth = (change: () => void) => {
    change();
    setErrors((current) => ({ ...current, birth: undefined }));
  };

  /** Takes a line that could not be read over into the rows above it. */
  const keepLine = ({ id, section, text }: UnclassifiedBiodataItem) => {
    const label = section ? `${section} Note` : terminology.noteDefaultLabel;
    changeSection("candidateDetails")((rows) => [...rows, { id, label, value: text }]);
    dismissLine(id);
  };
  const dismissLine = (id: string) =>
    setUnclassifiedFields((lines) => lines.filter((line) => line.id !== id));

  const biodata: StructuredBiodata = {
    ...initialBiodata,
    ...sections,
    fullName,
    candidateNameLabel: terminology.nameLabel,
    candidateNames,
    candidateDetails: [
      ...(profileType ? [profileTypeRow(profileType)] : []),
      ...(dateOfBirth ? [birthRow(dateOfBirth, timeOfBirth)] : []),
      ...initialSections.candidateDetails.filter(isGenderEntry),
      ...sections.candidateDetails,
    ],
    unclassifiedFields,
    provenance: { fullName: { status: nameSource } },
  };

  const submit = () => {
    const birthErrors = validateBirthDateTime(dateOfBirth, timeOfBirth, { profileType });
    const found = {
      name: mustConfirmName ? terminology.multipleNamesError : validateName(fullName).error,
      profileType: profileType
        ? undefined
        : "Please select Profile Type (Bride or Groom) before saving.",
      birth: birthErrors.dateOfBirth ?? birthErrors.timeOfBirth,
    };
    setErrors(found);
    if (!profileType || found.name || found.birth) setIsPreviewing(false);
    else onSubmit(biodata, { profileType, dateOfBirth, timeOfBirth });
  };

  if (isPreviewing) {
    return (
      <BiodataPreview
        biodata={biodata}
        profileType={profileType}
        isSubmitting={isSubmitting}
        submitLabel={submitLabel}
        onBackToEdit={() => setIsPreviewing(false)}
        onSubmit={submit}
      />
    );
  }

  const nameBadge = NAME_BADGES[nameSource];
  const formattedBirth = formatBirthDateTimeDisplay(dateOfBirth, timeOfBirth);
  const json = isJsonShown ? JSON.stringify(biodata, null, 2) : "";
  const sectionRows: Record<FoldedSection, ReactNode> = {
    employment: (
      <RecordCards
        rows={sections.employment}
        onChange={changeSection("employment")}
        newRowId={newRowId}
        recordName="Employment"
        fields={JOB_FIELDS}
      />
    ),
    familyDetails: (
      <LabelledRows
        rows={sections.familyDetails}
        onChange={changeSection("familyDetails")}
        newRowId={newRowId}
        rowName="family detail"
        labelPrefix="Family label"
        labelPlaceholder="Label (e.g. Father's Name, Mother's Occupation)"
      />
    ),
    education: (
      <RecordCards
        rows={sections.education}
        onChange={changeSection("education")}
        newRowId={newRowId}
        recordName="Education"
        fields={DEGREE_FIELDS}
      />
    ),
    contactDetails: (
      <LabelledRows
        rows={sections.contactDetails}
        onChange={changeSection("contactDetails")}
        newRowId={newRowId}
        rowName="contact entry"
        labelPrefix="Contact label"
        labelPlaceholder="Label (e.g. Contact No, WhatsApp, Email, Address)"
        valuePlaceholder="Phone number, email, or address (optional)"
        withContactLinks
      />
    ),
  };

  return (
    <div className={styles.editorCard}>
      {!fullName.trim() && (
        <div className={styles.missingNameAlert}>
          <AlertCircle size={20} />
          <span>{terminology.nameMissingAlert}</span>
        </div>
      )}

      {hasSeveralNames && (
        <div className={styles.candidateNamesBanner}>
          <div className={styles.candidateNamesTitle}>
            {mustConfirmName
              ? terminology.multipleNamesTitle
              : terminology.multipleNamesConfirmedTitle}
          </div>
          <p>{terminology.multipleNamesPrompt}</p>
          <div className={styles.candidatePills}>
            {candidateNames.map((name) => {
              const isChosen = fullName.toLowerCase() === name.toLowerCase();
              return (
                <button
                  key={name}
                  type="button"
                  className={`${styles.candidatePill} ${isChosen ? styles.candidatePillActive : ""}`}
                  onClick={() => changeName(name)}
                >
                  {isChosen && <UserCheck size={14} />} {name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <form
        className={styles.editorForm}
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div className={styles.section}>
          <div className={styles.fixedFieldsStack} data-testid="fixed-profile-fields">
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel} htmlFor="candidate-name-input">
                <span>
                  {terminology.nameLabel} <Required />
                </span>
                {nameBadge && (
                  <span className={`${styles.provenanceBadge} ${nameBadge[1]}`}>{nameBadge[0]}</span>
                )}
              </label>
              <input
                id="candidate-name-input"
                type="text"
                className={styles.input}
                placeholder={terminology.namePlaceholder}
                value={fullName}
                onChange={(event) => changeName(event.target.value)}
              />
              {errors.name && (
                <div className={styles.fieldErrorText} role="alert">
                  {errors.name}
                </div>
              )}
            </div>

            <div className={styles.formGroup}>
              <select
                id="profile-type-select"
                name="profileType"
                aria-label="Profile Type"
                className={styles.select}
                value={profileType ?? ""}
                onChange={(event) => {
                  const chosen = normalizeProfileTypeValue(event.target.value);
                  if (!chosen) return;
                  setErrors((current) => ({ ...current, profileType: undefined }));
                  onProfileTypeChange(chosen);
                }}
              >
                {!profileType && <option value="">-- Select Profile Type (Required) --</option>}
                <option value="BRIDE">Bride</option>
                <option value="GROOM">Groom</option>
              </select>
              {errors.profileType && (
                <div className={styles.fieldErrorText} role="alert">
                  {errors.profileType}
                </div>
              )}
            </div>

            <div className={styles.fixedBirthBox} data-testid="fixed-birth-datetime-field">
              <div className={styles.fixedBirthHeader}>
                <span className={styles.fieldLabel}>
                  <span>
                    Date &amp; Time of Birth <Required />
                  </span>
                </span>
                {formattedBirth && (
                  <span
                    className={styles.fixedBirthFormatted}
                    data-testid="formatted-birth-datetime"
                  >
                    {formattedBirth}
                  </span>
                )}
              </div>
              <div className={styles.fixedBirthControls}>
                <input
                  id="fixed-birth-date"
                  name="dateOfBirth"
                  type="date"
                  aria-label="Date of Birth"
                  min={birthBounds.minDate}
                  max={birthBounds.maxDate}
                  className={styles.input}
                  value={dateOfBirth}
                  onChange={(event) => changeBirth(() => setDateOfBirth(event.target.value))}
                />
                <input
                  id="fixed-birth-time"
                  name="timeOfBirth"
                  type="time"
                  aria-label="Time of Birth (optional)"
                  className={styles.input}
                  value={timeOfBirth}
                  onChange={(event) => changeBirth(() => setTimeOfBirth(event.target.value))}
                />
              </div>
              {!dateOfBirth && birthInDocument && (
                <p className={styles.emptySectionHint}>
                  The document says “{birthInDocument}”. Please choose the date it means.
                </p>
              )}
              {errors.birth && (
                <div className={styles.fieldErrorText} role="alert">
                  {errors.birth}
                </div>
              )}
            </div>

            {uploadSlot && <div className={styles.uploadSlotAfterFixed}>{uploadSlot}</div>}
          </div>

          {sections.candidateDetails.length === 0 ? (
            <p className={styles.emptySectionHint}>{terminology.detailsEmptyHint}</p>
          ) : (
            <LabelledRows
              rows={sections.candidateDetails}
              onChange={changeSection("candidateDetails")}
              newRowId={newRowId}
              rowName={`${terminology.subjectLower} detail`}
              labelPlaceholder="Label (e.g. Height, Complexion, Rashi)"
            />
          )}

          {unclassifiedFields.length > 0 && (
            <div className={styles.unreadLines}>
              <strong>{terminology.unrecognizedLinesHeading}</strong>
              {unclassifiedFields.map((line) => (
                <div key={line.id} className={styles.repeatableCard}>
                  <div className={styles.repeatableCardHeader}>
                    <span className={styles.repeatableIndex}>
                      {line.section ? `Section: ${line.section}` : "Unclassified Line"}
                    </span>
                    <div className={styles.unreadLineActions}>
                      <button
                        type="button"
                        className={styles.addItemButton}
                        onClick={() => keepLine(line)}
                      >
                        <ArrowRightCircle size={14} /> {terminology.addUnclassifiedLabel}
                      </button>
                      <button
                        type="button"
                        className={styles.removeButton}
                        aria-label="Dismiss unclassified line"
                        title="Dismiss unclassified line"
                        onClick={() => dismissLine(line.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <div>{line.text}</div>
                </div>
              ))}
            </div>
          )}

          <div
            className={styles.quickSectionActionsRow}
            role="group"
            aria-label="Biodata detail actions"
            data-testid="quick-section-actions"
          >
            <button
              type="button"
              className={styles.quickSectionActionButton}
              onClick={() => addRow("candidateDetails")}
            >
              <Plus size={14} /> Add Detail
            </button>
            {SECTIONS.map(({ key, title, htmlId }) => {
              const isOpen = openSections.includes(key);
              return (
                <button
                  key={key}
                  type="button"
                  className={`${styles.quickSectionActionButton} ${
                    isOpen ? styles.quickSectionActionButtonActive : ""
                  }`}
                  aria-expanded={isOpen}
                  aria-controls={htmlId}
                  onClick={() =>
                    setOpenSections(
                      isOpen ? openSections.filter((other) => other !== key) : [...openSections, key]
                    )
                  }
                >
                  <Plus size={14} /> {title}
                </button>
              );
            })}
          </div>
        </div>

        {SECTIONS.filter(({ key }) => openSections.includes(key)).map((section) => (
          <div key={section.key} id={section.htmlId} className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>{section.title}</span>
              <button
                type="button"
                className={styles.addItemButton}
                onClick={() => addRow(section.key)}
              >
                <Plus size={14} /> {section.addLabel}
              </button>
            </div>
            {sections[section.key].length === 0 ? (
              <p className={styles.emptySectionHint}>{section.emptyHint}</p>
            ) : (
              sectionRows[section.key]
            )}
          </div>
        ))}

        {isJsonShown && (
          <div className={styles.jsonInspectorBox} data-testid="json-inspector-drawer">
            <div className={styles.jsonInspectorHeader}>
              <strong>Authoritative Biodata JSON State</strong>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={async () => {
                  await navigator.clipboard.writeText(json);
                  setIsJsonCopied(true);
                  setTimeout(() => setIsJsonCopied(false), 2000);
                }}
              >
                <Copy size={14} /> {isJsonCopied ? "Copied!" : "Copy JSON"}
              </button>
            </div>
            <pre className={styles.jsonViewer}>{json}</pre>
          </div>
        )}

        <div className={styles.footerActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={isSubmitting}
            onClick={() => setIsJsonShown(!isJsonShown)}
          >
            <Code size={16} /> {isJsonShown ? "Hide JSON" : "Inspect JSON"}
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={isSubmitting}
            onClick={() => setIsPreviewing(true)}
          >
            <Eye size={16} /> Preview
          </button>
          <button
            type="submit"
            className={styles.primaryButton}
            disabled={isSubmitting || !fullName.trim() || mustConfirmName}
          >
            <Send size={16} />
            {isSubmitting ? "Submitting..." : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
