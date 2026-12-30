import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  FileText,
  Heart,
  Lock,
  Search,
  Share2,
  UsersRound,
} from "lucide-react";
import { MatchArt } from "./MatchArt";
import { Steps, type Step } from "./Steps";
import styles from "./HomePage.module.css";

/** Where the main button leads: to sign in, or to where a signed-in visitor works. */
export interface HomeEntry {
  href: string;
  label: string;
  isSignIn?: boolean;
}

const STEPS: Step[] = [
  {
    Icon: UsersRound,
    title: "Join your bureau",
    text: "Open the address your bureau gave you and sign in with Google. The bureau confirms that it knows you.",
  },
  {
    Icon: FileText,
    title: "Add a bio-data",
    text: "Paste it, upload a PDF, Word file or photo, or type it in. The details are sorted for you to check.",
  },
  {
    Icon: Search,
    title: "Look through matches",
    text: "Filter by date of birth, save the profiles you like and keep private notes about them.",
  },
  {
    Icon: Heart,
    title: "Show interest",
    text: "Once the other side accepts, contact details open up for both families.",
  },
];

const FEATURES: Step[] = [
  {
    Icon: BadgeCheck,
    title: "Checked by people",
    text: "Unit administrators review the bio-data they receive and mark every profile they have verified.",
  },
  {
    Icon: Lock,
    title: "Private by default",
    text: "Your notes, saved and hidden profiles are for your eyes only. Contact details wait until both sides agree or the bureau shares them.",
  },
  {
    Icon: Share2,
    title: "Shared on your terms",
    text: "Send a profile to family by link. You choose what it shows, and you can end the link at any time.",
  },
  {
    Icon: Building2,
    title: "Every bureau on its own",
    text: "Bureaus work independently of each other. Members and profiles of one are never mixed with another's.",
  },
];

const BUREAU_POINTS = [
  "Decide who becomes a member",
  "Import many bio-data in one go",
  "Verify profiles and keep them up to date",
  "Answer contact requests in one place",
];

function EntryButton({ entry }: { entry: HomeEntry }) {
  const content = (
    <>
      {entry.label}
      <ArrowRight size={18} aria-hidden="true" />
    </>
  );
  // Sign-in leaves the app, so it needs a full page load.
  return entry.isSignIn ? (
    <a href={entry.href} className={styles.primaryAction}>
      {content}
    </a>
  ) : (
    <Link href={entry.href} className={styles.primaryAction}>
      {content}
    </Link>
  );
}

export function HomePage({ entry }: { entry: HomeEntry | null }) {
  return (
    <div className={styles.page}>
      <section className={styles.hero}>
        <div className={styles.intro}>
          <p className={styles.eyebrow}>VastMatchesVerse</p>
          <h1>
            Vivaha <span>Maha Vedika</span>
          </h1>
          <p className={styles.lead}>
            Find a match through the marriage bureau your family already trusts.
          </p>
          <p className={styles.text}>
            Vivaha Maha Vedika is a home for community-based matrimonial coordination. Each bureau
            looks after its own members, checks their bio-data and helps the right people meet.
          </p>
          <div className={styles.actions}>
            {entry && <EntryButton entry={entry} />}
            <a href="#how-it-works" className={styles.secondaryAction}>
              How it works
            </a>
          </div>
        </div>
        <MatchArt />
      </section>

      <section id="how-it-works" className={styles.section}>
        <h2>From bio-data to first meeting</h2>
        <Steps steps={STEPS} />
      </section>

      <section className={styles.section}>
        <h2>Made for families, run by bureaus</h2>
        <div className={styles.features}>
          {FEATURES.map(({ Icon, title, text }) => (
            <article key={title} className={styles.feature}>
              <span className={styles.featureIcon}>
                <Icon size={22} aria-hidden="true" />
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
          <article className={styles.bureaus}>
            <h3>For bureaus</h3>
            <p>Everything a bureau does in a day, on one dashboard.</p>
            <ul>
              {BUREAU_POINTS.map((point) => (
                <li key={point}>
                  <Check size={16} strokeWidth={3} aria-hidden="true" />
                  {point}
                </li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      {entry?.isSignIn && (
        <section className={styles.closing}>
          <h2>Already with a bureau?</h2>
          <p>Open the address it gave you, or sign in here.</p>
          <EntryButton entry={entry} />
        </section>
      )}
    </div>
  );
}
