"use client";

import { useState } from "react";
import {
  AdditionalDetailEntry,
  EducationEntry,
  EmploymentEntry,
  FamilyDetailEntry,
  StructuredBiodata,
  UnclassifiedBiodataItem,
} from "@/types/biodata";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import {
  confirmAmbiguousDateEntry,
  prepareBiodataSubmissionPayload,
  updateAdditionalDateEntry,
  updateAdditionalTimeEntry,
} from "@/lib/document-processing/mapping/biodataEditorState";
import {
  deriveAdditionalDetailsFromLegacyPersonalInfo,
  sortBySourceOrder,
} from "@/lib/document-processing/mapping/biodataOrdering";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { BiodataPreview } from "./BiodataPreview";
import styles from "./DocumentProcessing.module.css";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightCircle,
  Code,
  Copy,
  Eye,
  Plus,
  Send,
  Trash2,
  UserCheck,
} from "lucide-react";

interface BiodataReviewEditorProps {
  initialBiodata: StructuredBiodata;
  documentFileName: string;
  isSubmitting?: boolean;
  onSubmit: (reviewedBiodata: StructuredBiodata) => void;
  onCancel?: () => void;
}

function initializeEditorState(initial: StructuredBiodata): StructuredBiodata {
  const additional =
    initial.additionalDetails !== undefined
      ? sortBySourceOrder(initial.additionalDetails)
      : deriveAdditionalDetailsFromLegacyPersonalInfo(initial.personalInfo);

  const family = sortBySourceOrder(initial.familyDetails || []);

  return {
    ...initial,
    familyDetails: family,
    additionalDetails: additional,
  };
}

