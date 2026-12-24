import { assertAdmin } from "@/lib/auth/rbac";
import { getUnitDataPlane } from "@/lib/db";
import { mapBiodataToProfileInput } from "@/lib/document-processing/mapping/schemaMapper";
import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import { resolveSeekerCandidateIdentity } from "@/lib/seeker/identity";
import {
  buildInitialSeekerBiodata,
  buildNormalizedSeekerNameKey,
  generateSeekerBaseId,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
} from "@/lib/seeker/profile";
import { getDocumentStorage } from "@/lib/storage";
import {
  assertSafeTestDataEnvironment,
  TestDataEnvironmentStatus,
} from "@/lib/test-data/environment";
import {
  TEST_DATA_MODULE_ORDER,
  TEST_DATA_MODULES,
  TestDataModuleId,
} from "@/lib/test-data/modules";
import { StructuredBiodata } from "@/types/biodata";
import { AdminNotification, UserNotification } from "@/types/notification";
import { ProfileDetailItem, ProfileRecord } from "@/types/profile";
import {
  SeekerProfileType,
  SeekerRecord,
  SeekerSubmissionRecord,
  UnitConfig,
} from "@/types/seeker";
import { DocumentSubmissionRecord } from "@/types/submission";
import { VastSessionUser } from "@/types/user";

export interface FixtureItemSummary {
  key: string;
  label: string;
  status: string;
  detail?: string;
}

export interface ModuleSeedResult {
  module: TestDataModuleId;
  moduleTitle: string;
  action: "seed" | "cleanup";
  environment: TestDataEnvironmentStatus;
  created: FixtureItemSummary[];
  alreadyPresent: FixtureItemSummary[];
  preserved: FixtureItemSummary[];
  removed: FixtureItemSummary[];
  notPresent: FixtureItemSummary[];
}

export interface ModuleTestStatusSnapshot {
  module: TestDataModuleId;
  moduleTitle: string;
  environment: TestDataEnvironmentStatus;
  totalFixtures: number;
  presentCount: number;
  items: Array<FixtureItemSummary & { present: boolean }>;
}

const FIXTURE_ADMIN_CONTACT_PHONE = "+91 90000 12345";
const FIXTURE_SETTINGS_MARKER = "fixture=vastally-settings-v1";
const FIXTURE_BRIDE_IMAGE_URL = `/api/config/image?slot=bride&${FIXTURE_SETTINGS_MARKER}`;
const FIXTURE_GROOM_IMAGE_URL = `/api/config/image?slot=groom&${FIXTURE_SETTINGS_MARKER}`;

// Minimal valid 1x1 RGBA PNG binary for local selection image preview fixtures
const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const SAMPLE_PDF_BYTES = Buffer.from(
  "%PDF-1.4\n1 0 obj<< /Type /Catalog /Pages 2 0 R >>endobj\n2 0 obj<< /Type /Pages /Kids [3 0 R] /Count 1 >>endobj\n3 0 obj<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] >>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \ntrailer<< /Size 4 /Root 1 0 R >>\nstartxref\n190\n%%EOF\n",
  "utf-8"
);

function buildPopulatedStructuredBiodata(params: {
  fullName: string;
  gender: "Female" | "Male";
  profileTypeLabel: "Bride" | "Groom";
  dateOfBirth: string;
  timeOfBirth24: string;
  birthPlace: string;
  height: string;
  religionCaste: string;
  designation: string;
  employer: string;
  workLocation: string;
  duration: string;
  qualification: string;
  specialization: string;
  institution: string;
  graduationYear: string;
  fatherName: string;
  motherName: string;
  phone: string;
  email: string;
  city: string;
}): StructuredBiodata {
  const birthTime12 = format24HourTo12Hour(params.timeOfBirth24);
  return {
    fullName: params.fullName,
    candidateNameLabel: "Candidate Name",
    candidateNames: [params.fullName],
    personalInfo: {
      fullName: params.fullName,
    },
    candidateDetails: [
      { id: "cd-1", label: "Profile Type", value: params.profileTypeLabel, sourceOrder: 1, sortOrder: 1, fieldKind: "text" },
      { id: "cd-2", label: "Gender", value: params.gender, sourceOrder: 2, sortOrder: 2, fieldKind: "text" },
      {
        id: "cd-3",
        label: "Date of Birth",
        value: params.dateOfBirth,
        sourceOrder: 3,
        sortOrder: 3,
        fieldKind: "date",
        dateValue: params.dateOfBirth,
      },
      {
        id: "cd-4",
        label: "Birth Time",
        value: birthTime12,
        sourceOrder: 4,
        sortOrder: 4,
        fieldKind: "time",
        timeValue: params.timeOfBirth24,
      },
      { id: "cd-5", label: "Birthplace", value: params.birthPlace, sourceOrder: 5, sortOrder: 5, fieldKind: "text" },
      { id: "cd-6", label: "Height", value: params.height, sourceOrder: 6, sortOrder: 6, fieldKind: "text" },
      { id: "cd-7", label: "Religion/Caste", value: params.religionCaste, sourceOrder: 7, sortOrder: 7, fieldKind: "text" },
    ],
    employment: [
      {
        id: "emp-1",
        designation: params.designation,
        employer: params.employer,
        location: params.workLocation,
        duration: params.duration,
        sourceOrder: 1,
        sortOrder: 1,
      },
    ],
    education: [
      {
        id: "edu-1",
        qualification: params.qualification,
        specialization: params.specialization,
        institution: params.institution,
        graduationYear: params.graduationYear,
        sourceOrder: 1,
        sortOrder: 1,
      },
    ],
    familyDetails: [
      { id: "fam-1", label: "Father's Name", value: params.fatherName, relation: "Father", sourceOrder: 1, sortOrder: 1 },
      { id: "fam-2", label: "Mother's Name", value: params.motherName, relation: "Mother", sourceOrder: 2, sortOrder: 2 },
    ],
    contactDetails: [
      { id: "con-1", label: "Phone", value: params.phone, sourceOrder: 1, sortOrder: 1, fieldKind: "text" },
      { id: "con-2", label: "Email", value: params.email, sourceOrder: 2, sortOrder: 2, fieldKind: "text" },
      { id: "con-3", label: "Address", value: params.city, sourceOrder: 3, sortOrder: 3, fieldKind: "text" },
    ],
    provenance: {
      fullName: {
        field: "fullName",
        sourceText: params.fullName,
        sourceLabel: "Candidate Name",
        status: "user_entered",
        confidence: "high",
      },
    },
    rawExtractedText: `${params.fullName}\n${params.designation}, ${params.employer}\n${params.qualification} (${params.institution})`,
  };
}

