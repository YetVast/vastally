"use client";

import Link from "next/link";
import { Activity, ArrowRight, Building2, ClipboardCheck } from "lucide-react";
import type { VmvDashboardOverview } from "@/types/vmv";
import styles from "./VmvAdmin.module.css";

interface VmvOverviewClientProps {
  overview: VmvDashboardOverview;
}

export function VmvOverviewClient({ overview }: VmvOverviewClientProps) {
  return (
    <>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>VMVAdmin Platform Console</h1>
          <p className={styles.subtitle}>
            Platform-wide operations across VastMatchesVerse matrimony units, applications, and UnitAdmins.
          </p>
        </div>

        <div className={styles.filterGroup}>
          <Link href="/vmv-admin/applications" className={styles.secondaryBtn}>
            Review Applications ({overview.pendingApplications})
          </Link>
          <Link href="/vmv-admin/units" className={styles.primaryBtn}>
            Manage Units <ArrowRight size={15} />
          </Link>
        </div>
      </div>

      {/* Platform Overview Metrics */}
      <div className={styles.statsGrid}>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{overview.totalUnits}</span>
          <span className={styles.statLabel}>Total Units</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue} style={{ color: "var(--success)" }}>
            {overview.activeUnits}
          </span>
          <span className={styles.statLabel}>Active Units</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue} style={{ color: "var(--warning)" }}>
            {overview.pendingApplications}
          </span>
          <span className={styles.statLabel}>Pending Applications</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue} style={{ color: "var(--destructive)" }}>
            {overview.suspendedUnits}
          </span>
          <span className={styles.statLabel}>Suspended Units</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue} style={{ color: "var(--primary)" }}>
            {overview.activeUnitAdmins}
          </span>
          <span className={styles.statLabel}>Active UnitAdmins</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{overview.totalSeekersAcrossUnits}</span>
          <span className={styles.statLabel}>Total Seekers</span>
        </div>
        <div className={styles.statCard}>
          <span className={styles.statValue}>{overview.totalProfilesAcrossUnits}</span>
          <span className={styles.statLabel}>Candidate Profiles</span>
        </div>
      </div>

      {/* Pending Administrative Actions & Recent Activity */}
      <div className={styles.twoColumnGrid}>
        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              <ClipboardCheck size={18} color="var(--primary)" />
              Pending Administrative Actions
            </h2>
            <span className={styles.badge + " " + styles.badgeWarning}>
              {overview.pendingAdminActions.length} pending
            </span>
          </div>

          {overview.pendingAdminActions.length === 0 ? (
            <p className={styles.emptyText}>
              No pending unit applications or activations require attention right now.
            </p>
          ) : (
            <div className={styles.listStack}>
              {overview.pendingAdminActions.map((item) => (
                <div key={`${item.type}-${item.id}`} className={styles.listItem}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>{item.title}</div>
                    <div style={{ fontSize: "0.78rem", color: "var(--muted-foreground)" }}>
                      {item.subtitle} · {new Date(item.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <Link href={item.href} className={styles.secondaryBtn}>
                    Open <ArrowRight size={14} />
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>
              <Activity size={18} color="var(--primary)" />
              Recent Unit &amp; Platform Activity
            </h2>
            <Link href="/vmv-admin/units" className={styles.secondaryBtn}>
              <Building2 size={14} /> Units
            </Link>
          </div>

          {overview.recentActivity.length === 0 ? (
            <p className={styles.emptyText}>
              No platform audit activity has been recorded yet.
            </p>
          ) : (
            <div className={styles.listStack}>
              {overview.recentActivity.slice(0, 10).map((log) => (
                <div key={log.id} className={styles.listItem}>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: "0.86rem" }}>{log.summary}</div>
                    <div style={{ fontSize: "0.75rem", color: "var(--muted-foreground)" }}>
                      {log.actorName} · {log.action} · {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {log.unitSlug && (
                    <span className={styles.monoCode}>/{log.unitSlug}</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
