// Shared-chat snapshots live in Storage at `${uid}/shares/${key}.json`; the public id is `${uid}.${key}`.
export const SHARE_BUCKET = "chat-images";

export interface SharedMessage {
  role: "user" | "assistant";
  content: string;
  attachments?: string[];
  sources?: Array<{ title: string; domain: string; url: string }>;
  image?: { path?: string; url?: string; prompt: string; aspectRatio?: string };
}

export interface SharedChat {
  v: 1;
  title: string;
  createdAt: string;
  messages: SharedMessage[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseShareId(id: string): { uid: string; key: string; path: string } | null {
  const [uid, key] = id.split(".");
  if (!uid || !key || !UUID.test(uid) || !/^[a-z0-9]{12,40}$/i.test(key)) return null;
  return { uid, key, path: `${uid}/shares/${key}.json` };
}