function buildProfileFixtureDefinitions(): ProfileRecord[] {
  return [
    {
      profileId: "ANANY2026dec011000fxt",
      name: "Ananya Deshmukh",
      details: [
        { id: "anany-d1", label: "Gender", value: "Female", section: "candidate", sortOrder: 1 },
        { id: "anany-d2", label: "Date of Birth", value: "1994-05-14", section: "candidate", sortOrder: 2 },
        { id: "anany-d3", label: "Height", value: "5 ft 5 in", section: "candidate", sortOrder: 3 },
        { id: "anany-d4", label: "Occupation", value: "Product Manager", section: "employment", sortOrder: 4 },
        { id: "anany-d5", label: "Company", value: "Apex Fintech Labs", section: "employment", sortOrder: 5 },
        { id: "anany-d6", label: "Work Location", value: "Pune, Maharashtra", section: "employment", sortOrder: 6 },
        { id: "anany-d7", label: "Education", value: "MBA in Finance from IIM Indore (2018)", section: "education", sortOrder: 7 },
        { id: "anany-d8", label: "Father's Name", value: "Suresh Deshmukh", section: "family", sortOrder: 8 },
        { id: "anany-d9", label: "Phone", value: "+91 90000 11001", section: "contact", sortOrder: 9 },
        { id: "anany-d10", label: "Email", value: "ananya.deshmukh@example.test", section: "contact", sortOrder: 10 },
      ],
      createdBy: "Ananya Deshmukh",
      createdByUserId: "fixture_seeker_ananya",
      creationSource: "MATCH_SEEKER",
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:30:00.000Z",
      status: "VERIFIED",
      tags: ["Verified by Admin"],
      moderationHistory: [
        {
          action: "VERIFY",
          actorId: "fixture_admin_seed",
          actorDisplayName: "Seeded Admin Reviewer",
          timestamp: "2026-12-01T10:30:00.000Z",
          fromStatus: "NOT_VERIFIED",
          toStatus: "VERIFIED",
          reason: "Fixture verified seeker-sourced profile for Public Feed & Dashboard",
        },
      ],
      isDeleted: false,
    },
    {
      profileId: "ROHAN2026dec011001fxt",
      name: "Rohan Kulkarni",
      details: [
        { id: "rohan-d1", label: "Gender", value: "Male", section: "candidate", sortOrder: 1 },
        { id: "rohan-d2", label: "Date of Birth", value: "1992-08-21", section: "candidate", sortOrder: 2 },
        { id: "rohan-d3", label: "Occupation", value: "Staff Systems Engineer", section: "employment", sortOrder: 3 },
        { id: "rohan-d4", label: "Company", value: "CloudBridge Solutions", section: "employment", sortOrder: 4 },
        { id: "rohan-d5", label: "Education", value: "B.Tech in Computer Science from COEP Pune (2014)", section: "education", sortOrder: 5 },
        { id: "rohan-d6", label: "Mother's Name", value: "Sunita Kulkarni", section: "family", sortOrder: 6 },
        { id: "rohan-d7", label: "Phone", value: "+91 90000 11002", section: "contact", sortOrder: 7 },
      ],
      createdBy: "VastAlliance Admin",
      createdByUserId: "fixture_admin_seed",
      creationSource: "ADMIN",
      createdAt: "2026-12-01T11:00:00.000Z",
      updatedAt: "2026-12-01T11:15:00.000Z",
      status: "VERIFIED",
      tags: ["Added by Admin", "Verified by Admin"],
      moderationHistory: [
        {
          action: "VERIFY",
          actorId: "fixture_admin_seed",
          actorDisplayName: "Seeded Admin Reviewer",
          timestamp: "2026-12-01T11:15:00.000Z",
          fromStatus: "NOT_VERIFIED",
          toStatus: "VERIFIED",
          reason: "Fixture verified admin-added profile",
        },
      ],
      isDeleted: false,
    },
    {
      profileId: "MEERA2026dec011002fxt",
      name: "Meera Nair",
      details: [
        { id: "meera-d1", label: "Gender", value: "Female", section: "candidate", sortOrder: 1 },
        { id: "meera-d2", label: "Date of Birth", value: "1995-03-11", section: "candidate", sortOrder: 2 },
        { id: "meera-d3", label: "Occupation", value: "Clinical Pharmacist", section: "employment", sortOrder: 3 },
        { id: "meera-d4", label: "Work Location", value: "Kochi, Kerala", section: "employment", sortOrder: 4 },
        { id: "meera-d5", label: "Education", value: "M.Pharm from Manipal University (2019)", section: "education", sortOrder: 5 },
        { id: "meera-d6", label: "Phone", value: "+91 90000 11003", section: "contact", sortOrder: 6 },
      ],
      createdBy: "Meera Nair",
      createdByUserId: "fixture_seeker_meera",
      creationSource: "MATCH_SEEKER",
      createdAt: "2026-12-01T12:00:00.000Z",
      updatedAt: "2026-12-01T12:00:00.000Z",
      status: "NOT_VERIFIED",
      tags: [],
      moderationHistory: [],
      isDeleted: false,
    },
    {
      profileId: "AARAV2026dec011003fxt",
      name: "Aarav Joshi",
      details: [],
      createdBy: "VastAlliance Admin",
      createdByUserId: "fixture_admin_seed",
      creationSource: "ADMIN",
      createdAt: "2026-12-01T13:00:00.000Z",
      updatedAt: "2026-12-01T13:00:00.000Z",
      status: "NOT_VERIFIED",
      tags: ["Added by Admin"],
      moderationHistory: [],
      isDeleted: false,
    },
    {
      profileId: "PRIYA2026dec011004fxt",
      name: "Priya Menon",
      details: [
        { id: "priya-d1", label: "City", value: "Bengaluru", section: "candidate", sortOrder: 1 },
      ],
      createdBy: "Priya Menon",
      createdByUserId: "fixture_seeker_priya",
      creationSource: "MATCH_SEEKER",
      createdAt: "2026-12-01T14:00:00.000Z",
      updatedAt: "2026-12-01T14:25:00.000Z",
      status: "IGNORED",
      tags: [],
      moderationHistory: [
        {
          action: "STATUS_CHANGE",
          actorId: "fixture_admin_seed",
          actorDisplayName: "Seeded Admin Reviewer",
          timestamp: "2026-12-01T14:25:00.000Z",
          fromStatus: "VERIFIED",
          toStatus: "IGNORED",
          reason: "Fixture sparse profile moved to IGNORED to test audit trail",
        },
        {
          action: "VERIFY",
          actorId: "fixture_admin_seed",
          actorDisplayName: "Seeded Admin Reviewer",
          timestamp: "2026-12-01T14:10:00.000Z",
          fromStatus: "NOT_VERIFIED",
          toStatus: "VERIFIED",
          reason: "Initial fixture verification",
        },
      ],
      isDeleted: false,
    },
  ];
}

interface SeekerFixtureSpec {
  profileType: SeekerProfileType;
  firstName: string;
  surname: string;
  dateOfBirth: string;
  timeOfBirth: string;
  expectedSeekerUniqueId: string;
  nameKeyHash: string;
  normalizedFirstName: string;
  normalizedSurname: string;
  buildRecord: (seekerUniqueId: string) => SeekerRecord;
}