export function BiodataReviewEditor({
  initialBiodata,
  documentFileName,
  isSubmitting = false,
  onSubmit,
  onCancel,
}: BiodataReviewEditorProps) {
  // Single authoritative JSON state shared by Edit mode, JSON Inspector, Preview, and Submission
  const [biodata, setBiodata] = useState<StructuredBiodata>(() =>
    initializeEditorState(initialBiodata)
  );
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [showJsonInspector, setShowJsonInspector] = useState(false);
  const [nameError, setNameError] = useState("");
  const [copiedJson, setCopiedJson] = useState(false);

  const markProvenanceModified = (
    field: string,
    status: "user_modified" | "user_entered" = "user_modified"
  ) => {
    setBiodata((prev) => ({
      ...prev,
      provenance: {
        ...prev.provenance,
        [field]: {
          ...prev.provenance[field],
          field,
          status,
          isAmbiguous: false,
          confidence: "high",
          confidenceBasis:
            status === "user_entered"
              ? "User entered during review"
              : "User modified during review",
        },
      },
    }));
  };

  // 1. Candidate Details updates
  const handleNameChange = (newName: string) => {
    const val = validateName(newName);
    if (val.isValid) {
      setNameError("");
    }
    setBiodata((prev) => ({
      ...prev,
      fullName: newName,
      personalInfo: {
        ...prev.personalInfo,
        fullName: newName,
      },
      provenance: {
        ...prev.provenance,
        fullName: {
          field: "fullName",
          sourceText: newName,
          sourceLabel: prev.candidateNameLabel,
          status:
            prev.provenance["fullName"]?.status === "missing"
              ? "user_entered"
              : "user_modified",
          isAmbiguous: false,
          confidence: "high",
          confidenceBasis: "User confirmed or modified candidate name",
        },
      },
    }));
  };

  // 2. Education management
  const handleAddEducation = () => {
    const newEntry: EducationEntry = {
      id: generatePrefixedId("edu"),
      qualification: "",
      institution: "",
      graduationYear: "",
      specialization: "",
    };
    setBiodata((prev) => ({
      ...prev,
      education: [...prev.education, newEntry],
    }));
  };

  const handleUpdateEducation = (id: string, updates: Partial<EducationEntry>) => {
    setBiodata((prev) => ({
      ...prev,
      education: prev.education.map((e) => (e.id === id ? { ...e, ...updates } : e)),
    }));
    markProvenanceModified(`education.${id}`);
  };

  const handleRemoveEducation = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      education: prev.education.filter((e) => e.id !== id),
    }));
  };

  // 3. Employment management
  const handleAddEmployment = () => {
    const newEntry: EmploymentEntry = {
      id: generatePrefixedId("emp"),
      designation: "",
      employer: "",
      location: "",
      duration: "",
    };
    setBiodata((prev) => ({
      ...prev,
      employment: [...prev.employment, newEntry],
    }));
  };

  const handleUpdateEmployment = (id: string, updates: Partial<EmploymentEntry>) => {
    setBiodata((prev) => ({
      ...prev,
      employment: prev.employment.map((e) => (e.id === id ? { ...e, ...updates } : e)),
    }));
    markProvenanceModified(`employment.${id}`);
  };

  const handleRemoveEmployment = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      employment: prev.employment.filter((e) => e.id !== id),
    }));
  };

  // 4. Family Details (dynamic label-value rows in source order)
  const familyDetails = biodata.familyDetails || [];

  const handleAddFamilyDetail = () => {
    const newEntry: FamilyDetailEntry = {
      id: generatePrefixedId("fam"),
      label: "",
      value: "",
    };
    setBiodata((prev) => ({
      ...prev,
      familyDetails: [...(prev.familyDetails || []), newEntry],
    }));
  };

  const handleUpdateFamilyDetail = (id: string, updates: Partial<FamilyDetailEntry>) => {
    setBiodata((prev) => ({
      ...prev,
      familyDetails: (prev.familyDetails || []).map((f) =>
        f.id === id ? { ...f, ...updates } : f
      ),
    }));
    markProvenanceModified(`family.${id}`);
  };

  const handleRemoveFamilyDetail = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      familyDetails: (prev.familyDetails || []).filter((f) => f.id !== id),
    }));
  };

  // 5. Additional Details (dynamic label-value rows in source order, with date/time synchronization)
  const additionalDetails = biodata.additionalDetails || [];

  const handleAddAdditionalDetail = () => {
    const newEntry: AdditionalDetailEntry = {
      id: generatePrefixedId("add"),
      label: "",
      value: "",
      fieldKind: "text",
    };
    setBiodata((prev) => ({
      ...prev,
      additionalDetails: [...(prev.additionalDetails || []), newEntry],
    }));
  };

  const handleUpdateAdditionalDetail = (
    id: string,
    updater: (current: AdditionalDetailEntry) => AdditionalDetailEntry
  ) => {
    setBiodata((prev) => ({
      ...prev,
      additionalDetails: (prev.additionalDetails || []).map((item) =>
        item.id === id ? updater(item) : item
      ),
    }));
    markProvenanceModified(`additional.${id}`);
  };

  const handleDateChangeForEntry = (entry: AdditionalDetailEntry, newIsoDate: string) => {
    handleUpdateAdditionalDetail(entry.id, (cur) => updateAdditionalDateEntry(cur, newIsoDate));
  };

  const handleTimeChangeForEntry = (entry: AdditionalDetailEntry, newTime24: string) => {
    handleUpdateAdditionalDetail(entry.id, (cur) => updateAdditionalTimeEntry(cur, newTime24));
  };

  const handleAmbiguousDateConfirmInput = (entry: AdditionalDetailEntry, rawText: string) => {
    handleUpdateAdditionalDetail(entry.id, (cur) => confirmAmbiguousDateEntry(cur, rawText));
  };

  const handleRemoveAdditionalDetail = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      additionalDetails: (prev.additionalDetails || []).filter((a) => a.id !== id),
    }));
  };

  // Unclassified items resolution into Additional Details
  const unclassifiedFields = biodata.unclassifiedFields || [];

  const handlePromoteUnclassified = (item: UnclassifiedBiodataItem) => {
    const promoted: AdditionalDetailEntry = {
      id: generatePrefixedId("add"),
      label: item.section ? `${item.section} Note` : "Additional Detail",
      value: item.text,
      sourceOrder: item.sourceOrder,
      fieldKind: "text",
      originalValue: item.text,
    };
    setBiodata((prev) => ({
      ...prev,
      additionalDetails: sortBySourceOrder([...(prev.additionalDetails || []), promoted]),
      unclassifiedFields: (prev.unclassifiedFields || []).filter((u) => u.id !== item.id),
    }));
  };

  const handleDismissUnclassified = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      unclassifiedFields: (prev.unclassifiedFields || []).filter((u) => u.id !== id),
    }));
  };

  const submitCurrentBiodata = () => {
    const nameVal = validateName(biodata.fullName);
    if (!nameVal.isValid) {
      setIsPreviewMode(false);
      setNameError(nameVal.error || "Please enter a valid full name to continue.");
      return;
    }

    if (
      (biodata.candidateNames || []).length > 1 &&
      biodata.provenance["fullName"]?.status === "uncertain"
    ) {
      setIsPreviewMode(false);
      setNameError(
        "Multiple candidate names were detected. Please click or confirm the correct candidate name above before submitting."
      );
      return;
    }

    const payload = prepareBiodataSubmissionPayload(biodata);
    const validation = validateBiodata(payload);
    if (!validation.isValid) {
      setIsPreviewMode(false);
      setNameError(
        validation.errors[0]?.message || "Please resolve validation errors before submitting."
      );
      return;
    }

    onSubmit(payload);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitCurrentBiodata();
  };

  const copyJson = () => {
    navigator.clipboard.writeText(JSON.stringify(biodata, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2000);
  };

  const isNameMissing = !biodata.fullName.trim();
  const hasMultipleCandidates = (biodata.candidateNames || []).length > 1;
  const needsNameConfirmation =
    hasMultipleCandidates && biodata.provenance["fullName"]?.status === "uncertain";

  const renderProvenanceBadge = (fieldKey: string) => {
    const prov = biodata.provenance[fieldKey];
    if (!prov) return null;

    if (prov.status === "user_modified") {
      return <span className={`${styles.provenanceBadge} ${styles.provenanceModified}`}>Modified</span>;
    }
    if (prov.status === "user_entered") {
      return <span className={`${styles.provenanceBadge} ${styles.provenanceEntered}`}>Entered</span>;
    }
    if (prov.status === "uncertain") {
      return <span className={`${styles.provenanceBadge} ${styles.provenanceUncertain}`}>Needs Review</span>;
    }
    if (prov.status === "extracted") {
      return <span className={`${styles.provenanceBadge} ${styles.provenanceExtracted}`}>Extracted</span>;
    }
    return null;
  };

  if (isPreviewMode) {
    return (
      <BiodataPreview
        biodata={biodata}
        isSubmitting={isSubmitting}
        onBackToEdit={() => setIsPreviewMode(false)}
        onSubmit={submitCurrentBiodata}
      />
    );
  }

  return (
    <div className={styles.editorCard}>
      {/* Editor Header */}
      <div className={styles.editorHeader}>
        <div>
          <h2 className={styles.editorTitle}>Review & Edit Extracted Biodata</h2>
          <p className={styles.editorSubtitle}>
            Source: <strong>{documentFileName}</strong> • Review and edit fields before previewing or submitting.
          </p>
        </div>

        <div className={styles.toolbarActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setIsPreviewMode(true)}
          >
            <Eye size={16} /> Preview
          </button>

          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => setShowJsonInspector((prev) => !prev)}
          >
            <Code size={16} /> {showJsonInspector ? "Hide JSON" : "Inspect JSON"}
          </button>
        </div>
      </div>

      {/* JSON Inspection Drawer */}
      {showJsonInspector && (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>
              Authoritative Biodata JSON State
            </span>
            <button
              type="button"
              className={styles.secondaryButton}
              style={{ padding: "0.3rem 0.6rem", fontSize: "0.8rem" }}
              onClick={copyJson}
            >
              <Copy size={14} /> {copiedJson ? "Copied!" : "Copy JSON"}
            </button>
          </div>
          <pre className={styles.jsonViewer}>{JSON.stringify(biodata, null, 2)}</pre>
        </div>
      )}

      {/* Missing Name Mandatory Notice */}
      {isNameMissing && (
        <div className={styles.missingNameAlert}>
          <AlertCircle size={20} />
          <span>
            We couldn&apos;t identify your name from the uploaded document. Please enter your full name to continue.
          </span>
        </div>
      )}

      {/* Multiple Candidate Names Selection Banner */}
      {hasMultipleCandidates && (
        <div className={styles.candidateNamesBanner}>
          <div className={styles.candidateNamesTitle}>
            {needsNameConfirmation
              ? "Confirmation Required: Multiple Possible Names Detected"
              : "Candidate Name Confirmed"}
          </div>
          <p style={{ margin: "0 0 0.5rem 0", fontSize: "0.825rem", color: "var(--foreground)" }}>
            We identified multiple plausible candidate names in your document. Click the correct candidate name below to confirm:
          </p>
          <div className={styles.candidatePills}>
            {biodata.candidateNames.map((cand) => (
              <button
                key={cand}
                type="button"
                className={`${styles.candidatePill} ${
                  biodata.fullName.toLowerCase() === cand.toLowerCase()
                    ? styles.candidatePillActive
                    : ""
                }`}
                onClick={() => handleNameChange(cand)}
              >
                {biodata.fullName.toLowerCase() === cand.toLowerCase() && (
                  <UserCheck size={14} style={{ display: "inline", marginRight: "4px" }} />
                )}
                {cand}
              </button>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "2rem" }}>
        {/* Section 1: Candidate Details */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>1. Candidate Details</span>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.fieldLabel} htmlFor="candidate-name-input">
              <span>
                {biodata.candidateNameLabel || "Candidate Name"}{" "}
                <span style={{ color: "var(--destructive)" }}>*</span>
              </span>
              {renderProvenanceBadge("fullName")}
            </label>
            <input
              id="candidate-name-input"
              type="text"
              className={styles.input}
              placeholder="Enter candidate name"
              value={biodata.fullName}
              onChange={(e) => handleNameChange(e.target.value)}
            />
            {nameError && (
              <div style={{ color: "var(--destructive)", fontSize: "0.8rem", marginTop: "0.2rem" }}>
                {nameError}
              </div>
            )}
          </div>
        </div>

        {/* Section 2: Education */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>2. Education</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddEducation}
            >
              <Plus size={14} /> Add Education
            </button>
          </div>

          {biodata.education.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No education entries identified. Click &ldquo;Add Education&rdquo; to add qualifications.
            </p>
          ) : (
            <div className={styles.repeatableList}>
              {biodata.education.map((edu, idx) => (
                <div key={edu.id} className={styles.repeatableCard}>
                  <div className={styles.repeatableCardHeader}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <span className={styles.repeatableIndex}>Education #{idx + 1}</span>
                      {renderProvenanceBadge(`education.${edu.id}`)}
                    </div>
                    <button
                      type="button"
                      className={styles.removeButton}
                      title="Remove entry"
                      onClick={() => handleRemoveEducation(edu.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <div className={styles.formGrid}>
                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Qualification / Degree *</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. BTech, MBA, MCA"
                        value={edu.qualification}
                        onChange={(e) =>
                          handleUpdateEducation(edu.id, { qualification: e.target.value })
                        }
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Specialization / Major</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Computer Science"
                        value={edu.specialization || ""}
                        onChange={(e) =>
                          handleUpdateEducation(edu.id, { specialization: e.target.value })
                        }
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>University / Institution</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Delhi University"
                        value={edu.institution || ""}
                        onChange={(e) =>
                          handleUpdateEducation(edu.id, { institution: e.target.value })
                        }
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Graduation Year</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. 2020"
                        value={edu.graduationYear || ""}
                        onChange={(e) =>
                          handleUpdateEducation(edu.id, { graduationYear: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 3: Employment */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>3. Employment</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddEmployment}
            >
              <Plus size={14} /> Add Role
            </button>
          </div>

          {biodata.employment.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No employment entries identified. Click &ldquo;Add Role&rdquo; to add employment details.
            </p>
          ) : (
            <div className={styles.repeatableList}>
              {biodata.employment.map((emp, idx) => (
                <div key={emp.id} className={styles.repeatableCard}>
                  <div className={styles.repeatableCardHeader}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <span className={styles.repeatableIndex}>Employment #{idx + 1}</span>
                      {renderProvenanceBadge(`employment.${emp.id}`)}
                    </div>
                    <button
                      type="button"
                      className={styles.removeButton}
                      title="Remove entry"
                      onClick={() => handleRemoveEmployment(emp.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <div className={styles.formGrid}>
                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Designation / Job Title *</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Software Engineer - Team Lead"
                        value={emp.designation}
                        onChange={(e) =>
                          handleUpdateEmployment(emp.id, { designation: e.target.value })
                        }
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Company / Employer</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. MayTech India Private Limited"
                        value={emp.employer || ""}
                        onChange={(e) =>
                          handleUpdateEmployment(emp.id, { employer: e.target.value })
                        }
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Work Location</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Hyderabad"
                        value={emp.location || ""}
                        onChange={(e) =>
                          handleUpdateEmployment(emp.id, { location: e.target.value })
                        }
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Experience Duration</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. 3 years, 2021 - Present"
                        value={emp.duration || ""}
                        onChange={(e) =>
                          handleUpdateEmployment(emp.id, { duration: e.target.value })
                        }
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 4: Family Details (Dynamic Label-Value Rows in Source Order) */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>4. Family Details</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddFamilyDetail}
            >
              <Plus size={14} /> Add Family Detail
            </button>
          </div>

          {familyDetails.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No family details identified. Click &ldquo;Add Family Detail&rdquo; to add rows.
            </p>
          ) : (
            <div className={styles.dynamicRowList}>
              {familyDetails.map((fam) => (
                <div key={fam.id} className={styles.dynamicRow}>
                  <input
                    type="text"
                    className={styles.input}
                    aria-label="Family field label"
                    placeholder="Label (e.g. Father's Name)"
                    value={fam.label}
                    onChange={(e) => handleUpdateFamilyDetail(fam.id, { label: e.target.value })}
                  />
                  <input
                    type="text"
                    className={styles.input}
                    aria-label={fam.label || "Family field value"}
                    placeholder="Value"
                    value={fam.value}
                    onChange={(e) => handleUpdateFamilyDetail(fam.id, { value: e.target.value })}
                  />
                  <button
                    type="button"
                    className={styles.removeButton}
                    title="Remove family detail"
                    onClick={() => handleRemoveFamilyDetail(fam.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 5: Additional Details (All Other Extracted Fields in Original Source Order) */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>5. Additional Details</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddAdditionalDetail}
            >
              <Plus size={14} /> Add Detail
            </button>
          </div>

          {additionalDetails.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No additional details identified. Click &ldquo;Add Detail&rdquo; to add custom rows.
            </p>
          ) : (
            <div className={styles.dynamicRowList}>
              {additionalDetails.map((entry) => {
                const isDateTime = entry.fieldKind === "date_time";
                const isDateOnly = entry.fieldKind === "date";
                const isTimeOnly = entry.fieldKind === "time";

                return (
                  <div key={entry.id} className={styles.dynamicRow}>
                    <input
                      type="text"
                      className={styles.input}
                      aria-label={`Label for ${entry.label || "additional detail"}`}
                      placeholder="Label (e.g. Height, Rashi, Contact No)"
                      value={entry.label}
                      onChange={(e) =>
                        handleUpdateAdditionalDetail(entry.id, (cur) => ({
                          ...cur,
                          label: e.target.value,
                        }))
                      }
                    />

                    <div>
                      {isDateTime ? (
                        <div className={styles.dateTimeGroup}>
                          {entry.isAmbiguous ? (
                            <div className={styles.dateTimeControl}>
                              <span className={styles.dateTimeSubLabel}>Date (Confirm YYYY-MM-DD)</span>
                              <input
                                type="text"
                                className={styles.input}
                                aria-label={`${entry.label} Date`}
                                placeholder="YYYY-MM-DD"
                                value={entry.value.split(",")[0]?.trim() || ""}
                                onChange={(e) =>
                                  handleAmbiguousDateConfirmInput(entry, e.target.value)
                                }
                              />
                            </div>
                          ) : (
                            <div className={styles.dateTimeControl}>
                              <span className={styles.dateTimeSubLabel}>Date</span>
                              <input
                                type="date"
                                className={styles.input}
                                aria-label={`${entry.label} Date`}
                                value={entry.dateValue || ""}
                                onChange={(e) => handleDateChangeForEntry(entry, e.target.value)}
                              />
                            </div>
                          )}

                          <div className={styles.dateTimeControl}>
                            <span className={styles.dateTimeSubLabel}>Time</span>
                            <input
                              type="time"
                              className={styles.input}
                              aria-label={`${entry.label} Time`}
                              value={entry.timeValue || ""}
                              onChange={(e) => handleTimeChangeForEntry(entry, e.target.value)}
                            />
                          </div>

                          {entry.value && (
                            <div className={styles.dateTimeDisplay}>{entry.value}</div>
                          )}

                          {entry.isAmbiguous && (
                            <div className={styles.ambiguousDateWarning} style={{ width: "100%" }}>
                              <AlertTriangle size={15} />
                              <span>
                                Ambiguous date format ({entry.originalValue || entry.value}). Please confirm exact date (YYYY-MM-DD).
                              </span>
                            </div>
                          )}
                        </div>
                      ) : isDateOnly ? (
                        <div className={styles.dateTimeGroup}>
                          {entry.isAmbiguous ? (
                            <>
                              <input
                                type="text"
                                className={styles.input}
                                aria-label={entry.label || "Date value"}
                                placeholder="YYYY-MM-DD"
                                value={entry.value}
                                onChange={(e) =>
                                  handleAmbiguousDateConfirmInput(entry, e.target.value)
                                }
                              />
                              <div className={styles.ambiguousDateWarning} style={{ width: "100%" }}>
                                <AlertTriangle size={15} />
                                <span>
                                  Ambiguous date format ({entry.originalValue || entry.value}). Please confirm exact date (YYYY-MM-DD).
                                </span>
                              </div>
                            </>
                          ) : (
                            <input
                              type="date"
                              className={styles.input}
                              aria-label={entry.label || "Date value"}
                              value={entry.dateValue || ""}
                              onChange={(e) => handleDateChangeForEntry(entry, e.target.value)}
                            />
                          )}
                        </div>
                      ) : isTimeOnly ? (
                        <input
                          type="time"
                          className={styles.input}
                          aria-label={entry.label || "Time value"}
                          value={entry.timeValue || ""}
                          onChange={(e) => handleTimeChangeForEntry(entry, e.target.value)}
                        />
                      ) : (
                        <input
                          type="text"
                          className={styles.input}
                          aria-label={entry.label || "Additional detail value"}
                          placeholder="Value"
                          value={entry.value}
                          onChange={(e) =>
                            handleUpdateAdditionalDetail(entry.id, (cur) => ({
                              ...cur,
                              value: e.target.value,
                            }))
                          }
                        />
                      )}
                    </div>

                    <button
                      type="button"
                      className={styles.removeButton}
                      title="Remove detail"
                      onClick={() => handleRemoveAdditionalDetail(entry.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Unclassified lines review inline inside Additional Details (when any remain) */}
          {unclassifiedFields.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "0.75rem" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "#7b4300" }}>
                Unrecognized Lines (Review or Add to Additional Details)
              </span>
              {unclassifiedFields.map((item) => (
                <div key={item.id} className={styles.repeatableCard}>
                  <div className={styles.repeatableCardHeader}>
                    <span className={styles.repeatableIndex}>
                      {item.section ? `Section: ${item.section}` : "Unclassified Line"}
                    </span>
                    <div style={{ display: "flex", gap: "0.5rem" }}>
                      <button
                        type="button"
                        className={styles.addItemButton}
                        style={{ padding: "0.25rem 0.6rem" }}
                        onClick={() => handlePromoteUnclassified(item)}
                      >
                        <ArrowRightCircle size={14} /> Add to Additional Details
                      </button>
                      <button
                        type="button"
                        className={styles.removeButton}
                        title="Dismiss unclassified line"
                        onClick={() => handleDismissUnclassified(item.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: "0.9rem" }}>{item.text}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className={styles.footerActions}>
          {onCancel && (
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={isSubmitting}
              onClick={onCancel}
            >
              Cancel
            </button>
          )}

          <button
            type="button"
            className={styles.secondaryButton}
            disabled={isSubmitting}
            onClick={() => setIsPreviewMode(true)}
          >
            <Eye size={16} /> Preview
          </button>

          <button
            type="submit"
            className={styles.primaryButton}
            disabled={isSubmitting || isNameMissing || needsNameConfirmation}
          >
            <Send size={16} />
            {isSubmitting ? "Submitting..." : "Submit Biodata"}
          </button>
        </div>
      </form>
    </div>
  );
}
