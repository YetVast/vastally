"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import styles from "./ThemeToggle.module.css";

export const VMV_THEME_STORAGE_KEY = "vmv-theme";
export type VmvTheme = "light" | "dark";

function readInitialTheme(): VmvTheme {
  if (typeof window === "undefined") return "light";
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark") return "dark";
  try {
    return window.localStorage.getItem(VMV_THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

/**
 * Navbar theme toggle button (Sun = Light default, Moon = Dark).
 * Never inherits `prefers-color-scheme`; persists only explicit user selection.
 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<VmvTheme>("light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const resolved = readInitialTheme();
    document.documentElement.setAttribute("data-theme", resolved);
    setTheme(resolved);
    setMounted(true);
  }, []);

  const handleToggle = () => {
    const next: VmvTheme = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    try {
      window.localStorage.setItem(VMV_THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota/privacy mode failures
    }
  };

  const isDark = mounted && theme === "dark";

  return (
    <button
      type="button"
      className={styles.toggleBtn}
      onClick={handleToggle}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      data-testid="theme-toggle-btn"
      data-theme-state={isDark ? "dark" : "light"}
    >
      {isDark ? (
        <Moon size={16} aria-hidden="true" />
      ) : (
        <Sun size={16} aria-hidden="true" />
      )}
    </button>
  );
}
