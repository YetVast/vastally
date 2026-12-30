import type { ReactNode } from "react";
import styles from "./SaveBar.module.css";

interface SaveBarProps {
  /** What is still missing, or what saving does. */
  hint?: ReactNode;
  /** The buttons. */
  children: ReactNode;
}

/** The buttons of a long form, which stay in view however long the form is. */
export function SaveBar({ hint, children }: SaveBarProps) {
  return (
    <div className={styles.bar}>
      <span className={styles.hint} role="status">
        {hint}
      </span>
      {children}
    </div>
  );
}
