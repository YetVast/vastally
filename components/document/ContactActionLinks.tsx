"use client";

import {
  extractPhoneActionLinks,
  normalizeEmail,
} from "@/lib/document-processing/normalization/phoneNormalizer";
import styles from "./DocumentProcessing.module.css";
import { Mail, MessageCircle, Phone } from "lucide-react";

interface ContactActionLinksProps {
  value: string;
  label?: string;
}

/** Links to call, message or email somebody, if a contact detail holds a number or an email. */
export function ContactActionLinks({ value, label }: ContactActionLinksProps) {
  const actions = extractPhoneActionLinks(value);
  const email = actions.length === 0 ? normalizeEmail(value) : null;

  if (actions.length === 0 && !email) return null;

  return (
    <span className={styles.contactActionsGroup}>
      {actions.map((action) => (
        <span key={action.number} className={styles.contactActionsGroup}>
          <a
            href={action.telHref}
            className={styles.contactActionLink}
            aria-label={`Call ${label ? `${label} ` : ""}${action.number}`}
            title={`Call ${action.number}`}
          >
            <Phone size={15} />
          </a>
          {action.whatsappHref && (
            <a
              href={action.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className={`${styles.contactActionLink} ${styles.contactActionWhatsapp}`}
              aria-label={`WhatsApp ${label ? `${label} ` : ""}${action.number}`}
              title={`Chat on WhatsApp (${action.number})`}
            >
              <MessageCircle size={15} />
            </a>
          )}
        </span>
      ))}
      {email && (
        <a
          href={`mailto:${encodeURIComponent(email)}`}
          className={styles.contactActionLink}
          aria-label={`Email ${label ? `${label} ` : ""}${email}`}
          title={`Email ${email}`}
        >
          <Mail size={15} />
        </a>
      )}
    </span>
  );
}
