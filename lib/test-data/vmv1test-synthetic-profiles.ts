import { formatBirthDateTimeDisplay } from "@/lib/seeker/match-filters";
import {
  generateSeekerBaseId,
  resolveProfileTypeMetadata,
} from "@/lib/seeker/profile";
import type {
  BiodataDetailEntry,
  EducationEntry,
  EmploymentEntry,
  FamilyDetailEntry,
  StructuredBiodata,
} from "@/types/biodata";
import type { SeekerProfileType, SeekerRecord } from "@/types/seeker";

export const VMV1TEST_DEFAULT_UNIT_SLUG = "vmv1test" as const;
export const VMV1TEST_SEED_BATCH_ID = "vmv1test-synthetic-v1" as const;
export const SYNTHETIC_TEST_DATA_TAG = "SYNTHETIC_TEST_DATA" as const;
export const VMV1TEST_SEED_BATCH_TAG = `SEED_BATCH:${VMV1TEST_SEED_BATCH_ID}` as const;
export const VMV1TEST_IDEMPOTENCY_PREFIX = "vmv_seed_vmv1test_v1_" as const;
export const VMV1TEST_SEED_ACTOR_USER_ID = "seed-script:vmv1test-synthetic-v1" as const;
export const VMV1TEST_SEED_ACTOR_DISPLAY_NAME = "VMV Test Seed Script (Synthetic Data)" as const;

export type SyntheticCompletenessLevel = "FULL" | "PARTIAL" | "MINIMAL";
export type SyntheticOwnerSlot = "owner-a" | "owner-b" | "owner-c" | "owner-d" | "owner-e";
export type SyntheticModerationStatus = "NOT_VERIFIED" | "VERIFIED" | "IGNORED";

export interface ConfiguredTestOwnerAccount {
  yvUserId: string;
  email: string;
  label?: string;
}

export interface SyntheticProfileFixture {
  slot: string; // "p01" .. "p20"
  idempotencyKey: string;
  ownerSlot: SyntheticOwnerSlot;
  defaultSyntheticEmail: string;
  profileType: SeekerProfileType;
  firstName: string;
  surname: string;
  dateOfBirth: string; // YYYY-MM-DD
  timeOfBirth: string; // 24h HH:MM
  targetStatus: SyntheticModerationStatus;
  completeness: SyntheticCompletenessLevel;
  moderationReason?: string;
  biodataInput: {
    birthPlace?: string;
    height?: string;
    complexion?: string;
    maritalStatus?: string;
    religion?: string;
    community?: string;
    motherTongue?: string;
    gotra?: string;
    rashi?: string;
    nakshatra?: string;
    currentCity?: string;
    nativePlace?: string;
    about?: string;
    education?: Array<{
      qualification: string;
      specialization?: string;
      institution?: string;
      graduationYear?: string;
    }>;
    employment?: Array<{
      designation: string;
      employer?: string;
      location?: string;
      duration?: string;
      experienceYears?: string;
    }>;
    family?: Array<{ label: string; value: string; relation?: string }>;
    contact?: Array<{ label: string; value: string }>;
  };
}

/**
 * 20 realistic synthetic Bride/Groom candidate biodata profiles for `vmv1test`:
 * - 10 Brides, 10 Grooms
 * - Statuses: 10 VERIFIED (5B/5G), 7 NOT_VERIFIED (4B/3G), 3 IGNORED (1B/2G)
 * - Completeness: 9 FULL, 6 PARTIAL, 5 MINIMAL
 * - Distributed evenly across 5 distinct owner slots (4 profiles each: 2B + 2G)
 *
 * NOTE: These are purely synthetic candidate biodata records — NOT real people
 * and NOT authenticated Yet Vast Auth identities.
 */