function buildSeekerFixtureSpecs(): SeekerFixtureSpec[] {
  const specs: Array<{
    profileType: SeekerProfileType;
    firstName: string;
    surname: string;
    dateOfBirth: string;
    timeOfBirth: string;
    creationSource: "ADMIN" | "MATCH_SEEKER";
    ownerUserId: string | null;
    ownerEmail: string;
    status: "NOT_VERIFIED" | "VERIFIED" | "IGNORED";
    populated: boolean;
    createdAt: string;
  }> = [
    {
      profileType: "BRIDE",
      firstName: "Kavita",
      surname: "Deshpande",
      dateOfBirth: "1993-04-18",
      timeOfBirth: "08:30",
      creationSource: "ADMIN",
      ownerUserId: null,
      ownerEmail: "kavita.deshpande@example.test",
      status: "VERIFIED",
      populated: true,
      createdAt: "2026-12-02T09:00:00.000Z",
    },
    {
      profileType: "GROOM",
      firstName: "Siddharth",
      surname: "Bhosale",
      dateOfBirth: "1991-09-22",
      timeOfBirth: "19:15",
      creationSource: "MATCH_SEEKER",
      ownerUserId: "fixture_seeker_siddharth",
      ownerEmail: "siddharth.bhosale@example.test",
      status: "NOT_VERIFIED",
      populated: true,
      createdAt: "2026-12-02T09:15:00.000Z",
    },
    {
      profileType: "BRIDE",
      firstName: "Nandini",
      surname: "Iyer",
      dateOfBirth: "1996-06-10",
      timeOfBirth: "07:47",
      creationSource: "MATCH_SEEKER",
      ownerUserId: "fixture_seeker_nandini",
      ownerEmail: "nandini.iyer@example.test",
      status: "NOT_VERIFIED",
      populated: false,
      createdAt: "2026-12-02T09:30:00.000Z",
    },
    {
      profileType: "GROOM",
      firstName: "Devansh",
      surname: "Kapoor",
      dateOfBirth: "1990-02-14",
      timeOfBirth: "14:20",
      creationSource: "ADMIN",
      ownerUserId: null,
      ownerEmail: "devansh.kapoor@example.test",
      status: "IGNORED",
      populated: false,
      createdAt: "2026-12-02T09:45:00.000Z",
    },
  ];

  return specs.map((item) => {
    const nameKey = buildNormalizedSeekerNameKey(item.firstName, item.surname);
    const expectedId = generateSeekerBaseId(
      item.firstName,
      item.surname,
      item.dateOfBirth,
      item.timeOfBirth
    );
    const meta = resolveProfileTypeMetadata(item.profileType);
    const birthTime12h = format24HourTo12Hour(item.timeOfBirth);

    const biodata: StructuredBiodata = item.populated
      ? buildPopulatedStructuredBiodata({
          fullName: nameKey.fullName,
          gender: meta.candidateGenderLabel,
          profileTypeLabel: meta.candidateIdentity,
          dateOfBirth: item.dateOfBirth,
          timeOfBirth24: item.timeOfBirth,
          birthPlace: item.profileType === "BRIDE" ? "Pune, Maharashtra" : "Nagpur, Maharashtra",
          height: item.profileType === "BRIDE" ? "5 ft 4 in" : "5 ft 11 in",
          religionCaste: "Hindu / Deshastha",
          designation: item.profileType === "BRIDE" ? "Senior UX Designer" : "Principal Architect",
          employer: item.profileType === "BRIDE" ? "Studio Veda" : "NorthStar Cloud",
          workLocation: item.profileType === "BRIDE" ? "Bengaluru" : "Hyderabad",
          duration: "5+ years",
          qualification: item.profileType === "BRIDE" ? "B.Des" : "M.Tech",
          specialization: item.profileType === "BRIDE" ? "Interaction Design" : "Distributed Systems",
          institution: item.profileType === "BRIDE" ? "NID Ahmedabad" : "IIT Bombay",
          graduationYear: item.profileType === "BRIDE" ? "2015" : "2014",
          fatherName: item.profileType === "BRIDE" ? "Prakash Deshpande" : "Rajesh Bhosale",
          motherName: item.profileType === "BRIDE" ? "Anjali Deshpande" : "Vandana Bhosale",
          phone: item.profileType === "BRIDE" ? "+91 90000 22001" : "+91 90000 22002",
          email: item.ownerEmail,
          city: item.profileType === "BRIDE" ? "Indiranagar, Bengaluru" : "Jubilee Hills, Hyderabad",
        })
      : buildInitialSeekerBiodata({
          profileType: item.profileType,
          fullName: nameKey.fullName,
          dateOfBirth: item.dateOfBirth,
          timeOfBirth: item.timeOfBirth,
        });

    const details = projectDetailsFromBiodata(biodata);
    const tags: string[] = [];
    if (item.creationSource === "ADMIN") tags.push("Added by Admin");
    if (item.status === "VERIFIED") tags.push("Verified by Admin");

    return {
      profileType: item.profileType,
      firstName: item.firstName,
      surname: item.surname,
      dateOfBirth: item.dateOfBirth,
      timeOfBirth: item.timeOfBirth,
      expectedSeekerUniqueId: expectedId,
      nameKeyHash: nameKey.nameKeyHash,
      normalizedFirstName: nameKey.normalizedFirstName,
      normalizedSurname: nameKey.normalizedSurname,
      buildRecord: (seekerUniqueId: string): SeekerRecord => ({
        seekerUniqueId,
        profileId: seekerUniqueId,
        profileType: item.profileType,
        candidateIdentity: meta.candidateIdentity,
        candidateGender: meta.candidateGender,
        firstName: nameKey.firstName,
        surname: nameKey.surname,
        fullName: nameKey.fullName,
        name: nameKey.fullName,
        normalizedFirstName: nameKey.normalizedFirstName,
        normalizedSurname: nameKey.normalizedSurname,
        normalizedFullName: nameKey.normalizedFullName,
        dateOfBirth: item.dateOfBirth,
        timeOfBirth: item.timeOfBirth,
        birthTime12h,
        ownerUserId: item.ownerUserId,
        ownerEmail: item.ownerEmail,
        createdBy:
          item.creationSource === "ADMIN" ? "VastAlliance Admin" : nameKey.fullName,
        createdByUserId:
          item.creationSource === "ADMIN" ? "fixture_admin_seed" : item.ownerUserId || "fixture_seeker",
        createdByEmail:
          item.creationSource === "ADMIN" ? "admin.fixture@example.test" : item.ownerEmail,
        createdByRole: item.creationSource === "ADMIN" ? "ADMIN" : "MATCH_SEEKER",
        creationSource: item.creationSource,
        createdAt: item.createdAt,
        updatedAt: item.createdAt,
        status: item.status,
        tags,
        moderationHistory:
          item.status === "VERIFIED"
            ? [
                {
                  action: "VERIFY",
                  actorId: "fixture_admin_seed",
                  actorDisplayName: "Seeded Admin Reviewer",
                  timestamp: item.createdAt,
                  fromStatus: "NOT_VERIFIED",
                  toStatus: "VERIFIED",
                  reason: "Fixture verified seeker profile",
                },
              ]
            : item.status === "IGNORED"
              ? [
                  {
                    action: "IGNORE",
                    actorId: "fixture_admin_seed",
                    actorDisplayName: "Seeded Admin Reviewer",
                    timestamp: item.createdAt,
                    fromStatus: "NOT_VERIFIED",
                    toStatus: "IGNORED",
                    reason: "Fixture ignored sparse seeker profile",
                  },
                ]
              : [],
        details,
        biodata,
        isDeleted: false,
      }),
    };
  });
}

interface SubmissionFixtureBundle {
  submissions: DocumentSubmissionRecord[];
  linkedApprovedProfile: ProfileRecord;
  adminNotifications: AdminNotification[];
  userNotifications: UserNotification[];
}

