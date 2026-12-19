"use client";

import { supabase } from "./supabase-client";
import type {
  AppSettings,
  ChatMessage,
  ChatThread,
  DocumentItem,
  MemoryItem,
  ProjectFile,
  ProjectItem,
} from "./types";

/**
 * Cloud sync for AisodChat: Supabase tables are the source of truth, localStorage is a cache.
 * Images are uploaded to the private `chat-images` bucket and referenced by `storagePath`.
 */

const BUCKET = "chat-images";
const SIGNED_URL_TTL = 60 * 60 * 24 * 7; // 7 days, refreshed on every load

export interface CloudData {
  threads: ChatThread[];
  documents: DocumentItem[];
  projects: ProjectItem[];
  memories: MemoryItem[];
  settings: Partial<AppSettings> | null;
  name: string | null;
}

export type CloudLoadResult = { ok: true; data: CloudData } | { ok: false; reason: "no-tables" | "error"; message: string };

type Row = Record<string, unknown> & { id: string };
type Table = "threads" | "documents" | "projects" | "memories";

function isMissingTable(err: { code?: string; message?: string } | null) {
  return Boolean(err && (err.code === "PGRST205" || err.code === "42P01" || /schema cache|does not exist/i.test(err.message || "")));
}

function extFromDataUrl(dataUrl: string) {
  const m = /^data:image\/([a-z0-9+]+);/i.exec(dataUrl);
  const ext = (m?.[1] || "png").toLowerCase().replace("jpeg", "jpg").replace("svg+xml", "svg");
  return ext;
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

/** Deterministic storage path for a message's selected generated/edited/upscaled image. */
export function resolveImageStoragePath(uid: string, m: ChatMessage): string | undefined {
  const img = m.imageGeneration;
  if (!img) return undefined;
  if (img.storagePath) return img.storagePath;
  if (img.variants?.length) {
    const idx = img.selected ?? 0;
    const v = img.variants[idx] ?? img.variants[0];
    if (v?.storagePath) return v.storagePath;
    if (v?.dataUrl?.startsWith("data:")) return `${uid}/${m.id}-v${idx}.${extFromDataUrl(v.dataUrl)}`;
  }
  if (img.dataUrl?.startsWith("data:")) return `${uid}/${m.id}.${extFromDataUrl(img.dataUrl)}`;
  return undefined;
}

/** Collect every storage path owned by a thread's images and image attachments. */
export function collectThreadImagePaths(uid: string, thread: ChatThread): string[] {
  const paths = new Set<string>();
  for (const m of thread.messages) {
    const img = m.imageGeneration;
    if (img?.storagePath) paths.add(img.storagePath);
    if (img?.variants?.length) {
      img.variants.forEach((v, i) => {
        if (v.storagePath) paths.add(v.storagePath);
        else if (v.dataUrl?.startsWith("data:")) paths.add(`${uid}/${m.id}-v${i}.${extFromDataUrl(v.dataUrl)}`);
      });
    } else if (img?.dataUrl?.startsWith("data:")) {
      paths.add(`${uid}/${m.id}.${extFromDataUrl(img.dataUrl)}`);
    }
    for (const a of m.attachments || []) {
      if (a.storagePath) paths.add(a.storagePath);
      else if (a.dataUrl?.startsWith("data:")) paths.add(`${uid}/${m.id}-${a.id}.${extFromDataUrl(a.dataUrl)}`);
    }
  }
  return [...paths].filter((p) => p.startsWith(`${uid}/`) && !p.includes(".."));
}

/** Remove storage objects in the user's folder (best-effort, chunked by 100). */
export async function deleteStorageFiles(paths: string[]): Promise<void> {
  const unique = [...new Set(paths)].filter(Boolean);
  if (unique.length === 0) return;
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    await supabase().storage.from(BUCKET).remove(batch).catch(() => {});
    for (const p of batch) uploaded.delete(p);
  }
}

function projectFilesPath(uid: string, projectId: string) {
  return `${uid}/projects/${projectId}.json`;
}

