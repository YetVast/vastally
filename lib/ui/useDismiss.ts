"use client";

import { useEffect, useRef, type RefObject } from "react";

/** What Escape closes; the last one opened comes first. */
const openLayers: Array<RefObject<() => void>> = [];

function closeTopLayer(event: KeyboardEvent) {
  const top = openLayers.at(-1);
  if (event.key !== "Escape" || !top) return;
  event.preventDefault();
  event.stopPropagation();
  top.current();
}

/**
 * Calls `onEscape` when Escape is pressed while `isActive`. When windows and menus lie on top of
 * each other, only the one opened last is told.
 */
export function useEscapeKey(isActive: boolean, onEscape: () => void): void {
  const handler = useRef(onEscape);
  handler.current = onEscape;
  useEffect(() => {
    if (!isActive) return;
    if (openLayers.length === 0) document.addEventListener("keydown", closeTopLayer, true);
    openLayers.push(handler);
    return () => {
      openLayers.splice(openLayers.indexOf(handler), 1);
      if (openLayers.length === 0) document.removeEventListener("keydown", closeTopLayer, true);
    };
  }, [isActive]);
}

/** Closes a menu on Escape or a click elsewhere; the answer goes on the element around the menu. */
export function useCloseOnOutsideClick<T extends HTMLElement = HTMLDivElement>(
  isOpen: boolean,
  close: () => void
): RefObject<T | null> {
  const ref = useRef<T>(null);
  const handler = useRef(close);
  handler.current = close;
  useEscapeKey(isOpen, close);
  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) handler.current();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen]);
  return ref;
}
