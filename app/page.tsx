import styles from "./HomePage.module.css";

export default function HomePage() {
  return (
    <section className={styles.landingContainer} aria-label="VMV – Vast Matches Verse">
      <header className={styles.heroHeader}>
        <h1 className={styles.title} aria-label="Vast Matches Verse">
          <span>Vast</span>
          <span>Matches</span>
          <span>Verse</span>
        </h1>
        <h2 className={styles.subtitleHeading} aria-label="Vivaha Maha Vedhika">
          <span>Vivaha</span>
          <span>Maha</span>
          <span>Vedhika</span>
        </h2>
      </header>

      <div className={styles.descriptionBody}>
        <p className={styles.leadDescription}>
          VMV – Vast Matches Verse (Vivaha Maha Vedhika) is a structured matrimonial
          coordination and bio-data profile management platform built by Yet Vast Solutions
          to bring clarity, trust, and organization to community matchmaking.
        </p>
        <p className={styles.description}>
          Designed around community-based matrimonial coordination rather than an unmoderated
          open directory, VMV enables trusted communities to maintain accurate, verified
          candidate profiles within accountable, purpose-built environments.
        </p>
        <p className={styles.description}>
          Within the VMV platform, individual matrimonial units such as VastAlly and
          VastAlliance operate independently with their own dedicated workspaces, unit-level
          configuration, and isolated bio-data directories, while sharing VMV&apos;s unified
          authentication and platform governance.
        </p>
        <p className={styles.description}>
          Designated unit administrators oversee each unit by reviewing submitted bio-data,
          curating approved profiles, and coordinating matches for their members, while
          seekers submit their profiles, explore approved matches, and connect through
          verified, unit-coordinated channels.
        </p>
      </div>
    </section>
  );
}