async function loadProjectFiles(uid: string, projects: ProjectItem[]): Promise<ProjectItem[]> {
  if (projects.length === 0) return projects;
  const { data: listed, error } = await supabase().storage.from(BUCKET).list(`${uid}/projects`, { limit: 200 });
  if (error || !listed?.length) return projects;
  const available = new Set(listed.map((f) => f.name));
  const results = await Promise.all(
    projects.map(async (p) => {
      const filename = `${p.id}.json`;
      if (!available.has(filename)) return p;
      const { data } = await supabase().storage.from(BUCKET).download(projectFilesPath(uid, p.id));
      if (!data) return p;
      try {
        const parsed = JSON.parse(await data.text()) as { files?: ProjectFile[] };
        const files = Array.isArray(parsed.files) ? parsed.files : [];
        return files.length ? { ...p, files } : p;
      } catch {
        return p;
      }
    })
  );
  return results;
}

// ---------- Row mapping ----------

interface PendingUpload {
  path: string;
  dataUrl: string;
}

/** Strip inline images from messages (they live in Storage) and collect uploads still needed. */
function cloudMessages(uid: string, messages: ChatMessage[], uploads: PendingUpload[]): ChatMessage[] {
  return messages.map((m) => {
    let out: ChatMessage = m;
    const img = m.imageGeneration;
    if (img?.variants?.length) {
      const variants = img.variants.map((v, i) => {
        if (!v.dataUrl) return v;
        const path = v.storagePath || (v.dataUrl.startsWith("data:") ? `${uid}/${m.id}-v${i}.${extFromDataUrl(v.dataUrl)}` : undefined);
        if (v.dataUrl.startsWith("data:") && path) uploads.push({ path, dataUrl: v.dataUrl });
        return { storagePath: path };
      });
      const chosen = variants[img.selected ?? 0] ?? variants[0];
      out = { ...out, imageGeneration: { ...img, variants, dataUrl: undefined, storagePath: chosen?.storagePath ?? img.storagePath } };
    } else if (img?.dataUrl) {
      const path = img.storagePath || (img.dataUrl.startsWith("data:") ? `${uid}/${m.id}.${extFromDataUrl(img.dataUrl)}` : undefined);
      if (img.dataUrl.startsWith("data:") && path) uploads.push({ path, dataUrl: img.dataUrl });
      out = { ...out, imageGeneration: { ...img, dataUrl: undefined, storagePath: path } };
    }
    if (m.attachments?.some((a) => a.dataUrl)) {
      out = {
        ...out,
        attachments: m.attachments.map((a) => {
          if (!a.dataUrl) return a;
          const path = a.storagePath || (a.dataUrl.startsWith("data:") ? `${uid}/${m.id}-${a.id}.${extFromDataUrl(a.dataUrl)}` : undefined);
          if (a.dataUrl.startsWith("data:") && path) uploads.push({ path, dataUrl: a.dataUrl });
          return { ...a, dataUrl: undefined, storagePath: path };
        }),
      };
    }
    // Never persist transient UI state
    if (out.liveTool) out = { ...out, liveTool: undefined };
    return out;
  });
}

function threadRow(uid: string, t: ChatThread, uploads: PendingUpload[]): Row {
  return {
    id: t.id,
    user_id: uid,
    title: t.title,
    model_id: t.modelId,
    project_id: t.projectId ?? null,
    messages: cloudMessages(uid, t.messages, uploads),
    updated_at: new Date(t.updatedAtMs || Date.now()).toISOString(),
  };
}

function documentRow(uid: string, d: DocumentItem): Row {
  return {
    id: d.id,
    user_id: uid,
    title: d.title,
    filename: d.filename,
    kind: d.kind,
    language: d.language ?? null,
    status: d.status,
    owner: d.owner,
    current_version: d.currentVersion,
    versions: d.versions,
    chat_id: d.chatId ?? null,
  };
}

