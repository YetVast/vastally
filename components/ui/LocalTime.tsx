"use client";

import { useSyncExternalStore } from "react";

const never = () => () => {};

/** A moment in the visitor's own time and language, which only their browser knows. */
export function LocalTime({ value }: { value: string }) {
  const text = useSyncExternalStore(
    never,
    () => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }),
    () => ""
  );
  return <time dateTime={value}>{text}</time>;
}
