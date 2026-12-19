export type ModelId = "aisod-3a" | "aisod-3a-uncensored";

export type ReasoningEffort = "fast" | "balanced" | "deep";

export type ThemeMode = "light";

export type VoicePresetId = "nova" | "atlas" | "echo" | "orion";

export type ActiveNavView = "chat" | "documents" | "projects" | "images";

export type SettingsTabId =
  | "general"
  | "models"
  | "personalization"
  | "voice"
  | "privacy"
  | "account";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  initials: string;
  provider: "email" | "google" | "apple";
}

export interface AttachmentItem {
  id: string;
  name: string;
  size: string;
  type: string;
  previewText?: string;
  dataUrl?: string;
  /** Path in the private `chat-images` bucket once synced to the cloud */
  storagePath?: string;
}

export type ImageAspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";

export interface ImageOptions {
  aspectRatio: ImageAspectRatio;
  /** Venice style preset name, or "" for none */
  style: string;
  /** How many variations to generate (1–4) */
  count: number;
}

export const DEFAULT_IMAGE_OPTIONS: ImageOptions = { aspectRatio: "1:1", style: "", count: 4 };

export const IMAGE_ASPECT_RATIOS: Array<{ id: ImageAspectRatio; label: string }> = [
  { id: "1:1", label: "Square" },
  { id: "16:9", label: "Landscape" },
  { id: "9:16", label: "Portrait" },
  { id: "4:3", label: "Classic" },
  { id: "3:4", label: "Tall" },
];

/** A curated subset of Venice style presets */
export const IMAGE_STYLES = [
  "Photographic",
  "Cinematic",
  "Digital Art",
  "Anime",
  "3D Model",
  "Neon Punk",
  "Watercolor",
  "Minimalist",
  "Advertising",
  "Comic Book",
  "Pixel Art",
  "Line Art",
] as const;

export interface GeneratedImagePayload {
  status: "generating" | "done" | "error";
  prompt: string;
  /** The selected image (kept in sync with variants[selected]) */
  dataUrl?: string;
  storagePath?: string;
  /** All generated variations; absent for single-image results */
  variants?: Array<{ dataUrl?: string; storagePath?: string }>;
  selected?: number;
  /** How many images are being generated (for the loading placeholders) */
  count?: number;
  aspectRatio?: ImageAspectRatio;
  style?: string;
  durationMs?: number;
  startedAt?: number;
  model?: string;
  mode?: "generate" | "edit" | "upscale";
  error?: string;
  notice?: string;
}

const IMAGE_MODEL_LABELS: Record<string, string> = {
  local: "Image editor",
  "flux-3-1-image": "Flux 3.1",
  "flux-3-1-image-edit": "Flux 3.1 Edit",
  "seedream-v5-5": "Seedream V5.5",
  "seedream-v5-5-edit": "Seedream V5.5 Edit",
  "qwen-image-3": "Qwen Image 3",
  "qwen-image-3-edit": "Qwen Image Edit",
};

export function imageModelLabel(
  model?: string,
  mode?: GeneratedImagePayload["mode"]
): string {
  if (mode === "upscale") return "Upscaled 2×";
  if (model && IMAGE_MODEL_LABELS[model]) return IMAGE_MODEL_LABELS[model];
  return mode === "edit" ? "Image Edit" : "Flux 3.1";
}

export interface CodeRunResult {
  success: boolean;
  durationMs: number;
  summary: string;
  logs: string[];
}

export interface WebSource {
  title: string;
  domain: string;
  url: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  modelId?: ModelId;
  reasoningEffort?: ReasoningEffort;
  thinkingSteps?: string[];
  thinkingDuration?: number;
  isThinking?: boolean;
  isStreaming?: boolean;
  webSources?: WebSource[];
  documentId?: string;
  attachments?: AttachmentItem[];
  imageGeneration?: GeneratedImagePayload;
  /** A tool Aisod is running right now (e.g. writing a document) — drives the live progress card */
  liveTool?: { name: string; title?: string; words?: number; preview?: string };
  feedback?: "up" | "down" | null;
}

export interface ChatThread {
  id: string;
  title: string;
  group: "Today" | "Yesterday" | "Previous 7 Days";
  updatedAt: string;
  updatedAtMs?: number;
  modelId: ModelId;
  projectId?: string;
  isTemporary?: boolean;
  messages: ChatMessage[];
}

export interface DocumentVersion {
  version: number;
  updatedAt: string;
  content: string;
  note?: string;
}

export interface DocumentItem {
  id: string;
  title: string;
  filename: string;
  status: "Draft" | "In Review" | "Final";
  owner: string;
  kind: "markdown" | "code";
  language?: string;
  currentVersion: number;
  versions: DocumentVersion[];
  chatId?: string;
}

export interface ProjectFile {
  id: string;
  name: string;
  size: number;
  content: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  description: string;
  instructions: string;
  defaultModel: ModelId;
  updatedAt: string;
  /** Text files the project's chats can use as knowledge (stored in Storage, not the projects table) */
  files?: ProjectFile[];
}

export interface MemoryItem {
  id: string;
  text: string;
  createdAt: string;
}

export interface AppSettings {
  defaultModel: ModelId;
  defaultReasoning: ReasoningEffort;
  appearance: ThemeMode;
  language: string;
  sendOnEnter: boolean;
  crossChatMemory: boolean;
  voicePreset: VoicePresetId;
  voiceSpeed: number;
  voiceAutoInterrupt: boolean;
  customInstructions: string;
  responseStyle: "Balanced" | "Concise" | "Detailed" | "Technical";
  allowModelImprovement: boolean;
  uncensoredConfirmed: boolean;
  emailNotifications?: boolean;
}

export interface ModelMeta {
  id: ModelId;
  name: string;
  shortName: string;
  badge?: string;
  description: string;
}

export const AISOD_MODELS: Record<ModelId, ModelMeta> = {
  "aisod-3a": {
    id: "aisod-3a",
    name: "Aisod 3A",
    shortName: "Aisod 3A",
    description: "Flagship intelligence for coding, writing & reasoning",
  },
  "aisod-3a-uncensored": {
    id: "aisod-3a-uncensored",
    name: "Aisod 3A Abliterated",
    shortName: "Aisod 3A Abliterated",
    badge: "Unfiltered chat",
    description: "Direct, open-ended chat. Image providers may still block requests.",
  },
};

export interface VoicePreset {
  id: VoicePresetId;
  name: string;
  tagline: string;
  pitch: number;
  rate: number;
  sampleLine: string;
}

export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: "nova",
    name: "Nova",
    tagline: "Warm & clear",
    pitch: 1.05,
    rate: 1.0,
    sampleLine: "Hi, I'm Nova on Aisod 3A. Ready whenever you want to think through something together.",
  },
  {
    id: "atlas",
    name: "Atlas",
    tagline: "Calm & grounded",
    pitch: 0.88,
    rate: 0.96,
    sampleLine: "Atlas here. Let's map out the architecture and cut straight to what matters.",
  },
  {
    id: "echo",
    name: "Echo",
    tagline: "Crisp & analytical",
    pitch: 1.0,
    rate: 1.06,
    sampleLine: "Echo online. Ask me to review code, debug edge cases, or draft your spec.",
  },
  {
    id: "orion",
    name: "Orion",
    tagline: "Expressive & bright",
    pitch: 1.12,
    rate: 1.02,
    sampleLine: "Orion ready. Tell me what we're building today and I'll handle the heavy lifting.",
  },
];
