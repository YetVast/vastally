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
} from "lucide-react";
import type { GitHubConnectionStatusDto } from "@/types/seeker";
import type { UnitRecord } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvUnitsListClientProps {
  initialUnits: UnitRecord[];
  initialGitHubStatus: GitHubConnectionStatusDto;
  githubOauthSuccess?: boolean;
  githubOauthError?: string;
}

function badgeClassForStatus(status: UnitRecord["status"]): string {
  if (status === "ACTIVE") return styles.badgeSuccess;
  if (status === "PENDING_SETUP") return styles.badgeWarning;
  if (status === "SUSPENDED") return styles.badgeDanger;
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
  initialGitHubStatus,
}: VmvUnitsListClientProps) {
  const [storageStatus, setStorageStatus] =
    useState<GitHubConnectionStatusDto>(initialGitHubStatus);
  const [isProvisioning, setIsProvisioning] = useState(false);
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");

  const isConnected = storageStatus.connectionStatus === "READY";
  const canInitializeStorage =
    storageStatus.connectionStatus === "REPO_MISSING" &&
    Boolean(storageStatus.policy?.requiredCapabilities.repositoryCreate);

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

        <Link href="/vmv-admin/editunit" className={styles.primaryBtn}>
          <Plus size={16} />
          Add Unit
        </Link>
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

      {initialUnits.length === 0 ? (
        <section className={styles.card}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <Building2 size={18} color="var(--muted-foreground)" />
            <p className={styles.emptyText}>
              No matrimony units configured yet. Click Add Unit to create your first unit.
            </p>
          </div>
        </section>
      ) : (
        <section className={styles.unitListGrid} aria-label="Matrimony units">
          {initialUnits.map((unit) => (
            <Link
              key={unit.unitId}
              href={`/vmv-admin/editunit/${encodeURIComponent(unit.unitId)}`}
              className={styles.unitCardLink}
            >
              <div className={styles.unitCardMain}>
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
              </div>
              <span className={styles.unitCardAction}>
                Manage Unit <ArrowRight size={15} />
              </span>
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
