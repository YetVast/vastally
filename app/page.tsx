import styles from "./HomePage.module.css";

export default function HomePage() {
  return (
    <section className={styles.landingContainer} aria-label="VastAlly">
      <p className={styles.brandEyebrow}>Yet Vast Solutions</p>
      <h1 className={styles.title}>VastAlly</h1>
      <p className={styles.description}>
        VastAlly is a structured bio-data profile management and matrimony coordination platform
        built by Yet Vast Solutions for community matrimony units and match seekers.
      </p>
    </section>
  );
}