function projectRow(uid: string, p: ProjectItem): Row {
  return {
    id: p.id,
    user_id: uid,
    name: p.name,
    description: p.description,
    instructions: p.instructions,
    default_model: p.defaultModel,
  };
}

function memoryRow(uid: string, m: MemoryItem): Row {
  return { id: m.id, user_id: uid, text: m.text };
}

// ---------- Load ----------

async function signImages(threads: ChatThread[]): Promise<ChatThread[]> {
  const paths = new Set<string>();
  for (const t of threads)
    for (const m of t.messages) {
      if (m.imageGeneration?.storagePath) paths.add(m.imageGeneration.storagePath);
      for (const v of m.imageGeneration?.variants || []) if (v.storagePath) paths.add(v.storagePath);
      for (const a of m.attachments || []) if (a.storagePath) paths.add(a.storagePath);
    }
  if (paths.size === 0) return threads;
  const list = [...paths];
  const urls = new Map<string, string>();
  for (let i = 0; i < list.length; i += 100) {
    const { data } = await supabase().storage.from(BUCKET).createSignedUrls(list.slice(i, i + 100), SIGNED_URL_TTL);
    for (const r of data || []) if (r.path && r.signedUrl) urls.set(r.path, r.signedUrl);
  }
  return threads.map((t) => ({
    ...t,
    messages: t.messages.map((m) => {
      let out = m;
      const p = m.imageGeneration?.storagePath;
      if (p && urls.get(p)) out = { ...out, imageGeneration: { ...m.imageGeneration!, dataUrl: urls.get(p) } };
      if (out.imageGeneration?.variants?.length)
        out = {
          ...out,
          imageGeneration: {
            ...out.imageGeneration,
            variants: out.imageGeneration.variants.map((v) => (v.storagePath && urls.get(v.storagePath) ? { ...v, dataUrl: urls.get(v.storagePath) } : v)),
          },
        };
      if (m.attachments?.some((a) => a.storagePath))
        out = {
          ...out,
          attachments: m.attachments.map((a) => (a.storagePath && urls.get(a.storagePath) ? { ...a, dataUrl: urls.get(a.storagePath) } : a)),
        };
      return out;
    }),
  }));
}

export async function loadCloud(uid: string): Promise<CloudLoadResult> {
  const db = supabase();
  const [th, dc, pr, me, pf] = await Promise.all([
    db.from("threads").select("*").order("updated_at", { ascending: false }),
    db.from("documents").select("*").order("updated_at", { ascending: false }),
    db.from("projects").select("*").order("updated_at", { ascending: false }),
    db.from("memories").select("*").order("created_at", { ascending: true }),
    db.from("profiles").select("name, settings").eq("id", uid).maybeSingle(),
  ]);
  const firstErr = th.error || dc.error || pr.error || me.error || pf.error;
  if (firstErr) {
    return { ok: false, reason: isMissingTable(firstErr) ? "no-tables" : "error", message: firstErr.message };
  }

  const threads: ChatThread[] = (th.data || []).map((r) => {
    const ms = new Date(r.updated_at as string).getTime();
    return {
      id: r.id,
      title: r.title,
      group: "Today",
      updatedAt: new Date(ms).toLocaleString(),
      updatedAtMs: ms,
      modelId: r.model_id,
      projectId: r.project_id ?? undefined,
      messages: (r.messages as ChatMessage[]) || [],
    };
  });
  const documents: DocumentItem[] = (dc.data || []).map((r) => ({
    id: r.id,
    title: r.title,
    filename: r.filename,
    kind: r.kind,
    language: r.language ?? undefined,
    status: r.status,
    owner: r.owner,
    currentVersion: r.current_version,
    versions: r.versions || [],
    chatId: r.chat_id ?? undefined,
  }));
  const rawProjects: ProjectItem[] = (pr.data || []).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    instructions: r.instructions,
    defaultModel: r.default_model,
    updatedAt: new Date(r.updated_at as string).toLocaleDateString(),
  }));
  const projects = await loadProjectFiles(uid, rawProjects);
  const memories: MemoryItem[] = (me.data || []).map((r) => ({
    id: r.id,
    text: r.text,
    createdAt: new Date(r.created_at as string).toLocaleDateString(),
  }));

  // Everything loaded from the cloud is already in sync
  const signed = await signImages(threads);
  primeSynced(uid, { threads: signed, documents, projects, memories });
  return {
    ok: true,
    data: {
      threads: signed,
      documents,
      projects,
      memories,
      settings: (pf.data?.settings as Partial<AppSettings>) || null,
      name: (pf.data?.name as string) || null,
    },
  };
}

