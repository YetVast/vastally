"use client";

import { useMemo, useState } from "react";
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
import type { UnitRecord, UnitStatus } from "@/types/vmv";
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
  if (status === "PENDING_SETUP") return styles.badgeWarning;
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
  const [statusFilter, setStatusFilter] = useState<"ALL" | UnitStatus>("ALL");

  const [storageStatus, setStorageStatus] =
    useState<GitHubConnectionStatusDto>(initialGitHubStatus);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");

  const isConnected = storageStatus.connectionStatus === "READY";
  const canInitializeStorage =
    storageStatus.connectionStatus === "REPO_MISSING" &&
    Boolean(storageStatus.policy?.requiredCapabilities.repositoryCreate);

  const filteredUnits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return units.filter((unit) => {
      if (statusFilter !== "ALL" && unit.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const inName = unit.name.toLowerCase().includes(q);
      const inSlug = unit.slug.toLowerCase().includes(q);
      const inId = unit.unitId.toLowerCase().includes(q);
      const inEmails = (unit.unitAdminEmails || []).some((e) => e.toLowerCase().includes(q));
      const inAdminIds = (unit.unitAdmins || []).some(
        (a) =>
          (a.yvUserId && a.yvUserId.toLowerCase().includes(q)) ||
          a.email.toLowerCase().includes(q)
      );
      return inName || inSlug || inId || inEmails || inAdminIds;
    });
  }, [units, searchQuery, statusFilter]);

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
        throw new Error(data.error || `Failed to load units (HTTP ${res.status}).`);
      }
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
        throw new Error(data.error || "Failed to resume unit provisioning.");
      }
      if (data.unit) {
        setUnits((prev) =>
          prev.map((u) => (u.unitId === unitId ? (data.unit as UnitRecord) : u))
        );
      }
      setActionSuccess("Unit provisioning completed.");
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
            Create and manage Vivaha Maha Vedika (VastMatchesVerse) matrimony units and their authorized UnitAdmins.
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

      {units.length > 0 && !unitsError && (
        <div className={styles.toolbar} role="search" aria-label="Filter units">
          <div className={styles.searchInputWrap}>
            <input
              type="search"
              aria-label="Search units by name, slug, Unit ID, or UnitAdmin"
              className={styles.input}
              placeholder="Search by unit name, slug, Unit ID, or UnitAdmin..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          <select
            aria-label="Filter by unit status"
            className={`${styles.select} ${styles.selectFilter}`}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "ALL" | UnitStatus)}
          >
            <option value="ALL">All Statuses</option>
            <option value="PENDING_SETUP">PENDING_SETUP</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="SUSPENDED">SUSPENDED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="ARCHIVED">ARCHIVED</option>
          </select>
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
      ) : filteredUnits.length === 0 ? (
        <section className={styles.card}>
          <p className={styles.emptyText}>
            No units match the current search or status filter.
          </p>
        </section>
      ) : (
        <section className={styles.unitListGrid} aria-label="Matrimony units">
          {filteredUnits.map((unit) => {
            const needsResume =
              unit.status === "PENDING_SETUP" ||
              unit.dataStoreConfig?.provisioningStatus === "PROVISIONING_PENDING";
            const detailsHref = `/vmv-admin/editunit/${encodeURIComponent(unit.unitId)}`;
            const adminCount = (unit.unitAdmins || []).filter((a) => a.status === "ACTIVE").length;
            const provisioningStage =
              unit.provisioningState?.stage ||
              unit.dataStoreConfig?.provisioningStatus ||
              "UNKNOWN";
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
                  <div className={styles.unitMetaRow}>
                    <span>
                      <strong>Unit ID:</strong>{" "}
                      <code className={styles.monoCode}>{unit.unitId}</code>
                    </span>
                    <span>
                      <strong>Provisioning:</strong>{" "}
                      <code className={styles.monoCode}>{provisioningStage}</code>
                    </span>
                    <span>
                      <strong>Active UnitAdmins:</strong> {adminCount}
                    </span>
                  </div>
                  <p className={styles.unitCardEmails}>
                    <strong>UnitAdmins:</strong>{" "}
                    {unit.unitAdminEmails && unit.unitAdminEmails.length > 0
                      ? unit.unitAdminEmails.join(", ")
                      : "No active UnitAdmin configured"}
                    {unit.unitAdminPhone ? ` · Phone: ${unit.unitAdminPhone}` : ""}
                  </p>
                  {needsResume && unit.provisioningState?.lastError && (
                    <p style={{ margin: "0.25rem 0 0", fontSize: "0.8rem", color: "var(--destructive)" }}>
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
        </section>
      )}
    </>
  );
}
