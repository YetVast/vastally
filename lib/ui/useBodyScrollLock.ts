"use client";

import { useEffect } from "react";

let activeLockCount = 0;
let savedBodyOverflow = "";
let savedHtmlOverflow = "";

/**
 * Ref-counted background page scroll lock for stacked modals/lightboxes.
 * Ensures opening a photo lightbox inside a profile modal and then closing it
 * keeps background page scrolling locked until the outer modal also closes.
 */
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked || typeof document === "undefined") return;

    if (activeLockCount === 0) {
      savedBodyOverflow = document.body.style.overflow;
      savedHtmlOverflow = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
    }
    activeLockCount += 1;

    return () => {
      activeLockCount = Math.max(0, activeLockCount - 1);
      if (activeLockCount === 0) {
        document.body.style.overflow = savedBodyOverflow;
        document.documentElement.style.overflow = savedHtmlOverflow;
      }
    };
  }, [locked]);
}