function buildSubmissionFixtureBundle(pendingStoragePath: string): SubmissionFixtureBundle {
  const pendingBiodata = buildPopulatedStructuredBiodata({
    fullName: "Vikramaditya Rao",
    gender: "Male",
    profileTypeLabel: "Groom",
    dateOfBirth: "1992-07-19",
    timeOfBirth24: "10:15",
    birthPlace: "Visakhapatnam, AP",
    height: "5 ft 10 in",
    religionCaste: "Hindu / Brahmin",
    designation: "Lead Data Scientist",
    employer: "SignalCore Analytics",
    workLocation: "Hyderabad",
    duration: "6 years",
    qualification: "M.S.",
    specialization: "Machine Learning",
    institution: "IIIT Hyderabad",
    graduationYear: "2016",
    fatherName: "Venkatesh Rao",
    motherName: "Lakshmi Rao",
    phone: "+91 90000 33001",
    email: "vikram.rao@example.test",
    city: "Banjara Hills, Hyderabad",
  });

  const approvedBiodata = buildPopulatedStructuredBiodata({
    fullName: "Ishita Chatterjee",
    gender: "Female",
    profileTypeLabel: "Bride",
    dateOfBirth: "1994-11-08",
    timeOfBirth24: "06:40",
    birthPlace: "Kolkata, West Bengal",
    height: "5 ft 4 in",
    religionCaste: "Hindu / Kayastha",
    designation: "Pediatric Dentist",
    employer: "City Care Dental",
    workLocation: "Kolkata",
    duration: "4 years",
    qualification: "MDS",
    specialization: "Pediatric Dentistry",
    institution: "Manipal College of Dental Sciences",
    graduationYear: "2019",
    fatherName: "Subrata Chatterjee",
    motherName: "Moushumi Chatterjee",
    phone: "+91 90000 33002",
    email: "ishita.chatterjee@example.test",
    city: "Salt Lake, Kolkata",
  });

  const approvedMapped = mapBiodataToProfileInput(approvedBiodata);
  const approvedDetails: ProfileDetailItem[] = (approvedMapped.details || []).map((d, idx) => ({
    id: `ishit-d-${idx + 1}`,
    label: d.label,
    value: d.value,
    ...(d.section ? { section: d.section } : {}),
    sortOrder: d.sortOrder ?? idx + 1,
  }));

  const linkedApprovedProfile: ProfileRecord = {
    profileId: "ISHIT2026dec021100fxt",
    name: approvedMapped.name,
    details: approvedDetails,
    createdBy: "Ishita Chatterjee",
    createdByUserId: "fixture_doc_user_ishita",
    creationSource: "MATCH_SEEKER",
    createdAt: "2026-12-02T11:00:00.000Z",
    updatedAt: "2026-12-02T11:30:00.000Z",
    status: "VERIFIED",
    tags: ["Verified by Admin"],
    moderationHistory: [
      {
        action: "VERIFY",
        actorId: "fixture_admin_seed",
        actorDisplayName: "Seeded Admin Reviewer",
        timestamp: "2026-12-02T11:30:00.000Z",
        fromStatus: "NOT_VERIFIED",
        toStatus: "VERIFIED",
        reason: "Fixture approved document submission",
      },
    ],
    isDeleted: false,
  };

  const rejectedBiodata: StructuredBiodata = {
    fullName: "Kabir Malhotra",
    candidateNames: ["Kabir Malhotra"],
    personalInfo: { fullName: "Kabir Malhotra" },
    candidateDetails: [
      { id: "kab-1", label: "City", value: "Chandigarh", sourceOrder: 1, sortOrder: 1, fieldKind: "text" },
    ],
    employment: [],
    education: [],
    familyDetails: [],
    contactDetails: [],
    provenance: {},
    rawExtractedText: "Kabir Malhotra",
  };

  const draftBiodata: StructuredBiodata = {
    fullName: "Sneha Verma",
    candidateNames: ["Sneha Verma"],
    personalInfo: { fullName: "Sneha Verma" },
    candidateDetails: [],
    employment: [],
    education: [],
    familyDetails: [],
    contactDetails: [],
    provenance: {},
    rawExtractedText: "",
  };

  const submissions: DocumentSubmissionRecord[] = [
    {
      submissionId: "SUB_FIXTURE_DOC_PENDING_1",
      userId: "fixture_doc_user_vikram",
      userDisplayName: "Vikramaditya Rao",
      userEmail: "vikram.rao@example.test",
      documentFileName: "vikramaditya-rao-biodata.pdf",
      documentFileSize: SAMPLE_PDF_BYTES.byteLength,
      documentMimeType: "application/pdf",
      documentStoragePath: pendingStoragePath,
      biodata: pendingBiodata,
      status: "NOT_VERIFIED",
      submittedAt: "2026-12-02T12:00:00.000Z",
      createdAt: "2026-12-02T12:00:00.000Z",
      updatedAt: "2026-12-02T12:00:00.000Z",
    },
    {
      submissionId: "SUB_FIXTURE_DOC_APPROVED_1",
      userId: "fixture_doc_user_ishita",
      userDisplayName: "Ishita Chatterjee",
      userEmail: "ishita.chatterjee@example.test",
      documentFileName: "ishita-chatterjee-biodata.pdf",
      documentFileSize: 48210,
      documentMimeType: "application/pdf",
      documentStoragePath: "",
      biodata: approvedBiodata,
      profileId: linkedApprovedProfile.profileId,
      status: "APPROVED",
      submittedAt: "2026-12-02T11:00:00.000Z",
      reviewedAt: "2026-12-02T11:30:00.000Z",
      reviewedBy: "Seeded Admin Reviewer",
      reviewRemarks: "Fixture sample: complete bio-data verified and published to Public Feed.",
      createdAt: "2026-12-02T11:00:00.000Z",
      updatedAt: "2026-12-02T11:30:00.000Z",
    },
    {
      submissionId: "SUB_FIXTURE_DOC_REJECTED_1",
      userId: "fixture_doc_user_kabir",
      userDisplayName: "Kabir Malhotra",
      userEmail: "kabir.malhotra@example.test",
      documentFileName: "kabir-scan-blurry.jpg",
      documentFileSize: 19400,
      documentMimeType: "image/jpeg",
      documentStoragePath: "",
      biodata: rejectedBiodata,
      status: "REJECTED",
      submittedAt: "2026-12-02T10:15:00.000Z",
      reviewedAt: "2026-12-02T10:45:00.000Z",
      reviewedBy: "Seeded Admin Reviewer",
      reviewRemarks: "Fixture sample: scan was cropped and unreadable; please upload a clear document.",
      createdAt: "2026-12-02T10:15:00.000Z",
      updatedAt: "2026-12-02T10:45:00.000Z",
    },
    {
      submissionId: "SUB_FIXTURE_DOC_DRAFT_1",
      userId: "fixture_doc_user_sneha",
      userDisplayName: "Sneha Verma",
      userEmail: "sneha.verma@example.test",
      documentFileName: "sneha-draft.pdf",
      documentFileSize: 12000,
      documentMimeType: "application/pdf",
      documentStoragePath: "",
      biodata: draftBiodata,
      status: "DRAFT",
      submittedAt: "2026-12-02T09:30:00.000Z",
      createdAt: "2026-12-02T09:30:00.000Z",
      updatedAt: "2026-12-02T09:30:00.000Z",
    },
  ];

  const adminNotifications: AdminNotification[] = [
    {
      id: "notif_admin_doc_pending_1",
      submissionId: "SUB_FIXTURE_DOC_PENDING_1",
      subjectName: "Vikramaditya Rao",
      submittingUserId: "fixture_doc_user_vikram",
      submittingUserDisplay: "Vikramaditya Rao",
      submissionDate: "2026-12-02T12:00:00.000Z",
      isRead: false,
      createdAt: "2026-12-02T12:00:00.000Z",
      navLink: "/unitadmin?tab=submissions&review=SUB_FIXTURE_DOC_PENDING_1",
    },
  ];

  const userNotifications: UserNotification[] = [
    {
      id: "notif_user_doc_approved_1",
      userId: "fixture_doc_user_ishita",
      submissionId: "SUB_FIXTURE_DOC_APPROVED_1",
      title: "Biodata Submission Approved",
      message: 'Your biodata submission for "Ishita Chatterjee" has been verified and published.',
      status: "APPROVED",
      remarks: "Fixture sample: complete bio-data verified and published to Public Feed.",
      profileId: linkedApprovedProfile.profileId,
      isRead: false,
      createdAt: "2026-12-02T11:30:00.000Z",
    },
    {
      id: "notif_user_doc_rejected_1",
      userId: "fixture_doc_user_kabir",
      submissionId: "SUB_FIXTURE_DOC_REJECTED_1",
      title: "Biodata Submission Needs Attention",
      message:
        'Your biodata submission for "Kabir Malhotra" could not be approved. Reason: Fixture sample: scan was cropped and unreadable; please upload a clear document.',
      status: "REJECTED",
      remarks: "Fixture sample: scan was cropped and unreadable; please upload a clear document.",
      isRead: false,
      createdAt: "2026-12-02T10:45:00.000Z",
    },
  ];

  return { submissions, linkedApprovedProfile, adminNotifications, userNotifications };
}

interface SeekerSubmissionFixtureBundle {
  submissions: SeekerSubmissionRecord[];
  linkedApprovedProfile: ProfileRecord;
  adminNotifications: AdminNotification[];
  userNotifications: UserNotification[];
}

