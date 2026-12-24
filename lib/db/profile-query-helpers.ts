import { normalizeModerationStatus } from "@/lib/seeker/status";
import {
  AdminStats,
  ProfileListQuery,
  ProfileListResult,
  ProfileRecord,
  PublicProfileItem,
  PublicProfileListResult,
} from "@/types/profile";

const SENSITIVE_LABELS = new Set([
  "phone",
  "phone no",
  "phone no.",
  "phone number",
  "phone numbers",
  "mobile",
  "mobile no",
  "mobile no.",
  "mobile number",
  "contact",
  "contact no",
  "contact no.",
  "contact number",
  "contact numbers",
  "office contact",
  "work contact",
  "work phone",
  "home phone",
  "home contact",
  "alternate phone",
  "alternate contact",
  "secondary phone",
  "whatsapp",
  "whatsapp no",
  "whatsapp number",
  "email",
  "e-mail",
  "email address",
  "email id",
  "address",
  "full address",
  "residential address",
  "permanent address",
  "present address",
  "current address",
  "home address",
  "tel",
  "telephone",
  "document url",
  "storage path",
]);

export function isSensitiveProfileDetail(d: { label: string; section?: string }): boolean {
  return d.section === "contact" || SENSITIVE_LABELS.has(d.label.toLowerCase());
}

export function projectPublicProfile(profile: ProfileRecord): PublicProfileItem {
  return {
    profileId: profile.profileId,
    name: profile.name,
    details: (profile.details || [])
      .filter((d) => !isSensitiveProfileDetail(d))
      .sort(
        (a, b) =>
          (a.sortOrder ?? Number.MAX_SAFE_INTEGER) - (b.sortOrder ?? Number.MAX_SAFE_INTEGER)
      )
      .map((d) => ({
        id: d.id,
        label: d.label,
        value: d.value,
        ...(d.section ? { section: d.section } : {}),
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
      })),
    tags: [...profile.tags],
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

export function filterAndPaginateProfiles(
  records: ProfileRecord[],
  query: ProfileListQuery
): ProfileListResult {
  let filtered = records.filter(
    (p) => !p.isDeleted && (query.includeTest ? true : !p.isTestProfile)
  );

  if (query.status) {
    filtered = filtered.filter((p) => normalizeModerationStatus(p.status) === query.status);
  }

  if (query.creationSource) {
    const isAdminQuery =
      query.creationSource === "ADMIN" || query.creationSource === "UNIT_ADMIN";
    filtered = filtered.filter((p) =>
      isAdminQuery
        ? p.creationSource === "ADMIN" || p.creationSource === "UNIT_ADMIN"
        : p.creationSource === "MATCH_SEEKER" || p.creationSource === "SEEKER"
    );
  }

  if (query.search && query.search.trim()) {
    const term = query.search.trim().toLowerCase();
    filtered = filtered.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.profileId.toLowerCase().includes(term) ||
        p.details.some(
          (d) => d.value.toLowerCase().includes(term) || d.label.toLowerCase().includes(term)
        )
    );
  }

  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const page = Math.max(1, query.page || 1);
  const limit = Math.max(1, Math.min(100, query.limit || 10));
  const total = filtered.length;
  const totalPages = Math.ceil(total / limit) || 1;
  const startIndex = (page - 1) * limit;

  return {
    profiles: JSON.parse(
      JSON.stringify(
        filtered.slice(startIndex, startIndex + limit).map((p) => ({
          ...p,
          status: normalizeModerationStatus(p.status),
        }))
      )
    ),
    total,
    page,
    limit,
    totalPages,
  };
}

export function filterAndPaginatePublicProfiles(
  records: ProfileRecord[],
  query: { search?: string; page?: number; limit?: number }
): PublicProfileListResult {
  let verified = records.filter(
    (p) => !p.isDeleted && !p.isTestProfile && p.status === "VERIFIED"
  );

  if (query.search && query.search.trim()) {
    const term = query.search.trim().toLowerCase();
    verified = verified.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.profileId.toLowerCase().includes(term) ||
        p.details.some(
          (d) =>
            !isSensitiveProfileDetail(d) &&
            (d.value.toLowerCase().includes(term) || d.label.toLowerCase().includes(term))
        )
    );
  }

  verified.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const page = Math.max(1, query.page || 1);
  const limit = Math.max(1, Math.min(50, query.limit || 12));
  const total = verified.length;
  const totalPages = Math.ceil(total / limit) || 1;
  const startIndex = (page - 1) * limit;

  return {
    profiles: verified.slice(startIndex, startIndex + limit).map(projectPublicProfile),
    total,
    page,
    limit,
    totalPages,
  };
}

export function computeProfileStats(records: ProfileRecord[], includeTest = false): AdminStats {
  const active = records.filter((p) => !p.isDeleted && (includeTest ? true : !p.isTestProfile));
  let pending = 0;
  let verified = 0;
  let ignored = 0;
  let addedByAdmin = 0;
  let addedBySeeker = 0;

  for (const p of active) {
    if (normalizeModerationStatus(p.status) === "NOT_VERIFIED") pending++;
    else if (p.status === "VERIFIED") verified++;
    else if (p.status === "IGNORED") ignored++;

    if (p.creationSource === "ADMIN" || p.creationSource === "UNIT_ADMIN") addedByAdmin++;
    else if (p.creationSource === "MATCH_SEEKER" || p.creationSource === "SEEKER") addedBySeeker++;
  }

  return {
    totalProfiles: active.length,
    pendingProfiles: pending,
    verifiedProfiles: verified,
    ignoredProfiles: ignored,
    addedByAdmin,
    addedBySeeker,
  };
}
