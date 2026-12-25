"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ListChecks,
  Loader2,
  Lock,
  Share2,
  ShieldOff,
  X,
} from "lucide-react";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { useNotification } from "@/components/ui/NotificationToast";
import {
  buildProfileShareMessage,
  buildProfileShareMetadata,
  buildShareProfileUrl,
  copyShareTextToClipboard,
  formatSharePreviewTitle,
  invokeNativeProfileShare,
  type ShareUnitContext,
} from "@/lib/seeker/share";
import {
  applySharePreferencesToProfile,
  mergeShareSelections,
  subtractShareSelectionKeys,
} from "@/lib/seeker/share-items";
import { useBodyScrollLock } from "@/lib/ui/useBodyScrollLock";
import type { CandidateProfileCardDto } from "@/types/alliance";
import type {
  ProfileShareLinkSummaryDto,
  ProfileShareScope,
  ShareSelectedItems,
} from "@/types/profile-share";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";
import { SelectShareItemsModal } from "./SelectShareItemsModal";
import styles from "./ShareProfileModal.module.css";

interface ShareProfileModalProps {
  open: boolean;
  profile: CandidateProfileCardDto | null;
  unit: ShareUnitContext | null;
  onClose: () => void;
  /** When false (e.g. unauthenticated public feed), hides public-notes / selective-share controls. */
  allowPublicNotesOption?: boolean;
  testId?: string;
}

interface GeneratedShareLink {
  shareId: string;
  shareToken: string;
  sharePath: string;
  scope: ProfileShareScope;
  allowsNotes: boolean;
}

type RevokeTarget =
  | { kind: "single"; shareId: string; scopeLabel: string }
  | { kind: "all" };

function resolveShareApiBasePath(unitSlug: string): string {
  const cleanSlug = unitSlug.trim().toLowerCase();
  if (cleanSlug === "vastalliance") return "/api";
  return `/api/units/${encodeURIComponent(cleanSlug)}`;
}

function notifySavedProfilesChanged(profileId: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("vmv:saved-profiles-changed", { detail: { profileId } })
  );
}

function formatShareScopeLabel(scope: ProfileShareScope): string {
  switch (scope) {
    case "VIEW_PROFILE_AND_ADD_NOTES":
    case "VIEW_SELECTED_PROFILE_AND_ADD_NOTES":
      return "Anonymous + Notes";
    case "VIEW_SELECTED_PROFILE":
      return "Authenticated + Selected Items";
    default:
      return "Special Share Link";
  }
}

function formatTimestampShort(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return iso;
  }
}

/**
 * Shared application modal for sharing a profile with strictly decoupled:
 * 1. Content configuration (`selectedItems` + photos — updated IN-PLACE via PATCH so
 *    the share URL NEVER changes when adding, removing, clearing, or applying preferred items)
 * 2. Access configuration (`Anyone Can Add Notes` — ONLY toggling this changes the
 *    access mode and regenerates the sharing URL)
 *
 * Controls layout:
 * - Preview card: bold `Full Name (unit)`, smaller `YYYY-Mmm-DD`, every selected
 *   key-value pair on its own line (zero truncation), and inline horizontal row:
 *   `[ ☐ Add My Preferred Info ] [ Clear ]`
 * - Action bar: `[ Add Info Items ]` and grouped `[ ☐ Anyone Can Add Notes ] [ Revoke Link/s ]`
 *   (`Always Add These Items If Available` lives exclusively inside Add Info Items footer.)
 */
