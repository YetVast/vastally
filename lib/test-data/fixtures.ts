import { format24HourTo12Hour } from "@/lib/document-processing/normalization/dateNormalizer";
import {
  buildInitialSeekerBiodata,
  buildNormalizedSeekerNameKey,
  projectDetailsFromBiodata,
  resolveProfileTypeMetadata,
} from "@/lib/seeker/profile";
import { syntheticProfileId } from "@/lib/test-data/profile-ids";
import type { StructuredBiodata } from "@/types/biodata";
import type { ProfileRecord } from "@/types/profile";
import type { SeekerProfileType, SeekerRecord } from "@/types/seeker";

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

/** Records for the older `profiles` directory, one for each status and origin. */
export function buildProfileFixtures(): ProfileRecord[] {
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

interface SeekerFixture {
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
}

const SEEKER_FIXTURES: SeekerFixture[] = [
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

const BRIDE_BIODATA = {
  birthPlace: "Pune, Maharashtra",
  height: "5 ft 4 in",
  designation: "Senior UX Designer",
  employer: "Studio Veda",
  workLocation: "Bengaluru",
  qualification: "B.Des",
  specialization: "Interaction Design",
  institution: "NID Ahmedabad",
  graduationYear: "2015",
  fatherName: "Prakash Deshpande",
  motherName: "Anjali Deshpande",
  phone: "+91 90000 22001",
  city: "Indiranagar, Bengaluru",
};

const GROOM_BIODATA = {
  birthPlace: "Nagpur, Maharashtra",
  height: "5 ft 11 in",
  designation: "Principal Architect",
  employer: "NorthStar Cloud",
  workLocation: "Hyderabad",
  qualification: "M.Tech",
  specialization: "Distributed Systems",
  institution: "IIT Bombay",
  graduationYear: "2014",
  fatherName: "Rajesh Bhosale",
  motherName: "Vandana Bhosale",
  phone: "+91 90000 22002",
  city: "Jubilee Hills, Hyderabad",
};

const MODERATION_REASONS = {
  VERIFIED: { action: "VERIFY", reason: "Fixture verified seeker profile" },
  IGNORED: { action: "IGNORE", reason: "Fixture ignored sparse seeker profile" },
} as const;

function toSeekerRecord(item: SeekerFixture): SeekerRecord {
  const { profileType, dateOfBirth, timeOfBirth, creationSource, createdAt, status } = item;
  const { candidateIdentity, candidateGender, candidateGenderLabel } =
    resolveProfileTypeMetadata(profileType);
  const name = buildNormalizedSeekerNameKey(item.firstName, item.surname);
  const { fullName } = name;
  const isAdminMade = creationSource === "ADMIN";
  const id = syntheticProfileId(item);
  const biodata = item.populated
    ? buildPopulatedStructuredBiodata({
        ...(profileType === "BRIDE" ? BRIDE_BIODATA : GROOM_BIODATA),
        fullName,
        gender: candidateGenderLabel,
        profileTypeLabel: candidateIdentity,
        dateOfBirth,
        timeOfBirth24: timeOfBirth,
        religionCaste: "Hindu / Deshastha",
        duration: "5+ years",
        email: item.ownerEmail,
      })
    : buildInitialSeekerBiodata({ profileType, fullName, dateOfBirth, timeOfBirth });

  return {
    seekerUniqueId: id,
    profileId: id,
    profileType,
    candidateIdentity,
    candidateGender,
    ...name,
    name: fullName,
    dateOfBirth,
    timeOfBirth,
    birthTime12h: format24HourTo12Hour(timeOfBirth),
    ownerUserId: item.ownerUserId,
    ownerEmail: item.ownerEmail,
    createdBy: isAdminMade ? "VastAlliance Admin" : fullName,
    createdByUserId: isAdminMade ? "fixture_admin_seed" : item.ownerUserId || "fixture_seeker",
    createdByEmail: isAdminMade ? "admin.fixture@example.test" : item.ownerEmail,
    createdByRole: isAdminMade ? "ADMIN" : "MATCH_SEEKER",
    creationSource,
    createdAt,
    updatedAt: createdAt,
    status,
    tags: [
      ...(isAdminMade ? ["Added by Admin"] : []),
      ...(status === "VERIFIED" ? ["Verified by Admin"] : []),
    ],
    moderationHistory:
      status === "NOT_VERIFIED"
        ? []
        : [
            {
              ...MODERATION_REASONS[status],
              actorId: "fixture_admin_seed",
              actorDisplayName: "Seeded Admin Reviewer",
              timestamp: createdAt,
              fromStatus: "NOT_VERIFIED",
              toStatus: status,
            },
          ],
    details: projectDetailsFromBiodata(biodata),
    biodata,
    isDeleted: false,
  };
}

/** Candidates of both kinds, in every status, with full and with nearly empty biodatas. */
export function buildSeekerFixtures(): SeekerRecord[] {
  return SEEKER_FIXTURES.map(toSeekerRecord);
}