function buildSeekerSubmissionFixtureBundle(): SeekerSubmissionFixtureBundle {
  const brideMeta = resolveSeekerCandidateIdentity("LOOKING_FOR_BRIDE");
  const groomMeta = resolveSeekerCandidateIdentity("LOOKING_FOR_GROOM");

  const linkedApprovedProfile: ProfileRecord = {
    profileId: "RHEAK2026dec031200fxt",
    name: "Rhea Krishnan",
    details: [
      { id: "rhea-d1", label: "Profile Type", value: brideMeta.candidateIdentity, section: "candidate", sortOrder: 1 },
      { id: "rhea-d2", label: "Gender", value: brideMeta.candidateGenderLabel, section: "candidate", sortOrder: 2 },
    ],
    createdBy: "Karthik Nair",
    createdByUserId: "fixture_skr_sub_user_3",
    creationSource: "MATCH_SEEKER",
    createdAt: "2026-12-03T11:00:00.000Z",
    updatedAt: "2026-12-03T12:00:00.000Z",
    status: "VERIFIED",
    tags: ["Verified by Admin"],
    moderationHistory: [
      {
        action: "VERIFY",
        actorId: "fixture_admin_seed",
        actorDisplayName: "Seeded Admin Reviewer",
        timestamp: "2026-12-03T12:00:00.000Z",
        fromStatus: "NOT_VERIFIED",
        toStatus: "VERIFIED",
        reason: "Fixture approved seeker biodata submission",
      },
    ],
    isDeleted: false,
  };

  const submissions: SeekerSubmissionRecord[] = [
    {
      submissionId: "skr_fixture_pending_bride_1",
      uid: "fixture_skr_sub_user_1",
      userDisplayName: "Aditya Gokhale",
      userEmail: "aditya.gokhale@example.test",
      selection: "LOOKING_FOR_BRIDE",
      seekerGender: brideMeta.seekerGender,
      seekerIdentity: brideMeta.seekerIdentity,
      candidateGender: brideMeta.candidateGender,
      candidateIdentity: brideMeta.candidateIdentity,
      lookingFor: brideMeta.candidateGender,
      candidateName: "Tanvi Gokhale",
      isTestSubmission: false,
      profileStatus: "NOT_VERIFIED",
      documentPaths: [
        {
          originalFileName: "tanvi-biodata.pdf",
          storedFileName: "skr_fixture_pending_bride_1-1.pdf",
          githubPath: "appData/skr_fixture_pending_bride_1/skr_fixture_pending_bride_1-1.pdf",
          mimeType: "application/pdf",
          fileSize: 184320,
          fileIndex: 1,
          uploadedAt: "2026-12-03T13:00:00.000Z",
        },
        {
          originalFileName: "tanvi-portrait.png",
          storedFileName: "skr_fixture_pending_bride_1-2.png",
          githubPath: "appData/skr_fixture_pending_bride_1/skr_fixture_pending_bride_1-2.png",
          mimeType: "image/png",
          fileSize: 92160,
          fileIndex: 2,
          uploadedAt: "2026-12-03T13:00:05.000Z",
        },
      ],
      documentCount: 2,
      githubRepository: {
        owner: "yetvast-fixture",
        repo: "YVSApps_Data_VastAlliance",
        branch: "main",
        folderPath: "appData/skr_fixture_pending_bride_1",
      },
      createdAt: "2026-12-03T12:55:00.000Z",
      updatedAt: "2026-12-03T13:00:05.000Z",
    },
    {
      submissionId: "skr_fixture_pending_groom_1",
      uid: "fixture_skr_sub_user_2",
      userDisplayName: "Shruti Deshpande",
      userEmail: "shruti.deshpande@example.test",
      selection: "LOOKING_FOR_GROOM",
      seekerGender: groomMeta.seekerGender,
      seekerIdentity: groomMeta.seekerIdentity,
      candidateGender: groomMeta.candidateGender,
      candidateIdentity: groomMeta.candidateIdentity,
      lookingFor: groomMeta.candidateGender,
      candidateName: "Arjun Deshpande",
      isTestSubmission: false,
      profileStatus: "NOT_VERIFIED",
      documentPaths: [
        {
          originalFileName: "arjun-biodata.pdf",
          storedFileName: "skr_fixture_pending_groom_1-1.pdf",
          githubPath: "appData/skr_fixture_pending_groom_1/skr_fixture_pending_groom_1-1.pdf",
          mimeType: "application/pdf",
          fileSize: 142000,
          fileIndex: 1,
          uploadedAt: "2026-12-03T12:30:00.000Z",
        },
      ],
      documentCount: 1,
      githubRepository: {
        owner: "yetvast-fixture",
        repo: "YVSApps_Data_VastAlliance",
        branch: "main",
        folderPath: "appData/skr_fixture_pending_groom_1",
      },
      createdAt: "2026-12-03T12:25:00.000Z",
      updatedAt: "2026-12-03T12:30:00.000Z",
    },
    {
      submissionId: "skr_fixture_approved_bride_1",
      uid: "fixture_skr_sub_user_3",
      userDisplayName: "Karthik Nair",
      userEmail: "karthik.nair@example.test",
      selection: "LOOKING_FOR_BRIDE",
      seekerGender: brideMeta.seekerGender,
      seekerIdentity: brideMeta.seekerIdentity,
      candidateGender: brideMeta.candidateGender,
      candidateIdentity: brideMeta.candidateIdentity,
      lookingFor: brideMeta.candidateGender,
      candidateName: "Rhea Krishnan",
      isTestSubmission: false,
      profileStatus: "APPROVED",
      documentPaths: [
        {
          originalFileName: "rhea-biodata.pdf",
          storedFileName: "skr_fixture_approved_bride_1-1.pdf",
          githubPath: "appData/skr_fixture_approved_bride_1/skr_fixture_approved_bride_1-1.pdf",
          mimeType: "application/pdf",
          fileSize: 158000,
          fileIndex: 1,
          uploadedAt: "2026-12-03T11:05:00.000Z",
        },
      ],
      documentCount: 1,
      githubRepository: {
        owner: "yetvast-fixture",
        repo: "YVSApps_Data_VastAlliance",
        branch: "main",
        folderPath: "appData/skr_fixture_approved_bride_1",
      },
      createdAt: "2026-12-03T11:00:00.000Z",
      updatedAt: "2026-12-03T12:00:00.000Z",
      reviewedAt: "2026-12-03T12:00:00.000Z",
      reviewedBy: "Seeded Admin Reviewer",
      reviewRemarks: "Fixture sample: seeker submission verified and published.",
      profileId: linkedApprovedProfile.profileId,
    },
    {
      submissionId: "skr_fixture_rejected_groom_1",
      uid: "fixture_skr_sub_user_4",
      userDisplayName: "Meenakshi Kulkarni",
      userEmail: "meenakshi.kulkarni@example.test",
      selection: "LOOKING_FOR_GROOM",
      seekerGender: groomMeta.seekerGender,
      seekerIdentity: groomMeta.seekerIdentity,
      candidateGender: groomMeta.candidateGender,
      candidateIdentity: groomMeta.candidateIdentity,
      lookingFor: groomMeta.candidateGender,
      candidateName: "Pranav Kulkarni",
      isTestSubmission: false,
      profileStatus: "REJECTED",
      documentPaths: [
        {
          originalFileName: "pranav-blurry.jpg",
          storedFileName: "skr_fixture_rejected_groom_1-1.jpg",
          githubPath: "appData/skr_fixture_rejected_groom_1/skr_fixture_rejected_groom_1-1.jpg",
          mimeType: "image/jpeg",
          fileSize: 45120,
          fileIndex: 1,
          uploadedAt: "2026-12-03T10:05:00.000Z",
        },
      ],
      documentCount: 1,
      createdAt: "2026-12-03T10:00:00.000Z",
      updatedAt: "2026-12-03T10:30:00.000Z",
      reviewedAt: "2026-12-03T10:30:00.000Z",
      reviewedBy: "Seeded Admin Reviewer",
      reviewRemarks: "Fixture sample: uploaded biodata photo was incomplete.",
    },
    {
      submissionId: "skr_fixture_draft_bride_1",
      uid: "fixture_skr_sub_user_5",
      userDisplayName: "Saurabh Sen",
      userEmail: "saurabh.sen@example.test",
      selection: "LOOKING_FOR_BRIDE",
      seekerGender: brideMeta.seekerGender,
      seekerIdentity: brideMeta.seekerIdentity,
      candidateGender: brideMeta.candidateGender,
      candidateIdentity: brideMeta.candidateIdentity,
      lookingFor: brideMeta.candidateGender,
      candidateName: "Dia Sen",
      isTestSubmission: false,
      profileStatus: "DRAFT",
      documentPaths: [],
      documentCount: 0,
      createdAt: "2026-12-03T09:15:00.000Z",
      updatedAt: "2026-12-03T09:15:00.000Z",
    },
  ];

  const adminNotifications: AdminNotification[] = [
    {
      id: "notif_admin_skr_pending_1",
      submissionId: "skr_fixture_pending_bride_1",
      subjectName: "Tanvi Gokhale",
      submittingUserId: "fixture_skr_sub_user_1",
      submittingUserDisplay: "Aditya Gokhale",
      submissionDate: "2026-12-03T13:00:05.000Z",
      preference: "Looking for Bride",
      isRead: false,
      createdAt: "2026-12-03T13:00:05.000Z",
      navLink: "/unitadmin?tab=seeker-submissions&review=skr_fixture_pending_bride_1",
    },
    {
      id: "notif_admin_skr_pending_2",
      submissionId: "skr_fixture_pending_groom_1",
      subjectName: "Arjun Deshpande",
      submittingUserId: "fixture_skr_sub_user_2",
      submittingUserDisplay: "Shruti Deshpande",
      submissionDate: "2026-12-03T12:30:00.000Z",
      preference: "Looking for Groom",
      isRead: false,
      createdAt: "2026-12-03T12:30:00.000Z",
      navLink: "/unitadmin?tab=seeker-submissions&review=skr_fixture_pending_groom_1",
    },
  ];

  const userNotifications: UserNotification[] = [
    {
      id: "notif_user_skr_approved_1",
      userId: "fixture_skr_sub_user_3",
      submissionId: "skr_fixture_approved_bride_1",
      title: "Biodata Submission Approved",
      message: 'Your biodata submission for "Rhea Krishnan" has been verified and published.',
      status: "APPROVED",
      remarks: "Fixture sample: seeker submission verified and published.",
      profileId: linkedApprovedProfile.profileId,
      isRead: false,
      createdAt: "2026-12-03T12:00:00.000Z",
    },
    {
      id: "notif_user_skr_rejected_1",
      userId: "fixture_skr_sub_user_4",
      submissionId: "skr_fixture_rejected_groom_1",
      title: "Biodata Submission Needs Attention",
      message:
        'Your biodata submission for "Pranav Kulkarni" could not be approved. Reason: Fixture sample: uploaded biodata photo was incomplete.',
      status: "REJECTED",
      remarks: "Fixture sample: uploaded biodata photo was incomplete.",
      isRead: false,
      createdAt: "2026-12-03T10:30:00.000Z",
    },
  ];

  return { submissions, linkedApprovedProfile, adminNotifications, userNotifications };
}

