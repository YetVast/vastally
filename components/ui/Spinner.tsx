import { Loader2 } from "lucide-react";
import styles from "./Spinner.module.css";

/** Shows that something is still running. The text beside it says what. */
export function Spinner({ size = 14, color }: { size?: number; color?: string }) {
  return <Loader2 size={size} color={color} className={styles.spinner} aria-hidden="true" />;
}
