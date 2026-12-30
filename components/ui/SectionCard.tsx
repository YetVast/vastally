import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import styles from "./SectionCard.module.css";

interface SectionCardProps {
  id?: string;
  icon: LucideIcon;
  title: string;
  /** One sentence on what the section is for. */
  hint?: ReactNode;
  /** A badge or button across from the title. */
  action?: ReactNode;
  testId?: string;
  children: ReactNode;
}

/** One section of a long page or form. */
export function SectionCard(props: SectionCardProps) {
  const { id, icon: Icon, title, hint, action, testId, children } = props;
  return (
    <section id={id} className={styles.card} aria-label={title} data-testid={testId}>
      <header className={styles.header}>
        <span className={styles.icon} aria-hidden="true">
          <Icon size={18} />
        </span>
        <div className={styles.heading}>
          <h2>{title}</h2>
          {hint && <p>{hint}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
