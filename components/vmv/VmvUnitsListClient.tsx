"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Building2,
  Database,
  LayoutDashboard,
  Phone,
  Plus,
  RefreshCw,
  Search,
  SearchX,
  Settings,
  TriangleAlert,
  UserRoundCog,
} from "lucide-react";
import lists from "@/components/admin/AdminLists.module.css";
import { EmptyState } from "@/components/ui/EmptyState";
import { LoadingOverlay } from "@/components/ui/LoadingOverlay";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { useNotification } from "@/components/ui/NotificationToast";
import { Spinner } from "@/components/ui/Spinner";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import type { GitHubConnectionStatusDto } from "@/lib/github/github-storage-auth";
import { initialsOf } from "@/lib/ui/initials";
import { unitPaths } from "@/lib/vmv/unit-paths";
import { needsSetup, UNIT_STATUS_LABELS } from "@/lib/vmv/unit-status";
import type { UnitRecord, UnitStatus } from "@/types/vmv";
import { UnitStatusBadge } from "./UnitStatusBadge";
import styles from "./VmvUnitsList.module.css";

interface VmvUnitsListClientProps {
  initialUnits: UnitRecord[];
  initialUnitsError?: string;
  initialGitHubStatus: GitHubConnectionStatusDto;
}

const STATUSES = Object.keys(UNIT_STATUS_LABELS) as UnitStatus[];

const STORAGE_PROBLEMS: Record<string, string> = {
  APPLICATION_AUTH_ERROR: "Application Configuration Error:",
  APPLICATION_NOT_APPROVED: "Application Configuration Error:",
  ORIGIN_MISMATCH: "Application Configuration Error:",
  STORAGE_POLICY_DISABLED: "Central Storage Policy Error:",
  REPOSITORY_NOT_ASSIGNED: "Central Storage Policy Error:",
  CAPABILITY_DENIED: "Central Storage Policy Error:",
  CENTRAL_PAT_UNAVAILABLE: "Central Storage Credential Error:",
};

function storageProblem({ connectionStatus, errorCategory }: GitHubConnectionStatusDto): string {
  if (errorCategory && STORAGE_PROBLEMS[errorCategory]) return STORAGE_PROBLEMS[errorCategory];
  return connectionStatus === "REPO_PUBLIC"
    ? "Central Storage Privacy Error:"
    : "Central Storage Notice:";
}

/** Everything about a unit that somebody may look for. */
const searchTextOf = (unit: UnitRecord) =>
  [
    unit.name,
    unit.slug,
    unit.unitId,
    ...unit.unitAdminEmails,
    ...unit.unitAdmins.flatMap(({ email, yvUserId }) => [email, yvUserId]),
  ]
    .join("\n")
    .toLowerCase();

interface UnitCardProps {
  unit: UnitRecord;
  isFinishing: boolean;
  onFinishSetup: () => void;
}

function UnitCard({ unit, isFinishing, onFinishSetup }: UnitCardProps) {
  const [firstAdmin, ...otherAdmins] = unit.unitAdminEmails;
  return (
    <article className={styles.unit}>
      <header className={styles.unitHeader}>
        <span className={styles.logo} aria-hidden="true">
          {initialsOf(unit.name)}
        </span>
        <div>
          <h2>{unit.name}</h2>
          <p>/{unit.slug}</p>
        </div>
      </header>
      <UnitStatusBadge status={unit.status} />
      <ul className={styles.facts}>
        <li>
          <UserRoundCog size={16} aria-hidden="true" />
          <span>
            {firstAdmin ?? "No administrator yet"}
            {otherAdmins.length > 0 && (
              <span title={otherAdmins.join(", ")}> and {otherAdmins.length} more</span>
            )}
          </span>
        </li>
        {unit.unitAdminPhone && (
          <li>
            <Phone size={16} aria-hidden="true" />
            <span>{unit.unitAdminPhone}</span>
          </li>
        )}
      </ul>
      {needsSetup(unit) && (
        <div className={styles.unfinished}>
          <p>
            <TriangleAlert size={16} aria-hidden="true" />
            <span>
              The setup of this unit is not finished.
              {unit.provisioningState?.lastError && ` ${unit.provisioningState.lastError}`}
            </span>
          </p>
          <button
            type="button"
            className={lists.button}
            disabled={isFinishing}
            onClick={onFinishSetup}
          >
            {isFinishing && <Spinner size={14} />}
            Finish Setup
          </button>
        </div>
      )}
      <div className={styles.unitActions}>
        <Link href={unitPaths(unit.slug).home} className={lists.mainButton}>
          <LayoutDashboard size={15} aria-hidden="true" />
          Dashboard
        </Link>
        <Link
          href={`/vmv-admin/editunit/${encodeURIComponent(unit.unitId)}`}
          className={lists.button}
        >
          <Settings size={15} aria-hidden="true" />
          Unit Settings
        </Link>
      </div>
    </article>
  );
}

