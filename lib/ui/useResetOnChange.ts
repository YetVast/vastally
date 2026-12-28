"use client";

import { useState } from "react";

/**
 * Calls `reset` when `value` differs from the last render, before anything is shown. For state
 * that has to start afresh when a property changes.
 */
export function useResetOnChange<T>(value: T, reset: () => void): void {
  const [previous, setPrevious] = useState(value);
  if (!Object.is(previous, value)) {
    setPrevious(value);
    reset();
  }
}