function emptyResult(
  module: TestDataModuleId,
  action: "seed" | "cleanup",
  environment: TestDataEnvironmentStatus
): ModuleSeedResult {
  return {
    module,
    moduleTitle: TEST_DATA_MODULES[module].title,
    action,
    environment,
    created: [],
    alreadyPresent: [],
    preserved: [],
    removed: [],
    notPresent: [],
  };
}

export type TestSeedUnitScope = Parameters<typeof getUnitDataPlane>[0];

export class TestSeedService {
  /**
   * Read-only inspection of current fixture presence for a module.
   * Never performs database or storage writes.
   */
  async getModuleStatus(
    moduleId: TestDataModuleId,
    adminUser: VastSessionUser,
    unit?: TestSeedUnitScope
  ): Promise<ModuleTestStatusSnapshot> {
    assertAdmin(adminUser);
    const environment = assertSafeTestDataEnvironment();
    return this.getModuleStatusInternal(moduleId, environment, unit);
  }

  private async getModuleStatusInternal(
    moduleId: TestDataModuleId,
    environment: TestDataEnvironmentStatus,
    unit?: TestSeedUnitScope
  ): Promise<ModuleTestStatusSnapshot> {
    const dataPlane = getUnitDataPlane(unit);
    const items: Array<FixtureItemSummary & { present: boolean }> = [];

    if (moduleId === "profiles") {
      const store = dataPlane.profiles;
      for (const def of buildProfileFixtureDefinitions()) {
        const existing = await store.getProfileById(def.profileId);
        items.push({
          key: def.profileId,
          label: def.name,
          status: def.status,
          detail: `${def.creationSource} · ${def.details.length} details`,
          present: Boolean(existing),
        });
      }
    } else if (moduleId === "seekers") {
      const store = dataPlane.seekers;
      for (const spec of buildSeekerFixtureSpecs()) {
        const existing = await store.getSeekerById(spec.expectedSeekerUniqueId);
        const rec = spec.buildRecord(spec.expectedSeekerUniqueId);
        items.push({
          key: spec.expectedSeekerUniqueId,
          label: rec.fullName,
          status: rec.status,
          detail: `${rec.candidateIdentity} · ${rec.creationSource}`,
          present: Boolean(existing),
        });
      }
    } else if (moduleId === "submissions") {
      const store = dataPlane.submissions;
      const bundle = buildSubmissionFixtureBundle("");
      for (const sub of bundle.submissions) {
        const existing = await store.getSubmissionById(sub.submissionId);
        items.push({
          key: sub.submissionId,
          label: sub.biodata.fullName,
          status: sub.status,
          detail: sub.documentFileName,
          present: Boolean(existing),
        });
      }
    } else if (moduleId === "seeker-submissions") {
      const store = dataPlane.seekerSubmissions;
      const bundle = buildSeekerSubmissionFixtureBundle();
      for (const sub of bundle.submissions) {
        const existing = await store.getSubmissionById(sub.submissionId);
        items.push({
          key: sub.submissionId,
          label: sub.candidateName,
          status: sub.profileStatus,
          detail: `${sub.selection} · ${sub.documentCount} files`,
          present: Boolean(existing),
        });
      }
    } else if (moduleId === "settings") {
      const cfg = await dataPlane.config.getConfig();
      items.push({
        key: "adminContactPhone",
        label: "Admin Contact Phone",
        status: cfg?.adminContactPhone === FIXTURE_ADMIN_CONTACT_PHONE
          ? "FIXTURE_SEEDED"
          : cfg?.adminContactPhone
            ? "CUSTOM_SET"
            : "UNSET",
        detail: cfg?.adminContactPhone || FIXTURE_ADMIN_CONTACT_PHONE,
        present: cfg?.adminContactPhone === FIXTURE_ADMIN_CONTACT_PHONE,
      });
      items.push({
        key: "brideSelectionImage",
        label: "Bride Selection Image",
        status: cfg?.brideSelectionImageUrl === FIXTURE_BRIDE_IMAGE_URL
          ? "FIXTURE_SEEDED"
          : cfg?.brideSelectionImageUrl
            ? "CUSTOM_SET"
            : "UNSET",
        detail: cfg?.brideSelectionImageUrl || FIXTURE_BRIDE_IMAGE_URL,
        present: cfg?.brideSelectionImageUrl === FIXTURE_BRIDE_IMAGE_URL,
      });
      items.push({
        key: "groomSelectionImage",
        label: "Groom Selection Image",
        status: cfg?.groomSelectionImageUrl === FIXTURE_GROOM_IMAGE_URL
          ? "FIXTURE_SEEDED"
          : cfg?.groomSelectionImageUrl
            ? "CUSTOM_SET"
            : "UNSET",
        detail: cfg?.groomSelectionImageUrl || FIXTURE_GROOM_IMAGE_URL,
        present: cfg?.groomSelectionImageUrl === FIXTURE_GROOM_IMAGE_URL,
      });
    }

    return {
      module: moduleId,
      moduleTitle: TEST_DATA_MODULES[moduleId].title,
      environment,
      totalFixtures: items.length,
      presentCount: items.filter((i) => i.present).length,
      items,
    };
  }

  /**
   * UnitAdmin-authenticated module fixture seeding.
   */
  async seedModuleAsAdmin(
    moduleId: TestDataModuleId,
    adminUser: VastSessionUser,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    assertAdmin(adminUser);
    const environment = assertSafeTestDataEnvironment();
    return this.seedModuleInternal(moduleId, environment, adminUser.yvUserId, unit);
  }

  /**
   * UnitAdmin-authenticated scoped cleanup of module fixtures.
   */
  async cleanupModuleAsAdmin(
    moduleId: TestDataModuleId,
    adminUser: VastSessionUser,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    assertAdmin(adminUser);
    const environment = assertSafeTestDataEnvironment();
    return this.cleanupModuleInternal(moduleId, environment, adminUser.yvUserId, unit);
  }