export function ShareProfileModal({
  open,
  profile,
  unit,
  onClose,
  allowPublicNotesOption = true,
  testId = "share-profile-modal",
}: ShareProfileModalProps) {
  useBodyScrollLock(open);

  const { notify } = useNotification();
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const [allowPublicNotes, setAllowPublicNotes] = useState(false);
  const [selectedItems, setSelectedItems] = useState<ShareSelectedItems | null>(null);
  const [savedPreferences, setSavedPreferences] = useState<ShareProfilePreferences | null>(
    null
  );
  const [selectItemsOpen, setSelectItemsOpen] = useState(false);
  const [manageLinksOpen, setManageLinksOpen] = useState(false);
  const [generatedLink, setGeneratedLink] = useState<GeneratedShareLink | null>(null);
  const [activeLinks, setActiveLinks] = useState<ProfileShareLinkSummaryDto[]>([]);
  const [csrfToken, setCsrfToken] = useState<string>("");
  const [toggleBusy, setToggleBusy] = useState(false);
  const [shareLinkError, setShareLinkError] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<RevokeTarget | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const [revokeError, setRevokeError] = useState("");

  // Tracks ONLY the keys/photos added automatically by "Add My Preferred Info",
  // so unchecking removes strictly those while preserving manually chosen items.
  const preferredAddedDetailsRef = useRef<Set<string>>(new Set());
  const preferredAddedPhotosRef = useRef<Set<string>>(new Set());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location?.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  // Reset ephemeral toggle/token/selection state whenever opening for a profile.
  useEffect(() => {
    preferredAddedDetailsRef.current = new Set();
    preferredAddedPhotosRef.current = new Set();
    setCopied(false);
    setAllowPublicNotes(false);
    setSelectedItems(null);
    setSavedPreferences(null);
    setSelectItemsOpen(false);
    setManageLinksOpen(false);
    setGeneratedLink(null);
    setActiveLinks([]);
    setCsrfToken("");
    setToggleBusy(false);
    setShareLinkError("");
    setRevokeTarget(null);
    setRevokeBusy(false);
    setRevokeError("");
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
    };
  }, [open, profile?.profileId]);

  const fetchShareLinksSummary = useCallback(async () => {
    if (!profile || !unit || !allowPublicNotesOption) return null;
    const apiBase = resolveShareApiBasePath(unit.unitSlug);
    const res = await fetch(
      `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
      { method: "GET", cache: "no-store" }
    );
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== "object") return null;

    if (typeof data.csrfToken === "string") {
      setCsrfToken(data.csrfToken);
    }
    const links = Array.isArray(data.activeLinks)
      ? (data.activeLinks as ProfileShareLinkSummaryDto[])
      : [];
    setActiveLinks(links);

    if ("shareProfilePreferences" in data) {
      setSavedPreferences((data.shareProfilePreferences as ShareProfilePreferences) ?? null);
    }

    return data as {
      csrfToken?: string;
      activeLinks?: ProfileShareLinkSummaryDto[];
      activeCount?: number;
      shareProfilePreferences?: ShareProfilePreferences | null;
    };
  }, [profile, unit, allowPublicNotesOption]);

  useEffect(() => {
    if (!open || !profile || !unit || !allowPublicNotesOption) return;
    let cancelled = false;
    void fetchShareLinksSummary().catch(() => {
      if (!cancelled) {
        // Non-fatal: actions will surface errors cleanly if needed.
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, profile, unit, allowPublicNotesOption, fetchShareLinksSummary]);

  // Escape closes top-most open modal cleanly
  useEffect(() => {
    if (!open || revokeTarget || selectItemsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (manageLinksOpen) {
          setManageLinksOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, revokeTarget, selectItemsOpen, manageLinksOpen, onClose]);

  const selectedDetailItems = useMemo(
    () => selectedItems?.details ?? [],
    [selectedItems]
  );

  const selectedPhotoCount = selectedItems?.photoFileIds.length ?? 0;
  const selectedTotalCount = selectedDetailItems.length + selectedPhotoCount;
  const hasSelectedItems = selectedTotalCount > 0;

  const availablePreferred = useMemo(() => {
    if (!profile || !savedPreferences) return null;
    return applySharePreferencesToProfile(profile, savedPreferences);
  }, [profile, savedPreferences]);

  // Checkbox accurately reflects whether all available saved preferred items are currently applied.
  const isPreferredApplied = useMemo(() => {
    if (!availablePreferred) return false;
    const currentDetailKeys = new Set(selectedDetailItems.map((d) => d.key));
    const currentPhotoIds = new Set(selectedItems?.photoFileIds ?? []);
    const allDetailsPresent = availablePreferred.details.every((d) =>
      currentDetailKeys.has(d.key)
    );
    const allPhotosPresent = availablePreferred.photoFileIds.every((id) =>
      currentPhotoIds.has(id)
    );
    return (
      (availablePreferred.details.length > 0 ||
        availablePreferred.photoFileIds.length > 0) &&
      allDetailsPresent &&
      allPhotosPresent
    );
  }, [availablePreferred, selectedDetailItems, selectedItems]);

  const activeShareToken = generatedLink ? generatedLink.shareToken : null;

  const meta = useMemo(() => {
    if (!profile || !unit) return null;
    return buildProfileShareMetadata(profile, unit, activeShareToken);
  }, [profile, unit, activeShareToken]);

  const shareUrl = useMemo(() => {
    if (!profile || !unit) return "";
    return buildShareProfileUrl(unit.unitSlug, profile.profileId, origin, activeShareToken);
  }, [profile, unit, origin, activeShareToken]);

  const shareMessage = useMemo(() => {
    if (!meta || !shareUrl) return "";
    return buildProfileShareMessage(meta, shareUrl, selectedDetailItems);
  }, [meta, shareUrl, selectedDetailItems]);

  // Grow generously so selected Father/Mother/Family/Employment lines remain readable without truncation.
  const messageRows = useMemo(() => {
    const lineCount = shareMessage ? shareMessage.split("\n").length : 3;
    return Math.max(4, Math.min(20, lineCount + 1));
  }, [shareMessage]);

  const managedLinks = useMemo(() => {
    const map = new Map<string, ProfileShareLinkSummaryDto>();
    for (const link of activeLinks) {
      map.set(link.shareId, link);
    }
    if (generatedLink && !map.has(generatedLink.shareId)) {
      map.set(generatedLink.shareId, {
        shareId: generatedLink.shareId,
        scope: generatedLink.scope,
        status: "ACTIVE",
        selectedItemCount: selectedTotalCount,
        expiresAt: null,
        submissionCount: 0,
        lastUsedAt: null,
        createdAt: new Date().toISOString(),
      });
    }
    return Array.from(map.values());
  }, [activeLinks, generatedLink, selectedTotalCount]);

  if (!open || !profile || !unit || !meta) return null;

  const isPrivateProfile = Boolean(
    profile.isPrivateProfile || profile.status === "PRIVATE" || profile.visibility === "PRIVATE"
  );

  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const ensureCsrfToken = async (): Promise<string> => {
    if (csrfToken) return csrfToken;
    const summary = await fetchShareLinksSummary();
    return summary?.csrfToken || "";
  };

  const recordNormalShareAutoSave = async () => {
    if (!allowPublicNotesOption) return;
    try {
      const tokenToUse = await ensureCsrfToken();
      if (!tokenToUse) return;
      const apiBase = resolveShareApiBasePath(unit.unitSlug);
      const res = await fetch(
        `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": tokenToUse,
          },
          body: JSON.stringify({ mode: "record_share", csrfToken: tokenToUse }),
        }
      );
      if (res.ok) {
        notifySavedProfilesChanged(profile.profileId);
      }
    } catch {
      // Non-fatal fallback; copy/share action still completes
    }
  };

  const serializeSelection = (items: ShareSelectedItems | null) =>
    items && (items.details.length > 0 || items.photoFileIds.length > 0)
      ? {
          detailKeys: items.details.map((d) => d.key),
          photoFileIds: items.photoFileIds,
        }
      : null;

  /**
   * Updates content (`selectedItems`) IN-PLACE on the existing active share token via PATCH.
   * NEVER changes the share token, URL, or access permission mode!
   */
  const patchExistingLinkContent = async (
    targetShareId: string,
    nextSelection: ShareSelectedItems | null,
    opts?: { savePreferences?: boolean; silent?: boolean }
  ): Promise<boolean> => {
    setToggleBusy(true);
    setShareLinkError("");
    try {
      const tokenToUse = await ensureCsrfToken();
      if (!tokenToUse) {
        throw new Error("Please sign in to update shared info items.");
      }
      const apiBase = resolveShareApiBasePath(unit.unitSlug);
      const res = await fetch(
        `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links/${encodeURIComponent(targetShareId)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": tokenToUse,
          },
          body: JSON.stringify({
            selectedItems: serializeSelection(nextSelection),
            ...(opts?.savePreferences ? { savePreferences: true } : {}),
            csrfToken: tokenToUse,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to update shared info items.");
      }

      if (data.savedPreferences !== undefined) {
        setSavedPreferences((data.savedPreferences as ShareProfilePreferences) ?? null);
      }
      void fetchShareLinksSummary().catch(() => {});

      if (!opts?.silent) {
        notify({
          type: "success",
          message: opts?.savePreferences
            ? "Updated shared items and saved your preferences (link unchanged)."
            : "Updated shared items (same link unchanged).",
        });
      }
      return true;
    } catch (err) {
      const msg = (err as Error).message || "Unable to update shared info items.";
      setShareLinkError(msg);
      notify({ type: "error", message: msg });
      return false;
    } finally {
      setToggleBusy(false);
    }
  };

  /**
   * Mints a new token ONLY when:
   * - Changing access mode (`Anyone Can Add Notes` toggled ON/OFF), OR
   * - Creating the initial scoped share link for the current session.
   */
  const mintScopedShareLink = async (
    nextAllowNotes: boolean,
    nextSelection: ShareSelectedItems | null,
    opts?: { savePreferences?: boolean; silent?: boolean }
  ): Promise<GeneratedShareLink | null> => {
    const previousShareId = generatedLink?.shareId ?? null;
    setToggleBusy(true);
    setShareLinkError("");
    try {
      const tokenToUse = await ensureCsrfToken();
      if (!tokenToUse) {
        throw new Error("Please sign in to generate a share link.");
      }

      const serialized = serializeSelection(nextSelection);
      const apiBase = resolveShareApiBasePath(unit.unitSlug);
      const res = await fetch(
        `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-csrf-token": tokenToUse,
          },
          body: JSON.stringify({
            allowPublicNotes: nextAllowNotes,
            ...(serialized ? { selectedItems: serialized } : {}),
            ...(previousShareId ? { replaceShareId: previousShareId } : {}),
            ...(opts?.savePreferences ? { savePreferences: true } : {}),
            csrfToken: tokenToUse,
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Unable to generate share link.");
      }

      const nextLink: GeneratedShareLink = {
        shareId: String(data.shareId),
        shareToken: String(data.shareToken),
        sharePath: String(data.sharePath),
        scope:
          (data.scope as ProfileShareScope) ||
          (nextAllowNotes
            ? "VIEW_SELECTED_PROFILE_AND_ADD_NOTES"
            : "VIEW_SELECTED_PROFILE"),
        allowsNotes: nextAllowNotes,
      };
      setGeneratedLink(nextLink);
      setAllowPublicNotes(nextAllowNotes);
      if (data.savedPreferences !== undefined) {
        setSavedPreferences((data.savedPreferences as ShareProfilePreferences) ?? null);
      }
      notifySavedProfilesChanged(profile.profileId);
      void fetchShareLinksSummary().catch(() => {});

      if (!opts?.silent) {
        notify({
          type: "success",
          message: nextAllowNotes
            ? "Anonymous sharing enabled — anyone with this link can view selected info and add notes."
            : "Authentication required — visitors must sign in before viewing this link.",
        });
      }
      return nextLink;
    } catch (err) {
      const msg = (err as Error).message || "Unable to generate share link.";
      setShareLinkError(msg);
      notify({ type: "error", message: msg });
      return null;
    } finally {
      setToggleBusy(false);
    }
  };

  /**
   * Access configuration toggle — ONLY action that changes access mode and regenerates URL.
   */
  const handleTogglePublicNotes = async (checked: boolean) => {
    setCopied(false);
    if (!checked && !generatedLink && !hasSelectedItems) {
      setAllowPublicNotes(false);
      setShareLinkError("");
      return;
    }
    const created = await mintScopedShareLink(checked, selectedItems);
    if (!created) {
      setAllowPublicNotes(!checked);
    }
  };

  /**
   * Content configuration apply — NEVER regenerates an existing sharing URL!
   */
  const handleApplySelectedItems = async (
    nextSelection: ShareSelectedItems | null,
    opts?: { savePreferences: boolean }
  ) => {
    setSelectItemsOpen(false);
    setCopied(false);
    // Reset auto-added preferred tracking because user just explicitly confirmed selection.
    preferredAddedDetailsRef.current = new Set();
    preferredAddedPhotosRef.current = new Set();
    setSelectedItems(nextSelection);

    if (generatedLink) {
      await patchExistingLinkContent(generatedLink.shareId, nextSelection, {
        savePreferences: opts?.savePreferences,
      });
      return;
    }

    if (nextSelection) {
      await mintScopedShareLink(allowPublicNotes, nextSelection, {
        savePreferences: opts?.savePreferences,
        silent: true,
      });
      notify({
        type: "success",
        message: opts?.savePreferences
          ? "Selected items applied and saved as your default preferences."
          : "Selected info items applied to this share link.",
      });
    }
  };

  /**
   * Toggles "Add My Preferred Info" inside the preview area:
   * - Checking merges saved preferred items (deduped) without discarding manual items.
   * - Unchecking removes ONLY the auto-added preferred items, preserving manual items.
   * - NEVER changes the sharing URL or Anyone Can Add Notes permission.
   */
  const handleToggleAddPreferred = async (checked: boolean) => {
    setCopied(false);
    if (!checked) {
      const next = subtractShareSelectionKeys(
        selectedItems,
        preferredAddedDetailsRef.current,
        preferredAddedPhotosRef.current
      );
      preferredAddedDetailsRef.current = new Set();
      preferredAddedPhotosRef.current = new Set();
      setSelectedItems(next);
      if (generatedLink) {
        await patchExistingLinkContent(generatedLink.shareId, next, { silent: true });
      }
      return;
    }

    let prefs = savedPreferences;
    if (!prefs) {
      const summary = await fetchShareLinksSummary();
      prefs = summary?.shareProfilePreferences ?? null;
    }
    const preferredForProfile = applySharePreferencesToProfile(profile, prefs);
    if (!preferredForProfile) {
      notify({
        type: "info",
        message: "No saved preferred info items are available for this profile.",
      });
      return;
    }

    const { merged, addedDetailKeys, addedPhotoIds } = mergeShareSelections(
      selectedItems,
      preferredForProfile
    );
    for (const key of addedDetailKeys) preferredAddedDetailsRef.current.add(key);
    for (const id of addedPhotoIds) preferredAddedPhotosRef.current.add(id);
    setSelectedItems(merged);

    if (generatedLink) {
      await patchExistingLinkContent(generatedLink.shareId, merged, { silent: true });
    }
  };

  /**
   * Clear removes current preview selections and auto-added preferred items,
   * while strictly preserving saved account preferences, the sharing URL, and access mode.
   */
  const handleClearSelectedItems = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setCopied(false);
    preferredAddedDetailsRef.current = new Set();
    preferredAddedPhotosRef.current = new Set();
    setSelectedItems(null);
    if (generatedLink) {
      await patchExistingLinkContent(generatedLink.shareId, null, { silent: true });
    }
  };

  const markCopiedAndNotify = (text: string) => {
    setCopied(true);
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => setCopied(false), 3000);
    notify({ type: "success", message: text });
  };

  const handleConfirmRevoke = async () => {
    if (!revokeTarget || revokeBusy) return;
    setRevokeBusy(true);
    setRevokeError("");
    try {
      const tokenToUse = await ensureCsrfToken();
      if (!tokenToUse) {
        throw new Error("Unable to authorize revocation. Please reopen the dialog.");
      }
      const apiBase = resolveShareApiBasePath(unit.unitSlug);

      if (revokeTarget.kind === "single") {
        const res = await fetch(
          `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links/${encodeURIComponent(revokeTarget.shareId)}`,
          {
            method: "DELETE",
            headers: { "x-csrf-token": tokenToUse },
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Unable to revoke share link.");
        }
        if (generatedLink?.shareId === revokeTarget.shareId) {
          setGeneratedLink(null);
          setAllowPublicNotes(false);
        }
        setActiveLinks((prev) => prev.filter((l) => l.shareId !== revokeTarget.shareId));
        setRevokeTarget(null);
        await fetchShareLinksSummary().catch(() => {});
        notify({ type: "success", message: "Share link revoked." });
      } else {
        const res = await fetch(
          `${apiBase}/profiles/${encodeURIComponent(profile.profileId)}/share-links`,
          {
            method: "DELETE",
            headers: {
              "Content-Type": "application/json",
              "x-csrf-token": tokenToUse,
            },
            body: JSON.stringify({ csrfToken: tokenToUse }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || "Unable to revoke active share links.");
        }
        setGeneratedLink(null);
        setAllowPublicNotes(false);
        setActiveLinks([]);
        setRevokeTarget(null);
        setManageLinksOpen(false);
        notify({
          type: "success",
          message: "All active share links have been revoked.",
        });
      }
    } catch (err) {
      const msg = (err as Error).message || "Unable to revoke share link.";
      setRevokeError(msg);
      notify({ type: "error", message: msg });
    } finally {
      setRevokeBusy(false);
    }
  };

  /**
   * Ensures a scoped share token exists before copying or sharing whenever
   * selected items (e.g. from "Add My Preferred Info") or public notes are enabled.
   */
  const resolveSharePayloadForAction = async (): Promise<{
    url: string;
    message: string;
    token: string | null;
  }> => {
    if ((allowPublicNotes || hasSelectedItems) && !generatedLink) {
      const minted = await mintScopedShareLink(allowPublicNotes, selectedItems, {
        silent: true,
      });
      if (minted) {
        const nextUrl = buildShareProfileUrl(
          unit.unitSlug,
          profile.profileId,
          origin,
          minted.shareToken
        );
        const nextMessage = buildProfileShareMessage(meta, nextUrl, selectedDetailItems);
        return { url: nextUrl, message: nextMessage, token: minted.shareToken };
      }
    }
    return { url: shareUrl, message: shareMessage, token: activeShareToken };
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const payload = await resolveSharePayloadForAction();
    const ok = await copyShareTextToClipboard(
      payload.message,
      messageRef.current || inputRef.current
    );
    if (!payload.token) {
      void recordNormalShareAutoSave();
    }
    if (ok) {
      markCopiedAndNotify(
        `Profile share message and link copied for ${meta.profileName}.`
      );
    } else {
      messageRef.current?.select();
      notify({
        type: "warning",
        message: "Could not copy automatically. Please copy the highlighted text manually.",
      });
    }
  };

  const handleNativeShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const payload = await resolveSharePayloadForAction();
    const copyPromise = copyShareTextToClipboard(payload.message);
    if (!payload.token) {
      void recordNormalShareAutoSave();
    }
    const outcome = await invokeNativeProfileShare(
      meta,
      payload.url,
      selectedDetailItems
    );
    const copiedOk = await copyPromise;

    if (outcome === "shared") {
      notify({
        type: "success",
        message: copiedOk
          ? `Shared ${meta.profileName} and copied link to clipboard.`
          : `Shared ${meta.profileName}.`,
      });
      return;
    }

    if (outcome === "cancelled") {
      return;
    }

    if (copiedOk) {
      markCopiedAndNotify(
        `Native sharing is unavailable on this device. Share message and link copied for ${meta.profileName}.`
      );
    } else {
      notify({
        type: "warning",
        message: "Native sharing is unavailable. Please copy the share details manually.",
      });
    }
  };

  const hasExistingLinks = managedLinks.length > 0;

  return (
    <>
      <div
        className={styles.backdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <div className={styles.dialog} onClick={(e) => e.stopPropagation()}>
          {/* Fixed Header */}
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <Share2 size={18} aria-hidden="true" />
              <h2 id={`${testId}-title`} className={styles.title}>
                Share Profile
              </h2>
            </div>
            <button
              type="button"
              className={styles.closeIconBtn}
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Close share dialog"
              data-testid={`${testId}-close-icon`}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {/* Scrollable Body (scrollbar visually hidden) */}
          <div className={styles.scrollBody} data-testid={`${testId}-scroll-body`}>
            {/* Preserved exact two-line preview + each selected item on its own new line */}
            <div className={styles.previewCard} data-testid={`${testId}-metadata`}>
              <div
                className={styles.previewLinePrimary}
                data-testid={`${testId}-title-line`}
              >
                {formatSharePreviewTitle(meta)}
              </div>
              <div
                className={styles.previewLineSecondary}
                data-testid={`${testId}-dob`}
              >
                {meta.birthDateDisplay}
              </div>

              {hasSelectedItems && (
                <div
                  className={styles.selectedPreviewBlock}
                  data-testid={`${testId}-selected-items`}
                >
                  {selectedDetailItems.map((item) => (
                    <div
                      key={item.key}
                      className={styles.selectedDetailLine}
                      data-testid={`${testId}-selected-line`}
                    >
                      {`${item.label}: ${item.value}`}
                    </div>
                  ))}
                  {selectedPhotoCount > 0 && (
                    <div
                      className={styles.selectedPhotoNote}
                      data-testid={`${testId}-selected-photo-count`}
                    >
                      {selectedPhotoCount} photo{selectedPhotoCount === 1 ? "" : "s"} selected
                    </div>
                  )}
                </div>
              )}

              {/* Preview controls row: [ Add My Preferred Info ] [ Clear ] */}
              {allowPublicNotesOption && (
                <div
                  className={styles.previewControlsRow}
                  data-testid={`${testId}-preview-controls-row`}
                >
                  <label
                    className={styles.preferredCheckboxLabel}
                    data-testid={`${testId}-add-preferred-label`}
                  >
                    <input
                      type="checkbox"
                      className={styles.checkboxInput}
                      checked={isPreferredApplied}
                      disabled={toggleBusy}
                      onChange={(e) => {
                        e.stopPropagation();
                        void handleToggleAddPreferred(e.target.checked);
                      }}
                      data-testid={`${testId}-add-preferred-checkbox`}
                    />
                    <span>Add My Preferred Info</span>
                  </label>

                  <button
                    type="button"
                    className={styles.inlineClearBtn}
                    disabled={toggleBusy || !hasSelectedItems}
                    onClick={handleClearSelectedItems}
                    data-testid={`${testId}-clear-selected-btn`}
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            {isPrivateProfile && !allowPublicNotes && !hasSelectedItems && (
              <div
                className={styles.privateNotice}
                data-testid={`${testId}-private-notice`}
              >
                <Lock
                  size={15}
                  style={{ flexShrink: 0, marginTop: "2px" }}
                  aria-hidden="true"
                />
                <span>
                  Private profile: Only you can view this profile after signing in with
                  your account. Sharing this normal link does not change its visibility.
                </span>
              </div>
            )}

            {/* Action row: Add Info Items + grouped [ Anyone Can Add Notes ] [ Revoke Link/s ] */}
            {allowPublicNotesOption && (
              <div className={styles.controlsSection}>
                <div
                  className={styles.actionRow}
                  data-testid={`${testId}-action-row`}
                >
                  <button
                    type="button"
                    className={styles.addItemsBtn}
                    disabled={toggleBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectItemsOpen(true);
                    }}
                    data-testid={`${testId}-add-info-items-btn`}
                  >
                    <ListChecks size={14} aria-hidden="true" />
                    <span>
                      {selectedTotalCount > 0
                        ? `Add Info Items (${selectedTotalCount})`
                        : "Add Info Items"}
                    </span>
                  </button>

                  <div
                    className={styles.accessControlGroup}
                    data-testid={`${testId}-access-control-group`}
                  >
                    <label
                      className={styles.checkboxControl}
                      data-testid={`${testId}-public-notes-label`}
                    >
                      <input
                        type="checkbox"
                        className={styles.checkboxInput}
                        checked={allowPublicNotes}
                        disabled={toggleBusy}
                        onChange={(e) => {
                          e.stopPropagation();
                          void handleTogglePublicNotes(e.target.checked);
                        }}
                        data-testid={`${testId}-public-notes-checkbox`}
                      />
                      <span className={styles.checkboxText}>Anyone Can Add Notes</span>
                      {toggleBusy && (
                        <Loader2 size={13} className={styles.spin} aria-hidden="true" />
                      )}
                    </label>

                    {hasExistingLinks && (
                      <button
                        type="button"
                        className={styles.revokeControlBtn}
                        disabled={toggleBusy}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRevokeError("");
                          void fetchShareLinksSummary().catch(() => {});
                          setManageLinksOpen(true);
                        }}
                        data-testid={`${testId}-revoke-links-btn`}
                      >
                        <ShieldOff size={13} aria-hidden="true" />
                        <span>Revoke Link/s</span>
                      </button>
                    )}
                  </div>
                </div>

                {shareLinkError && (
                  <p
                    className={styles.errorText}
                    role="alert"
                    data-testid={`${testId}-share-link-error`}
                  >
                    {shareLinkError}
                  </p>
                )}
              </div>
            )}

            <div className={styles.urlFieldGroup}>
              <label htmlFor={`${testId}-message-input`} className={styles.urlLabel}>
                Share Message
              </label>
              <textarea
                ref={messageRef}
                id={`${testId}-message-input`}
                readOnly
                rows={messageRows}
                className={styles.messagePreview}
                value={shareMessage}
                onFocus={(e) => e.currentTarget.select()}
                data-testid={`${testId}-message-input`}
              />
            </div>

            <div className={styles.urlFieldGroup}>
              <label htmlFor={`${testId}-url-input`} className={styles.urlLabel}>
                Shareable Profile URL
              </label>
              <input
                ref={inputRef}
                id={`${testId}-url-input`}
                type="text"
                readOnly
                className={styles.urlInput}
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                data-testid={`${testId}-url-input`}
              />
            </div>
          </div>

          {/* Fixed Footer */}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.closeBtn}
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              data-testid={`${testId}-close-btn`}
            >
              Close
            </button>
            <button
              type="button"
              className={`${styles.copyBtn} ${copied ? styles.copyBtnCopied : ""}`}
              onClick={handleCopy}
              disabled={toggleBusy}
              data-testid={`${testId}-copy-btn`}
            >
              {copied ? (
                <>
                  <Check size={15} aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={15} aria-hidden="true" />
                  <span>Copy Link</span>
                </>
              )}
            </button>
            {canNativeShare && (
              <button
                type="button"
                className={styles.nativeShareBtn}
                onClick={handleNativeShare}
                disabled={toggleBusy}
                data-testid={`${testId}-native-share-btn`}
              >
                <Share2 size={15} aria-hidden="true" />
                <span>Share</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sibling modals (never nested inside ShareProfileModal.backdrop) */}
      <SelectShareItemsModal
        open={selectItemsOpen}
        profile={profile}
        initialSelection={selectedItems}
        savedPreferences={savedPreferences}
        onCancel={() => setSelectItemsOpen(false)}
        onApply={(next, opts) => void handleApplySelectedItems(next, opts)}
      />

      {manageLinksOpen && (
        <div
          className={styles.manageBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby={`${testId}-manage-title`}
          data-testid={`${testId}-manage-links-modal`}
          onClick={(e) => {
            e.stopPropagation();
            setManageLinksOpen(false);
          }}
        >
          <div
            className={styles.manageDialog}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.header}>
              <div className={styles.titleGroup}>
                <ShieldOff size={17} aria-hidden="true" />
                <h3 id={`${testId}-manage-title`} className={styles.title}>
                  Manage Share Links
                </h3>
              </div>
              <button
                type="button"
                className={styles.closeIconBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  setManageLinksOpen(false);
                }}
                aria-label="Close manage share links dialog"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className={styles.manageBody}>
              {managedLinks.length === 0 ? (
                <p className={styles.manageEmpty}>No active special share links.</p>
              ) : (
                managedLinks.map((link) => {
                  const scopeLabel = formatShareScopeLabel(link.scope);
                  return (
                    <div
                      key={link.shareId}
                      className={styles.manageLinkCard}
                      data-testid={`${testId}-link-row-${link.shareId}`}
                    >
                      <div className={styles.manageLinkMeta}>
                        <div className={styles.manageLinkTop}>
                          <span className={styles.manageScopeBadge}>{scopeLabel}</span>
                          <span className={styles.manageStatusBadge}>{link.status}</span>
                        </div>
                        <div className={styles.manageLinkSub}>
                          <span>Created: {formatTimestampShort(link.createdAt)}</span>
                          <span>
                            Items: {link.selectedItemCount} · Notes: {link.submissionCount}
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={styles.revokeBtn}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRevokeError("");
                          setRevokeTarget({
                            kind: "single",
                            shareId: link.shareId,
                            scopeLabel,
                          });
                        }}
                        data-testid={`${testId}-revoke-single-${link.shareId}`}
                      >
                        <ShieldOff size={12} aria-hidden="true" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className={styles.manageFooter}>
              <button
                type="button"
                className={styles.closeBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  setManageLinksOpen(false);
                }}
              >
                Close
              </button>
              {managedLinks.length > 0 && (
                <button
                  type="button"
                  className={styles.revokeAllBtn}
                  onClick={(e) => {
                    e.stopPropagation();
                    setRevokeError("");
                    setRevokeTarget({ kind: "all" });
                  }}
                  data-testid={`${testId}-revoke-all-btn`}
                >
                  <ShieldOff size={13} aria-hidden="true" />
                  <span>Revoke All</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(revokeTarget)}
        title={
          revokeTarget?.kind === "all"
            ? "Revoke All Special Share Links?"
            : "Revoke Share Link?"
        }
        message={
          revokeTarget?.kind === "all"
            ? "All active special share links you created for this profile will immediately stop working. Existing notes already submitted will remain in your Private Notes."
            : `This ${revokeTarget?.scopeLabel ?? "special"} link will immediately stop working for anyone who tries to open it or submit notes. Existing notes already submitted will remain in your Private Notes.`
        }
        confirmLabel="Revoke"
        cancelLabel="Cancel"
        variant="danger"
        busy={revokeBusy}
        errorMessage={revokeError}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => {
          if (!revokeBusy) {
            setRevokeTarget(null);
            setRevokeError("");
          }
        }}
        testId={`${testId}-revoke-confirm`}
      />
    </>
  );
}
