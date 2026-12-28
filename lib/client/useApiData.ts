"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "@/lib/errors";
import { apiJson } from "./api";

interface Loaded<T> {
  /** The address that the last answer came from. */
  url: string | null;
  data: T | null;
  error: string;
}

/**
 * Loads data from the app's own API, and again whenever the address changes. What was loaded
 * last stays available while something newer is on its way. Without an address nothing is loaded.
 */
export function useApiData<T>(url: string | null, fallbackError: string) {
  const [loaded, setLoaded] = useState<Loaded<T>>({ url: null, data: null, error: "" });
  const [isReloading, setIsReloading] = useState(false);
  const requestRef = useRef<AbortController | null>(null);

  /** Answers the data, or `null` when that failed or something newer was asked for. */
  const load = useCallback((): Promise<T | null> => {
    requestRef.current?.abort();
    if (!url) return Promise.resolve(null);
    const request = new AbortController();
    requestRef.current = request;
    return apiJson<T>(url, { signal: request.signal, errorMessage: fallbackError }).then(
      (data) => {
        if (request.signal.aborted) return null;
        setLoaded({ url, data, error: "" });
        return data;
      },
      (problem) => {
        if (!request.signal.aborted) {
          const error = errorMessage(problem, fallbackError);
          setLoaded(({ data }) => ({ url, data, error }));
        }
        return null;
      }
    );
  }, [url, fallbackError]);

  useEffect(() => {
    void load();
    return () => requestRef.current?.abort();
  }, [load]);

  const reload = async () => {
    setIsReloading(true);
    const data = await load();
    setIsReloading(false);
    return data;
  };

  /** Shows a change at once, without asking the server again. */
  const change = (update: (data: T) => T) =>
    setLoaded((current) => (current.data ? { ...current, data: update(current.data) } : current));

  return {
    data: loaded.data,
    error: loaded.url === url ? loaded.error : "",
    isLoading: loaded.url !== url || isReloading,
    reload,
    change,
  };
}
