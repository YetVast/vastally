"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FlaskConical,
  Loader2,
  Trash2,
} from "lucide-react";
import {
  DASHBOARD_TEST_DATA_MODULES,
  TEST_DATA_MODULES,
  TestDataModuleId,
} from "@/lib/test-data/modules";
import type {
  ModuleSeedResult,
  ModuleTestStatusSnapshot,
} from "@/services/test-seed.service";
import styles from "./ModuleTestDataWorkbench.module.css";

interface ModuleTestDataWorkbenchProps {
  moduleId: TestDataModuleId;
  initialStatus: ModuleTestStatusSnapshot;
  csrfToken: string;
  showDashboardModuleTabs?: boolean;
  unitSlug?: string;
  unitDisplayName?: string;
  apiBasePath?: string;
}

export function ModuleTestDataWorkbench({
  moduleId,
  initialStatus,
  csrfToken,
  showDashboardModuleTabs = false,
  unitSlug,
  unitDisplayName,
  apiBasePath = "/api",
}: ModuleTestDataWorkbenchProps) {
  const descriptor = TEST_DATA_MODULES[moduleId];
  const resolveModuleHref = (route: string) => {
    if (!unitSlug) return route;
    if (route === "/admin/settings") return `/${unitSlug}/admin/settings`;
    if (route === "/admin/settings/test") return `/${unitSlug}/admin/settings/test`;
    if (route.startsWith("/adminDahsboard/test")) {
      return `/${unitSlug}/admin/test${route.slice("/adminDahsboard/test".length)}`;
    }
    if (route.startsWith("/adminDahsboard")) {
      return `/${unitSlug}/admin${route.slice("/adminDahsboard".length)}`;
    }
    return route;
  };
  const backHref = resolveModuleHref(descriptor.moduleRoute);
  const [status, setStatus] = useState<ModuleTestStatusSnapshot>(initialStatus);
  const [lastResult, setLastResult] = useState<ModuleSeedResult | null>(null);
  const [busyAction, setBusyAction] = useState<"seed" | "cleanup" | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const handleAction = async (action: "seed" | "cleanup") => {
    if (busyAction) return;
    setBusyAction(action);
    setErrorMessage("");

    try {
      const response = await fetch(`${apiBasePath}/admin/test-data`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({
          module: moduleId,
          action,
          csrfToken,
        }),
      });

      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error || "Test-data action failed.");
      }

      setLastResult(payload.result);
      setStatus(payload.status);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Test-data action failed.");
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.titleGroup}>
          <span className={styles.eyebrow}>
            <FlaskConical size={14} />
            {unitDisplayName ? `Module Test Data Workflow · ${unitDisplayName}` : "Module Test Data Workflow"}
          </span>
          <h1 className={styles.title}>{descriptor.title} — Test Data</h1>
          <p className={styles.subtitle}>{descriptor.description}</p>
        </div>

        <Link href={backHref} className={styles.secondaryBtn}>
          ← Back to {descriptor.shortLabel}
        </Link>
      </div>

      {showDashboardModuleTabs && (
        <nav className={styles.moduleNav} aria-label="UnitAdmin dashboard test-data modules">
          {DASHBOARD_TEST_DATA_MODULES.map((id) => {
            const mod = TEST_DATA_MODULES[id];
            const isActive = id === moduleId;
            return (
              <Link
                key={id}
                href={resolveModuleHref(mod.testRoute)}
                className={`${styles.moduleTab} ${isActive ? styles.activeModuleTab : ""}`}
              >
                {mod.shortLabel}
              </Link>
            );
          })}
          <Link href={resolveModuleHref(TEST_DATA_MODULES.settings.testRoute)} className={styles.moduleTab}>
            UnitAdmin Settings →
          </Link>
        </nav>
      )}

      <div className={styles.envBanner}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
          <Database size={16} color="var(--primary)" />
          <span>
            <strong>Isolated Target:</strong> {status.environment.databaseLabel}
          </span>
        </div>
        <span>
          Environment: <strong>{status.environment.nodeEnv}</strong>
        </span>
      </div>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Fixture Coverage &amp; Actions</h2>

        <ul className={styles.scenarioList}>
          {descriptor.scenarios.map((scenario) => (
            <li key={scenario}>{scenario}</li>
          ))}
        </ul>

        <div className={styles.collectionRow}>
          <span>Target stores / collections:</span>
          {descriptor.collections.map((col) => (
            <code key={col} className={styles.codePill}>
              {col}
            </code>
          ))}
        </div>

        <div className={styles.actionRow}>
          <div style={{ fontSize: "0.85rem", color: "var(--muted-foreground)" }}>
            Currently present in isolated database:{" "}
            <strong>
              {status.presentCount} of {status.totalFixtures}
            </strong>{" "}
            fixture items.
          </div>

          <div className={styles.buttonGroup}>
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => handleAction("seed")}
              disabled={busyAction !== null}
            >
              {busyAction === "seed" ? (
                <>
                  <Loader2 size={16} />
                  Seeding...
                </>
              ) : (
                <>
                  <FlaskConical size={16} />
                  Add test data
                </>
              )}
            </button>

            <button
              type="button"
              className={styles.dangerBtn}
              onClick={() => handleAction("cleanup")}
              disabled={busyAction !== null}
            >
              {busyAction === "cleanup" ? (
                <>
                  <Loader2 size={16} />
                  Cleaning...
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  Clean up module fixtures
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {errorMessage && (
        <div className={styles.alertError} role="alert">
          <AlertCircle size={17} />
          <span>{errorMessage}</span>
        </div>
      )}

      {lastResult && (
        <section className={styles.alertSuccess} aria-live="polite">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 700 }}>
              <CheckCircle2 size={18} color="var(--success)" />
              <span>
                {lastResult.action === "seed"
                  ? `Seed completed for ${lastResult.moduleTitle}`
                  : `Scoped cleanup completed for ${lastResult.moduleTitle}`}
              </span>
            </div>

            <Link href={backHref} className={styles.secondaryBtn}>
              Open {descriptor.shortLabel} →
            </Link>
          </div>

          <div className={styles.summaryStats}>
            {lastResult.action === "seed" ? (
              <>
                <span className={styles.summaryChip}>Created: {lastResult.created.length}</span>
                <span className={styles.summaryChip}>
                  Already present: {lastResult.alreadyPresent.length}
                </span>
                {lastResult.preserved.length > 0 && (
                  <span className={styles.summaryChip}>
                    Preserved existing: {lastResult.preserved.length}
                  </span>
                )}
              </>
            ) : (
              <>
                <span className={styles.summaryChip}>Removed: {lastResult.removed.length}</span>
                <span className={styles.summaryChip}>
                  Not present: {lastResult.notPresent.length}
                </span>
                {lastResult.preserved.length > 0 && (
                  <span className={styles.summaryChip}>
                    Preserved custom: {lastResult.preserved.length}
                  </span>
                )}
              </>
            )}
          </div>

          {lastResult.created.length > 0 && (
            <div style={{ fontSize: "0.84rem" }}>
              <strong>Created:</strong>{" "}
              {lastResult.created.map((item) => `${item.label} (${item.key} · ${item.status})`).join(", ")}
            </div>
          )}
          {lastResult.alreadyPresent.length > 0 && (
            <div style={{ fontSize: "0.84rem" }}>
              <strong>Already present (skipped):</strong>{" "}
              {lastResult.alreadyPresent.map((item) => `${item.label} (${item.key})`).join(", ")}
            </div>
          )}
          {lastResult.removed.length > 0 && (
            <div style={{ fontSize: "0.84rem" }}>
              <strong>Removed:</strong>{" "}
              {lastResult.removed.map((item) => `${item.label} (${item.key})`).join(", ")}
            </div>
          )}
          {lastResult.preserved.length > 0 && (
            <div style={{ fontSize: "0.84rem" }}>
              <strong>Preserved unrelated/custom records:</strong>{" "}
              {lastResult.preserved.map((item) => `${item.label} (${item.key})`).join(", ")}
            </div>
          )}
        </section>
      )}

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Module Fixture Inventory</h2>
        <div className={styles.tableWrapper}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Fixture Key</th>
                <th>Record / Setting</th>
                <th>State</th>
                <th>Details</th>
                <th>Presence</th>
              </tr>
            </thead>
            <tbody>
              {status.items.map((item) => (
                <tr key={item.key}>
                  <td>
                    <code className={styles.codePill}>{item.key}</code>
                  </td>
                  <td style={{ fontWeight: 600 }}>{item.label}</td>
                  <td>{item.status}</td>
                  <td style={{ color: "var(--muted-foreground)" }}>{item.detail || "—"}</td>
                  <td>
                    <span className={item.present ? styles.badgePresent : styles.badgeMissing}>
                      {item.present ? "Present" : "Not seeded"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
