import Link from "next/link";
import { initialsOf } from "@/lib/ui/initials";
import styles from "./Brand.module.css";

export const PLATFORM_NAME = "Vivaha Maha Vedika";

interface BrandProps {
  href: string;
  /** The name of the platform or of a bureau. */
  title: string;
  subtitle: string;
}

export function Brand({ href, title, subtitle }: BrandProps) {
  return (
    <Link href={href} className={styles.brand}>
      <div className={styles.logo} aria-hidden="true">
        {title === PLATFORM_NAME ? "VMV" : initialsOf(title)}
      </div>
      <div className={styles.text}>
        <span className={styles.title}>{title}</span>
        <span className={styles.subtitle}>{subtitle}</span>
      </div>
    </Link>
  );
}