  /**
   * CLI-only entrypoint for initializing/seeding all modules in an isolated test database.
   */
  async seedAllModulesFromCli(unit?: TestSeedUnitScope): Promise<ModuleSeedResult[]> {
    const environment = assertSafeTestDataEnvironment();
    const results: ModuleSeedResult[] = [];
    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      results.push(await this.seedModuleInternal(moduleId, environment, "cli_test_seed", unit));
    }
    return results;
  }

  /**
   * CLI-only entrypoint for seeding a single module in an isolated test database.
   */
  async seedModuleFromCli(
    moduleId: TestDataModuleId,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    const environment = assertSafeTestDataEnvironment();
    return this.seedModuleInternal(moduleId, environment, "cli_test_seed", unit);
  }

  /**
   * CLI-only entrypoint for scoped cleanup of all fixture modules in an isolated test database.
   */
  async cleanupAllModulesFromCli(unit?: TestSeedUnitScope): Promise<ModuleSeedResult[]> {
    const environment = assertSafeTestDataEnvironment();
    const results: ModuleSeedResult[] = [];
    for (const moduleId of TEST_DATA_MODULE_ORDER) {
      results.push(
        await this.cleanupModuleInternal(moduleId, environment, "cli_test_cleanup", unit)
      );
    }
    return results;
  }

  private async seedModuleInternal(
    moduleId: TestDataModuleId,
    environment: TestDataEnvironmentStatus,
    actorId: string,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    const result = emptyResult(moduleId, "seed", environment);
    const dataPlane = getUnitDataPlane(unit);

    if (moduleId === "profiles") {
      const store = dataPlane.profiles;
      for (const fixture of buildProfileFixtureDefinitions()) {
        const existing = await store.getProfileById(fixture.profileId);
        if (existing) {
          result.alreadyPresent.push({
            key: fixture.profileId,
            label: existing.name,
            status: existing.status,
            detail: `${existing.creationSource} · ${existing.details.length} details`,
          });
          continue;
        }
        await store.saveProfile(fixture);
        result.created.push({
          key: fixture.profileId,
          label: fixture.name,
          status: fixture.status,
          detail: `${fixture.creationSource} · ${fixture.details.length} details`,
        });
      }
      return result;
    }

    if (moduleId === "seekers") {
      const store = dataPlane.seekers;
      for (const spec of buildSeekerFixtureSpecs()) {
        const existing = await store.getSeekerById(spec.expectedSeekerUniqueId);
        if (existing) {
          result.alreadyPresent.push({
            key: existing.seekerUniqueId,
            label: existing.fullName,
            status: existing.status,
            detail: `${existing.candidateIdentity} · ${existing.creationSource}`,
          });
          continue;
        }

        const outcome = await store.createSeekerAtomic({
          baseId: spec.expectedSeekerUniqueId,
          nameKeyHash: spec.nameKeyHash,
          normalizedFirstName: spec.normalizedFirstName,
          normalizedSurname: spec.normalizedSurname,
          buildRecord: spec.buildRecord,
        });

        if (outcome.created) {
          result.created.push({
            key: outcome.seeker.seekerUniqueId,
            label: outcome.seeker.fullName,
            status: outcome.seeker.status,
            detail: `${outcome.seeker.candidateIdentity} · ${outcome.seeker.creationSource}`,
          });
        } else if (outcome.duplicateOfSeekerId === spec.expectedSeekerUniqueId) {
          result.alreadyPresent.push({
            key: spec.expectedSeekerUniqueId,
            label: `${spec.firstName} ${spec.surname}`,
            status: "PRESENT",
          });
        } else {
          result.preserved.push({
            key: outcome.duplicateOfSeekerId,
            label: `${spec.firstName} ${spec.surname}`,
            status: "PRESERVED_EXISTING",
            detail: "Skipped because an unrelated seeker record already uses this normalized name.",
          });
        }
      }
      return result;
    }

    if (moduleId === "submissions") {
      const submissionStore = dataPlane.submissions;
      const profileStore = dataPlane.profiles;
      const notificationStore = dataPlane.notifications;

      const existingPending = await submissionStore.getSubmissionById("SUB_FIXTURE_DOC_PENDING_1");
      let pendingStoragePath = existingPending?.documentStoragePath || "";
      if (!existingPending) {
        const storage = getDocumentStorage(unit);
        pendingStoragePath = await storage.saveDocument(
          SAMPLE_PDF_BYTES,
          "vikramaditya-rao-biodata.pdf",
          "application/pdf",
          "fixture_doc_user_vikram"
        );
      }

      const bundle = buildSubmissionFixtureBundle(pendingStoragePath);

      const existingApprovedProfile = await profileStore.getProfileById(
        bundle.linkedApprovedProfile.profileId
      );
      if (!existingApprovedProfile) {
        await profileStore.saveProfile(bundle.linkedApprovedProfile);
      }

      for (const sub of bundle.submissions) {
        const existing = await submissionStore.getSubmissionById(sub.submissionId);
        if (existing) {
          result.alreadyPresent.push({
            key: existing.submissionId,
            label: existing.biodata.fullName,
            status: existing.status,
            detail: existing.documentFileName,
          });
        } else {
          await submissionStore.saveSubmission(sub);
          result.created.push({
            key: sub.submissionId,
            label: sub.biodata.fullName,
            status: sub.status,
            detail: sub.documentFileName,
          });
        }
      }

      for (const notif of bundle.adminNotifications) {
        const hasNotif = await notificationStore.hasNotificationForSubmission(notif.submissionId);
        if (!hasNotif) {
          await notificationStore.saveNotification(notif);
        }
      }
      for (const uNotif of bundle.userNotifications) {
        const existingUserNotifs = await notificationStore.listUserNotifications(uNotif.userId, 50);
        if (!existingUserNotifs.some((n) => n.id === uNotif.id)) {
          await notificationStore.saveUserNotification(uNotif);
        }
      }

      return result;
    }

    if (moduleId === "seeker-submissions") {
      const seekerSubStore = dataPlane.seekerSubmissions;
      const profileStore = dataPlane.profiles;
      const notificationStore = dataPlane.notifications;
      const bundle = buildSeekerSubmissionFixtureBundle();

      const existingApprovedProfile = await profileStore.getProfileById(
        bundle.linkedApprovedProfile.profileId
      );
      if (!existingApprovedProfile) {
        await profileStore.saveProfile(bundle.linkedApprovedProfile);
      }

      for (const sub of bundle.submissions) {
        const existing = await seekerSubStore.getSubmissionById(sub.submissionId);
        if (existing) {
          result.alreadyPresent.push({
            key: existing.submissionId,
            label: existing.candidateName,
            status: existing.profileStatus,
            detail: `${existing.selection} · ${existing.documentCount} files`,
          });
        } else {
          await seekerSubStore.saveSubmission(sub);
          result.created.push({
            key: sub.submissionId,
            label: sub.candidateName,
            status: sub.profileStatus,
            detail: `${sub.selection} · ${sub.documentCount} files`,
          });
        }
      }

      for (const notif of bundle.adminNotifications) {
        const hasNotif = await notificationStore.hasNotificationForSubmission(notif.submissionId);
        if (!hasNotif) {
          await notificationStore.saveNotification(notif);
        }
      }
      for (const uNotif of bundle.userNotifications) {
        const existingUserNotifs = await notificationStore.listUserNotifications(uNotif.userId, 50);
        if (!existingUserNotifs.some((n) => n.id === uNotif.id)) {
          await notificationStore.saveUserNotification(uNotif);
        }
      }

      return result;
    }

    if (moduleId === "settings") {
      const configStore = dataPlane.config;
      const storage = getDocumentStorage(unit);
      const now = new Date().toISOString();
      const current = await configStore.getConfig();
      const unitDisplay =
        unit && "displayName" in unit && typeof unit.displayName === "string"
          ? unit.displayName
          : undefined;
      const resolvedDisplayName = current?.displayName || unitDisplay || "VastAlliance";
      const nextConfig: UnitConfig = {
        ...(current ?? {
          id: "vastalliance_config" as const,
          displayName: resolvedDisplayName,
          updatedAt: now,
        }),
        id: "vastalliance_config",
        displayName: resolvedDisplayName,
        updatedAt: now,
        updatedBy: actorId,
      };
      let changed = false;

      if (!current?.adminContactPhone) {
        nextConfig.adminContactPhone = FIXTURE_ADMIN_CONTACT_PHONE;
        changed = true;
        result.created.push({
          key: "adminContactPhone",
          label: "Admin Contact Phone",
          status: "CREATED",
          detail: FIXTURE_ADMIN_CONTACT_PHONE,
        });
      } else if (current.adminContactPhone === FIXTURE_ADMIN_CONTACT_PHONE) {
        result.alreadyPresent.push({
          key: "adminContactPhone",
          label: "Admin Contact Phone",
          status: "PRESENT",
          detail: FIXTURE_ADMIN_CONTACT_PHONE,
        });
      } else {
        result.preserved.push({
          key: "adminContactPhone",
          label: "Admin Contact Phone",
          status: "PRESERVED_CUSTOM",
          detail: current.adminContactPhone,
        });
      }

      const imageBuffer = Buffer.from(SAMPLE_PNG_BASE64, "base64");

      const brideHasStorage = current?.brideSelectionImageStoragePath
        ? Boolean(await storage.getDocument(current.brideSelectionImageStoragePath))
        : false;
      if (!current?.brideSelectionImageUrl && !current?.brideSelectionImagePath) {
        const storagePath = await storage.saveDocument(
          imageBuffer,
          "fixture-bride-selection.png",
          "image/png",
          "config_fixture"
        );
        nextConfig.brideSelectionImageStoragePath = storagePath;
        nextConfig.brideSelectionImageUrl = FIXTURE_BRIDE_IMAGE_URL;
        changed = true;
        result.created.push({
          key: "brideSelectionImage",
          label: "Bride Selection Image",
          status: "CREATED",
          detail: FIXTURE_BRIDE_IMAGE_URL,
        });
      } else if (current.brideSelectionImageUrl === FIXTURE_BRIDE_IMAGE_URL) {
        if (!brideHasStorage) {
          nextConfig.brideSelectionImageStoragePath = await storage.saveDocument(
            imageBuffer,
            "fixture-bride-selection.png",
            "image/png",
            "config_fixture"
          );
          changed = true;
        }
        result.alreadyPresent.push({
          key: "brideSelectionImage",
          label: "Bride Selection Image",
          status: "PRESENT",
          detail: FIXTURE_BRIDE_IMAGE_URL,
        });
      } else {
        result.preserved.push({
          key: "brideSelectionImage",
          label: "Bride Selection Image",
          status: "PRESERVED_CUSTOM",
          detail: current.brideSelectionImageUrl || current.brideSelectionImagePath,
        });
      }

      const groomHasStorage = current?.groomSelectionImageStoragePath
        ? Boolean(await storage.getDocument(current.groomSelectionImageStoragePath))
        : false;
      if (!current?.groomSelectionImageUrl && !current?.groomSelectionImagePath) {
        const storagePath = await storage.saveDocument(
          imageBuffer,
          "fixture-groom-selection.png",
          "image/png",
          "config_fixture"
        );
        nextConfig.groomSelectionImageStoragePath = storagePath;
        nextConfig.groomSelectionImageUrl = FIXTURE_GROOM_IMAGE_URL;
        changed = true;
        result.created.push({
          key: "groomSelectionImage",
          label: "Groom Selection Image",
          status: "CREATED",
          detail: FIXTURE_GROOM_IMAGE_URL,
        });
      } else if (current.groomSelectionImageUrl === FIXTURE_GROOM_IMAGE_URL) {
        if (!groomHasStorage) {
          nextConfig.groomSelectionImageStoragePath = await storage.saveDocument(
            imageBuffer,
            "fixture-groom-selection.png",
            "image/png",
            "config_fixture"
          );
          changed = true;
        }
        result.alreadyPresent.push({
          key: "groomSelectionImage",
          label: "Groom Selection Image",
          status: "PRESENT",
          detail: FIXTURE_GROOM_IMAGE_URL,
        });
      } else {
        result.preserved.push({
          key: "groomSelectionImage",
          label: "Groom Selection Image",
          status: "PRESERVED_CUSTOM",
          detail: current.groomSelectionImageUrl || current.groomSelectionImagePath,
        });
      }

      if (changed) {
        await configStore.saveConfig(nextConfig);
      }

      return result;
    }

    return result;
  }

  private async cleanupModuleInternal(
    moduleId: TestDataModuleId,
    environment: TestDataEnvironmentStatus,
    actorId: string,
    unit?: TestSeedUnitScope
  ): Promise<ModuleSeedResult> {
    const result = emptyResult(moduleId, "cleanup", environment);
    const dataPlane = getUnitDataPlane(unit);

    if (moduleId === "profiles") {
      const store = dataPlane.profiles;
      for (const fixture of buildProfileFixtureDefinitions()) {
        const exists = await store.checkProfileIdExists(fixture.profileId);
        if (!exists) {
          result.notPresent.push({
            key: fixture.profileId,
            label: fixture.name,
            status: "NOT_PRESENT",
          });
          continue;
        }
        if (store.deleteProfileById) {
          await store.deleteProfileById(fixture.profileId);
        }
        result.removed.push({
          key: fixture.profileId,
          label: fixture.name,
          status: "REMOVED",
        });
      }
      return result;
    }

    if (moduleId === "seekers") {
      const store = dataPlane.seekers;
      for (const spec of buildSeekerFixtureSpecs()) {
        const existing = await store.getSeekerById(spec.expectedSeekerUniqueId);
        if (!existing) {
          result.notPresent.push({
            key: spec.expectedSeekerUniqueId,
            label: `${spec.firstName} ${spec.surname}`,
            status: "NOT_PRESENT",
          });
          continue;
        }
        if (store.deleteSeekerById) {
          await store.deleteSeekerById(spec.expectedSeekerUniqueId, spec.nameKeyHash);
        }
        result.removed.push({
          key: spec.expectedSeekerUniqueId,
          label: existing.fullName,
          status: "REMOVED",
        });
      }
      return result;
    }

    if (moduleId === "submissions") {
      const submissionStore = dataPlane.submissions;
      const profileStore = dataPlane.profiles;
      const notificationStore = dataPlane.notifications;
      const bundle = buildSubmissionFixtureBundle("");

      for (const sub of bundle.submissions) {
        const existing = await submissionStore.getSubmissionById(sub.submissionId);
        if (!existing) {
          result.notPresent.push({
            key: sub.submissionId,
            label: sub.biodata.fullName,
            status: "NOT_PRESENT",
          });
          continue;
        }
        if (submissionStore.deleteSubmissionById) {
          await submissionStore.deleteSubmissionById(sub.submissionId);
        }
        result.removed.push({
          key: sub.submissionId,
          label: existing.biodata.fullName,
          status: "REMOVED",
        });
      }

      if (profileStore.deleteProfileById) {
        await profileStore.deleteProfileById(bundle.linkedApprovedProfile.profileId);
      }
      if (notificationStore.deleteAdminNotificationById) {
        for (const n of bundle.adminNotifications) {
          await notificationStore.deleteAdminNotificationById(n.id);
        }
      }
      if (notificationStore.deleteUserNotificationById) {
        for (const un of bundle.userNotifications) {
          await notificationStore.deleteUserNotificationById(un.id);
        }
      }
      return result;
    }

    if (moduleId === "seeker-submissions") {
      const seekerSubStore = dataPlane.seekerSubmissions;
      const profileStore = dataPlane.profiles;
      const notificationStore = dataPlane.notifications;
      const bundle = buildSeekerSubmissionFixtureBundle();

      for (const sub of bundle.submissions) {
        const existing = await seekerSubStore.getSubmissionById(sub.submissionId);
        if (!existing) {
          result.notPresent.push({
            key: sub.submissionId,
            label: sub.candidateName,
            status: "NOT_PRESENT",
          });
          continue;
        }
        if (seekerSubStore.deleteSubmissionById) {
          await seekerSubStore.deleteSubmissionById(sub.submissionId);
        }
        result.removed.push({
          key: sub.submissionId,
          label: existing.candidateName,
          status: "REMOVED",
        });
      }

      if (profileStore.deleteProfileById) {
        await profileStore.deleteProfileById(bundle.linkedApprovedProfile.profileId);
      }
      if (notificationStore.deleteAdminNotificationById) {
        for (const n of bundle.adminNotifications) {
          await notificationStore.deleteAdminNotificationById(n.id);
        }
      }
      if (notificationStore.deleteUserNotificationById) {
        for (const un of bundle.userNotifications) {
          await notificationStore.deleteUserNotificationById(un.id);
        }
      }
      return result;
    }

    if (moduleId === "settings") {
      const configStore = dataPlane.config;
      const current = await configStore.getConfig();
      if (!current) {
        result.notPresent.push({
          key: "vastalliance_config",
          label: "Unit Settings Config",
          status: "NOT_PRESENT",
        });
        return result;
      }

      const nextConfig: UnitConfig = {
        ...current,
        displayName: current.displayName || "VastAlliance",
        updatedAt: new Date().toISOString(),
        updatedBy: actorId,
      };
      let changed = false;

      if (current.adminContactPhone === FIXTURE_ADMIN_CONTACT_PHONE) {
        delete nextConfig.adminContactPhone;
        changed = true;
        result.removed.push({
          key: "adminContactPhone",
          label: "Admin Contact Phone",
          status: "REMOVED",
        });
      } else if (current.adminContactPhone) {
        result.preserved.push({
          key: "adminContactPhone",
          label: "Admin Contact Phone",
          status: "PRESERVED_CUSTOM",
          detail: current.adminContactPhone,
        });
      } else {
        result.notPresent.push({
          key: "adminContactPhone",
          label: "Admin Contact Phone",
          status: "NOT_PRESENT",
        });
      }

      if (current.brideSelectionImageUrl === FIXTURE_BRIDE_IMAGE_URL) {
        delete nextConfig.brideSelectionImageUrl;
        delete nextConfig.brideSelectionImageStoragePath;
        changed = true;
        result.removed.push({
          key: "brideSelectionImage",
          label: "Bride Selection Image",
          status: "REMOVED",
        });
      } else if (current.brideSelectionImageUrl || current.brideSelectionImagePath) {
        result.preserved.push({
          key: "brideSelectionImage",
          label: "Bride Selection Image",
          status: "PRESERVED_CUSTOM",
        });
      } else {
        result.notPresent.push({
          key: "brideSelectionImage",
          label: "Bride Selection Image",
          status: "NOT_PRESENT",
        });
      }

      if (current.groomSelectionImageUrl === FIXTURE_GROOM_IMAGE_URL) {
        delete nextConfig.groomSelectionImageUrl;
        delete nextConfig.groomSelectionImageStoragePath;
        changed = true;
        result.removed.push({
          key: "groomSelectionImage",
          label: "Groom Selection Image",
          status: "REMOVED",
        });
      } else if (current.groomSelectionImageUrl || current.groomSelectionImagePath) {
        result.preserved.push({
          key: "groomSelectionImage",
          label: "Groom Selection Image",
          status: "PRESERVED_CUSTOM",
        });
      } else {
        result.notPresent.push({
          key: "groomSelectionImage",
          label: "Groom Selection Image",
          status: "NOT_PRESENT",
        });
      }

      if (changed) {
        await configStore.saveConfig(nextConfig);
      }

      return result;
    }

    return result;
  }
}

export const testSeedService = new TestSeedService();
