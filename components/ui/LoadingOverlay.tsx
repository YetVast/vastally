"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { ErrorModal } from "./ErrorModal";
import styles from "./LoadingOverlay.module.css";

interface LoadingOverlayProps {
  visible: boolean;
  message?: string;
  mode?: "overlay" | "inline";
  testId?: string;
}

/**
 * Reusable VMV loading overlay displaying a centered spinner and clear status text
 * across the full available content width and ~50% viewport height.
 */
export function LoadingOverlay({
  visible,
  message = "Loading...",
  mode = "overlay",
  testId = "vmv-loading-overlay",
}: LoadingOverlayProps) {
  if (!visible) return null;

  if (mode === "inline") {
    return (
      <div
        className={styles.inlineContainer}
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-testid={testId}
      >
        <div className={styles.spinner} aria-hidden="true" />
        <p className={styles.message}>{message}</p>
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
        <div className={styles.spinner} aria-hidden="true" />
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
 * Shared provider managing async loading overlay lifecycle and application-level error modal.
 * Strictly token-based for data operations; navigation overlay uses a single replaceable
 * token activated synchronously on tab click and cleared as soon as the destination commits.
 */
export function LoadingOverlayProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = useState<LoadingEntry[]>([]);
  const [errorState, setErrorState] = useState<LoadingErrorState | null>(null);
  const seqRef = useRef(0);
  const inflightKeysRef = useRef<Set<string>>(new Set());
  const navTokenRef = useRef<number | null>(null);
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
    if (navFailSafeTimerRef.current) {
      clearTimeout(navFailSafeTimerRef.current);
      navFailSafeTimerRef.current = null;
    }
    const token = navTokenRef.current;
    if (token !== null) {
      navTokenRef.current = null;
      setEntries((prev) => prev.filter((item) => item.token !== token));
    }
  }, []);

  const beginNavigationLoading = useCallback(
    (message: string) => {
      if (navFailSafeTimerRef.current) {
        clearTimeout(navFailSafeTimerRef.current);
        navFailSafeTimerRef.current = null;
      }
      seqRef.current += 1;
      const nextToken = seqRef.current;
      const previousToken = navTokenRef.current;
      navTokenRef.current = nextToken;
      const clean = message.trim() || "Loading...";
      setEntries((prev) => {
        const filtered =
          previousToken !== null
            ? prev.filter((item) => item.token !== previousToken)
            : prev;
        return [...filtered, { token: nextToken, message: clean }];
      });
      // Safety net strictly against aborted/cancelled browser navigations so the UI never hangs forever
      navFailSafeTimerRef.current = setTimeout(() => {
        navFailSafeTimerRef.current = null;
        if (navTokenRef.current === nextToken) {
          navTokenRef.current = null;
          setEntries((prev) => prev.filter((item) => item.token !== nextToken));
        }
      }, 15000);
    },
    []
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
