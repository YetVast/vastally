import { BadgeCheck, Heart } from "lucide-react";
import {
  DEFAULT_BRIDE_IMAGE_PATH,
  DEFAULT_GROOM_IMAGE_PATH,
} from "@/lib/seeker/default-profile-images";
import styles from "./MatchArt.module.css";

const PETALS = Array.from({ length: 16 }, (_, index) => index * (360 / 16));

/** Two rounds of petals around a circle, like the patterns that are drawn for a wedding. */
function Mandala() {
  return (
    <svg className={styles.mandala} viewBox="-200 -200 400 400">
      {PETALS.map((angle) => (
        <g key={angle} transform={`rotate(${angle})`}>
          <path d="M0 -92 C30 -128 24 -168 0 -194 C-24 -168 -30 -128 0 -92Z" />
          <path d="M0 -70 C16 -90 13 -110 0 -124 C-13 -110 -16 -90 0 -70Z" transform="rotate(11.25)" />
          <circle cy={-140} r={3.5} />
        </g>
      ))}
      <circle r={62} />
      <circle r={196} />
    </svg>
  );
}

function ProfileCard({ image, side }: { image: string; side: "bride" | "groom" }) {
  return (
    <div className={`${styles.card} ${styles[side]}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image} alt="" width={720} height={720} />
      <span className={styles.line} />
      <span className={styles.shortLine} />
    </div>
  );
}

/** A picture of what the app is for: two profiles that find each other. */
export function MatchArt() {
  return (
    <div className={styles.art} aria-hidden="true">
      <Mandala />
      <ProfileCard image={DEFAULT_BRIDE_IMAGE_PATH} side="bride" />
      <ProfileCard image={DEFAULT_GROOM_IMAGE_PATH} side="groom" />
      <span className={styles.heart}>
        <Heart size={26} fill="currentColor" />
      </span>
      <span className={`${styles.chip} ${styles.verified}`}>
        <BadgeCheck size={16} />
        Verified
      </span>
      <span className={`${styles.chip} ${styles.accepted}`}>
        <Heart size={14} fill="currentColor" />
        Interest accepted
      </span>
    </div>
  );
}
