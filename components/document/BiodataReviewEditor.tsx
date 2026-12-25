"use client";

import { useCallback, useRef, useState } from "react";
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  BiodataDetailEntry,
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
  removeEntryAndReindex,
  reorderEntries,
  updateAdditionalDateEntry,
  updateAdditionalTimeEntry,
} from "@/lib/document-processing/mapping/biodataEditorState";
import {
  normalizeBiodataSections,
  reindexSortOrder,
} from "@/lib/document-processing/mapping/biodataOrdering";
import {
  getProfileTerminology,
  isGenderEntry,
  isProfileTypeEntry,
  normalizeProfileTypeValue,
} from "@/lib/seeker/terminology";
import { formatBirthDateTimeDisplay } from "@/lib/seeker/match-filters";
import { getBirthDateBounds } from "@/lib/seeker/profile";
import type { SeekerProfileType } from "@/types/seeker";
import { generatePrefixedId } from "@/lib/utils/uuid";
import { BiodataPreview } from "./BiodataPreview";
import { SortableRowWithMenu } from "./SortableRowWithMenu";
import { ContactActionLinks } from "./ContactActionLinks";
import styles from "./DocumentProcessing.module.css";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightCircle,
  Code,
  Copy,
  Eye,
  GripVertical,
  Plus,
  Send,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-react";

interface BiodataReviewEditorProps {
  initialBiodata: StructuredBiodata;
  documentFileName: string;
  editorTitle?: string;
  editorSubtitle?: string;
  submitLabel?: string;
  isSubmitting?: boolean;
  /** Authoritative Profile Type (BRIDE | GROOM) for dynamic terminology & dropdown */
  profileType?: SeekerProfileType | null;
  /** Enables the Bride/Groom Profile Type dropdown and hides free-text Profile Type & Gender rows */
  showProfileTypeDropdown?: boolean;
  /** Optional explicit override to hide legacy Gender rows in the editor UI */
  hideGenderField?: boolean;
  onProfileTypeChange?: (nextType: SeekerProfileType) => void;
  /** Replaces top section heading button with "Upload Photos / Bio-Data" */
  onUploadClick?: () => void;
  uploadDisabled?: boolean;
  uploadDisabledReason?: string;
  /** Optional slot rendered directly inside the Bride/Groom/Candidate Details section */
  headerUploadSlot?: React.ReactNode;
  /** Hides the top editor header row and moves Preview + Inspect JSON to the compact footer */
  hideEditorHeader?: boolean;
  /** Collapses Employment, Education, Family, and Contact Details behind a 5-button action bar */
  collapsibleSections?: boolean;
  /**
   * Simplified Seeker Profile Editor mode:
   * - Removes the "Bride Details" / "Groom Details" heading.
   * - Begins with exactly 3 fixed, non-movable, non-deletable fields:
   *   1) Bride/Groom Name
   *   2) Profile Type dropdown (no heading/descriptive label inside component)
   *   3) Combined Date & Time of Birth (structured values + `YYYY-mmm-DD HH:MM AM/PM` display)
   * - Renders `uploadSlot` directly beneath the 3 fixed fields.
   */
  simplifiedSeekerEditor?: boolean;
  initialDateOfBirth?: string;
  initialTimeOfBirth?: string;
  /** When true (bulk import with unknown profile type), dropdown starts blank and requires explicit choice */
  allowUnselectedProfileType?: boolean;
  /** When true (imported profile missing DOB), date input starts empty instead of defaulting to 1991-01-01 */
  allowEmptyInitialBirth?: boolean;
  onSubmit: (
    reviewedBiodata: StructuredBiodata,
    meta?: {
      profileType: SeekerProfileType | null;
      dateOfBirth?: string;
      timeOfBirth?: string;
    }
  ) => void;
  onCancel?: () => void;
}

function isBirthEntryLabel(label: string): boolean {
  const norm = label.trim().toLowerCase();
  return (
    norm === "date of birth" ||
    norm === "birth time" ||
    norm === "date & time of birth" ||
    norm === "date and time of birth"
  );
}

function initializeEditorState(initial: StructuredBiodata): StructuredBiodata {
  const sections = normalizeBiodataSections(initial);
  return {
    ...initial,
    candidateDetails: sections.candidateDetails,
    employment: sections.employment,
    education: sections.education,
    familyDetails: sections.familyDetails,
    contactDetails: sections.contactDetails,
  };
}

