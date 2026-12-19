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
  const [isConnectingGitHub, setIsConnectingGitHub] = useState(false);
  const [isProvisioningRepo, setIsProvisioningRepo] = useState(false);
  const [repoActionError, setRepoActionError] = useState("");
  const [repoActionSuccess, setRepoActionSuccess] = useState("");

  const isGitHubReady = githubStatus.connectionStatus === "READY";
  const isAppNotAuthorized = githubStatus.connectionStatus === "APP_NOT_AUTHORIZED";
  const isAdminNotAuthorized = githubStatus.connectionStatus === "ADMIN_NOT_AUTHORIZED";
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
    !isGitHubReady &&
    !isAppNotAuthorized &&
    !isAdminNotAuthorized &&
    !isConfigOrServiceError &&
    !needsRepoProvisioning;

  const handleConnectGitHub = async (reconnect = false) => {
    if (isConnectingGitHub) return;
    setIsConnectingGitHub(true);
    setRepoActionError("");
    setRepoActionSuccess("");
    try {
      const qs = reconnect ? "?reconnect=1&format=json" : "?format=json";
      const res = await fetch(`/api/vmv-admin/github/connect${qs}`, { method: "GET" });
      const data = (await res.json()) as {
        ok?: boolean;
        redirectUrl?: string;
        error?: string;
        code?: string;
        category?: string;
        details?: string;
      };
      if (!res.ok || !data.redirectUrl) {
        if (data.code === "FORBIDDEN" || data.category === "ADMIN_AUTHORIZATION_REQUIRED") {
          setGitHubStatus((prev) => ({
            ...prev,
            connected: false,
            connectionStatus: "ADMIN_NOT_AUTHORIZED",
            adminAuthorized: false,
            errorCode: data.code || "FORBIDDEN",
            error: data.error || "Only authorized application administrators may connect delegated storage.",
          }));
        } else if (
          data.code === "SERVICE_NOT_ENABLED" ||
          data.code === "SERVICE_PERMISSION_INSUFFICIENT"
        ) {
          setGitHubStatus((prev) => ({
            ...prev,
            connected: false,
            connectionStatus: "APP_NOT_AUTHORIZED",
            errorCode: data.code,
            error: data.error || "This application is not authorized for GitHub storage access.",
          }));
        }
        throw new Error(
          [data.error || "Central GitHub storage authorization failed.", data.details]
            .filter(Boolean)
            .join(" "),
        );
      }
      window.location.assign(data.redirectUrl);
    } catch (err) {
      setRepoActionError(err instanceof Error ? err.message : "Failed to initiate GitHub connection.");
      setIsConnectingGitHub(false);
    }
  };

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
        <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", flex: 1 }}>
          <div className={styles.githubStatusMeta}>
            <GitBranch
              size={16}
              color={
                isGitHubReady
                  ? "var(--success)"
                  : isAppNotAuthorized ||
                      isAdminNotAuthorized ||
                      isConfigOrServiceError ||
                      githubStatus.connectionStatus === "REVOKED"
                    ? "var(--danger)"
                    : "var(--warning)"
              }
            />
            <span>
              Central Delegated Storage:{" "}
              <strong className={styles.monoCode}>{githubStatus.repoName}</strong>
            </span>
            {isGitHubReady ? (
              <span className={`${styles.badge} ${styles.badgeSuccess}`}>
                <CheckCircle2 size={12} style={{ marginRight: "0.25rem" }} />
                Connected{githubStatus.githubLogin ? ` (${githubStatus.githubLogin})` : ""}
              </span>
            ) : isAdminNotAuthorized ? (
              <span className={`${styles.badge} ${styles.badgeDanger}`}>
                <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
                App Admin Authorization Required
              </span>
            ) : isAppNotAuthorized ? (
              <span className={`${styles.badge} ${styles.badgeDanger}`}>
                <AlertCircle size={12} style={{ marginRight: "0.25rem" }} />
                Application Policy Not Authorized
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

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "0.75rem",
              fontSize: "0.8rem",
              color: "var(--muted-foreground)",
            }}
          >
            <span>
              <strong>Central Policy:</strong>{" "}
              {githubStatus.policy
                ? githubStatus.policy.enabled
                  ? `Policy Enabled (${githubStatus.policy.tenancyMode})`
                  : "Policy Disabled"
                : isAppNotAuthorized
                  ? "Not Authorized"
                  : "Checked via Yet Vast Auth"}
            </span>
            {githubStatus.policy && (
              <span>
                <strong>Capabilities:</strong>{" "}
                {[
                  githubStatus.policy.requiredCapabilities.repositoryRead ? "Read" : null,
                  githubStatus.policy.requiredCapabilities.repositoryWrite ? "Write" : null,
                  githubStatus.policy.requiredCapabilities.repositoryCreate ? "Create" : null,
                ]
                  .filter(Boolean)
                  .join(", ") || "None"}
                {" · "}
                {githubStatus.policy.repoPatternAllowed ? "Repo Permitted" : "Repo Not Permitted"}
              </span>
            )}
            <span>
              <strong>Admin Auth:</strong>{" "}
              {isAdminNotAuthorized
                ? "Rejected (Not in Yet Vast Auth adminUserIds)"
                : githubStatus.adminAuthorized
                  ? "Authorized"
                  : "Verified on Connect"}
            </span>
            <span>
              <strong>Storage Connection:</strong>{" "}
              {isGitHubReady
                ? "Connected & Verified"
                : githubStatus.connectionStatus === "REPO_MISSING"
                  ? "Grant Active, Repo Missing"
                  : "Not Connected"}
            </span>
            {githubStatus.applicationId && (
              <span>
                <strong>App ID:</strong>{" "}
                <code className={styles.monoCode}>{githubStatus.applicationId}</code>
              </span>
            )}
          </div>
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
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => void handleConnectGitHub(isExpiredOrRevoked)}
              disabled={isConnectingGitHub}
            >
              {isConnectingGitHub && <Loader2 size={14} />}
              {isExpiredOrRevoked ? "Reauthorize via Yet Vast Auth" : "Connect Central GitHub"}
            </button>
          )}
        </div>
      </div>

      {!isGitHubReady && githubStatus.error && (
        <div className={styles.alertError} role="alert">
          <strong>
            {isAdminNotAuthorized
              ? "Application Administrator Authorization Error: "
              : isAppNotAuthorized
                ? "Application Policy Configuration Error: "
                : isConfigOrServiceError
                  ? "Yet Vast Auth Error: "
                  : isExpiredOrRevoked
                    ? "GitHub Authorization Renewal Required: "
                    : "GitHub Storage Notice: "}
          </strong>
          {githubStatus.error}
          {isConfigOrServiceError &&
            (githubStatus.errorCode === "INVALID_CLIENT_CREDENTIALS" ||
              githubStatus.errorCode === "CONFIGURATION_INVALID") && (
              <div style={{ marginTop: "0.35rem", fontSize: "0.85em" }}>
                Generate or rotate the Client Secret for{" "}
                <code className={styles.monoCode}>
                  {githubStatus.applicationId || "this application"}
                </code>{" "}
                in Yet Vast Auth and update{" "}
                <code className={styles.monoCode}>YETVAST_AUTH_CLIENT_SECRET</code> in your
                deployment environment variables.
              </div>
            )}
          {isAdminNotAuthorized && (
            <div style={{ marginTop: "0.35rem", fontSize: "0.85em" }}>
              Your VMVAdmin account (
              <code className={styles.monoCode}>
                {githubStatus.authenticatedYvUserId || "current user"}
              </code>
              ) is not listed in Yet Vast Auth&apos;s <code className={styles.monoCode}>adminUserIds</code>{" "}
              for{" "}
              <code className={styles.monoCode}>
                {githubStatus.applicationId || "this application"}
              </code>
              . Add this user ID to the application&apos;s Admin User IDs in Yet Vast Auth or align{" "}
              <code className={styles.monoCode}>YETVAST_VMV_ADMIN_USER_ID</code>.
            </div>
          )}
          {isAppNotAuthorized && (
            <div style={{ marginTop: "0.35rem", fontSize: "0.85em" }}>
              An Auth Administrator must authorize{" "}
              {githubStatus.applicationId ? (
                <code className={styles.monoCode}>{githubStatus.applicationId}</code>
              ) : (
                "this application"
              )}{" "}
              in Yet Vast Auth for <code className={styles.monoCode}>app_delegated</code> GitHub
              storage on <code className={styles.monoCode}>{githubStatus.repoName}</code> with{" "}
              <code className={styles.monoCode}>repositoryRead</code>,{" "}
              <code className={styles.monoCode}>repositoryWrite</code>, and{" "}
              <code className={styles.monoCode}>repositoryCreate</code> capabilities.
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
