import type { LucideIcon } from "lucide-react";
import styles from "./Steps.module.css";

export interface Step {
  Icon: LucideIcon;
  title: string;
  text: string;
}

/** What to do first, second and so on, side by side or below each other on phones. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <ol className={styles.steps}>
      {steps.map(({ Icon, title, text }) => (
        <li key={title} className={styles.step}>
          <span className={styles.tile}>
            <Icon size={24} aria-hidden="true" />
          </span>
          <div>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
