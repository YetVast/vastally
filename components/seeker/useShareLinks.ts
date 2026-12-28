import { useCallback, useEffect, useState } from "react";
import { useNotification } from "@/components/ui/NotificationToast";
import { apiJson } from "@/lib/client/api";
import { errorMessage } from "@/lib/errors";
import type {
  ProfileShareLinkSummaryDto,
  ProfileShareScope,
  ShareSelectedItems,
} from "@/types/profile-share";
import type { ShareProfilePreferences } from "@/types/vmv-seeker";

/** The link that this window made. Only now is its secret address known. */
export interface NewShareLink {
  shareId: string;
  shareToken: string;
  scope: ProfileShareScope;
  createdAt: string;
  expiresAt: string | null;
}

/** What is left out stays as it is. */
interface ShareLinkOptions {
  selection?: ShareSelectedItems | null;
  /** `null` means that the link works until it is revoked. */
  expiresInDays?: number | null;
  /** Remember the selection for other profiles. */
  savePreferences?: boolean;
}

type Saved = { savedPreferences?: ShareProfilePreferences | null };

const toRequest = ({ selection, expiresInDays, savePreferences }: ShareLinkOptions) => ({
  selectedItems: selection && {
    detailKeys: selection.details.map((item) => item.key),
    photoFileIds: selection.photoFileIds,
  },
  expiresInDays,
  savePreferences,
});

const announceSavedProfile = (profileId: string) =>
  window.dispatchEvent(new CustomEvent("vmv:saved-profiles-changed", { detail: { profileId } }));

/** The links of the signed-in person for one profile, and what can be done with them. */
export function useShareLinks(profileId: string, unitApi: string, isEnabled: boolean) {
  const { notify } = useNotification();
  const [links, setLinks] = useState<ProfileShareLinkSummaryDto[]>([]);
  const [preferences, setPreferences] = useState<ShareProfilePreferences | null>(null);
  const [newLink, setNewLink] = useState<NewShareLink | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `${unitApi}/profiles/${encodeURIComponent(profileId)}/share-links`;

  const reload = useCallback(async () => {
    if (!isEnabled) return null;
    try {
      const data = await apiJson<{
        activeLinks?: ProfileShareLinkSummaryDto[];
        shareProfilePreferences?: ShareProfilePreferences | null;
      }>(url);
      setLinks(data.activeLinks ?? []);
      setPreferences(data.shareProfilePreferences ?? null);
      return data.shareProfilePreferences ?? null;
    } catch {
      return null; // Whatever is done next shows its own error.
    }
  }, [url, isEnabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const run = async <Result extends Saved>(
    fallback: string,
    request: () => Promise<Result>
  ): Promise<Result | null> => {
    setIsBusy(true);
    setError("");
    try {
      const result = await request();
      if (result.savedPreferences !== undefined) setPreferences(result.savedPreferences);
      void reload();
      return result;
    } catch (caught) {
      const message = errorMessage(caught, fallback);
      setError(message);
      notify({ type: "error", message });
      return null;
    } finally {
      setIsBusy(false);
    }
  };

  /** Makes a link, in place of the one that this window made before. */
  const create = async (allowPublicNotes: boolean, options: ShareLinkOptions) => {
    const fallback = "Unable to generate share link.";
    const created = await run(fallback, () =>
      apiJson<NewShareLink & Saved>(url, {
        body: { allowPublicNotes, replaceShareId: newLink?.shareId, ...toRequest(options) },
        errorMessage: fallback,
      })
    );
    if (!created) return null;
    setNewLink(created);
    announceSavedProfile(profileId);
    return created;
  };

  /** Changes what the new link shows and how long it works. Its address stays the same. */
  const update = async (shareId: string, options: ShareLinkOptions) => {
    const fallback = "Unable to update the share link.";
    const updated = await run(fallback, () =>
      apiJson<{ expiresAt: string | null } & Saved>(`${url}/${encodeURIComponent(shareId)}`, {
        method: "PATCH",
        body: toRequest(options),
        errorMessage: fallback,
      })
    );
    if (updated) {
      setNewLink((link) => link && { ...link, expiresAt: updated.expiresAt });
    }
    return updated !== null;
  };

  /** Stops one link, or all of them, from working. Throws when that fails. */
  const revoke = async (shareId: string | null) => {
    await apiJson(shareId ? `${url}/${encodeURIComponent(shareId)}` : url, {
      method: "DELETE",
      errorMessage: shareId ? "Unable to revoke share link." : "Unable to revoke active share links.",
    });
    setLinks((current) => current.filter((link) => shareId && link.shareId !== shareId));
    if (!shareId || shareId === newLink?.shareId) setNewLink(null);
    void reload();
  };

  /** Sharing the plain address of a profile saves that profile for the sharer. */
  const recordPlainShare = async () => {
    if (!isEnabled) return;
    try {
      await apiJson(url, { body: { mode: "record_share" } });
      announceSavedProfile(profileId);
    } catch {
      // The address has been shared all the same.
    }
  };

  return {
    links,
    preferences,
    newLink,
    isBusy,
    error,
    reload,
    create,
    update,
    revoke,
    recordPlainShare,
  };
}
