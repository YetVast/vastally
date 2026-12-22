"use client";

import { useEffect, useState, useCallback } from "react";
import { PublicProfileItem, PublicProfileListResult } from "@/types/profile";
import { groupProfileDetailsIntoFourSections } from "@/lib/document-processing/mapping/biodataOrdering";
import {
  getProfileTerminology,
  inferProfileTypeFromDetails,
} from "@/lib/seeker/terminology";
import { BiodataProfileView } from "@/components/document/BiodataProfileView";
import styles from "@/app/feed/feed.module.css";
import { CheckCircle2, Eye, Search, Sparkles, X } from "lucide-react";

interface PublicFeedClientProps {
  unitDisplayName?: string;
  apiBasePath?: string;
}

export function PublicFeedClient({
  unitDisplayName = "VMV",
  apiBasePath = "/api",
}: PublicFeedClientProps) {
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
      if (res.ok) {
        const data: PublicProfileListResult = await res.json();
        setProfiles(data.profiles || []);
        setTotalCount(data.total || 0);
        setTotalPages(data.totalPages || 1);
      }
    } catch (err) {
      console.error("Failed to fetch public feed:", err);
    } finally {
      setLoading(false);
    }
  }, [apiBasePath, search, page]);

  useEffect(() => {
    fetchFeed();
  }, [fetchFeed]);

  const selectedGrouped = selectedProfile
    ? groupProfileDetailsIntoFourSections(selectedProfile.name, selectedProfile.details || [])
    : null;
  const selectedProfileType = selectedProfile
    ? inferProfileTypeFromDetails(selectedProfile.details)
    : null;
  const selectedTerminology = getProfileTerminology(selectedProfileType);

  return (
    <div className={styles.feedContainer}>
      <div className={styles.headerArea}>
        <h1 className={styles.title}>{unitDisplayName} — Public Profiles Directory</h1>
        <p className={styles.subtitle}>
          Browse UnitAdmin-approved candidate bio-data profiles in {unitDisplayName}. All listings
          are verified before publication.
        </p>
      </div>

      <div className={styles.searchToolbar}>
        <div className={styles.searchBox}>
          <Search size={18} color="var(--muted-foreground)" />
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search by candidate name, occupation, college, or location..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      {loading ? (
        <div className={styles.emptyState}>Loading verified profiles...</div>
      ) : profiles.length === 0 ? (
        <div className={styles.emptyState}>
          <Sparkles size={32} style={{ margin: "0 auto 1rem auto", opacity: 0.5 }} />
          <h3>No approved profiles found</h3>
          <p>There are currently no verified public profiles matching your search criteria.</p>
        </div>
      ) : (
        <div className={styles.profilesGrid}>
          {profiles.map((p) => (
            <div key={p.profileId} className={styles.profileCard}>
              <div className={styles.cardHeader}>
                <div>
                  <h3 className={styles.candidateName}>{p.name}</h3>
                  <span className={styles.profileIdText}>{p.profileId}</span>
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
                  onClick={() => setSelectedProfile(p)}
                >
                  <Eye size={14} /> View Profile
                </button>
              </div>
            </div>
          ))}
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

      {selectedProfile && selectedGrouped && (
        <div className={styles.modalOverlay} onClick={() => setSelectedProfile(null)}>
          <div
            className={styles.modalContent}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Profile for ${selectedProfile.name}`}
          >
            <div className={styles.modalHeader}>
              <span className={styles.profileIdText}>{selectedProfile.profileId}</span>
              <button
                type="button"
                className={styles.modalCloseButton}
                aria-label="Close profile"
                onClick={() => setSelectedProfile(null)}
              >
                <X size={18} />
              </button>
            </div>

            <BiodataProfileView
              name={selectedGrouped.name}
              profileType={selectedProfileType}
              subtitle={selectedTerminology.verifiedProfileTitle}
              candidateDetails={selectedGrouped.candidateDetails}
              employmentRows={selectedGrouped.employmentDetails}
              educationRows={selectedGrouped.educationDetails}
              familyDetails={selectedGrouped.familyDetails}
              contactDetails={selectedGrouped.contactDetails}
              showContactActions={true}
            />
          </div>
        </div>
      )}
    </div>
  );
}
