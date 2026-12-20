"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AisodLogo } from "./AisodLogo";
import { AuthScreen } from "./AuthScreen";
import { Sidebar } from "./Sidebar";
import { ModelSwitcher } from "./ModelSwitcher";
import { ImageViewer } from "./ImageViewer";
import { ChatArea, type ChatDraft } from "./ChatArea";
import { DocumentCanvas } from "./DocumentCanvas";
import { SettingsModal, type NotificationState } from "./SettingsModal";
import { ShareModal, type ThreadShareRecord } from "./ShareModal";
import type { Session } from "@supabase/supabase-js";
import { accessToken, authJsonHeaders, supabase } from "@/lib/supabase-client";
import { reportBrowserError } from "@/lib/browser-errors";
import {
  collectThreadImagePaths,
  deleteStorageFiles,
  loadCloud,
  loadThread,
  resetSyncState,
  resolveImageStoragePath,
  saveProfile,
  syncToCloud,
} from "@/lib/cloud-sync";
import type { SharedMessage } from "@/lib/share";
import {
  DocumentsLibraryView,
  ImagesView,
  ProjectsView,
  SearchModal,
} from "./SecondaryViews";
import {
  CloseIcon,
  DownloadIcon,
  ShareIcon,
  DocumentIcon,
  SidebarToggleIcon,
} from "./Icons";
import {
  DEFAULT_IMAGE_OPTIONS,
  type ImageAspectRatio,
  type ImageOptions,
  type ActiveNavView,
  type AppSettings,
  type AttachmentItem,
  type ChatMessage,
  type ChatThread,
  type DocumentItem,
  type MemoryItem,
  type ModelId,
  type ProjectItem,
  type ReasoningEffort,
  type UserProfile,
  type WebSource,
} from "@/lib/types";
import {
  DEFAULT_SETTINGS,
  INITIAL_DOCUMENTS,
  INITIAL_MEMORIES,
  INITIAL_PROJECTS,
  INITIAL_THREADS,
  getInitials,
  speechLocale,
} from "@/lib/aisod-engine";

const STORAGE_KEYS = {
  user: "aisodchat_user_v1",
  settings: "aisodchat_settings_v2",
  shares: "aisodchat_shares_v1",
  threads: "aisodchat_threads_v2",
  documents: "aisodchat_docs_v2",
  projects: "aisodchat_projects_v2",
  memories: "aisodchat_memories_v2",
};

function readStored<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

type UserDataKey = "threads" | "documents" | "projects" | "memories" | "settings" | "shares";

// Each account gets its own chats, documents, projects and memories.
function userKey(email: string, key: UserDataKey) {
  return `${STORAGE_KEYS[key]}:${email.trim().toLowerCase()}`;
}

function readUserData<T>(email: string | undefined, key: UserDataKey, fallback: T): T {
  if (typeof window === "undefined" || !email) return fallback;
  const scoped = window.localStorage.getItem(userKey(email, key));
  if (scoped !== null) return readStored<T>(userKey(email, key), fallback);
  // One-time migration of data saved before per-account storage existed
  if (key === "settings" || key === "shares") {
    const owner = readStored<UserProfile | null>(STORAGE_KEYS.user, null);
    if (owner?.email?.toLowerCase() !== email.toLowerCase()) return fallback;
  }
  const legacy = readStored<T | null>(STORAGE_KEYS[key], null);
  if (legacy !== null) {
    // Remove the old copy first so large (image-heavy) data never needs 2x the quota
    window.localStorage.removeItem(STORAGE_KEYS[key]);
    try {
      window.localStorage.setItem(userKey(email, key), JSON.stringify(legacy));
    } catch {
      // Too big to store as-is; the persistence effect will save a lighter copy
    }
    return legacy;
  }
  return fallback;
}

function readSettings(email?: string): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...readUserData<Partial<AppSettings>>(email, "settings", {}),
    appearance: "light",
  };
}

function readThreads(email?: string) {
  // A reloaded tab has no live stream. Leave the last checkpoint usable until cloud sync.
  return readUserData<ChatThread[]>(email, "threads", INITIAL_THREADS).map((thread) => ({
    ...thread,
    messages: thread.messages.map((m) => !m.isStreaming ? m : {
      ...m,
      isStreaming: false,
      isThinking: false,
      liveTool: undefined,
      content: m.content || (m.imageGeneration ? "" : "Reply interrupted. Try again."),
      imageGeneration: m.imageGeneration?.status === "generating"
        ? { ...m.imageGeneration, status: "error" as const, error: "Image generation interrupted." }
        : m.imageGeneration,
    }),
  }));
}

function groupForTime(ms: number | undefined): ChatThread["group"] {
  if (!ms) return "Previous 7 Days";
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (ms >= startOfToday.getTime()) return "Today";
  if (ms >= startOfToday.getTime() - 86400000) return "Yesterday";
  return "Previous 7 Days";
}

const emptySubscribe = () => () => {};

// Only ever called from event handlers (the React lint can't always tell)
const nowMs = () => Date.now();

