"use client";

import { extractPhoneActionLinks } from "@/lib/document-processing/normalization/phoneNormalizer";
import styles from "./DocumentProcessing.module.css";
import { MessageCircle, Phone } from "lucide-react";

interface ContactActionLinksProps {
  value: string;
  label?: string;
}

/**
 * Renders working Phone (`tel:`) and WhatsApp (`https://wa.me/...`) icon links
 * for valid phone numbers. Renders nothing for empty, email, address, or invalid values.
 */
export function ContactActionLinks({ value, label }: ContactActionLinksProps) {
  const actions = extractPhoneActionLinks(value);
  if (actions.length === 0) return null;

  return (
    <span className={styles.contactActionsGroup}>
      {actions.map((action) => (
        <span key={action.e164Number} className={styles.contactActionsGroup}>
          <a
            href={action.telHref}
            className={styles.contactActionLink}
            aria-label={`Call ${label ? `${label} ` : ""}${action.e164Number}`}
            title={`Call ${action.e164Number}`}
          >
            <Phone size={15} />
          </a>
          <a
            href={action.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`${styles.contactActionLink} ${styles.contactActionWhatsapp}`}
            aria-label={`WhatsApp ${label ? `${label} ` : ""}${action.e164Number}`}
            title={`Chat on WhatsApp (${action.e164Number})`}
          >
            <MessageCircle size={15} />
          </a>
        </span>
      ))}
    </span>
  );
}
