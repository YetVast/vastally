"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import styles from "./NotificationToast.module.css";

export type NotificationType = "success" | "error" | "warning" | "info";

export interface NotificationItem {
  id: number;
  type: NotificationType;
  message: string;
}

interface NotificationContextValue {
  notify: (params: { type: NotificationType; message: string }) => void;
  dismiss: () => void;
}

const AUTO_DISMISS_MS = 20_000;

const NotificationContext = createContext<NotificationContextValue>({
  notify: () => {},
  dismiss: () => {},
});

export function useNotification(): NotificationContextValue {
  return useContext(NotificationContext);
}

/**
 * Says how something ended, without getting in the way: at the bottom of the screen.
 * - Auto-dismisses after 20 seconds.
 * - Horizontal countdown bar moves right-to-left (no countdown numbers).
 * - Replaces current notification and resets timer cleanly when a new one arrives.
 */
export function NotificationToast({
  notification,
  onClose,
}: {
  notification: NotificationItem | null;
  onClose: () => void;
}) {
  if (!notification) return null;

  const icon =
    notification.type === "success" ? (
      <CheckCircle2 size={18} aria-hidden="true" />
    ) : notification.type === "error" ? (
      <AlertCircle size={18} aria-hidden="true" />
    ) : notification.type === "warning" ? (
      <AlertTriangle size={18} aria-hidden="true" />
    ) : (
      <Info size={18} aria-hidden="true" />
    );

  const typeClass =
    notification.type === "success"
      ? styles.success
      : notification.type === "error"
        ? styles.error
        : notification.type === "warning"
          ? styles.warning
          : styles.info;

  return (
    <div
      key={notification.id}
      className={`${styles.toast} ${typeClass}`}
      role={notification.type === "error" ? "alert" : "status"}
      aria-live={notification.type === "error" ? "assertive" : "polite"}
      data-testid="global-notification-toast"
      data-notification-type={notification.type}
    >
      <div className={styles.contentRow}>
        <span className={styles.iconWrap}>{icon}</span>
        <span className={styles.message}>{notification.message}</span>
        <button
          type="button"
          className={styles.closeBtn}
          onClick={onClose}
          aria-label="Close notification"
          data-testid="global-notification-close"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.progressTrack} aria-hidden="true">
        <div
          className={styles.progressBar}
          data-testid="global-notification-progress"
        />
      </div>
    </div>
  );
}

export function NotificationProvider({ children }: { children: React.ReactNode }) {
  const [current, setCurrent] = useState<NotificationItem | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seqRef = useRef(0);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const dismiss = useCallback(() => {
    clearTimer();
    setCurrent(null);
  }, []);

  const notify = useCallback(
    ({ type, message }: { type: NotificationType; message: string }) => {
      const clean = (message || "").trim();
      if (!clean) return;
      clearTimer();
      seqRef.current += 1;
      setCurrent({ id: seqRef.current, type, message: clean });
      timerRef.current = setTimeout(() => {
        setCurrent(null);
        timerRef.current = null;
      }, AUTO_DISMISS_MS);
    },
    []
  );

  useEffect(() => {
    return () => clearTimer();
  }, []);

  return (
    <NotificationContext.Provider value={{ notify, dismiss }}>
      {children}
      <NotificationToast notification={current} onClose={dismiss} />
    </NotificationContext.Provider>
  );
}
