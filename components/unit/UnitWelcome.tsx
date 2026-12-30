import type { ReactNode } from "react";
import { ArrowRight, HeartHandshake, ShieldCheck, UserRoundCheck } from "lucide-react";
import { MatchArt } from "@/components/home/MatchArt";
import { Steps, type Step } from "@/components/home/Steps";
import { ErrorBanner } from "@/components/ui/NoticeCard";
import { signInHref } from "@/lib/vmv/unit-paths";
import styles from "./UnitWelcome.module.css";

const JOINING: Step[] = [
  {
    Icon: ShieldCheck,
    title: "Sign in",
    text: "Use your Google account. Yet Vast Auth checks that it is really you.",
  },
  {
    Icon: UserRoundCheck,
    title: "Get approved",
    text: "The bureau confirms your request. If it has invited you by email, you are in right away.",
  },
  {
    Icon: HeartHandshake,
    title: "Meet your matches",
    text: "Add a bio-data and see the profiles that fit it.",
  },
];

interface UnitWelcomeProps {
  unitDisplayName: string;
  title: string;
  children: ReactNode;
  /** The page that opens after signing in. */
  returnTo: string;
  errorMessage?: string;
  /** For the front page of a bureau, which newcomers see first. */
  showsJoining?: boolean;
}

/** What a bureau shows to people who are not signed in. */
export function UnitWelcome({
  unitDisplayName,
  title,
  children,
  returnTo,
  errorMessage,
  showsJoining = false,
}: UnitWelcomeProps) {
  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.intro}>
          <ErrorBanner message={errorMessage} />
          <p className={styles.eyebrow}>{unitDisplayName}</p>
          <h1>{title}</h1>
          <p className={styles.text}>{children}</p>
          <a href={signInHref(returnTo)} className={styles.signIn}>
            Sign in with Google
            <ArrowRight size={18} aria-hidden="true" />
          </a>
          <p className={styles.hint}>
            <ShieldCheck size={15} aria-hidden="true" />
            Your sign-in is handled by Yet Vast Auth.
          </p>
        </div>
        <MatchArt />
      </section>
      {showsJoining && (
        <section className={styles.joining}>
          <h2 className="vmvReadAloud">How to join</h2>
          <Steps steps={JOINING} />
        </section>
      )}
    </div>
  );
}