export function BiodataReviewEditor({
  initialBiodata,
  documentFileName,
  editorTitle = "Review & Edit Extracted Biodata",
  editorSubtitle,
  submitLabel = "Submit Biodata",
  isSubmitting = false,
  profileType: controlledProfileType,
  showProfileTypeDropdown = false,
  hideGenderField,
  onProfileTypeChange,
  onUploadClick,
  uploadDisabled = false,
  uploadDisabledReason,
  headerUploadSlot,
  hideEditorHeader = false,
  collapsibleSections = false,
  simplifiedSeekerEditor = false,
  initialDateOfBirth,
  initialTimeOfBirth,
  allowUnselectedProfileType = false,
  allowEmptyInitialBirth = false,
  onSubmit,
  onCancel,
}: BiodataReviewEditorProps) {
  // Single authoritative JSON state shared across Edit mode, Drag-and-Drop, Preview, JSON Inspector, and Submission
  const [biodata, setBiodata] = useState<StructuredBiodata>(() =>
    initializeEditorState(initialBiodata)
  );
  const [fixedDob, setFixedDob] = useState<string>(() => {
    if (initialDateOfBirth) return initialDateOfBirth;
    if (allowEmptyInitialBirth) return "";
    const found = (initialBiodata.candidateDetails || []).find(
      (item) => item.dateValue && isBirthEntryLabel(item.label)
    );
    return found?.dateValue || "1991-01-01";
  });
  const [fixedTob, setFixedTob] = useState<string>(() => {
    if (initialTimeOfBirth) return initialTimeOfBirth;
    if (allowEmptyInitialBirth) return "";
    const found = (initialBiodata.candidateDetails || []).find(
      (item) => item.timeValue && isBirthEntryLabel(item.label)
    );
    return found?.timeValue || "07:47";
  });
  const [birthError, setBirthError] = useState("");
  const [profileTypeError, setProfileTypeError] = useState("");
  const birthBounds = getBirthDateBounds();
  const [localProfileType, setLocalProfileType] = useState<SeekerProfileType | null>(() => {
    if (controlledProfileType !== undefined) return controlledProfileType;
    const found = (initialBiodata.candidateDetails || []).find(isProfileTypeEntry);
    return found ? normalizeProfileTypeValue(found.value) : null;
  });
  const activeProfileType: SeekerProfileType | null =
    controlledProfileType !== undefined ? controlledProfileType : localProfileType;
  const terminology = getProfileTerminology(activeProfileType);
  const shouldHideProfileTypeRow = showProfileTypeDropdown;
  const shouldHideGenderRow = hideGenderField ?? showProfileTypeDropdown;

  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [showJsonInspector, setShowJsonInspector] = useState(false);
  const [expandedSections, setExpandedSections] = useState<{
    employment: boolean;
    education: boolean;
    family: boolean;
    contact: boolean;
  }>({
    employment: !collapsibleSections || (initialBiodata.employment?.length ?? 0) > 0,
    education: !collapsibleSections || (initialBiodata.education?.length ?? 0) > 0,
    family: !collapsibleSections || (initialBiodata.familyDetails?.length ?? 0) > 0,
    contact: !collapsibleSections || (initialBiodata.contactDetails?.length ?? 0) > 0,
  });
  const [nameError, setNameError] = useState("");
  const [copiedJson, setCopiedJson] = useState(false);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [activeDragLabel, setActiveDragLabel] = useState<string | null>(null);
  const wasDraggingRef = useRef(false);

  const toggleSection = (section: "employment" | "education" | "family" | "contact") => {
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }));
  };

  const handleProfileTypeSelect = (nextValue: string) => {
    const normalized = normalizeProfileTypeValue(nextValue);
    if (!normalized) return;
    setProfileTypeError("");
    const identityLabel = normalized === "BRIDE" ? "Bride" : "Groom";
    const genderLabel = normalized === "BRIDE" ? "Female" : "Male";
    setLocalProfileType(normalized);
    onProfileTypeChange?.(normalized);
    setBiodata((prev) => {
      const existingDetails = prev.candidateDetails || [];
      let sawProfileType = false;
      const nextDetails = existingDetails.map((item) => {
        if (isProfileTypeEntry(item)) {
          sawProfileType = true;
          return { ...item, value: identityLabel };
        }
        if (isGenderEntry(item)) {
          return { ...item, value: genderLabel };
        }
        return item;
      });
      if (!sawProfileType) {
        nextDetails.unshift({
          id: generatePrefixedId("profile-type"),
          label: "Profile Type",
          value: identityLabel,
          sourceOrder: 1,
          sortOrder: 1,
          fieldKind: "text",
        });
      }
      return {
        ...prev,
        candidateNameLabel: `${identityLabel} Name`,
        candidateDetails: reindexSortOrder(nextDetails),
      };
    });
  };

  // Separate MouseSensor (distance: 6px) and TouchSensor (long-press delay: 250ms)
  // so clicking the handle reliably opens the context menu while long-press/drag reorders.
  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 6 },
    })
  );

  const handleToggleMenu = useCallback((id: string) => {
    setOpenMenuId((prev) => (prev === id ? null : id));
  }, []);

  const handleCloseMenu = useCallback(() => {
    setOpenMenuId(null);
  }, []);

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

  // Candidate Name updates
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

  const candidateDetails = biodata.candidateDetails || [];
  const visibleCandidateDetails = candidateDetails.filter((entry) => {
    if (shouldHideProfileTypeRow && isProfileTypeEntry(entry)) return false;
    if (shouldHideGenderRow && isGenderEntry(entry)) return false;
    if (simplifiedSeekerEditor && isBirthEntryLabel(entry.label)) return false;
    return true;
  });

  const formattedFixedBirth = formatBirthDateTimeDisplay(fixedDob, fixedTob);

  const syncFixedBirthIntoBiodata = (nextDob: string, nextTob: string) => {
    const formatted = formatBirthDateTimeDisplay(nextDob, nextTob);
    setBiodata((prev) => {
      const others = (prev.candidateDetails || []).filter(
        (item) => !isBirthEntryLabel(item.label)
      );
      const nextEntry: BiodataDetailEntry = {
        id: "fixed-birth-datetime",
        label: "Date & Time of Birth",
        value: formatted,
        sourceOrder: 2,
        sortOrder: 2,
        fieldKind: "date_time",
        dateValue: nextDob,
        timeValue: nextTob,
      };
      return {
        ...prev,
        candidateDetails: reindexSortOrder([nextEntry, ...others]),
      };
    });
  };
  const employment = biodata.employment || [];
  const education = biodata.education || [];
  const familyDetails = biodata.familyDetails || [];
  const contactDetails = biodata.contactDetails || [];

  // Candidate Details dynamic rows
  const handleAddCandidateDetail = (scrollIntoView = false) => {
    const newId = generatePrefixedId("cand");
    setBiodata((prev) => {
      const next = [
        ...(prev.candidateDetails || []),
        {
          id: newId,
          label: "",
          value: "",
          fieldKind: "text" as const,
        },
      ];
      return { ...prev, candidateDetails: reindexSortOrder(next) };
    });
    if (scrollIntoView && typeof document !== "undefined") {
      requestAnimationFrame(() => {
        const el = document.querySelector<HTMLInputElement>(
          `[data-detail-id="${newId}"]`
        );
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.focus();
        }
      });
    }
  };

  const handleUpdateCandidateDetail = (
    id: string,
    updater: (cur: BiodataDetailEntry) => BiodataDetailEntry
  ) => {
    setBiodata((prev) => ({
      ...prev,
      candidateDetails: (prev.candidateDetails || []).map((item) =>
        item.id === id ? updater(item) : item
      ),
    }));
    markProvenanceModified(`candidate.${id}`);
  };

  const handleDeleteCandidateDetail = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      candidateDetails: removeEntryAndReindex(prev.candidateDetails || [], id),
    }));
  };

  // Section 2: Employment Details
  const handleAddEmployment = () => {
    setBiodata((prev) => {
      const next: EmploymentEntry[] = [
        ...(prev.employment || []),
        {
          id: generatePrefixedId("emp"),
          designation: "",
          employer: "",
          location: "",
          duration: "",
        },
      ];
      return { ...prev, employment: reindexSortOrder(next) };
    });
  };

  const handleUpdateEmployment = (id: string, updates: Partial<EmploymentEntry>) => {
    setBiodata((prev) => ({
      ...prev,
      employment: prev.employment.map((e) => (e.id === id ? { ...e, ...updates } : e)),
    }));
    markProvenanceModified(`employment.${id}`);
  };

  const handleDeleteEmployment = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      employment: removeEntryAndReindex(prev.employment, id),
    }));
  };

  // Section 3: Education Details
  const handleAddEducation = () => {
    setBiodata((prev) => {
      const next: EducationEntry[] = [
        ...(prev.education || []),
        {
          id: generatePrefixedId("edu"),
          qualification: "",
          specialization: "",
          institution: "",
          graduationYear: "",
        },
      ];
      return { ...prev, education: reindexSortOrder(next) };
    });
  };

  const handleUpdateEducation = (id: string, updates: Partial<EducationEntry>) => {
    setBiodata((prev) => ({
      ...prev,
      education: prev.education.map((e) => (e.id === id ? { ...e, ...updates } : e)),
    }));
    markProvenanceModified(`education.${id}`);
  };

  const handleDeleteEducation = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      education: removeEntryAndReindex(prev.education, id),
    }));
  };

  // Family Details dynamic rows
  const handleAddFamilyDetail = () => {
    setBiodata((prev) => {
      const next: FamilyDetailEntry[] = [
        ...(prev.familyDetails || []),
        {
          id: generatePrefixedId("fam"),
          label: "",
          value: "",
        },
      ];
      return { ...prev, familyDetails: reindexSortOrder(next) };
    });
  };

  const handleUpdateFamilyDetail = (
    id: string,
    updates: Partial<FamilyDetailEntry>
  ) => {
    setBiodata((prev) => ({
      ...prev,
      familyDetails: (prev.familyDetails || []).map((item) =>
        item.id === id ? { ...item, ...updates } : item
      ),
    }));
    markProvenanceModified(`family.${id}`);
  };

  const handleDeleteFamilyDetail = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      familyDetails: removeEntryAndReindex(prev.familyDetails || [], id),
    }));
  };

  // Contact Details
  const handleAddContactDetail = () => {
    setBiodata((prev) => {
      const next: BiodataDetailEntry[] = [
        ...(prev.contactDetails || []),
        {
          id: generatePrefixedId("contact"),
          label: "",
          value: "",
          fieldKind: "text",
        },
      ];
      return { ...prev, contactDetails: reindexSortOrder(next) };
    });
  };

  const handleUpdateContactDetail = (
    id: string,
    updater: (cur: BiodataDetailEntry) => BiodataDetailEntry
  ) => {
    setBiodata((prev) => ({
      ...prev,
      contactDetails: (prev.contactDetails || []).map((item) =>
        item.id === id ? updater(item) : item
      ),
    }));
    markProvenanceModified(`contact.${id}`);
  };

  const handleDeleteContactDetail = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      contactDetails: removeEntryAndReindex(prev.contactDetails || [], id),
    }));
  };

  // Unclassified resolution -> Candidate Details
  const unclassifiedFields = biodata.unclassifiedFields || [];

  const handlePromoteUnclassified = (item: UnclassifiedBiodataItem) => {
    const promoted: BiodataDetailEntry = {
      id: generatePrefixedId("cand"),
      label: item.section ? `${item.section} Note` : terminology.noteDefaultLabel,
      value: item.text,
      sourceOrder: item.sourceOrder,
      fieldKind: "text",
      originalValue: item.text,
    };
    setBiodata((prev) => ({
      ...prev,
      candidateDetails: reindexSortOrder([...(prev.candidateDetails || []), promoted]),
      unclassifiedFields: (prev.unclassifiedFields || []).filter((u) => u.id !== item.id),
    }));
  };

  const handleDismissUnclassified = (id: string) => {
    setBiodata((prev) => ({
      ...prev,
      unclassifiedFields: (prev.unclassifiedFields || []).filter((u) => u.id !== id),
    }));
  };

  // Generic section drag handlers
  const handleDragStartForList = (
    event: DragStartEvent,
    resolveLabel: (id: string) => string
  ) => {
    wasDraggingRef.current = true;
    setOpenMenuId(null);
    setActiveDragLabel(resolveLabel(String(event.active.id)));
  };

  const resetDraggingFlagSoon = () => {
    setActiveDragLabel(null);
    setTimeout(() => {
      wasDraggingRef.current = false;
    }, 0);
  };

  const handleDragEndCandidate = (event: DragEndEvent) => {
    resetDraggingFlagSoon();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBiodata((prev) => {
      const list = prev.candidateDetails || [];
      const oldIdx = list.findIndex((x) => x.id === active.id);
      const newIdx = list.findIndex((x) => x.id === over.id);
      return { ...prev, candidateDetails: reorderEntries(list, oldIdx, newIdx) };
    });
  };

  const moveCandidateVisibleRow = (visibleIdx: number, direction: -1 | 1) => {
    const sourceEntry = visibleCandidateDetails[visibleIdx];
    const targetEntry = visibleCandidateDetails[visibleIdx + direction];
    if (!sourceEntry || !targetEntry) return;
    setBiodata((prev) => {
      const list = prev.candidateDetails || [];
      const oldIdx = list.findIndex((x) => x.id === sourceEntry.id);
      const newIdx = list.findIndex((x) => x.id === targetEntry.id);
      return { ...prev, candidateDetails: reorderEntries(list, oldIdx, newIdx) };
    });
  };

  const handleDragEndEmployment = (event: DragEndEvent) => {
    resetDraggingFlagSoon();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBiodata((prev) => {
      const list = prev.employment || [];
      const oldIdx = list.findIndex((x) => x.id === active.id);
      const newIdx = list.findIndex((x) => x.id === over.id);
      return { ...prev, employment: reorderEntries(list, oldIdx, newIdx) };
    });
  };

  const handleDragEndEducation = (event: DragEndEvent) => {
    resetDraggingFlagSoon();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBiodata((prev) => {
      const list = prev.education || [];
      const oldIdx = list.findIndex((x) => x.id === active.id);
      const newIdx = list.findIndex((x) => x.id === over.id);
      return { ...prev, education: reorderEntries(list, oldIdx, newIdx) };
    });
  };

  const handleDragEndFamily = (event: DragEndEvent) => {
    resetDraggingFlagSoon();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBiodata((prev) => {
      const list = prev.familyDetails || [];
      const oldIdx = list.findIndex((x) => x.id === active.id);
      const newIdx = list.findIndex((x) => x.id === over.id);
      return { ...prev, familyDetails: reorderEntries(list, oldIdx, newIdx) };
    });
  };

  const handleDragEndContact = (event: DragEndEvent) => {
    resetDraggingFlagSoon();
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setBiodata((prev) => {
      const list = prev.contactDetails || [];
      const oldIdx = list.findIndex((x) => x.id === active.id);
      const newIdx = list.findIndex((x) => x.id === over.id);
      return { ...prev, contactDetails: reorderEntries(list, oldIdx, newIdx) };
    });
  };

  const submitCurrentBiodata = () => {
    const nameVal = validateName(biodata.fullName);
    if (!nameVal.isValid) {
      setIsPreviewMode(false);
      setNameError(nameVal.error || terminology.nameRequiredError);
      return;
    }

    if (
      (biodata.candidateNames || []).length > 1 &&
      biodata.provenance["fullName"]?.status === "uncertain"
    ) {
      setIsPreviewMode(false);
      setNameError(terminology.multipleNamesError);
      return;
    }

    if (simplifiedSeekerEditor) {
      if (allowUnselectedProfileType && activeProfileType !== "BRIDE" && activeProfileType !== "GROOM") {
        setIsPreviewMode(false);
        setProfileTypeError("Please select Profile Type (Bride or Groom) before saving.");
        return;
      }
      setProfileTypeError("");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fixedDob)) {
        setIsPreviewMode(false);
        setBirthError("Please select a valid date of birth.");
        return;
      }
      if (fixedDob < birthBounds.minDate || fixedDob > birthBounds.maxDate) {
        setIsPreviewMode(false);
        setBirthError(
          `Date of birth must be between ${birthBounds.minDate} and ${birthBounds.maxDate}.`
        );
        return;
      }
      if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(fixedTob)) {
        setIsPreviewMode(false);
        setBirthError("Please select a valid time of birth.");
        return;
      }
      if (fixedDob === birthBounds.minDate && fixedTob < birthBounds.minTimeOnMinDate) {
        setIsPreviewMode(false);
        setBirthError("On August 15, 1947, time of birth cannot be earlier than 10:43 PM.");
        return;
      }
      setBirthError("");
    }

    const basePayload = prepareBiodataSubmissionPayload(biodata);
    const payload = simplifiedSeekerEditor
      ? {
          ...basePayload,
          candidateDetails: reindexSortOrder([
            ...(basePayload.candidateDetails || []).filter(isProfileTypeEntry),
            {
              id: "fixed-birth-datetime",
              label: "Date & Time of Birth",
              value: formatBirthDateTimeDisplay(fixedDob, fixedTob),
              sourceOrder: 2,
              sortOrder: 2,
              fieldKind: "date_time" as const,
              dateValue: fixedDob,
              timeValue: fixedTob,
            },
            ...(basePayload.candidateDetails || []).filter(
              (entry) => !isProfileTypeEntry(entry) && !isBirthEntryLabel(entry.label)
            ),
          ]),
        }
      : basePayload;
    const validation = validateBiodata(payload, { profileType: activeProfileType });
    if (!validation.isValid) {
      setIsPreviewMode(false);
      setNameError(
        validation.errors[0]?.message || "Please resolve validation errors before submitting."
      );
      return;
    }

    onSubmit(payload, {
      profileType: activeProfileType,
      ...(simplifiedSeekerEditor
        ? { dateOfBirth: fixedDob, timeOfBirth: fixedTob }
        : {}),
    });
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
        profileType={activeProfileType}
        isSubmitting={isSubmitting}
        submitLabel={submitLabel}
        onBackToEdit={() => setIsPreviewMode(false)}
        onSubmit={submitCurrentBiodata}
      />
    );
  }

  const renderJsonInspector = () => (
    <div className={styles.jsonInspectorBox} data-testid="json-inspector-drawer">
      <div className={styles.jsonInspectorHeader}>
        <span style={{ fontSize: "0.85rem", fontWeight: 700 }}>
          Authoritative Biodata JSON State
        </span>
        <button
          type="button"
          className={styles.secondaryButton}
          style={{ padding: "0.3rem 0.65rem", fontSize: "0.8rem", minHeight: "32px" }}
          onClick={copyJson}
        >
          <Copy size={14} /> {copiedJson ? "Copied!" : "Copy JSON"}
        </button>
      </div>
      <pre className={styles.jsonViewer}>{JSON.stringify(biodata, null, 2)}</pre>
    </div>
  );

  const showEmployment = !collapsibleSections || expandedSections.employment;
  const showEducation = !collapsibleSections || expandedSections.education;
  const showFamily = !collapsibleSections || expandedSections.family;
  const showContact = !collapsibleSections || expandedSections.contact;

  return (
    <div className={styles.editorCard}>
      {/* Editor Header */}
      {!hideEditorHeader && (
        <div className={styles.editorHeader}>
          <div className={styles.editorHeaderText}>
            <h2 className={styles.editorTitle}>{editorTitle}</h2>
            <p className={styles.editorSubtitle}>
              {editorSubtitle ? (
                editorSubtitle
              ) : (
                <>
                  Source: <strong>{documentFileName}</strong> • Long-press drag handles to reorder, or click a handle to delete.
                </>
              )}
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
      )}

      {/* JSON Inspection Drawer (header position when header is visible) */}
      {!hideEditorHeader && showJsonInspector && renderJsonInspector()}

      {/* Missing Name Mandatory Notice */}
      {isNameMissing && (
        <div className={styles.missingNameAlert}>
          <AlertCircle size={20} style={{ flexShrink: 0 }} />
          <span>{terminology.nameMissingAlert}</span>
        </div>
      )}

      {/* Multiple Names Selection Banner */}
      {hasMultipleCandidates && (
        <div className={styles.candidateNamesBanner}>
          <div className={styles.candidateNamesTitle}>
            {needsNameConfirmation
              ? terminology.multipleNamesTitle
              : terminology.multipleNamesConfirmedTitle}
          </div>
          <p style={{ margin: "0 0 0.5rem 0", fontSize: "0.825rem", color: "var(--foreground)" }}>
            {terminology.multipleNamesPrompt}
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

      <form onSubmit={handleSubmit} className={styles.editorForm}>
        {/* Bride / Groom / Candidate Details */}
        <div className={styles.section}>
          {!simplifiedSeekerEditor && (
            <div className={styles.sectionTitle}>
              <span className={styles.sectionTitleText}>{terminology.detailsHeading}</span>
              {onUploadClick ? (
                <button
                  type="button"
                  className={styles.uploadTriggerButton}
                  disabled={uploadDisabled}
                  title={uploadDisabled ? uploadDisabledReason : `Upload ${terminology.photosLabel} or ${terminology.biodataLabel}`}
                  onClick={onUploadClick}
                >
                  <Upload size={15} /> {terminology.uploadButtonLabel}
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.addItemButton}
                  onClick={() => handleAddCandidateDetail(false)}
                >
                  <Plus size={14} /> Add Detail
                </button>
              )}
            </div>
          )}

          {!simplifiedSeekerEditor && headerUploadSlot}

          {/* Fixed Fields */}
          {simplifiedSeekerEditor ? (
            <div className={styles.fixedFieldsStack} data-testid="fixed-profile-fields">
              {/* Field 1: Bride/Groom Name */}
              <div className={styles.formGroup}>
                <label className={styles.fieldLabel} htmlFor="candidate-name-input">
                  <span>
                    {terminology.nameLabel}{" "}
                    <span style={{ color: "var(--destructive)" }}>*</span>
                  </span>
                  {renderProvenanceBadge("fullName")}
                </label>
                <input
                  id="candidate-name-input"
                  type="text"
                  className={styles.input}
                  placeholder={terminology.namePlaceholder}
                  value={biodata.fullName}
                  onChange={(e) => handleNameChange(e.target.value)}
                />
                {nameError && (
                  <div className={styles.fieldErrorText}>{nameError}</div>
                )}
              </div>

              {/* Field 2: Profile Type (no internal heading or descriptive label) */}
              <div className={styles.formGroup}>
                <select
                  id="profile-type-select"
                  name="profileType"
                  aria-label="Profile Type"
                  className={styles.select}
                  value={activeProfileType ?? (allowUnselectedProfileType ? "" : "BRIDE")}
                  onChange={(e) => handleProfileTypeSelect(e.target.value)}
                >
                  {allowUnselectedProfileType && (
                    <option value="">-- Select Profile Type (Required) --</option>
                  )}
                  <option value="BRIDE">Bride</option>
                  <option value="GROOM">Groom</option>
                </select>
                {profileTypeError && (
                  <div className={styles.fieldErrorText} role="alert">
                    {profileTypeError}
                  </div>
                )}
              </div>

              {/* Field 3: Combined fixed Date & Time of Birth (non-movable, non-deletable) */}
              <div className={styles.fixedBirthBox} data-testid="fixed-birth-datetime-field">
                <div className={styles.fixedBirthHeader}>
                  <span className={styles.fieldLabel}>
                    <span>
                      Date &amp; Time of Birth{" "}
                      <span style={{ color: "var(--destructive)" }}>*</span>
                    </span>
                  </span>
                  {formattedFixedBirth && (
                    <span
                      className={styles.fixedBirthFormatted}
                      data-testid="formatted-birth-datetime"
                    >
                      {formattedFixedBirth}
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
                    value={fixedDob}
                    onChange={(e) => {
                      const nextDob = e.target.value;
                      setFixedDob(nextDob);
                      setBirthError("");
                      syncFixedBirthIntoBiodata(nextDob, fixedTob);
                    }}
                  />
                  <input
                    id="fixed-birth-time"
                    name="timeOfBirth"
                    type="time"
                    aria-label="Time of Birth"
                    className={styles.input}
                    value={fixedTob}
                    onChange={(e) => {
                      const nextTob = e.target.value;
                      setFixedTob(nextTob);
                      setBirthError("");
                      syncFixedBirthIntoBiodata(fixedDob, nextTob);
                    }}
                  />
                </div>
                {birthError && (
                  <div className={styles.fieldErrorText} role="alert">
                    {birthError}
                  </div>
                )}
              </div>

              {/* Square Photo / Bio-Data Upload placed directly below the 3 fixed fields */}
              {headerUploadSlot && (
                <div className={styles.uploadSlotAfterFixed}>{headerUploadSlot}</div>
              )}
            </div>
          ) : showProfileTypeDropdown ? (
            <div className={styles.identityFieldsGrid}>
              <div className={styles.formGroup}>
                <label className={styles.fieldLabel} htmlFor="candidate-name-input">
                  <span>
                    {terminology.nameLabel}{" "}
                    <span style={{ color: "var(--destructive)" }}>*</span>
                  </span>
                  {renderProvenanceBadge("fullName")}
                </label>
                <input
                  id="candidate-name-input"
                  type="text"
                  className={styles.input}
                  placeholder={terminology.namePlaceholder}
                  value={biodata.fullName}
                  onChange={(e) => handleNameChange(e.target.value)}
                />
                {nameError && (
                  <div className={styles.fieldErrorText}>{nameError}</div>
                )}
              </div>

              <div className={styles.formGroup}>
                <label className={styles.fieldLabel} htmlFor="profile-type-select">
                  <span>
                    Profile Type{" "}
                    <span style={{ color: "var(--destructive)" }}>*</span>
                  </span>
                </label>
                <select
                  id="profile-type-select"
                  name="profileType"
                  className={styles.select}
                  value={activeProfileType ?? "BRIDE"}
                  onChange={(e) => handleProfileTypeSelect(e.target.value)}
                >
                  <option value="BRIDE">Bride</option>
                  <option value="GROOM">Groom</option>
                </select>
              </div>
            </div>
          ) : (
            <div className={styles.formGroup}>
              <label className={styles.fieldLabel} htmlFor="candidate-name-input">
                <span>
                  {activeProfileType
                    ? terminology.nameLabel
                    : biodata.candidateNameLabel || terminology.nameLabel}{" "}
                  <span style={{ color: "var(--destructive)" }}>*</span>
                </span>
                {renderProvenanceBadge("fullName")}
              </label>
              <input
                id="candidate-name-input"
                type="text"
                className={styles.input}
                placeholder={terminology.namePlaceholder}
                value={biodata.fullName}
                onChange={(e) => handleNameChange(e.target.value)}
              />
              {nameError && (
                <div className={styles.fieldErrorText}>{nameError}</div>
              )}
            </div>
          )}

          {/* Dynamic Bride/Groom/Candidate Details (sortable label-value rows) */}
          {visibleCandidateDetails.length === 0 ? (
            <p className={styles.emptySectionHint}>{terminology.detailsEmptyHint}</p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={(e) =>
                handleDragStartForList(e, (id) => {
                  const found = visibleCandidateDetails.find((c) => c.id === id);
                  return found
                    ? `${found.label || "Field"}: ${found.value}`
                    : `${terminology.subjectLabel} Field`;
                })
              }
              onDragEnd={handleDragEndCandidate}
              onDragCancel={resetDraggingFlagSoon}
            >
              <SortableContext
                items={visibleCandidateDetails.map((c) => c.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className={styles.dynamicRowList}>
                  {visibleCandidateDetails.map((entry, idx) => {
                    const isDateTime = entry.fieldKind === "date_time";
                    const isDateOnly = entry.fieldKind === "date";
                    const isTimeOnly = entry.fieldKind === "time";

                    return (
                      <SortableRowWithMenu
                        key={entry.id}
                        id={entry.id}
                        index={idx}
                        total={visibleCandidateDetails.length}
                        isMenuOpen={openMenuId === entry.id}
                        onToggleMenu={handleToggleMenu}
                        onCloseMenu={handleCloseMenu}
                        onDelete={handleDeleteCandidateDetail}
                        onMoveUp={(i) => moveCandidateVisibleRow(i, -1)}
                        onMoveDown={(i) => moveCandidateVisibleRow(i, 1)}
                        wasDraggingRef={wasDraggingRef}
                      >
                        <div className={styles.fieldPairGrid}>
                          <input
                            type="text"
                            data-detail-id={entry.id}
                            className={styles.input}
                            aria-label={`Label for ${entry.label || `${terminology.subjectLower} detail`}`}
                            placeholder={terminology.detailLabelPlaceholder}
                            value={entry.label}
                            onChange={(e) =>
                              handleUpdateCandidateDetail(entry.id, (cur) => ({
                                ...cur,
                                label: e.target.value,
                              }))
                            }
                          />

                          <div className={styles.fieldValueCell}>
                            {isDateTime ? (
                              <div className={styles.dateTimeGroup}>
                                {entry.isAmbiguous ? (
                                  <div className={styles.dateTimeControl}>
                                    <span className={styles.dateTimeSubLabel}>
                                      Date (Confirm YYYY-MM-DD)
                                    </span>
                                    <input
                                      type="text"
                                      className={styles.input}
                                      aria-label={`${entry.label} Date`}
                                      placeholder="YYYY-MM-DD"
                                      value={entry.value.split(",")[0]?.trim() || ""}
                                      onChange={(e) =>
                                        handleUpdateCandidateDetail(entry.id, (cur) =>
                                          confirmAmbiguousDateEntry(cur, e.target.value)
                                        )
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
                                      onChange={(e) =>
                                        handleUpdateCandidateDetail(entry.id, (cur) =>
                                          updateAdditionalDateEntry(cur, e.target.value)
                                        )
                                      }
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
                                    onChange={(e) =>
                                      handleUpdateCandidateDetail(entry.id, (cur) =>
                                        updateAdditionalTimeEntry(cur, e.target.value)
                                      )
                                    }
                                  />
                                </div>

                                {entry.value && (
                                  <div className={styles.dateTimeDisplay}>{entry.value}</div>
                                )}

                                {entry.isAmbiguous && (
                                  <div
                                    className={styles.ambiguousDateWarning}
                                    style={{ width: "100%" }}
                                  >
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
                                        handleUpdateCandidateDetail(entry.id, (cur) =>
                                          confirmAmbiguousDateEntry(cur, e.target.value)
                                        )
                                      }
                                    />
                                    <div
                                      className={styles.ambiguousDateWarning}
                                      style={{ width: "100%" }}
                                    >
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
                                    onChange={(e) =>
                                      handleUpdateCandidateDetail(entry.id, (cur) =>
                                        updateAdditionalDateEntry(cur, e.target.value)
                                      )
                                    }
                                  />
                                )}
                              </div>
                            ) : isTimeOnly ? (
                              <input
                                type="time"
                                className={styles.input}
                                aria-label={entry.label || "Time value"}
                                value={entry.timeValue || ""}
                                onChange={(e) =>
                                  handleUpdateCandidateDetail(entry.id, (cur) =>
                                    updateAdditionalTimeEntry(cur, e.target.value)
                                  )
                                }
                              />
                            ) : (
                              <input
                                type="text"
                                className={styles.input}
                                aria-label={entry.label || terminology.detailValueAriaLabel}
                                placeholder="Value"
                                value={entry.value}
                                onChange={(e) =>
                                  handleUpdateCandidateDetail(entry.id, (cur) => ({
                                    ...cur,
                                    value: e.target.value,
                                  }))
                                }
                              />
                            )}
                          </div>
                        </div>
                      </SortableRowWithMenu>
                    );
                  })}
                </div>
              </SortableContext>

              <DragOverlay>
                {activeDragLabel ? (
                  <div className={styles.sortableOverlay}>
                    <GripVertical size={18} />
                    <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{activeDragLabel}</span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          )}

          {/* Unclassified lines (if any remain) inline inside Bride/Groom/Candidate Details */}
          {unclassifiedFields.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem", marginTop: "0.5rem" }}>
              <span style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--warning)" }}>
                {terminology.unrecognizedLinesHeading}
              </span>
              {unclassifiedFields.map((item) => (
                <div key={item.id} className={styles.repeatableCard}>
                  <div className={styles.repeatableCardHeader}>
                    <span className={styles.repeatableIndex}>
                      {item.section ? `Section: ${item.section}` : "Unclassified Line"}
                    </span>
                    <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className={styles.addItemButton}
                        style={{ padding: "0.25rem 0.6rem" }}
                        onClick={() => handlePromoteUnclassified(item)}
                      >
                        <ArrowRightCircle size={14} /> {terminology.addUnclassifiedLabel}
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

          {/* Compact 5-button action bar or bottom Add Detail action */}
          {collapsibleSections ? (
            <div
              className={styles.quickSectionActionsRow}
              role="group"
              aria-label="Biodata detail actions"
              data-testid="quick-section-actions"
            >
              <button
                type="button"
                className={styles.quickSectionActionButton}
                onClick={() => handleAddCandidateDetail(true)}
              >
                <Plus size={14} /> Add Detail
              </button>

              <button
                type="button"
                className={`${styles.quickSectionActionButton} ${
                  expandedSections.employment ? styles.quickSectionActionButtonActive : ""
                }`}
                aria-expanded={expandedSections.employment}
                aria-controls="section-employment-details"
                onClick={() => toggleSection("employment")}
              >
                <Plus size={14} /> Employment Details
              </button>

              <button
                type="button"
                className={`${styles.quickSectionActionButton} ${
                  expandedSections.family ? styles.quickSectionActionButtonActive : ""
                }`}
                aria-expanded={expandedSections.family}
                aria-controls="section-family-details"
                onClick={() => toggleSection("family")}
              >
                <Plus size={14} /> Family Details
              </button>

              <button
                type="button"
                className={`${styles.quickSectionActionButton} ${
                  expandedSections.education ? styles.quickSectionActionButtonActive : ""
                }`}
                aria-expanded={expandedSections.education}
                aria-controls="section-education-details"
                onClick={() => toggleSection("education")}
              >
                <Plus size={14} /> Education Details
              </button>

              <button
                type="button"
                className={`${styles.quickSectionActionButton} ${
                  expandedSections.contact ? styles.quickSectionActionButtonActive : ""
                }`}
                aria-expanded={expandedSections.contact}
                aria-controls="section-contact-details"
                onClick={() => toggleSection("contact")}
              >
                <Plus size={14} /> Contact Details
              </button>
            </div>
          ) : (
            <div className={styles.sectionBottomAction}>
              <button
                type="button"
                className={styles.addItemButton}
                onClick={() => handleAddCandidateDetail(false)}
              >
                <Plus size={14} /> Add Detail
              </button>
            </div>
          )}
        </div>

        {/* Employment Details */}
        {showEmployment && (
        <div id="section-employment-details" className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>Employment Details</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddEmployment}
            >
              <Plus size={14} /> Add Role
            </button>
          </div>

          {employment.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No employment records identified. Click &ldquo;Add Role&rdquo; to add employment details.
            </p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={(e) =>
                handleDragStartForList(e, (id) => {
                  const found = employment.find((emp) => emp.id === id);
                  return found ? found.designation || "Employment Role" : "Employment Role";
                })
              }
              onDragEnd={handleDragEndEmployment}
              onDragCancel={resetDraggingFlagSoon}
            >
              <SortableContext
                items={employment.map((emp) => emp.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className={styles.repeatableList}>
                  {employment.map((emp, idx) => (
                    <SortableRowWithMenu
                      key={emp.id}
                      id={emp.id}
                      index={idx}
                      total={employment.length}
                      isMenuOpen={openMenuId === emp.id}
                      onToggleMenu={handleToggleMenu}
                      onCloseMenu={handleCloseMenu}
                      onDelete={handleDeleteEmployment}
                      onMoveUp={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          employment: reorderEntries(prev.employment, i, i - 1),
                        }))
                      }
                      onMoveDown={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          employment: reorderEntries(prev.employment, i, i + 1),
                        }))
                      }
                      wasDraggingRef={wasDraggingRef}
                    >
                      <div className={styles.repeatableCardInner}>
                        <div className={styles.repeatableCardHeader}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                            <span className={styles.repeatableIndex}>Employment #{idx + 1}</span>
                            {renderProvenanceBadge(`employment.${emp.id}`)}
                          </div>
                        </div>

                        <div className={styles.formGrid}>
                          <div className={styles.formGroup}>
                            <label className={styles.fieldLabel}>Designation / Job Title</label>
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
                    </SortableRowWithMenu>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
        )}

        {/* Family Details */}
        {showFamily && (
        <div id="section-family-details" className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>Family Details</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddFamilyDetail}
            >
              <Plus size={14} /> Add Detail
            </button>
          </div>

          {familyDetails.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No family detail rows yet. Click &ldquo;Add Detail&rdquo; to add parents, siblings, or family background details.
            </p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={(e) =>
                handleDragStartForList(e, (id) => {
                  const found = familyDetails.find((f) => f.id === id);
                  return found ? `${found.label || "Family"}: ${found.value}` : "Family Detail";
                })
              }
              onDragEnd={handleDragEndFamily}
              onDragCancel={resetDraggingFlagSoon}
            >
              <SortableContext
                items={familyDetails.map((f) => f.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className={styles.dynamicRowList}>
                  {familyDetails.map((fam, idx) => (
                    <SortableRowWithMenu
                      key={fam.id}
                      id={fam.id}
                      index={idx}
                      total={familyDetails.length}
                      isMenuOpen={openMenuId === fam.id}
                      onToggleMenu={handleToggleMenu}
                      onCloseMenu={handleCloseMenu}
                      onDelete={handleDeleteFamilyDetail}
                      onMoveUp={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          familyDetails: reorderEntries(prev.familyDetails || [], i, i - 1),
                        }))
                      }
                      onMoveDown={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          familyDetails: reorderEntries(prev.familyDetails || [], i, i + 1),
                        }))
                      }
                      wasDraggingRef={wasDraggingRef}
                    >
                      <div className={styles.fieldPairGrid}>
                        <input
                          type="text"
                          className={styles.input}
                          aria-label={`Family label for ${fam.label || "family detail"}`}
                          placeholder="Label (e.g. Father's Name, Mother's Occupation)"
                          value={fam.label}
                          onChange={(e) =>
                            handleUpdateFamilyDetail(fam.id, { label: e.target.value })
                          }
                        />
                        <input
                          type="text"
                          className={styles.input}
                          aria-label={fam.label || "Family detail value"}
                          placeholder="Value"
                          value={fam.value}
                          onChange={(e) =>
                            handleUpdateFamilyDetail(fam.id, { value: e.target.value })
                          }
                        />
                      </div>
                    </SortableRowWithMenu>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
        )}

        {/* Education Details */}
        {showEducation && (
        <div id="section-education-details" className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>Education Details</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddEducation}
            >
              <Plus size={14} /> Add Education
            </button>
          </div>

          {education.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No education records identified. Click &ldquo;Add Education&rdquo; to add qualifications.
            </p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={(e) =>
                handleDragStartForList(e, (id) => {
                  const found = education.find((edu) => edu.id === id);
                  return found ? found.qualification || "Education Entry" : "Education Entry";
                })
              }
              onDragEnd={handleDragEndEducation}
              onDragCancel={resetDraggingFlagSoon}
            >
              <SortableContext
                items={education.map((edu) => edu.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className={styles.repeatableList}>
                  {education.map((edu, idx) => (
                    <SortableRowWithMenu
                      key={edu.id}
                      id={edu.id}
                      index={idx}
                      total={education.length}
                      isMenuOpen={openMenuId === edu.id}
                      onToggleMenu={handleToggleMenu}
                      onCloseMenu={handleCloseMenu}
                      onDelete={handleDeleteEducation}
                      onMoveUp={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          education: reorderEntries(prev.education, i, i - 1),
                        }))
                      }
                      onMoveDown={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          education: reorderEntries(prev.education, i, i + 1),
                        }))
                      }
                      wasDraggingRef={wasDraggingRef}
                    >
                      <div className={styles.repeatableCardInner}>
                        <div className={styles.repeatableCardHeader}>
                          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                            <span className={styles.repeatableIndex}>Education #{idx + 1}</span>
                            {renderProvenanceBadge(`education.${edu.id}`)}
                          </div>
                        </div>

                        <div className={styles.formGrid}>
                          <div className={styles.formGroup}>
                            <label className={styles.fieldLabel}>Qualification / Degree</label>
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
                    </SortableRowWithMenu>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
        )}

        {/* Contact Details (Flexible label-value entries, empty permitted) */}
        {showContact && (
        <div id="section-contact-details" className={styles.section}>
          <div className={styles.sectionTitle}>
            <span>Contact Details</span>
            <button
              type="button"
              className={styles.addItemButton}
              onClick={handleAddContactDetail}
            >
              <Plus size={14} /> Add Contact
            </button>
          </div>

          {contactDetails.length === 0 ? (
            <p style={{ color: "var(--muted-foreground)", fontSize: "0.85rem", margin: 0 }}>
              No contact entries added. Click &ldquo;Add Contact&rdquo; to add phone, WhatsApp, email, or address entries.
            </p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragStart={(e) =>
                handleDragStartForList(e, (id) => {
                  const found = contactDetails.find((c) => c.id === id);
                  return found ? `${found.label || "Contact"}: ${found.value}` : "Contact Entry";
                })
              }
              onDragEnd={handleDragEndContact}
              onDragCancel={resetDraggingFlagSoon}
            >
              <SortableContext
                items={contactDetails.map((c) => c.id)}
                strategy={verticalListSortingStrategy}
              >
                <div className={styles.dynamicRowList}>
                  {contactDetails.map((entry, idx) => (
                    <SortableRowWithMenu
                      key={entry.id}
                      id={entry.id}
                      index={idx}
                      total={contactDetails.length}
                      isMenuOpen={openMenuId === entry.id}
                      onToggleMenu={handleToggleMenu}
                      onCloseMenu={handleCloseMenu}
                      onDelete={handleDeleteContactDetail}
                      onMoveUp={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          contactDetails: reorderEntries(prev.contactDetails || [], i, i - 1),
                        }))
                      }
                      onMoveDown={(i) =>
                        setBiodata((prev) => ({
                          ...prev,
                          contactDetails: reorderEntries(prev.contactDetails || [], i, i + 1),
                        }))
                      }
                      wasDraggingRef={wasDraggingRef}
                    >
                      <div className={styles.fieldPairGrid}>
                        <input
                          type="text"
                          className={styles.input}
                          aria-label={`Contact label for ${entry.label || "contact entry"}`}
                          placeholder="Label (e.g. Contact No, WhatsApp, Email, Address)"
                          value={entry.label}
                          onChange={(e) =>
                            handleUpdateContactDetail(entry.id, (cur) => ({
                              ...cur,
                              label: e.target.value,
                            }))
                          }
                        />
                        <div className={styles.contactValueWithActions}>
                          <input
                            type="text"
                            className={`${styles.input} ${styles.contactValueInput}`}
                            aria-label={entry.label || "Contact value"}
                            placeholder="Phone number, email, or address (optional)"
                            value={entry.value}
                            onChange={(e) =>
                              handleUpdateContactDetail(entry.id, (cur) => ({
                                ...cur,
                                value: e.target.value,
                              }))
                            }
                          />
                          <ContactActionLinks value={entry.value} label={entry.label} />
                        </div>
                      </div>
                    </SortableRowWithMenu>
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>
        )}

        {/* JSON Inspection Drawer (compact footer position when header is hidden) */}
        {hideEditorHeader && showJsonInspector && renderJsonInspector()}

        {/* Footer Actions */}
        <div className={styles.footerActions}>
          {!collapsibleSections && (
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={isSubmitting}
              onClick={() => handleAddCandidateDetail(true)}
            >
              <Plus size={16} /> Add Detail
            </button>
          )}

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

          {hideEditorHeader && (
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={isSubmitting}
              onClick={() => setShowJsonInspector((prev) => !prev)}
            >
              <Code size={16} /> {showJsonInspector ? "Hide JSON" : "Inspect JSON"}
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
            {isSubmitting ? "Submitting..." : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
