import type { ReactNode } from "react";
import styles from "./Switch.module.css";

interface SwitchProps {
  label: string;
  /** What it means as it stands now. */
  hint?: ReactNode;
  isOn: boolean;
  isDisabled?: boolean;
  onChange: (isOn: boolean) => void;
  testId?: string;
}

/** Turns one thing on or off at once. For a choice that is sent with a form, use a checkbox. */
export function Switch({ label, hint, isOn, isDisabled = false, onChange, testId }: SwitchProps) {
  return (
    <label className={styles.switch}>
      <span className={styles.text}>
        <span className={styles.label}>{label}</span>
        {hint && <span className={styles.hint}>{hint}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={isOn}
        disabled={isDisabled}
        onChange={(event) => onChange(event.target.checked)}
        data-testid={testId}
      />
    </label>
  );
}