export const VMV1TEST_SYNTHETIC_PROFILES: readonly SyntheticProfileFixture[] = [
  // ── Owner Slot A (2 Brides, 2 Grooms) ──────────────────────────────────────
  {
    slot: "p01",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p01`,
    ownerSlot: "owner-a",
    defaultSyntheticEmail: "vmv1test-synth-owner-a@example.invalid",
    profileType: "BRIDE",
    firstName: "Ananya",
    surname: "Kulkarni",
    dateOfBirth: "1997-03-14",
    timeOfBirth: "06:42",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Pune, Maharashtra",
      height: "5 ft 4 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      community: "Brahmin",
      motherTongue: "Marathi",
      gotra: "Kashyapa",
      rashi: "Vrishabha (Taurus)",
      nakshatra: "Rohini",
      currentCity: "Bengaluru, Karnataka",
      nativePlace: "Pune, Maharashtra",
      about: "Product designer who enjoys classical music, trekking, and weekend baking. Synthetic test profile.",
      education: [
        {
          qualification: "M.Des",
          specialization: "Interaction Design",
          institution: "NID Bengaluru (Synthetic)",
          graduationYear: "2021",
        },
        {
          qualification: "B.Tech",
          specialization: "Computer Science",
          institution: "Pune Institute of Technology (Synthetic)",
          graduationYear: "2019",
        },
      ],
      employment: [
        {
          designation: "Senior Product Designer",
          employer: "Kaveri Digital Labs (Synthetic)",
          location: "Bengaluru",
          duration: "2021 - Present",
          experienceYears: "5 years",
        },
      ],
      family: [
        { label: "Father", value: "Suresh Kulkarni — Retired Bank Manager", relation: "Father" },
        { label: "Mother", value: "Meera Kulkarni — Homemaker", relation: "Mother" },
        { label: "Siblings", value: "1 Younger Brother (Software Engineer)", relation: "Sibling" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-a@example.invalid" },
        { label: "Preferred City", value: "Bengaluru / Pune" },
      ],
    },
  },
  {
    slot: "p02",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p02`,
    ownerSlot: "owner-a",
    defaultSyntheticEmail: "vmv1test-synth-owner-a@example.invalid",
    profileType: "BRIDE",
    firstName: "Kavya",
    surname: "Reddy",
    dateOfBirth: "1999-08-22",
    timeOfBirth: "14:18",
    targetStatus: "NOT_VERIFIED",
    completeness: "PARTIAL",
    biodataInput: {
      birthPlace: "Hyderabad, Telangana",
      height: "5 ft 5 in",
      maritalStatus: "Never Married",
      religion: "Hindu",
      community: "Reddy",
      motherTongue: "Telugu",
      currentCity: "Hyderabad, Telangana",
      education: [
        {
          qualification: "MBA",
          specialization: "Finance",
          institution: "Deccan Business School (Synthetic)",
          graduationYear: "2023",
        },
      ],
      employment: [
        {
          designation: "Financial Analyst",
          employer: "Narmada Capital (Synthetic)",
          location: "Hyderabad",
          experienceYears: "3 years",
        },
      ],
    },
  },
  {
    slot: "p03",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p03`,
    ownerSlot: "owner-a",
    defaultSyntheticEmail: "vmv1test-synth-owner-a@example.invalid",
    profileType: "GROOM",
    firstName: "Rohan",
    surname: "Deshmukh",
    dateOfBirth: "1993-11-05",
    timeOfBirth: "09:15",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Nagpur, Maharashtra",
      height: "5 ft 11 in",
      complexion: "Wheatish",
      maritalStatus: "Never Married",
      religion: "Hindu",
      community: "Maratha",
      motherTongue: "Marathi",
      gotra: "Vasistha",
      rashi: "Karka (Cancer)",
      nakshatra: "Pushya",
      currentCity: "Pune, Maharashtra",
      nativePlace: "Nagpur, Maharashtra",
      about: "Engineering manager focused on cloud infrastructure. Enjoys cycling and reading history. Synthetic test profile.",
      education: [
        {
          qualification: "M.S.",
          specialization: "Distributed Systems",
          institution: "Sahyadri Engineering University (Synthetic)",
          graduationYear: "2018",
        },
      ],
      employment: [
        {
          designation: "Engineering Manager",
          employer: "Indus Cloud Systems (Synthetic)",
          location: "Pune",
          duration: "2020 - Present",
          experienceYears: "8 years",
        },
      ],
      family: [
        { label: "Father", value: "Prakash Deshmukh — Civil Engineer", relation: "Father" },
        { label: "Mother", value: "Sunita Deshmukh — School Principal", relation: "Mother" },
        { label: "Siblings", value: "1 Elder Sister (Married, Architect)", relation: "Sibling" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-a@example.invalid" },
      ],
    },
  },
  {
    slot: "p04",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p04`,
    ownerSlot: "owner-a",
    defaultSyntheticEmail: "vmv1test-synth-owner-a@example.invalid",
    profileType: "GROOM",
    firstName: "Siddharth",
    surname: "Nair",
    dateOfBirth: "1995-02-28",
    timeOfBirth: "21:30",
    targetStatus: "IGNORED",
    completeness: "MINIMAL",
    moderationReason: "Synthetic seed fixture marked IGNORED to verify exclusion from matches.",
    biodataInput: {
      currentCity: "Kochi, Kerala",
      height: "5 ft 10 in",
    },
  },

  // ── Owner Slot B (2 Brides, 2 Grooms) ──────────────────────────────────────
  {
    slot: "p05",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p05`,
    ownerSlot: "owner-b",
    defaultSyntheticEmail: "vmv1test-synth-owner-b@example.invalid",
    profileType: "BRIDE",
    firstName: "Meghna",
    surname: "Iyer",
    dateOfBirth: "1996-05-19",
    timeOfBirth: "05:55",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Chennai, Tamil Nadu",
      height: "5 ft 3 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      community: "Iyer",
      motherTongue: "Tamil",
      gotra: "Bharadwaja",
      rashi: "Mithuna (Gemini)",
      nakshatra: "Mrigashira",
      currentCity: "Chennai, Tamil Nadu",
      nativePlace: "Thanjavur, Tamil Nadu",
      about: "Pediatrician passionate about community healthcare and Carnatic violin. Synthetic test profile.",
      education: [
        {
          qualification: "MD",
          specialization: "Pediatrics",
          institution: "Coromandel Medical College (Synthetic)",
          graduationYear: "2022",
        },
        {
          qualification: "MBBS",
          institution: "Coromandel Medical College (Synthetic)",
          graduationYear: "2019",
        },
      ],
      employment: [
        {
          designation: "Consultant Pediatrician",
          employer: "Marina Children's Hospital (Synthetic)",
          location: "Chennai",
          duration: "2022 - Present",
          experienceYears: "4 years",
        },
      ],
      family: [
        { label: "Father", value: "Venkatesh Iyer — Chartered Accountant", relation: "Father" },
        { label: "Mother", value: "Lakshmi Iyer — Music Teacher", relation: "Mother" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-b@example.invalid" },
      ],
    },
  },
  {
    slot: "p06",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p06`,
    ownerSlot: "owner-b",
    defaultSyntheticEmail: "vmv1test-synth-owner-b@example.invalid",
    profileType: "BRIDE",
    firstName: "Priyanka",
    surname: "Sharma",
    dateOfBirth: "2000-12-03",
    timeOfBirth: "11:08",
    targetStatus: "NOT_VERIFIED",
    completeness: "MINIMAL",
    biodataInput: {
      currentCity: "Jaipur, Rajasthan",
      maritalStatus: "Never Married",
    },
  },
  {
    slot: "p07",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p07`,
    ownerSlot: "owner-b",
    defaultSyntheticEmail: "vmv1test-synth-owner-b@example.invalid",
    profileType: "GROOM",
    firstName: "Vikram",
    surname: "Rao",
    dateOfBirth: "1992-07-11",
    timeOfBirth: "07:25",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Mysuru, Karnataka",
      height: "6 ft 0 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      community: "Madhwa Brahmin",
      motherTongue: "Kannada",
      gotra: "Atri",
      rashi: "Simha (Leo)",
      nakshatra: "Magha",
      currentCity: "Bengaluru, Karnataka",
      nativePlace: "Mysuru, Karnataka",
      about: "Staff data engineer who loves photography and badminton. Synthetic test profile.",
      education: [
        {
          qualification: "B.E.",
          specialization: "Information Science",
          institution: "Chamundi Institute of Engineering (Synthetic)",
          graduationYear: "2014",
        },
      ],
      employment: [
        {
          designation: "Staff Data Engineer",
          employer: "Tungabhadra Analytics (Synthetic)",
          location: "Bengaluru",
          duration: "2019 - Present",
          experienceYears: "10 years",
        },
      ],
      family: [
        { label: "Father", value: "Raghavendra Rao — Professor", relation: "Father" },
        { label: "Mother", value: "Padma Rao — Homemaker", relation: "Mother" },
        { label: "Siblings", value: "1 Younger Sister (Biotech Researcher)", relation: "Sibling" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-b@example.invalid" },
      ],
    },
  },
  {
    slot: "p08",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p08`,
    ownerSlot: "owner-b",
    defaultSyntheticEmail: "vmv1test-synth-owner-b@example.invalid",
    profileType: "GROOM",
    firstName: "Arjun",
    surname: "Menon",
    dateOfBirth: "1996-09-29",
    timeOfBirth: "18:40",
    targetStatus: "NOT_VERIFIED",
    completeness: "PARTIAL",
    biodataInput: {
      birthPlace: "Thrissur, Kerala",
      height: "5 ft 9 in",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Malayalam",
      currentCity: "Mumbai, Maharashtra",
      education: [
        {
          qualification: "B.Arch",
          institution: "Malabar School of Architecture (Synthetic)",
          graduationYear: "2019",
        },
      ],
      employment: [
        {
          designation: "Lead Architect",
          employer: "Konkan Urban Studio (Synthetic)",
          location: "Mumbai",
          experienceYears: "6 years",
        },
      ],
    },
  },

  // ── Owner Slot C (2 Brides, 2 Grooms) ──────────────────────────────────────
  {
    slot: "p09",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p09`,
    ownerSlot: "owner-c",
    defaultSyntheticEmail: "vmv1test-synth-owner-c@example.invalid",
    profileType: "BRIDE",
    firstName: "Divya",
    surname: "Choudhary",
    dateOfBirth: "1998-01-27",
    timeOfBirth: "08:05",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Udaipur, Rajasthan",
      height: "5 ft 6 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Hindi",
      currentCity: "Gurugram, Haryana",
      nativePlace: "Udaipur, Rajasthan",
      about: "Chartered accountant working in corporate advisory. Enjoys travel and literature. Synthetic test profile.",
      education: [
        {
          qualification: "CA",
          institution: "Institute of Chartered Accountants (Synthetic)",
          graduationYear: "2021",
        },
        {
          qualification: "B.Com (Hons)",
          institution: "Aravalli Commerce College (Synthetic)",
          graduationYear: "2018",
        },
      ],
      employment: [
        {
          designation: "Senior Manager - Advisory",
          employer: "Yamuna Assurance Partners (Synthetic)",
          location: "Gurugram",
          duration: "2021 - Present",
          experienceYears: "5 years",
        },
      ],
      family: [
        { label: "Father", value: "Mahesh Choudhary — Businessman", relation: "Father" },
        { label: "Mother", value: "Rekha Choudhary — Homemaker", relation: "Mother" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-c@example.invalid" },
      ],
    },
  },
  {
    slot: "p10",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p10`,
    ownerSlot: "owner-c",
    defaultSyntheticEmail: "vmv1test-synth-owner-c@example.invalid",
    profileType: "BRIDE",
    firstName: "Neha",
    surname: "Joshi",
    dateOfBirth: "1995-10-16",
    timeOfBirth: "16:22",
    targetStatus: "IGNORED",
    completeness: "PARTIAL",
    moderationReason: "Synthetic seed fixture marked IGNORED to verify exclusion from matches.",
    biodataInput: {
      birthPlace: "Indore, Madhya Pradesh",
      height: "5 ft 2 in",
      maritalStatus: "Never Married",
      motherTongue: "Hindi",
      currentCity: "Bhopal, Madhya Pradesh",
      education: [
        {
          qualification: "M.Sc",
          specialization: "Biotechnology",
          institution: "Vindhya Science University (Synthetic)",
          graduationYear: "2018",
        },
      ],
    },
  },
  {
    slot: "p11",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p11`,
    ownerSlot: "owner-c",
    defaultSyntheticEmail: "vmv1test-synth-owner-c@example.invalid",
    profileType: "GROOM",
    firstName: "Karthik",
    surname: "Subramanian",
    dateOfBirth: "1994-04-09",
    timeOfBirth: "04:50",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Coimbatore, Tamil Nadu",
      height: "5 ft 10 in",
      complexion: "Wheatish",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Tamil",
      gotra: "Kaundinya",
      rashi: "Kanya (Virgo)",
      nakshatra: "Hasta",
      currentCity: "Hyderabad, Telangana",
      nativePlace: "Coimbatore, Tamil Nadu",
      about: "Robotics systems engineer who enjoys hiking and chess. Synthetic test profile.",
      education: [
        {
          qualification: "M.Tech",
          specialization: "Robotics & Control",
          institution: "Nilgiri Institute of Technology (Synthetic)",
          graduationYear: "2018",
        },
      ],
      employment: [
        {
          designation: "Principal Robotics Engineer",
          employer: "Krishna Automation (Synthetic)",
          location: "Hyderabad",
          duration: "2018 - Present",
          experienceYears: "8 years",
        },
      ],
      family: [
        { label: "Father", value: "S. Subramanian — Textile Consultant", relation: "Father" },
        { label: "Mother", value: "Gayathri Subramanian — Homemaker", relation: "Mother" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-c@example.invalid" },
      ],
    },
  },
  {
    slot: "p12",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p12`,
    ownerSlot: "owner-c",
    defaultSyntheticEmail: "vmv1test-synth-owner-c@example.invalid",
    profileType: "GROOM",
    firstName: "Nikhil",
    surname: "Patel",
    dateOfBirth: "1997-06-30",
    timeOfBirth: "12:12",
    targetStatus: "NOT_VERIFIED",
    completeness: "MINIMAL",
    biodataInput: {
      currentCity: "Ahmedabad, Gujarat",
      motherTongue: "Gujarati",
    },
  },

  // ── Owner Slot D (2 Brides, 2 Grooms) ──────────────────────────────────────
  {
    slot: "p13",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p13`,
    ownerSlot: "owner-d",
    defaultSyntheticEmail: "vmv1test-synth-owner-d@example.invalid",
    profileType: "BRIDE",
    firstName: "Sneha",
    surname: "Banerjee",
    dateOfBirth: "1997-09-08",
    timeOfBirth: "19:05",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Kolkata, West Bengal",
      height: "5 ft 4 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Bengali",
      gotra: "Sandilya",
      currentCity: "Bengaluru, Karnataka",
      nativePlace: "Kolkata, West Bengal",
      about: "Research scientist specializing in NLP. Enjoys painting and indie cinema. Synthetic test profile.",
      education: [
        {
          qualification: "Ph.D.",
          specialization: "Computational Linguistics",
          institution: "Hooghly Research Institute (Synthetic)",
          graduationYear: "2024",
        },
      ],
      employment: [
        {
          designation: "Applied Scientist",
          employer: "Brahmaputra AI Labs (Synthetic)",
          location: "Bengaluru",
          duration: "2024 - Present",
          experienceYears: "2 years",
        },
      ],
      family: [
        { label: "Father", value: "Subrata Banerjee — Advocate", relation: "Father" },
        { label: "Mother", value: "Anindita Banerjee — Lecturer", relation: "Mother" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-d@example.invalid" },
      ],
    },
  },
  {
    slot: "p14",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p14`,
    ownerSlot: "owner-d",
    defaultSyntheticEmail: "vmv1test-synth-owner-d@example.invalid",
    profileType: "BRIDE",
    firstName: "Shruti",
    surname: "Verma",
    dateOfBirth: "2001-04-17",
    timeOfBirth: "10:33",
    targetStatus: "NOT_VERIFIED",
    completeness: "PARTIAL",
    biodataInput: {
      birthPlace: "Lucknow, Uttar Pradesh",
      height: "5 ft 3 in",
      maritalStatus: "Never Married",
      motherTongue: "Hindi",
      currentCity: "Noida, Uttar Pradesh",
      education: [
        {
          qualification: "B.Tech",
          specialization: "Electronics & Communication",
          institution: "Gomti Technical University (Synthetic)",
          graduationYear: "2023",
        },
      ],
      employment: [
        {
          designation: "Software Engineer",
          employer: "Saraswati FinTech (Synthetic)",
          location: "Noida",
          experienceYears: "3 years",
        },
      ],
    },
  },
  {
    slot: "p15",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p15`,
    ownerSlot: "owner-d",
    defaultSyntheticEmail: "vmv1test-synth-owner-d@example.invalid",
    profileType: "GROOM",
    firstName: "Aditya",
    surname: "Gupta",
    dateOfBirth: "1991-12-20",
    timeOfBirth: "03:48",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "New Delhi",
      height: "5 ft 10 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Hindi",
      currentCity: "Mumbai, Maharashtra",
      nativePlace: "New Delhi",
      about: "Investment banker who enjoys marathon running and cooking regional cuisines. Synthetic test profile.",
      education: [
        {
          qualification: "MBA",
          specialization: "Strategy & Finance",
          institution: "Indraprastha Management School (Synthetic)",
          graduationYear: "2017",
        },
      ],
      employment: [
        {
          designation: "Vice President - Corporate Finance",
          employer: "Godavari Merchant Bank (Synthetic)",
          location: "Mumbai",
          duration: "2019 - Present",
          experienceYears: "9 years",
        },
      ],
      family: [
        { label: "Father", value: "Rajesh Gupta — Senior Physician", relation: "Father" },
        { label: "Mother", value: "Kavita Gupta — Dentist", relation: "Mother" },
        { label: "Siblings", value: "1 Younger Brother (Architect)", relation: "Sibling" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-d@example.invalid" },
      ],
    },
  },
  {
    slot: "p16",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p16`,
    ownerSlot: "owner-d",
    defaultSyntheticEmail: "vmv1test-synth-owner-d@example.invalid",
    profileType: "GROOM",
    firstName: "Pranav",
    surname: "Kamble",
    dateOfBirth: "1998-05-04",
    timeOfBirth: "15:20",
    targetStatus: "IGNORED",
    completeness: "MINIMAL",
    moderationReason: "Synthetic seed fixture marked IGNORED to verify exclusion from matches.",
    biodataInput: {
      currentCity: "Nashik, Maharashtra",
      height: "5 ft 8 in",
    },
  },

  // ── Owner Slot E (2 Brides, 2 Grooms) ──────────────────────────────────────
  {
    slot: "p17",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p17`,
    ownerSlot: "owner-e",
    defaultSyntheticEmail: "vmv1test-synth-owner-e@example.invalid",
    profileType: "BRIDE",
    firstName: "Harshita",
    surname: "Gowda",
    dateOfBirth: "1998-07-13",
    timeOfBirth: "22:10",
    targetStatus: "VERIFIED",
    completeness: "PARTIAL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Hassan, Karnataka",
      height: "5 ft 4 in",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Kannada",
      currentCity: "Bengaluru, Karnataka",
      education: [
        {
          qualification: "B.Pharm",
          institution: "Western Ghats Pharmacy College (Synthetic)",
          graduationYear: "2020",
        },
      ],
      employment: [
        {
          designation: "Clinical Research Associate",
          employer: "Kaveri BioSciences (Synthetic)",
          location: "Bengaluru",
          experienceYears: "4 years",
        },
      ],
    },
  },
  {
    slot: "p18",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p18`,
    ownerSlot: "owner-e",
    defaultSyntheticEmail: "vmv1test-synth-owner-e@example.invalid",
    profileType: "BRIDE",
    firstName: "Riya",
    surname: "Malhotra",
    dateOfBirth: "2002-02-11",
    timeOfBirth: "07:05",
    targetStatus: "NOT_VERIFIED",
    completeness: "MINIMAL",
    biodataInput: {
      currentCity: "Chandigarh",
      motherTongue: "Punjabi",
    },
  },
  {
    slot: "p19",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p19`,
    ownerSlot: "owner-e",
    defaultSyntheticEmail: "vmv1test-synth-owner-e@example.invalid",
    profileType: "GROOM",
    firstName: "Varun",
    surname: "Bhatt",
    dateOfBirth: "1993-08-01",
    timeOfBirth: "13:55",
    targetStatus: "VERIFIED",
    completeness: "FULL",
    moderationReason: "Synthetic seed fixture marked VERIFIED for testing.",
    biodataInput: {
      birthPlace: "Dehradun, Uttarakhand",
      height: "6 ft 1 in",
      complexion: "Fair",
      maritalStatus: "Never Married",
      religion: "Hindu",
      community: "Brahmin",
      motherTongue: "Hindi",
      gotra: "Gautama",
      rashi: "Makara (Capricorn)",
      nakshatra: "Shravana",
      currentCity: "Bengaluru, Karnataka",
      nativePlace: "Dehradun, Uttarakhand",
      about: "Staff security engineer focused on cloud trust. Loves mountaineering and acoustic guitar. Synthetic test profile.",
      education: [
        {
          qualification: "B.Tech",
          specialization: "Computer Science",
          institution: "Alaknanda Engineering College (Synthetic)",
          graduationYear: "2015",
        },
      ],
      employment: [
        {
          designation: "Staff Security Engineer",
          employer: "Shivalik Cyber Defense (Synthetic)",
          location: "Bengaluru",
          duration: "2020 - Present",
          experienceYears: "9 years",
        },
      ],
      family: [
        { label: "Father", value: "Harish Bhatt — Retired Army Officer", relation: "Father" },
        { label: "Mother", value: "Shobha Bhatt — Educator", relation: "Mother" },
      ],
      contact: [
        { label: "Contact Note", value: "Synthetic test record — do not call" },
        { label: "Test Reference Email", value: "vmv1test-synth-owner-e@example.invalid" },
      ],
    },
  },
  {
    slot: "p20",
    idempotencyKey: `${VMV1TEST_IDEMPOTENCY_PREFIX}p20`,
    ownerSlot: "owner-e",
    defaultSyntheticEmail: "vmv1test-synth-owner-e@example.invalid",
    profileType: "GROOM",
    firstName: "Manish",
    surname: "Tiwari",
    dateOfBirth: "1999-03-25",
    timeOfBirth: "17:44",
    targetStatus: "NOT_VERIFIED",
    completeness: "PARTIAL",
    biodataInput: {
      birthPlace: "Varanasi, Uttar Pradesh",
      height: "5 ft 9 in",
      maritalStatus: "Never Married",
      religion: "Hindu",
      motherTongue: "Hindi",
      currentCity: "Pune, Maharashtra",
      education: [
        {
          qualification: "B.Tech",
          specialization: "Mechanical Engineering",
          institution: "Kashi Engineering Institute (Synthetic)",
          graduationYear: "2021",
        },
      ],
      employment: [
        {
          designation: "Automotive Design Engineer",
          employer: "Deccan Motors (Synthetic)",
          location: "Pune",
          experienceYears: "4 years",
        },
      ],
    },
  },
];

/**
 * Computes the deterministic expected `seekerUniqueId` base matching `lib/seeker/profile.ts`.
 */
export function getExpectedBaseSeekerId(fixture: SyntheticProfileFixture): string {
  return generateSeekerBaseId(
    fixture.firstName,
    fixture.surname,
    fixture.dateOfBirth,
    fixture.timeOfBirth
  );
}

/**
 * Builds a complete `StructuredBiodata` payload compatible with `seekerService.updateSeekerBiodata`
 * and `validateBiodata`, clearly marking provenance as synthetic test data.
 */
export function buildSyntheticBiodata(
  fixture: SyntheticProfileFixture,
  seekerUniqueId: string
): StructuredBiodata {
  const meta = resolveProfileTypeMetadata(fixture.profileType);
  const fullName = `${fixture.firstName} ${fixture.surname}`;
  const formattedBirth = formatBirthDateTimeDisplay(
    fixture.dateOfBirth,
    fixture.timeOfBirth
  );

  const candidateDetails: BiodataDetailEntry[] = [
    {
      id: `profile-type-${seekerUniqueId}`,
      label: "Profile Type",
      value: meta.candidateIdentity,
      sourceOrder: 1,
      sortOrder: 1,
      fieldKind: "text",
    },
    {
      id: `birth-datetime-${seekerUniqueId}`,
      label: "Date & Time of Birth",
      value: formattedBirth,
      sourceOrder: 2,
      sortOrder: 2,
      fieldKind: "date_time",
      dateValue: fixture.dateOfBirth,
      timeValue: fixture.timeOfBirth,
    },
  ];

  const b = fixture.biodataInput;
  const extraPairs: Array<[string, string | undefined]> = [
    ["Height", b.height],
    ["Complexion", b.complexion],
    ["Marital Status", b.maritalStatus],
    ["Religion", b.religion],
    ["Community", b.community],
    ["Mother Tongue", b.motherTongue],
    ["Birth Place", b.birthPlace],
    ["Gotra", b.gotra],
    ["Rashi", b.rashi],
    ["Nakshatra", b.nakshatra],
    ["Current City", b.currentCity],
    ["Native Place", b.nativePlace],
    ["About", b.about],
    ["Test Data Notice", "Synthetic development profile — not a real person"],
  ];

  let nextOrder = 3;
  for (const [label, value] of extraPairs) {
    if (!value) continue;
    candidateDetails.push({
      id: `cd-${fixture.slot}-${nextOrder}`,
      label,
      value,
      sourceOrder: nextOrder,
      sortOrder: nextOrder,
      fieldKind: "text",
    });
    nextOrder += 1;
  }

  const education: EducationEntry[] = (b.education || []).map((e, idx) => ({
    id: `edu-${fixture.slot}-${idx + 1}`,
    qualification: e.qualification,
    ...(e.specialization ? { specialization: e.specialization } : {}),
    ...(e.institution ? { institution: e.institution } : {}),
    ...(e.graduationYear ? { graduationYear: e.graduationYear } : {}),
    sourceOrder: idx + 1,
    sortOrder: idx + 1,
  }));

  const employment: EmploymentEntry[] = (b.employment || []).map((emp, idx) => ({
    id: `emp-${fixture.slot}-${idx + 1}`,
    designation: emp.designation,
    ...(emp.employer ? { employer: emp.employer } : {}),
    ...(emp.location ? { location: emp.location } : {}),
    ...(emp.duration ? { duration: emp.duration } : {}),
    ...(emp.experienceYears ? { experienceYears: emp.experienceYears } : {}),
    sourceOrder: idx + 1,
    sortOrder: idx + 1,
  }));

  const familyDetails: FamilyDetailEntry[] = (b.family || []).map((f, idx) => ({
    id: `fam-${fixture.slot}-${idx + 1}`,
    label: f.label,
    value: f.value,
    ...(f.relation ? { relation: f.relation } : {}),
    sourceOrder: idx + 1,
    sortOrder: idx + 1,
  }));

  const contactDetails: BiodataDetailEntry[] = (b.contact || []).map((c, idx) => ({
    id: `con-${fixture.slot}-${idx + 1}`,
    label: c.label,
    value: c.value,
    sourceOrder: idx + 1,
    sortOrder: idx + 1,
    fieldKind: "text",
  }));

  return {
    fullName,
    candidateNameLabel: `${meta.candidateIdentity} Name`,
    candidateNames: [fullName],
    personalInfo: {
      fullName,
    },
    candidateDetails,
    education,
    employment,
    familyDetails,
    contactDetails,
    provenance: {
      fullName: {
        field: "fullName",
        sourceLabel: `${meta.candidateIdentity} Name`,
        sourceText: fullName,
        status: "user_entered",
        confidence: "high",
        isAmbiguous: false,
        confidenceBasis: `Synthetic fixture ${fixture.slot} (${VMV1TEST_SEED_BATCH_ID})`,
      },
      syntheticSeed: {
        field: "syntheticSeed",
        sourceLabel: "Synthetic Test Seed",
        sourceText: VMV1TEST_SEED_BATCH_ID,
        status: "user_entered",
        confidence: "high",
        isAmbiguous: false,
        confidenceBasis:
          "Development-only synthetic test profile generated by scripts/seed-vmv-test-data.mjs",
      },
    },
    rawExtractedText: "",
  };
}

/**
 * Parses explicitly configured existing test owner accounts from either JSON array:
 *   `[{"yvUserId":"uid1","email":"test1@example.com"}]`
 * or comma-separated `yvUserId:email` pairs:
 *   `uid1:test1@example.com,uid2:test2@example.com`
 *
 * Returns an empty array if unset. Never fabricates Yet Vast Auth identities.
 */
export function parseConfiguredTestOwners(
  rawValue?: string | null
): ConfiguredTestOwnerAccount[] {
  const trimmed = (rawValue || "").trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error("VMV_TEST_OWNER_ACCOUNTS JSON must be an array of { yvUserId, email } objects.");
    }
    return parsed.map((entry, idx) => {
      if (!entry || typeof entry !== "object") {
        throw new Error(`Invalid test owner entry at index ${idx}.`);
      }
      const obj = entry as { yvUserId?: unknown; email?: unknown; label?: unknown };
      const yvUserId = typeof obj.yvUserId === "string" ? obj.yvUserId.trim() : "";
      const email = typeof obj.email === "string" ? obj.email.trim().toLowerCase() : "";
      if (!yvUserId || !email || !email.includes("@")) {
        throw new Error(
          `Test owner entry at index ${idx} requires valid non-empty "yvUserId" and "email".`
        );
      }
      return {
        yvUserId,
        email,
        ...(typeof obj.label === "string" && obj.label.trim() ? { label: obj.label.trim() } : {}),
      };
    });
  }

  return trimmed
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, idx) => {
      const colonIdx = part.indexOf(":");
      if (colonIdx <= 0) {
        throw new Error(
          `Invalid owner pair "${part}" at index ${idx}. Expected "yvUserId:email" or JSON array.`
        );
      }
      const yvUserId = part.slice(0, colonIdx).trim();
      const email = part.slice(colonIdx + 1).trim().toLowerCase();
      if (!yvUserId || !email || !email.includes("@")) {
        throw new Error(
          `Invalid owner pair "${part}" at index ${idx}. Both yvUserId and email are required.`
        );
      }
      return { yvUserId, email };
    });
}

const OWNER_SLOT_INDEX: Record<SyntheticOwnerSlot, number> = {
  "owner-a": 0,
  "owner-b": 1,
  "owner-c": 2,
  "owner-d": 3,
  "owner-e": 4,
};

/**
 * Resolves owner assignment for a fixture.
 * - If real existing test owner accounts were explicitly supplied, assigns round-robin.
 * - Otherwise leaves `ownerUserId: null` and uses the non-routable `.invalid` marker email.
 */
export function resolveFixtureOwner(
  fixture: SyntheticProfileFixture,
  configuredOwners: readonly ConfiguredTestOwnerAccount[]
): { ownerUserId: string | null; ownerEmail: string; ownerKind: "CONFIGURED_TEST_ACCOUNT" | "UNLINKED_SYNTHETIC" } {
  if (configuredOwners.length > 0) {
    const slotIdx = OWNER_SLOT_INDEX[fixture.ownerSlot] ?? 0;
    const picked = configuredOwners[slotIdx % configuredOwners.length]!;
    return {
      ownerUserId: picked.yvUserId,
      ownerEmail: picked.email,
      ownerKind: "CONFIGURED_TEST_ACCOUNT",
    };
  }
  return {
    ownerUserId: null,
    ownerEmail: fixture.defaultSyntheticEmail,
    ownerKind: "UNLINKED_SYNTHETIC",
  };
}

/**
 * Strict safety predicate identifying ONLY records created by this exact seed script
 * inside the target unit. Used by cleanup and idempotency checks so real user records
 * can NEVER be overwritten or deleted.
 */
export function isOwnedByVmv1TestSeed(
  record: Pick<SeekerRecord, "unitId" | "unitSlug" | "tags" | "idempotencyKey">,
  expectedUnitId: string,
  expectedUnitSlug: string = VMV1TEST_DEFAULT_UNIT_SLUG
): boolean {
  if (record.unitId !== expectedUnitId) return false;
  if (record.unitSlug && record.unitSlug.toLowerCase() !== expectedUnitSlug.toLowerCase()) {
    return false;
  }
  const tags = Array.isArray(record.tags) ? record.tags : [];
  const hasSyntheticTag = tags.includes(SYNTHETIC_TEST_DATA_TAG);
  const hasBatchTag = tags.includes(VMV1TEST_SEED_BATCH_TAG);
  const hasIdemPrefix =
    typeof record.idempotencyKey === "string" &&
    record.idempotencyKey.startsWith(VMV1TEST_IDEMPOTENCY_PREFIX);
  return hasSyntheticTag && hasBatchTag && hasIdemPrefix;
}
