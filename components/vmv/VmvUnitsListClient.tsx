"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Database,
  Loader2,
  Plus,
  RefreshCw,
} from "lucide-react";
import type { GitHubConnectionStatusDto } from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvUnitsListClientProps {
  initialUnits: UnitRecord[];
  initialUnitsError?: string;
  initialGitHubStatus: GitHubConnectionStatusDto;
  githubOauthSuccess?: boolean;
  githubOauthError?: string;
}

function badgeClassForStatus(status: UnitRecord["status"]): string {
  if (status === "ACTIVE") return styles.badgeSuccess;
  if (status === "PENDING_SETUP" || status === "PENDING") return styles.badgeWarning;
  if (status === "SUSPENDED" || status === "REJECTED") return styles.badgeDanger;
  return styles.badgeNeutral;
}

function getAdminErrorHeading(status: GitHubConnectionStatusDto): string {
  const category = status.errorCategory || "";
  if (
    category === "APPLICATION_AUTH_ERROR" ||
    category === "APPLICATION_NOT_APPROVED" ||
    category === "ORIGIN_MISMATCH" ||
    status.errorCode === "MISSING_CLIENT_SECRET" ||
    status.errorCode === "INVALID_CLIENT_CREDENTIALS"
  ) {
    return "Application Configuration Error: ";
  }
  if (
    category === "STORAGE_POLICY_DISABLED" ||
    category === "REPOSITORY_NOT_ASSIGNED" ||
    category === "CAPABILITY_DENIED"
  ) {
    return "Central Storage Policy Error: ";
  }
  if (category === "CENTRAL_PAT_UNAVAILABLE") {
    return "Central Storage Credential Error: ";
  }
  if (status.connectionStatus === "REPO_PUBLIC") {
    return "Central Storage Privacy Error: ";
  }
  return "Central Storage Notice: ";
}

