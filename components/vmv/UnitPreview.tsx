import { DefaultProfileImage } from "@/components/seeker/DefaultProfileImage";
import type { UnitDraft } from "./UnitEditorForm";
import { shownPictureUrl } from "./UnitPictureField";
import styles from "./UnitEditor.module.css";

/** What is about to be saved, before it is saved. */
export function UnitPreview({ draft }: { draft: UnitDraft }) {
  return (
    <section className={styles.preview} aria-label="Preview of the unit">
      <header>
        <span>/{draft.slug}</span>
        <h2>{draft.name}</h2>
        {draft.description && <p>{draft.description}</p>}
      </header>
      <dl>
        <dt>Administrators</dt>
        {draft.emails.map((email) => (
          <dd key={email}>{email}</dd>
        ))}
        <dt>Phone Number</dt>
        <dd>{draft.phone || "None"}</dd>
      </dl>
      <div className={styles.previewPictures}>
        {(["bride", "groom"] as const).map((slot) => (
          <figure key={slot}>
            <DefaultProfileImage
              profileType={slot === "bride" ? "BRIDE" : "GROOM"}
              src={shownPictureUrl(draft[slot])}
              className={styles.picture}
            />
            <figcaption>{slot === "bride" ? "Bride" : "Groom"}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
