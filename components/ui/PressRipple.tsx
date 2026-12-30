"use client";

import { useEffect } from "react";
import { prefersReducedMotion } from "@/lib/ui/motion";

/**
 * Lets a circle of light spread over any button or button-like link from where it is pressed. It is
 * drawn above the button, in an element of its own, so no component has to do anything for it.
 */
export function PressRipple() {
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const pressed = event.target.closest<HTMLElement>("button, summary, a[href]");
      if (!pressed || pressed.matches(":disabled") || prefersReducedMotion()) return;
      const style = getComputedStyle(pressed);
      if (style.display.startsWith("inline") && !style.display.includes("flex")) return;

      const { left, top, width, height } = pressed.getBoundingClientRect();
      const ripple = document.createElement("span");
      ripple.className = "vmvRipple";
      ripple.setAttribute("aria-hidden", "true");
      Object.assign(ripple.style, {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
        borderRadius: style.borderRadius,
        color: style.color,
      });
      ripple.style.setProperty("--ripple-x", `${event.clientX - left}px`);
      ripple.style.setProperty("--ripple-y", `${event.clientY - top}px`);
      ripple.style.setProperty("--ripple-size", `${Math.hypot(width, height) * 2}px`);
      ripple.addEventListener("animationend", () => ripple.remove());
      document.body.append(ripple);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  return null;
}