export function VmvUnitsListClient({
  initialUnits,
  initialUnitsError = "",
  initialGitHubStatus,
}: VmvUnitsListClientProps) {
  const [units, setUnits] = useState<UnitRecord[]>(initialUnits);
  const [unitsError, setUnitsError] = useState(initialUnitsError);
  const [isLoadingUnits, setIsLoadingUnits] = useState(false);
  const [resumingUnitId, setResumingUnitId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredUnits = units.filter((unit) => {
    if (statusFilter !== "ALL" && unit.status !== statusFilter) {
      return false;
    }
    if (!normalizedSearch) return true;
    return (
      unit.name.toLowerCase().includes(normalizedSearch) ||
      unit.slug.toLowerCase().includes(normalizedSearch) ||
      unit.unitId.toLowerCase().includes(normalizedSearch) ||
      (unit.unitAdminEmails || []).some((e) => e.toLowerCase().includes(normalizedSearch)) ||
      (unit.unitAdmins || []).some(
        (a) =>
          a.email.toLowerCase().includes(normalizedSearch) ||
          (a.yvUserId || "").toLowerCase().includes(normalizedSearch)
      )
    );
  });

  const [storageStatus, setStorageStatus] =
    useState<GitHubConnectionStatusDto>(initialGitHubStatus);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [sessionRedirectUrl, setSessionRedirectUrl] = useState<string | null>(null);

  const isConnected = storageStatus.connectionStatus === "READY";
  const canInitializeStorage =
    storageStatus.connectionStatus === "REPO_MISSING" &&
    Boolean(storageStatus.policy?.requiredCapabilities.repositoryCreate);

  const handleRefreshUnits = async () => {
    if (isLoadingUnits) return;
    setIsLoadingUnits(true);
    setUnitsError("");
    setActionError("");
    try {
      const res = await fetch("/api/vmv-admin/units", {
        method: "GET",
        cache: "no-store",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && data.sessionRevoked && typeof data.redirectTo === "string") {
          setSessionRedirectUrl(data.redirectTo);
        }
        throw new Error(data.error || `Failed to load units (HTTP ${res.status}).`);
      }
      setSessionRedirectUrl(null);
      setUnits(Array.isArray(data.units) ? data.units : []);
    } catch (err) {
      setUnitsError(
        err instanceof Error ? err.message : "Unable to load units from the server."
      );
    } finally {
      setIsLoadingUnits(false);
    }
  };

  const handleResumeUnitProvisioning = async (unitId: string) => {
    if (resumingUnitId) return;
    setResumingUnitId(unitId);
    setActionError("");
    setActionSuccess("");
    try {
      const res = await fetch(
        `/api/vmv-admin/units/${encodeURIComponent(unitId)}/provision`,
        { method: "POST" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && data.sessionRevoked && typeof data.redirectTo === "string") {
          setSessionRedirectUrl(data.redirectTo);
        }
        throw new Error(data.error || "Failed to resume unit provisioning.");
      }
      setSessionRedirectUrl(null);
      if (data.unit) {
        setUnits((prev) =>
          prev.map((u) => (u.unitId === unitId ? (data.unit as UnitRecord) : u))
        );
      }
      setActionSuccess("Unit provisioning completed and unit is now active.");
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to resume unit provisioning."
      );
      await handleRefreshUnits();
    } finally {
      setResumingUnitId(null);
    }
  };

  const handleInitializeStorage = async () => {
    if (isProvisioning) return;
    setIsProvisioning(true);
    setActionError("");
    setActionSuccess("");
    try {
      const res = await fetch("/api/github/repository/create", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to initialize central storage.");
      }
      if (data.status) {
        setStorageStatus(data.status);
      }
      setActionSuccess("Central storage is connected and ready for all units.");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Failed to initialize central storage.");
    } finally {
      setIsProvisioning(false);
    }
  };

  return (
    <>
      <header className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>Units</h1>
          <p className={styles.subtitle}>
            Create and manage VastMatchesVerse matrimony units and their authorized UnitAdmins.
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void handleRefreshUnits()}
            disabled={isLoadingUnits}
          >
            <RefreshCw size={15} />
            {isLoadingUnits ? "Refreshing..." : "Refresh"}
          </button>
          <Link href="/vmv-admin/editunit" className={styles.primaryBtn}>
            <Plus size={16} />
            Add Unit
          </Link>
        </div>
      </header>

      {actionError && (
        <div className={styles.alertError} role="alert">
          {actionError}
          {sessionRedirectUrl && (
            <div style={{ marginTop: "0.6rem" }}>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href={sessionRedirectUrl} className={styles.primaryBtn}>
                Sign in with YetVastAuth
              </a>
            </div>
          )}
        </div>
      )}

      {actionSuccess && (
        <div className={styles.alertSuccess} role="status">
          {actionSuccess}
        </div>
      )}

      <div className={styles.githubStatusBar} role="status" aria-live="polite">
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", flex: 1 }}>
          <div className={styles.githubStatusMeta}>
            <Database
              size={16}
              color={isConnected ? "var(--success)" : "var(--warning)"}
            />
            {isConnected ? (
              <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                <CheckCircle2 size={12} style={{ marginRight: "0.25rem" }} />
                Central Storage: Connected
              </span>
            ) : (
              <span className={`${styles.badge} ${styles.badgeWarning}`}>
                <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
                Central Storage: Configuration Required
              </span>
            )}
          </div>

          {!isConnected && storageStatus.applicationId && (
            <div style={{ fontSize: "0.8rem", color: "var(--muted-foreground)" }}>
              Application ID:{" "}
              <code className={styles.monoCode}>{storageStatus.applicationId}</code>
            </div>
          )}
        </div>

        {canInitializeStorage && (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleInitializeStorage}
              disabled={isProvisioning}
            >
              {isProvisioning && <Loader2 size={14} />}
              Initialize Central Storage
            </button>
          </div>
        )}
      </div>

      {!isConnected && storageStatus.error && (
        <div className={styles.alertError} role="alert">
          <strong>{getAdminErrorHeading(storageStatus)}</strong>
          {storageStatus.error}
          {storageStatus.remediation && (
            <div style={{ marginTop: "0.35rem", fontSize: "0.85em" }}>
              {storageStatus.remediation}
            </div>
          )}
        </div>
      )}

      {isLoadingUnits ? (
        <section className={styles.card} aria-busy="true">
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <Loader2 size={18} color="var(--muted-foreground)" />
            <p className={styles.emptyText}>Loading units...</p>
          </div>
        </section>
      ) : unitsError ? (
        <section className={styles.card} role="alert">
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div className={styles.alertError}>
              <strong>Unable to Load Units: </strong>
              {unitsError}
              {sessionRedirectUrl && (
                <div style={{ marginTop: "0.6rem" }}>
                  {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                  <a href={sessionRedirectUrl} className={styles.primaryBtn}>
                    Sign in with YetVastAuth
                  </a>
                </div>
              )}
            </div>
            <div>
              <button
                type="button"
                className={styles.secondaryBtn}
                onClick={() => void handleRefreshUnits()}
              >
                <RefreshCw size={14} />
                Retry
              </button>
            </div>
          </div>
        </section>
      ) : units.length === 0 ? (
        <section className={styles.card}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <Building2 size={18} color="var(--muted-foreground)" />
            <p className={styles.emptyText}>
              No matrimony units configured yet. Click Add Unit to create your first unit.
            </p>
          </div>
        </section>
      ) : (
        <section style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }} aria-label="Matrimony units">
          <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="search"
              className={styles.input}
              style={{ flex: "1 1 240px", maxWidth: "380px" }}
              placeholder="Search by name, slug, ID, or UnitAdmin..."
              aria-label="Search units"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <select
              className={styles.input}
              style={{ width: "auto", minWidth: "160px" }}
              aria-label="Filter units by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="PENDING_SETUP">PENDING_SETUP</option>
              <option value="PENDING">PENDING</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
          </div>

          {filteredUnits.length === 0 ? (
            <section className={styles.card}>
              <p className={styles.emptyText}>No units match the current search or status filter.</p>
            </section>
          ) : (
            <div className={styles.unitListGrid}>
              {filteredUnits.map((unit) => {
                const needsResume =
                  unit.status === "PENDING_SETUP" ||
                  unit.dataStoreConfig?.provisioningStatus === "PROVISIONING_PENDING";
                const detailsHref = `/vmv-admin/editunit/${encodeURIComponent(unit.unitId)}`;
                return (
                  <div key={unit.unitId} className={styles.unitCardLink}>
                    <Link
                      href={detailsHref}
                      className={styles.unitCardMain}
                      style={{ textDecoration: "none", color: "inherit", flex: 1 }}
                    >
                      <div className={styles.unitCardTitleRow}>
                        <h2 className={styles.unitCardName}>{unit.name}</h2>
                        <code className={styles.monoCode}>/{unit.slug}</code>
                        <span className={`${styles.badge} ${badgeClassForStatus(unit.status)}`}>
                          {unit.status}
                        </span>
                      </div>
                      <p className={styles.unitCardEmails}>
                        <strong>UnitAdmins:</strong>{" "}
                        {unit.unitAdminEmails && unit.unitAdminEmails.length > 0
                          ? unit.unitAdminEmails.join(", ")
                          : "No UnitAdmin email configured"}
                        {unit.unitAdminPhone ? ` · Phone: ${unit.unitAdminPhone}` : ""}
                      </p>
                      {needsResume && unit.provisioningState?.lastError && (
                        <p style={{ margin: "0.25rem 0 0", fontSize: "0.8rem", color: "var(--danger)" }}>
                          Provisioning pending: {unit.provisioningState.lastError}
                        </p>
                      )}
                    </Link>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      {needsResume && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          disabled={resumingUnitId === unit.unitId}
                          onClick={() => void handleResumeUnitProvisioning(unit.unitId)}
                        >
                          {resumingUnitId === unit.unitId && <Loader2 size={14} />}
                          Resume Provisioning
                        </button>
                      )}
                      <Link href={detailsHref} className={styles.unitCardAction}>
                        Manage Unit <ArrowRight size={15} />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </>
  );
}
