"use client";

import { useEffect, useState, type RefObject } from "react";

const STOPS =
  'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';

/** The windows that are open; the last one lies on top. */
const openWindows: HTMLElement[] = [];

function keepTabInside(event: KeyboardEvent) {
  const top = openWindows.at(-1);
  if (event.key !== "Tab" || !top) return;
  const stops = [...top.querySelectorAll<HTMLElement>(STOPS)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.matches(":disabled") &&
      element.checkVisibility({ visibilityProperty: true })
  );
  const current = document.activeElement;
  const edge = event.shiftKey ? stops[0] : stops.at(-1);
  if (top.contains(current) && current !== edge && !(event.shiftKey && current === top)) return;
  event.preventDefault();
  ((event.shiftKey ? stops.at(-1) : stops[0]) ?? top).focus();
}

/**
 * For a component that is a window for as long as it is there. The keyboard starts inside it, Tab
 * stays in it, and once it closes the keyboard returns to where it was. The element of `ref` needs
 * `tabIndex={-1}`.
 */
export function useWindowFocus(ref: RefObject<HTMLElement | null>): void {
  const [openedFrom] = useState(() =>
    typeof document === "undefined" ? null : document.activeElement
  );
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (!element.contains(document.activeElement)) element.focus({ preventScroll: true });
    if (openWindows.length === 0) document.addEventListener("keydown", keepTabInside);
    openWindows.push(element);
    return () => {
      openWindows.splice(openWindows.indexOf(element), 1);
      if (openWindows.length === 0) document.removeEventListener("keydown", keepTabInside);
      if (openedFrom instanceof HTMLElement && openedFrom.isConnected) {
        openedFrom.focus({ preventScroll: true });
      }
    };
  }, [ref, openedFrom]);
}
