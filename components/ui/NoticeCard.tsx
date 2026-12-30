import type { ButtonHTMLAttributes, ReactNode } from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import styles from "./NoticeCard.module.css";

interface NoticeCardProps {
  title: string;
  children: ReactNode;
  icon?: ReactNode;
  tone?: "info" | "warning" | "danger";
  actions?: ReactNode;
  role?: "alert";
  testId?: string;
}

/** Centred message card shared by every "you can't see this page" and sign-in screen. */
export function NoticeCard({
  title,
  children,
  icon,
  tone = "info",
  actions,
  role,
  testId,
}: NoticeCardProps) {
  return (
    <div
      className={tone === "info" ? styles.card : `${styles.card} ${styles[tone]}`}
      role={role}
      data-testid={testId}
    >
      {icon && <div className={styles.icon}>{icon}</div>}
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.body}>{children}</div>
      {actions && <div className={styles.actions}>{actions}</div>}
    </div>
  );
}

interface NoticeLinkProps {
  href: string;
  children: ReactNode;
  variant?: "primary" | "secondary";
  /** API routes (sign-in, unit entry) need a full page load instead of client navigation. */
  fullPageLoad?: boolean;
  testId?: string;
}

export function NoticeLink({
  href,
  children,
  variant = "primary",
  fullPageLoad = false,
  testId,
}: NoticeLinkProps) {
  const className = variant === "primary" ? styles.primaryLink : styles.secondaryLink;
  return fullPageLoad ? (
    <a href={href} className={className} data-testid={testId}>
      {children}
    </a>
  ) : (
    <Link href={href} className={className} data-testid={testId}>
      {children}
    </Link>
  );
}

/** For notices of which the main step is not a page but something to do. */
export function NoticeButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={styles.primaryLink} {...props} />;
}

interface ErrorBannerProps {
  message?: string | null;
  title?: string;
  /** What can be done about it. */
  children?: ReactNode;
}

/** Says what went wrong, or nothing while there is no message. */
export function ErrorBanner({ message, title, children }: ErrorBannerProps) {
  if (!message) return null;
  return (
    <div className={styles.errorBanner} role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <div>
        {title && <strong>{title} </strong>}
        <span>{message}</span>
        {children}
      </div>
    </div>
  );
}
