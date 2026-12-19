"use client";

import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AuthScreen } from "./AuthScreen";
import { Sidebar } from "./Sidebar";
import { ModelSwitcher } from "./ModelSwitcher";
import { ChatArea } from "./ChatArea";
import { DocumentCanvas } from "./DocumentCanvas";
import { SettingsModal, type NotificationState } from "./SettingsModal";
import type { Session } from "@supabase/supabase-js";
import { accessToken, supabase } from "@/lib/supabase-client";
import { loadCloud, loadThread, resetSyncState, saveProfile, syncToCloud } from "@/lib/cloud-sync";
import {
  DocumentsLibraryView,
  ProjectsView,
  SearchModal,
} from "./SecondaryViews";
import {
  CheckIcon,
  DownloadIcon,
  ShareIcon,
  SidebarToggleIcon,
} from "./Icons";
import {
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

type UserDataKey = "threads" | "documents" | "projects" | "memories";

// Each account gets its own chats, documents, projects and memories.
function userKey(email: string, key: UserDataKey) {
  return `${STORAGE_KEYS[key]}:${email.trim().toLowerCase()}`;
}

function readUserData<T>(email: string | undefined, key: UserDataKey, fallback: T): T {
  if (typeof window === "undefined" || !email) return fallback;
  const scoped = window.localStorage.getItem(userKey(email, key));
  if (scoped !== null) return readStored<T>(userKey(email, key), fallback);
  // One-time migration of data saved before per-account storage existed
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
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...readStored<Partial<AppSettings>>(STORAGE_KEYS.settings, {}),
  }));
  const [threads, setThreads] = useState<ChatThread[]>(() =>
    readUserData<ChatThread[]>(user?.email, "threads", INITIAL_THREADS)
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
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [openDocumentId, setOpenDocumentId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [modelId, setModelId] = useState<ModelId>(() => settings.defaultModel);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(
    () => settings.defaultReasoning
  );
  const [thinkEnabled, setThinkEnabled] = useState(true);
  const [webEnabled, setWebEnabled] = useState(false);
  const [imageMode, setImageMode] = useState(false);
  const [temporaryChat, setTemporaryChat] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const [voiceActive, setVoiceActive] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<
    "listening" | "thinking" | "speaking" | "muted"
  >("listening");
  const [voiceInterimText, setVoiceInterimText] = useState("");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [sharedCopied, setSharedCopied] = useState(false);
  const [uid, setUid] = useState<string | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudStatus>("off");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [notifState, setNotifState] = useState<NotificationState>(initialNotificationState);
  const userRef = useRef(user);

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
  const sendVoiceTurnRef = useRef<(spokenText: string) => void>(() => {});
  const handleSendMessageRef = useRef<
    (text: string, attachments: AttachmentItem[]) => void
  >(() => {});

  // Persist updates
  useEffect(() => {
    if (!hydrated) return;
    if (user) localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user));
    else localStorage.removeItem(STORAGE_KEYS.user);
  }, [hydrated, user]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [hydrated, settings]);

  useEffect(() => {
    if (!hydrated || !userEmail) return;
    // Private chats are never written to disk
    let saved = threads.filter((t) => !t.isTemporary);
    const key = userKey(userEmail, "threads");
    const stripImages = (t: ChatThread): ChatThread => ({
      ...t,
      messages: t.messages.map((m) => ({
        ...m,
        attachments: m.attachments?.map((a) => ({ ...a, dataUrl: undefined })),
        imageGeneration: m.imageGeneration
          ? { ...m.imageGeneration, dataUrl: undefined }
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
  }, [hydrated, threads, userEmail]);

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
    userRef.current = user;
  }, [user]);

  // ---------- Real accounts (Supabase Auth) ----------
  useEffect(() => {
    const sb = supabase();
    let cancelled = false;
    const applySession = (session: Session | null) => {
      if (cancelled) return;
      if (!session) {
        resetSyncState();
        userRef.current = null;
        setUser(null);
        setUid(null);
        setCloudStatus("off");
        return;
      }
      const u = session.user;
      const email = (u.email || "").toLowerCase();
      const prev = userRef.current;
      if (prev && prev.id === u.id) return; // token refresh: nothing changed
      if (!prev || prev.email.toLowerCase() !== email) {
        // Show this account's cached data instantly; the cloud copy loads right after
        setThreads(readUserData(email, "threads", INITIAL_THREADS));
        setDocuments(readUserData(email, "documents", INITIAL_DOCUMENTS));
        setProjects(readUserData(email, "projects", INITIAL_PROJECTS));
        setMemories(readUserData(email, "memories", INITIAL_MEMORIES));
        setActiveThreadId(null);
        setOpenDocumentId(null);
        setActiveProjectId(null);
        setActiveNav("chat");
      }
      const name = (u.user_metadata?.name as string) || prev?.name || nameFromEmail(email);
      const profile: UserProfile = {
        id: u.id,
        name,
        email,
        initials: getInitials(name),
        plan: "Pro",
        provider: u.app_metadata?.provider === "google" ? "google" : "email",
      };
      userRef.current = profile;
      setUser(profile);
      setCloudStatus("loading");
      setUid(u.id);
    };
    sb.auth.getSession().then(({ data }) => applySession(data.session));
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
    if (!res.ok) {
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
    if (first && d.settings) setSettings((s) => ({ ...s, ...d.settings }));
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
    if (!uid) return Promise.resolve();
    return syncToCloud(uid, syncDataRef.current)
      .then(() => {
        localStorage.setItem(`aisodchat_cloud_synced:${uid}`, "1");
        localStorage.setItem(`aisodchat_cloud_last:${uid}`, String(nowMs()));
        setSyncError(null);
      })
      .catch((err: { message?: string }) => setSyncError(err?.message || "sync failed"));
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

  // Apply Light / Dark / System theme cleanly
  useEffect(() => {
    const root = window.document.documentElement;
    const apply = () => {
      const dark =
        settings.appearance === "dark" ||
        (settings.appearance === "system" &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);
      root.setAttribute("data-theme", dark ? "dark" : "light");
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [settings.appearance]);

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

  // Screen 1: Authentication Gate (also renders immediately on SSR—never a blank white screen)
  if (!hydrated || !user) {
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
    discardPrivateThreads();
    setActiveNav("chat");
    setActiveThreadId(null);
    setOpenDocumentId(null);
    setTemporaryChat(false);
    setActiveProjectId(null);
    setModelId(settings.defaultModel);
    setReasoningEffort(settings.defaultReasoning);
  };

  const handleSelectThread = (id: string) => {
    const thread = threads.find((t) => t.id === id);
    discardPrivateThreads(id);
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
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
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
      if (!voiceActiveRef.current) {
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

  const stopVoiceSession = () => {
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
      setVoiceError("Voice recognition requires Chrome or Edge.");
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
        const spoken = finalChunk.trim();
        setVoiceInterimText("");
        setVoiceStatus("thinking");
        sendVoiceTurnRef.current(spoken);
      }
    };

    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setVoiceError("Allow microphone access in your browser to use Voice.");
        setVoiceStatus("muted");
        voiceMutedRef.current = true;
      }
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
      // ignore duplicate start
    }
  };

  const speakVoiceReply = async (text: string) => {
    if (!voiceActiveRef.current) return;
    const clean = text.trim();
    if (!clean) {
      if (voiceActiveRef.current && !voiceMutedRef.current) {
        setVoiceStatus("listening");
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

    const finish = () => {
      if (ttsAbortRef.current !== controller) return; // superseded or interrupted
      ttsAbortRef.current = null;
      markSpeechEnded();
      if (voiceActiveRef.current && !voiceMutedRef.current) {
        setVoiceStatus("listening");
        // Short pause lets the room's echo die out before the mic reopens
        resumeListeningSoon(350);
      }
    };

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text: clean,
          preset: settings.voicePreset,
          speed: settings.voiceSpeed,
        }),
      });

      if (!res.ok || !voiceActiveRef.current || controller.signal.aborted) {
        throw new Error("TTS unavailable");
      }

      const blob = await res.blob();
      if (!voiceActiveRef.current || controller.signal.aborted) return;

      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;

      audio.onended = () => {
        if (audioUrlRef.current === url) {
          URL.revokeObjectURL(url);
          audioUrlRef.current = null;
        }
        audioRef.current = null;
        finish();
      };
      audio.onerror = finish;

      // Mic off for recognition while we talk; the VAD handles interruptions
      stopRecognition();
      isSpeakingRef.current = true;
      speechStartedAtRef.current = nowMs();
      await audio.play();
    } catch {
      finish();
    }
  };

  const handleStartVoice = () => {
    setActiveNav("chat");
    sendVoiceTurnRef.current = (spokenText: string) => {
      handleSendMessageRef.current(spokenText, []);
    };
    voiceActiveRef.current = true;
    voiceMutedRef.current = false;
    setVoiceActive(true);
    setVoiceError(null);
    setVoiceInterimText("");
    setVoiceStatus("listening");
    void startVad().then(() => startSpeechRecognition());
  };

  const handleToggleVoiceMute = () => {
    if (voiceMutedRef.current) {
      sendVoiceTurnRef.current = (spokenText: string) => {
        handleSendMessageRef.current(spokenText, []);
      };
      voiceMutedRef.current = false;
      setVoiceStatus("listening");
      startSpeechRecognition();
    } else {
      voiceMutedRef.current = true;
      interruptSpeaking();
      stopRecognition();
      setVoiceStatus("muted");
      setVoiceInterimText("");
    }
  };

  const streamAssistantTurn = async (
    threadId: string,
    promptText: string,
    attachments: AttachmentItem[],
    history: Array<{ role: "user" | "assistant"; content: string }> = [],
    options?: {
      forceImageMode?: boolean;
      lastImageDataUrl?: string;
      lastImagePrompt?: string;
      voiceMode?: boolean;
      project?: ProjectItem | null;
      isPrivate?: boolean;
      combinedTurn?: boolean;
    }
  ) => {
    const assistantMsgId = "m-ai-" + nowMs();
    const attachedImage = attachments.find((a) => a.dataUrl);
    const initialAssistant: ChatMessage = {
      id: assistantMsgId,
      role: "assistant",
      content: "",
      createdAt: "Just now",
      modelId,
      reasoningEffort,
      thinkingSteps: [],
      isThinking: false,
      isStreaming: true,
      feedback: null,
    };

    setThreads((prev) =>
      prev.map((t) =>
        t.id === threadId
          ? { ...t, modelId, messages: [...t.messages, initialAssistant] }
          : t
      )
    );

    setIsGenerating(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const turn = { controller, threadId, assistantMsgId, hidden: document.visibilityState === "hidden" };
    activeTurnRef.current = turn;
    const canFinishInBackground = cloudStatus === "on" && !options?.isPrivate;
    const notifyToken = canFinishInBackground ? await accessToken() : null;
    if (canFinishInBackground) void flushSync(); // make sure the user's message is in the cloud

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          prompt: promptText,
          history,
          modelId,
          reasoningEffort,
          thinkEnabled,
          webEnabled,
          voiceMode: options?.voiceMode,
          combinedTurn: options?.combinedTurn,
          forceImageMode: options?.forceImageMode,
          attachedImageDataUrl: attachedImage?.dataUrl,
          lastImageDataUrl: options?.lastImageDataUrl,
          lastImagePrompt: options?.lastImagePrompt,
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
          memories: settings.crossChatMemory ? memories.map((m) => m.text) : [],
          memoryEnabled: settings.crossChatMemory,
          isPrivate: options?.isPrivate,
          language: settings.language,
          responseStyle: settings.responseStyle,
          notify: notifyToken
            ? { token: notifyToken, threadId, assistantMsgId, activeDocumentId: openDocument?.id }
            : undefined,
        }),
      });

      if (!res.ok || !res.body) throw new Error(`Request failed (${res.status})`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let spokenAccumulator = "";
      let generatedImageInTurn = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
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
                                model: evt.model ?? "qwen-image-3",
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
                                mode: evt.mode ?? "generate",
                                model: evt.model ?? "qwen-image-3",
                              },
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (evt.type === "image_error") {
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
                              webSources: evt.webSources,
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
            handleUpdateDocument(openDocument.id, evt.document.content, "Edited by " + modelId);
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
                  note: "Generated by " + modelId,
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
            notifyIfHidden(threadId, spokenAccumulator);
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
            if (options?.voiceMode && voiceActiveRef.current) {
              speakVoiceReply(
                spokenAccumulator ||
                  (generatedImageInTurn ? "Done, I put the image in the chat for you." : "")
              );
            }
          }
        }
      }
    } catch (err) {
      const aborted = err instanceof DOMException && err.name === "AbortError";
      if (!aborted && notifyToken && turn.hidden) {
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
                                error: "Image generation stopped.",
                              }
                            : m.imageGeneration,
                        content:
                          m.imageGeneration
                            ? m.content
                            : m.content ||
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

    if (!targetThreadId) {
      targetThreadId = "chat-" + nowMs();
      const title =
        text.length > 36 ? text.slice(0, 36).trim() + "…" : text.trim();
      const newThread: ChatThread = {
        id: targetThreadId,
        title: title || "New Conversation",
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
    });
  };

  const handleStopGenerating = () => {
    if (activeTurnRef.current) cancelTurnOnServer(activeTurnRef.current.assistantMsgId);
    abortRef.current?.abort();
  };

  const handleRegenerate = (messageId: string) => {
    if (!activeThread || isGenerating) return;
    const idx = activeThread.messages.findIndex((m) => m.id === messageId);
    if (idx <= 0) return;
    const prevUser = [...activeThread.messages.slice(0, idx)]
      .reverse()
      .find((m) => m.role === "user");
    if (!prevUser) return;

    setThreads((prev) =>
      prev.map((t) =>
        t.id === activeThread.id
          ? { ...t, messages: t.messages.filter((m) => m.id !== messageId) }
          : t
      )
    );
    const priorHistory = activeThread.messages
      .slice(0, Math.max(0, idx - 1))
      .filter((m) => m.content.trim().length > 0)
      .map((m) => ({ role: m.role, content: m.content }));

    void streamAssistantTurn(
      activeThread.id,
      prevUser.content,
      prevUser.attachments ?? [],
      priorHistory,
      { project: currentProject, isPrivate: isPrivateView }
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

  const handleDeleteThread = (id: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== id));
    if (activeThreadId === id) {
      setActiveThreadId(null);
      setOpenDocumentId(null);
    }
  };

  const handleShareChat = () => {
    if (!activeThread) return;
    const text = activeThread.messages
      .map((m) => `${m.role === "user" ? "User" : "Aisod 3A"}:\n${m.content}`)
      .join("\n\n---\n\n");
    navigator.clipboard?.writeText(text);
    setSharedCopied(true);
    setTimeout(() => setSharedCopied(false), 1800);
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
    <div className="h-screen w-full flex overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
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
        onOpenSettings={() => setSettingsOpen(true)}
        user={user}
      />

      {/* Main Content Shell (Single Pane OR Split-Screen with Document Canvas) */}
      <div className="flex-1 min-w-0 flex h-full">
        {/* Left / Primary Pane */}
        <div
          className={`flex flex-col min-w-0 h-full transition-all ${
            openDocument && activeNav === "chat"
              ? "hidden lg:flex lg:w-[42%] shrink-0"
              : "flex-1"
          }`}
        >
          {/* Top Bar — seamless on New Chat, subtle hairline when viewing active thread */}
          <header
            className={`h-14 px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0 bg-[var(--bg-canvas)] ${
              activeThread || activeNav !== "chat"
                ? "border-b border-[var(--border-hairline)]/80"
                : ""
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="md:hidden p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] cursor-pointer"
                aria-label="Open menu"
              >
                <SidebarToggleIcon size={18} />
              </button>

              {activeNav === "chat" && currentProject && (
                <button
                  type="button"
                  onClick={() => setActiveNav("projects")}
                  title="Open project"
                  className="h-7 px-2.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[#0066FF] truncate max-w-[180px] cursor-pointer"
                >
                  {currentProject.name}
                </button>
              )}
              {activeNav === "chat" && activeThread?.isTemporary && (
                <span className="h-7 px-2.5 rounded-full border border-[#0066FF]/35 bg-[var(--bg-active)] text-[#0066FF] text-[12.5px] font-medium flex items-center">
                  Private · not saved
                </span>
              )}
              {(activeThread || activeNav !== "chat") && (
                <ModelSwitcher
                  modelId={modelId}
                  reasoningEffort={reasoningEffort}
                  onChangeModel={(m) => setModelId(m)}
                  onChangeReasoning={(r) => setReasoningEffort(r)}
                />
              )}
            </div>

            {/* Right Top Bar Actions — Clean Grok-style Private pill + Panel toggle */}
            <div className="flex items-center gap-2">
              {!activeThread ? (
                <>
                  <button
                    type="button"
                    onClick={() => setTemporaryChat((t) => !t)}
                    title="Private chat (not saved to history)"
                    className={`h-8 px-3 rounded-full border text-[13px] font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                      temporaryChat
                        ? "bg-[var(--bg-active)] border-[#0066FF]/35 text-[#0066FF]"
                        : "bg-[var(--bg-subtle)]/80 border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)]"
                    }`}
                  >
                    <svg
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
                    className="w-8 h-8 rounded-lg hover:bg-[var(--bg-hover)] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <SidebarToggleIcon size={16} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleShareChat}
                    className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    {sharedCopied ? (
                      <>
                        <CheckIcon size={13} className="text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <ShareIcon size={13} />
                        <span className="hidden sm:inline">Share</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleExportActiveChat}
                    className="h-8 px-2.5 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <DownloadIcon size={13} />
                    <span className="hidden sm:inline">Export</span>
                  </button>
                </>
              )}
            </div>
          </header>

          {/* View Switcher: Chat vs Documents Library vs Projects */}
          {activeNav === "documents" ? (
            <DocumentsLibraryView
              documents={documents}
              onOpenDocument={handleOpenDocument}
              onCreateDocument={handleCreateBlankDocument}
            />
          ) : activeNav === "projects" ? (
            <ProjectsView
              projects={projects}
              threads={threads}
              onCreateProject={(name, desc, defModel) => {
                setProjects((prev) => [
                  {
                    id: "proj-" + nowMs(),
                    name,
                    description:
                      desc || "Custom project workspace powered by Aisod 3A.",
                    instructions: desc,
                    defaultModel: defModel,
                    updatedAt: "Just now",
                  },
                  ...prev,
                ]);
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
              messages={activeThread?.messages ?? []}
              modelId={modelId}
              reasoningEffort={reasoningEffort}
              thinkEnabled={thinkEnabled}
              webEnabled={webEnabled}
              imageMode={imageMode}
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

      {/* Settings Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        user={user}
        memories={memories}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={(patch) => {
          setSettings((prev) => ({ ...prev, ...patch }));
          if (patch.defaultModel) setModelId(patch.defaultModel);
          if (patch.defaultReasoning)
            setReasoningEffort(patch.defaultReasoning);
        }}
        onDeleteMemory={(id) =>
          setMemories((prev) => prev.filter((m) => m.id !== id))
        }
        onExportAllData={handleExportAllData}
        onClearAllChats={() => {
          setThreads([]);
          setActiveProjectId(null);
          setActiveThreadId(null);
          setOpenDocumentId(null);
        }}
        onSignOut={async () => {
          stopVoiceSession();
          setSettingsOpen(false);
          discardPrivateThreads();
          if (cloudStatus === "on") await flushSync();
          await supabase().auth.signOut();
          resetSyncState();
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
    </div>
  );
}
