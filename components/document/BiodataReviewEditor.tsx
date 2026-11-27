"use client";

import { useState } from "react";
import {
  EducationEntry,
  EmploymentEntry,
  FamilyDetailEntry,
  StructuredBiodata,
  UnclassifiedBiodataItem,
} from "@/types/biodata";
import { validateName } from "@/lib/document-processing/validation/nameValidator";
import { validateBiodata } from "@/lib/document-processing/validation/biodataValidator";
import { generatePrefixedId } from "@/lib/utils/uuid";
import styles from "./DocumentProcessing.module.css";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightCircle,
  Code,
  Copy,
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

const PRESET_GENDERS = ["Male", "Female", "Non-Binary", "Other"];
const PRESET_MARITAL_STATUSES = [
  "Never Married",
  "Unmarried",
  "Single",
  "Divorced",
  "Widowed",
  "Awaiting Divorce",
];

export function BiodataReviewEditor({
  initialBiodata,
  documentFileName,
  isSubmitting = false,
  onSubmit,
  onCancel,
}: BiodataReviewEditorProps) {
  // Single authoritative JSON state
  const [biodata, setBiodata] = useState<StructuredBiodata>(initialBiodata);
  const [showJsonInspector, setShowJsonInspector] = useState(false);
  const [nameError, setNameError] = useState("");
  const [copiedJson, setCopiedJson] = useState(false);

  // Update field provenance to user_modified
  const markProvenanceModified = (field: string, status: "user_modified" | "user_entered" = "user_modified") => {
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
            status === "user_entered" ? "User entered during review" : "User modified during review",
        },
      },
    }));
  };

  // Name updates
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
          status: prev.provenance["fullName"]?.status === "missing" ? "user_entered" : "user_modified",
          isAmbiguous: false,
          confidence: "high",
          confidenceBasis: "User confirmed or modified candidate name",
        },
      },
    }));
  };

  // Personal Info Field updates
  const handlePersonalInfoChange = <K extends keyof StructuredBiodata["personalInfo"]>(
    field: K,
    value: StructuredBiodata["personalInfo"][K]
  ) => {
    setBiodata((prev) => ({
      ...prev,
      personalInfo: {
        ...prev.personalInfo,
        [field]: value,
        ...(field === "dateOfBirth" ? { dobIsAmbiguous: false } : {}),
      },
    }));
    markProvenanceModified(field as string);
  };

  // Multi-phone management synchronized with both personalInfo.phones and personalInfo.phone
  const phoneEntries: string[] =
    biodata.personalInfo.phones && biodata.personalInfo.phones.length > 0
      ? biodata.personalInfo.phones
      : biodata.personalInfo.phone
        ? [biodata.personalInfo.phone]
        : [""];

  const updatePhonesState = (nextPhones: string[]) => {
    const cleaned = nextPhones.map((p) => p.trim()).filter(Boolean);
    setBiodata((prev) => ({
      ...prev,
      personalInfo: {
        ...prev.personalInfo,
        phones: nextPhones,
        phone: cleaned.length > 0 ? cleaned.join(", ") : undefined,
      },
    }));
    markProvenanceModified("phone");
  };

  const handlePhoneChange = (index: number, value: string) => {
    const next = [...phoneEntries];
    next[index] = value;
    updatePhonesState(next);
  };

  const handleAddPhone = () => {
    updatePhonesState([...phoneEntries, ""]);
  };

  const handleRemovePhone = (index: number) => {
    const next = phoneEntries.filter((_, idx) => idx !== index);
    updatePhonesState(next);
  };

  // Education list management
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

  // Employment list management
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

  // Structured Family Details management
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
      familyDetails: (prev.familyDetails || []).map((f) => (f.id === id ? { ...f, ...updates } : f)),
    }));
    markProvenanceModified(`family.${id}`);
  };

  const handleRemoveFamilyDetail = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      familyDetails: (prev.familyDetails || []).filter((f) => f.id !== id),
    }));
  };

  // Custom Fields management
  const handleAddCustomField = () => {
    setBiodata((prev) => ({
      ...prev,
      personalInfo: {
        ...prev.personalInfo,
        customFields: [...(prev.personalInfo.customFields || []), { label: "", value: "" }],
      },
    }));
  };

  const handleUpdateCustomField = (index: number, label: string, value: string) => {
    setBiodata((prev) => {
      const updated = [...(prev.personalInfo.customFields || [])];
      updated[index] = { label, value };
      return {
        ...prev,
        personalInfo: {
          ...prev.personalInfo,
          customFields: updated,
        },
      };
    });
  };

  const handleRemoveCustomField = (index: number) => {
    setBiodata((prev) => ({
      ...prev,
      personalInfo: {
        ...prev.personalInfo,
        customFields: (prev.personalInfo.customFields || []).filter((_, idx) => idx !== index),
      },
    }));
  };

  // Unclassified items resolution
  const unclassifiedFields = biodata.unclassifiedFields || [];

  const handlePromoteUnclassifiedToCustom = (item: UnclassifiedBiodataItem) => {
    setBiodata((prev) => ({
      ...prev,
      personalInfo: {
        ...prev.personalInfo,
        customFields: [
          ...(prev.personalInfo.customFields || []),
          { label: item.section ? `${item.section} Note` : "Additional Detail", value: item.text },
        ],
      },
      unclassifiedFields: (prev.unclassifiedFields || []).filter((u) => u.id !== item.id),
    }));
  };

  const handleDismissUnclassified = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      unclassifiedFields: (prev.unclassifiedFields || []).filter((u) => u.id !== id),
    }));
  };

  // Clean empty transient array slots before submission while keeping authoritative JSON synced
  const buildSubmissionPayload = (current: StructuredBiodata): StructuredBiodata => {
    const cleanedPhones = (current.personalInfo.phones || [])
      .map((p) => p.trim())
      .filter(Boolean);

    return {
      ...current,
      personalInfo: {
        ...current.personalInfo,
        phones: cleanedPhones.length > 0 ? cleanedPhones : undefined,
        phone: cleanedPhones.length > 0 ? cleanedPhones.join(", ") : current.personalInfo.phone?.trim() || undefined,
        customFields: (current.personalInfo.customFields || []).filter(
          (cf) => cf.label.trim() || cf.value.trim()
        ),
      },
      familyDetails: (current.familyDetails || []).filter(
        (f) => f.label.trim() || f.value.trim()
      ),
    };
  };

  // Submit Handler
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const nameVal = validateName(biodata.fullName);
    if (!nameVal.isValid) {
      setNameError(nameVal.error || "Please enter a valid full name to continue.");
      return;
    }

    if (
      (biodata.candidateNames || []).length > 1 &&
      biodata.provenance["fullName"]?.status === "uncertain"
    ) {
      setNameError(
        "Multiple candidate names were detected. Please click or confirm the correct candidate name above before submitting."
      );
      return;
    }

    const payload = buildSubmissionPayload(biodata);
    const validation = validateBiodata(payload);
    if (!validation.isValid) {
      setNameError(validation.errors[0]?.message || "Please resolve validation errors before submitting.");
      return;
    }

    onSubmit(payload);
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

  const genderValue = biodata.personalInfo.gender || "";
  const maritalValue = biodata.personalInfo.maritalStatus || "";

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

  return (
    <div className={styles.editorCard}>
      {/* Editor Header */}
      <div className={styles.editorHeader}>
        <div>
          <h2 className={styles.editorTitle}>Review & Edit Extracted Biodata</h2>
          <p className={styles.editorSubtitle}>
            Source: <strong>{documentFileName}</strong> • Review and correct fields before saving.
          </p>
        </div>

        <div className={styles.toolbarActions}>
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
            <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>Authoritative Biodata JSON State</span>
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
          <span>We couldn&apos;t identify your name from the uploaded document. Please enter your full name to continue.</span>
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
                  biodata.fullName.toLowerCase() === cand.toLowerCase() ? styles.candidatePillActive : ""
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
        {/* Section 1: Personal Information */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>1. Personal Information</span>
          </div>

          <div className={styles.formGrid}>
            {/* Candidate Full Name (Mandatory) */}
            <div className={styles.formGroup} style={{ gridColumn: "1 / -1" }}>
              <label className={styles.fieldLabel}>
                <span>
                  Candidate Full Name <span style={{ color: "var(--destructive)" }}>*</span>
                </span>
                {renderProvenanceBadge("fullName")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="Enter candidate's full legal name"
                value={biodata.fullName}
                onChange={(e) => handleNameChange(e.target.value)}
              />
              {nameError && (
                <div style={{ color: "var(--destructive)", fontSize: "0.8rem", marginTop: "0.2rem" }}>
                  {nameError}
                </div>
              )}
            </div>

            {/* Date of Birth */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Date of Birth</span>
                {renderProvenanceBadge("dateOfBirth")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="YYYY-MM-DD or DD-MM-YYYY"
                value={biodata.personalInfo.dateOfBirth || ""}
                onChange={(e) => handlePersonalInfoChange("dateOfBirth", e.target.value)}
              />
              {biodata.personalInfo.dobIsAmbiguous && (
                <div className={styles.ambiguousDateWarning}>
                  <AlertTriangle size={15} />
                  <span>Format ambiguous. Please confirm your exact Date of Birth (YYYY-MM-DD).</span>
                </div>
              )}
            </div>

            {/* Birth Time */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Birth Time</span>
                {renderProvenanceBadge("birthTime")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. 10:43 PM"
                value={biodata.personalInfo.birthTime || ""}
                onChange={(e) => handlePersonalInfoChange("birthTime", e.target.value)}
              />
            </div>

            {/* Birthplace */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Birthplace</span>
                {renderProvenanceBadge("birthPlace")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Kuala Lumpur, Malaysia"
                value={biodata.personalInfo.birthPlace || ""}
                onChange={(e) => handlePersonalInfoChange("birthPlace", e.target.value)}
              />
            </div>

            {/* Age */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Age</span>
                {renderProvenanceBadge("age")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. 28"
                value={biodata.personalInfo.age || ""}
                onChange={(e) => handlePersonalInfoChange("age", e.target.value)}
              />
            </div>

            {/* Gender */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Gender</span>
                {renderProvenanceBadge("gender")}
              </label>
              <select
                className={styles.input}
                value={genderValue}
                onChange={(e) => handlePersonalInfoChange("gender", e.target.value)}
              >
                <option value="">Select Gender...</option>
                {PRESET_GENDERS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
                {genderValue && !PRESET_GENDERS.includes(genderValue) && (
                  <option value={genderValue}>{genderValue}</option>
                )}
              </select>
            </div>

            {/* Height */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Height</span>
                {renderProvenanceBadge("height")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. 5ft 7inch"
                value={biodata.personalInfo.height || ""}
                onChange={(e) => handlePersonalInfoChange("height", e.target.value)}
              />
            </div>

            {/* Complexion */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Complexion</span>
                {renderProvenanceBadge("complexion")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Fair, Wheatish"
                value={biodata.personalInfo.complexion || ""}
                onChange={(e) => handlePersonalInfoChange("complexion", e.target.value)}
              />
            </div>

            {/* Marital Status */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Marital Status</span>
                {renderProvenanceBadge("maritalStatus")}
              </label>
              <select
                className={styles.input}
                value={maritalValue}
                onChange={(e) => handlePersonalInfoChange("maritalStatus", e.target.value)}
              >
                <option value="">Select Marital Status...</option>
                {PRESET_MARITAL_STATUSES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
                {maritalValue && !PRESET_MARITAL_STATUSES.includes(maritalValue) && (
                  <option value={maritalValue}>{maritalValue}</option>
                )}
              </select>
            </div>

            {/* Nationality */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Nationality</span>
                {renderProvenanceBadge("nationality")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Indian"
                value={biodata.personalInfo.nationality || ""}
                onChange={(e) => handlePersonalInfoChange("nationality", e.target.value)}
              />
            </div>

            {/* Religion */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Religion</span>
                {renderProvenanceBadge("religion")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Hindu, Muslim, Christian"
                value={biodata.personalInfo.religion || ""}
                onChange={(e) => handlePersonalInfoChange("religion", e.target.value)}
              />
            </div>

            {/* Community / Caste */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Community / Caste</span>
                {renderProvenanceBadge("community")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Kapu, Brahmin, Patel"
                value={biodata.personalInfo.community || ""}
                onChange={(e) => handlePersonalInfoChange("community", e.target.value)}
              />
            </div>

            {/* Salary / Annual Income */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Salary / Annual Income</span>
                {renderProvenanceBadge("salary")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. 27 Lakh/Annum"
                value={biodata.personalInfo.salary || ""}
                onChange={(e) => handlePersonalInfoChange("salary", e.target.value)}
              />
            </div>

            {/* Phone / Contact Numbers */}
            <div className={styles.formGroup} style={{ gridColumn: "1 / -1" }}>
              <label className={styles.fieldLabel}>
                <span>Phone / Contact Numbers</span>
                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                  {renderProvenanceBadge("phone")}
                  <button
                    type="button"
                    className={styles.addItemButton}
                    style={{ padding: "0.2rem 0.5rem", fontSize: "0.75rem" }}
                    onClick={handleAddPhone}
                  >
                    <Plus size={12} /> Add Phone
                  </button>
                </div>
              </label>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {phoneEntries.map((phoneVal, idx) => (
                  <div key={idx} style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
                    <input
                      type="text"
                      className={styles.input}
                      placeholder="e.g. +10911922933"
                      value={phoneVal}
                      onChange={(e) => handlePhoneChange(idx, e.target.value)}
                    />
                    {phoneEntries.length > 1 && (
                      <button
                        type="button"
                        className={styles.removeButton}
                        title="Remove phone number"
                        onClick={() => handleRemovePhone(idx)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Email */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Email Address</span>
                {renderProvenanceBadge("email")}
              </label>
              <input
                type="email"
                className={styles.input}
                placeholder="candidate@example.com"
                value={biodata.personalInfo.email || ""}
                onChange={(e) => handlePersonalInfoChange("email", e.target.value)}
              />
            </div>

            {/* Current Location */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Current Location</span>
                {renderProvenanceBadge("location")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="City, State, Country"
                value={biodata.personalInfo.location || ""}
                onChange={(e) => handlePersonalInfoChange("location", e.target.value)}
              />
            </div>

            {/* Native Place */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Native Place / Hometown</span>
                {renderProvenanceBadge("nativePlace")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Surat, Gujarat"
                value={biodata.personalInfo.nativePlace || ""}
                onChange={(e) => handlePersonalInfoChange("nativePlace", e.target.value)}
              />
            </div>

            {/* Languages */}
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel}>
                <span>Languages Known</span>
                {renderProvenanceBadge("languages")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. English, Hindi, Gujarati"
                value={(biodata.personalInfo.languages || []).join(", ")}
                onChange={(e) =>
                  handlePersonalInfoChange(
                    "languages",
                    e.target.value.split(",").map((s) => s.trim()).filter(Boolean)
                  )
                }
              />
            </div>

            {/* Address */}
            <div className={styles.formGroup} style={{ gridColumn: "1 / -1" }}>
              <label className={styles.fieldLabel}>
                <span>Address</span>
                {renderProvenanceBadge("address")}
              </label>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Pentagon, Washington DC, USA"
                value={biodata.personalInfo.address || ""}
                onChange={(e) => handlePersonalInfoChange("address", e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Section 2: Education History */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>2. Education Qualifications</span>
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
                        onChange={(e) => handleUpdateEducation(edu.id, { qualification: e.target.value })}
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Specialization / Major</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Computer Science"
                        value={edu.specialization || ""}
                        onChange={(e) => handleUpdateEducation(edu.id, { specialization: e.target.value })}
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>University / Institution</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Delhi University"
                        value={edu.institution || ""}
                        onChange={(e) => handleUpdateEducation(edu.id, { institution: e.target.value })}
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Graduation Year</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. 2020"
                        value={edu.graduationYear || ""}
                        onChange={(e) => handleUpdateEducation(edu.id, { graduationYear: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 3: Employment History */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>3. Employment & Work Experience</span>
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
                      <span className={styles.repeatableIndex}>Employment Role #{idx + 1}</span>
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
                        onChange={(e) => handleUpdateEmployment(emp.id, { designation: e.target.value })}
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Company / Employer</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. MayTech India Private Limited"
                        value={emp.employer || ""}
                        onChange={(e) => handleUpdateEmployment(emp.id, { employer: e.target.value })}
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Work Location</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. Hyderabad"
                        value={emp.location || ""}
                        onChange={(e) => handleUpdateEmployment(emp.id, { location: e.target.value })}
                      />
                    </div>

                    <div className={styles.formGroup}>
                      <label className={styles.fieldLabel}>Experience Duration</label>
                      <input
                        type="text"
                        className={styles.input}
                        placeholder="e.g. 3 years, 2021 - Present"
                        value={emp.duration || ""}
                        onChange={(e) => handleUpdateEmployment(emp.id, { duration: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 4: Family, Horoscope & Additional Details */}
        <div className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>4. Family, Horoscope & Additional Details</span>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button
                type="button"
                className={styles.addItemButton}
                onClick={handleAddFamilyDetail}
              >
                <Plus size={14} /> Add Family Detail
              </button>
              <button
                type="button"
                className={styles.addItemButton}
                onClick={handleAddCustomField}
              >
                <Plus size={14} /> Add Custom Field
              </button>
            </div>
          </div>

          {/* Structured Family Details */}
          {familyDetails.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>Family Details</span>
              {familyDetails.map((fam) => (
                <div key={fam.id} style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
                  <input
                    type="text"
                    className={styles.input}
                    style={{ flex: "1 1 32%" }}
                    placeholder="Relation / Label (e.g. Father's Name)"
                    value={fam.label}
                    onChange={(e) => handleUpdateFamilyDetail(fam.id, { label: e.target.value })}
                  />
                  <input
                    type="text"
                    className={styles.input}
                    style={{ flex: "2 1 56%" }}
                    placeholder="Value"
                    value={fam.value}
                    onChange={(e) => handleUpdateFamilyDetail(fam.id, { value: e.target.value })}
                  />
                  {renderProvenanceBadge(`family.${fam.id}`)}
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

          <div className={styles.formGrid}>
            <div className={styles.formGroup} style={{ gridColumn: "1 / -1" }}>
              <label className={styles.fieldLabel}>
                <span>Family Background (Summary)</span>
                {renderProvenanceBadge("familyBackground")}
              </label>
              <textarea
                className={styles.textarea}
                placeholder="Optional narrative summary of family background..."
                value={biodata.personalInfo.familyBackground || ""}
                onChange={(e) => handlePersonalInfoChange("familyBackground", e.target.value)}
              />
            </div>

            <div className={styles.formGroup} style={{ gridColumn: "1 / -1" }}>
              <label className={styles.fieldLabel}>
                <span>Personal Description / About Candidate</span>
                {renderProvenanceBadge("personalDescription")}
              </label>
              <textarea
                className={styles.textarea}
                placeholder="Personal summary, bio, lifestyle..."
                value={biodata.personalInfo.personalDescription || ""}
                onChange={(e) => handlePersonalInfoChange("personalDescription", e.target.value)}
              />
            </div>
          </div>

          {/* Custom & Horoscope Fields */}
          {(biodata.personalInfo.customFields || []).length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "0.5rem" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>Horoscope & Custom Details</span>
              {biodata.personalInfo.customFields?.map((cf, idx) => (
                <div key={idx} style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
                  <input
                    type="text"
                    className={styles.input}
                    style={{ flex: "1 1 32%" }}
                    placeholder="Field Label (e.g. Rashi, Star, Gothram)"
                    value={cf.label}
                    onChange={(e) => handleUpdateCustomField(idx, e.target.value, cf.value)}
                  />
                  <input
                    type="text"
                    className={styles.input}
                    style={{ flex: "2 1 56%" }}
                    placeholder="Value"
                    value={cf.value}
                    onChange={(e) => handleUpdateCustomField(idx, cf.label, e.target.value)}
                  />
                  {renderProvenanceBadge(cf.label)}
                  <button
                    type="button"
                    className={styles.removeButton}
                    title="Remove custom field"
                    onClick={() => handleRemoveCustomField(idx)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Section 5: Unclassified Information (shown only if any unrecognized lines remain) */}
        {unclassifiedFields.length > 0 && (
          <div className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>5. Unclassified Information (Review Required)</span>
            </div>
            <div className={styles.repeatableList}>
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
                        onClick={() => handlePromoteUnclassifiedToCustom(item)}
                      >
                        <ArrowRightCircle size={14} /> Move to Custom Details
                      </button>
                      <button
                        type="button"
                        className={styles.removeButton}
                        title="Dismiss unclassified item"
                        onClick={() => handleDismissUnclassified(item.id)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <div style={{ fontSize: "0.9rem" }}>{item.text}</div>
                  <div style={{ fontSize: "0.78rem", color: "var(--muted-foreground)" }}>{item.reason}</div>
                </div>
              ))}
            </div>
          </div>
        )}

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
            type="submit"
            className={styles.primaryButton}
            disabled={isSubmitting || isNameMissing || needsNameConfirmation}
          >
            <Send size={16} />
            {isSubmitting ? "Submitting..." : "Submit Completed Biodata"}
          </button>
        </div>
      </form>
    </div>
  );
}
