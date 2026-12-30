"use client";

import { useEffect, useEffectEvent, useRef, type RefObject } from "react";

/** What Escape closes; the last one opened comes first. */
const openLayers: Array<() => void> = [];

function closeTopLayer(event: KeyboardEvent) {
  const top = openLayers.at(-1);
  if (event.key !== "Escape" || !top) return;
  event.preventDefault();
  event.stopPropagation();
  top();
}

/**
 * Calls `onEscape` when Escape is pressed while `isActive`. When windows and menus lie on top of
 * each other, only the one opened last is told.
 */
export function useEscapeKey(isActive: boolean, onEscape: () => void): void {
  const escape = useEffectEvent(onEscape);
  useEffect(() => {
    if (!isActive) return;
    const layer = () => escape();
    if (openLayers.length === 0) document.addEventListener("keydown", closeTopLayer, true);
    openLayers.push(layer);
    return () => {
      openLayers.splice(openLayers.indexOf(layer), 1);
      if (openLayers.length === 0) document.removeEventListener("keydown", closeTopLayer, true);
    };
  }, [isActive]);
}

/**
 * Closes a menu on Escape, on a click elsewhere and when the keyboard goes on to something else.
 * The answer goes on the element around the menu.
 */
export function useCloseOnOutsideClick<T extends HTMLElement = HTMLDivElement>(
  isOpen: boolean,
  close: () => void
): RefObject<T | null> {
  const ref = useRef<T>(null);
  const closeMenu = useEffectEvent(close);
  useEscapeKey(isOpen, close);
  useEffect(() => {
    if (!isOpen) return;
    const onElsewhere = ({ type, target }: Event) => {
      const menu = ref.current;
      if (!menu || !(target instanceof Node) || menu.contains(target)) return;
      // A click on plain text in the menu gives the keyboard to the window around it.
      if (type === "focusin" && target.contains(menu)) return;
      closeMenu();
    };
    document.addEventListener("pointerdown", onElsewhere);
    document.addEventListener("focusin", onElsewhere);
    return () => {
      document.removeEventListener("pointerdown", onElsewhere);
      document.removeEventListener("focusin", onElsewhere);
    };
  }, [isOpen]);
  return ref;
}
