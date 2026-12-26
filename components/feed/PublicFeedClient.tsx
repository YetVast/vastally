"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Eye, Sparkles } from "lucide-react";
import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import { ProfileViewModal } from "@/components/seeker/ProfileViewModal";
import { LoadingOverlay, useLoadingOverlay } from "@/components/ui/LoadingOverlay";
import { TabSearchBar } from "@/components/ui/TabSearchBar";
import { groupProfileDetailsIntoFourSections } from "@/lib/document-processing/mapping/biodataOrdering";
import { parseBirthYearMonth } from "@/lib/seeker/match-filters";
import { inferProfileTypeFromDetails } from "@/lib/seeker/terminology";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type { PublicProfileItem, PublicProfileListResult } from "@/types/profile";
import styles from "@/app/feed/feed.module.css";

interface PublicFeedClientProps {
  unitSlug?: string;
  unitDisplayName?: string;
  apiBasePath?: string;
}

function mapPublicProfileToCardDto(item: PublicProfileItem): CandidateProfileCardDto {
  const grouped = groupProfileDetailsIntoFourSections(item.name, item.details || []);
  const inferredType = inferProfileTypeFromDetails(item.details);
  const dobRow = (item.details || []).find((d) =>
    /date\s*of\s*birth|birth\s*date/i.test(d.label)
  );
  const parsedYm = parseBirthYearMonth(dobRow?.value);

  return {
    profileId: item.profileId,
    profileType: inferredType === "GROOM" ? "GROOM" : "BRIDE",
    candidateIdentity: inferredType === "GROOM" ? "Groom" : "Bride",
    fullName: item.name,
    dateOfBirth: dobRow?.value || "",
    birthYearMonthDisplay: parsedYm?.display || (dobRow?.value ? dobRow.value : ""),
    birthYearMonthKey: parsedYm?.isoKey || "",
    status: "VERIFIED",
    visibility: "PUBLIC",
    photos: [],
    candidateDetails: grouped.candidateDetails.filter(
      (d) =>
        d.label.trim().toLowerCase() !== "profile type" &&
        d.label.trim().toLowerCase() !== "gender"
    ),
    employment: grouped.employmentDetails.map((e) => ({
      id: e.id,
      designation: e.value ? `${e.label}: ${e.value}` : e.label,
    })),
    familyDetails: grouped.familyDetails,
    education: grouped.educationDetails.map((e) => ({
      id: e.id,
      qualification: e.value ? `${e.label}: ${e.value}` : e.label,
    })),
    contactDetails: grouped.contactDetails,
    contactDetailsVisible: grouped.contactDetails.length > 0,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function PublicFeedClient({
  unitSlug,
  unitDisplayName = "VMV",
  apiBasePath = "/api",
}: PublicFeedClientProps) {
  const { showError } = useLoadingOverlay();
  const resolvedUnitSlug = useMemo(() => {
    if (unitSlug && unitSlug.trim()) return unitSlug.trim().toLowerCase();
    const m = apiBasePath.match(/\/api\/units\/([^/]+)/i);
    return m?.[1] ? decodeURIComponent(m[1]).toLowerCase() : "vastalliance";
  }, [unitSlug, apiBasePath]);
  const shareUnit = useMemo(
    () => ({ unitSlug: resolvedUnitSlug, unitDisplayName }),
    [resolvedUnitSlug, unitDisplayName]
  );
  const [profiles, setProfiles] = useState<PublicProfileItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<PublicProfileItem | null>(null);

  const fetchFeed = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      params.set("page", page.toString());
      params.set("limit", "9");

      const res = await fetch(`${apiBasePath}/feed?${params.toString()}`);
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody?.error || "Unable to load verified profiles.");
      }
      const data: PublicProfileListResult = await res.json();
      setProfiles(data.profiles || []);
      setTotalCount(data.total || 0);
      setTotalPages(data.totalPages || 1);
    } catch (err) {
      showError(
        err instanceof Error ? err.message : "Failed to fetch public feed.",
        "Unable to Load Profiles"
      );
    } finally {
      setLoading(false);
    }
  }, [apiBasePath, search, page, showError]);

  useEffect(() => {
    fetchFeed();
  }, [fetchFeed]);

  const selectedCardDto = useMemo(
    () => (selectedProfile ? mapPublicProfileToCardDto(selectedProfile) : null),
    [selectedProfile]
  );

  return (
    <div className={styles.feedContainer}>
      <div className={styles.headerArea}>
        <h1 className={styles.title}>{unitDisplayName} — Public Profiles Directory</h1>
        <p className={styles.subtitle}>
          Browse UnitAdmin-approved candidate bio-data profiles in {unitDisplayName}. All listings
          are verified before publication.
        </p>
      </div>

      <div style={{ width: "100%", display: "flex", justifyContent: "center" }}>
        <TabSearchBar
          activeQuery={search}
          disabled={loading}
          placeholder="Search by candidate name, occupation, college, or location..."
          ariaLabel="Search public profiles"
          onSubmitSearch={(q) => {
            setSearch(q);
            setPage(1);
          }}
          onClearSearch={() => {
            setSearch("");
            setPage(1);
          }}
          testIdPrefix="feed-search"
        />
      </div>

      {loading ? (
        <LoadingOverlay
          visible={true}
          message={search.trim() ? `Searching profiles for "${search.trim()}"...` : "Loading verified profiles..."}
          mode="inline"
        />
      ) : profiles.length === 0 ? (
        <div className={styles.emptyState}>
          <Sparkles size={32} style={{ margin: "0 auto 1rem auto", opacity: 0.5 }} />
          <h3>No approved profiles found</h3>
          <p>There are currently no verified public profiles matching your search criteria.</p>
        </div>
      ) : (
        <div className={styles.profilesGrid}>
          {profiles.map((p) => {
            const cardProfileType = inferProfileTypeFromDetails(p.details);
            return (
            <div
              key={p.profileId}
              className={styles.profileCard}
              style={{ cursor: "pointer" }}
              onClick={() => setSelectedProfile(p)}
            >
              <div className={styles.cardHeader}>
                <div className={styles.cardIdentity}>
                  {cardProfileType && (
                    <DefaultProfileImage
                      profileType={cardProfileType}
                      subjectName={p.name}
                      className={styles.cardAvatar}
                      imgClassName={styles.cardAvatarImg}
                      loading="lazy"
                      testId="feed-card-default-image"
                    />
                  )}
                  <div className={styles.cardIdentityText}>
                    <h3 className={styles.candidateName}>{p.name}</h3>
                    <span className={styles.profileIdText}>{p.profileId}</span>
                  </div>
                </div>
                <span className={styles.tagVerified}>
                  <CheckCircle2 size={13} /> Verified
                </span>
              </div>

              <div className={styles.detailsList}>
                {p.details.slice(0, 6).map((d) => (
                  <div key={d.id} className={styles.detailRow}>
                    <span className={styles.detailLabel}>{d.label}:</span>
                    <span className={styles.detailValue}>{d.value}</span>
                  </div>
                ))}
              </div>

              <div className={styles.cardFooter}>
                <span>Verified by UnitAdmin</span>
                <button
                  type="button"
                  className={styles.viewProfileButton}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedProfile(p);
                  }}
                >
                  <Eye size={14} /> View Profile
                </button>
              </div>
            </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className={styles.pagination}>
          <span style={{ fontSize: "0.85rem", color: "var(--muted-foreground)" }}>
            Showing {profiles.length} of {totalCount} profiles (Page {page} of {totalPages})
          </span>
          <div className={styles.pageControls}>
            <button
              className={styles.pageButton}
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <button
              className={styles.pageButton}
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* SINGLE Shared Profile View Modal */}
      <ProfileViewModal
        profile={selectedCardDto}
        viewerRole="PUBLIC"
        showContactOption={false}
        showNotesSection={false}
        showStatusBadge={true}
        showLinkageBadge={false}
        shareUnit={shareUnit}
        onClose={() => setSelectedProfile(null)}
      />
    </div>
  );
}
