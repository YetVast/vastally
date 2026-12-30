import type { ReactNode } from "react";
import { Brand, PLATFORM_NAME } from "@/components/layout/Brand";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import type { ShareUnitContext } from "@/lib/seeker/share";
import { unitPaths } from "@/lib/vmv/unit-paths";
import styles from "./SharedProfileFrame.module.css";

interface SharedProfileFrameProps {
  unit: ShareUnitContext;
  /** Shown at the top right, such as a way back. */
  action?: ReactNode;
  testId: string;
  children: ReactNode;
}

/** A page with one profile. It has no menu, and says which bureau the profile comes from. */
export function SharedProfileFrame({ unit, action, testId, children }: SharedProfileFrameProps) {
  return (
    <div className={styles.page} data-testid={testId}>
      <header className={styles.header}>
        <Brand
          href={unitPaths(unit.unitSlug).home}
          title={unit.unitDisplayName}
          subtitle={PLATFORM_NAME}
        />
        <div className={styles.actions}>
          {action}
          <ThemeToggle />
        </div>
      </header>
      {children}
    </div>
  );
}