export async function loadThread(uid: string, id: string): Promise<ChatThread | null> {
  const { data } = await supabase().from("threads").select("*").eq("id", id).maybeSingle();
  if (!data) return null;
  const ms = new Date(data.updated_at as string).getTime();
  const [t] = await signImages([
    {
      id: data.id,
      title: data.title,
      group: "Today",
      updatedAt: new Date(ms).toLocaleString(),
      updatedAtMs: ms,
      modelId: data.model_id,
      projectId: data.project_id ?? undefined,
      messages: (data.messages as ChatMessage[]) || [],
    },
  ]);
  primeOne(uid, "threads", t.id, JSON.stringify(threadRow(uid, t, [])));
  return t;
}

// ---------- Save (diff-based) ----------

const synced = new Map<string, Map<string, string>>(); // `${uid}:${table}` -> id -> row hash
const projectFilesSynced = new Map<string, Map<string, string>>(); // uid -> projectId -> files JSON hash
const uploaded = new Set<string>();

function filesMap(uid: string) {
  let m = projectFilesSynced.get(uid);
  if (!m) {
    m = new Map();
    projectFilesSynced.set(uid, m);
  }
  return m;
}

function tableMap(uid: string, table: Table) {
  const key = `${uid}:${table}`;
  let m = synced.get(key);
  if (!m) {
    m = new Map();
    synced.set(key, m);
  }
  return m;
}

function primeOne(uid: string, table: Table, id: string, hash: string) {
  tableMap(uid, table).set(id, hash);
}

function primeSynced(uid: string, data: Pick<CloudData, Table>) {
  for (const t of data.threads) {
    const row = threadRow(uid, t, []);
    primeOne(uid, "threads", t.id, JSON.stringify(row));
    for (const m of row.messages as ChatMessage[]) {
      if (m.imageGeneration?.storagePath) uploaded.add(m.imageGeneration.storagePath);
      for (const v of m.imageGeneration?.variants || []) if (v.storagePath) uploaded.add(v.storagePath);
      for (const a of m.attachments || []) if (a.storagePath) uploaded.add(a.storagePath);
    }
  }
  for (const d of data.documents) primeOne(uid, "documents", d.id, JSON.stringify(documentRow(uid, d)));
  const fm = filesMap(uid);
  for (const p of data.projects) {
    primeOne(uid, "projects", p.id, JSON.stringify(projectRow(uid, p)));
    if (p.files?.length) fm.set(p.id, JSON.stringify(p.files));
    else fm.delete(p.id);
  }
  for (const m of data.memories) primeOne(uid, "memories", m.id, JSON.stringify(memoryRow(uid, m)));
}

export function resetSyncState() {
  synced.clear();
  projectFilesSynced.clear();
  uploaded.clear();
}

async function syncTable(uid: string, table: Table, rows: Row[], extra?: () => Promise<void>) {
  const prev = tableMap(uid, table);
  const changed: Row[] = [];
  const hashes = new Map<string, string>();
  for (const r of rows) {
    const h = JSON.stringify(r);
    hashes.set(r.id, h);
    if (prev.get(r.id) !== h) changed.push(r);
  }
  const removed = [...prev.keys()].filter((id) => !hashes.has(id));
  if (extra) await extra();
  const db = supabase();
  if (changed.length) {
    const now = new Date().toISOString();
    const payload = table === "threads" ? changed : changed.map((r) => ({ ...r, updated_at: now }));
    const { error } = await db.from(table).upsert(payload);
    if (error) throw error;
    for (const r of changed) prev.set(r.id, hashes.get(r.id)!);
  }
  if (removed.length) {
    const { error } = await db.from(table).delete().in("id", removed);
    if (error) throw error;
    for (const id of removed) prev.delete(id);
  }
}