/** All bureaus of the platform, and whether the storage for their files works. */
export function VmvUnitsListClient({
  initialUnits,
  initialUnitsError = "",
  initialGitHubStatus,
}: VmvUnitsListClientProps) {
  const { notify } = useNotification();
  const [units, setUnits] = useState(initialUnits);
  const [unitsError, setUnitsError] = useState(initialUnitsError);
  const [isLoadingUnits, setIsLoadingUnits] = useState(false);
  const [finishingUnitId, setFinishingUnitId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<UnitStatus | "">("");

  const [storage, setStorage] = useState(initialGitHubStatus);
  const [isPreparingStorage, setIsPreparingStorage] = useState(false);
  const [actionError, setActionError] = useState("");

  const isConnected = storage.connectionStatus === "READY";
  const wanted = search.trim().toLowerCase();
  const visible = units.filter(
    (unit) => (!status || unit.status === status) && searchTextOf(unit).includes(wanted)
  );

  const refresh = async () => {
    if (isLoadingUnits) return;
    setIsLoadingUnits(true);
    setUnitsError("");
    try {
      const data = await apiJson<{ units?: UnitRecord[] }>("/api/vmv-admin/units", {
        errorMessage: "Failed to load units.",
      });
      setUnits(data.units ?? []);
    } catch (err) {
      setUnitsError(errorMessage(err, "Unable to load units from the server."));
    } finally {
      setIsLoadingUnits(false);
    }
  };

  const finishSetup = async (unitId: string) => {
    if (finishingUnitId) return;
    setFinishingUnitId(unitId);
    setActionError("");
    try {
      const { unit } = await apiJson<{ unit?: UnitRecord }>(
        `/api/vmv-admin/units/${encodeURIComponent(unitId)}/provision`,
        { method: "POST", errorMessage: "Failed to finish the setup of the unit." }
      );
      if (unit)
        setUnits((current) => current.map((item) => (item.unitId === unitId ? unit : item)));
      notify({ type: "success", message: "The unit is set up and ready." });
    } catch (err) {
      setActionError(errorMessage(err, "Failed to finish the setup of the unit."));
      await refresh();
    } finally {
      setFinishingUnitId(null);
    }
  };

  const prepareStorage = async () => {
    if (isPreparingStorage) return;
    setIsPreparingStorage(true);
    setActionError("");
    try {
      const data = await apiJson<{ status?: GitHubConnectionStatusDto }>(
        "/api/github/repository/create",
        { method: "POST", errorMessage: "Failed to initialize central storage." }
      );
      if (data.status) setStorage(data.status);
      notify({ type: "success", message: "Central storage is ready for all units." });
    } catch (err) {
      setActionError(errorMessage(err, "Failed to initialize central storage."));
    } finally {
      setIsPreparingStorage(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1>Units</h1>
          <p>The matrimony bureaus on this platform, and who manages them.</p>
        </div>
        <div className={styles.headerActions}>
          <button
            type="button"
            className={lists.roundButton}
            title="Refresh units"
            aria-label="Refresh units"
            disabled={isLoadingUnits}
            onClick={() => void refresh()}
          >
            <RefreshCw size={15} aria-hidden="true" />
          </button>
          <Link href="/vmv-admin/editunit" className={styles.addUnit}>
            <Plus size={17} aria-hidden="true" />
            Add Unit
          </Link>
        </div>
      </header>

      <ErrorBanner message={actionError} />

      {!isConnected && storage.error && (
        <ErrorBanner title={storageProblem(storage)} message={storage.error}>
          {storage.remediation && <p className={styles.remedy}>{storage.remediation}</p>}
        </ErrorBanner>
      )}

      {units.length > 0 && !unitsError && (
        <>
          <label className={lists.search}>
            <input
              type="search"
              aria-label="Search units by name, address, unit number or administrator"
              placeholder="Search by name, address or administrator..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Search size={17} aria-hidden="true" />
          </label>
          <div className={lists.chips} role="group" aria-label="Filter units by status">
            {(["", ...STATUSES] as const)
              .map((option) => ({
                option,
                count: units.filter((unit) => !option || unit.status === option).length,
              }))
              .filter(({ option, count }) => count > 0 || option === status)
              .map(({ option, count }) => (
                <button
                  key={option}
                  type="button"
                  className={lists.chip}
                  aria-pressed={status === option}
                  onClick={() => setStatus(option)}
                >
                  {option ? UNIT_STATUS_LABELS[option] : "All Units"}
                  <span>{count}</span>
                </button>
              ))}
          </div>
        </>
      )}

      {isLoadingUnits ? (
        <LoadingOverlay visible message="Loading units..." mode="inline" outline="cards" />
      ) : unitsError ? (
        <ErrorBanner title="Unable to Load Units:" message={unitsError}>
          <p>
            <button type="button" className={lists.button} onClick={() => void refresh()}>
              <RefreshCw size={14} aria-hidden="true" />
              Retry
            </button>
          </p>
        </ErrorBanner>
      ) : units.length === 0 ? (
        <EmptyState
          icon={Building2}
          title="No Units Yet"
          actions={
            <Link href="/vmv-admin/editunit" className={lists.mainButton}>
              <Plus size={16} aria-hidden="true" />
              Add the First Unit
            </Link>
          }
        >
          A unit is one matrimony bureau, with its own address, members and profiles.
        </EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No Unit Fits"
          actions={
            <button
              type="button"
              className={lists.button}
              onClick={() => {
                setSearch("");
                setStatus("");
              }}
            >
              Show All Units
            </button>
          }
        >
          No unit matches the search and the filter.
        </EmptyState>
      ) : (
        <section className={styles.units} aria-label="Matrimony units">
          {visible.map((unit) => (
            <UnitCard
              key={unit.unitId}
              unit={unit}
              isFinishing={finishingUnitId === unit.unitId}
              onFinishSetup={() => void finishSetup(unit.unitId)}
            />
          ))}
        </section>
      )}

      <footer className={styles.storage} role="status" data-connected={isConnected}>
        <Database size={16} aria-hidden="true" />
        <span>
          {isConnected ? "Central Storage: Connected" : "Central Storage: Configuration Required"}
        </span>
        {storage.connectionStatus === "REPO_MISSING" && (
          <button
            type="button"
            className={lists.button}
            disabled={isPreparingStorage}
            onClick={() => void prepareStorage()}
          >
            {isPreparingStorage && <Spinner size={14} />}
            Initialize Central Storage
          </button>
        )}
      </footer>
    </div>
  );
}
