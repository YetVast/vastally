"use client";

import { useState, type ReactNode } from "react";
import {
  AlertCircle,
  BriefcaseBusiness,
  Check,
  Code,
  Copy,
  Eye,
  GraduationCap,
  Images,
  ListChecks,
  Phone,
  Plus,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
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
import { Spinner } from "@/components/ui/Spinner";
import { BiodataPreview } from "./BiodataPreview";
import { ContactActionLinks } from "./ContactActionLinks";
import { SortableList } from "./SortableList";
import styles from "./DocumentProcessing.module.css";

type FoldedSection = Exclude<keyof BiodataSections, "candidateDetails">;
type SectionChange<Row> = (change: (rows: Row[]) => Row[]) => void;

/** These have a field of their own above the rows, or follow from one. */
const isFixedRow = (row: BiodataDetailEntry) =>
  isProfileTypeEntry(row) || isGenderEntry(row) || birthLabelKind(row.label) !== null;

/** Only where the name still has to be looked at; a name somebody typed needs no remark. */
const NAME_BADGES: Partial<Record<NameSource, [text: string, className: string]>> = {
  extracted: ["Filled in for you", styles.badgeRead],
  uncertain: ["Needs Review", styles.badgeUncertain],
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
  icon: LucideIcon;
  title: string;
  htmlId: string;
  addLabel: string;
  emptyHint: string;
}> = [
  {
    key: "employment",
    icon: BriefcaseBusiness,
    title: "Employment Details",
    htmlId: "section-employment-details",
    addLabel: "Add Role",
    emptyHint: "No job yet. Click “Add Role” to add one.",
  },
  {
    key: "familyDetails",
    icon: UsersRound,
    title: "Family Details",
    htmlId: "section-family-details",
    addLabel: "Add Detail",
    emptyHint: "Nothing yet. Click “Add Detail” to add parents, brothers and sisters, or the family.",
  },
  {
    key: "education",
    icon: GraduationCap,
    title: "Education Details",
    htmlId: "section-education-details",
    addLabel: "Add Education",
    emptyHint: "No degree or school yet. Click “Add Education” to add one.",
  },
  {
    key: "contactDetails",
    icon: Phone,
    title: "Contact Details",
    htmlId: "section-contact-details",
    addLabel: "Add Contact",
    emptyHint: "Nothing yet. Click “Add Contact” to add a phone number, WhatsApp, email or address.",
  },
];

const newRow = (key: keyof BiodataSections) => {
  const id = generateUUID();
  if (key === "employment") return { id, designation: "" };
  if (key === "education") return { id, qualification: "" };
  return { id, label: "", value: "" };
};

/** What fits on one line of a phone. */
const LONG_TEXT = 26;

/** One line to type in, or a box that grows for a text that would not fit on it. */
function ValueField(props: {
  value: string;
  label: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const { value, label, placeholder, onChange } = props;
  // Decided once, because a field that is swapped while somebody types in it loses the cursor.
  const [isLong] = useState(value.length > LONG_TEXT);
  const shared = { className: styles.input, "aria-label": label, placeholder, value };
  return isLong ? (
    <textarea
      {...shared}
      rows={1}
      onChange={(event) => onChange(event.target.value.replace(/\n/g, " "))}
    />
  ) : (
    <input type="text" {...shared} onChange={(event) => onChange(event.target.value)} />
  );
}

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
            className={`${styles.input} ${styles.labelInput}`}
            aria-label={`${labelPrefix} for ${row.label || rowName}`}
            placeholder={labelPlaceholder}
            value={row.label}
            autoFocus={row.id === newRowId}
            onChange={(event) => update(row.id, { label: event.target.value })}
          />
          <div className={styles.contactValueWithActions}>
            <ValueField
              label={row.label || `${rowName} value`}
              placeholder={valuePlaceholder}
              value={row.value}
              onChange={(value) => update(row.id, { value })}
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
      className={styles.recordList}
      describe={(row) => valueOf(row, fields[0][0]) || recordName}
      onChange={onChange}
    >
      {(row, index) => (
        <div className={styles.record}>
          <span className={styles.recordName}>
            {recordName} {rows.length > 1 && index + 1}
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

const FieldError = ({ children }: { children?: string }) =>
  children ? (
    <div className={styles.fieldErrorText} role="alert">
      {children}
    </div>
  ) : null;

function SectionCard(props: {
  id?: string;
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
  testId?: string;
  children: ReactNode;
}) {
  const { id, icon: Icon, title, action, testId, children } = props;
  return (
    <section id={id} className={styles.card} aria-label={title} data-testid={testId}>
      <header className={styles.cardHeader}>
        <span className={styles.cardIcon} aria-hidden="true">
          <Icon size={18} />
        </span>
        <h2 className={styles.cardTitle}>{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

interface BiodataReviewEditorProps {
  initialBiodata: StructuredBiodata;
  /** `null` until somebody has chosen it, when an import could not tell. */
  profileType: SeekerProfileType | null;
  onProfileTypeChange: (profileType: SeekerProfileType) => void;
  initialDateOfBirth: string;
  initialTimeOfBirth: string;
  isSubmitting: boolean;
  submitLabel: string;
  /** Photos and files, shown below the name, type and birth. */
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
  const state = JSON.stringify([
    fullName,
    profileType,
    dateOfBirth,
    timeOfBirth,
    sections,
    unclassifiedFields,
  ]);
  const [stateAtStart] = useState(state);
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

  const toggleSection = (key: FoldedSection) => {
    if (openSections.includes(key)) {
      setOpenSections(openSections.filter((other) => other !== key));
      return;
    }
    setOpenSections([...openSections, key]);
    if (sections[key].length === 0) addRow(key);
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
    if (profileType && !found.name && !found.birth) {
      onSubmit(biodata, { profileType, dateOfBirth, timeOfBirth });
      return;
    }
    setIsPreviewing(false);
    const fieldId = found.name
      ? "candidate-name-input"
      : found.profileType
        ? "profile-type-select"
        : "fixed-birth-date";
    // The fields are not there yet when the preview was open.
    requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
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

  const hint = !fullName.trim()
    ? "Add the name first."
    : mustConfirmName
      ? "Confirm the name first."
      : errors.name || errors.profileType || errors.birth
        ? "Please check the fields marked in red."
        : state === stateAtStart
          ? ""
          : "Your changes are not saved yet.";

  return (
    <form
      className={styles.editor}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {!fullName.trim() && (
        <div className={styles.missingNameAlert}>
          <AlertCircle size={20} aria-hidden="true" />
          <span>{terminology.nameMissingAlert}</span>
        </div>
      )}

      {hasSeveralNames && (
        <div className={styles.namesBanner}>
          <strong>
            {mustConfirmName
              ? terminology.multipleNamesTitle
              : terminology.multipleNamesConfirmedTitle}
          </strong>
          <p>{terminology.multipleNamesPrompt}</p>
          <div className={styles.chips}>
            {candidateNames.map((name) => {
              const isChosen = fullName.toLowerCase() === name.toLowerCase();
              return (
                <button
                  key={name}
                  type="button"
                  className={styles.chip}
                  aria-pressed={isChosen}
                  onClick={() => changeName(name)}
                >
                  {isChosen && <Check size={15} aria-hidden="true" />} {name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <SectionCard icon={UserRound} title="Basic Details" testId="fixed-profile-fields">
        <div className={styles.basicGrid}>
          <div className={styles.formGroup}>
            <label className={styles.fieldLabel} htmlFor="candidate-name-input">
              <span>
                {terminology.nameLabel} <Required />
              </span>
              {nameBadge && (
                <span className={`${styles.badge} ${nameBadge[1]}`}>{nameBadge[0]}</span>
              )}
            </label>
            <input
              id="candidate-name-input"
              type="text"
              className={styles.input}
              placeholder={terminology.namePlaceholder}
              value={fullName}
              aria-invalid={Boolean(errors.name)}
              onChange={(event) => changeName(event.target.value)}
            />
            <FieldError>{errors.name}</FieldError>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.fieldLabel} htmlFor="profile-type-select">
              <span>
                Profile Type <Required />
              </span>
            </label>
            <select
              id="profile-type-select"
              name="profileType"
              className={styles.input}
              value={profileType ?? ""}
              aria-invalid={Boolean(errors.profileType)}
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
            <FieldError>{errors.profileType}</FieldError>
          </div>
        </div>

        <div className={styles.birth} data-testid="fixed-birth-datetime-field">
          <div className={styles.birthControls}>
            <label className={styles.formGroup}>
              <span className={styles.fieldLabel}>
                <span>
                  Date of Birth <Required />
                </span>
              </span>
              <input
                id="fixed-birth-date"
                name="dateOfBirth"
                type="date"
                min={birthBounds.minDate}
                max={birthBounds.maxDate}
                className={styles.input}
                value={dateOfBirth}
                aria-invalid={Boolean(errors.birth)}
                onChange={(event) => changeBirth(() => setDateOfBirth(event.target.value))}
              />
            </label>
            <label className={styles.formGroup}>
              <span className={styles.fieldLabel}>Time of Birth, if known</span>
              <input
                id="fixed-birth-time"
                name="timeOfBirth"
                type="time"
                className={styles.input}
                value={timeOfBirth}
                onChange={(event) => changeBirth(() => setTimeOfBirth(event.target.value))}
              />
            </label>
          </div>
          {dateOfBirth && formattedBirth && (
            <p className={styles.hint}>
              Shown as{" "}
              <strong data-testid="formatted-birth-datetime">{formattedBirth}</strong>
            </p>
          )}
          {!dateOfBirth && birthInDocument && (
            <p className={styles.hint}>
              The document says “{birthInDocument}”. Please choose the date it means.
            </p>
          )}
          <FieldError>{errors.birth}</FieldError>
        </div>
      </SectionCard>

      {uploadSlot && (
        <SectionCard icon={Images} title="Photos and Files">
          {uploadSlot}
        </SectionCard>
      )}

      <SectionCard icon={ListChecks} title="Personal Details">
        {sections.candidateDetails.length === 0 ? (
          <p className={styles.hint}>{terminology.detailsEmptyHint}</p>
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
              <div key={line.id} className={styles.unreadLine}>
                <p>
                  {line.section && <span>{line.section}</span>}
                  {line.text}
                </p>
                <button type="button" className={styles.smallButton} onClick={() => keepLine(line)}>
                  <Plus size={15} aria-hidden="true" /> {terminology.addUnclassifiedLabel}
                </button>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label="Dismiss unclassified line"
                  title="Leave this line out"
                  onClick={() => dismissLine(line.id)}
                >
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div
          className={styles.chips}
          role="group"
          aria-label="Biodata detail actions"
          data-testid="quick-section-actions"
        >
          <button
            type="button"
            className={styles.addButton}
            onClick={() => addRow("candidateDetails")}
          >
            <Plus size={15} aria-hidden="true" /> Add Detail
          </button>
          {SECTIONS.map(({ key, title, htmlId }) => {
            const isOpen = openSections.includes(key);
            const Icon = isOpen ? Check : Plus;
            return (
              <button
                key={key}
                type="button"
                className={styles.chip}
                aria-expanded={isOpen}
                aria-controls={htmlId}
                onClick={() => toggleSection(key)}
              >
                <Icon size={15} aria-hidden="true" /> {title}
              </button>
            );
          })}
        </div>
      </SectionCard>

      {SECTIONS.filter(({ key }) => openSections.includes(key)).map((section) => (
        <SectionCard
          key={section.key}
          id={section.htmlId}
          icon={section.icon}
          title={section.title}
          action={
            <button
              type="button"
              className={styles.smallButton}
              onClick={() => addRow(section.key)}
            >
              <Plus size={15} aria-hidden="true" /> {section.addLabel}
            </button>
          }
        >
          {sections[section.key].length === 0 ? (
            <p className={styles.hint}>{section.emptyHint}</p>
          ) : (
            sectionRows[section.key]
          )}
        </SectionCard>
      ))}

      {isJsonShown && (
        <div className={styles.jsonBox} data-testid="json-inspector-drawer">
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>The biodata as JSON</h2>
            <button
              type="button"
              className={styles.smallButton}
              onClick={async () => {
                await navigator.clipboard.writeText(json);
                setIsJsonCopied(true);
                setTimeout(() => setIsJsonCopied(false), 2000);
              }}
            >
              <Copy size={14} aria-hidden="true" /> {isJsonCopied ? "Copied!" : "Copy JSON"}
            </button>
          </div>
          <pre>{json}</pre>
        </div>
      )}
      <button
        type="button"
        className={styles.jsonButton}
        disabled={isSubmitting}
        onClick={() => setIsJsonShown(!isJsonShown)}
      >
        <Code size={15} aria-hidden="true" /> {isJsonShown ? "Hide JSON" : "Inspect JSON"}
      </button>

      <div className={styles.saveBar}>
        <span className={styles.saveHint} role="status">
          {hint}
        </span>
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={isSubmitting}
          onClick={() => setIsPreviewing(true)}
        >
          <Eye size={17} aria-hidden="true" /> Preview
        </button>
        <button
          type="submit"
          className={styles.primaryButton}
          disabled={isSubmitting || !fullName.trim() || mustConfirmName}
        >
          {isSubmitting ? <Spinner size={17} /> : <Check size={17} aria-hidden="true" />}
          {isSubmitting ? "Saving..." : submitLabel}
        </button>
      </div>
    </form>
  );
}