let running: Promise<void> | null = null;
let queued: (() => Promise<void>) | null = null;

/** Push local state to the cloud. Calls are serialized; only the latest pending state is sent. */
export function syncToCloud(uid: string, data: Pick<CloudData, Table>): Promise<void> {
  const job = async () => {
    const uploads: PendingUpload[] = [];
    // Skip chats that are still streaming; they sync once the reply finishes.
    const threadRows = data.threads
      .filter((t) => !t.isTemporary && !t.messages.some((m) => m.isStreaming))
      .map((t) => threadRow(uid, t, uploads));
    // Keep rows of streaming chats out of the "removed" set.
    const streamingIds = data.threads.filter((t) => t.messages.some((m) => m.isStreaming)).map((t) => t.id);
    const prevThreads = tableMap(uid, "threads");
    const keep = streamingIds.filter((id) => prevThreads.has(id)).map((id) => ({ id, __keep: prevThreads.get(id)! }));

    await syncTable(
      uid,
      "threads",
      [...threadRows, ...keep.map((k) => JSON.parse(k.__keep) as Row)],
      async () => {
        for (const u of uploads) {
          if (uploaded.has(u.path)) continue;
          const blob = await dataUrlToBlob(u.dataUrl);
          const { error } = await supabase().storage.from(BUCKET).upload(u.path, blob, { upsert: true, contentType: blob.type });
          if (error) throw error;
          uploaded.add(u.path);
        }
      }
    );
    await syncTable(uid, "documents", data.documents.map((d) => documentRow(uid, d)));
    await syncTable(uid, "projects", data.projects.map((p) => projectRow(uid, p)));
    await syncProjectFiles(uid, data.projects);
    await syncTable(uid, "memories", data.memories.map((m) => memoryRow(uid, m)));
  };

  if (running) {
    queued = job;
    return running;
  }
  const run = async (j: () => Promise<void>): Promise<void> => {
    try {
      await j();
    } finally {
      const next = queued;
      queued = null;
      running = next ? run(next) : null;
    }
  };
  running = run(job);
  return running;
}

async function syncProjectFiles(uid: string, projects: ProjectItem[]) {
  const prev = filesMap(uid);
  const currentIds = new Set(projects.map((p) => p.id));
  const toRemove: string[] = [];

  for (const id of [...prev.keys()]) {
    if (!currentIds.has(id)) {
      toRemove.push(projectFilesPath(uid, id));
      prev.delete(id);
    }
  }

  for (const p of projects) {
    const files = p.files ?? [];
    const hash = files.length ? JSON.stringify(files) : "";
    const prevHash = prev.get(p.id) ?? "";
    if (hash === prevHash) continue;
    if (!hash) {
      toRemove.push(projectFilesPath(uid, p.id));
      prev.delete(p.id);
    } else {
      const payload = new Blob([JSON.stringify({ files })], { type: "application/json" });
      const { error } = await supabase()
        .storage.from(BUCKET)
        .upload(projectFilesPath(uid, p.id), payload, { upsert: true, contentType: "application/json" });
      if (error) throw error;
      prev.set(p.id, hash);
    }
  }

  if (toRemove.length) {
    await supabase().storage.from(BUCKET).remove(toRemove).catch(() => {});
  }
}

let settingsTimer: ReturnType<typeof setTimeout> | null = null;
export function saveProfile(uid: string, name: string, settings: AppSettings) {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    void supabase().from("profiles").upsert({ id: uid, name, settings, updated_at: new Date().toISOString() });
  }, 800);
}
