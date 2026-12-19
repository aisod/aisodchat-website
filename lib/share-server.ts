import { cache } from "react";
import { supabaseAdmin } from "./supabase-server";
import { parseShareId, SHARE_BUCKET, type SharedChat } from "./share";

/** Loads a public shared-chat snapshot from Storage and signs any referenced images for 24h. */
export const loadSharedChat = cache(async (id: string): Promise<SharedChat | null> => {
  const share = parseShareId(id);
  if (!share) return null;
  const admin = supabaseAdmin();
  const { data, error } = await admin.storage.from(SHARE_BUCKET).download(share.path);
  if (error || !data) return null;

  let chat: SharedChat;
  try {
    chat = JSON.parse(await data.text()) as SharedChat;
  } catch {
    return null;
  }

  const paths = chat.messages
    .map((m) => m.image?.path)
    .filter((p): p is string => Boolean(p?.startsWith(`${share.uid}/`)));

  if (paths.length) {
    const { data: signed } = await admin.storage.from(SHARE_BUCKET).createSignedUrls(paths, 60 * 60 * 24);
    const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));
    chat = {
      ...chat,
      messages: chat.messages.map((m) =>
        m.image?.path
          ? {
              ...m,
              image: {
                prompt: m.image.prompt,
                aspectRatio: m.image.aspectRatio,
                url: urls.get(m.image.path) ?? undefined,
              },
            }
          : m
      ),
    };
  }
  return chat;
});
