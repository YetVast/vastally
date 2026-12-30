"use client";

import { useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { useResetOnChange } from "@/lib/ui/useResetOnChange";
import styles from "./TabSearchBar.module.css";

interface TabSearchBarProps {
  /** Currently executed search term */
  activeQuery: string;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  /** Controlled expanded state optional; defaults to internal */
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  onSubmitSearch: (query: string) => void;
  onClearSearch: () => void;
  /** When true, renders the collapsed button inline so it shares a horizontal row with Filter controls. */
  inline?: boolean;
  testIdPrefix?: string;
}

/**
 * Shared expandable search control used across every Seeker tab and UnitAdmin dashboard.
 *
 * - Collapsed: Search button inline with Filter controls (or centered when standalone).
 * - Expanded: Red X/Close (extreme left) | full-width purple-highlighted auto-focused input | Search button (extreme right).
 * - Submitting blurs the input to dismiss the mobile keyboard before executing the search.
 */
export function TabSearchBar({
  activeQuery,
  placeholder = "Search by name, occupation, education, or location...",
  ariaLabel = "Search profiles",
  disabled = false,
  expanded: controlledExpanded,
  onExpandedChange,
  onSubmitSearch,
  onClearSearch,
  inline = false,
  testIdPrefix = "tab-search",
}: TabSearchBarProps) {
  const [internalExpanded, setInternalExpanded] = useState(Boolean(activeQuery));
  const [draft, setDraft] = useState(activeQuery);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isExpanded =
    controlledExpanded !== undefined ? controlledExpanded : internalExpanded;

  const setExpanded = (next: boolean) => {
    if (controlledExpanded === undefined) {
      setInternalExpanded(next);
    }
    onExpandedChange?.(next);
  };

  useResetOnChange(activeQuery, () => setDraft(activeQuery));

  useEffect(() => {
    if (isExpanded) {
      // Focus automatically when entering search mode
      inputRef.current?.focus();
    }
  }, [isExpanded]);

  const handleOpen = () => {
    setDraft(activeQuery);
    setExpanded(true);
  };

  const handleClose = () => {
    inputRef.current?.blur();
    const hadActive = Boolean(activeQuery.trim());
    setDraft("");
    setExpanded(false);
    if (hadActive) {
      onClearSearch();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    // Dismiss mobile virtual keyboard immediately on submit
    inputRef.current?.blur();
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const trimmed = draft.trim();
    if (!trimmed) {
      if (activeQuery.trim()) {
        onClearSearch();
      }
      return;
    }
    onSubmitSearch(trimmed);
  };

  if (!isExpanded) {
    return (
      <div
        className={`${styles.searchRowCollapsed} ${
          inline ? styles.searchRowInline : ""
        }`}
        data-testid={`${testIdPrefix}-collapsed`}
      >
        <button
          type="button"
          className={`${styles.searchTriggerBtn} ${
            activeQuery.trim() ? styles.searchTriggerBtnActive : ""
          }`}
          onClick={handleOpen}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-expanded={false}
          data-testid={`${testIdPrefix}-open-btn`}
        >
          <Search size={16} aria-hidden="true" />
          <span className={styles.searchLabel}>Search</span>
          {activeQuery.trim() && (
            <span className={styles.activeQueryPill} title={activeQuery.trim()}>
              {activeQuery.trim()}
            </span>
          )}
        </button>
      </div>
    );
  }

  return (
    <form
      role="search"
      aria-label={ariaLabel}
      className={styles.expandedForm}
      onSubmit={handleSubmit}
      data-testid={`${testIdPrefix}-expanded-form`}
    >
      <button
        type="button"
        className={styles.closeBtn}
        onClick={handleClose}
        aria-label="Close search"
        data-testid={`${testIdPrefix}-close-btn`}
      >
        <X size={18} aria-hidden="true" />
      </button>

      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoFocus
        autoComplete="off"
        className={styles.searchInput}
        placeholder={placeholder}
        aria-label={ariaLabel}
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            handleClose();
          }
        }}
        data-testid={`${testIdPrefix}-input`}
      />

      <button
        type="submit"
        className={styles.submitBtn}
        disabled={disabled}
        aria-label="Submit search"
        data-testid={`${testIdPrefix}-submit-btn`}
      >
        <Search size={16} aria-hidden="true" />
        <span className={styles.submitLabel}>Search</span>
      </button>
    </form>
  );
}
