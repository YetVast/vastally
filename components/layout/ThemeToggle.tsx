"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import styles from "./ThemeToggle.module.css";

/** A script in the page's head reads this before anything is drawn. */
const STORAGE_KEY = "vmv-theme";
const ATTRIBUTE = "data-theme";

const isDarkTheme = () => document.documentElement.getAttribute(ATTRIBUTE) === "dark";

function onThemeChange(listener: () => void) {
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, { attributeFilter: [ATTRIBUTE] });
  return () => observer.disconnect();
}

function toggleTheme() {
  const theme = isDarkTheme() ? "light" : "dark";
  const apply = () => document.documentElement.setAttribute(ATTRIBUTE, theme);
  // The old and the new colours melt into each other where the browser can do that.
  if (document.startViewTransition) document.startViewTransition(apply);
  else apply();
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // The browser keeps nothing, for example in private mode; the choice lasts for this page.
  }
}

/**
 * Navbar theme toggle button (Sun = Light default, Moon = Dark).
 * Never inherits `prefers-color-scheme`; persists only explicit user selection.
 */
export function ThemeToggle() {
  const isDark = useSyncExternalStore(onThemeChange, isDarkTheme, () => false);
  const label = isDark ? "Switch to light theme" : "Switch to dark theme";

  return (
    <button
      type="button"
      className={styles.toggleBtn}
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      data-testid="theme-toggle-btn"
      data-theme-state={isDark ? "dark" : "light"}
    >
      {isDark ? <Moon size={17} aria-hidden="true" /> : <Sun size={17} aria-hidden="true" />}
    </button>
  );
}
