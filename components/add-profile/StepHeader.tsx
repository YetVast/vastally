import { ArrowLeft, Check, X } from "lucide-react";
import styles from "./AddProfile.module.css";

interface StepHeaderProps {
  titleId?: string;
  title: string;
  subtitle: string;
  onBack?: () => void;
  onClose?: () => void;
  isBusy?: boolean;
  /** Everything that has to be done, and the number of the part that comes now. */
  progress?: { parts: string[]; current: number };
}

/** The top of every way to add a profile: a way back, what this step is for, and what follows. */
export function StepHeader({
  titleId,
  title,
  subtitle,
  onBack,
  onClose,
  isBusy = false,
  progress,
}: StepHeaderProps) {
  const Title = onClose ? "h2" : "h1";
  return (
    <header className={styles.header}>
      <div className={styles.headerRow}>
        {onBack && (
          <button
            type="button"
            className={styles.iconActionBtn}
            disabled={isBusy}
            aria-label="Go back"
            data-testid="add-profile-modal-back"
            onClick={onBack}
          >
            <ArrowLeft size={17} aria-hidden="true" />
          </button>
        )}
        <div className={styles.headerTitleGroup}>
          <Title className={styles.title} id={titleId}>
            {title}
          </Title>
          <p className={styles.subtitle}>{subtitle}</p>
        </div>
        {onClose && (
          <button
            type="button"
            className={`${styles.iconActionBtn} ${styles.closeBtn}`}
            disabled={isBusy}
            aria-label="Close Add Profile popup"
            data-testid="add-profile-modal-close"
            onClick={onClose}
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      {progress && (
        <ol className={styles.progress} data-testid="add-profile-progress">
          {progress.parts.map((part, index) => (
            <li
              key={part}
              data-done={index < progress.current || undefined}
              aria-current={index === progress.current ? "step" : undefined}
            >
              <span className={styles.progressDot} aria-hidden="true">
                {index < progress.current ? <Check size={12} strokeWidth={3} /> : index + 1}
              </span>
              {part}
            </li>
          ))}
        </ol>
      )}
    </header>
  );
}
