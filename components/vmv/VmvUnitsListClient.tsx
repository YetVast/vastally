"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  GitBranch,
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

export function VmvUnitsListClient({
  initialUnits,
  initialGitHubStatus,
  githubOauthSuccess = false,
  githubOauthError = "",
}: VmvUnitsListClientProps) {
  const [githubStatus, setGitHubStatus] = useState<GitHubConnectionStatusDto>(initialGitHubStatus);
  const [isProvisioningRepo, setIsProvisioningRepo] = useState(false);
  const [repoActionError, setRepoActionError] = useState("");
  const [repoActionSuccess, setRepoActionSuccess] = useState("");

  const isGitHubReady = githubStatus.connectionStatus === "READY";
  const isAppNotAuthorized = githubStatus.connectionStatus === "APP_NOT_AUTHORIZED";
  const isConfigOrServiceError =
    githubStatus.connectionStatus === "CONFIG_ERROR" ||
    githubStatus.connectionStatus === "ERROR";
  const isExpiredOrRevoked =
    githubStatus.connectionStatus === "EXPIRED" ||
    githubStatus.connectionStatus === "REVOKED";
  const needsRepoProvisioning =
    githubStatus.connected &&
    (githubStatus.connectionStatus === "REPO_MISSING" ||
      githubStatus.connectionStatus === "REPO_PUBLIC" ||
      !githubStatus.repoExists);
  const needsUserLinkOrReauth =
    !isGitHubReady && !isAppNotAuthorized && !isConfigOrServiceError && !needsRepoProvisioning;

  const handleProvisionRepository = async () => {
    if (isProvisioningRepo) return;
    setIsProvisioningRepo(true);
    setRepoActionError("");
    setRepoActionSuccess("");
    try {
      const res = await fetch("/api/github/repository/create", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to initialize central GitHub storage repository.");
      }
      if (data.status) {
        setGitHubStatus(data.status);
      }
      setRepoActionSuccess(
        `Central repository ${githubStatus.repoName} is connected and ready for all units.`
      );
    } catch (err) {
      setRepoActionError(err instanceof Error ? err.message : "Failed to initialize repository.");
    } finally {
      setIsProvisioningRepo(false);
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

      {githubOauthSuccess && (
        <div className={styles.alertSuccess} role="status">
          Central Yet Vast Auth GitHub storage connection verified for all units.
        </div>
      )}

      {(githubOauthError || repoActionError) && (
        <div className={styles.alertError} role="alert">
          {githubOauthError || repoActionError}
        </div>
      )}

      {repoActionSuccess && (
        <div className={styles.alertSuccess} role="status">
          {repoActionSuccess}
        </div>
      )}

      <div className={styles.githubStatusBar} role="status" aria-live="polite">
        <div className={styles.githubStatusMeta}>
          <GitBranch
            size={16}
            color={
              isGitHubReady
                ? "var(--success)"
                : isAppNotAuthorized || isConfigOrServiceError || githubStatus.connectionStatus === "REVOKED"
                  ? "var(--danger)"
                  : "var(--warning)"
            }
          />
          <span>
            Central Unit &amp; Biodata Storage:{" "}
            <strong className={styles.monoCode}>{githubStatus.repoName}</strong>
          </span>
          {isGitHubReady ? (
            <span className={`${styles.badge} ${styles.badgeSuccess}`}>
              <CheckCircle2 size={12} style={{ marginRight: "0.25rem" }} />
              Connected{githubStatus.githubLogin ? ` (${githubStatus.githubLogin})` : ""}
            </span>
          ) : isAppNotAuthorized ? (
            <span className={`${styles.badge} ${styles.badgeDanger}`}>
              <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
              Application Not Authorized
            </span>
          ) : isConfigOrServiceError ? (
            <span className={`${styles.badge} ${styles.badgeDanger}`}>
              <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
              {githubStatus.connectionStatus === "CONFIG_ERROR"
                ? "Yet Vast Auth Configuration Error"
                : "Central Storage Verification Error"}
            </span>
          ) : githubStatus.connectionStatus === "EXPIRED" ? (
            <span className={`${styles.badge} ${styles.badgeWarning}`}>
              <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
              Authorization Expired
            </span>
          ) : githubStatus.connectionStatus === "REVOKED" ? (
            <span className={`${styles.badge} ${styles.badgeDanger}`}>
              <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
              Authorization Revoked
            </span>
          ) : githubStatus.connectionStatus === "REPO_PUBLIC" ? (
            <span className={`${styles.badge} ${styles.badgeDanger}`}>
              <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
              Repository Must Be Private
            </span>
          ) : (
            <span className={`${styles.badge} ${styles.badgeWarning}`}>
              <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
              {githubStatus.connectionStatus === "REPO_MISSING"
                ? `Repository Not Initialized${githubStatus.githubLogin ? ` (${githubStatus.githubLogin})` : ""}`
                : "GitHub Connection Required"}
            </span>
          )}
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {needsRepoProvisioning && githubStatus.connectionStatus !== "REPO_PUBLIC" && (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleProvisionRepository}
              disabled={isProvisioningRepo}
            >
              {isProvisioningRepo && <Loader2 size={14} />}
              Initialize Central Repository
            </button>
          )}
          {needsUserLinkOrReauth && (
            /* eslint-disable-next-line @next/next/no-html-link-for-pages */
            <a
              href={
                isExpiredOrRevoked
                  ? "/api/vmv-admin/github/connect?reconnect=1"
                  : "/api/vmv-admin/github/connect"
              }
              className={styles.primaryBtn}
            >
              {isExpiredOrRevoked ? "Reauthorize via Yet Vast Auth" : "Connect Central GitHub"}
            </a>
          )}
        </div>
      </div>

      {!isGitHubReady && githubStatus.error && (
        <div className={styles.alertError} role="alert">
          <strong>
            {isAppNotAuthorized
              ? "Application Configuration Error: "
              : isConfigOrServiceError
                ? "Yet Vast Auth Error: "
                : isExpiredOrRevoked
                  ? "GitHub Authorization Renewal Required: "
                  : "GitHub Storage Notice: "}
          </strong>
          {githubStatus.error}
          {isAppNotAuthorized && (
            <div style={{ marginTop: "0.35rem", fontSize: "0.85em" }}>
              An Auth Administrator must authorize{" "}
              {githubStatus.applicationId ? (
                <code className={styles.monoCode}>{githubStatus.applicationId}</code>
              ) : (
                "this application"
              )}{" "}
              in Yet Vast Auth for <code className={styles.monoCode}>app_delegated</code> GitHub
              storage on <code className={styles.monoCode}>{githubStatus.repoName}</code>. This is an
              application-level permission in Yet Vast Auth, not an unlinked user GitHub account.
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