function nameFromEmail(email: string) {
  return email
    .split("@")[0]
    .replace(/[._-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

type CloudStatus = "off" | "loading" | "on" | "no-tables" | "error";

// Merge cloud data with this device's cache. Before the first successful sync, local-only items are
// uploaded (migration). After that, the cloud wins, except chats changed here since the last sync.
function mergeThreads(cloud: ChatThread[], local: ChatThread[], hadSynced: boolean, lastSync: number) {
  const byId = new Map(cloud.map((t) => [t.id, t]));
  for (const t of local) {
    if (t.isTemporary) {
      byId.set(t.id, t);
      continue;
    }
    const c = byId.get(t.id);
    if (c) {
      if ((t.updatedAtMs ?? 0) > (c.updatedAtMs ?? 0)) byId.set(t.id, t);
    } else if (!hadSynced || (t.updatedAtMs ?? 0) > lastSync) {
      byId.set(t.id, t);
    }
  }
  return [...byId.values()]
    .map((t) => ({ ...t, group: groupForTime(t.updatedAtMs) }))
    .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
}

function mergeById<T extends { id: string }>(cloud: T[], local: T[], hadSynced: boolean, preferLocal?: (c: T, l: T) => boolean) {
  const byId = new Map(cloud.map((x) => [x.id, x]));
  for (const l of local) {
    const c = byId.get(l.id);
    if (c) {
      if (preferLocal?.(c, l)) byId.set(l.id, l);
    } else if (!hadSynced) {
      byId.set(l.id, l);
    }
  }
  const cloudIds = new Set(cloud.map((x) => x.id));
  // Keep the cloud order, newly uploaded local items first
  return [...[...byId.values()].filter((x) => !cloudIds.has(x.id)), ...cloud.map((x) => byId.get(x.id)!)];
}

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function isIOS() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function initialNotificationState(): NotificationState {
  if (typeof window === "undefined") return "unsupported";
  if (isIOS() && !isStandalone()) return "needs-install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return "off";
}

// Keeps a ref pointed at the latest handler so the voice loop never uses stale chat state
function LatestHandler<T>({ fn, targetRef }: { fn: T; targetRef: React.RefObject<T> }) {
  useEffect(() => {
    targetRef.current = fn;
  });
  return null;
}

export function AisodWorkspace() {
  const hydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
  const [user, setUser] = useState<UserProfile | null>(() =>
    readStored<UserProfile | null>(STORAGE_KEYS.user, null)
  );
  const [settings, setSettings] = useState(() => readSettings(user?.email));
  const [threads, setThreads] = useState<ChatThread[]>(() =>
    readThreads(user?.email)
  );
  const [documents, setDocuments] = useState<DocumentItem[]>(() =>
    readUserData<DocumentItem[]>(user?.email, "documents", INITIAL_DOCUMENTS)
  );
  const [projects, setProjects] = useState<ProjectItem[]>(() =>
    readUserData<ProjectItem[]>(user?.email, "projects", INITIAL_PROJECTS)
  );
  const [memories, setMemories] = useState<MemoryItem[]>(() =>
    readUserData<MemoryItem[]>(user?.email, "memories", INITIAL_MEMORIES)
  );
  const userEmail = user?.email;

  // Active workspace UI state
  const [activeNav, setActiveNav] = useState<ActiveNavView>("chat");
  const drafts = useRef(new Map<string, ChatDraft>());
  const [newChatKey, setNewChatKey] = useState(0);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [openDocumentId, setOpenDocumentId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ threadId: string; messageId: string; edit?: boolean } | null>(null);
  const viewerThread = viewer && threads.find((t) => t.id === viewer.threadId);
  const viewerImage = viewerThread?.messages.find((m) => m.id === viewer?.messageId)?.imageGeneration;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [modelId, setModelId] = useState<ModelId>(() => settings.defaultModel);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(
    () => settings.defaultReasoning
  );
  const [thinkEnabled, setThinkEnabled] = useState(true);
  const [webEnabled, setWebEnabled] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [imageOptions, setImageOptions] = useState<ImageOptions>(DEFAULT_IMAGE_OPTIONS);
  const [temporaryChat, setTemporaryChat] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<
    "listening" | "thinking" | "speaking" | "muted"
  >("listening");
  const [voiceInterimText, setVoiceInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [billingReturn] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("billing") === "return");
  const [settingsOpen, setSettingsOpen] = useState(billingReturn);
  useEffect(() => {
    if (billingReturn) window.history.replaceState(window.history.state, "", "/");
  }, [billingReturn]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareCreating, setShareCreating] = useState(false);
  const [shareDeleting, setShareDeleting] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [sharesByThread, setSharesByThread] = useState<Record<string, ThreadShareRecord>>(() =>
    readUserData<Record<string, ThreadShareRecord>>(user?.email, "shares", {})
  );
  const [pendingDelete, setPendingDelete] = useState<{
    thread: ChatThread;
    index: number;
    wasActive: boolean;
  } | null>(null);
  const pendingDeleteRef = useRef<{
    thread: ChatThread;
    index: number;
    wasActive: boolean;
  } | null>(null);
  const pendingDeleteTimerRef = useRef<number | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [uid, setUid] = useState<string | null>(null);
  const [adminUid, setAdminUid] = useState<string | null>(null);
  const isAdmin = Boolean(uid && adminUid === uid);
  const [maintenanceBanner, setMaintenanceBanner] = useState("");
  const [dismissedBanner, setDismissedBanner] = useState("");
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>("off");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [notifState, setNotifState] = useState<NotificationState>(initialNotificationState);
  const userRef = useRef(user);
  const appliedUidRef = useRef<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  // The reply currently being generated (only one at a time)
  const activeTurnRef = useRef<{
    controller: AbortController;
    threadId: string;
    assistantMsgId: string;
    /** The app was hidden at some point during this reply (phone locked / app switched) */
    hidden?: boolean;
  } | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const isSpeakingRef = useRef(false);
  const currentSpokenTextRef = useRef("");
  const lastSpokenTextRef = useRef("");
  const speechStartedAtRef = useRef(0);
  const speechEndedAtRef = useRef(0);
  const restartTimerRef = useRef<number | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const autoInterruptRef = useRef(true);
  const voiceActiveRef = useRef(false);
  const voiceMutedRef = useRef(false);
  const recognitionRef = useRef<{
    stop: () => void;
    abort?: () => void;
  } | null>(null);

  useEffect(() => {
    autoInterruptRef.current = settings.voiceAutoInterrupt;
  }, [settings.voiceAutoInterrupt]);

  const speechLangRef = useRef("en-US");
  useEffect(() => {
    speechLangRef.current = speechLocale(settings.language);
  }, [settings.language]);

  // Public runtime status (maintenance notice)
  useEffect(() => {
    let active = true;
    fetch("/api/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { maintenanceBanner?: string } | null) => {
        if (active && typeof data?.maintenanceBanner === "string") {
          setMaintenanceBanner(data.maintenanceBanner.trim());
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Subtle sidebar admin link only for authorized admins
  useEffect(() => {
    if (!uid) return;
    let active = true;
    authJsonHeaders()
      .then((headers) => fetch("/api/admin/me", { headers, cache: "no-store" }))
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { isAdmin?: boolean } | null) => {
        if (active) setAdminUid(data?.isAdmin ? uid : null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [uid]);
  const handleSendMessageRef = useRef<
    (text: string, attachments: AttachmentItem[]) => void
  >(() => {});

  // Persist updates
  useEffect(() => {
    if (!hydrated) return;
    try {
      if (user) localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
      else localStorage.removeItem(STORAGE_KEYS.user);
    } catch {
      // A full cache must not prevent sign-in.
    }
  }, [hydrated, user]);

  useEffect(() => {
    if (!hydrated || !uid || !userEmail) return;
    try {
      localStorage.setItem(userKey(userEmail, "settings"), JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, uid, userEmail, settings]);

  // Checkpoint a streaming answer at most once per second. Serializing the
  // whole history for every token blocks typing and scrolling on large chats.
  const nextCheckpoint = useRef(0);
  useEffect(() => {
    if (!hydrated || !uid || !userEmail) return;
    if (isGenerating && nowMs() < nextCheckpoint.current) return;
    nextCheckpoint.current = isGenerating ? nowMs() + 1000 : 0;
    // Private chats are never written to disk
    // Unselected image variations are big; keep them in the cloud only, not in ~5 MB browser storage
    let saved = threads
      .filter((t) => !t.isTemporary)
      .map((t) =>
        t.messages.some((m) => m.imageGeneration?.variants?.length)
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.imageGeneration?.variants?.length
                  ? {
                      ...m,
                      imageGeneration: {
                        ...m.imageGeneration,
                        variants: m.imageGeneration.variants.map((v, i) =>
                          i === (m.imageGeneration!.selected ?? 0) ? v : { ...v, dataUrl: undefined }
                        ),
                      },
                    }
                  : m
              ),
            }
          : t
      );
    const key = userKey(userEmail, "threads");
    const stripImages = (t: ChatThread): ChatThread => ({
      ...t,
      messages: t.messages.map((m) => ({
        ...m,
        attachments: m.attachments?.map((a) => ({ ...a, dataUrl: undefined })),
        imageGeneration: m.imageGeneration
          ? {
              ...m.imageGeneration,
              dataUrl: undefined,
              variants: m.imageGeneration.variants?.map((v) => ({ ...v, dataUrl: undefined })),
            }
          : undefined,
      })),
    });
    // Browser storage is ~5 MB. If images overflow it, drop images from the
    // oldest chats first so recent chats keep theirs.
    const oldestFirst = saved
      .map((t, i) => ({ i, at: t.updatedAtMs ?? 0 }))
      .sort((a, b) => a.at - b.at)
      .map((x) => x.i);
    for (let n = 0; n <= oldestFirst.length; n++) {
      try {
        localStorage.setItem(key, JSON.stringify(saved));
        return;
      } catch {
        if (n === oldestFirst.length) return; // Even text-only doesn't fit; give up quietly
        const idx = oldestFirst[n];
        saved = saved.map((t, i) => (i === idx ? stripImages(t) : t));
      }
    }
  }, [hydrated, uid, threads, userEmail, isGenerating]);

  useEffect(() => {
    if (!hydrated || !userEmail) return;
    try {
      localStorage.setItem(userKey(userEmail, "documents"), JSON.stringify(documents));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, documents, userEmail]);

  useEffect(() => {
    if (!hydrated || !userEmail) return;
    try {
      localStorage.setItem(userKey(userEmail, "projects"), JSON.stringify(projects));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, projects, userEmail]);

  useEffect(() => {
    if (!hydrated || !userEmail) return;
    try {
      localStorage.setItem(userKey(userEmail, "memories"), JSON.stringify(memories));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, memories, userEmail]);

  useEffect(() => {
    if (!hydrated || !uid || !userEmail) return;
    try {
      localStorage.setItem(userKey(userEmail, "shares"), JSON.stringify(sharesByThread));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, uid, userEmail, sharesByThread]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // ---------- Real accounts (Supabase Auth) ----------
  useEffect(() => {
    const sb = supabase();
    let cancelled = false;
    const applySession = (session: Session | null) => {
      if (cancelled) return;
      setSessionReady(true);
      if (userRef.current?.id !== session?.user.id) {
        drafts.current.clear();
        abortRef.current?.abort();
        if (pendingDeleteTimerRef.current) clearTimeout(pendingDeleteTimerRef.current);
        pendingDeleteRef.current = null;
        setPendingDelete(null);
      }
      if (!session) {
        resetSyncState();
        appliedUidRef.current = null;
        userRef.current = null;
        setUser(null);
        setUid(null);
        setCloudStatus("off");
        return;
      }
      const u = session.user;
      const email = (u.email || "").toLowerCase();
      const prev = userRef.current;
      // Token refresh for the session we already set up: nothing changed.
      // (A user restored from the local cache still needs the cloud connection below.)
      if (prev && prev.id === u.id && appliedUidRef.current === u.id) return;
      appliedUidRef.current = u.id;
      if (!prev || prev.id !== u.id || prev.email.toLowerCase() !== email) {
        // Show this account's cached data instantly; the cloud copy loads right after
        const prefs = readSettings(email);
        setSettings(prefs);
        setModelId(prefs.defaultModel);
        setReasoningEffort(prefs.defaultReasoning);
        setTemporaryChat(false);
        setImageMode(false);
        setSharesByThread(readUserData(email, "shares", {}));
        setThreads(readThreads(email));
        setDocuments(readUserData(email, "documents", INITIAL_DOCUMENTS));
        setProjects(readUserData(email, "projects", INITIAL_PROJECTS));
        setMemories(readUserData(email, "memories", INITIAL_MEMORIES));
        setActiveThreadId(null);
        setOpenDocumentId(null);
        setActiveProjectId(null);
        setActiveNav("chat");
      }
      const name = (u.user_metadata?.name as string) || (prev?.id === u.id && prev.name) || nameFromEmail(email);
      const profile: UserProfile = {
        id: u.id,
        name,
        email,
        initials: getInitials(name),
        provider: u.app_metadata?.provider === "google" ? "google" : "email",
      };
      userRef.current = profile;
      setUser(profile);
      setCloudStatus("loading");
      setUid(u.id);
    };
    sb.auth.getSession().then(({ data }) => applySession(data.session), () => applySession(null));
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      // Supabase recommends not awaiting other auth calls inside this callback
      setTimeout(() => applySession(session), 0);
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  // ---------- Cloud load ----------
  const pullCloud = async (userId: string, first: boolean) => {
    const res = await loadCloud(userId);
    if (userRef.current?.id !== userId) return;
    if (!res.ok) {
      reportBrowserError("sync");
      setCloudStatus(res.reason);
      return;
    }
    const d = res.data;
    const hadSynced = localStorage.getItem(`aisodchat_cloud_synced:${userId}`) === "1";
    const lastSync = Number(localStorage.getItem(`aisodchat_cloud_last:${userId}`) || 0);
    setThreads((local) => mergeThreads(d.threads, local, hadSynced, lastSync));
    setDocuments((local) =>
      mergeById(d.documents, local, hadSynced, (c, l) => l.versions.length > c.versions.length)
    );
    setProjects((local) => mergeById(d.projects, local, hadSynced));
    setMemories((local) => mergeById(d.memories, local, hadSynced));
    if (first && d.settings) setSettings((s) => ({ ...s, ...d.settings, appearance: "light" }));
    setCloudStatus("on");
    if (first) {
      // Opened from a notification: jump to that chat
      const params = new URLSearchParams(window.location.search);
      const target = params.get("thread");
      if (target && d.threads.some((t) => t.id === target)) {
        setActiveThreadId(target);
        setActiveNav("chat");
      }
      if (target) window.history.replaceState(null, "", window.location.pathname);
    }
  };
  const pullCloudRef = useRef<typeof pullCloud>(async () => {});
  useEffect(() => {
    pullCloudRef.current = pullCloud;
  });

  useEffect(() => {
    if (!uid) return;
    pullCloudRef.current(uid, true).catch(() => setCloudStatus("error"));
  }, [uid]);

  // ---------- Cloud save (debounced, diff-based) ----------
  const syncDataRef = useRef({ threads, documents, projects, memories });
  useEffect(() => {
    syncDataRef.current = { threads, documents, projects, memories };
  }, [threads, documents, projects, memories]);

  const flushSync = React.useCallback(() => {
    if (!uid) return Promise.resolve(false);
    // Keep a pending-undo deleted thread alive in the cloud until the undo window expires
    const pending = pendingDeleteRef.current?.thread;
    const data =
      pending && !pending.isTemporary && !syncDataRef.current.threads.some((t) => t.id === pending.id)
        ? { ...syncDataRef.current, threads: [...syncDataRef.current.threads, pending] }
        : syncDataRef.current;
    return syncToCloud(uid, data)
      .then(() => {
        localStorage.setItem(`aisodchat_cloud_synced:${uid}`, "1");
        localStorage.setItem(`aisodchat_cloud_last:${uid}`, String(nowMs()));
        setSyncError(null);
        return true;
      })
      .catch((err: { message?: string }) => {
        reportBrowserError("sync", err);
        setSyncError(err?.message || "sync failed");
        return false;
      });
  }, [uid]);

  useEffect(() => {
    if (cloudStatus !== "on") return;
    const t = setTimeout(() => void flushSync(), 1200);
    return () => clearTimeout(t);
  }, [cloudStatus, flushSync, threads, documents, projects, memories]);

  useEffect(() => {
    if (cloudStatus !== "on" || !uid || !user) return;
    saveProfile(uid, user.name, settings);
  }, [cloudStatus, uid, user, settings]);

  // Save right away when the app is hidden; refresh when it comes back
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        if (activeTurnRef.current) activeTurnRef.current.hidden = true;
        if (cloudStatus === "on") void flushSync();
      } else if (cloudStatus === "on" && uid && !activeTurnRef.current) {
        void pullCloudRef.current(uid, false).catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [cloudStatus, uid, flushSync]);

  // ---------- Installable app + push notifications ----------
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then(async (reg) => {
        const sub = await reg.pushManager?.getSubscription();
        if (sub && Notification.permission === "granted") setNotifState("on");
      })
      .catch(() => {});
  }, []);

  // Escape closes the search modal
  useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [searchOpen]);

  // iOS resizes only the visual viewport when the keyboard opens.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const style = document.documentElement.style;
    const syncViewport = () => {
      // Leave pinch zoom and panning to the browser.
      if (viewport.scale !== 1) return;
      style.setProperty("--screen-height", `${viewport.height}px`);
      style.setProperty("--screen-top", `${viewport.offsetTop}px`);
    };
    syncViewport();
    viewport.addEventListener("resize", syncViewport);
    viewport.addEventListener("scroll", syncViewport);
    return () => {
      viewport.removeEventListener("resize", syncViewport);
      viewport.removeEventListener("scroll", syncViewport);
      style.removeProperty("--screen-height");
      style.removeProperty("--screen-top");
    };
  }, []);

  // Always keep the light theme
  useEffect(() => {
    window.document.documentElement.setAttribute("data-theme", "light");
  }, []);

  // Global keyboard shortcuts (Cmd/Ctrl+K Search, Cmd/Ctrl+B Sidebar)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarCollapsed((c) => !c);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const stopVoiceRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (!voiceActive) return;
    const stop = stopVoiceRef.current;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") stop();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      stop();
    };
  }, [voiceActive, uid, activeNav]);

  // A cached profile alone must never expose the previous session's workspace.
  if (!hydrated || !sessionReady) {
    return (
      <div role="status" className="safe-screen grid place-items-center bg-white">
        <AisodLogo size={42} className="motion-safe:animate-pulse" />
        <span className="sr-only">Opening AisodChat…</span>
      </div>
    );
  }
  if (!user || !uid) {
    return <AuthScreen />;
  }

  const activeThread = threads.find((t) => t.id === activeThreadId) ?? null;
  const openDocument = documents.find((d) => d.id === openDocumentId) ?? null;
  const currentProjectId = activeThread ? activeThread.projectId : activeProjectId;
  const currentProject = projects.find((p) => p.id === currentProjectId) ?? null;
  const isPrivateView = activeThread ? Boolean(activeThread.isTemporary) : temporaryChat;

  // Leaving a private chat discards it (like ChatGPT's temporary chats)
  const discardPrivateThreads = (keepId?: string) => {
    setThreads((prev) => prev.filter((t) => !t.isTemporary || t.id === keepId));
  };

  const handleNewChat = () => {
    if (voiceActive) stopVoiceSession();
    discardPrivateThreads();
    setNewChatKey((key) => key + 1);
    setImageMode(false);
    setActiveNav("chat");
    setActiveThreadId(null);
    setOpenDocumentId(null);
    setTemporaryChat(false);
    setActiveProjectId(null);
    setModelId(settings.defaultModel);
    setReasoningEffort(settings.defaultReasoning);
  };

  const handleSelectThread = (id: string) => {
    if (voiceActive && id !== activeThreadId) stopVoiceSession();
    const thread = threads.find((t) => t.id === id);
    discardPrivateThreads(id);
    if (id !== activeThreadId) setImageMode(false);
    setActiveNav("chat");
    setActiveThreadId(id);
    setTemporaryChat(false);
    if (thread) {
      setModelId(thread.modelId);
      const lastDocMsg = [...thread.messages]
        .reverse()
        .find((m) => m.documentId);
      if (!lastDocMsg) setOpenDocumentId(null);
    }
  };

  const handleOpenDocument = (docId: string) => {
    const doc = documents.find((d) => d.id === docId);
    if (!doc) return;
    setActiveNav("chat");
    if (doc.chatId && threads.some((t) => t.id === doc.chatId)) {
      setActiveThreadId(doc.chatId);
    }
    setOpenDocumentId(docId);
    setSidebarCollapsed(true); // Auto-collapse to slim rail (matches Screen 5)
  };

  const handleOpenCodeInCanvas = (
    title: string,
    code: string,
    language: string
  ) => {
    const isCode = language !== "markdown";
    const newDoc: DocumentItem = {
      id: "doc-" + nowMs(),
      title,
      filename: isCode ? title : title.replace(/\s+/g, "_") + ".md",
      status: "Draft",
      owner: user.name,
      kind: isCode ? "code" : "markdown",
      language,
      currentVersion: 1,
      chatId: activeThreadId ?? undefined,
      versions: [
        {
          version: 1,
          updatedAt: "Just now",
          note: "Opened from chat",
          content: code,
        },
      ],
    };
    setDocuments((prev) => [newDoc, ...prev]);
    setOpenDocumentId(newDoc.id);
    setSidebarCollapsed(true);
  };

  const handleCreateBlankDocument = () => {
    const newDoc: DocumentItem = {
      id: "doc-" + nowMs(),
      title: "Untitled Specification",
      filename: "Untitled_Spec.md",
      status: "Draft",
      owner: user.name,
      kind: "markdown",
      currentVersion: 1,
      versions: [
        {
          version: 1,
          updatedAt: "Just now",
          note: "Created blank document",
          content: `# Untitled Specification\n\n## 1. Overview\n\nWrite your notes here, or ask Aisod 3A on the left to draft and refine sections.\n\n> Tip: Click any paragraph in Preview mode to open inline AI edits.`,
        },
      ],
    };
    setDocuments((prev) => [newDoc, ...prev]);
    setActiveNav("chat");
    setOpenDocumentId(newDoc.id);
    setSidebarCollapsed(true);
  };

  const handleUpdateDocument = (
    docId: string,
    newContent: string,
    note?: string
  ) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const nextVersion =
          Math.max(...d.versions.map((v) => v.version), 0) + 1;
        return {
          ...d,
          currentVersion: nextVersion,
          versions: [
            ...d.versions,
            {
              version: nextVersion,
              updatedAt: "Updated just now",
              note,
              content: newContent,
            },
          ],
        };
      })
    );
  };

  // Typing in the Canvas: the first edit makes a new "Your edits" version, later keystrokes update it
  const handleSaveDocumentEdit = (docId: string, newContent: string) => {
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const latest = Math.max(...d.versions.map((v) => v.version), 0);
        const current = d.versions.find((v) => v.version === d.currentVersion);
        if (current && current.version === latest && current.note === "Your edits") {
          return {
            ...d,
            versions: d.versions.map((v) =>
              v.version === current.version
                ? { ...v, content: newContent, updatedAt: "Edited just now" }
                : v
            ),
          };
        }
        return {
          ...d,
          currentVersion: latest + 1,
          versions: [
            ...d.versions,
            { version: latest + 1, updatedAt: "Edited just now", note: "Your edits", content: newContent },
          ],
        };
      })
    );
  };

  const handleSelectDocVersion = (docId: string, version: number) => {
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === docId ? { ...d, currentVersion: version } : d
      )
    );
  };

  // ---------------------------------------------------------------------------
  // Voice mode
  // Echo handling: speech recognition is OFF while Aisod speaks, so it can never
  // transcribe its own voice from the speakers. Barge-in is detected with an
  // echo-cancelled + noise-suppressed mic level meter instead, and recognition
  // restarts fresh (no buffered echo) once Aisod stops talking.
  // ---------------------------------------------------------------------------

  const stopRecognition = () => {
    const rec = recognitionRef.current;
    recognitionRef.current = null; // tells onend not to auto-restart
    try {
      if (rec?.abort) rec.abort();
      else rec?.stop();
    } catch {
      // ignore
    }
  };

  const markSpeechEnded = () => {
    if (currentSpokenTextRef.current) {
      lastSpokenTextRef.current = currentSpokenTextRef.current;
    }
    speechEndedAtRef.current = nowMs();
    isSpeakingRef.current = false;
    currentSpokenTextRef.current = "";
  };

  const resumeListeningSoon = (delayMs: number) => {
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
    restartTimerRef.current = window.setTimeout(() => {
      restartTimerRef.current = null;
      if (voiceActiveRef.current && !voiceMutedRef.current && !isSpeakingRef.current) {
        startSpeechRecognition();
      }
    }, delayMs);
  };

  const interruptSpeaking = () => {
    const wasSpeaking = isSpeakingRef.current;
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (abortRef.current) handleStopGenerating();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    markSpeechEnded();
    if (voiceActiveRef.current && !voiceMutedRef.current) {
      setVoiceStatus("listening");
      setVoiceInterimText("");
      // User barged in: listen immediately (their voice is already coming in)
      resumeListeningSoon(wasSpeaking ? 60 : 0);
    }
  };

  const stopVad = () => {
    if (vadTimerRef.current) window.clearInterval(vadTimerRef.current);
    vadTimerRef.current = null;
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  };

  // Echo-cancelled voice-activity detector used only for barge-in while Aisod talks
  const startVad = async () => {
    if (micStreamRef.current || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (!voiceActiveRef.current || voiceMutedRef.current || micStreamRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      micStreamRef.current = stream;
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);

      let noiseFloor = 0.01;
      let echoLevel = 0;
      let hits = 0;

      vadTimerRef.current = window.setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / buf.length);

        if (!isSpeakingRef.current || voiceMutedRef.current) {
          // Learn the room's background noise while nobody's talking to us
          if (rms < noiseFloor * 2.5) noiseFloor = noiseFloor * 0.95 + rms * 0.05;
          echoLevel = 0;
          hits = 0;
          return;
        }

        // Ignore the first moments of playback while echo cancellation adapts
        if (nowMs() - speechStartedAtRef.current < 450) {
          echoLevel = Math.max(echoLevel, rms);
          return;
        }

        const threshold = Math.max(0.03, noiseFloor * 4, echoLevel * 2.2);
        if (rms > threshold) {
          hits += 1;
        } else {
          hits = Math.max(0, hits - 1);
          // Slowly track any residual speaker echo the canceller lets through
          echoLevel = echoLevel * 0.96 + rms * 0.04;
        }

        // ~300ms of sustained real voice over Aisod = interrupt
        if (hits >= 6 && autoInterruptRef.current) {
          hits = 0;
          interruptSpeaking();
        }
      }, 50);
    } catch {
      // Mic level meter unavailable; voice still works, just without barge-in
    }
  };

  const pauseVoice = (error: string | null) => {
    voiceMutedRef.current = true;
    stopRecognition();
    stopVad();
    setVoiceStatus("muted");
    setVoiceInterimText("");
    setVoiceError(error);
  };

  const stopVoiceSession = () => {
    if (!voiceActiveRef.current) return;
    voiceActiveRef.current = false;
    voiceMutedRef.current = false;
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
    interruptSpeaking();
    stopRecognition();
    stopVad();
    setVoiceActive(false);
    setVoiceInterimText("");
    setVoiceError(null);
    setVoiceStatus("listening");
  };

  const normalizeSpeech = (t: string) =>
    t.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();

  // Last line of defence: drop transcripts that match what Aisod just said
  const isLikelySelfEcho = (heard: string): boolean => {
    const spoken =
      currentSpokenTextRef.current ||
      (nowMs() - speechEndedAtRef.current < 4000 ? lastSpokenTextRef.current : "");
    if (!spoken) return false;
    const normHeard = normalizeSpeech(heard);
    if (!normHeard) return true;
    const normSpoken = normalizeSpeech(spoken);
    // Short replies ("yes", "stop") are always treated as the user
    if (normHeard.split(" ").length < 3) return false;
    if (normSpoken.includes(normHeard)) return true;
    const words = normHeard.split(" ").filter((w) => w.length > 2);
    if (words.length === 0) return false;
    const spokenWords = new Set(normSpoken.split(" "));
    const matched = words.filter((w) => spokenWords.has(w)).length;
    return words.length >= 3 && matched / words.length >= 0.7;
  };

  const startSpeechRecognition = () => {
    if (!voiceActiveRef.current || voiceMutedRef.current) return;
    if (isSpeakingRef.current) return; // never listen to ourselves
    if (typeof window === "undefined") return;

    type SpeechRecInstance = {
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onresult: (e: {
        resultIndex: number;
        results: ArrayLike<{
          isFinal: boolean;
          0: { transcript: string };
        }>;
      }) => void;
      onerror: (e: { error?: string }) => void;
      onend: () => void;
      start: (track?: MediaStreamTrack) => void;
      stop: () => void;
      abort: () => void;
    };

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };

    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      pauseVoice("Use Chrome or Edge for voice input.");
      return;
    }

    stopRecognition();

    const rec = new SpeechRec();
    rec.lang = speechLangRef.current;
    rec.continuous = true;
    rec.interimResults = true;

    rec.onresult = (event) => {
      if (recognitionRef.current !== rec || isSpeakingRef.current) return;
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? "";
        if (res.isFinal) finalChunk += text;
        else interim += text;
      }

      const candidate = (finalChunk || interim).trim();
      if (!candidate) return;
      if (isLikelySelfEcho(candidate)) {
        setVoiceInterimText("");
        return;
      }

      if (interim.trim()) {
        setVoiceStatus("listening");
        setVoiceInterimText(interim.trim());
      }

      if (finalChunk.trim()) {
        stopRecognition();
        const spoken = finalChunk.trim();
        setVoiceInterimText("");
        setVoiceStatus("thinking");
        handleSendMessageRef.current(spoken, []);
      }
    };

    rec.onerror = (e) => {
      if (recognitionRef.current !== rec || e.error === "no-speech") return;
      pauseVoice(e.error === "not-allowed" || e.error === "service-not-allowed"
        ? "Allow microphone access, then retry."
        : e.error === "audio-capture"
        ? "Check your microphone, then retry."
        : "Speech recognition disconnected. Tap retry.");
    };

    rec.onend = () => {
      // Keep listening between turns, unless we stopped on purpose (e.g. Aisod is speaking)
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
        resumeListeningSoon(180);
      }
    };

    try {
      // Newer Chrome can recognise from our echo-cancelled mic track directly
      const track = micStreamRef.current?.getAudioTracks()[0];
      try {
        if (track) rec.start(track);
        else rec.start();
      } catch {
        rec.start();
      }
      recognitionRef.current = rec;
      setVoiceError(null);
      setVoiceStatus("listening");
    } catch {
      pauseVoice("Couldn’t start the microphone. Tap retry.");
    }
  };

  const speakVoiceReply = async (text: string) => {
    if (!voiceActiveRef.current || voiceMutedRef.current) return;
    const clean = text.trim();
    if (!clean) {
      if (voiceActiveRef.current && !voiceMutedRef.current) {
        resumeListeningSoon(0);
      }
      return;
    }

    // Abort any previous TTS playback
    ttsAbortRef.current?.abort();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }

    const controller = new AbortController();
    ttsAbortRef.current = controller;
    currentSpokenTextRef.current = clean;
    setVoiceStatus("speaking");
    setVoiceInterimText("");

    const finish = (error?: string) => {
      if (ttsAbortRef.current !== controller) return; // superseded or interrupted
      ttsAbortRef.current = null;
      markSpeechEnded();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
      audioRef.current = null;
      if (error) return pauseVoice(error);
      if (voiceActiveRef.current && !voiceMutedRef.current) {
        setVoiceStatus("listening");
        // Short pause lets the room's echo die out before the mic reopens
        resumeListeningSoon(350);
      }
    };

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: await authJsonHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          text: clean,
          preset: settings.voicePreset,
          speed: settings.voiceSpeed,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        return finish(data?.error || "Voice playback failed. Tap retry.");
      }

      const blob = await res.blob();
      if (!voiceActiveRef.current || controller.signal.aborted) return;

      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onended = () => finish();
      audio.onerror = () => finish("Audio couldn’t play. Tap retry.");

      // Mic off for recognition while we talk; the VAD handles interruptions
      stopRecognition();
      isSpeakingRef.current = true;
      speechStartedAtRef.current = nowMs();
      await audio.play();
    } catch {
      finish("Audio couldn’t play. Tap retry.");
    }
  };

  const handleStartVoice = () => {
    setActiveNav("chat");
    voiceActiveRef.current = true;
    voiceMutedRef.current = false;
    setVoiceActive(true);
    setVoiceError(null);
    setVoiceInterimText("");
    setVoiceStatus("listening");
    startSpeechRecognition();
    if (!voiceMutedRef.current && autoInterruptRef.current) void startVad();
  };

  const handleToggleVoiceMute = () => {
    if (voiceMutedRef.current) return handleStartVoice();
    pauseVoice(null);
    interruptSpeaking();
  };

  const generateAiTitle = async (
    threadId: string,
    placeholderTitle: string,
    userText: string,
    assistantText: string
  ) => {
    try {
      const res = await fetch("/api/title", {
        method: "POST",
        headers: await authJsonHeaders(),
        body: JSON.stringify({ user: userText, assistant: assistantText }),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { title?: string };
      const clean = json.title?.trim();
      if (!clean) return;
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId && t.title === placeholderTitle ? { ...t, title: clean } : t
        )
      );
    } catch {
      // Keep the fallback title quietly
    }
  };

  const streamAssistantTurn = async (
    threadId: string,
    promptText: string,
    attachments: AttachmentItem[],
    history: Array<{ role: "user" | "assistant"; content: string }> = [],
    options?: {
      modelId?: ModelId;
      forceImageMode?: boolean;
      lastImageDataUrl?: string;
      lastImagePrompt?: string;
      voiceMode?: boolean;
      project?: ProjectItem | null;
      isPrivate?: boolean;
      combinedTurn?: boolean;
      titleForFirstTurn?: string;
    }
  ) => {
    const turnModel = options?.modelId ?? modelId;
    const assistantMsgId = "m-ai-" + nowMs();
    const attachedImage = attachments.find((a) => a.dataUrl);
    const initialAssistant: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: "Just now",
      modelId: turnModel,
      reasoningEffort,
      thinkingSteps: [],
      isThinking: false,
      isStreaming: true,
      feedback: null,
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? { ...t, modelId: turnModel, messages: [...t.messages, initialAssistant] }
          : t
      )
    );

    setIsGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const turn = { controller, threadId, assistantMsgId, hidden: document.visibilityState === "hidden" };
    activeTurnRef.current = turn;
    const canFinishInBackground = cloudStatus === "on" && !options?.isPrivate;
    let requestError: string | undefined;
    if (canFinishInBackground) void flushSync(); // make sure the user's message is in the cloud

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: await authJsonHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          prompt: promptText,
          history,
          modelId: turnModel,
          reasoningEffort,
          thinkEnabled,
          webEnabled,
          voiceMode: options?.voiceMode,
          combinedTurn: options?.combinedTurn,
          forceImageMode: options?.forceImageMode,
          attachedImageDataUrl: attachedImage?.dataUrl,
          lastImageDataUrl: options?.lastImageDataUrl,
          lastImagePrompt: options?.lastImagePrompt,
          imageOptions,
          customInstructions: settings.customInstructions,
          attachments: attachments
            .filter((a) => !a.dataUrl)
            .map((a) => ({ name: a.name, type: a.type, content: a.previewText })),
          activeDocument: openDocument
            ? {
                title: openDocument.title,
                content:
                  openDocument.versions.find(
                    (v) => v.version === openDocument.currentVersion
                  )?.content ?? "",
              }
            : undefined,
          projectName: options?.project?.name,
          projectInstructions: options?.project?.instructions,
          projectFiles: options?.project?.files?.map((f) => ({
            name: f.name,
            content: f.content,
          })),
          memories: settings.crossChatMemory ? memories.map((m) => m.text) : [],
          memoryEnabled: settings.crossChatMemory,
          isPrivate: options?.isPrivate,
          language: settings.language,
          responseStyle: settings.responseStyle,
          notify: canFinishInBackground
            ? { threadId, assistantMsgId, activeDocumentId: openDocument?.id }
            : undefined,
        }),
      });

      if (!res.ok) {
        const data: { error?: string } = await res.json().catch(() => ({}));
        requestError = data.error || "Please try again shortly.";
        throw new Error(requestError);
      }
      if (!res.body) throw new Error(`Request failed (${res.status})`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed = false;
      let spokenAccumulator = "";
      let generatedImageInTurn = false;
      let generatedImagePrompt = "";
      let imageError = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (!completed) {
            requestError = "The reply was interrupted. Please try again.";
            throw new Error(requestError);
          }
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() ?? "";

        for (const chunk of events) {
          const line = chunk.trim();
          if (!line.startsWith("data: ")) continue;
          const evt = JSON.parse(line.slice(6)) as {
            type: string;
            step?: string;
            duration?: number;
            webSources?: WebSource[];
            text?: string;
            mode?: "generate" | "edit";
            model?: string;
            prompt?: string;
            dataUrl?: string;
            dataUrls?: string[];
            notice?: string;
            count?: number;
            aspectRatio?: ImageAspectRatio;
            style?: string;
            durationMs?: number;
            error?: string;
            update?: boolean;
            document?: { title: string; filename: string; content: string };
            name?: string;
            title?: string;
            words?: number;
            preview?: string;
          };

          const patchMsg = (patch: (m: ChatMessage) => ChatMessage) =>
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? { ...t, messages: t.messages.map((m) => (m.id === assistantMsgId ? patch(m) : m)) }
                  : t
              )
            );

          if (evt.type === "error") {
            requestError = evt.error || "Aisod couldn’t finish this reply. Please retry.";
            throw new Error(requestError);
          }
          if (evt.type === "tool_start" && evt.name) {
            const name = evt.name;
            if (name !== "generate_image" && name !== "edit_image") {
              patchMsg((m) => ({ ...m, isThinking: false, liveTool: { name, words: 0 } }));
            }
            continue;
          }
          if (evt.type === "tool_progress" && evt.name) {
            const { name, title, words, preview } = evt;
            patchMsg((m) => ({ ...m, liveTool: { name, title, words, preview } }));
            continue;
          }
          if (evt.type === "document" || evt.type === "memory" || evt.type === "image_start" || evt.type === "done") {
            patchMsg((m) => (m.liveTool ? { ...m, liveTool: undefined } : m));
          }

          if (evt.type === "thinking_start") {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, isThinking: true } : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "image_start") {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              isThinking: false,
                              imageGeneration: {
                                status: "generating",
                                prompt: evt.prompt ?? promptText,
                                mode: evt.mode ?? "generate",
                                model:
                                  evt.model ??
                                  (turnModel === "aisod-3a-uncensored"
                                    ? "seedream-v5-5"
                                    : "flux-3-1-image"),
                                count: evt.count ?? 1,
                                aspectRatio: evt.aspectRatio,
                                style: evt.style,
                                startedAt: nowMs(),
                              },
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "image_done" && evt.dataUrl) {
            generatedImageInTurn = true;
            generatedImagePrompt = evt.prompt ?? promptText;
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              isThinking: false,
                              isStreaming: false,
                              imageGeneration: {
                                status: "done",
                                prompt: evt.prompt ?? promptText,
                                dataUrl: evt.dataUrl,
                                notice: evt.notice,
                                variants:
                                  evt.dataUrls && evt.dataUrls.length > 1
                                    ? evt.dataUrls.map((d) => ({ dataUrl: d }))
                                    : undefined,
                                selected: 0,
                                mode: evt.mode ?? "generate",
                                model:
                                  evt.model ??
                                  (turnModel === "aisod-3a-uncensored"
                                    ? "seedream-v5-5"
                                    : "flux-3-1-image"),
                                aspectRatio: evt.aspectRatio,
                                style: evt.style,
                                durationMs: evt.durationMs,
                              },
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "image_error") {
            imageError = evt.error || "Image generation failed.";
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              isThinking: false,
                              isStreaming: false,
                              imageGeneration: {
                                status: "error",
                                prompt: promptText,
                                mode: m.imageGeneration?.mode ?? "generate",
                                error: evt.error || "Image generation failed.",
                              },
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "thinking_step" && evt.step) {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              thinkingSteps: [
                                ...(m.thinkingSteps ?? []),
                                evt.step!,
                              ],
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "sources" && evt.webSources?.length) {
            const sources = evt.webSources;
            patchMsg((m) => ({ ...m, webSources: sources }));
          } else if (evt.type === "thinking_done") {
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? {
                              ...m,
                              isThinking: false,
                              thinkingDuration: evt.duration,
                              webSources: evt.webSources ?? m.webSources,
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "memory" && evt.text) {
            const fact = evt.text;
            setMemories((prev) =>
              prev.some((m) => m.text.toLowerCase() === fact.toLowerCase())
                ? prev
                : [{ id: "mem-" + nowMs(), text: fact, createdAt: new Date().toLocaleDateString() }, ...prev]
            );
          } else if (evt.type === "document" && evt.document && evt.update && openDocument) {
            handleUpdateDocument(openDocument.id, evt.document.content, "Edited by " + turnModel);
            const updatedId = openDocument.id;
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId ? { ...m, documentId: updatedId } : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "document" && evt.document) {
            const createdDocId = "doc-" + nowMs();
            const docItem: DocumentItem = {
              id: createdDocId,
              title: evt.document.title,
              filename: evt.document.filename,
              status: "Draft",
              owner: user.name,
              kind: "markdown",
              currentVersion: 1,
              chatId: threadId,
              versions: [
                {
                  version: 1,
                  updatedAt: "Updated just now",
                  note: "Generated by " + turnModel,
                  content: evt.document.content,
                },
              ],
            };
            setDocuments((prev) => [docItem, ...prev]);
            setOpenDocumentId(createdDocId);
            setSidebarCollapsed(true);

            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, documentId: createdDocId }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "delta" && evt.text) {
            spokenAccumulator += evt.text;
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, content: m.content + evt.text! }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "done") {
            completed = true;
            notifyIfHidden(threadId, imageError ? "The image request failed. Open the chat for details." : spokenAccumulator);
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantMsgId
                          ? { ...m, isThinking: false, isStreaming: false }
                          : m
                      ),
                    }
                  : t
              )
            );
            if (
              options?.titleForFirstTurn &&
              (spokenAccumulator.trim() || generatedImagePrompt)
            ) {
              void generateAiTitle(
                threadId,
                options.titleForFirstTurn,
                promptText,
                spokenAccumulator.trim() || `Generated image: ${generatedImagePrompt}`
              );
            }
            if (options?.voiceMode && voiceActiveRef.current) {
              speakVoiceReply(
                imageError || spokenAccumulator ||
                  (generatedImageInTurn ? "Done, I put the image in the chat for you." : "")
              );
            }
          }
        }
      }
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (options?.voiceMode && voiceActiveRef.current && !controller.signal.aborted) {
        pauseVoice(requestError || "The connection dropped. Tap retry.");
      }
      if (!controller.signal.aborted && !requestError && canFinishInBackground && turn.hidden) {
        // The phone suspended the app mid-reply; the server is finishing it in the background.
        void recoverFromCloud(threadId, assistantMsgId);
        return;
      }
      if (controller.signal.reason === "superseded") {
        // The user sent another message: keep whatever was said so far, drop empty replies
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: t.messages
                    .filter(
                      (m) =>
                        m.id !== assistantMsgId ||
                        m.content.trim() ||
                        m.imageGeneration?.status === "done"
                    )
                    .map((m) =>
                      m.id === assistantMsgId
                        ? {
                            ...m,
                            isThinking: false,
                            isStreaming: false,
                            liveTool: undefined,
                            imageGeneration:
                              m.imageGeneration?.status === "generating"
                                ? undefined
                                : m.imageGeneration,
                          }
                        : m
                    ),
                }
              : t
          )
        );
        return;
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId
                      ? {
                        ...m,
                        isThinking: false,
                        isStreaming: false,
                        liveTool: undefined,
                        imageGeneration:
                          m.imageGeneration?.status === "generating"
                            ? {
                                ...m.imageGeneration,
                                status: "error",
                                error: requestError ?? "Image generation stopped.",
                              }
                            : m.imageGeneration,
                        content:
                          m.imageGeneration
                            ? m.content
                            : [m.content, requestError].filter(Boolean).join("\n\n") ||
                              (aborted
                                ? "Generation stopped. Send another prompt whenever you're ready."
                                : "Something went wrong reaching Aisod. Check your connection and try again."),
                      }
                    : m
                ),
              }
            : t
        )
      );
    } finally {
      // Only the newest turn controls the "generating" state
      if (activeTurnRef.current?.controller === controller) {
        activeTurnRef.current = null;
        abortRef.current = null;
        setIsGenerating(false);
      }
    }
  };

  // A new message arrived while Aisod was still replying (typed or spoken):
  // stop the old reply and any speech so the new one builds on top of it.
  const supersedeActiveTurn = () => {
    const turn = activeTurnRef.current;
    if (turn) {
      activeTurnRef.current = null;
      cancelTurnOnServer(turn.assistantMsgId);
      turn.controller.abort("superseded");
    }
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (isSpeakingRef.current) markSpeechEnded();
    return turn;
  };

  const handleSendMessage = (text: string, attachments: AttachmentItem[]) => {
    const interrupted = supersedeActiveTurn();
    const userMsg: ChatMessage = {
      id: "m-u-" + nowMs(),
      role: "user",
      content: text,
      createdAt: "Just now",
      attachments: attachments.length > 0 ? attachments : undefined,
    };

    let targetThreadId = activeThreadId;
    let firstTurnTitle: string | undefined;

    if (!targetThreadId) {
      targetThreadId = "chat-" + nowMs();
      const title =
        text.length > 36 ? text.slice(0, 36).trim() + "…" : text.trim();
      const fallbackTitle = title || "New Conversation";
      if (!temporaryChat) firstTurnTitle = fallbackTitle;
      const newThread: ChatThread = {
        id: targetThreadId,
        title: fallbackTitle,
        group: "Today",
        updatedAt: "Just now",
        updatedAtMs: nowMs(),
        modelId,
        isTemporary: temporaryChat,
        projectId: temporaryChat ? undefined : activeProjectId ?? undefined,
        messages: [userMsg],
      };
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(targetThreadId);
    } else {
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                updatedAt: "Just now",
                updatedAtMs: nowMs(),
                messages: [...t.messages, userMsg],
              }
            : t
        )
      );
    }

    const lastImageMsg = activeThread
      ? [...activeThread.messages]
          .reverse()
          .find(
            (m) =>
              m.imageGeneration?.dataUrl ||
              m.attachments?.some((a) => a.dataUrl)
          )
      : undefined;

    const lastImageDataUrl =
      lastImageMsg?.imageGeneration?.dataUrl ??
      lastImageMsg?.attachments?.find((a) => a.dataUrl)?.dataUrl;

    const lastImagePrompt = lastImageMsg?.imageGeneration?.prompt;

    const STATUS_LINES = [
      "Generation stopped. Send another prompt whenever you're ready.",
      "Something went wrong reaching Aisod. Check your connection and try again.",
    ];
    const priorHistory =
      activeThread?.messages
        .map((m) => {
          // A failed image request is a completed turn, not an instruction to retry.
          if (m.imageGeneration?.status === "error") {
            return { role: m.role, content: "The image request failed." };
          }
          if (m.imageGeneration?.status === "done") {
            return {
              role: m.role,
              content: m.content.trim() || "Done.",
            };
          }
          // A reply the user just cut off: keep the part they heard, marked as cut off
          if (interrupted && m.id === interrupted.assistantMsgId && m.content.trim()) {
            return { role: m.role, content: m.content.trim() + " — (interrupted by the user)" };
          }
          return { role: m.role, content: m.content };
        })
        .filter(
          (m) => m.content.trim().length > 0 && !STATUS_LINES.includes(m.content.trim())
        ) ?? [];
    // Previous message(s) never got a full answer -> answer them together with this one
    const combinedTurn =
      Boolean(interrupted) || priorHistory[priorHistory.length - 1]?.role === "user";

    const forceImg = imageMode;
    if (imageMode) setImageMode(false);

    void streamAssistantTurn(targetThreadId, text, attachments, priorHistory, {
      forceImageMode: forceImg,
      lastImageDataUrl,
      lastImagePrompt,
      voiceMode: voiceActiveRef.current,
      project: currentProject,
      isPrivate: isPrivateView,
      combinedTurn,
      titleForFirstTurn: firstTurnTitle,
    });
  };

  const handleUpscaleImage = async (
    sourceMessageId: string,
    imageSrc: string,
    threadIdOverride?: string
  ) => {
    if (isGenerating) return;
    const targetThreadId = threadIdOverride ?? activeThreadId;
    if (!targetThreadId) return;
    const targetThread = threads.find((t) => t.id === targetThreadId);
    const sourceMsg = targetThread?.messages.find((m) => m.id === sourceMessageId);
    const sourceImg = sourceMsg?.imageGeneration;

    if (threadIdOverride) {
      setActiveNav("chat");
      setActiveThreadId(threadIdOverride);
      setOpenDocumentId(null);
    }

    const assistantMsgId = "m-ai-" + nowMs();
    const prompt = sourceImg?.prompt || "Upscaled image";
    const loadingMsg: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: "Just now",
      modelId,
      isStreaming: true,
      feedback: null,
      imageGeneration: {
        status: "generating",
        mode: "upscale",
        prompt,
        aspectRatio: sourceImg?.aspectRatio,
        style: sourceImg?.style,
        count: 1,
        startedAt: nowMs(),
      },
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === targetThreadId
          ? {
              ...t,
              updatedAt: "Just now",
              updatedAtMs: nowMs(),
              messages: [...t.messages, loadingMsg],
            }
          : t
      )
    );

    setIsGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/upscale", {
        method: "POST",
        headers: await authJsonHeaders(),
        signal: controller.signal,
        body: JSON.stringify({ image: imageSrc }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        path?: string;
        url?: string;
        durationMs?: number;
        error?: string;
      };
      if (!res.ok || !json.url || !json.path) {
        throw new Error(json.error || `Upscale failed (${res.status})`);
      }

      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        isStreaming: false,
                        imageGeneration: {
                          status: "done",
                          mode: "upscale",
                          prompt,
                          dataUrl: json.url,
                          storagePath: json.path,
                          aspectRatio: sourceImg?.aspectRatio,
                          style: sourceImg?.style,
                          durationMs: json.durationMs,
                        },
                      }
                    : m
                ),
              }
            : t
        )
      );
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      const message = aborted
        ? "Upscale stopped."
        : err instanceof Error
        ? err.message
        : "Upscale failed.";
      setThreads((prev) =>
        prev.map((t) =>
          t.id === targetThreadId
            ? {
                ...t,
                messages: t.messages.map((m) =>
                  m.id === assistantMsgId
                    ? {
                        ...m,
                        isStreaming: false,
                        imageGeneration: {
                          status: "error",
                          mode: "upscale",
                          prompt,
                          error: message,
                        },
                      }
                    : m
                ),
              }
            : t
        )
      );
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setIsGenerating(false);
      }
    }
  };

  const handleSelectImageVariant = (messageId: string, index: number, threadId = activeThreadId) => {
    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? {
              ...t,
              messages: t.messages.map((m) => {
                const img = m.imageGeneration;
                const v = img?.variants?.[index];
                if (m.id !== messageId || !img || !v?.dataUrl) return m;
                return {
                  ...m,
                  imageGeneration: { ...img, selected: index, dataUrl: v.dataUrl, storagePath: v.storagePath },
                };
              }),
            }
          : t
      )
    );
  };

  const handleStopGenerating = () => {
    if (activeTurnRef.current) cancelTurnOnServer(activeTurnRef.current.assistantMsgId);
    abortRef.current?.abort();
  };

  const handleRegenerate = (messageId: string) => {
    if (!activeThread || isGenerating) return;
    const idx = activeThread.messages.findIndex((m) => m.id === messageId);
    if (idx <= 0) return;
    let prevUserIdx = -1;
    for (let i = idx - 1; i >= 0; i--) {
      if (activeThread.messages[i].role === "user") {
        prevUserIdx = i;
        break;
      }
    }
    if (prevUserIdx < 0) return;
    const prevUser = activeThread.messages[prevUserIdx];
    const priorMessages = activeThread.messages.slice(0, prevUserIdx);
    const prevImageMsg = [...priorMessages]
      .reverse()
      .find(
        (m) =>
          m.imageGeneration?.dataUrl ||
          m.attachments?.some((a) => a.dataUrl)
      );
    const lastImageDataUrl =
      prevImageMsg?.imageGeneration?.dataUrl ??
      prevImageMsg?.attachments?.find((a) => a.dataUrl)?.dataUrl;
    const lastImagePrompt = prevImageMsg?.imageGeneration?.prompt;
    const targetMode = activeThread.messages[idx]?.imageGeneration?.mode;

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? { ...t, messages: t.messages.filter((m) => m.id !== messageId) }
          : t
      )
    );
    const priorHistory = priorMessages
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    void streamAssistantTurn(
      activeThread.id,
      prevUser.content,
      prevUser.attachments ?? [],
      priorHistory,
      {
        project: currentProject,
        isPrivate: isPrivateView,
        // Redo a generated image as an image, not as a text reply
        forceImageMode: targetMode === "generate",
        lastImageDataUrl,
        lastImagePrompt,
      }
    );
  };

  const handleBranchFrom = (messageId: string) => {
    if (!activeThread) return;
    const idx = activeThread.messages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    const branchedId = "chat-branch-" + nowMs();
    const branched: ChatThread = {
      ...activeThread,
      id: branchedId,
      title: `${activeThread.title} (Branch)`,
      group: "Today",
      updatedAt: "Just now",
      updatedAtMs: nowMs(),
      messages: activeThread.messages.slice(0, idx + 1),
    };
    setThreads((prev) => [branched, ...prev]);
    setActiveThreadId(branchedId);
  };

  const handleFeedback = (messageId: string, value: "up" | "down") => {
    if (!activeThreadId) return;
    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThreadId
          ? {
              ...t,
              messages: t.messages.map((m) =>
                m.id === messageId
                  ? { ...m, feedback: m.feedback === value ? null : value }
                  : m
              ),
            }
          : t
      )
    );
  };

  const commitPendingDelete = () => {
    if (pendingDeleteTimerRef.current) {
      window.clearTimeout(pendingDeleteTimerRef.current);
      pendingDeleteTimerRef.current = null;
    }
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    pendingDeleteRef.current = null;
    setPendingDelete(null);

    if (uid && !pending.thread.isTemporary) {
      const deletedPaths = collectThreadImagePaths(uid, pending.thread);
      if (deletedPaths.length > 0) {
        // Never delete images still shared with another thread (e.g. a branched chat)
        const keptPaths = new Set(
          syncDataRef.current.threads
            .filter((t) => t.id !== pending.thread.id)
            .flatMap((t) => collectThreadImagePaths(uid, t))
        );
        const orphanPaths = deletedPaths.filter((p) => !keptPaths.has(p));
        if (orphanPaths.length > 0) void deleteStorageFiles(orphanPaths);
      }
      if (cloudStatus === "on") void flushSync();
    }
  };

  const handleDeleteThread = (id: string) => {
    const idx = threads.findIndex((t) => t.id === id);
    if (idx < 0) return;
    // Finalize any earlier pending delete before starting a new undo window
    commitPendingDelete();

    const target = threads[idx];
    const wasActive = activeThreadId === id;
    setThreads((prev) => prev.filter((t) => t.id !== id));
    drafts.current.delete(id);
    if (wasActive) {
      if (voiceActive) stopVoiceSession();
      setActiveThreadId(null);
      setOpenDocumentId(null);
    }

    const entry = { thread: target, index: idx, wasActive };
    pendingDeleteRef.current = entry;
    setPendingDelete(entry);
    pendingDeleteTimerRef.current = window.setTimeout(() => {
      commitPendingDelete();
    }, 6000);
  };

  const handleUndoDelete = () => {
    if (pendingDeleteTimerRef.current) {
      window.clearTimeout(pendingDeleteTimerRef.current);
      pendingDeleteTimerRef.current = null;
    }
    const pending = pendingDeleteRef.current;
    if (!pending) return;
    pendingDeleteRef.current = null;
    setPendingDelete(null);

    setThreads((prev) => {
      if (prev.some((t) => t.id === pending.thread.id)) return prev;
      const next = [...prev];
      next.splice(Math.min(pending.index, next.length), 0, pending.thread);
      return next;
    });
    if (pending.wasActive) {
      setActiveThreadId(pending.thread.id);
      setActiveNav("chat");
    }
  };

  const handleOpenShare = () => {
    if (!activeThread) return;
    setShareError(null);
    setShareOpen(true);
  };

  const handleCopyShareText = () => {
    if (!activeThread) return;
    const text = activeThread.messages
      .map((m) => `${m.role === "user" ? "User" : "Aisod 3A"}:\n${m.content}`)
      .join("\n\n---\n\n");
    void navigator.clipboard?.writeText(text).catch(() => {});
  };

  const handleCreateShareLink = async () => {
    if (!activeThread || shareCreating) return;
    setShareCreating(true);
    setShareError(null);
    try {
      const hasImages = activeThread.messages.some((m) => m.imageGeneration?.status === "done");
      if (hasImages && cloudStatus === "on" && !activeThread.isTemporary) {
        await flushSync();
      }
      const messages: SharedMessage[] = activeThread.messages
        .filter((m) => m.content.trim() || m.imageGeneration?.status === "done")
        .map((m) => {
          const imgPath =
            uid && m.imageGeneration?.status === "done"
              ? resolveImageStoragePath(uid, m)
              : undefined;
          return {
            role: m.role,
            content: m.content,
            attachments: m.attachments?.length ? m.attachments.map((a) => a.name) : undefined,
            sources: m.webSources?.length ? m.webSources : undefined,
            image: imgPath
              ? {
                  path: imgPath,
                  prompt: m.imageGeneration!.prompt,
                  aspectRatio: m.imageGeneration!.aspectRatio,
                }
              : undefined,
          };
        });

      const res = await fetch("/api/share", {
        method: "POST",
        headers: await authJsonHeaders(),
        body: JSON.stringify({ title: activeThread.title, messages }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok || !json.id) throw new Error(json.error || "Couldn't create share link.");

      // Clean up previous snapshot for this thread if updating
      const prevShare = sharesByThread[activeThread.id];
      if (prevShare && prevShare.id !== json.id) {
        void fetch(`/api/share/${encodeURIComponent(prevShare.id)}`, {
          method: "DELETE",
          headers: await authJsonHeaders(),
        }).catch(() => {});
      }

      const url = `${window.location.origin}/share/${json.id}`;
      const record: ThreadShareRecord = {
        id: json.id,
        url,
        createdAt: new Date().toISOString(),
      };
      setSharesByThread((prev) => ({ ...prev, [activeThread.id]: record }));
      void navigator.clipboard?.writeText(url).catch(() => {});
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Couldn't create share link.");
    } finally {
      setShareCreating(false);
    }
  };

  const handleDeleteShareLink = async () => {
    if (!activeThread || shareDeleting) return;
    const existing = sharesByThread[activeThread.id];
    if (!existing) return;
    setShareDeleting(true);
    setShareError(null);
    try {
      const res = await fetch(`/api/share/${encodeURIComponent(existing.id)}`, {
        method: "DELETE",
        headers: await authJsonHeaders(),
      });
      if (!res.ok) throw new Error("Couldn't remove the link.");
      setSharesByThread((prev) => {
        const next = { ...prev };
        delete next[activeThread.id];
        return next;
      });
    } catch (err) {
      setShareError(err instanceof Error ? err.message : "Couldn't remove the link.");
    } finally {
      setShareDeleting(false);
    }
  };

  const handleExportActiveChat = () => {
    if (!activeThread) return;
    const md = activeThread.messages
      .map((m) => `### ${m.role === "user" ? "You" : "Aisod 3A"}\n\n${m.content}`)
      .join("\n\n---\n\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement("a");
    a.href = url;
    a.download = activeThread.title.replace(/[^a-z0-9]+/gi, "_") + ".md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleEnableNotifications = async () => {
    setNotifState("working");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setNotifState(permission === "denied" ? "blocked" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY as string),
        }));
      const token = await accessToken();
      const res = await fetch("/api/push", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      setNotifState("on");
    } catch (err) {
      console.error("[push] enable failed", err);
      setNotifState("off");
      window.alert(`Couldn't turn on notifications: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleDisableNotifications = async () => {
    setNotifState("working");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const token = await accessToken();
        await fetch("/api/push", {
          method: "DELETE",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
    } finally {
      setNotifState("off");
    }
  };

  const handleTestNotification = async () => {
    const token = await accessToken();
    const res = await fetch("/api/push", { method: "PUT", headers: { Authorization: `Bearer ${token}` } });
    const json = (await res.json().catch(() => ({}))) as { delivered?: number; error?: string };
    if (!res.ok || !json.delivered) window.alert(json.error || "No device received it. Try turning notifications off and on again.");
  };

  const handleTestEmail = async () => {
    const token = await accessToken();
    const res = await fetch("/api/email/test", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return res.ok && json.ok ? { ok: true } : { ok: false, error: json.error || "Couldn't send email." };
  };

  // Reply finished while the tab is in the background (app still open): show a local notification
  const notifyIfHidden = (threadId: string, text: string) => {
    if (document.visibilityState !== "hidden" || !("Notification" in window) || Notification.permission !== "granted") return;
    const thread = threads.find((t) => t.id === threadId);
    void navigator.serviceWorker?.ready.then((reg) =>
      reg.showNotification(thread?.title || "AisodChat", {
        body: text.replace(/[#*_`>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) || "Your reply is ready.",
        icon: "/icon-192.png",
        tag: `reply-${threadId}`,
        data: { url: `/?thread=${encodeURIComponent(threadId)}` },
      })
    );
  };

  // The connection dropped while the app was in the background: the server finishes the reply and
  // saves it to the cloud, so wait for it there instead of showing an error.
  const recoverFromCloud = async (threadId: string, assistantMsgId: string) => {
    if (!uid) return;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 3000));
      const t = await loadThread(uid, threadId).catch(() => null);
      const msg = t?.messages.find((m) => m.id === assistantMsgId);
      if (t && msg && !msg.isStreaming) {
        setThreads((prev) => prev.map((x) => (x.id === threadId ? { ...t, group: groupForTime(t.updatedAtMs) } : x)));
        void pullCloudRef.current(uid, false).catch(() => {});
        return;
      }
    }
    setThreads((prev) =>
      prev.map((x) =>
        x.id === threadId
          ? {
              ...x,
              messages: x.messages.map((m) =>
                m.id === assistantMsgId && m.isStreaming
                  ? { ...m, isStreaming: false, isThinking: false, liveTool: undefined, content: m.content || "The connection dropped before Aisod finished. Try again." }
                  : m
              ),
            }
          : x
      )
    );
  };

  const cancelTurnOnServer = (assistantMsgId: string) => {
    try {
      navigator.sendBeacon?.("/api/chat/cancel", JSON.stringify({ assistantMsgId }));
    } catch {
      // best effort
    }
  };

  const handleExportAllData = () => {
    const payload = {
      user,
      settings,
      threads: threads.filter((t) => !t.isTemporary),
      documents,
      projects,
      memories,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement("a");
    a.href = url;
    a.download = "aisodchat-export.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="workspace safe-screen flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <LatestHandler fn={stopVoiceSession} targetRef={stopVoiceRef} />
      <LatestHandler fn={handleSendMessage} targetRef={handleSendMessageRef} />
      {/* Left Navigation Sidebar */}
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        activeNav={activeNav}
        onSelectNav={(nav) => {
          setActiveNav(nav);
          if (nav !== "chat") setOpenDocumentId(null);
        }}
        threads={threads.map((t) =>
          t.updatedAtMs ? { ...t, group: groupForTime(t.updatedAtMs) } : t
        )}
        activeThreadId={activeThreadId}
        onNewChat={handleNewChat}
        onSelectThread={handleSelectThread}
        onDeleteThread={handleDeleteThread}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenSettings={() => {
          setMobileSidebarOpen(false);
          if (voiceActive) stopVoiceSession();
          setSettingsOpen(true);
        }}
        user={user}
        isAdmin={isAdmin}
      />

      {/* Main Content Shell (Single Pane OR Split-Screen with Document Canvas) */}
      <div className="flex-1 min-w-0 flex h-full">
        {/* Left / Primary Pane */}
        <div
          className={`@container flex flex-col min-w-0 h-full transition-all ${
            openDocument && activeNav === "chat"
              ? "hidden lg:flex lg:w-[42%] shrink-0"
              : "flex-1"
          }`}
        >
          {maintenanceBanner && maintenanceBanner !== dismissedBanner && (
            <div
              role="status"
              className="px-4 py-2 bg-[#eaf2ff] border-b border-[#bfdbfe] text-[#0f172a] text-[13px] flex items-center justify-between gap-3 shrink-0"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="size-2 rounded-full bg-[#0066FF] shrink-0" />
                <span className="truncate font-medium">{maintenanceBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setDismissedBanner(maintenanceBanner)}
                aria-label="Dismiss notice"
                className="p-1 rounded-md text-[#475569] hover:text-[#0f172a] hover:bg-white/60 transition-colors cursor-pointer shrink-0"
              >
                <CloseIcon size={14} />
              </button>
            </div>
          )}
          {/* Top Bar — seamless on New Chat, subtle hairline when viewing active thread */}
          <header
            className={`min-h-14 py-2 px-2 @lg:px-5 flex flex-wrap items-center gap-x-1 gap-y-1.5 @lg:gap-x-2 shrink-0 bg-[var(--bg-canvas)] ${
              activeThread || activeNav !== "chat"
                ? "border-b border-[var(--border-hairline)]/80"
                : ""
            }`}
          >
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden size-10 grid place-items-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
              aria-label="Open menu"
            >
              <SidebarToggleIcon size={20} />
            </button>

            {activeNav === "chat" && (currentProject || activeThread?.isTemporary) && (
              <div className="flex items-center min-w-0 gap-1.5 max-w-[40%] @max-lg:order-last @max-lg:basis-full @max-lg:max-w-full @max-lg:px-2">
                {currentProject && (
                  <button
                    type="button"
                    onClick={() => setActiveNav("projects")}
                    title="Open project"
                    className="h-8 px-2.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[#0066FF] truncate max-w-[180px] cursor-pointer"
                  >
                    {currentProject.name}
                  </button>
                )}
                {activeThread?.isTemporary && (
                  <span className="shrink-0 h-8 px-2.5 rounded-full border border-[#0066FF]/35 bg-[var(--bg-active)] text-[#0066FF] text-[12.5px] font-medium flex items-center">
                    Private · not saved
                  </span>
                )}
              </div>
            )}
            <div className={activeThread || imageMode || activeNav !== "chat" ? "flex min-w-0 flex-1 items-center gap-2" : "min-w-0 flex-1 lg:hidden"}>
              <ModelSwitcher
                modelId={modelId}
                reasoningEffort={reasoningEffort}
                thinkEnabled={thinkEnabled}
                onChangeModel={(m) => setModelId(m)}
                onChangeReasoning={(r) => setReasoningEffort(r)}
                onChangeThink={(v) => setThinkEnabled(v)}
              />
              {activeNav === "chat" && activeThread && (
                <span className="hidden @2xl:block truncate text-sm text-[var(--ink-secondary)]">
                  <span className="mr-4 text-[var(--border-strong)]" aria-hidden="true">/</span>
                  {activeThread.title}
                </span>
              )}
            </div>

            {/* Chat actions */}
            <div className="ml-auto flex items-center gap-1 @lg:gap-2 shrink-0">
              {activeNav !== "chat" ? null : !activeThread ? (
                <>
                  <button
                    type="button"
                    onClick={() => setTemporaryChat((t) => !t)}
                    title="Private chat (not saved to history)"
                    aria-pressed={temporaryChat}
                    className={`h-9 px-2.5 @lg:h-8 @lg:px-3 rounded-full border text-[13px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                      temporaryChat
                        ? "bg-[var(--bg-active)] border-[#0066FF]/35 text-[#0066FF]"
                        : "bg-[var(--bg-subtle)]/80 border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    <svg
                      className="max-[350px]:hidden"
                      width={14}
                      height={14}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.75}
                      strokeDasharray="3 2.5"
                    >
                      <circle cx="12" cy="12" r="9" />
                    </svg>
                    <span>Private</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCreateBlankDocument}
                    title="Open Document Canvas"
                    className="size-10 @lg:size-8 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <DocumentIcon size={17} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleOpenShare}
                    aria-label="Share chat"
                    className="size-10 justify-center @lg:h-8 @lg:w-auto @lg:px-2.5 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ShareIcon size={16} />
                    <span className="hidden @lg:inline">Share</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportActiveChat}
                    aria-label="Export chat"
                    className="size-10 justify-center @lg:h-8 @lg:w-auto @lg:px-2.5 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <DownloadIcon size={16} />
                    <span className="hidden @lg:inline">Export</span>
                  </button>
                </>
              )}
            </div>
          </header>

          {/* View Switcher: Chat vs Documents Library vs Projects */}
          {activeNav === "images" ? (
            <ImagesView
              threads={threads}
              onViewImage={(threadId, messageId) => setViewer({ threadId, messageId })}
              onCreateImage={() => {
                handleNewChat();
                setImageMode(true);
              }}
            />
          ) : activeNav === "documents" ? (
            <DocumentsLibraryView
              documents={documents}
              onOpenDocument={handleOpenDocument}
              onCreateDocument={handleCreateBlankDocument}
            />
          ) : activeNav === "projects" ? (
            <ProjectsView
              projects={projects}
              threads={threads}
              onCreateProject={(draft) => {
                setProjects((prev) => [
                  {
                    id: "proj-" + nowMs(),
                    name: draft.name,
                    description:
                      draft.description ||
                      "Custom project workspace powered by Aisod 3A.",
                    instructions: draft.instructions,
                    defaultModel: draft.defaultModel,
                    updatedAt: "Just now",
                    files: draft.files?.length ? draft.files : undefined,
                  },
                  ...prev,
                ]);
              }}
              onUpdateProject={(updated) => {
                setProjects((prev) =>
                  prev.map((p) =>
                    p.id === updated.id
                      ? { ...updated, updatedAt: "Just now" }
                      : p
                  )
                );
              }}
              onStartProjectChat={(proj) => {
                discardPrivateThreads();
                setActiveNav("chat");
                setActiveThreadId(null);
                setOpenDocumentId(null);
                setTemporaryChat(false);
                setActiveProjectId(proj.id);
                setModelId(proj.defaultModel);
              }}
              onDeleteProject={(id) => {
                setProjects((prev) => prev.filter((p) => p.id !== id));
                setThreads((prev) =>
                  prev.map((t) => (t.projectId === id ? { ...t, projectId: undefined } : t))
                );
                if (activeProjectId === id) setActiveProjectId(null);
              }}
              onSelectThread={handleSelectThread}
            />
          ) : (
            <ChatArea
              key={activeThreadId ?? `new-${newChatKey}`}
              draftKey={isPrivateView ? null : activeThreadId}
              drafts={drafts}
              messages={activeThread?.messages ?? []}
              modelId={modelId}
              reasoningEffort={reasoningEffort}
              thinkEnabled={thinkEnabled}
              webEnabled={webEnabled}
              imageMode={imageMode}
              imageOptions={imageOptions}
              onChangeImageOptions={setImageOptions}
              onSelectImageVariant={handleSelectImageVariant}
              onViewImage={(messageId, edit) => {
                if (activeThreadId) setViewer({ threadId: activeThreadId, messageId, edit });
              }}
              onUpscaleImage={(msgId, dataUrl) =>
                void handleUpscaleImage(msgId, dataUrl)
              }
              userName={user?.name}
              voiceActive={voiceActive}
              voiceStatus={voiceStatus}
              voiceInterimText={voiceInterimText}
              voiceError={voiceError}
              isGenerating={isGenerating}
              sendOnEnter={settings.sendOnEnter}
              speechLang={speechLocale(settings.language)}
              compactMode={Boolean(openDocument)}
              documents={documents}
              onToggleThink={() => setThinkEnabled((t) => !t)}
              onToggleWeb={() => setWebEnabled((w) => !w)}
              onToggleImageMode={() => setImageMode((im) => !im)}
              onChangeModel={(m) => setModelId(m)}
              onChangeReasoning={(r) => setReasoningEffort(r)}
              onSendMessage={handleSendMessage}
              onStopGenerating={handleStopGenerating}
              onOpenVoice={handleStartVoice}
              onInterruptVoice={interruptSpeaking}
              onToggleVoiceMute={handleToggleVoiceMute}
              onStopVoice={stopVoiceSession}
              onOpenDocument={handleOpenDocument}
              onOpenCodeInCanvas={handleOpenCodeInCanvas}
              onRegenerate={handleRegenerate}
              onBranchFrom={handleBranchFrom}
              onFeedback={handleFeedback}
            />
          )}
        </div>

        {/* Right Split-Screen Document Canvas Pane (Screen 5) */}
        {openDocument && activeNav === "chat" && (
          <DocumentCanvas
            key={openDocument.id}
            document={openDocument}
            onSaveEdit={handleSaveDocumentEdit}
            onRename={(id, title) =>
              setDocuments((prev) => prev.map((d) => (d.id === id ? { ...d, title } : d)))
            }
            onClose={() => {
              setOpenDocumentId(null);
              setSidebarCollapsed(false);
            }}
            onUpdateDocument={handleUpdateDocument}
            onSelectVersion={handleSelectDocVersion}
          />
        )}
      </div>

      {viewer && viewerThread && viewerImage?.dataUrl && (
        <ImageViewer
          key={viewer.messageId + "-" + (viewerImage.selected ?? 0)}
          image={viewerImage}
          threadTitle={viewerThread.title}
          modelId={activeNav === "images" ? viewerThread.modelId : modelId}
          speechLang={speechLocale(settings.language)}
          focusPrompt={viewer.edit}
          busy={isGenerating}
          onClose={() => setViewer(null)}
          onOpenChat={activeNav === "images" ? () => handleSelectThread(viewer.threadId) : undefined}
          onSelect={(index) => handleSelectImageVariant(viewer.messageId, index, viewer.threadId)}
          onUpscale={(source) => void handleUpscaleImage(viewer.messageId, source, viewer.threadId)}
          onSave={(dataUrl) => {
            const copy: ChatMessage = {
              id: "m-edit-" + nowMs(), role: "assistant", createdAt: "Just now", content: "",
              imageGeneration: { status: "done", mode: "edit", model: "local", prompt: viewerImage.prompt, dataUrl },
            };
            setThreads((prev) => prev.map((t) => t.id === viewer.threadId
              ? { ...t, updatedAt: "Just now", updatedAtMs: nowMs(), messages: [...t.messages, copy] } : t));
          }}
          onEdit={(prompt, source, selectedModel) => {
            const storagePath = source === viewerImage.dataUrl
              ? viewerImage.variants?.[viewerImage.selected ?? 0]?.storagePath ?? viewerImage.storagePath
              : undefined;
            const attachment: AttachmentItem = {
              id: "att-edit-" + nowMs(), name: "image", size: "Image",
              type: source.match(/^data:(image\/\w+)/)?.[1] ?? "image/png", dataUrl: source, storagePath,
            };
            const message: ChatMessage = {
              id: "m-u-" + nowMs(), role: "user", createdAt: "Just now", content: prompt, attachments: [attachment],
            };
            if (activeNav === "images") handleSelectThread(viewer.threadId);
            setModelId(selectedModel);
            setThreads((prev) => prev.map((t) => t.id === viewer.threadId
              ? { ...t, updatedAt: "Just now", updatedAtMs: nowMs(), messages: [...t.messages, message] } : t));
            void streamAssistantTurn(viewer.threadId, prompt, [attachment], [], {
              modelId: selectedModel, isPrivate: viewerThread.isTemporary,
            });
          }}
        />
      )}

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        initialTab={billingReturn ? "account" : "models"}
        settings={settings}
        user={user}
        memories={memories}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={(patch) => {
          setSettings((prev) => ({ ...prev, ...patch, appearance: "light" }));
          if (patch.defaultModel) setModelId(patch.defaultModel);
          if (patch.defaultReasoning)
            setReasoningEffort(patch.defaultReasoning);
        }}
        onDeleteMemory={(id) =>
          setMemories((prev) => prev.filter((m) => m.id !== id))
        }
        onExportAllData={handleExportAllData}
        onClearAllChats={() => {
          commitPendingDelete();
          if (uid) {
            const allPaths = threads
              .filter((t) => !t.isTemporary)
              .flatMap((t) => collectThreadImagePaths(uid, t));
            if (allPaths.length > 0) void deleteStorageFiles(allPaths);
          }
          drafts.current.clear();
          setThreads([]);
          setActiveProjectId(null);
          setActiveThreadId(null);
          setOpenDocumentId(null);
        }}
        onSignOut={async () => {
          stopVoiceSession();
          drafts.current.clear();
          setSettingsOpen(false);
          commitPendingDelete();
          discardPrivateThreads();
          const saved = cloudStatus === "on" && (await flushSync());
          const signedOutEmail = user?.email;
          const signedOutUid = uid;
          await supabase().auth.signOut({ scope: "local" });
          resetSyncState();
          // Everything is safely in the cloud: don't leave this account's chats on a shared computer
          if (saved && signedOutEmail) {
            for (const k of Object.keys(localStorage)) {
              if (
                k.endsWith(`:${signedOutEmail}`) ||
                (signedOutUid && k.endsWith(`:${signedOutUid}`)) ||
                k === "aisodchat_user_v1" ||
                k === "aisodchat_shares_v1"
              )
                localStorage.removeItem(k);
            }
            setThreads([]);
            setDocuments([]);
            setProjects([]);
            setMemories([]);
            setSharesByThread({});
          }
          userRef.current = null;
          setUser(null);
          setUid(null);
          setCloudStatus("off");
        }}
        cloudStatus={cloudStatus}
        syncError={syncError}
        notifications={notifState}
        onEnableNotifications={handleEnableNotifications}
        onDisableNotifications={handleDisableNotifications}
        onTestNotification={handleTestNotification}
        onTestEmail={handleTestEmail}
      />

      {/* Cmd+K Search Modal */}
      <SearchModal
        open={searchOpen}
        threads={threads.filter((t) => !t.isTemporary)}
        documents={documents}
        onClose={() => setSearchOpen(false)}
        onSelectThread={handleSelectThread}
        onOpenDocument={handleOpenDocument}
      />

      {/* Share Chat Modal */}
      <ShareModal
        open={shareOpen}
        thread={activeThread}
        share={activeThread ? sharesByThread[activeThread.id] ?? null : null}
        creating={shareCreating}
        deleting={shareDeleting}
        error={shareError}
        onClose={() => setShareOpen(false)}
        onCreateLink={() => void handleCreateShareLink()}
        onDeleteLink={() => void handleDeleteShareLink()}
        onCopyText={handleCopyShareText}
      />

      {/* Undo Delete Toast */}
      {pendingDelete && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(var(--safe-bottom)+2rem)] w-max left-1/2 -translate-x-1/2 z-[70] flex items-center gap-3 pl-4 pr-2.5 py-2.5 rounded-2xl bg-[#0F172A] text-white shadow-[0_14px_40px_-10px_rgba(15,23,42,0.55)] border border-white/10 animate-fade-up max-w-[92vw]"
        >
          <span className="text-[13.5px] truncate max-w-[240px] sm:max-w-[340px]">
            Deleted &ldquo;{pendingDelete.thread.title}&rdquo;
          </span>
          <button
            type="button"
            onClick={handleUndoDelete}
            className="h-7 px-3 rounded-lg bg-[#0066FF] hover:bg-[#1a75ff] text-white text-[12.5px] font-semibold shrink-0 transition-colors cursor-pointer"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={commitPendingDelete}
            aria-label="Dismiss"
            className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <CloseIcon size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
