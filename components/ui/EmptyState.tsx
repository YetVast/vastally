import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import styles from "./EmptyState.module.css";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  /** What to expect here, or what to do next. */
  children: ReactNode;
  /** Buttons or links. */
  actions?: ReactNode;
  testId?: string;
}

/** Stands where a list would be, and says what belongs there. */
export function EmptyState({ icon: Icon, title, children, actions, testId }: EmptyStateProps) {
  return (
    <section className={styles.empty} data-testid={testId}>
      <span className={styles.icon} aria-hidden="true">
        <Icon size={30} />
      </span>
      <h2>{title}</h2>
      <p>{children}</p>
      {actions && <div className={styles.actions}>{actions}</div>}
    </section>
  );
}
