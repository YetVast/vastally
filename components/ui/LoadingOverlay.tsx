"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { ErrorModal } from "./ErrorModal";
import styles from "./LoadingOverlay.module.css";

interface LoadingOverlayProps {
  visible: boolean;
  message?: string;
  mode?: "overlay" | "inline";
  /** What the list that is on its way looks like. */
  outline?: "rows" | "cards";
  testId?: string;
}

/**
 * Says that something is running. As an overlay it keeps people from pressing anything until an
 * action has finished; inline it draws the outline of the list that is on its way.
 */
export function LoadingOverlay({
  visible,
  message = "Loading...",
  mode = "overlay",
  outline = "rows",
  testId = "vmv-loading-overlay",
}: LoadingOverlayProps) {
  if (!visible) return null;

  if (mode === "inline") {
    return (
      <div
        className={outline === "cards" ? styles.inlineCards : styles.inlineContainer}
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-testid={testId}
      >
        <p className="vmvReadAloud">{message}</p>
        {Array.from({ length: outline === "cards" ? 3 : 4 }, (_, index) => (
          <div key={index} className={styles.placeholder} aria-hidden="true">
            <span className={styles.placeholderPhoto} />
            <span className={styles.placeholderLines}>
              <span />
              <span />
              <span />
            </span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div
      className={styles.backdrop}
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid={testId}
    >
      <div className={styles.panelOverlay}>
        <span className={styles.rings} aria-hidden="true" />
        <p className={styles.message}>{message}</p>
      </div>
    </div>
  );
}

interface LoadingEntry {
  token: number;
  message: string;
}

interface LoadingErrorState {
  title: string;
  message: string;
}

interface LoadingContextValue {
  isLoading: boolean;
  loadingMessage: string;
  startLoading: (message: string) => number;
  stopLoading: (token: number) => void;
  beginNavigationLoading: (message: string) => void;
  endNavigationLoading: () => void;
  showError: (message: string, title?: string) => void;
  clearError: () => void;
  runWithLoading: <T>(
    message: string,
    fn: () => Promise<T>,
    options?: {
      errorTitle?: string;
      showErrorModal?: boolean;
      key?: string;
    }
  ) => Promise<T | undefined>;
}

const LoadingContext = createContext<LoadingContextValue>({
  isLoading: false,
  loadingMessage: "Loading...",
  startLoading: () => 0,
  stopLoading: () => {},
  beginNavigationLoading: () => {},
  endNavigationLoading: () => {},
  showError: () => {},
  clearError: () => {},
  runWithLoading: async (_message, fn) => fn(),
});

export function useLoadingOverlay(): LoadingContextValue {
  return useContext(LoadingContext);
}

/**
 * Shows what is running: an overlay while an action works, a thin bar at the top while a page is on
 * its way, and a window when something failed. Every action has a token of its own, so one that ends
 * never hides another; there is only ever one page on its way.
 */
export function LoadingOverlayProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<LoadingEntry[]>([]);
  const [errorState, setErrorState] = useState<LoadingErrorState | null>(null);
  const seqRef = useRef(0);
  const inflightKeysRef = useRef<Set<string>>(new Set());
  /** What is on its way, or null. */
  const [navigation, setNavigation] = useState<string | null>(null);
  const navFailSafeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startLoading = useCallback((message: string): number => {
    seqRef.current += 1;
    const token = seqRef.current;
    const clean = message.trim() || "Loading...";
    setEntries((prev) => [...prev, { token, message: clean }]);
    return token;
  }, []);

  const stopLoading = useCallback((token: number) => {
    setEntries((prev) => prev.filter((item) => item.token !== token));
  }, []);

  const endNavigationLoading = useCallback(() => {
    if (navFailSafeTimerRef.current) clearTimeout(navFailSafeTimerRef.current);
    navFailSafeTimerRef.current = null;
    setNavigation(null);
  }, []);

  const beginNavigationLoading = useCallback(
    (message: string) => {
      endNavigationLoading();
      setNavigation(message.trim() || "Loading...");
      // The browser does not tell when somebody stops a page that is on its way.
      navFailSafeTimerRef.current = setTimeout(endNavigationLoading, 15_000);
    },
    [endNavigationLoading]
  );

  const showError = useCallback((message: string, title = "Request Failed") => {
    const clean = (message || "An unexpected error occurred.").trim();
    setErrorState({ title, message: clean });
  }, []);

  const clearError = useCallback(() => {
    setErrorState(null);
  }, []);

  const runWithLoading = useCallback(
    async <T,>(
      message: string,
      fn: () => Promise<T>,
      options?: { errorTitle?: string; showErrorModal?: boolean; key?: string }
    ): Promise<T | undefined> => {
      const dedupeKey = options?.key?.trim();
      if (dedupeKey && inflightKeysRef.current.has(dedupeKey)) {
        return undefined;
      }
      if (dedupeKey) {
        inflightKeysRef.current.add(dedupeKey);
      }
      const token = startLoading(message);
      try {
        return await fn();
      } catch (err) {
        if (options?.showErrorModal !== false) {
          showError(
            err instanceof Error ? err.message : "An unexpected error occurred.",
            options?.errorTitle || "Operation Failed"
          );
        }
        throw err;
      } finally {
        stopLoading(token);
        if (dedupeKey) {
          inflightKeysRef.current.delete(dedupeKey);
        }
      }
    },
    [startLoading, stopLoading, showError]
  );

  const isLoading = entries.length > 0;
  const loadingMessage = isLoading ? entries[entries.length - 1]!.message : "Loading...";

  const value = useMemo<LoadingContextValue>(
    () => ({
      isLoading,
      loadingMessage,
      startLoading,
      stopLoading,
      beginNavigationLoading,
      endNavigationLoading,
      showError,
      clearError,
      runWithLoading,
    }),
    [
      isLoading,
      loadingMessage,
      startLoading,
      stopLoading,
      beginNavigationLoading,
      endNavigationLoading,
      showError,
      clearError,
      runWithLoading,
    ]
  );

  return (
    <LoadingContext.Provider value={value}>
      <div className={`${styles.bar} ${navigation ? styles.barRunning : ""}`} aria-hidden="true" />
      <p className="vmvReadAloud" role="status">
        {navigation}
      </p>
      {children}
      <LoadingOverlay visible={isLoading} message={loadingMessage} mode="overlay" />
      <ErrorModal
        open={Boolean(errorState)}
        title={errorState?.title}
        message={errorState?.message || ""}
        onClose={clearError}
      />
    </LoadingContext.Provider>
  );
}
